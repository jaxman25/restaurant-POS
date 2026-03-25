# db.py
import os
import sys

# Try to import db_connection
try:
    from db_connection import get_db_connection, release_db_connection, get_db, init_connection_pool
except ImportError as e:
    print(f"❌ Failed to import db_connection: {e}")
    print("Make sure db_connection.py exists in the same directory")
    sys.exit(1)

from dotenv import load_dotenv

load_dotenv()

# Initialize connection pool when module loads
init_connection_pool()

def test_connection():
    """Test if we can connect to the database"""
    conn = get_db_connection()
    if conn:
        print("✅ Successfully connected to PostgreSQL!")
        release_db_connection(conn)
        return True
    else:
        print("❌ Database connection failed")
        return False

# Export the functions for use in app.py
__all__ = ['get_db_connection', 'release_db_connection', 'get_db', 'test_connection']