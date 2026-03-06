# reset_admin.py
import psycopg2
import hashlib
from dotenv import load_dotenv
import os

load_dotenv()

def hash_pin(pin):
    return hashlib.sha256(f"{pin}POS-System-v1".encode()).hexdigest()

def reset_admin_pin():
    # Use your actual database password from .env
    conn = psycopg2.connect(
        dbname=os.getenv('DB_NAME', 'restaurant_pos'),
        user=os.getenv('DB_USER', 'postgres'),
        password=os.getenv('DB_PASSWORD', 'postgres'),
        host=os.getenv('DB_HOST', 'localhost'),
        port=os.getenv('DB_PORT', '5432')
    )
    cur = conn.cursor()
    
    new_pin = "1234"  # Change this to your desired PIN
    new_hash = hash_pin(new_pin)
    
    cur.execute("UPDATE users SET pin_hash = %s WHERE id = 1", (new_hash,))
    conn.commit()
    
    print(f"✅ Admin PIN reset to: {new_pin}")
    print(f"   New hash: {new_hash}")
    
    cur.close()
    conn.close()

if __name__ == "__main__":
    reset_admin_pin()