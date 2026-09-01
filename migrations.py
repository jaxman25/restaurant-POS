# Database Migration System
import os
import psycopg2
from psycopg2.extras import RealDictCursor
from datetime import datetime
import logging

logger = logging.getLogger(__name__)

class DatabaseMigration:
    """Database migration manager with version tracking"""
    
    def __init__(self, db_config):
        self.db_config = db_config
        self.migrations_table = 'schema_migrations'
        self.migrations_dir = 'migrations'
        
        # Create migrations directory if it doesn't exist
        if not os.path.exists(self.migrations_dir):
            os.makedirs(self.migrations_dir)
    
    def get_connection(self):
        """Get database connection"""
        return psycopg2.connect(
            dbname=self.db_config.get('DB_NAME', 'restaurant_pos'),
            user=self.db_config.get('DB_USER', 'postgres'),
            password=self.db_config.get('DB_PASSWORD', 'postgres'),
            host=self.db_config.get('DB_HOST', 'localhost'),
            port=self.db_config.get('DB_PORT', '5432'),
            cursor_factory=RealDictCursor
        )
    
    def init_migrations_table(self):
        """Create migrations table if it doesn't exist"""
        conn = self.get_connection()
        cur = conn.cursor()
        
        cur.execute(f"""
            CREATE TABLE IF NOT EXISTS {self.migrations_table} (
                id SERIAL PRIMARY KEY,
                version INTEGER NOT NULL UNIQUE,
                name VARCHAR(255) NOT NULL,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                checksum VARCHAR(64)
            )
        """)
        conn.commit()
        cur.close()
        conn.close()
        
        logger.info("✅ Migrations table initialized")
    
    def get_current_version(self):
        """Get current database schema version"""
        conn = self.get_connection()
        cur = conn.cursor()
        
        cur.execute(f"""
            SELECT MAX(version) as version FROM {self.migrations_table}
        """)
        result = cur.fetchone()
        cur.close()
        conn.close()
        
        return result['version'] if result and result['version'] else 0
    
    def get_applied_migrations(self):
        """Get list of applied migrations"""
        conn = self.get_connection()
        cur = conn.cursor()
        
        cur.execute(f"""
            SELECT version, name, applied_at FROM {self.migrations_table}
            ORDER BY version
        """)
        migrations = cur.fetchall()
        cur.close()
        conn.close()
        
        return migrations
    
    def create_migration(self, name, up_sql, down_sql=None):
        """Create a new migration file"""
        # Get next version number
        current_version = self.get_current_version()
        next_version = current_version + 1
        
        # Format version with leading zeros (e.g., 001, 002)
        version_str = str(next_version).zfill(3)
        filename = f"{version_str}_{name.replace(' ', '_').lower()}.sql"
        filepath = os.path.join(self.migrations_dir, filename)
        
        # Write migration file
        with open(filepath, 'w') as f:
            f.write(f"-- Migration: {name}\n")
            f.write(f"-- Version: {next_version}\n")
            f.write(f"-- Created: {datetime.now().isoformat()}\n\n")
            f.write("-- UP Migration\n")
            f.write(up_sql)
            f.write("\n\n-- DOWN Migration\n")
            if down_sql:
                f.write(down_sql)
            else:
                f.write("-- No down migration provided\n")
        
        logger.info(f"✅ Created migration: {filepath}")
        return filepath
    
    def run_migration(self, version, up_sql):
        """Run a specific migration"""
        conn = self.get_connection()
        cur = conn.cursor()
        
        try:
            # Run the migration
            cur.execute(up_sql)
            
            # Record the migration
            cur.execute(f"""
                INSERT INTO {self.migrations_table} (version, name, checksum)
                VALUES (%s, %s, %s)
            """, (version, f"migration_{version}", "TODO"))
            
            conn.commit()
            logger.info(f"✅ Applied migration version {version}")
            return True
            
        except Exception as e:
            conn.rollback()
            logger.error(f"❌ Failed to apply migration {version}: {e}")
            raise
        
        finally:
            cur.close()
            conn.close()
    
    def migrate_up(self, target_version=None):
        """Apply pending migrations"""
        self.init_migrations_table()
        
        current_version = self.get_current_version()
        target = target_version if target_version else current_version + 1
        
        logger.info(f"Current version: {current_version}, Target: {target}")
        
        # Find all migration files
        migration_files = sorted([f for f in os.listdir(self.migrations_dir) if f.endswith('.sql')])
        
        applied_count = 0
        for filename in migration_files:
            # Parse version from filename (e.g., "001_xxx.sql")
            version = int(filename.split('_')[0])
            
            if version > current_version and version <= target:
                # Read and apply migration
                filepath = os.path.join(self.migrations_dir, filename)
                with open(filepath, 'r') as f:
                    content = f.read()
                
                # Extract UP section (between "-- UP Migration" and "-- DOWN Migration")
                up_section = content.split('-- DOWN Migration')[0].replace('-- UP Migration', '')
                
                try:
                    self.run_migration(version, up_section)
                    applied_count += 1
                except Exception as e:
                    logger.error(f"Migration {filename} failed: {e}")
                    break
        
        logger.info(f"✅ Applied {applied_count} migrations")
        return applied_count
    
    def generate_initial_schema(self):
        """Generate initial schema migration from existing schema.sql"""
        with open('schema.sql', 'r') as f:
            schema_sql = f.read()
        
        # Create initial migration
        self.create_migration(
            "initial_schema",
            schema_sql,
            "DROP TABLE IF EXISTS users, menu_items, inventory_items, customers, kitchen_orders, daily_sales, branches, restaurant_info CASCADE;"
        )
        
        logger.info("✅ Initial schema migration created")

# Example migrations to create

def create_sample_migrations():
    """Create sample migration files for common changes"""
    
    # Migration 001: Add email_notifications table
    migration_001_up = """
    CREATE TABLE IF NOT EXISTS email_notifications (
        id SERIAL PRIMARY KEY,
        recipient_email VARCHAR(255) NOT NULL,
        subject VARCHAR(500) NOT NULL,
        content TEXT,
        type VARCHAR(50),
        status VARCHAR(20) DEFAULT 'pending',
        sent_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    
    CREATE INDEX idx_email_notifications_status ON email_notifications(status);
    """
    
    migration_001_down = """
    DROP TABLE IF EXISTS email_notifications;
    """
    
    # Migration 002: Add barcode field to menu_items
    migration_002_up = """
    ALTER TABLE menu_items ADD COLUMN barcode VARCHAR(100);
    CREATE INDEX idx_menu_items_barcode ON menu_items(barcode);
    """
    
    migration_002_down = """
    ALTER TABLE menu_items DROP COLUMN barcode;
    """
    
    # Migration 003: Add supplier table
    migration_003_up = """
    CREATE TABLE IF NOT EXISTS suppliers (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        contact_person VARCHAR(255),
        phone VARCHAR(50),
        email VARCHAR(255),
        address TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    
    ALTER TABLE inventory_items ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id);
    """
    
    migration_003_down = """
    ALTER TABLE inventory_items DROP COLUMN supplier_id;
    DROP TABLE IF EXISTS suppliers;
    """
    
    return [
        (1, "add_email_notifications", migration_001_up, migration_001_down),
        (2, "add_barcode_to_menu", migration_002_up, migration_002_down),
        (3, "add_supplier_table", migration_003_up, migration_003_down)
    ]