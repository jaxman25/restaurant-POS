# migrate_inventory_fk.py
import psycopg2
from dotenv import load_dotenv
import os

load_dotenv()

def migrate_foreign_key():
    """Update foreign key constraint to CASCADE on delete"""
    
    conn = psycopg2.connect(
        dbname=os.getenv('DB_NAME', 'restaurant_pos'),
        user=os.getenv('DB_USER', 'postgres'),
        password=os.getenv('DB_PASSWORD', 'postgres'),
        host=os.getenv('DB_HOST', 'localhost'),
        port=os.getenv('DB_PORT', '5432')
    )
    cur = conn.cursor()
    
    try:
        print("=" * 50)
        print("🔄 Migrating Inventory Foreign Key Constraint")
        print("=" * 50)
        
        # Check current constraint
        cur.execute("""
            SELECT conname 
            FROM pg_constraint 
            WHERE conrelid = 'inventory_transactions'::regclass 
            AND confrelid = 'inventory_items'::regclass
        """)
        
        constraints = cur.fetchall()
        print(f"📊 Found {len(constraints)} foreign key constraints")
        
        # Drop existing foreign key constraint
        if constraints:
            for constraint in constraints:
                constraint_name = constraint[0]
                print(f"📝 Dropping constraint: {constraint_name}")
                cur.execute(f"ALTER TABLE inventory_transactions DROP CONSTRAINT {constraint_name} CASCADE")
        
        # Add new constraint with CASCADE
        print("📝 Adding new constraint with ON DELETE CASCADE")
        cur.execute("""
            ALTER TABLE inventory_transactions 
            ADD CONSTRAINT inventory_transactions_item_id_fkey 
            FOREIGN KEY (item_id) 
            REFERENCES inventory_items(id) 
            ON DELETE CASCADE
        """)
        
        conn.commit()
        print("✅ Migration completed successfully!")
        
    except Exception as e:
        print(f"❌ Error: {e}")
        conn.rollback()
    finally:
        cur.close()
        conn.close()

def check_item_dependencies(item_id):
    """Check if an item has dependencies before deletion"""
    conn = psycopg2.connect(
        dbname=os.getenv('DB_NAME', 'restaurant_pos'),
        user=os.getenv('DB_USER', 'postgres'),
        password=os.getenv('DB_PASSWORD', 'postgres'),
        host=os.getenv('DB_HOST', 'localhost'),
        port=os.getenv('DB_PORT', '5432')
    )
    cur = conn.cursor()
    
    try:
        # Check transactions
        cur.execute("SELECT COUNT(*) FROM inventory_transactions WHERE item_id = %s", (item_id,))
        transaction_count = cur.fetchone()[0]
        
        # Get item name
        cur.execute("SELECT name FROM inventory_items WHERE id = %s", (item_id,))
        item = cur.fetchone()
        item_name = item[0] if item else "Unknown"
        
        # Check recipe ingredients
        if item_name != "Unknown":
            cur.execute("SELECT COUNT(*) FROM recipe_ingredients WHERE inventory_item_name = %s", (item_name,))
            recipe_count = cur.fetchone()[0]
        else:
            recipe_count = 0
        
        print(f"\n📊 Item ID {item_id} - {item_name}:")
        print(f"   - Transactions: {transaction_count}")
        print(f"   - Used in Recipes: {recipe_count}")
        
        return {
            'item_id': item_id,
            'item_name': item_name,
            'transactions': transaction_count,
            'recipes': recipe_count
        }
        
    except Exception as e:
        print(f"❌ Error: {e}")
        return None
    finally:
        cur.close()
        conn.close()

if __name__ == "__main__":
    import sys
    
    if len(sys.argv) > 1 and sys.argv[1] == "--check":
        if len(sys.argv) > 2:
            item_id = int(sys.argv[2])
            check_item_dependencies(item_id)
        else:
            print("Usage: python migrate_inventory_fk.py --check <item_id>")
    else:
        migrate_foreign_key()