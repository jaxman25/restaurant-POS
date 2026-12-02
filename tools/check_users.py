# check_users.py
import psycopg2
from psycopg2.extras import RealDictCursor
import os
import sys
from dotenv import load_dotenv

# Allow running this script directly from anywhere
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

load_dotenv(os.path.join(BASE_DIR, '.env'))

def check_users():
    try:
        conn = psycopg2.connect(
            host=os.getenv('DB_HOST', 'localhost'),
            port=os.getenv('DB_PORT', '5432'),
            database=os.getenv('DB_NAME', 'restaurant_pos'),
            user=os.getenv('DB_USER', 'postgres'),
            password=os.getenv('DB_PASSWORD', ''),
            cursor_factory=RealDictCursor
        )
        cur = conn.cursor()
        
        # Check users table
        cur.execute("SELECT id, name, role, email, created_at FROM users")
        users = cur.fetchall()
        
        print(f"\n📊 Users found: {len(users)}")
        for user in users:
            print(f"   ID: {user['id']}, Name: {user['name']}, Role: {user['role']}")
        
        if len(users) == 0:
            print("\n⚠️ No users found in database!")
            print("   The admin user from setup was not saved to the database.")
            
        cur.close()
        conn.close()
        
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    check_users()