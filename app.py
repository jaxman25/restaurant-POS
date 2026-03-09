from flask import Flask, jsonify, request, render_template, send_from_directory, session
from flask_cors import CORS
from db import get_db_connection
from datetime import datetime, timedelta
import json
import os
import hashlib
from functools import wraps

app = Flask(__name__)
app.secret_key = 'your-secret-key-change-this-in-production'
CORS(app, supports_credentials=True)

# Session configuration
app.config.update(
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=False,
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8)
)

# =============================================
# HELPER FUNCTIONS
# =============================================

def hash_pin(pin):
    """Hash PIN using SHA-256 with salt"""
    return hashlib.sha256(f"{pin}POS-System-v1".encode()).hexdigest()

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
# AUTHENTICATION API
# =============================================

@app.route('/api/auth/login', methods=['POST'])
def login():
    """Login with PIN"""
    try:
        data = request.json
        pin = data.get('pin')
        
        print(f"🔑 Login attempt with PIN: {pin}")
        
        if not pin:
            return jsonify({'success': False, 'error': 'PIN required'}), 400
        
        pin_hash = hash_pin(pin)
        print(f"🔐 Hashed PIN: {pin_hash}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("""
                SELECT id, name, email, role, permissions, created_at 
                FROM users 
                WHERE pin_hash = %s
            """, (pin_hash,))
            
            user = cur.fetchone()
            cur.close()
            conn.close()
            
            if user:
                print(f"✅ Login successful for: {user['name']}")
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
                print("❌ No user found with that PIN")
                return jsonify({'success': False, 'error': 'Invalid PIN'}), 401
                
        except Exception as e:
            print(f"❌ Database error: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Login error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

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
    try:
        data = request.json
        current_pin = data.get('currentPin')
        new_pin = data.get('newPin')
        user_id = session['user_id']
        
        print(f"🔐 Change PIN request for user {user_id}")
        
        if not current_pin or not new_pin:
            return jsonify({'success': False, 'error': 'Current PIN and new PIN required'}), 400
        
        if len(new_pin) != 4 or not new_pin.isdigit():
            return jsonify({'success': False, 'error': 'New PIN must be 4 digits'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Get current user's PIN hash
            cur.execute("SELECT pin_hash FROM users WHERE id = %s", (user_id,))
            user = cur.fetchone()
            
            if not user:
                return jsonify({'success': False, 'error': 'User not found'}), 404
            
            # Verify current PIN
            current_hash = hash_pin(current_pin)
            print(f"Current PIN hash: {current_hash}")
            print(f"Stored PIN hash: {user['pin_hash']}")
            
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
            conn.close()
            
            print(f"✅ PIN changed successfully for user {user_id}")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error changing PIN: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Change PIN error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# SETUP API
# =============================================

@app.route('/api/setup/status', methods=['GET'])
def get_setup_status():
    """Check if system has been set up"""
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'has_users': False}), 200
        
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) as count FROM users")
        result = cur.fetchone()
        count = result['count'] if result else 0
        cur.close()
        conn.close()
        
        print(f"📊 Setup status: {'has users' if count > 0 else 'no users'}")
        return jsonify({'has_users': count > 0})
        
    except Exception as e:
        print(f"❌ Error checking setup status: {e}")
        return jsonify({'has_users': False}), 200

@app.route('/api/setup/init', methods=['POST'])
def initialize_system():
    """Initialize system with admin user and restaurant info"""
    try:
        data = request.json
        print(f"🔧 Setup init with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            conn.close()
            
            print("✅ Setup completed successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Setup error: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Setup init error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# USERS MANAGEMENT API
# =============================================

@app.route('/api/users', methods=['GET'])
@login_required
@permission_required('manageUsers')
def get_users():
    """Get all users"""
    try:
        print("🔵 GET /api/users called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT id, name, email, role, permissions, created_at FROM users ORDER BY id")
        users = cur.fetchall()
        cur.close()
        conn.close()
        
        print(f"✅ Found {len(users)} users")
        return jsonify({'success': True, 'users': users})
        
    except Exception as e:
        print(f"❌ Error getting users: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/users', methods=['POST'])
@login_required
@permission_required('manageUsers')
def create_user():
    """Create a new user"""
    try:
        data = request.json
        print(f"🔵 POST /api/users with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            conn.close()
            
            print(f"✅ User created with ID: {user_id}")
            return jsonify({'success': True, 'id': user_id})
            
        except Exception as e:
            print(f"❌ Error creating user: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Create user error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/users/<int:user_id>', methods=['PUT'])
@login_required
@permission_required('manageUsers')
def update_user(user_id):
    """Update a user"""
    try:
        data = request.json
        print(f"🔵 PUT /api/users/{user_id} with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            print(f"📝 Query: {query}")
            
            cur.execute(query, params)
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ User {user_id} updated successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error updating user: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Update user error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/users/<int:user_id>', methods=['DELETE'])
@login_required
@permission_required('manageUsers')
def delete_user(user_id):
    """Delete a user"""
    try:
        print(f"🔵 DELETE /api/users/{user_id} called")
        
        # Don't allow deleting the first admin
        if user_id == 1:
            return jsonify({'success': False, 'error': 'Cannot delete primary admin'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ User {user_id} deleted successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error deleting user: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Delete user error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# RESTAURANT INFO API
# =============================================

@app.route('/api/restaurant/info', methods=['GET'])
def get_restaurant_info():
    """Get restaurant information"""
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
        conn.close()
        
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
        print(f"❌ Error getting restaurant info: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/restaurant/info', methods=['POST'])
@login_required
@permission_required('settings')
def update_restaurant_info():
    """Update restaurant information"""
    try:
        data = request.json
        print(f"🔵 POST /api/restaurant/info with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            conn.close()
            
            print(f"✅ Restaurant info updated successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error updating restaurant info: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Update restaurant info error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# MENU ITEMS API
# =============================================

@app.route('/api/menu-items', methods=['GET'])
def get_menu_items():
    """Get all menu items"""
    try:
        print("🔵 GET /api/menu-items called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'items': []}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT id, name, price, category FROM menu_items ORDER BY category, name")
        items = cur.fetchall()
        cur.close()
        conn.close()
        
        print(f"✅ Found {len(items)} menu items")
        return jsonify({'success': True, 'items': items})
        
    except Exception as e:
        print(f"❌ Error getting menu items: {e}")
        return jsonify({'success': False, 'error': str(e), 'items': []}), 500

@app.route('/api/menu-items', methods=['POST'])
@login_required
@permission_required('settings')
def add_menu_item():
    """Add a new menu item"""
    try:
        data = request.json
        print(f"🔵 POST /api/menu-items with data: {data}")
        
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
        
        try:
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
            conn.close()
            
            print(f"✅ Menu item created with ID: {item_id}")
            return jsonify({'success': True, 'id': item_id})
            
        except Exception as e:
            print(f"❌ Error adding menu item: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Add menu item error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/menu-items/<int:item_id>', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_menu_item(item_id):
    """Delete a menu item"""
    try:
        print(f"🔵 DELETE /api/menu-items/{item_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if item exists
            cur.execute("SELECT id FROM menu_items WHERE id = %s", (item_id,))
            if not cur.fetchone():
                return jsonify({'success': False, 'error': 'Menu item not found'}), 404
            
            cur.execute("DELETE FROM menu_items WHERE id = %s", (item_id,))
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Menu item {item_id} deleted successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error deleting menu item: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Delete menu item error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# INVENTORY API
# =============================================

@app.route('/api/inventory', methods=['GET'])
@login_required
def get_inventory():
    """Get all inventory items"""
    try:
        print("🔵 GET /api/inventory called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'inventory': []}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT * FROM inventory_items ORDER BY name")
        items = cur.fetchall()
        cur.close()
        conn.close()
        
        print(f"✅ Found {len(items)} inventory items")
        return jsonify({'success': True, 'inventory': items})
        
    except Exception as e:
        print(f"❌ Error getting inventory: {e}")
        return jsonify({'success': False, 'error': str(e), 'inventory': []}), 500

@app.route('/api/inventory', methods=['POST'])
@login_required
@permission_required('inventory')
def add_inventory_item():
    """Add a new inventory item"""
    try:
        data = request.json
        print(f"🔵 POST /api/inventory with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            conn.close()
            
            print(f"✅ Inventory item created with ID: {item_id}")
            return jsonify({'success': True, 'id': item_id})
            
        except Exception as e:
            print(f"❌ Error adding inventory item: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Add inventory item error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/inventory/<int:item_id>/receive', methods=['POST'])
@login_required
@permission_required('inventory')
def receive_inventory(item_id):
    """Receive stock for an inventory item"""
    try:
        data = request.json
        quantity = data.get('quantity')
        staff_name = session['user_name']
        
        print(f"🔵 POST /api/inventory/{item_id}/receive with quantity: {quantity}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Get current stock
            cur.execute("SELECT stock, name, unit FROM inventory_items WHERE id = %s", (item_id,))
            item = cur.fetchone()
            if not item:
                return jsonify({'success': False, 'error': 'Item not found'}), 404
            
            new_stock = item['stock'] + quantity
            
            # Update stock
            cur.execute("""
                UPDATE inventory_items 
                SET stock = %s
                WHERE id = %s
            """, (new_stock, item_id))
            
            # Record transaction
            transaction_id = f"{int(datetime.now().timestamp())}{item_id}"
            cur.execute("""
                INSERT INTO inventory_transactions (id, item_id, item_name, quantity, type, staff, timestamp)
                VALUES (%s, %s, %s, %s, 'received', %s, %s)
            """, (
                transaction_id, 
                item_id, 
                item['name'], 
                quantity, 
                staff_name, 
                datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
            ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Received {quantity} of item {item_id}")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error receiving stock: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Receive stock error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/inventory/<int:item_id>', methods=['DELETE'])
@login_required
@permission_required('inventory')
def delete_inventory_item(item_id):
    """Delete an inventory item"""
    try:
        print(f"🔵 DELETE /api/inventory/{item_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM inventory_items WHERE id = %s", (item_id,))
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Inventory item {item_id} deleted successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error deleting inventory item: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Delete inventory item error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# KITCHEN ORDERS API
# =============================================

@app.route('/api/kitchen-orders', methods=['GET'])
@login_required
def get_kitchen_orders():
    """Get active kitchen orders"""
    try:
        print("🔵 GET /api/kitchen-orders called")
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
        conn.close()
        
        print(f"✅ Found {len(orders)} kitchen orders")
        return jsonify({'success': True, 'orders': orders})
        
    except Exception as e:
        print(f"❌ Error getting kitchen orders: {e}")
        return jsonify({'success': False, 'error': str(e), 'orders': []}), 500

@app.route('/api/kitchen-orders/<int:order_id>/status', methods=['PUT'])
@login_required
def update_order_status(order_id):
    """Update kitchen order status"""
    try:
        data = request.json
        new_status = data.get('status')
        
        print(f"🔵 PUT /api/kitchen-orders/{order_id}/status to {new_status}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("""
                UPDATE kitchen_orders 
                SET status = %s
                WHERE id = %s
            """, (new_status, order_id))
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Order {order_id} status updated to {new_status}")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error updating order status: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Update order status error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/kitchen-orders/completed', methods=['DELETE'])
@login_required
@permission_required('reports')
def clear_completed_orders():
    """Clear completed kitchen orders"""
    try:
        print(f"🔵 DELETE /api/kitchen-orders/completed called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM kitchen_orders WHERE status = 'ready'")
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Completed orders cleared")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error clearing completed orders: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Clear completed orders error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# ORDERS API (CREATE NEW ORDER) - FIXED
# =============================================

@app.route('/api/orders', methods=['POST'])
@login_required
def create_order():
    """Create a new order"""
    try:
        data = request.json
        staff_name = session['user_name']
        
        print(f"🔵 POST /api/orders with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            
            # Format date for storage (cross-platform)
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
            conn.close()
            
            print(f"✅ Order created with ID: {order_id}")
            return jsonify({'success': True, 'order_id': order_id})
            
        except Exception as e:
            print(f"❌ Error creating order: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Create order error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# CUSTOMERS API
# =============================================

@app.route('/api/customers', methods=['GET'])
@login_required
def get_customers():
    """Get all customers"""
    try:
        print("🔵 GET /api/customers called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'customers': []}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT * FROM customers ORDER BY name")
        customers = cur.fetchall()
        cur.close()
        conn.close()
        
        print(f"✅ Found {len(customers)} customers")
        return jsonify({'success': True, 'customers': customers})
        
    except Exception as e:
        print(f"❌ Error getting customers: {e}")
        return jsonify({'success': False, 'error': str(e), 'customers': []}), 500

@app.route('/api/customers', methods=['POST'])
@login_required
def create_customer():
    """Create a new customer"""
    try:
        data = request.json
        print(f"🔵 POST /api/customers with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            conn.close()
            
            print(f"✅ Customer created with ID: {customer_id}")
            return jsonify({'success': True, 'id': customer_id})
            
        except Exception as e:
            print(f"❌ Error creating customer: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Create customer error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/customers/<int:customer_id>', methods=['PUT'])
@login_required
def update_customer(customer_id):
    """Update a customer"""
    try:
        data = request.json
        print(f"🔵 PUT /api/customers/{customer_id} with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            conn.close()
            
            print(f"✅ Customer {customer_id} updated successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error updating customer: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Update customer error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/customers/<int:customer_id>', methods=['DELETE'])
@login_required
def delete_customer(customer_id):
    """Delete a customer"""
    try:
        print(f"🔵 DELETE /api/customers/{customer_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM customers WHERE id = %s", (customer_id,))
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Customer {customer_id} deleted successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error deleting customer: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Delete customer error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# SALES DATA API - FIXED VERSION
# =============================================

@app.route('/api/sales', methods=['GET'])
@login_required
def get_sales():
    """Get sales data"""
    try:
        period = request.args.get('period', 'today')
        print(f"🔵 GET /api/sales with period: {period}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'sales': []}), 500
        
        cur = conn.cursor()
        
        # Get current date for filtering
        now = datetime.now()
        
        if period == 'today':
            # Cross-platform date formatting
            today = f"{now.month}/{now.day}/{now.year}"
            print(f"📅 Today's date: {today}")
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp DESC", (today,))
            
        elif period == 'yesterday':
            yesterday = now - timedelta(days=1)
            yesterday_str = f"{yesterday.month}/{yesterday.day}/{yesterday.year}"
            print(f"📅 Yesterday's date: {yesterday_str}")
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp DESC", (yesterday_str,))
            
        elif period == 'week':
            week_ago = now - timedelta(days=7)
            week_ago_str = f"{week_ago.month}/{week_ago.day}/{week_ago.year}"
            print(f"📅 Week ago date: {week_ago_str}")
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp DESC", (week_ago_str,))
            
        elif period == 'month':
            month_ago = now - timedelta(days=30)
            month_ago_str = f"{month_ago.month}/{month_ago.day}/{month_ago.year}"
            print(f"📅 Month ago date: {month_ago_str}")
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp DESC", (month_ago_str,))
            
        else:
            cur.execute("SELECT * FROM daily_sales ORDER BY timestamp DESC LIMIT 100")
        
        sales = cur.fetchall()
        cur.close()
        conn.close()
        
        print(f"✅ Found {len(sales)} sales records")
        return jsonify({'success': True, 'sales': sales})
        
    except Exception as e:
        print(f"❌ Error getting sales: {e}")
        return jsonify({'success': False, 'error': str(e), 'sales': []}), 500

# =============================================
# RECIPE INGREDIENTS API
# =============================================

@app.route('/api/recipes', methods=['GET'])
@login_required
def get_recipes():
    """Get all recipe ingredients"""
    try:
        print("🔵 GET /api/recipes called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'recipes': {}}), 500
        
        cur = conn.cursor()
        cur.execute("SELECT * FROM recipe_ingredients ORDER BY menu_item_name")
        recipes = cur.fetchall()
        cur.close()
        conn.close()
        
        # Group by menu item
        grouped = {}
        for recipe in recipes:
            if recipe['menu_item_name'] not in grouped:
                grouped[recipe['menu_item_name']] = []
            grouped[recipe['menu_item_name']].append({
                'name': recipe['inventory_item_name'],
                'quantity': recipe['quantity'],
                'unit': recipe['unit']
            })
        
        print(f"✅ Found recipes for {len(grouped)} menu items")
        return jsonify({'success': True, 'recipes': grouped})
        
    except Exception as e:
        print(f"❌ Error getting recipes: {e}")
        return jsonify({'success': False, 'error': str(e), 'recipes': {}}), 500

@app.route('/api/recipes', methods=['POST'])
@login_required
@permission_required('settings')
def add_recipe():
    """Add a recipe ingredient"""
    try:
        data = request.json
        print(f"🔵 POST /api/recipes with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO recipe_ingredients (menu_item_name, inventory_item_name, quantity, unit)
                VALUES (%s, %s, %s, %s)
                RETURNING id
            """, (
                data['menu_item_name'],
                data['inventory_item_name'],
                data['quantity'],
                data.get('unit', 'each')
            ))
            
            recipe_id = cur.fetchone()['id']
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Recipe ingredient created with ID: {recipe_id}")
            return jsonify({'success': True, 'id': recipe_id})
            
        except Exception as e:
            print(f"❌ Error adding recipe: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Add recipe error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# CATCH-ALL ROUTE - THIS MUST BE LAST
# =============================================

@app.route('/')
@app.route('/<path:path>')
def serve_dashboard(path=None):
    """Serve the main dashboard HTML for all non-API routes"""
    print(f"🟢 Serving dashboard for path: {path}")
    return render_template('dashboard.html')

# =============================================
# MAIN ENTRY POINT
# =============================================

if __name__ == '__main__':
    print("=" * 60)
    print("🚀 Restaurant POS System - Flask Backend")
    print("=" * 60)
    print("📍 Server: http://127.0.0.1:5000")
    print("📍 Database: PostgreSQL")
    print("📍 PIN Hashing: SHA-256 with salt")
    print("📍 Session Timeout: 8 hours")
    print("=" * 60)
    print("✅ API routes are before catch-all")
    print("✅ Sales API date formatting fixed")
    print("✅ All endpoints should work now")
    print("=" * 60)
    app.run(debug=True, port=5000)