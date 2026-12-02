# migrations.py
"""Database migration system (single runner for this project).

Migration files live in ``migrations/`` and are named ``NNN_description.sql``
with an ``-- UP Migration`` section and an optional ``-- DOWN Migration``
section.

Applied migrations are tracked in ``schema_migrations``. Older versions of this
project shipped a second runner (``run_migrations.py``) that used the same table
with a different layout; :meth:`DatabaseMigration.init_migrations_table` adopts
such a table in place instead of re-running every migration.
"""
import hashlib
import logging
import os
import re
from datetime import datetime

import psycopg2
from psycopg2.extras import RealDictCursor

logger = logging.getLogger(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Matches the numeric prefix of a migration filename, e.g. "001_add_users.sql"
_VERSION_PREFIX = re.compile(r'^(\d+)')


class DatabaseMigration:
    """Database migration manager with version tracking"""

    def __init__(self, db_config):
        self.db_config = db_config
        self.migrations_table = 'schema_migrations'
        self.migrations_dir = os.path.join(BASE_DIR, 'migrations')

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
        """Create the migrations table, adopting a legacy one if present"""
        conn = self.get_connection()
        cur = conn.cursor()

        try:
            cur.execute(f"""
                CREATE TABLE IF NOT EXISTS {self.migrations_table} (
                    id SERIAL PRIMARY KEY,
                    version INTEGER UNIQUE,
                    name VARCHAR(255),
                    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    checksum VARCHAR(64)
                )
            """)

            # Detect the legacy layout written by run_migrations.py, which only
            # had (migration_name) and no version column.
            cur.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_name = %s",
                (self.migrations_table,)
            )
            columns = {row['column_name'] for row in cur.fetchall()}

            if 'version' not in columns:
                logger.warning(
                    "⚠️ Adopting legacy %s table (no version column)",
                    self.migrations_table
                )
                cur.execute(
                    f"ALTER TABLE {self.migrations_table} ADD COLUMN IF NOT EXISTS version INTEGER"
                )
                cur.execute(
                    f"ALTER TABLE {self.migrations_table} ADD COLUMN IF NOT EXISTS name VARCHAR(255)"
                )
                cur.execute(
                    f"ALTER TABLE {self.migrations_table} ADD COLUMN IF NOT EXISTS checksum VARCHAR(64)"
                )
                if 'migration_name' in columns:
                    # Backfill version/name from the historical filename column.
                    cur.execute(f"""
                        UPDATE {self.migrations_table}
                           SET version = NULLIF(substring(migration_name from '^[0-9]+'), '')::INTEGER,
                               name = migration_name
                         WHERE version IS NULL
                    """)

            cur.execute(
                f"CREATE UNIQUE INDEX IF NOT EXISTS idx_{self.migrations_table}_version "
                f"ON {self.migrations_table} (version)"
            )
            conn.commit()

        except Exception:
            conn.rollback()
            raise
        finally:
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

    def get_migration_files(self):
        """Return migration filenames sorted by version"""
        files = [f for f in os.listdir(self.migrations_dir) if f.endswith('.sql')]
        return sorted(files, key=lambda f: int(_VERSION_PREFIX.match(f).group(1))
                      if _VERSION_PREFIX.match(f) else float('inf'))

    def create_migration(self, name, up_sql, down_sql=None):
        """Create a new migration file"""
        self.init_migrations_table()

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

    def run_migration(self, version, name, up_sql):
        """Run a specific migration and record it"""
        checksum = hashlib.sha256(up_sql.encode('utf-8')).hexdigest()

        conn = self.get_connection()
        cur = conn.cursor()

        try:
            # Run the migration
            cur.execute(up_sql)

            # Record the migration
            cur.execute(f"""
                INSERT INTO {self.migrations_table} (version, name, checksum)
                VALUES (%s, %s, %s)
            """, (version, name, checksum))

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
        """Apply all pending migrations up to target_version (default: all)"""
        self.init_migrations_table()

        current_version = self.get_current_version()

        versions = []
        for filename in self.get_migration_files():
            match = _VERSION_PREFIX.match(filename)
            if not match:
                logger.warning(f"⚠️ Skipping migration without numeric prefix: {filename}")
                continue
            versions.append(int(match.group(1)))

        if target_version is None:
            target = max(versions) if versions else current_version
        else:
            target = target_version

        logger.info(f"Current version: {current_version}, Target: {target}")

        applied_count = 0
        for filename in self.get_migration_files():
            match = _VERSION_PREFIX.match(filename)
            if not match:
                continue

            version = int(match.group(1))
            if version <= current_version or version > target:
                continue

            filepath = os.path.join(self.migrations_dir, filename)
            with open(filepath, 'r') as f:
                content = f.read()

            # Extract UP section (between "-- UP Migration" and "-- DOWN Migration")
            up_section = content.split('-- DOWN Migration')[0].replace('-- UP Migration', '')

            try:
                self.run_migration(version, filename[:-4], up_section)
                applied_count += 1
            except Exception as e:
                logger.error(f"Migration {filename} failed: {e}")
                break

        logger.info(f"✅ Applied {applied_count} migrations")
        return applied_count

    def generate_initial_schema(self):
        """Generate initial schema migration from existing schema.sql"""
        with open(os.path.join(BASE_DIR, 'schema.sql'), 'r') as f:
            schema_sql = f.read()

        # Create initial migration
        self.create_migration(
            "initial_schema",
            schema_sql,
            "DROP TABLE IF EXISTS users, menu_items, inventory_items, customers, "
            "kitchen_orders, daily_sales, branches, restaurant_info CASCADE;"
        )

        logger.info("✅ Initial schema migration created")
