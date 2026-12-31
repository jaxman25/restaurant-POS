#!/usr/bin/env python
"""
PIN Management and Verification Tool
Run this to check, verify, and manage user PINs in your system
"""

import os
import sys
from getpass import getpass

# Allow running this script directly from anywhere
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

from db import get_db_connection, release_db_connection
from app.security import hash_pin, verify_pin, pin_needs_rehash

def check_pin_strength(pin):
    """Check PIN strength and provide feedback"""
    issues = []
    
    if len(pin) < 6:
        issues.append("Too short (minimum 6 digits)")
    if len(pin) > 8:
        issues.append("Too long (maximum 8 digits)")
    if not pin.isdigit():
        issues.append("Contains non-digit characters")
    
    # Check for weak patterns
    weak_patterns = [
        ('000000', 'All zeros'),
        ('111111', 'All ones'),
        ('222222', 'All twos'),
        ('333333', 'All threes'),
        ('444444', 'All fours'),
        ('555555', 'All fives'),
        ('666666', 'All sixes'),
        ('777777', 'All sevens'),
        ('888888', 'All eights'),
        ('999999', 'All nines'),
        ('123456', 'Sequential'),
        ('234567', 'Sequential'),
        ('345678', 'Sequential'),
        ('456789', 'Sequential'),
        ('567890', 'Sequential'),
        ('012345', 'Sequential'),
    ]
    
    for pattern, description in weak_patterns:
        if pin == pattern:
            issues.append(f"Weak pattern: {description}")
    
    if not issues:
        return True, "Strong PIN"
    else:
        return False, f"Weak PIN: {', '.join(issues)}"

def list_all_users():
    """List all users in the system"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            print("❌ Could not connect to database")
            return []
        
        cur = conn.cursor()
        cur.execute("""
            SELECT id, name, email, role, 
                   CASE WHEN pin_hash IS NOT NULL THEN '✅ Set' ELSE '❌ Missing' END as pin_status,
                   branch_id,
                   created_at
            FROM users 
            ORDER BY id
        """)
        
        users = cur.fetchall()
        cur.close()
        
        if not users:
            print("📋 No users found in system")
            return []
        
        print("\n" + "=" * 80)
        print(f"{'ID':<5} {'Name':<20} {'Role':<12} {'PIN':<8} {'Branch':<10} {'Created'}")
        print("=" * 80)
        
        for user in users:
            print(f"{user['id']:<5} {user['name']:<20} {user['role']:<12} {user['pin_status']:<8} {user['branch_id'] or 'N/A':<10} {user['created_at']}")
        
        print("=" * 80)
        return users
        
    except Exception as e:
        print(f"❌ Error listing users: {e}")
        return []
    finally:
        if conn:
            release_db_connection(conn)

def verify_pin_for_user():
    """Verify a specific user's PIN"""
    conn = None
    try:
        user_id = input("Enter User ID: ").strip()
        if not user_id.isdigit():
            print("❌ Invalid User ID")
            return
        
        pin = getpass("Enter PIN to verify: ")
        
        conn = get_db_connection()
        if not conn:
            print("❌ Could not connect to database")
            return
        
        cur = conn.cursor()
        cur.execute("SELECT id, name, pin_hash FROM users WHERE id = %s", (int(user_id),))
        user = cur.fetchone()
        cur.close()
        
        if not user:
            print(f"❌ User with ID {user_id} not found")
            return
        
        # Use the same verification as the app (bcrypt or legacy SHA-256)
        if verify_pin(pin, user['pin_hash']):
            print(f"✅ PIN is CORRECT for user: {user['name']}")
            if pin_needs_rehash(user['pin_hash']):
                print("   Legacy hash: it upgrades on the next successful login")
        else:
            print(f"❌ PIN is INCORRECT for user: {user['name']}")
            
    except Exception as e:
        print(f"❌ Error: {e}")
    finally:
        if conn:
            release_db_connection(conn)

def test_pin_hashing():
    """Test PIN hashing with bcrypt (app's hashing method)"""
    print("\n" + "=" * 60)
    print("PIN Hashing Test")
    print("=" * 60)
    
    test_pin = input("Enter a test PIN to hash (or press Enter for '123456'): ").strip()
    if not test_pin:
        test_pin = "123456"
    
    print(f"\nTesting PIN: {test_pin}")
    
    # Test hash generation using app's hash_pin
    try:
        hash_result = hash_pin(test_pin)
        print(f"✅ Generated hash: {hash_result}")
        
        # Test verification (bcrypt hashes are salted, so verify, not compare)
        if verify_pin(test_pin, hash_result):
            print("✅ Verification passed!")
        else:
            print("❌ Verification failed!")
            
        # Test wrong PIN
        wrong_pin = "999999"
        if not verify_pin(wrong_pin, hash_result):
            print(f"✅ Wrong PIN '{wrong_pin}' correctly rejected")
        else:
            print("❌ Wrong PIN was accepted!")
            
    except Exception as e:
        print(f"❌ Error: {e}")

def check_pin_strength_tool():
    """Interactive PIN strength checker"""
    print("\n" + "=" * 60)
    print("PIN Strength Checker")
    print("=" * 60)
    print("Rules:")
    print("  • Must be 6-8 digits")
    print("  • Numbers only")
    print("  • Avoid sequential numbers (123456)")
    print("  • Avoid repeated numbers (111111)")
    print("=" * 60)
    
    while True:
        pin = getpass("\nEnter PIN to check (or 'q' to quit): ")
        
        if pin.lower() == 'q':
            break
        
        if not pin:
            print("❌ Please enter a PIN")
            continue
        
        is_strong, message = check_pin_strength(pin)
        if is_strong:
            print(f"✅ {message}")
        else:
            print(f"⚠️  {message}")

def check_hash_format():
    """Check if existing PIN hashes are using the correct format"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            print("❌ Could not connect to database")
            return
        
        cur = conn.cursor()
        cur.execute("SELECT id, name, pin_hash FROM users")
        users = cur.fetchall()
        cur.close()
        
        print("\n" + "=" * 80)
        print("PIN Hash Format Check")
        print("=" * 80)
        
        bcrypt_count = 0
        legacy_count = 0
        other_count = 0
        
        for user in users:
            hash_val = user['pin_hash']
            hash_len = len(hash_val) if hash_val else 0
            
            if hash_val and hash_val.startswith(('$2a$', '$2b$', '$2y$')):
                bcrypt_count += 1
                print(f"✅ User {user['id']}: {user['name']} - bcrypt hash (current format)")
            elif hash_val and hash_len == 64 and all(c in '0123456789abcdef' for c in hash_val.lower()):
                legacy_count += 1
                print(f"⚠️  User {user['id']}: {user['name']} - legacy SHA-256 hash (upgrades on next login)")
            elif hash_val:
                other_count += 1
                print(f"❓ User {user['id']}: {user['name']} - Unknown hash format")
            else:
                other_count += 1
                print(f"❌ User {user['id']}: {user['name']} - No PIN hash!")
        
        print("=" * 80)
        print(f"Summary:")
        print(f"  ✅ bcrypt (current format): {bcrypt_count}")
        print(f"  ⚠️  Legacy SHA-256 (auto-upgrades on login): {legacy_count}")
        print(f"  ❓ Other or missing: {other_count}")
        
        if other_count > 0:
            print("\n⚠️  Some users have hashes in non-standard format!")
            print("   Use reset_pin.py to fix their PINs.")
        
    except Exception as e:
        print(f"❌ Error: {e}")
    finally:
        if conn:
            release_db_connection(conn)

def main_menu():
    """Display main menu"""
    while True:
        print("\n" + "=" * 60)
        print("🔐 PIN Management Tool")
        print("=" * 60)
        print("1. List all users and PIN status")
        print("2. Verify a user's PIN")
        print("3. Test PIN hashing (bcrypt)")
        print("4. Check PIN strength")
        print("5. Check hash format")
        print("6. Exit")
        print("=" * 60)
        
        choice = input("\nSelect option (1-6): ").strip()
        
        if choice == '1':
            list_all_users()
        elif choice == '2':
            verify_pin_for_user()
        elif choice == '3':
            test_pin_hashing()
        elif choice == '4':
            check_pin_strength_tool()
        elif choice == '5':
            check_hash_format()
        elif choice == '6':
            print("\n👋 Goodbye!")
            sys.exit(0)
        else:
            print("❌ Invalid option. Please try again.")

if __name__ == "__main__":
    try:
        main_menu()
    except KeyboardInterrupt:
        print("\n\n👋 Interrupted. Goodbye!")
        sys.exit(0)
    except Exception as e:
        print(f"\n❌ Unexpected error: {e}")
        sys.exit(1)
