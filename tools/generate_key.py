# generate_key.py
import sys
from cryptography.fernet import Fernet

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

# Generate a new encryption key
key = Fernet.generate_key()
print(f"MPESA_ENCRYPTION_KEY={key.decode()}")

# Instructions
print("\n⚠️ IMPORTANT: Add this to your .env file!")
print("This key is used to encrypt M-Pesa credentials in the database.")
print("Keep it secure! If lost, you cannot decrypt existing credentials.")