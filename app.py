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
# LOGGING CONFIGURATION - FULLY FIXED
# =============================================

# Fix Windows console encoding for emojis
if sys.platform == 'win32':
    import codecs
    # Set console to UTF-8 to handle emojis properly
    if hasattr(sys.stdout, 'buffer'):
        sys.stdout = codecs.getwriter('utf-8')(sys.stdout.buffer, 'strict')
        sys.stderr = codecs.getwriter('utf-8')(sys.stderr.buffer, 'strict')

# Create logs directory if it doesn't exist
if not os.path.exists('logs'):
    os.makedirs('logs')
    print("📁 Created logs directory")

# Configure logging with UTF-8 encoding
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
        
        logger.info(f"Change PIN request for user {user_id}")
        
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
        
        logger.info(f"PIN changed successfully for user {user_id}")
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
        
        logger.info(f"Setup status: {'has users' if count > 0 else 'no users'}")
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
        logger.info(f"Setup init with data: {data}")
        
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
        
        logger.info("Setup completed successfully")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Setup error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# INVENTORY API
# =============================================

@app.route('/api/inventory/<int:item_id>/receive', methods=['POST'])
@login_required
@permission_required('inventory')
def receive_inventory(item_id):
    """Receive stock for an inventory item"""
    conn = None
    try:
        data = request.json
        quantity, error = validate_positive_number(data.get('quantity'), 'Quantity')
        
        if error:
            return jsonify({'success': False, 'error': error}), 400
        
        staff_name = session['user_name']
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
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
        
        logger.info(f"Received {quantity} of item {item_id}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error receiving stock: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# KITCHEN ORDERS API - SINGLE CORRECT VERSION
# =============================================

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
        
        logger.info(f"Deleted {deleted_count} completed orders: {deleted_ids}")
        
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
# HEALTH CHECK API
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
    print("API routes are before catch-all")
    print("Sales API date formatting fixed")
    print("All endpoints should work now")
    print("=" * 60)
    app.run(debug=True, port=5000)