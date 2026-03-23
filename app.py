from flask import Flask, jsonify, request, render_template, send_from_directory, session
from flask_cors import CORS
from db import get_db_connection
from datetime import datetime, timedelta
import json
import os
import hashlib
import re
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
    
@app.route('/api/users/<int:user_id>/reset-pin', methods=['POST'])
@login_required
@permission_required('manageUsers')
def reset_user_pin(user_id):
    """Reset another user's PIN (admin/manager only)"""
    try:
        data = request.json
        new_pin = data.get('pin')
        
        print(f"🔵 POST /api/users/{user_id}/reset-pin called")
        
        # Validate PIN
        if not new_pin or len(new_pin) != 4 or not new_pin.isdigit():
            return jsonify({'success': False, 'error': 'PIN must be exactly 4 digits'}), 400
        
        # Don't allow resetting own PIN here (should use change-pin endpoint)
        if user_id == session['user_id']:
            return jsonify({'success': False, 'error': 'Use Change PIN to reset your own PIN'}), 400
        
        # Don't allow resetting primary admin (ID 1) unless you're also admin
        if user_id == 1 and session['user_role'] != 'admin':
            return jsonify({'success': False, 'error': 'Only admin can reset primary admin PIN'}), 403
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if user exists
            cur.execute("SELECT id, name FROM users WHERE id = %s", (user_id,))
            user = cur.fetchone()
            if not user:
                return jsonify({'success': False, 'error': 'User not found'}), 404
            
            # Hash the new PIN
            new_hash = hash_pin(new_pin)
            
            # Check if PIN already exists
            cur.execute("SELECT id FROM users WHERE pin_hash = %s AND id != %s", (new_hash, user_id))
            if cur.fetchone():
                return jsonify({'success': False, 'error': 'PIN already in use by another user'}), 400
            
            # Update the user's PIN
            cur.execute("UPDATE users SET pin_hash = %s WHERE id = %s", (new_hash, user_id))
            conn.commit()
            
            cur.close()
            conn.close()
            
            print(f"✅ PIN reset for user {user['name']} (ID: {user_id})")
            return jsonify({'success': True, 'message': f'PIN reset for {user["name"]}'})
            
        except Exception as e:
            print(f"❌ Error resetting PIN: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Reset PIN error: {e}")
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
            conn.close()
            
            print(f"✅ Deleted {deleted_count} completed orders: {deleted_ids}")
            
            return jsonify({
                'success': True, 
                'deleted_count': deleted_count,
                'deleted_ids': deleted_ids,
                'message': f'Cleared {deleted_count} completed orders'
            })
            
        except Exception as e:
            print(f"❌ Error clearing completed orders: {e}")
            if conn:
                conn.rollback()
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Clear completed orders error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    """Clear completed kitchen orders"""
    try:
        print(f"🔵 DELETE /api/kitchen-orders/completed called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # First, check what status values exist in the table
            cur.execute("SELECT DISTINCT status FROM kitchen_orders")
            statuses = cur.fetchall()
            print(f"📊 Available status values: {[s['status'] for s in statuses]}")
            
            # Count how many orders will be affected
            cur.execute("SELECT COUNT(*) as count FROM kitchen_orders WHERE status = 'ready'")
            ready_count = cur.fetchone()['count']
            print(f"📊 Found {ready_count} orders with status 'ready'")
            
            # Also check for other possible status values
            cur.execute("SELECT COUNT(*) as count FROM kitchen_orders WHERE status = 'completed'")
            completed_count = cur.fetchone()['count']
            print(f"📊 Found {completed_count} orders with status 'completed'")
            
            cur.execute("SELECT COUNT(*) as count FROM kitchen_orders WHERE status = 'done'")
            done_count = cur.fetchone()['count']
            print(f"📊 Found {done_count} orders with status 'done'")
            
            # Try to delete with multiple possible status values
            cur.execute("""
                DELETE FROM kitchen_orders 
                WHERE status IN ('ready', 'completed', 'done')
            """)
            
            deleted_count = cur.rowcount
            conn.commit()
            
            print(f"✅ Deleted {deleted_count} completed orders")
            
            # Also update localStorage version in frontend
            # (This will be handled by the frontend after successful response)
            
            cur.close()
            conn.close()
            
            return jsonify({
                'success': True, 
                'deleted_count': deleted_count,
                'message': f'Cleared {deleted_count} completed orders'
            })
            
        except Exception as e:
            print(f"❌ Error clearing completed orders: {e}")
            # Rollback in case of error
            conn.rollback()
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
# RESTORE/IMPORT API ENDPOINTS
# =============================================

@app.route('/api/restore/users', methods=['POST'])
@login_required
@permission_required('settings')
def restore_users():
    """Restore users from backup"""
    try:
        data = request.json
        users = data.get('users', [])
        
        print(f"🔄 Restoring {len(users)} users")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Clear existing users (except current user if needed)
            cur.execute("DELETE FROM users WHERE id != 1")  # Keep primary admin
            
            # Insert restored users
            for user in users:
                # Hash PIN if it's plain text
                pin_hash = user.get('pin')
                if pin_hash and len(pin_hash) < 20:  # Plain text PIN
                    pin_hash = hash_pin(pin_hash)
                elif not pin_hash:
                    continue
                
                cur.execute("""
                    INSERT INTO users (id, name, pin_hash, email, role, permissions, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
                    ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    pin_hash = EXCLUDED.pin_hash,
                    email = EXCLUDED.email,
                    role = EXCLUDED.role,
                    permissions = EXCLUDED.permissions,
                    created_at = EXCLUDED.created_at
                """, (
                    user.get('id'),
                    user.get('name'),
                    pin_hash,
                    user.get('email', ''),
                    user.get('role', 'staff'),
                    json.dumps(user.get('permissions', {})),
                    user.get('created_at', datetime.now().isoformat())
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(users)} users")
            return jsonify({'success': True, 'count': len(users)})
            
        except Exception as e:
            print(f"❌ Error restoring users: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore users error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/restaurant-info', methods=['POST'])
@login_required
@permission_required('settings')
def restore_restaurant_info():
    """Restore restaurant information"""
    try:
        data = request.json
        print(f"🔄 Restoring restaurant info: {data.get('name')}")
        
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
            
            print(f"✅ Restaurant info restored successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error restoring restaurant info: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore restaurant info error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/menu-items', methods=['POST'])
@login_required
@permission_required('settings')
def restore_menu_items():
    """Restore menu items"""
    try:
        data = request.json
        items = data.get('items', [])
        
        print(f"🔄 Restoring {len(items)} menu items")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Clear existing menu items
            cur.execute("DELETE FROM menu_items")
            
            # Insert restored items
            for item in items:
                cur.execute("""
                    INSERT INTO menu_items (id, name, price, category)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    price = EXCLUDED.price,
                    category = EXCLUDED.category
                """, (
                    item.get('id'),
                    item.get('name'),
                    item.get('price', 0),
                    item.get('category', 'Mains')
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(items)} menu items")
            return jsonify({'success': True, 'count': len(items)})
            
        except Exception as e:
            print(f"❌ Error restoring menu items: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore menu items error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/inventory', methods=['POST'])
@login_required
@permission_required('settings')
def restore_inventory():
    """Restore inventory items"""
    try:
        data = request.json
        items = data.get('items', [])
        
        print(f"🔄 Restoring {len(items)} inventory items")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Clear existing inventory
            cur.execute("DELETE FROM inventory_items")
            
            # Insert restored items
            for item in items:
                # Determine status based on stock
                status = 'ok'
                if item.get('stock', 0) <= 0:
                    status = 'out'
                elif item.get('stock', 0) <= item.get('reorder', 0):
                    status = 'low'
                
                cur.execute("""
                    INSERT INTO inventory_items (id, name, stock, unit, reorder, cost, status)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    stock = EXCLUDED.stock,
                    unit = EXCLUDED.unit,
                    reorder = EXCLUDED.reorder,
                    cost = EXCLUDED.cost,
                    status = EXCLUDED.status
                """, (
                    item.get('id'),
                    item.get('name'),
                    item.get('stock', 0),
                    item.get('unit', 'each'),
                    item.get('reorder', 0),
                    item.get('cost', 0),
                    status
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(items)} inventory items")
            return jsonify({'success': True, 'count': len(items)})
            
        except Exception as e:
            print(f"❌ Error restoring inventory: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore inventory error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/kitchen-orders', methods=['POST'])
@login_required
@permission_required('settings')
def restore_kitchen_orders():
    """Restore kitchen orders"""
    try:
        data = request.json
        orders = data.get('orders', [])
        
        print(f"🔄 Restoring {len(orders)} kitchen orders")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Clear existing orders (optional - you might want to keep current ones)
            # cur.execute("DELETE FROM kitchen_orders")
            
            # Insert restored orders
            for order in orders:
                # Ensure items is JSON
                items = order.get('items', [])
                if isinstance(items, str):
                    try:
                        items = json.loads(items)
                    except:
                        items = []
                
                cur.execute("""
                    INSERT INTO kitchen_orders (id, table_number, time, status, created_by, items)
                    VALUES (%s, %s, %s, %s, %s, %s::jsonb)
                    ON CONFLICT (id) DO UPDATE SET
                    table_number = EXCLUDED.table_number,
                    time = EXCLUDED.time,
                    status = EXCLUDED.status,
                    created_by = EXCLUDED.created_by,
                    items = EXCLUDED.items
                """, (
                    order.get('id'),
                    order.get('table_number'),
                    order.get('time'),
                    order.get('status', 'new'),
                    order.get('created_by'),
                    json.dumps(items)
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(orders)} kitchen orders")
            return jsonify({'success': True, 'count': len(orders)})
            
        except Exception as e:
            print(f"❌ Error restoring kitchen orders: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore kitchen orders error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/sales', methods=['POST'])
@login_required
@permission_required('settings')
def restore_sales():
    """Restore sales history"""
    try:
        data = request.json
        sales = data.get('sales', [])
        
        print(f"🔄 Restoring {len(sales)} sales records")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Insert restored sales (keeping existing ones)
            for sale in sales:
                # Ensure items is JSON
                items = sale.get('items', [])
                if isinstance(items, str):
                    try:
                        items = json.loads(items)
                    except:
                        items = []
                
                # Parse timestamp if it exists
                timestamp = sale.get('timestamp')
                if not timestamp:
                    timestamp = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
                
                # Extract date from timestamp if not provided
                date = sale.get('date')
                if not date and timestamp:
                    try:
                        # Try to parse timestamp
                        date_part = timestamp.split(',')[0].strip()
                        date = date_part
                    except:
                        date = datetime.now().strftime('%m/%d/%Y')
                
                # Get hour from timestamp or use default
                hour = sale.get('hour')
                if not hour and timestamp:
                    try:
                        if 'AM' in timestamp or 'PM' in timestamp:
                            time_part = timestamp.split(',')[1].strip() if ',' in timestamp else timestamp
                            hour_match = re.search(r'(\d+)', time_part)
                            if hour_match:
                                hour = int(hour_match.group(1))
                                if 'PM' in time_part and hour != 12:
                                    hour += 12
                                elif 'AM' in time_part and hour == 12:
                                    hour = 0
                    except:
                        hour = datetime.now().hour
                
                cur.execute("""
                    INSERT INTO daily_sales (date, hour, total, items, table_number, payment_method, staff, tip, tendered, change, timestamp)
                    VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT DO NOTHING
                """, (
                    date,
                    hour,
                    sale.get('total', 0),
                    json.dumps(items),
                    sale.get('table_number') or sale.get('table', ''),
                    sale.get('payment_method') or sale.get('paymentMethod', 'cash'),
                    sale.get('staff', 'System'),
                    sale.get('tip', 0),
                    sale.get('tendered'),
                    sale.get('change'),
                    timestamp
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(sales)} sales records")
            return jsonify({'success': True, 'count': len(sales)})
            
        except Exception as e:
            print(f"❌ Error restoring sales: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore sales error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/customers', methods=['POST'])
@login_required
@permission_required('settings')
def restore_customers():
    """Restore customers"""
    try:
        data = request.json
        customers = data.get('customers', [])
        
        print(f"🔄 Restoring {len(customers)} customers")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Clear existing customers (optional)
            cur.execute("DELETE FROM customers")
            
            # Insert restored customers
            for customer in customers:
                cur.execute("""
                    INSERT INTO customers (id, name, phone, email, birthday, loyalty_points, total_spent, visit_count)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    phone = EXCLUDED.phone,
                    email = EXCLUDED.email,
                    birthday = EXCLUDED.birthday,
                    loyalty_points = EXCLUDED.loyalty_points,
                    total_spent = EXCLUDED.total_spent,
                    visit_count = EXCLUDED.visit_count
                """, (
                    customer.get('id'),
                    customer.get('name'),
                    customer.get('phone'),
                    customer.get('email'),
                    customer.get('birthday'),
                    customer.get('loyaltyPoints', 0) or customer.get('loyalty_points', 0),
                    customer.get('totalSpent', 0) or customer.get('total_spent', 0),
                    customer.get('visitCount', 0) or customer.get('visit_count', 0)
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(customers)} customers")
            return jsonify({'success': True, 'count': len(customers)})
            
        except Exception as e:
            print(f"❌ Error restoring customers: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore customers error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/audit-logs', methods=['POST'])
@login_required
@permission_required('settings')
def restore_audit_logs():
    """Restore audit logs"""
    try:
        data = request.json
        logs = data.get('logs', [])
        
        print(f"🔄 Restoring {len(logs)} audit logs")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if audit_logs table exists (you may need to create it)
            cur.execute("""
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id BIGINT PRIMARY KEY,
                    timestamp VARCHAR(50),
                    username VARCHAR(100),
                    action VARCHAR(50),
                    details TEXT,
                    ip VARCHAR(50)
                )
            """)
            
            # Insert restored logs
            for log in logs:
                log_id = log.get('id') or int(datetime.now().timestamp() * 1000 + len(logs))
                
                cur.execute("""
                    INSERT INTO audit_logs (id, timestamp, username, action, details, ip)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO NOTHING
                """, (
                    log_id,
                    log.get('timestamp', datetime.now().isoformat()),
                    log.get('user') or log.get('username', 'System'),
                    log.get('action', 'UNKNOWN'),
                    log.get('details', ''),
                    log.get('ip', 'local')
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(logs)} audit logs")
            return jsonify({'success': True, 'count': len(logs)})
            
        except Exception as e:
            print(f"❌ Error restoring audit logs: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore audit logs error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/hardware-settings', methods=['POST'])
@login_required
@permission_required('settings')
def restore_hardware_settings():
    """Restore hardware settings"""
    try:
        data = request.json
        print(f"🔄 Restoring hardware settings")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if hardware_settings table exists
            cur.execute("""
                CREATE TABLE IF NOT EXISTS hardware_settings (
                    id INTEGER PRIMARY KEY DEFAULT 1,
                    settings JSONB
                )
            """)
            
            cur.execute("""
                INSERT INTO hardware_settings (id, settings)
                VALUES (1, %s::jsonb)
                ON CONFLICT (id) DO UPDATE SET
                settings = EXCLUDED.settings
            """, (json.dumps(data),))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Hardware settings restored successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error restoring hardware settings: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore hardware settings error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/currency-settings', methods=['POST'])
@login_required
@permission_required('settings')
def restore_currency_settings():
    """Restore currency settings"""
    try:
        data = request.json
        print(f"🔄 Restoring currency settings: {data.get('code')}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if currency_settings table exists
            cur.execute("""
                CREATE TABLE IF NOT EXISTS currency_settings (
                    id INTEGER PRIMARY KEY DEFAULT 1,
                    symbol VARCHAR(10),
                    code VARCHAR(3),
                    rate DECIMAL(10, 4)
                )
            """)
            
            cur.execute("""
                INSERT INTO currency_settings (id, symbol, code, rate)
                VALUES (1, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                symbol = EXCLUDED.symbol,
                code = EXCLUDED.code,
                rate = EXCLUDED.rate
            """, (
                data.get('symbol', 'KSh'),
                data.get('code', 'KES'),
                data.get('rate', 1.0000)
            ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Currency settings restored successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error restoring currency settings: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore currency settings error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/inventory-transactions', methods=['POST'])
@login_required
@permission_required('settings')
def restore_inventory_transactions():
    """Restore inventory transactions"""
    try:
        data = request.json
        transactions = data.get('transactions', [])
        
        print(f"🔄 Restoring {len(transactions)} inventory transactions")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if inventory_transactions table exists
            cur.execute("""
                CREATE TABLE IF NOT EXISTS inventory_transactions (
                    id VARCHAR(50) PRIMARY KEY,
                    item_id INTEGER,
                    item_name VARCHAR(100),
                    quantity DECIMAL(10, 2),
                    type VARCHAR(20),
                    staff VARCHAR(100),
                    timestamp VARCHAR(50)
                )
            """)
            
            # Insert restored transactions
            for transaction in transactions:
                trans_id = transaction.get('id') or f"{int(datetime.now().timestamp())}{transaction.get('item_id', 0)}"
                
                cur.execute("""
                    INSERT INTO inventory_transactions (id, item_id, item_name, quantity, type, staff, timestamp)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO NOTHING
                """, (
                    trans_id,
                    transaction.get('itemId') or transaction.get('item_id'),
                    transaction.get('itemName') or transaction.get('item_name', ''),
                    transaction.get('quantity', 0),
                    transaction.get('type', 'unknown'),
                    transaction.get('staff', 'System'),
                    transaction.get('timestamp', datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p'))
                ))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Restored {len(transactions)} inventory transactions")
            return jsonify({'success': True, 'count': len(transactions)})
            
        except Exception as e:
            print(f"❌ Error restoring inventory transactions: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Restore inventory transactions error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@app.route('/api/restore/all', methods=['POST'])
@login_required
@permission_required('settings')
def restore_all():
    """Restore all data from a complete backup"""
    try:
        data = request.json
        print(f"🔄 Full system restore initiated")
        
        results = {}
        
        # Restore each data type in the correct order
        if data.get('users'):
            # Call the restore users logic
            users_result = restore_users_logic(data['users'])
            results['users'] = users_result
        
        if data.get('restaurantInfo'):
            # Call the restore restaurant info logic
            restaurant_result = restore_restaurant_info_logic(data['restaurantInfo'])
            results['restaurantInfo'] = restaurant_result
        
        if data.get('customers'):
            # Call the restore customers logic
            customers_result = restore_customers_logic(data['customers'])
            results['customers'] = customers_result
        
        if data.get('menuItems'):
            # Call the restore menu items logic
            menu_result = restore_menu_items_logic(data['menuItems'])
            results['menuItems'] = menu_result
        
        if data.get('inventoryItems'):
            # Call the restore inventory logic
            inventory_result = restore_inventory_logic(data['inventoryItems'])
            results['inventoryItems'] = inventory_result
        
        if data.get('hardwareSettings'):
            # Call the restore hardware settings logic
            hardware_result = restore_hardware_settings_logic(data['hardwareSettings'])
            results['hardwareSettings'] = hardware_result
        
        if data.get('currencySymbol') or data.get('currencyCode') or data.get('exchangeRate'):
            # Call the restore currency logic
            currency_result = restore_currency_settings_logic({
                'symbol': data.get('currencySymbol', 'KSh'),
                'code': data.get('currencyCode', 'KES'),
                'rate': data.get('exchangeRate', 1.0000)
            })
            results['currencySettings'] = currency_result
        
        if data.get('dailySales'):
            # Call the restore sales logic
            sales_result = restore_sales_logic(data['dailySales'])
            results['dailySales'] = sales_result
        
        if data.get('kitchenOrders'):
            # Call the restore kitchen orders logic
            kitchen_result = restore_kitchen_orders_logic(data['kitchenOrders'])
            results['kitchenOrders'] = kitchen_result
        
        if data.get('auditLogs'):
            # Call the restore audit logs logic
            audit_result = restore_audit_logs_logic(data['auditLogs'])
            results['auditLogs'] = audit_result
        
        if data.get('inventoryTransactions'):
            # Call the restore inventory transactions logic
            trans_result = restore_inventory_transactions_logic(data['inventoryTransactions'])
            results['inventoryTransactions'] = trans_result
        
        print(f"✅ Full system restore completed")
        return jsonify({'success': True, 'results': results})
        
    except Exception as e:
        print(f"❌ Full restore error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


# Helper functions for restore_all
def restore_users_logic(users):
    """Helper function to restore users"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM users WHERE id != 1")
        
        count = 0
        for user in users:
            pin_hash = user.get('pin')
            if pin_hash and len(pin_hash) < 20:
                pin_hash = hash_pin(pin_hash)
            elif not pin_hash:
                continue
            
            cur.execute("""
                INSERT INTO users (id, name, pin_hash, email, role, permissions, created_at)
                VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
                ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                pin_hash = EXCLUDED.pin_hash,
                email = EXCLUDED.email,
                role = EXCLUDED.role,
                permissions = EXCLUDED.permissions,
                created_at = EXCLUDED.created_at
            """, (
                user.get('id'),
                user.get('name'),
                pin_hash,
                user.get('email', ''),
                user.get('role', 'staff'),
                json.dumps(user.get('permissions', {})),
                user.get('created_at', datetime.now().isoformat())
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_restaurant_info_logic(info):
    """Helper function to restore restaurant info"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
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
            info.get('name'),
            info.get('address'),
            info.get('city'),
            info.get('state'),
            info.get('zip'),
            info.get('phone'),
            info.get('tax_rate', 16.0) or info.get('taxRate', 16.0),
            info.get('logo')
        ))
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_customers_logic(customers):
    """Helper function to restore customers"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM customers")
        
        count = 0
        for customer in customers:
            cur.execute("""
                INSERT INTO customers (id, name, phone, email, birthday, loyalty_points, total_spent, visit_count)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                phone = EXCLUDED.phone,
                email = EXCLUDED.email,
                birthday = EXCLUDED.birthday,
                loyalty_points = EXCLUDED.loyalty_points,
                total_spent = EXCLUDED.total_spent,
                visit_count = EXCLUDED.visit_count
            """, (
                customer.get('id'),
                customer.get('name'),
                customer.get('phone'),
                customer.get('email'),
                customer.get('birthday'),
                customer.get('loyaltyPoints', 0) or customer.get('loyalty_points', 0),
                customer.get('totalSpent', 0) or customer.get('total_spent', 0),
                customer.get('visitCount', 0) or customer.get('visit_count', 0)
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_menu_items_logic(items):
    """Helper function to restore menu items"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM menu_items")
        
        count = 0
        for item in items:
            cur.execute("""
                INSERT INTO menu_items (id, name, price, category)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                price = EXCLUDED.price,
                category = EXCLUDED.category
            """, (
                item.get('id'),
                item.get('name'),
                item.get('price', 0),
                item.get('category', 'Mains')
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_inventory_logic(items):
    """Helper function to restore inventory items"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM inventory_items")
        
        count = 0
        for item in items:
            status = 'ok'
            if item.get('stock', 0) <= 0:
                status = 'out'
            elif item.get('stock', 0) <= item.get('reorder', 0):
                status = 'low'
            
            cur.execute("""
                INSERT INTO inventory_items (id, name, stock, unit, reorder, cost, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                stock = EXCLUDED.stock,
                unit = EXCLUDED.unit,
                reorder = EXCLUDED.reorder,
                cost = EXCLUDED.cost,
                status = EXCLUDED.status
            """, (
                item.get('id'),
                item.get('name'),
                item.get('stock', 0),
                item.get('unit', 'each'),
                item.get('reorder', 0),
                item.get('cost', 0),
                status
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_hardware_settings_logic(settings):
    """Helper function to restore hardware settings"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        cur.execute("""
            CREATE TABLE IF NOT EXISTS hardware_settings (
                id INTEGER PRIMARY KEY DEFAULT 1,
                settings JSONB
            )
        """)
        
        cur.execute("""
            INSERT INTO hardware_settings (id, settings)
            VALUES (1, %s::jsonb)
            ON CONFLICT (id) DO UPDATE SET
            settings = EXCLUDED.settings
        """, (json.dumps(settings),))
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_currency_settings_logic(currency):
    """Helper function to restore currency settings"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        cur.execute("""
            CREATE TABLE IF NOT EXISTS currency_settings (
                id INTEGER PRIMARY KEY DEFAULT 1,
                symbol VARCHAR(10),
                code VARCHAR(3),
                rate DECIMAL(10, 4)
            )
        """)
        
        cur.execute("""
            INSERT INTO currency_settings (id, symbol, code, rate)
            VALUES (1, %s, %s, %s)
            ON CONFLICT (id) DO UPDATE SET
            symbol = EXCLUDED.symbol,
            code = EXCLUDED.code,
            rate = EXCLUDED.rate
        """, (
            currency.get('symbol', 'KSh'),
            currency.get('code', 'KES'),
            currency.get('rate', 1.0000)
        ))
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_sales_logic(sales):
    """Helper function to restore sales"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        
        count = 0
        for sale in sales:
            items = sale.get('items', [])
            if isinstance(items, str):
                try:
                    items = json.loads(items)
                except:
                    items = []
            
            timestamp = sale.get('timestamp')
            if not timestamp:
                timestamp = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
            
            date = sale.get('date')
            if not date and timestamp:
                date_part = timestamp.split(',')[0].strip()
                date = date_part
            
            hour = sale.get('hour')
            if not hour and timestamp:
                try:
                    if 'AM' in timestamp or 'PM' in timestamp:
                        time_part = timestamp.split(',')[1].strip() if ',' in timestamp else timestamp
                        hour_match = re.search(r'(\d+)', time_part)
                        if hour_match:
                            hour = int(hour_match.group(1))
                            if 'PM' in time_part and hour != 12:
                                hour += 12
                            elif 'AM' in time_part and hour == 12:
                                hour = 0
                except:
                    hour = datetime.now().hour
            
            cur.execute("""
                INSERT INTO daily_sales (date, hour, total, items, table_number, payment_method, staff, tip, tendered, change, timestamp)
                VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT DO NOTHING
            """, (
                date,
                hour,
                sale.get('total', 0),
                json.dumps(items),
                sale.get('table_number') or sale.get('table', ''),
                sale.get('payment_method') or sale.get('paymentMethod', 'cash'),
                sale.get('staff', 'System'),
                sale.get('tip', 0),
                sale.get('tendered'),
                sale.get('change'),
                timestamp
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_kitchen_orders_logic(orders):
    """Helper function to restore kitchen orders"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        
        count = 0
        for order in orders:
            items = order.get('items', [])
            if isinstance(items, str):
                try:
                    items = json.loads(items)
                except:
                    items = []
            
            cur.execute("""
                INSERT INTO kitchen_orders (id, table_number, time, status, created_by, items)
                VALUES (%s, %s, %s, %s, %s, %s::jsonb)
                ON CONFLICT (id) DO UPDATE SET
                table_number = EXCLUDED.table_number,
                time = EXCLUDED.time,
                status = EXCLUDED.status,
                created_by = EXCLUDED.created_by,
                items = EXCLUDED.items
            """, (
                order.get('id'),
                order.get('table_number'),
                order.get('time'),
                order.get('status', 'new'),
                order.get('created_by'),
                json.dumps(items)
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_audit_logs_logic(logs):
    """Helper function to restore audit logs"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        
        cur.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id BIGINT PRIMARY KEY,
                timestamp VARCHAR(50),
                username VARCHAR(100),
                action VARCHAR(50),
                details TEXT,
                ip VARCHAR(50)
            )
        """)
        
        count = 0
        for log in logs:
            log_id = log.get('id') or int(datetime.now().timestamp() * 1000 + count)
            
            cur.execute("""
                INSERT INTO audit_logs (id, timestamp, username, action, details, ip)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO NOTHING
            """, (
                log_id,
                log.get('timestamp', datetime.now().isoformat()),
                log.get('user') or log.get('username', 'System'),
                log.get('action', 'UNKNOWN'),
                log.get('details', ''),
                log.get('ip', 'local')
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def restore_inventory_transactions_logic(transactions):
    """Helper function to restore inventory transactions"""
    conn = get_db_connection()
    if not conn:
        return {'success': False, 'error': 'Database connection failed'}
    
    try:
        cur = conn.cursor()
        
        cur.execute("""
            CREATE TABLE IF NOT EXISTS inventory_transactions (
                id VARCHAR(50) PRIMARY KEY,
                item_id INTEGER,
                item_name VARCHAR(100),
                quantity DECIMAL(10, 2),
                type VARCHAR(20),
                staff VARCHAR(100),
                timestamp VARCHAR(50)
            )
        """)
        
        count = 0
        for transaction in transactions:
            trans_id = transaction.get('id') or f"{int(datetime.now().timestamp())}{transaction.get('item_id', 0)}"
            
            cur.execute("""
                INSERT INTO inventory_transactions (id, item_id, item_name, quantity, type, staff, timestamp)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO NOTHING
            """, (
                trans_id,
                transaction.get('itemId') or transaction.get('item_id'),
                transaction.get('itemName') or transaction.get('item_name', ''),
                transaction.get('quantity', 0),
                transaction.get('type', 'unknown'),
                transaction.get('staff', 'System'),
                transaction.get('timestamp', datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p'))
            ))
            count += 1
        
        conn.commit()
        cur.close()
        conn.close()
        return {'success': True, 'count': count}
    except Exception as e:
        return {'success': False, 'error': str(e)}

# =============================================
# BRANCH MANAGEMENT API
# =============================================

@app.route('/api/branches', methods=['GET'])
@login_required
def get_branches():
    """Get all branches"""
    try:
        print("🔵 GET /api/branches called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'branches': []}), 500
        
        cur = conn.cursor()
        
        # Get current branch from session
        current_branch_id = session.get('branch_id')
        
        cur.execute("""
            SELECT *, 
                   (id = %s) as is_current 
            FROM branches 
            ORDER BY is_default DESC, name
        """, (current_branch_id,))
        
        branches = cur.fetchall()
        cur.close()
        conn.close()
        
        print(f"✅ Found {len(branches)} branches")
        return jsonify({'success': True, 'branches': branches})
        
    except Exception as e:
        print(f"❌ Error getting branches: {e}")
        return jsonify({'success': False, 'error': str(e), 'branches': []}), 500

@app.route('/api/branches', methods=['POST'])
@login_required
@permission_required('settings')
def create_branch():
    """Create a new branch"""
    try:
        data = request.json
        print(f"🔵 POST /api/branches with data: {data}")
        
        # Validate required fields
        if not data.get('name'):
            return jsonify({'success': False, 'error': 'Branch name is required'}), 400
        
        if not data.get('code'):
            return jsonify({'success': False, 'error': 'Branch code is required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if branch code already exists
            cur.execute("SELECT id FROM branches WHERE code = %s", (data['code'],))
            if cur.fetchone():
                return jsonify({'success': False, 'error': 'Branch code already exists'}), 400
            
            # If setting as default, remove default from others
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
            
            # If this is the first branch, set it as current
            cur.execute("SELECT COUNT(*) as count FROM branches")
            count = cur.fetchone()['count']
            if count == 1:
                session['branch_id'] = branch_id
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Branch created with ID: {branch_id}")
            return jsonify({'success': True, 'id': branch_id})
            
        except Exception as e:
            print(f"❌ Error creating branch: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Create branch error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/branches/<int:branch_id>', methods=['PUT'])
@login_required
@permission_required('settings')
def update_branch(branch_id):
    """Update a branch"""
    try:
        data = request.json
        print(f"🔵 PUT /api/branches/{branch_id} with data: {data}")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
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
            
            # If setting as default, remove default from others
            if data.get('is_default'):
                cur.execute("UPDATE branches SET is_default = FALSE")
            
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
            
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            params.append(branch_id)
            
            query = f"UPDATE branches SET {', '.join(update_fields)} WHERE id = %s"
            print(f"📝 Query: {query}")
            
            cur.execute(query, params)
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Branch {branch_id} updated successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error updating branch: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Update branch error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/branches/<int:branch_id>', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_branch(branch_id):
    """Delete a branch"""
    try:
        print(f"🔵 DELETE /api/branches/{branch_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if this is the last branch
            cur.execute("SELECT COUNT(*) as count FROM branches")
            count = cur.fetchone()['count']
            if count <= 1:
                return jsonify({'success': False, 'error': 'Cannot delete the only branch'}), 400
            
            # Get branch info before deleting
            cur.execute("SELECT name, is_default FROM branches WHERE id = %s", (branch_id,))
            branch = cur.fetchone()
            if not branch:
                return jsonify({'success': False, 'error': 'Branch not found'}), 404
            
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
            conn.close()
            
            print(f"✅ Branch {branch_id} deleted successfully")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error deleting branch: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Delete branch error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/branches/<int:branch_id>/switch', methods=['POST'])
@login_required
def switch_branch(branch_id):
    """Switch current branch"""
    try:
        print(f"🔵 POST /api/branches/{branch_id}/switch called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if branch exists
            cur.execute("SELECT id, name FROM branches WHERE id = %s", (branch_id,))
            branch = cur.fetchone()
            if not branch:
                return jsonify({'success': False, 'error': 'Branch not found'}), 404
            
            # Update session
            session['branch_id'] = branch_id
            
            cur.close()
            conn.close()
            
            print(f"✅ Switched to branch: {branch['name']} (ID: {branch_id})")
            return jsonify({
                'success': True, 
                'branch': {
                    'id': branch['id'],
                    'name': branch['name']
                }
            })
            
        except Exception as e:
            print(f"❌ Error switching branch: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Switch branch error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/branches/current', methods=['GET'])
@login_required
def get_current_branch():
    """Get current branch"""
    try:
        print("🔵 GET /api/branches/current called")
        
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 404
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            cur.execute("SELECT id, name, code, address, phone, email, manager, is_default FROM branches WHERE id = %s", (branch_id,))
            branch = cur.fetchone()
            cur.close()
            conn.close()
            
            if not branch:
                return jsonify({'success': False, 'error': 'Branch not found'}), 404
            
            return jsonify({'success': True, 'branch': branch})
            
        except Exception as e:
            print(f"❌ Error getting current branch: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Get current branch error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/branches/<int:branch_id>/set-default', methods=['POST'])
@login_required
@permission_required('settings')
def set_default_branch(branch_id):
    """Set a branch as default"""
    try:
        print(f"🔵 POST /api/branches/{branch_id}/set-default called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        try:
            cur = conn.cursor()
            
            # Check if branch exists
            cur.execute("SELECT id, name FROM branches WHERE id = %s", (branch_id,))
            branch = cur.fetchone()
            if not branch:
                return jsonify({'success': False, 'error': 'Branch not found'}), 404
            
            # Remove default from all branches
            cur.execute("UPDATE branches SET is_default = FALSE")
            
            # Set new default
            cur.execute("UPDATE branches SET is_default = TRUE WHERE id = %s", (branch_id,))
            
            conn.commit()
            cur.close()
            conn.close()
            
            print(f"✅ Branch {branch_id} set as default")
            return jsonify({'success': True})
            
        except Exception as e:
            print(f"❌ Error setting default branch: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        print(f"❌ Set default branch error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# =============================================
# HEALTH CHECK API - FOR SYNC QUEUE
# =============================================

@app.route('/api/health', methods=['GET'])
def health_check():
    """Simple health check endpoint to verify connection"""
    return jsonify({'success': True, 'status': 'online', 'timestamp': datetime.now().isoformat()})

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