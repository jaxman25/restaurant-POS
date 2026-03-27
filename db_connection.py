import os
import time
import psycopg2
from psycopg2 import pool, OperationalError
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv
from contextlib import contextmanager

load_dotenv()

# Global connection pool
_connection_pool = None

def init_connection_pool(max_retries=3, retry_delay=2):
    """Initialize the database connection pool with retry logic"""
    global _connection_pool
    
    for attempt in range(max_retries):
        try:
            _connection_pool = psycopg2.pool.SimpleConnectionPool(
                2,   # Minimum connections (increased from 1)
                20,  # Maximum connections
                dbname=os.getenv('DB_NAME', 'restaurant_pos'),
                user=os.getenv('DB_USER', 'postgres'),
                password=os.getenv('DB_PASSWORD', 'postgres'),
                host=os.getenv('DB_HOST', 'localhost'),
                port=os.getenv('DB_PORT', '5432'),
                cursor_factory=RealDictCursor,
                connect_timeout=10  # Add connection timeout
            )
            print("✅ Database connection pool initialized")
            return True
        except OperationalError as e:
            print(f"❌ Failed to initialize connection pool (attempt {attempt + 1}/{max_retries}): {e}")
            if attempt < max_retries - 1:
                time.sleep(retry_delay)
            else:
                print("❌ Could not connect to database after multiple attempts")
                return False
    return False

def reset_connection(conn):
    """Reset connection to default state before returning to pool"""
    if conn:
        try:
            # First, rollback any open transaction
            if not conn.closed:
                try:
                    conn.rollback()
                except Exception:
                    pass
                
                # Only set autocommit if connection is not in a transaction
                try:
                    # Check if we're in a transaction by seeing if there's a status
                    if conn.get_transaction_status() != 0:  # 0 means no transaction
                        conn.rollback()
                    conn.autocommit = True
                except Exception as e:
                    # If we get "set_session cannot be used inside a transaction", 
                    # rollback first and try again
                    try:
                        conn.rollback()
                        conn.autocommit = True
                    except Exception:
                        pass
        except Exception as e:
            print(f"⚠️ Error resetting connection: {e}")
            # Don't raise - just log and continue

def get_db_connection():
    """Get a connection from the pool with timeout and validation"""
    global _connection_pool
    if _connection_pool is None:
        if not init_connection_pool():
            return None
    try:
        # Set a timeout for getting a connection (5 seconds)
        conn = _connection_pool.getconn()
        
        # Reset the connection to a clean state
        reset_connection(conn)
        
        return conn
    except Exception as e:
        print(f"❌ Failed to get connection: {e}")
        return None

def release_db_connection(conn):
    """Release connection back to the pool with cleanup"""
    global _connection_pool
    if _connection_pool and conn:
        try:
            # Reset connection to clean state
            reset_connection(conn)
            _connection_pool.putconn(conn)
        except Exception as e:
            print(f"❌ Failed to release connection: {e}")
            try:
                conn.close()
            except:
                pass

def close_all_connections():
    """Close all connections in the pool (call on app shutdown)"""
    global _connection_pool
    if _connection_pool:
        try:
            _connection_pool.closeall()
            print("✅ All database connections closed")
        except Exception as e:
            print(f"❌ Error closing connection pool: {e}")

@contextmanager
def get_db():
    """Context manager for database connections with automatic rollback on error"""
    conn = get_db_connection()
    try:
        yield conn
        if conn:
            conn.commit()
    except Exception as e:
        if conn:
            try:
                conn.rollback()
            except:
                pass
        raise
    finally:
        if conn:
            release_db_connection(conn)

def close_all_connections():
    """Close all connections in the pool (call on app shutdown)"""
    try:
        from db_connection import close_all_connections as db_close_all
        db_close_all()
        print("✅ All database connections closed")
    except Exception as e:
        print(f"❌ Error closing database connections: {e}")