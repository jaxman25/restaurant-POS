#!/usr/bin/env python
"""Reset a user's PIN"""
import bcrypt
from db import get_db_connection, release_db_connection

# Set these values
USER_ID = 1  # Change to the user ID you want to reset
NEW_PIN = "654321"  # Change to desired PIN

conn = get_db_connection()
if conn:
    cur = conn.cursor()
    
    # Hash the new PIN
    pin_hash = bcrypt.hashpw(NEW_PIN.encode(), bcrypt.gensalt(rounds=12))
    
    # Update the user's PIN
    cur.execute("UPDATE users SET pin_hash = %s WHERE id = %s", (pin_hash.decode(), USER_ID))
    conn.commit()
    
    print(f"✅ PIN for user ID {USER_ID} has been reset to: {NEW_PIN}")
    
    cur.close()
    release_db_connection(conn)
else:
    print("❌ Could not connect to database")
