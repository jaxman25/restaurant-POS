#!/usr/bin/env python
"""Reset a user's PIN"""
from db import get_db_connection, release_db_connection
from app import hash_pin

# Set these values
USER_ID = 1  # Change to the user ID you want to reset
NEW_PIN = "654321"  # Change to desired PIN

# Validate PIN format
if len(NEW_PIN) < 6 or len(NEW_PIN) > 8 or not NEW_PIN.isdigit():
    print(f"❌ Invalid PIN: must be 6-8 digits. Got: {NEW_PIN}")
    exit(1)

conn = get_db_connection()
if conn:
    cur = conn.cursor()
    
    # Hash the PIN using the same method as the app
    pin_hash = hash_pin(NEW_PIN)
    
    # Update the user's PIN
    cur.execute("UPDATE users SET pin_hash = %s WHERE id = %s", (pin_hash, USER_ID))
    conn.commit()
    
    if cur.rowcount == 0:
        print(f"❌ User ID {USER_ID} not found")
    else:
        print(f"✅ PIN for user ID {USER_ID} has been reset to: {NEW_PIN}")
    
    cur.close()
    release_db_connection(conn)
else:
    print("❌ Could not connect to database")
