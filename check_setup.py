# check_setup.py
import sys
import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()

def check_postgres():
    """Check if PostgreSQL is running and accessible"""
    print("🔍 Checking PostgreSQL connection...")
    try:
        conn = psycopg2.connect(
            dbname=os.getenv('DB_NAME', 'restaurant_pos'),
            user=os.getenv('DB_USER', 'postgres'),
            password=os.getenv('DB_PASSWORD', 'postgres'),
            host=os.getenv('DB_HOST', 'localhost'),
            port=os.getenv('DB_PORT', '5432')
        )
        conn.close()
        print("✅ PostgreSQL is running and accessible")
        return True
    except Exception as e:
        print(f"❌ PostgreSQL connection failed: {e}")
        return False

def check_database():
    """Check if the database exists"""
    print("🔍 Checking database existence...")
    try:
        conn = psycopg2.connect(
            dbname='postgres',  # Connect to default database
            user=os.getenv('DB_USER', 'postgres'),
            password=os.getenv('DB_PASSWORD', 'postgres'),
            host=os.getenv('DB_HOST', 'localhost'),
            port=os.getenv('DB_PORT', '5432')
        )
        conn.autocommit = True
        cur = conn.cursor()
        cur.execute("SELECT datname FROM pg_database WHERE datname = %s", 
                   (os.getenv('DB_NAME', 'restaurant_pos'),))
        exists = cur.fetchone() is not None
        cur.close()
        conn.close()
        
        if exists:
            print("✅ Database exists")
        else:
            print("❌ Database does not exist. Run: createdb restaurant_pos")
        return exists
    except Exception as e:
        print(f"❌ Failed to check database: {e}")
        return False

def check_tables():
    """Check if tables exist"""
    print("🔍 Checking database tables...")
    try:
        conn = psycopg2.connect(
            dbname=os.getenv('DB_NAME', 'restaurant_pos'),
            user=os.getenv('DB_USER', 'postgres'),
            password=os.getenv('DB_PASSWORD', 'postgres'),
            host=os.getenv('DB_HOST', 'localhost'),
            port=os.getenv('DB_PORT', '5432')
        )
        cur = conn.cursor()
        cur.execute("""
            SELECT COUNT(*) FROM information_schema.tables 
            WHERE table_schema = 'public' AND table_name = 'users'
        """)
        count = cur.fetchone()[0]
        cur.close()
        conn.close()
        
        if count > 0:
            print("✅ Tables exist")
            return True
        else:
            print("❌ No tables found. Run: psql -U postgres -d restaurant_pos -f schema.sql")
            return False
    except Exception as e:
        print(f"❌ Failed to check tables: {e}")
        return False

def main():
    print("=" * 50)
    print("Restaurant POS System - Setup Checker")
    print("=" * 50)
    
    checks = [
        ("PostgreSQL", check_postgres),
        ("Database", check_database),
        ("Tables", check_tables)
    ]
    
    all_passed = True
    for name, check_func in checks:
        print()
        if not check_func():
            all_passed = False
            print(f"❌ {name} check failed")
    
    print()
    print("=" * 50)
    if all_passed:
        print("✅ All checks passed! You can start the app with: python app.py")
    else:
        print("❌ Some checks failed. Please fix the issues above.")
    print("=" * 50)
    
    return 0 if all_passed else 1

if __name__ == "__main__":
    sys.exit(main())