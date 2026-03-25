from flask import Flask, jsonify, request, render_template, send_from_directory, session
from flask_cors import CORS
from db import get_db_connection, release_db_connection
from datetime import datetime, timedelta
import json
import os
import hashlib
import re
import secrets
import logging
import sys
from functools import wraps

# =============================================
# LOGGING CONFIGURATION
# =============================================

if not os.path.exists('logs'):
    os.makedirs('logs')
    print("📁 Created logs directory")

logging.basicConfig(
    level=logging.DEBUG,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler(f'logs/app_{datetime.now().strftime("%Y%m%d")}.log', encoding='utf-8'),
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger(__name__)
logger.info("Restaurant POS System starting up...")

# =============================================
# APP CONFIGURATION
# =============================================

app = Flask(__name__)

# Use environment variable for secret key, or generate one for development
app.secret_key = os.environ.get('SECRET_KEY', secrets.token_hex(32))

# Session configuration
app.config.update(
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=os.environ.get('PRODUCTION', 'false').lower() == 'true',
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8)
)

CORS(app, supports_credentials=True)

# =============================================
# HELPER FUNCTIONS
# =============================================

def hash_pin(pin):
    """Hash PIN using SHA-256 with salt"""
    return hashlib.sha256(f"{pin}POS-System-v1".encode()).hexdigest()

def validate_positive_number(value, name, allow_zero=False):
    """Validate that a value is a positive number"""
    try:
        num = float(value)
        if allow_zero and num == 0:
            return num, None
        if num <= 0:
            return None, f"{name} must be greater than 0"
        return num, None
    except (TypeError, ValueError):
        return None, f"{name} must be a valid number"
    except Exception:
        return None, f"{name} is invalid"

def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'success': False, 'error': 'Not authenticated'}), 401
        return f(*args, **kwargs)
    return decorated_function

def permission_required(permission):
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if 'user_id' not in session:
                return jsonify({'success': False, 'error': 'Not authenticated'}), 401
            user_permissions = session.get('permissions', {})
            if not user_permissions.get(permission, False):
                return jsonify({'success': False, 'error': 'Permission denied'}), 403
            return f(*args, **kwargs)
        return decorated_function
    return decorator

# =============================================
# STATIC ROUTES
# =============================================

@app.route('/static/<path:path>')
def serve_static(path):
    """Serve static files (CSS, JS, images)"""
    return send_from_directory('static', path)

# =============================================
# ALL API ROUTES - MUST COME BEFORE CATCH-ALL
# =============================================

# =============================================
# AUTHENTICATION API
# =============================================

@app.route('/api/auth/login', methods=['POST'])
def login():
    """Login with PIN"""
    conn = None
    try:
        data = request.json
        pin = data.get('pin')
        
        if not pin:
            return jsonify({'success': False, 'error': 'PIN required'}), 400
        
        pin_hash = hash_pin(pin)
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT id, name, email, role, permissions, created_at 
            FROM users 
            WHERE pin_hash = %s
        """, (pin_hash,))
        
        user = cur.fetchone()
        cur.close()
        
        if user:
            session['user_id'] = user['id']
            session['user_name'] = user['name']
            session['user_role'] = user['role']
            session['permissions'] = user['permissions']
            session.permanent = True
            
            return jsonify({
                'success': True,
                'user': {
                    'id': user['id'],
                    'name': user['name'],
                    'role': user['role'],
                    'permissions': user['permissions']
                }
            })
        else:
            return jsonify({'success': False, 'error': 'Invalid PIN'}), 401
            
    except Exception as e:
        logger.error(f"Login error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/auth/logout', methods=['POST'])
def logout():
    """Logout user"""
    session.clear()
    return jsonify({'success': True})

@app.route('/api/auth/me', methods=['GET'])
def get_current_user():
    """Get current authenticated user"""
    if 'user_id' in session:
        return jsonify({
            'authenticated': True,
            'user': {
                'id': session['user_id'],
                'name': session['user_name'],
                'role': session['user_role'],
                'permissions': session['permissions']
            }
        })
    else:
        return jsonify({'authenticated': False}), 401

@app.route('/api/auth/change-pin', methods=['POST'])
@login_required
def change_pin():
    """Change user PIN with verification"""
    conn = None
    try:
        data = request.json
        current_pin = data.get('currentPin')
        new_pin = data.get('newPin')
        user_id = session['user_id']
        
        if not current_pin or not new_pin:
            return jsonify({'success': False, 'error': 'Current PIN and new PIN required'}), 400
        
        if len(new_pin) != 4 or not new_pin.isdigit():
            return jsonify({'success': False, 'error': 'New PIN must be 4 digits'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current user's PIN hash
        cur.execute("SELECT pin_hash FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        
        if not user:
            return jsonify({'success': False, 'error': 'User not found'}), 404
        
        # Verify current PIN
        current_hash = hash_pin(current_pin)
        
        if current_hash != user['pin_hash']:
            return jsonify({'success': False, 'error': 'Current PIN is incorrect'}), 401
        
        # Check if new PIN already exists
        new_hash = hash_pin(new_pin)
        cur.execute("SELECT id FROM users WHERE pin_hash = %s AND id != %s", (new_hash, user_id))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'PIN already in use by another user'}), 400
        
        # Update to new PIN
        cur.execute("UPDATE users SET pin_hash = %s WHERE id = %s", (new_hash, user_id))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error changing PIN: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# SETUP API
# =============================================

@app.route('/api/setup/status', methods=['GET'])
def get_setup_status():
    """Check if system has been set up"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'has_users': False}), 200
        
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) as count FROM users")
        result = cur.fetchone()
        count = result['count'] if result else 0
        cur.close()
        
        return jsonify({'has_users': count > 0})
        
    except Exception as e:
        logger.error(f"Error checking setup status: {e}")
        return jsonify({'has_users': False}), 200
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/setup/init', methods=['POST'])
def initialize_system():
    """Initialize system with admin user and restaurant info"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        pin_hash = hash_pin(data['admin']['pin'])
        
        # Create admin user with hashed PIN
        cur.execute("""
            INSERT INTO users (id, name, pin_hash, email, role, permissions)
            VALUES (1, %s, %s, %s, 'admin', %s::jsonb)
            ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            pin_hash = EXCLUDED.pin_hash,
            email = EXCLUDED.email,
            role = EXCLUDED.role,
            permissions = EXCLUDED.permissions
        """, (
            data['admin']['name'],
            pin_hash,
            data['admin'].get('email', ''),
            json.dumps({
                'pos': True,
                'kitchen': True,
                'inventory': True,
                'reports': True,
                'settings': True,
                'manageUsers': True
            })
        ))
        
        # Create restaurant info
        cur.execute("""
            INSERT INTO restaurant_info (id, name, address, city, state, zip, phone, tax_rate)
            VALUES (1, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            address = EXCLUDED.address,
            city = EXCLUDED.city,
            state = EXCLUDED.state,
            zip = EXCLUDED.zip,
            phone = EXCLUDED.phone,
            tax_rate = EXCLUDED.tax_rate
        """, (
            data['restaurant']['name'],
            data['restaurant'].get('address', ''),
            data['restaurant'].get('city', ''),
            data['restaurant'].get('state', ''),
            data['restaurant'].get('zip', ''),
            data['restaurant'].get('phone', ''),
            data['restaurant']['taxRate']
        ))
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Setup error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# RESTAURANT INFO API
# =============================================

@app.route('/api/restaurant/info', methods=['GET'])
def get_restaurant_info():
    """Get restaurant information"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({
                'name': '',
                'address': '',
                'city': '',
                'state': '',
                'zip': '',
                'phone': '',
                'tax_rate': 16.0,
                'logo': None
            })
        
        cur = conn.cursor()
        cur.execute("SELECT * FROM restaurant_info WHERE id = 1")
        info = cur.fetchone()
        cur.close()
        
        if info:
            return jsonify(info)
        else:
            return jsonify({
                'name': '',
                'address': '',
                'city': '',
                'state': '',
                'zip': '',
                'phone': '',
                'tax_rate': 16.0,
                'logo': None
            })
            
    except Exception as e:
        logger.error(f"Error getting restaurant info: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/restaurant/info', methods=['POST'])
@login_required
@permission_required('settings')
def update_restaurant_info():
    """Update restaurant information"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            INSERT INTO restaurant_info (id, name, address, city, state, zip, phone, tax_rate, logo)
            VALUES (1, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            address = EXCLUDED.address,
            city = EXCLUDED.city,
            state = EXCLUDED.state,
            zip = EXCLUDED.zip,
            phone = EXCLUDED.phone,
            tax_rate = EXCLUDED.tax_rate,
            logo = EXCLUDED.logo
        """, (
            data.get('name'),
            data.get('address'),
            data.get('city'),
            data.get('state'),
            data.get('zip'),
            data.get('phone'),
            data.get('tax_rate', 16.0),
            data.get('logo')
        ))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating restaurant info: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# MENU ITEMS API
# =============================================

@app.route('/api/menu-items', methods=['GET'])
def get_menu_items():
    """Get all menu items"""
    conn = None
    try:
        logger.info("GET /api/menu-items called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'items': []}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT id, name, price, category FROM menu_items ORDER BY category, name")
        items = cur.fetchall()
        cur.close()
        
        logger.info(f"Found {len(items)} menu items")
        return jsonify({'success': True, 'items': items})
        
    except Exception as e:
        logger.error(f"Error getting menu items: {e}")
        return jsonify({'success': False, 'error': str(e), 'items': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/menu-items', methods=['POST'])
@login_required
@permission_required('settings')
def add_menu_item():
    """Add a new menu item"""
    conn = None
    try:
        data = request.json
        
        # Validate required fields
        if not data.get('name'):
            return jsonify({'success': False, 'error': 'Item name is required'}), 400
        
        if not data.get('price') or float(data['price']) <= 0:
            return jsonify({'success': False, 'error': 'Valid price is required'}), 400
        
        if not data.get('category'):
            return jsonify({'success': False, 'error': 'Category is required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if item already exists
        cur.execute("SELECT id FROM menu_items WHERE LOWER(name) = LOWER(%s)", (data['name'],))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Menu item already exists'}), 400
        
        cur.execute("""
            INSERT INTO menu_items (name, price, category)
            VALUES (%s, %s, %s)
            RETURNING id
        """, (data['name'], data['price'], data['category']))
        
        item_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"Menu item created with ID: {item_id}")
        return jsonify({'success': True, 'id': item_id})
        
    except Exception as e:
        logger.error(f"Error adding menu item: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/menu-items/<int:item_id>', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_menu_item(item_id):
    """Delete a menu item"""
    conn = None
    try:
        logger.info(f"DELETE /api/menu-items/{item_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if item exists
        cur.execute("SELECT id FROM menu_items WHERE id = %s", (item_id,))
        if not cur.fetchone():
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404
        
        cur.execute("DELETE FROM menu_items WHERE id = %s", (item_id,))
        conn.commit()
        cur.close()
        
        logger.info(f"Menu item {item_id} deleted successfully")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting menu item: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# INVENTORY API
# =============================================

@app.route('/api/inventory', methods=['GET'])
@login_required
def get_inventory():
    """Get all inventory items"""
    conn = None
    try:
        logger.info("GET /api/inventory called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'inventory': []}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT * FROM inventory_items ORDER BY name")
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float for JSON serialization
        inventory_list = []
        for item in items:
            inventory_item = dict(item)
            if 'stock' in inventory_item and inventory_item['stock'] is not None:
                inventory_item['stock'] = float(inventory_item['stock'])
            if 'cost' in inventory_item and inventory_item['cost'] is not None:
                inventory_item['cost'] = float(inventory_item['cost'])
            inventory_list.append(inventory_item)
        
        return jsonify({'success': True, 'inventory': inventory_list})
        
    except Exception as e:
        logger.error(f"Error getting inventory: {e}")
        return jsonify({'success': False, 'error': str(e), 'inventory': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/inventory', methods=['POST'])
@login_required
@permission_required('inventory')
def add_inventory_item():
    """Add a new inventory item"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if item already exists
        cur.execute("SELECT id FROM inventory_items WHERE LOWER(name) = LOWER(%s)", (data['name'],))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Item already exists'}), 400
        
        cur.execute("""
            INSERT INTO inventory_items (name, stock, unit, reorder, cost, status)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            data['name'],
            data.get('stock', 0),
            data['unit'],
            data['reorder'],
            data['cost'],
            'out'
        ))
        
        item_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'id': item_id})
        
    except Exception as e:
        logger.error(f"Error adding inventory item: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/inventory/<int:item_id>/receive', methods=['POST'])
@login_required
@permission_required('inventory')
def receive_inventory(item_id):
    """Receive stock for an inventory item"""
    conn = None
    try:
        data = request.json
        quantity = data.get('quantity')
        
        # Validate quantity
        if quantity is None:
            return jsonify({'success': False, 'error': 'Quantity is required'}), 400
        
        try:
            quantity = float(quantity)
        except (TypeError, ValueError):
            return jsonify({'success': False, 'error': 'Quantity must be a valid number'}), 400
        
        if quantity <= 0:
            return jsonify({'success': False, 'error': 'Quantity must be greater than 0'}), 400
        
        staff_name = session.get('user_name', 'System')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current stock
        cur.execute("SELECT stock, name, unit FROM inventory_items WHERE id = %s", (item_id,))
        item = cur.fetchone()
        if not item:
            return jsonify({'success': False, 'error': 'Item not found'}), 404
        
        # Convert Decimal to float for calculation
        current_stock = float(item['stock']) if item['stock'] else 0.0
        
        # Calculate new stock
        new_stock = current_stock + quantity
        
        # Update stock - use a simple update without relying on Python arithmetic
        cur.execute("""
            UPDATE inventory_items 
            SET stock = stock + %s
            WHERE id = %s
        """, (quantity, item_id))
        
        # Record transaction
        transaction_id = f"{int(datetime.now().timestamp())}{item_id}"
        timestamp_str = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
        
        cur.execute("""
            INSERT INTO inventory_transactions (id, item_id, item_name, quantity, type, staff, timestamp)
            VALUES (%s, %s, %s, %s, 'received', %s, %s)
        """, (
            transaction_id, 
            item_id, 
            item['name'], 
            quantity, 
            staff_name, 
            timestamp_str
        ))
        
        conn.commit()
        cur.close()
        
        logger.info(f"Received {quantity} of {item['name']} (ID: {item_id})")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error receiving stock: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/inventory/<int:item_id>', methods=['DELETE'])
@login_required
@permission_required('inventory')
def delete_inventory_item(item_id):
    """Delete an inventory item"""
    conn = None
    try:
        logger.info(f"DELETE /api/inventory/{item_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # First, check if the item exists
        cur.execute("SELECT id, name FROM inventory_items WHERE id = %s", (item_id,))
        item = cur.fetchone()
        if not item:
            return jsonify({'success': False, 'error': 'Inventory item not found'}), 404
        
        # Check if there are any transactions referencing this item
        cur.execute("SELECT COUNT(*) as count FROM inventory_transactions WHERE item_id = %s", (item_id,))
        transaction_count = cur.fetchone()['count']
        
        if transaction_count > 0:
            # Option 1: Delete transactions first (cascade)
            logger.info(f"Deleting {transaction_count} transactions for item {item_id}")
            cur.execute("DELETE FROM inventory_transactions WHERE item_id = %s", (item_id,))
        
        # Now delete the inventory item
        cur.execute("DELETE FROM inventory_items WHERE id = %s", (item_id,))
        
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Inventory item {item_id} ({item['name']}) deleted successfully")
        return jsonify({'success': True, 'message': f'Item "{item["name"]}" deleted successfully'})
        
    except Exception as e:
        logger.error(f"Error deleting inventory item: {e}")
        if conn:
            conn.rollback()
        
        # Check if it's a foreign key constraint error
        error_msg = str(e)
        if "foreign key constraint" in error_msg.lower() or "violates foreign key" in error_msg.lower():
            return jsonify({
                'success': False, 
                'error': 'Cannot delete this item because it has existing transactions. Please delete related transactions first or contact administrator.'
            }), 400
        
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# ORDERS API
# =============================================

@app.route('/api/orders', methods=['POST'])
@login_required
def create_order():
    """Create a new order"""
    conn = None
    try:
        data = request.json
        staff_name = session['user_name']
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        order_id = int(datetime.now().timestamp() * 1000)
        now = datetime.now()
        
        # Determine table display
        if data['table'] == 'takeout':
            table_display = 'Takeout'
        elif data['table'] == 'delivery':
            table_display = 'Delivery'
        else:
            table_display = f"Table {data['table']}"
        
        # Group items for kitchen
        item_map = {}
        for item in data['items']:
            if item['name'] in item_map:
                item_map[item['name']] += 1
            else:
                item_map[item['name']] = 1
        
        items_json = [{'name': name, 'quantity': qty} for name, qty in item_map.items()]
        
        # Insert into kitchen_orders
        cur.execute("""
            INSERT INTO kitchen_orders (id, table_number, time, status, created_by, items)
            VALUES (%s, %s, %s, %s, %s, %s::jsonb)
        """, (
            order_id,
            table_display,
            now.strftime('%I:%M %p'),
            'new',
            staff_name,
            json.dumps(items_json)
        ))
        
        # Format date for storage
        date_str = f"{now.month}/{now.day}/{now.year}"
        timestamp_str = now.strftime('%m/%d/%Y, %I:%M:%S %p')
        
        # Insert into daily_sales
        cur.execute("""
            INSERT INTO daily_sales (date, hour, total, items, table_number, payment_method, staff, tip, tendered, change, timestamp)
            VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s)
        """, (
            date_str,
            now.hour,
            data['total'],
            json.dumps(data['items']),
            data['table'],
            data['paymentMethod'],
            staff_name,
            data.get('tip', 0),
            data.get('tendered'),
            data.get('change'),
            timestamp_str
        ))
        
        # Update customer points if customer was selected
        if data.get('customer'):
            cur.execute("""
                UPDATE customers 
                SET loyalty_points = loyalty_points + %s,
                    total_spent = total_spent + %s,
                    visit_count = visit_count + 1
                WHERE id = %s
            """, (
                data['customer'].get('pointsEarned', 0),
                data['total'],
                data['customer']['id']
            ))
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'order_id': order_id})
        
    except Exception as e:
        logger.error(f"Error creating order: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# KITCHEN ORDERS API
# =============================================

@app.route('/api/kitchen-orders', methods=['GET'])
@login_required
def get_kitchen_orders():
    """Get active kitchen orders"""
    conn = None
    try:
        logger.info("GET /api/kitchen-orders called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'orders': []}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT * FROM kitchen_orders 
            WHERE status IN ('new', 'preparing')
            ORDER BY 
                CASE status 
                    WHEN 'new' THEN 1 
                    WHEN 'preparing' THEN 2 
                    ELSE 3 
                END,
                id DESC
        """)
        orders = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'orders': orders})
        
    except Exception as e:
        logger.error(f"Error getting kitchen orders: {e}")
        return jsonify({'success': False, 'error': str(e), 'orders': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/kitchen-orders/<int:order_id>/status', methods=['PUT'])
@login_required
def update_order_status(order_id):
    """Update kitchen order status"""
    conn = None
    try:
        data = request.json
        new_status = data.get('status')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            UPDATE kitchen_orders 
            SET status = %s
            WHERE id = %s
        """, (new_status, order_id))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating order status: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/kitchen-orders/completed', methods=['DELETE'])
@login_required
@permission_required('reports')
def clear_completed_orders():
    """Clear completed kitchen orders"""
    conn = None
    try:
        logger.info("DELETE /api/kitchen-orders/completed called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Delete orders with status 'ready', 'completed', or 'done'
        cur.execute("""
            DELETE FROM kitchen_orders 
            WHERE status IN ('ready', 'completed', 'done')
            RETURNING id
        """)
        
        deleted_count = cur.rowcount
        deleted_ids = [row['id'] for row in cur.fetchall()]
        
        conn.commit()
        cur.close()
        
        return jsonify({
            'success': True, 
            'deleted_count': deleted_count,
            'deleted_ids': deleted_ids,
            'message': f'Cleared {deleted_count} completed orders'
        })
        
    except Exception as e:
        logger.error(f"Error clearing completed orders: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# CUSTOMERS API
# =============================================

@app.route('/api/customers', methods=['GET'])
@login_required
def get_customers():
    """Get all customers"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'customers': []}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT * FROM customers ORDER BY name")
        customers = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'customers': customers})
        
    except Exception as e:
        logger.error(f"Error getting customers: {e}")
        return jsonify({'success': False, 'error': str(e), 'customers': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers', methods=['POST'])
@login_required
def create_customer():
    """Create a new customer"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        customer_id = int(datetime.now().timestamp() * 1000)
        
        cur.execute("""
            INSERT INTO customers (id, name, phone, email, birthday, loyalty_points, total_spent, visit_count)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            customer_id,
            data['name'],
            data.get('phone'),
            data.get('email'),
            data.get('birthday'),
            data.get('loyaltyPoints', 0),
            data.get('totalSpent', 0),
            data.get('visitCount', 0)
        ))
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'id': customer_id})
        
    except Exception as e:
        logger.error(f"Error creating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>', methods=['PUT'])
@login_required
def update_customer(customer_id):
    """Update a customer"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        update_fields = []
        params = []
        
        if 'name' in data:
            update_fields.append("name = %s")
            params.append(data['name'])
        if 'phone' in data:
            update_fields.append("phone = %s")
            params.append(data['phone'])
        if 'email' in data:
            update_fields.append("email = %s")
            params.append(data['email'])
        if 'birthday' in data:
            update_fields.append("birthday = %s")
            params.append(data['birthday'])
        if 'loyaltyPoints' in data:
            update_fields.append("loyalty_points = %s")
            params.append(data['loyaltyPoints'])
        if 'totalSpent' in data:
            update_fields.append("total_spent = %s")
            params.append(data['totalSpent'])
        if 'visitCount' in data:
            update_fields.append("visit_count = %s")
            params.append(data['visitCount'])
        
        if not update_fields:
            return jsonify({'success': False, 'error': 'No fields to update'}), 400
        
        params.append(customer_id)
        query = f"UPDATE customers SET {', '.join(update_fields)} WHERE id = %s"
        
        cur.execute(query, params)
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>', methods=['DELETE'])
@login_required
def delete_customer(customer_id):
    """Delete a customer"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("DELETE FROM customers WHERE id = %s", (customer_id,))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# SALES API
# =============================================

@app.route('/api/sales', methods=['GET'])
@login_required
def get_sales():
    """Get sales data"""
    conn = None
    try:
        period = request.args.get('period', 'today')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'sales': []}), 500
        
        cur = conn.cursor()
        
        now = datetime.now()
        
        if period == 'today':
            today = f"{now.month}/{now.day}/{now.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp DESC", (today,))
            
        elif period == 'yesterday':
            yesterday = now - timedelta(days=1)
            yesterday_str = f"{yesterday.month}/{yesterday.day}/{yesterday.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp DESC", (yesterday_str,))
            
        elif period == 'week':
            week_ago = now - timedelta(days=7)
            week_ago_str = f"{week_ago.month}/{week_ago.day}/{week_ago.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp DESC", (week_ago_str,))
            
        elif period == 'month':
            month_ago = now - timedelta(days=30)
            month_ago_str = f"{month_ago.month}/{month_ago.day}/{month_ago.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp DESC", (month_ago_str,))
            
        else:
            cur.execute("SELECT * FROM daily_sales ORDER BY timestamp DESC LIMIT 100")
        
        sales = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float for JSON serialization
        sales_list = []
        for sale in sales:
            sale_dict = dict(sale)
            if 'total' in sale_dict and sale_dict['total'] is not None:
                sale_dict['total'] = float(sale_dict['total'])
            if 'tip' in sale_dict and sale_dict['tip'] is not None:
                sale_dict['tip'] = float(sale_dict['tip'])
            if 'tendered' in sale_dict and sale_dict['tendered'] is not None:
                sale_dict['tendered'] = float(sale_dict['tendered'])
            if 'change' in sale_dict and sale_dict['change'] is not None:
                sale_dict['change'] = float(sale_dict['change'])
            sales_list.append(sale_dict)
        
        return jsonify({'success': True, 'sales': sales_list})
        
    except Exception as e:
        logger.error(f"Error getting sales: {e}")
        return jsonify({'success': False, 'error': str(e), 'sales': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# USERS MANAGEMENT API
# =============================================

@app.route('/api/users', methods=['GET'])
@login_required
@permission_required('manageUsers')
def get_users():
    """Get all users"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT id, name, email, role, permissions, created_at FROM users ORDER BY id")
        users = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'users': users})
        
    except Exception as e:
        logger.error(f"Error getting users: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/users', methods=['POST'])
@login_required
@permission_required('manageUsers')
def create_user():
    """Create a new user"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        pin_hash = hash_pin(data['pin'])
        
        # Check if PIN already exists
        cur.execute("SELECT id FROM users WHERE pin_hash = %s", (pin_hash,))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'PIN already exists'}), 400
        
        cur.execute("""
            INSERT INTO users (name, pin_hash, email, role, permissions)
            VALUES (%s, %s, %s, %s, %s::jsonb)
            RETURNING id
        """, (
            data['name'],
            pin_hash,
            data.get('email', ''),
            data['role'],
            json.dumps(data['permissions'])
        ))
        
        user_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'id': user_id})
        
    except Exception as e:
        logger.error(f"Error creating user: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/users/<int:user_id>', methods=['PUT'])
@login_required
@permission_required('manageUsers')
def update_user(user_id):
    """Update a user"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        update_fields = []
        params = []
        
        if 'name' in data:
            update_fields.append("name = %s")
            params.append(data['name'])
        
        if 'pin' in data and data['pin']:
            pin_hash = hash_pin(data['pin'])
            # Check if PIN already exists
            cur.execute("SELECT id FROM users WHERE pin_hash = %s AND id != %s", (pin_hash, user_id))
            if cur.fetchone():
                return jsonify({'success': False, 'error': 'PIN already exists'}), 400
            update_fields.append("pin_hash = %s")
            params.append(pin_hash)
        
        if 'email' in data:
            update_fields.append("email = %s")
            params.append(data['email'])
        
        if 'role' in data:
            update_fields.append("role = %s")
            params.append(data['role'])
        
        if 'permissions' in data:
            update_fields.append("permissions = %s::jsonb")
            params.append(json.dumps(data['permissions']))
        
        if not update_fields:
            return jsonify({'success': False, 'error': 'No fields to update'}), 400
        
        params.append(user_id)
        query = f"UPDATE users SET {', '.join(update_fields)} WHERE id = %s"
        
        cur.execute(query, params)
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating user: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/users/<int:user_id>', methods=['DELETE'])
@login_required
@permission_required('manageUsers')
def delete_user(user_id):
    """Delete a user"""
    conn = None
    try:
        # Don't allow deleting the first admin
        if user_id == 1:
            return jsonify({'success': False, 'error': 'Cannot delete primary admin'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting user: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/users/<int:user_id>/reset-pin', methods=['POST'])
@login_required
@permission_required('manageUsers')
def reset_user_pin(user_id):
    """Reset another user's PIN"""
    conn = None
    try:
        data = request.json
        new_pin = data.get('pin')
        
        if not new_pin or len(new_pin) != 4 or not new_pin.isdigit():
            return jsonify({'success': False, 'error': 'PIN must be exactly 4 digits'}), 400
        
        if user_id == session['user_id']:
            return jsonify({'success': False, 'error': 'Use Change PIN to reset your own PIN'}), 400
        
        if user_id == 1 and session['user_role'] != 'admin':
            return jsonify({'success': False, 'error': 'Only admin can reset primary admin PIN'}), 403
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        cur.execute("SELECT id, name FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        if not user:
            return jsonify({'success': False, 'error': 'User not found'}), 404
        
        new_hash = hash_pin(new_pin)
        
        cur.execute("SELECT id FROM users WHERE pin_hash = %s AND id != %s", (new_hash, user_id))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'PIN already in use by another user'}), 400
        
        cur.execute("UPDATE users SET pin_hash = %s WHERE id = %s", (new_hash, user_id))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'message': f'PIN reset for {user["name"]}'})
        
    except Exception as e:
        logger.error(f"Error resetting PIN: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# BRANCH MANAGEMENT API
# =============================================

@app.route('/api/branches', methods=['GET'])
@login_required
def get_branches():
    """Get all branches"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'branches': []}), 500
        
        cur = conn.cursor()
        current_branch_id = session.get('branch_id')
        
        cur.execute("""
            SELECT *, (id = %s) as is_current 
            FROM branches 
            ORDER BY is_default DESC, name
        """, (current_branch_id,))
        
        branches = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'branches': branches})
        
    except Exception as e:
        logger.error(f"Error getting branches: {e}")
        return jsonify({'success': False, 'error': str(e), 'branches': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/branches', methods=['POST'])
@login_required
@permission_required('settings')
def create_branch():
    """Create a new branch"""
    conn = None
    try:
        data = request.json
        
        if not data.get('name'):
            return jsonify({'success': False, 'error': 'Branch name is required'}), 400
        
        if not data.get('code'):
            return jsonify({'success': False, 'error': 'Branch code is required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        cur.execute("SELECT id FROM branches WHERE code = %s", (data['code'],))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Branch code already exists'}), 400
        
        if data.get('is_default'):
            cur.execute("UPDATE branches SET is_default = FALSE")
        
        cur.execute("""
            INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            RETURNING id
        """, (
            data['name'],
            data['code'],
            data.get('address'),
            data.get('phone'),
            data.get('email'),
            data.get('manager'),
            data.get('is_default', False),
            json.dumps(data.get('settings', {}))
        ))
        
        branch_id = cur.fetchone()['id']
        
        cur.execute("SELECT COUNT(*) as count FROM branches")
        count = cur.fetchone()['count']
        if count == 1:
            session['branch_id'] = branch_id
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'id': branch_id})
        
    except Exception as e:
        logger.error(f"Error creating branch: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/branches/<int:branch_id>/switch', methods=['POST'])
@login_required
def switch_branch(branch_id):
    """Switch current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        cur.execute("SELECT id, name FROM branches WHERE id = %s", (branch_id,))
        branch = cur.fetchone()
        if not branch:
            return jsonify({'success': False, 'error': 'Branch not found'}), 404
        
        session['branch_id'] = branch_id
        
        cur.close()
        
        return jsonify({
            'success': True, 
            'branch': {
                'id': branch['id'],
                'name': branch['name']
            }
        })
        
    except Exception as e:
        logger.error(f"Error switching branch: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/branches/<int:branch_id>', methods=['PUT'])
@login_required
@permission_required('settings')
def update_branch(branch_id):
    """Update a branch"""
    conn = None
    try:
        data = request.json
        logger.info(f"PUT /api/branches/{branch_id} with data: {data}")
        
        # Validate required fields
        if not data.get('name'):
            return jsonify({'success': False, 'error': 'Branch name is required'}), 400
        
        if not data.get('code'):
            return jsonify({'success': False, 'error': 'Branch code is required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if branch exists
        cur.execute("SELECT id FROM branches WHERE id = %s", (branch_id,))
        if not cur.fetchone():
            return jsonify({'success': False, 'error': 'Branch not found'}), 404
        
        # Check if code already exists (if code is being changed)
        if 'code' in data:
            cur.execute("SELECT id FROM branches WHERE code = %s AND id != %s", (data['code'], branch_id))
            if cur.fetchone():
                return jsonify({'success': False, 'error': 'Branch code already exists'}), 400
        
        # Build update query
        update_fields = []
        params = []
        
        updateable_fields = ['name', 'code', 'address', 'phone', 'email', 'manager', 'is_default']
        for field in updateable_fields:
            if field in data:
                update_fields.append(f"{field} = %s")
                params.append(data[field])
        
        if 'settings' in data:
            update_fields.append("settings = %s::jsonb")
            params.append(json.dumps(data['settings']))
        
        if not update_fields:
            return jsonify({'success': False, 'error': 'No fields to update'}), 400
        
        # If setting as default, remove default from others
        if data.get('is_default'):
            cur.execute("UPDATE branches SET is_default = FALSE")
        
        update_fields.append("updated_at = CURRENT_TIMESTAMP")
        params.append(branch_id)
        
        query = f"UPDATE branches SET {', '.join(update_fields)} WHERE id = %s"
        logger.info(f"📝 Query: {query}")
        
        cur.execute(query, params)
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Branch {branch_id} updated successfully")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating branch: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/branches/<int:branch_id>', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_branch(branch_id):
    """Delete a branch"""
    conn = None
    try:
        logger.info(f"DELETE /api/branches/{branch_id} called")
        
        # Don't allow deleting the only branch
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check how many branches exist
        cur.execute("SELECT COUNT(*) as count FROM branches")
        count = cur.fetchone()['count']
        if count <= 1:
            return jsonify({'success': False, 'error': 'Cannot delete the only branch'}), 400
        
        # Check if branch exists
        cur.execute("SELECT id, name, is_default FROM branches WHERE id = %s", (branch_id,))
        branch = cur.fetchone()
        if not branch:
            return jsonify({'success': False, 'error': 'Branch not found'}), 404
        
        # Don't allow deleting the default branch
        if branch['is_default']:
            return jsonify({'success': False, 'error': 'Cannot delete the default branch. Set another branch as default first.'}), 400
        
        # Delete the branch
        cur.execute("DELETE FROM branches WHERE id = %s", (branch_id,))
        
        # If this was the current branch, switch to default or first branch
        if session.get('branch_id') == branch_id:
            cur.execute("SELECT id FROM branches WHERE is_default = TRUE LIMIT 1")
            default = cur.fetchone()
            if default:
                session['branch_id'] = default['id']
            else:
                cur.execute("SELECT id FROM branches ORDER BY id LIMIT 1")
                first = cur.fetchone()
                session['branch_id'] = first['id'] if first else None
        
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Branch {branch_id} deleted successfully")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting branch: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# HEALTH CHECK API
# =============================================

@app.route('/api/health', methods=['GET'])
def health_check():
    """Simple health check endpoint to verify connection"""
    return jsonify({'success': True, 'status': 'online', 'timestamp': datetime.now().isoformat()})

# =============================================
# CATCH-ALL ROUTE - THIS MUST BE ABSOLUTELY LAST
# =============================================

@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve_dashboard(path):
    """Serve the main dashboard HTML for all non-API routes"""
    # If it's an API route that wasn't matched, return 404
    if path.startswith('api/'):
        return jsonify({'error': f'API endpoint {path} not found'}), 404
    
    # Serve static files
    if path.startswith('static/'):
        return send_from_directory('static', path.replace('static/', ''))
    
    # For everything else, serve the dashboard
    logger.info(f"Serving dashboard for path: {path}")
    return render_template('dashboard.html')

# =============================================
# MAIN ENTRY POINT
# =============================================

if __name__ == '__main__':
    print("=" * 60)
    print("Restaurant POS System - Flask Backend")
    print("=" * 60)
    print("Server: http://127.0.0.1:5000")
    print("Database: PostgreSQL")
    print("PIN Hashing: SHA-256 with salt")
    print("Session Timeout: 8 hours")
    print("=" * 60)
    print("✅ API routes are before catch-all")
    print("✅ All endpoints should work now")
    print("=" * 60)
    app.run(debug=True, port=5000)