# db_connection.py
import os
import psycopg2
from psycopg2 import pool
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv
from contextlib import contextmanager

load_dotenv()

# Global connection pool
_connection_pool = None

def init_connection_pool():
    """Initialize the database connection pool"""
    global _connection_pool
    try:
        _connection_pool = psycopg2.pool.SimpleConnectionPool(
            1,  # Minimum connections
            20,  # Maximum connections
            dbname=os.getenv('DB_NAME', 'restaurant_pos'),
            user=os.getenv('DB_USER', 'postgres'),
            password=os.getenv('DB_PASSWORD', 'postgres'),
            host=os.getenv('DB_HOST', 'localhost'),
            port=os.getenv('DB_PORT', '5432'),
            cursor_factory=RealDictCursor
        )
        print("✅ Database connection pool initialized")
        return True
    except Exception as e:
        print(f"❌ Failed to initialize connection pool: {e}")
        return False

def get_db_connection():
    """Get a connection from the pool"""
    global _connection_pool
    if _connection_pool is None:
        if not init_connection_pool():
            return None
    try:
        return _connection_pool.getconn()
    except Exception as e:
        print(f"❌ Failed to get connection: {e}")
        return None

def release_db_connection(conn):
    """Release connection back to the pool"""
    global _connection_pool
    if _connection_pool and conn:
        _connection_pool.putconn(conn)

@contextmanager
def get_db():
    """Context manager for database connections"""
    conn = get_db_connection()
    try:
        yield conn
    finally:
        if conn:
            release_db_connection(conn)