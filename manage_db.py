#!/usr/bin/env python
# Database management CLI
import os
import sys
import argparse
from dotenv import load_dotenv
from migrations import DatabaseMigration, create_sample_migrations

load_dotenv()

def main():
    parser = argparse.ArgumentParser(description='Database Management CLI')
    parser.add_argument('command', choices=['init', 'migrate', 'create', 'status', 'rollback'],
                       help='Command to execute')
    parser.add_argument('--name', help='Migration name (for create command)')
    parser.add_argument('--version', type=int, help='Target version (for migrate/rollback)')
    
    args = parser.parse_args()
    
    # Database config from environment
    db_config = {
        'DB_NAME': os.getenv('DB_NAME', 'restaurant_pos'),
        'DB_USER': os.getenv('DB_USER', 'postgres'),
        'DB_PASSWORD': os.getenv('DB_PASSWORD', 'postgres'),
        'DB_HOST': os.getenv('DB_HOST', 'localhost'),
        'DB_PORT': os.getenv('DB_PORT', '5432')
    }
    
    migration = DatabaseMigration(db_config)
    
    if args.command == 'init':
        print("📦 Initializing database...")
        migration.init_migrations_table()
        print("✅ Database initialized")
        
    elif args.command == 'create':
        if not args.name:
            print("❌ Please provide a migration name with --name")
            sys.exit(1)
        
        print(f"📝 Creating migration: {args.name}")
        
        # Create empty migration template
        up_sql = f"-- Migration: {args.name}\n-- Add your SQL here\n\n"
        down_sql = f"-- Rollback for {args.name}\n-- Add rollback SQL here\n\n"
        
        filepath = migration.create_migration(args.name, up_sql, down_sql)
        print(f"✅ Created: {filepath}")
        
    elif args.command == 'status':
        print("📊 Migration Status")
        print("=" * 50)
        
        current = migration.get_current_version()
        applied = migration.get_applied_migrations()
        
        print(f"Current version: {current}")
        print(f"\nApplied migrations: {len(applied)}")
        for m in applied:
            print(f"  v{m['version']}: {m['name']} ({m['applied_at']})")
        
    elif args.command == 'migrate':
        print("🔄 Running migrations...")
        count = migration.migrate_up(args.version)
        print(f"✅ Applied {count} migrations")
        
    elif args.command == 'rollback':
        print("⚠️ Rollback not fully implemented yet")
        print("Please run specific rollback SQL manually")

if __name__ == '__main__':
    main()