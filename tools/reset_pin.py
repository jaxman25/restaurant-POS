#!/usr/bin/env python
"""Reset a user's PIN.

Edit USER_ID / NEW_PIN below, then run:

    python tools/reset_pin.py

Nothing happens on import; the update only runs as a script.
"""
import os
import sys

# Allow running this script directly from anywhere
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

from db import get_db_connection, release_db_connection

# Set these values
USER_ID = 1  # Change to the user ID you want to reset
NEW_PIN = "654321"  # Change to desired PIN


def reset_pin(user_id, new_pin):
    """Hash new_pin and store it for user_id. Returns True on success."""
    # Imported lazily so importing this module does not boot the Flask app
    from app.security import hash_pin

    # Validate PIN format
    if len(new_pin) < 6 or len(new_pin) > 8 or not new_pin.isdigit():
        print(f"❌ Invalid PIN: must be 6-8 digits. Got: {new_pin}")
        return False

    conn = get_db_connection()
    if not conn:
        print("❌ Could not connect to database")
        return False

    try:
        cur = conn.cursor()

        # Hash the PIN using the same method as the app
        pin_hash = hash_pin(new_pin)

        # Update the user's PIN
        cur.execute("UPDATE users SET pin_hash = %s WHERE id = %s", (pin_hash, user_id))
        conn.commit()

        if cur.rowcount == 0:
            print(f"❌ User ID {user_id} not found")
            return False

        print(f"✅ PIN for user ID {user_id} has been reset to: {new_pin}")
        return True

    finally:
        cur.close()
        release_db_connection(conn)


def main():
    if not reset_pin(USER_ID, NEW_PIN):
        sys.exit(1)


if __name__ == '__main__':
    main()
