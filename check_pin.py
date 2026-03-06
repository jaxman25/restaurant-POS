# check_pin.py
import psycopg2
import hashlib
from dotenv import load_dotenv
import os

load_dotenv()

def hash_pin(pin):
    return hashlib.sha256(f"{pin}POS-System-v1".encode()).hexdigest()

def check_pin():
    conn = psycopg2.connect(
        dbname=os.getenv('DB_NAME', 'restaurant_pos'),
        user=os.getenv('DB_USER', 'postgres'),
        password=os.getenv('DB_PASSWORD', 'postgres'),
        host=os.getenv('DB_HOST', 'localhost'),
        port=os.getenv('DB_PORT', '5432')
    )
    cur = conn.cursor()
    
    # Get all users
    cur.execute("SELECT id, name, pin_hash FROM users")
    users = cur.fetchall()
    
    print("=" * 60)
    print("🔍 PIN Verification Tool")
    print("=" * 60)
    
    for user in users:
        print(f"\n👤 User: {user[1]} (ID: {user[0]})")
        print(f"   Stored Hash: {user[2]}")
        
        # Test common PINs
        test_pins = ["1234", "0000", "1111", "9153", "2222", "3333", "4321"]
        print("   Testing common PINs:")
        
        for test_pin in test_pins:
            test_hash = hash_pin(test_pin)
            if test_hash == user[2]:
                print(f"   ✅ PIN found: {test_pin}")
                break
        else:
            print("   ❌ No common PIN matches")
    
    cur.close()
    conn.close()

if __name__ == "__main__":
    check_pin()