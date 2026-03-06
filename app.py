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
# STATIC ROUTE 
# =============================================

@app.route('/static/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)

# =============================================
# API ROUTES 
# =============================================

# AUTHENTICATION API
@app.route('/api/auth/login', methods=['POST'])
def login():
    """Login with PIN - now using hashed PIN"""
    data = request.json
    pin = data.get('pin')
    
    if not pin:
        return jsonify({'success': False, 'error': 'PIN required'}), 400
    
    pin_hash = hash_pin(pin)
    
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

# CHANGE PIN
@app.route('/api/auth/change-pin', methods=['POST'])
@login_required
def change_pin():
    """Change user PIN with verification"""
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

# SETUP API
@app.route('/api/setup/status', methods=['GET'])
def get_setup_status():
    conn = get_db_connection()
    if not conn:
        return jsonify({'has_users': False}), 200
    
    try:
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) as count FROM users")
        result = cur.fetchone()
        count = result['count'] if result else 0
        cur.close()
        conn.close()
        
        return jsonify({'has_users': count > 0})
    except Exception as e:
        print(f"Error checking setup status: {e}")
        return jsonify({'has_users': False}), 200

@app.route('/api/setup/init', methods=['POST'])
def initialize_system():
    data = request.json
    
    conn = get_db_connection()
    if not conn:
        return jsonify({'success': False, 'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        
        pin_hash = hash_pin(data['admin']['pin'])
        
        cur.execute("""
            INSERT INTO users (id, name, pin_hash, email, role, permissions)
            VALUES (1, %s, %s, %s, 'admin', %s::jsonb)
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
        
        return jsonify({'success': True})
    except Exception as e:
        print(f"Setup error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

# USERS MANAGEMENT API
@app.route('/api/users', methods=['GET'])
@login_required
@permission_required('manageUsers')
def get_users():
    conn = get_db_connection()
    if not conn:
        return jsonify({'error': 'Database connection failed'}), 500
    
    try:
        cur = conn.cursor()
        cur.execute("SELECT id, name, email, role, permissions, created_at FROM users ORDER BY id")
        users = cur.fetchall()
        cur.close()
        conn.close()
        return jsonify({'users': users})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# =============================================
# CATCH-ALL ROUTE - THIS MUST BE LAST
# =============================================

@app.route('/')
@app.route('/<path:path>')
def serve_dashboard(path=None):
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
    print("✅ First-time setup will create admin account")
    print("✅ All PINs are securely hashed")
    print("=" * 60)
    app.run(debug=True, port=5000)