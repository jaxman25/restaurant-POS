"""Inventory, stock receiving and transactions."""
import uuid

from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('inventory', __name__)

@bp.route('/api/inventory', methods=['GET'])
@login_required
@granular_permission_required('inventory.view')
def get_inventory_granular():
    """Get inventory items - checks granular permissions"""
    conn = None
    try:
        logger.info("GET /api/inventory called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'inventory': []}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT id, name, stock, unit, reorder, cost, status, category, branch_id, created_at, updated_at 
                FROM inventory_items 
                WHERE branch_id = %s
                ORDER BY name
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT id, name, stock, unit, reorder, cost, status, category, branch_id, created_at, updated_at 
                FROM inventory_items 
                ORDER BY name
            """)
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        inventory_list = []
        for item in items:
            inventory_item = dict(item)
            if 'stock' in inventory_item and inventory_item['stock'] is not None:
                inventory_item['stock'] = round(float(str(inventory_item['stock'])), 3)
            if 'cost' in inventory_item and inventory_item['cost'] is not None:
                inventory_item['cost'] = round(float(str(inventory_item['cost'])), 2)
            if 'reorder' in inventory_item and inventory_item['reorder'] is not None:
                inventory_item['reorder'] = int(inventory_item['reorder'])
            inventory_list.append(inventory_item)
        
        logger.info(f"✅ Returning {len(inventory_list)} inventory items")
        return jsonify({'success': True, 'inventory': inventory_list})
        
    except Exception as e:
        logger.error(f"Error getting inventory: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e), 'inventory': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/inventory', methods=['POST'])
@login_required
@granular_permission_required('inventory.add')
def add_inventory_item_granular():
    """Add inventory item - requires add permission"""
    conn = None
    try:
        data = request.json
        logger.info(f"📦 Adding inventory item: {data}")
        
        # Validate required fields
        name = data.get('name', '').strip()
        if not name:
            return jsonify({'success': False, 'error': 'Item name is required'}), 400
        
        unit = data.get('unit', 'piece')
        reorder = data.get('reorder', 10)
        cost = data.get('cost', 0)
        stock = data.get('stock', 0)
        category = data.get('category', 'Other')
        
        # Convert to proper types with precision
        try:
            reorder = int(reorder)
            cost = round(float(cost), 2)
            stock = round(float(stock), 3)
        except (ValueError, TypeError) as e:
            return jsonify({'success': False, 'error': f'Invalid number format: {e}'}), 400
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        logger.info(f"Branch ID: {branch_id}")
        
        # Check if item already exists in this branch
        cur.execute("""
            SELECT id FROM inventory_items 
            WHERE LOWER(name) = LOWER(%s) AND branch_id = %s
        """, (name, branch_id))
        
        existing = cur.fetchone()
        if existing:
            cur.close()
            return jsonify({'success': False, 'error': f'Item "{name}" already exists in inventory'}), 400
        
        # Insert the item with precise stock value
        cur.execute("""
            INSERT INTO inventory_items (name, stock, unit, reorder, cost, status, category, branch_id)
            VALUES (%s, %s, %s, %s, %s, 'out', %s, %s)
            RETURNING id
        """, (name, stock, unit, reorder, cost, category, branch_id))
        
        result = cur.fetchone()
        item_id = result['id']
        
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Inventory item created: {name} (ID: {item_id}, Branch: {branch_id}, Stock: {stock})")
        
        return jsonify({
            'success': True, 
            'id': item_id,
            'message': f'Item "{name}" added successfully'
        })
        
    except Exception as e:
        logger.error(f"Error adding inventory item: {e}")
        import traceback
        traceback.print_exc()
        if conn:
            try:
                conn.rollback()
            except:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/inventory/<int:item_id>/receive', methods=['POST'])
@login_required
@granular_permission_required('inventory.receive')
def receive_inventory_granular(item_id):
    """Receive stock - requires receive permission"""
    conn = None
    try:
        data = request.json
        quantity = data.get('quantity')
        
        # Validate quantity
        is_valid, error = Validator.validate_quantity(quantity)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        staff_name = session.get('user_name', 'System')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Start transaction
        conn.autocommit = False
        
        try:
            # Get current item with lock for update (prevents race conditions)
            cur.execute("""
                SELECT id, name, stock, unit, cost FROM inventory_items 
                WHERE id = %s 
                FOR UPDATE
            """, (item_id,))
            
            item = cur.fetchone()
            if not item:
                conn.rollback()
                return jsonify({'success': False, 'error': 'Item not found'}), 404
            
            # Convert Decimal to float with proper precision
            current_stock = float(str(item['stock'])) if isinstance(item['stock'], Decimal) else float(item['stock'])
            qty_to_add = float(quantity)
            
            # Calculate new stock with rounding to avoid floating point artifacts
            new_stock = round(current_stock + qty_to_add, 3)
            
            # Update stock with optimistic check
            cur.execute("""
                UPDATE inventory_items 
                SET stock = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s AND stock = %s
                RETURNING stock
            """, (new_stock, item_id, current_stock))
            
            updated_row = cur.fetchone()
            if not updated_row:
                raise Exception("Inventory conflict - someone else updated this item")
            
            # Record transaction
            # Millisecond + item id collides when the same item is received twice
            # in one millisecond, which is a double submit away.
            transaction_id = f"{int(datetime.now().timestamp() * 1000)}{item_id}{uuid.uuid4().hex[:8]}"
            timestamp_str = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
            
            # branch_id is required here: the history view filters by it, so a
            # received row without one never appears.
            cur.execute("""
                INSERT INTO inventory_transactions
                    (id, item_id, item_name, quantity, type, staff, timestamp, unit, cost_per_unit, branch_id)
                VALUES (%s, %s, %s, %s, 'received', %s, %s, %s, %s, %s)
            """, (
                transaction_id,
                item_id,
                item['name'],
                round(qty_to_add, 3),
                staff_name,
                timestamp_str,
                item['unit'],
                float(str(item['cost'])) if item['cost'] else 0,
                session.get('branch_id')
            ))
            
            # Commit transaction - release lock
            conn.commit()
            
            logger.info(f"Received {round(qty_to_add, 3)} {item['unit']} of {item['name']} (New stock: {new_stock})")
            return jsonify({'success': True, 'new_stock': float(new_stock)})
            
        except Exception as e:
            logger.error(f"Error receiving stock: {e}")
            if conn:
                try:
                    conn.rollback()
                except:
                    pass
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        logger.error(f"Error receiving stock: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            try:
                # Reset autocommit to default
                conn.autocommit = True
                # Only rollback if there's an active transaction
                try:
                    if conn.get_transaction_status() != 0:
                        conn.rollback()
                except:
                    pass
            except Exception as reset_error:
                logger.warning(f"Error resetting connection: {reset_error}")
            finally:
                release_db_connection(conn)


@bp.route('/api/inventory/transactions', methods=['GET'])
@login_required
@granular_permission_required('inventory.view_transactions')
def get_inventory_transactions():
    """Get inventory transactions for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'transactions': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT * FROM inventory_transactions 
                WHERE branch_id = %s 
                ORDER BY created_at DESC 
                LIMIT 200
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT * FROM inventory_transactions 
                ORDER BY created_at DESC 
                LIMIT 200
            """)
        
        transactions = cur.fetchall()
        cur.close()
        
        # Convert to list of dicts
        transactions_list = [dict(t) for t in transactions]
        
        return jsonify({'success': True, 'transactions': transactions_list})
        
    except Exception as e:
        logger.error(f"Error getting inventory transactions: {e}")
        return jsonify({'success': False, 'error': str(e), 'transactions': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/inventory/<int:item_id>', methods=['DELETE'])
@login_required
@granular_permission_required('inventory.delete')
def delete_inventory_item_granular(item_id):
    """Delete inventory item - requires delete permission"""
    conn = None
    try:
        logger.info(f"DELETE /api/inventory/{item_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        conn.autocommit = False  # Start transaction
        
        try:
            # Get current branch ID from session
            branch_id = session.get('branch_id')
            if not branch_id:
                return jsonify({'success': False, 'error': 'No branch selected'}), 400
            
            # First, check if the item exists AND belongs to current branch
            cur.execute("SELECT id, name FROM inventory_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
            item = cur.fetchone()
            if not item:
                conn.rollback()
                return jsonify({'success': False, 'error': 'Inventory item not found'}), 404
            
            item_name = item['name']
            logger.info(f"📦 Deleting inventory item: {item_name} (ID: {item_id})")
            
            # Check for recipe references
            cur.execute("""
                SELECT ri.id, m.name as menu_item_name
                FROM recipe_ingredients ri
                JOIN menu_items m ON ri.menu_item_id = m.id
                WHERE ri.inventory_item_id = %s
            """, (item_id,))
            
            recipe_refs = cur.fetchall()
            
            if recipe_refs:
                logger.info(f"Found {len(recipe_refs)} recipe references for {item_name}")
                
                # Delete all recipe ingredient references FIRST
                cur.execute("DELETE FROM recipe_ingredients WHERE inventory_item_id = %s", (item_id,))
                logger.info(f"✅ Deleted {len(recipe_refs)} recipe references")
            
            # Check for inventory transactions
            cur.execute("SELECT COUNT(*) as count FROM inventory_transactions WHERE item_id = %s", (item_id,))
            transaction_count = cur.fetchone()['count']
            
            if transaction_count > 0:
                logger.info(f"Deleting {transaction_count} transactions for item {item_id}")
                cur.execute("DELETE FROM inventory_transactions WHERE item_id = %s", (item_id,))
            
            # Now delete the inventory item (with branch check for security)
            cur.execute("DELETE FROM inventory_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
            
            # Check if the item was actually deleted
            if cur.rowcount == 0:
                conn.rollback()
                return jsonify({'success': False, 'error': 'Failed to delete inventory item'}), 500
            
            conn.commit()
            cur.close()
            
            logger.info(f"✅ Inventory item '{item_name}' (ID: {item_id}) deleted successfully")
            
            return jsonify({
                'success': True, 
                'message': f'Item "{item_name}" deleted successfully',
                'recipe_refs_deleted': len(recipe_refs) if recipe_refs else 0,
                'transactions_deleted': transaction_count
            })
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Transaction failed: {e}")
            raise e
            
    except Exception as e:
        logger.error(f"Error deleting inventory item: {e}")
        import traceback
        traceback.print_exc()
        
        # Check if it's a foreign key constraint error
        error_msg = str(e)
        if "foreign key constraint" in error_msg.lower():
            return jsonify({
                'success': False, 
                'error': 'Cannot delete this item because it is used in recipes. Please remove it from all recipes first, or contact administrator.'
            }), 400
        
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)


@bp.route('/api/inventory/available-for-recipe', methods=['GET'])
@login_required
@granular_permission_required('inventory.view')
def get_available_inventory_for_recipe():
    """Get inventory items available to add as ingredients"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        cur.execute("""
            SELECT id, name, stock, unit, cost, status, category
            FROM inventory_items 
            WHERE branch_id = %s
            ORDER BY category, name
        """, (branch_id,))
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        items_list = []
        for item in items:
            item_dict = dict(item)
            if 'stock' in item_dict:
                item_dict['stock'] = float(item_dict['stock'])
            if 'cost' in item_dict and item_dict['cost']:
                item_dict['cost'] = float(item_dict['cost'])
            items_list.append(item_dict)
        
        return jsonify({'success': True, 'items': items_list})
        
    except Exception as e:
        logger.error(f"Error getting available inventory: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
