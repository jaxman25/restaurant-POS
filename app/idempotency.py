"""Database-backed idempotency keys for order submission."""
import hashlib
import json
import secrets
import time

from apscheduler.schedulers.background import BackgroundScheduler
from flask import request, session

from app.logging_config import logger
from db import get_db_connection, release_db_connection

class IdempotencyStore:
    """Database-backed idempotency key store with automatic cleanup"""
    
    def __init__(self):
        self._ensure_table_exists()
    
    def _ensure_table_exists(self):
        """Ensure the idempotency_keys table exists"""
        conn = None
        try:
            conn = get_db_connection()
            if conn:
                cur = conn.cursor()
                cur.execute("""
                    CREATE TABLE IF NOT EXISTS idempotency_keys (
                        key_hash VARCHAR(64) PRIMARY KEY,
                        order_id INTEGER,
                        order_number BIGINT,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        expires_at TIMESTAMP DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours'),
                        user_id INTEGER,
                        branch_id INTEGER
                    )
                """)
                cur.execute("""
                    CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at 
                    ON idempotency_keys(expires_at)
                """)
                conn.commit()
                cur.close()
        except Exception as e:
            logger.error(f"Failed to create idempotency_keys table: {e}")
        finally:
            if conn:
                release_db_connection(conn)
    
    def _hash_key(self, key, branch_id=None):
        """Hash the idempotency key for storage.

        Keys are scoped to the branch: a key is generated per payment attempt in
        one shop's browser, and replaying it elsewhere must not hand back (and
        silently accept) another branch's order, leaving the sale unrecorded.
        """
        if branch_id is None:
            branch_id = session.get('branch_id')
        scoped = f"{branch_id}:{key}" if branch_id is not None else key
        return hashlib.sha256(scoped.encode()).hexdigest()
    
    def get(self, key, branch_id=None):
        """Get stored order_id for idempotency key"""
        conn = None
        try:
            key_hash = self._hash_key(key, branch_id)
            conn = get_db_connection()
            if not conn:
                return None
            
            cur = conn.cursor()
            cur.execute("""
                SELECT order_number, order_id 
                FROM idempotency_keys 
                WHERE key_hash = %s AND expires_at > CURRENT_TIMESTAMP
            """, (key_hash,))
            
            result = cur.fetchone()
            cur.close()
            
            if result:
                # Return the order_id (display ID) for API response
                return result.get('order_number') or result.get('order_id')
            return None
            
        except Exception as e:
            logger.error(f"Error getting idempotency key: {e}")
            return None
        finally:
            if conn:
                release_db_connection(conn)
    
    def set(self, key, order_id, order_number=None, user_id=None, branch_id=None):
        """Store order_id for idempotency key (first write wins)."""
        conn = None
        try:
            user_id = user_id or session.get('user_id')
            branch_id = branch_id or session.get('branch_id')
            key_hash = self._hash_key(key, branch_id)
            
            conn = get_db_connection()
            if not conn:
                return False
            
            cur = conn.cursor()
            # expires_at comes from the database clock, never from this process:
            # a skewed app clock could otherwise store a key that is already
            # expired and let the same sale be posted twice.
            # DO NOTHING: a key that already points at an order must keep
            # pointing at it; repointing it would make a genuine duplicate look
            # like a different sale.
            cur.execute("""
                INSERT INTO idempotency_keys (key_hash, order_id, order_number, expires_at, user_id, branch_id)
                VALUES (%s, %s, %s, CURRENT_TIMESTAMP + INTERVAL '24 hours', %s, %s)
                ON CONFLICT (key_hash) DO NOTHING
            """, (key_hash, order_id, order_number, user_id, branch_id))
            inserted = cur.rowcount
            
            conn.commit()
            cur.close()
            if not inserted:
                logger.info(f"Idempotency key {key_hash[:12]} already stored; kept the first order")
            return True
            
        except Exception as e:
            logger.error(f"Error setting idempotency key: {e}")
            if conn:
                try:
                    conn.rollback()
                except:
                    pass
            return False
        finally:
            if conn:
                release_db_connection(conn)
    
    def cleanup_expired(self):
        """Remove expired idempotency keys"""
        conn = None
        try:
            conn = get_db_connection()
            if not conn:
                return
            
            cur = conn.cursor()
            cur.execute("DELETE FROM idempotency_keys WHERE expires_at <= CURRENT_TIMESTAMP")
            deleted = cur.rowcount
            conn.commit()
            cur.close()
            
            if deleted > 0:
                logger.info(f"Cleaned up {deleted} expired idempotency keys")
                
        except Exception as e:
            logger.error(f"Error cleaning up idempotency keys: {e}")
        finally:
            if conn:
                release_db_connection(conn)


idempotency_store = IdempotencyStore()


def generate_idempotency_key_from_request():
    """Generate or extract idempotency key from request"""
    # Check header first
    key = request.headers.get('X-Idempotency-Key')
    
    if not key:
        # Check body
        data = request.get_json(silent=True)
        if data:
            key = data.get('idempotencyKey')
    
    if not key:
        # Generate from user + timestamp as fallback
        user_id = session.get('user_id', 'anonymous')
        timestamp = int(time.time() * 1000)
        raw = f"{user_id}_{timestamp}_{secrets.token_hex(8)}"
        key = hashlib.sha256(raw.encode()).hexdigest()
    
    return key


def start_cleanup_scheduler():
    scheduler = BackgroundScheduler()
    scheduler.add_job(
        func=lambda: idempotency_store.cleanup_expired(),
        trigger="interval",
        hours=1,
        id="idempotency_cleanup"
    )
    scheduler.start()
    return scheduler
