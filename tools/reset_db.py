# reset_db.py
import psycopg2
import os
import sys
import re
from dotenv import load_dotenv

# Allow running this script directly from anywhere
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

load_dotenv(os.path.join(BASE_DIR, '.env'))

def reset_database():
    print("=" * 50)
    print("RESETTING RESTAURANT POS DATABASE")
    print("=" * 50)
    
    # Get database credentials from .env
    db_host = os.getenv('DB_HOST', 'localhost')
    db_port = os.getenv('DB_PORT', '5432')
    db_user = os.getenv('DB_USER', 'postgres')
    db_password = os.getenv('DB_PASSWORD', 'postgres')
    db_name = os.getenv('DB_NAME', 'restaurant_pos')
    
    print(f"\n⚠️ WARNING: This will DELETE ALL data in database: {db_name}")
    print("This includes users, menu items, inventory, orders, customers, etc.\n")
    
    confirm = input("Type 'RESET' to confirm: ")
    if confirm != "RESET":
        print("Reset cancelled.")
        return
    
    try:
        # Connect to default postgres database
        conn = psycopg2.connect(
            host=db_host,
            port=db_port,
            user=db_user,
            password=db_password,
            database="postgres",
            connect_timeout=5
        )
        conn.autocommit = True
        cur = conn.cursor()
        
        # Terminate existing connections
        print("\n🔄 Terminating existing connections...")
        try:
            cur.execute(f"""
                SELECT pg_terminate_backend(pid)
                FROM pg_stat_activity
                WHERE datname = '{db_name}' AND pid <> pg_backend_pid();
            """)
        except:
            pass
        
        # Drop and recreate database
        print(f"🔄 Dropping database: {db_name}...")
        cur.execute(f"DROP DATABASE IF EXISTS {db_name};")
        
        print(f"🔄 Creating database: {db_name}...")
        cur.execute(f"CREATE DATABASE {db_name};")
        
        cur.close()
        conn.close()
        print("✅ Database recreated successfully")
        
        # Run schema
        print("\n📦 Creating database schema...")
        conn = psycopg2.connect(
            host=db_host,
            port=db_port,
            user=db_user,
            password=db_password,
            database=db_name,
            connect_timeout=5
        )
        conn.autocommit = True
        cur = conn.cursor()
        
        # Read and clean schema.sql
        with open(os.path.join(BASE_DIR, 'schema.sql'), 'r') as f:
            schema_sql = f.read()
        
        # Remove PostgreSQL meta-commands (lines starting with \)
        lines = schema_sql.split('\n')
        clean_lines = []
        for line in lines:
            # Skip lines that start with \ (meta-commands)
            if not line.strip().startswith('\\'):
                clean_lines.append(line)
        
        clean_sql = '\n'.join(clean_lines)
        
        # Split into individual statements
        statements = clean_sql.split(';')
        
        for statement in statements:
            statement = statement.strip()
            if statement and not statement.startswith('--'):
                try:
                    cur.execute(statement)
                except Exception as e:
                    # Ignore "already exists" errors
                    if 'already exists' not in str(e).lower():
                        print(f"Warning: {e}")
        
        cur.close()
        conn.close()
        
        print("\n" + "=" * 50)
        print("✅ DATABASE RESET COMPLETE!")
        print("=" * 50)
        print("\nNext steps:")
        print("1. Restart your Flask app: python run.py")
        print("2. Refresh your browser (Ctrl + Shift + R)")
        print("3. You'll see the setup wizard to create a new admin account")
        
    except Exception as e:
        print(f"\n❌ Error: {e}")
        print("\nMake sure PostgreSQL is running and credentials are correct in .env")

if __name__ == "__main__":
    reset_database()