from flask import Flask, jsonify, request, render_template, send_from_directory, session
from flask_cors import CORS
from db import get_db_connection
from datetime import datetime, timedelta
import json
import os
from functools import wraps

app = Flask(__name__)
app.secret_key = 'your-secret-key-change-in-production'
CORS(app, supports_credentials=True)

# Session configuration
app.config.update(
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=False,
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8)
)

# =============================================
# LOGIN REQUIRED DECORATOR
# =============================================

def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'error': 'Not authenticated'}), 401
        return f(*args, **kwargs)
    return decorated_function

def permission_required(permission):
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if 'user_id' not in session:
                return jsonify({'error': 'Not authenticated'}), 401
            user_permissions = session.get('permissions', {})
            if not user_permissions.get(permission, False):
                return jsonify({'error': 'Permission denied'}), 403
            return f(*args, **kwargs)
        return decorated_function
    return decorator

# =============================================
# AUTHENTICATION API
# =============================================

@app.route('/')
def serve_dashboard():
    return render_template('dashboard.html')

@app.route('/static/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)

@app.route('/api/auth/login', methods=['POST'])
def login():
    """Login with PIN"""
    data = request.json
    pin = data.get('pin')
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'success': False, 'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("""
            SELECT id, pin, name, email, role, permissions, created_at 
            FROM users 
            WHERE pin = %s
        """, (pin,))
        
        user = cur.fetchone()
        cur.close()
        conn.close()
        
        if user:
            session['user_id'] = user['id']
            session['user_name'] = user['name']
            session['user_role'] = user['role']
            session['permissions'] = user['permissions']
            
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
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({'success': True})

@app.route('/api/auth/me', methods=['GET'])
def get_current_user():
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

# =============================================
# USERS MANAGEMENT API
# =============================================

@app.route('/api/users', methods=['GET'])
@login_required
@permission_required('manageUsers')
def get_users():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("SELECT id, name, pin, email, role, permissions, created_at FROM users ORDER BY id")
        users = cur.fetchall()
        cur.close()
        conn.close()
        return jsonify({'users': users})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/users', methods=['POST'])
@login_required
@permission_required('manageUsers')
def create_user():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        # Check if PIN already exists
        cur.execute("SELECT id FROM users WHERE pin = %s", (data['pin'],))
        if cur.fetchone():
            return jsonify({'error': 'PIN already exists'}), 400
        
        cur.execute("""
            INSERT INTO users (name, pin, email, role, permissions)
            VALUES (%s, %s, %s, %s, %s::jsonb)
            RETURNING id
        """, (
            data['name'],
            data['pin'],
            data.get('email', ''),
            data['role'],
            json.dumps(data['permissions'])
        ))
        
        user_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True, 'id': user_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/users/<int:user_id>', methods=['PUT'])
@login_required
@permission_required('manageUsers')
def update_user(user_id):
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        # Check if PIN already exists (if changing)
        if 'pin' in data and data['pin']:
            cur.execute("SELECT id FROM users WHERE pin = %s AND id != %s", (data['pin'], user_id))
            if cur.fetchone():
                return jsonify({'error': 'PIN already exists'}), 400
        
        update_fields = []
        params = []
        
        if 'name' in data:
            update_fields.append("name = %s")
            params.append(data['name'])
        if 'pin' in data and data['pin']:
            update_fields.append("pin = %s")
            params.append(data['pin'])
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
            return jsonify({'error': 'No fields to update'}), 400
        
        params.append(user_id)
        cur.execute(f"""
            UPDATE users 
            SET {', '.join(update_fields)}
            WHERE id = %s
        """, params)
        
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/users/<int:user_id>', methods=['DELETE'])
@login_required
@permission_required('manageUsers')
def delete_user(user_id):
    # Don't allow deleting the first admin
    if user_id == 1:
        return jsonify({'error': 'Cannot delete primary admin'}), 400
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# RESTAURANT INFO API
# =============================================

@app.route('/api/restaurant/info', methods=['GET'])
def get_restaurant_info():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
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
                'tax_rate': 8.5,
                'logo': None
            })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/restaurant/info', methods=['POST'])
@login_required
@permission_required('settings')
def update_restaurant_info():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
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
            data.get('tax_rate', 8.5),
            data.get('logo')
        ))
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# MENU ITEMS API
# =============================================

@app.route('/api/menu-items', methods=['GET'])
def get_menu_items():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM menu_items ORDER BY category, name")
        items = cur.fetchall()
        cur.close()
        conn.close()
        return jsonify({'items': items})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/menu-items', methods=['POST'])
@login_required
@permission_required('settings')
def add_menu_item():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("""
            INSERT INTO menu_items (name, price, category)
            VALUES (%s, %s, %s)
            RETURNING id
        """, (data['name'], data['price'], data['category']))
        
        item_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True, 'id': item_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/menu-items/<int:item_id>', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_menu_item(item_id):
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM menu_items WHERE id = %s", (item_id,))
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# INVENTORY API
# =============================================

@app.route('/api/inventory', methods=['GET'])
@login_required
def get_inventory():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM inventory_items ORDER BY name")
        items = cur.fetchall()
        cur.close()
        conn.close()
        return jsonify({'inventory': items})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/inventory', methods=['POST'])
@login_required
@permission_required('inventory')
def add_inventory_item():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        # Check if item already exists
        cur.execute("SELECT id FROM inventory_items WHERE LOWER(name) = LOWER(%s)", (data['name'],))
        if cur.fetchone():
            return jsonify({'error': 'Item already exists'}), 400
        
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
            'out'  # Start with 'out' status since stock is 0
        ))
        
        item_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True, 'id': item_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/inventory/<int:item_id>/receive', methods=['POST'])
@login_required
@permission_required('inventory')
def receive_inventory(item_id):
    data = request.json
    quantity = data.get('quantity')
    staff_name = session['user_name']
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        # Get current stock
        cur.execute("SELECT stock FROM inventory_items WHERE id = %s", (item_id,))
        item = cur.fetchone()
        if not item:
            return jsonify({'error': 'Item not found'}), 404
        
        new_stock = item['stock'] + quantity
        
        # Update stock
        cur.execute("""
            UPDATE inventory_items 
            SET stock = %s
            WHERE id = %s
        """, (new_stock, item_id))
        
        # Record transaction
        transaction_id = f"{datetime.now().timestamp()}{item_id}"
        cur.execute("""
            INSERT INTO inventory_transactions (id, item_id, item_name, quantity, type, staff, timestamp)
            SELECT %s, %s, name, %s, 'received', %s, %s
            FROM inventory_items WHERE id = %s
        """, (transaction_id, item_id, quantity, staff_name, datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p'), item_id))
        
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/inventory/<int:item_id>', methods=['DELETE'])
@login_required
@permission_required('inventory')
def delete_inventory_item(item_id):
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM inventory_items WHERE id = %s", (item_id,))
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# RECIPE INGREDIENTS API
# =============================================

@app.route('/api/recipes', methods=['GET'])
@login_required
def get_recipes():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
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
        
        return jsonify({'recipes': grouped})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/recipes', methods=['POST'])
@login_required
@permission_required('settings')
def add_recipe():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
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
        
        return jsonify({'success': True, 'id': recipe_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# ORDERS API
# =============================================

@app.route('/api/orders', methods=['POST'])
@login_required
def create_order():
    data = request.json
    staff_id = session['user_id']
    staff_name = session['user_name']
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        order_id = int(datetime.now().timestamp() * 1000)
        
        # Insert into kitchen_orders
        table_display = f"Table {data['table']}" if data['table'] not in ['takeout', 'delivery'] else \
                       'Takeout' if data['table'] == 'takeout' else 'Delivery'
        
        # Group items
        item_map = {}
        for item in data['items']:
            if item['name'] in item_map:
                item_map[item['name']] += 1
            else:
                item_map[item['name']] = 1
        
        items_json = [{'name': name, 'quantity': qty} for name, qty in item_map.items()]
        
        cur.execute("""
            INSERT INTO kitchen_orders (id, table_number, time, status, created_by, items)
            VALUES (%s, %s, %s, %s, %s, %s::jsonb)
        """, (
            order_id,
            table_display,
            datetime.now().strftime('%I:%M %p'),
            'new',
            staff_name,
            json.dumps(items_json)
        ))
        
        # Insert into daily_sales
        cur.execute("""
            INSERT INTO daily_sales (date, hour, total, items, table_number, payment_method, staff, tip, tendered, change, timestamp)
            VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s)
        """, (
            datetime.now().strftime('%-m/%-d/%Y'),
            datetime.now().hour,
            data['total'],
            json.dumps(data['items']),
            data['table'],
            data['paymentMethod'],
            staff_name,
            data.get('tip', 0),
            data.get('tendered'),
            data.get('change'),
            datetime.now().strftime('%-m/%-d/%Y, %I:%M:%S %p')
        ))
        
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True, 'order_id': order_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/kitchen-orders', methods=['GET'])
@login_required
def get_kitchen_orders():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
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
        
        return jsonify({'orders': orders})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/kitchen-orders/<int:order_id>/status', methods=['PUT'])
@login_required
def update_order_status(order_id):
    data = request.json
    new_status = data.get('status')
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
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
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/kitchen-orders/completed', methods=['DELETE'])
@login_required
@permission_required('reports')
def clear_completed_orders():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM kitchen_orders WHERE status = 'ready'")
        conn.commit()
        cur.close()
        conn.close()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# SALES DATA API
# =============================================

@app.route('/api/sales', methods=['GET'])
@login_required
def get_sales():
    period = request.args.get('period', 'today')
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        if period == 'today':
            today = datetime.now().strftime('%-m/%-d/%Y')
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp", (today,))
        elif period == 'yesterday':
            yesterday = (datetime.now() - timedelta(days=1)).strftime('%-m/%-d/%Y')
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp", (yesterday,))
        elif period == 'week':
            week_ago = (datetime.now() - timedelta(days=7)).strftime('%-m/%-d/%Y')
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp", (week_ago,))
        elif period == 'month':
            month_ago = (datetime.now() - timedelta(days=30)).strftime('%-m/%-d/%Y')
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp", (month_ago,))
        else:
            cur.execute("SELECT * FROM daily_sales ORDER BY timestamp DESC LIMIT 100")
        
        sales = cur.fetchall()
        cur.close()
        conn.close()
        
        return jsonify({'sales': sales})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# CHECK SETUP STATUS
# =============================================

@app.route('/api/setup/status', methods=['GET'])
def get_setup_status():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) as count FROM users")
        count = cur.fetchone()['count']
        cur.close()
        conn.close()
        
        return jsonify({'has_users': count > 0})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/setup/init', methods=['POST'])
def initialize_system():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        # Create admin user
        cur.execute("""
            INSERT INTO users (id, name, pin, email, role, permissions)
            VALUES (1, %s, %s, %s, 'admin', %s::jsonb)
        """, (
            data['admin']['name'],
            data['admin']['pin'],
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
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    print("=" * 50)
    print("🚀 Restaurant POS System")
    print("=" * 50)
    print("📍 Server: http://127.0.0.1:5000")
    print("📍 First-time setup will create admin account")
    print("=" * 50)
    app.run(debug=True, port=5000)