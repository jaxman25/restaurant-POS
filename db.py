# db.py
"""PostgreSQL connection pool for the Restaurant POS.

This module is the single database entry point for the application and the
admin scripts. It replaces the former db.py wrapper + db_connection.py pair.

The pool is created lazily on first use so that importing this module (for
example from a CLI tool) does not require a live database.
"""
import os
import time
from contextlib import contextmanager

import psycopg2
from dotenv import load_dotenv
from psycopg2 import OperationalError, pool
from psycopg2.extras import RealDictCursor

load_dotenv()

# Global connection pool
_connection_pool = None


def init_connection_pool(max_retries=3, retry_delay=2):
    """Initialize the database connection pool with retry logic"""
    global _connection_pool

    # Read pool size from environment variables with defaults
    min_connections = int(os.getenv('DB_MIN_CONNECTIONS', '2'))
    max_connections = int(os.getenv('DB_MAX_CONNECTIONS', '20'))
    connection_timeout = int(os.getenv('DB_CONNECTION_TIMEOUT', '10'))

    # Validate pool sizes
    if min_connections < 1:
        min_connections = 1
    if max_connections < min_connections:
        max_connections = min_connections + 5
    if max_connections > 50:
        max_connections = 50

    # ASCII only: these prints run before logging is configured, and a Windows
    # console or redirected file using cp1252 raises on emoji.
    print(f"[DB] Pool config: min={min_connections}, max={max_connections}, timeout={connection_timeout}s")

    for attempt in range(max_retries):
        try:
            _connection_pool = psycopg2.pool.SimpleConnectionPool(
                min_connections,
                max_connections,
                dbname=os.getenv('DB_NAME', 'restaurant_pos'),
                user=os.getenv('DB_USER', 'postgres'),
                password=os.getenv('DB_PASSWORD', 'postgres'),
                host=os.getenv('DB_HOST', 'localhost'),
                port=os.getenv('DB_PORT', '5432'),
                cursor_factory=RealDictCursor,
                connect_timeout=connection_timeout
            )
            print(f"[DB] Connection pool initialized (min={min_connections}, max={max_connections})")
            return True
        except OperationalError as e:
            print(f"[DB] Failed to initialize connection pool (attempt {attempt + 1}/{max_retries}): {e}")
            if attempt < max_retries - 1:
                time.sleep(retry_delay)
            else:
                print("[DB] Could not connect to database after multiple attempts")
                return False
    return False


def reset_connection(conn):
    """Reset connection to default state before returning to pool"""
    if conn and not conn.closed:
        try:
            # Rollback any pending transaction
            conn.rollback()
            conn.autocommit = True
        except Exception:
            # If we get "set_session cannot be used inside a transaction",
            # rollback first and try again
            try:
                conn.rollback()
                conn.autocommit = True
            except Exception:
                pass


def get_db_connection():
    """Get a connection from the pool with timeout and validation"""
    global _connection_pool
    if _connection_pool is None:
        if not init_connection_pool():
            return None

    try:
        # Get connection with timeout
        conn = _connection_pool.getconn()

        # Reset the connection to a clean state
        reset_connection(conn)

        return conn
    except Exception as e:
        print(f"[DB] Failed to get connection: {e}")
        return None


def release_db_connection(conn):
    """Release connection back to the pool with cleanup"""
    global _connection_pool
    if _connection_pool and conn:
        try:
            reset_connection(conn)
            _connection_pool.putconn(conn)
        except Exception as e:
            print(f"[DB] Failed to release connection: {e}")
            try:
                conn.close()
            except Exception:
                pass


def close_all_connections():
    """Close all connections in the pool (call on app shutdown)"""
    global _connection_pool
    if _connection_pool:
        try:
            _connection_pool.closeall()
            print("[DB] All database connections closed")
        except Exception as e:
            print(f"[DB] Error closing connection pool: {e}")


@contextmanager
def get_db():
    """Context manager for database connections with automatic rollback on error"""
    conn = get_db_connection()
    try:
        yield conn
        if conn:
            conn.commit()
    except Exception:
        if conn:
            try:
                conn.rollback()
            except Exception:
                pass
        raise
    finally:
        if conn:
            release_db_connection(conn)


def test_connection():
    """Test if we can connect to the database"""
    conn = get_db_connection()
    if conn:
        print("[DB] Successfully connected to PostgreSQL")
        release_db_connection(conn)
        return True
    print("[DB] Database connection failed")
    return False


__all__ = [
    'get_db_connection',
    'release_db_connection',
    'get_db',
    'init_connection_pool',
    'close_all_connections',
    'test_connection',
]
