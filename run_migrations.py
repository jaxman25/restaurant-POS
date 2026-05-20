#!/usr/bin/env python3
import psycopg2
from psycopg2.extras import RealDictCursor
import os
from dotenv import load_dotenv

load_dotenv()

def run_migrations():
    conn = psycopg2.connect(
        dbname=os.getenv('DB_NAME', 'restaurant_pos'),
        user=os.getenv('DB_USER', 'postgres'),
        password=os.getenv('DB_PASSWORD', 'postgres'),
        host=os.getenv('DB_HOST', 'localhost'),
        port=os.getenv('DB_PORT', '5432'),
        cursor_factory=RealDictCursor
    )
    
    cur = conn.cursor()
    
    # Create migrations table if not exists
    cur.execute("""
        CREATE TABLE IF NOT EXISTS schema_migrations (
            id SERIAL PRIMARY KEY,
            migration_name VARCHAR(255) NOT NULL UNIQUE,
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    
    # Get applied migrations
    cur.execute("SELECT migration_name FROM schema_migrations")
    applied = {row['migration_name'] for row in cur.fetchall()}
    
    # Run new migrations
    migration_files = sorted([f for f in os.listdir('migrations') if f.endswith('.sql')])
    
    for migration_file in migration_files:
        if migration_file not in applied:
            print(f"Applying migration: {migration_file}")
            with open(f'migrations/{migration_file}', 'r') as f:
                sql = f.read()
                cur.execute(sql)
                cur.execute("INSERT INTO schema_migrations (migration_name) VALUES (%s)", (migration_file,))
                conn.commit()
            print(f"✅ Applied: {migration_file}")
    
    cur.close()
    conn.close()

if __name__ == '__main__':
    run_migrations()