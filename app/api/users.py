"""Users, permissions and role templates."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('users', __name__)


def _clean_default_station(cur, raw, branch_id):
    """Validate a default KDS station id against the branch's active stations.

    Returns (station_id or None, error or None). An empty value or null means
    "All stations". A station from another branch or an inactive station is
    rejected with a clear message.
    """
    if raw is None or raw == '':
        return None, None
    if isinstance(raw, bool):
        return None, 'default_station_id must be a station id or null'
    try:
        station_id = int(raw)
    except (TypeError, ValueError):
        return None, 'default_station_id must be a station id or null'
    cur.execute(
        "SELECT id, branch_id, is_active FROM kitchen_stations WHERE id = %s",
        (station_id,),
    )
    station = cur.fetchone()
    if not station or station.get('branch_id') != branch_id:
        return None, 'Station not found in this branch'
    if not station.get('is_active'):
        return None, 'Station is not active'
    return station_id, None

@bp.route('/api/users', methods=['GET'])
@login_required
@granular_permission_required('users.view')
def get_users_granular():
    """Get all users - requires users.view permission"""
    conn = None
    try:
        logger.info(f"GET /api/users called by user: {session.get('user_name')} (ID: {session.get('user_id')})")
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Simple query to get all users
        cur.execute("""
            SELECT id, name, email, role, permissions, permissions_granular, 
                   role_template, branch_id, default_station_id, is_active, created_at, updated_at 
            FROM users 
            ORDER BY id
        """)
        
        users = cur.fetchall()
        cur.close()
        
        logger.info(f"Found {len(users)} users in database")
        
        # Log each user for debugging
        for user in users:
            logger.info(f"   User: ID={user['id']}, Name={user['name']}, Role={user['role']}")
        
        # Convert to list of dicts
        users_list = []
        for user in users:
            user_dict = dict(user)
            # Convert JSONB to dict if needed
            if user_dict.get('permissions'):
                user_dict['permissions'] = dict(user_dict['permissions']) if user_dict['permissions'] else {}
            if user_dict.get('permissions_granular'):
                user_dict['permissions_granular'] = dict(user_dict['permissions_granular']) if user_dict['permissions_granular'] else {}
            users_list.append(user_dict)
        
        return jsonify({'success': True, 'users': users_list})
        
    except Exception as e:
        logger.error(f"Error getting users: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/users/<int:user_id>/permissions', methods=['PUT'])
@login_required
@granular_permission_required('users.assign_permissions')
def update_user_permissions_granular(user_id):
    """Update granular permissions for a user"""
    conn = None
    try:
        data = request.json
        permissions = data.get('permissions', {})
        role_template = data.get('role_template')
        
        # Validate permissions belong to valid categories
        for perm_key in permissions.keys():
            category = perm_key.split('.')[0]
            if category not in PERMISSION_CATEGORIES:
                return jsonify({'success': False, 'error': f'Invalid permission category: {category}'}), 400
        
        # Don't allow editing your own permissions to prevent lockout
        if user_id == session.get('user_id'):
            return jsonify({'success': False, 'error': 'Cannot modify your own permissions'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            UPDATE users 
            SET permissions_granular = %s::jsonb,
                role_template = %s,
                updated_at = CURRENT_TIMESTAMP,
                permission_version = 2
            WHERE id = %s
        """, (json.dumps(permissions), role_template, user_id))
        
        conn.commit()
        cur.close()
        
        logger.info(f"Updated permissions for user {user_id}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating user permissions: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/users/<int:user_id>/permissions', methods=['GET'])
@login_required
@granular_permission_required('users.view')
def get_user_permissions_granular(user_id):
    """Get granular permissions for a specific user"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT permissions_granular, role_template, role, name
            FROM users 
            WHERE id = %s
        """, (user_id,))
        user = cur.fetchone()
        cur.close()
        
        if not user:
            return jsonify({'success': False, 'error': 'User not found'}), 404
        
        return jsonify({
            'success': True,
            'permissions': user['permissions_granular'] or {},
            'role_template': user.get('role_template'),
            'role': user['role'],
            'name': user['name']
        })
        
    except Exception as e:
        logger.error(f"Error getting user permissions: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/users', methods=['POST'])
@login_required
@granular_permission_required('users.create')
def create_user_granular():
    """Create new user with granular permissions - FIXED with validation"""
    conn = None
    try:
        data = request.json
        
        name = sanitize_string(data.get('name', ''))
        email = sanitize_string(data.get('email', ''))
        pin = data.get('pin')
        role_template = data.get('role_template', 'staff')
        
        # Validate required fields
        if not name:
            return jsonify({'success': False, 'error': 'Name is required'}), 400
        
        if not pin or len(pin) < 6 or len(pin) > 8 or not pin.isdigit():
            return jsonify({'success': False, 'error': 'PIN must be 6-8 digits'}), 400
        
        # Validate email format if provided
        if email:
            is_valid, error = Validator.validate_email(email)
            if not is_valid:
                return jsonify({'success': False, 'error': error}), 400
        
        # Validate role template
        valid_templates = ['admin', 'manager', 'supervisor', 'cashier', 'cashier_senior', 
                          'cook', 'chef', 'waiter', 'bartender', 'stock_manager', 
                          'stock_assistant', 'accountant', 'auditor']
        if role_template not in valid_templates:
            return jsonify({'success': False, 'error': f'Invalid role template. Must be one of: {valid_templates}'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        pin_hash = hash_pin(pin)
        
        # Check if PIN already exists
        cur.execute("SELECT id FROM users WHERE pin_hash = %s", (pin_hash,))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'PIN already in use'}), 400
        
        # Check if email already exists (if provided)
        if email:
            cur.execute("SELECT id FROM users WHERE email = %s AND email != ''", (email,))
            if cur.fetchone():
                return jsonify({'success': False, 'error': 'Email already in use'}), 400
        
        # Get permissions based on role template
        permissions = get_permissions_for_template(role_template)
        
        # Map role template to legacy role
        role_mapping = {
            'admin': 'admin',
            'manager': 'manager', 
            'supervisor': 'manager',
            'cashier': 'staff',
            'cashier_senior': 'staff',
            'cook': 'cook',
            'chef': 'cook',
            'waiter': 'staff',
            'bartender': 'staff',
            'stock_manager': 'manager',
            'stock_assistant': 'staff',
            'accountant': 'staff',
            'auditor': 'staff'
        }
        role = role_mapping.get(role_template, 'staff')
        
        # Get branch permissions from request or use defaults
        branch_permissions = data.get('branchPermissions', {
            'viewAllBranches': False,
            'canSwitchBranch': False,
            'canManageBranches': False,
            'assignedBranches': []
        })
        
        # Validate assigned branches exist
        assigned_branches = branch_permissions.get('assignedBranches', [])
        if assigned_branches:
            placeholders = ','.join(['%s'] * len(assigned_branches))
            cur.execute(f"SELECT id FROM branches WHERE id IN ({placeholders})", assigned_branches)
            existing_branches = [row['id'] for row in cur.fetchall()]
            invalid_branches = [b for b in assigned_branches if int(b) not in existing_branches]
            if invalid_branches:
                return jsonify({'success': False, 'error': f'Invalid branch IDs: {invalid_branches}'}), 400
        
        # Get default branch ID
        default_branch_id = session.get('branch_id')
        if not default_branch_id:
            cur.execute("SELECT id FROM branches WHERE is_default = TRUE LIMIT 1")
            default_branch = cur.fetchone()
            default_branch_id = default_branch['id'] if default_branch else 1
        
        # Default KDS station for this user (empty/null means All stations).
        default_station_id, station_error = _clean_default_station(
            cur, data.get('default_station_id'), default_branch_id
        )
        if station_error:
            cur.close()
            return jsonify({'success': False, 'error': station_error}), 400

        # Insert user - let database generate ID
        cur.execute("""
            INSERT INTO users (
                name, pin_hash, email, role, permissions_granular, role_template, 
                branch_id, branch_permissions, permission_version, is_active,
                default_station_id
            )
            VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, 2, TRUE, %s)
            RETURNING id
        """, (
            name, pin_hash, email or None, role, 
            json.dumps(permissions), role_template, 
            default_branch_id, json.dumps(branch_permissions), default_station_id
        ))
        
        user_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"User created: {name} (ID: {user_id}, Template: {role_template}, Role: {role})")
        return jsonify({'success': True, 'id': user_id})
        
    except Exception as e:
        logger.error(f"Error creating user: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/permissions/categories', methods=['GET'])
@login_required
@granular_permission_required('users.assign_permissions')
def get_permission_categories():
    """Get all permission categories for UI display"""
    return jsonify({
        'success': True,
        'categories': PERMISSION_CATEGORIES,
        'role_templates': ROLE_TEMPLATES
    })


@bp.route('/api/users/<int:user_id>', methods=['PUT'])
@login_required
@granular_permission_required('users.edit')
def update_user(user_id):
    """Update a user - FIXED with proper validation"""
    conn = None
    try:
        data = request.json
        
        # Don't allow editing your own permissions to prevent lockout
        if user_id == session.get('user_id') and 'permissions_granular' in data:
            return jsonify({'success': False, 'error': 'Cannot modify your own permissions'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if user exists
        cur.execute("SELECT id, name, role FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        if not user:
            return jsonify({'success': False, 'error': 'User not found'}), 404
        
        update_fields = []
        params = []
        
        # Update name
        if 'name' in data and data['name']:
            update_fields.append("name = %s")
            params.append(sanitize_string(data['name']))
        
        # Update email
        if 'email' in data:
            email = sanitize_string(data['email']) if data['email'] else None
            if email:
                is_valid, error = Validator.validate_email(email)
                if not is_valid:
                    return jsonify({'success': False, 'error': error}), 400
                
                # Check if email already in use
                cur.execute("SELECT id FROM users WHERE email = %s AND id != %s AND email != ''", (email, user_id))
                if cur.fetchone():
                    return jsonify({'success': False, 'error': 'Email already in use'}), 400
            
            update_fields.append("email = %s")
            params.append(email)
        
        # Update PIN
        if 'pin' in data and data['pin']:
            new_pin = data['pin']
            if len(new_pin) < 6 or len(new_pin) > 8 or not new_pin.isdigit():
                return jsonify({'success': False, 'error': 'PIN must be 6-8 digits'}), 400
            
            new_hash = hash_pin(new_pin)
            
            # Check if PIN already exists
            cur.execute("SELECT id FROM users WHERE pin_hash = %s AND id != %s", (new_hash, user_id))
            if cur.fetchone():
                return jsonify({'success': False, 'error': 'PIN already in use'}), 400
            
            update_fields.append("pin_hash = %s")
            params.append(new_hash)
        
        # Update role template
        if 'role_template' in data:
            valid_templates = ['admin', 'manager', 'supervisor', 'cashier', 'cashier_senior', 
                              'cook', 'chef', 'waiter', 'bartender', 'stock_manager', 
                              'stock_assistant', 'accountant', 'auditor']
            if data['role_template'] not in valid_templates:
                return jsonify({'success': False, 'error': f'Invalid role template'}), 400
            
            # Update legacy role
            role_mapping = {
                'admin': 'admin', 'manager': 'manager', 'supervisor': 'manager',
                'cashier': 'staff', 'cashier_senior': 'staff', 'cook': 'cook',
                'chef': 'cook', 'waiter': 'staff', 'bartender': 'staff',
                'stock_manager': 'manager', 'stock_assistant': 'staff',
                'accountant': 'staff', 'auditor': 'staff'
            }
            new_role = role_mapping.get(data['role_template'], 'staff')
            
            # Demoting the only admin leaves nobody who can open these screens.
            if new_role != 'admin' and user['role'] == 'admin' and count_other_active_admins(cur, user_id) == 0:
                cur.close()
                return jsonify({'success': False, 'error': 'Cannot remove the last admin'}), 400
            
            update_fields.append("role_template = %s")
            params.append(data['role_template'])
            
            # Update permissions based on new template
            new_permissions = get_permissions_for_template(data['role_template'])
            update_fields.append("permissions_granular = %s::jsonb")
            params.append(json.dumps(new_permissions))
            
            update_fields.append("role = %s")
            params.append(new_role)
        
        # Update granular permissions directly
        if 'permissions_granular' in data and user_id != session.get('user_id'):
            permissions = data['permissions_granular']
            
            # Validate permission keys
            for perm_key in permissions.keys():
                category = perm_key.split('.')[0]
                if category not in PERMISSION_CATEGORIES:
                    return jsonify({'success': False, 'error': f'Invalid permission: {perm_key}'}), 400
                if not isinstance(permissions[perm_key], bool):
                    return jsonify({'success': False, 'error': f'Permission {perm_key} must be boolean'}), 400
            
            update_fields.append("permissions_granular = %s::jsonb")
            params.append(json.dumps(permissions))
            update_fields.append("permission_version = 2")
        
        # Update branch permissions
        if 'branchPermissions' in data:
            branch_perms = data['branchPermissions']
            assigned_branches = branch_perms.get('assignedBranches', [])
            
            # Validate assigned branches exist
            if assigned_branches:
                placeholders = ','.join(['%s'] * len(assigned_branches))
                cur.execute(f"SELECT id FROM branches WHERE id IN ({placeholders})", assigned_branches)
                existing_branches = [row['id'] for row in cur.fetchall()]
                invalid_branches = [b for b in assigned_branches if int(b) not in existing_branches]
                if invalid_branches:
                    return jsonify({'success': False, 'error': f'Invalid branch IDs: {invalid_branches}'}), 400
            
            update_fields.append("branch_permissions = %s::jsonb")
            params.append(json.dumps(branch_perms))
        
        # Update default KDS station (empty or null clears the binding).
        default_station_touched = False
        default_station_id = None
        if 'default_station_id' in data:
            default_station_id, station_error = _clean_default_station(
                cur, data.get('default_station_id'), session.get('branch_id')
            )
            if station_error:
                return jsonify({'success': False, 'error': station_error}), 400
            update_fields.append("default_station_id = %s")
            params.append(default_station_id)
            default_station_touched = True

        if not update_fields:
            return jsonify({'success': False, 'error': 'No fields to update'}), 400
        
        update_fields.append("updated_at = CURRENT_TIMESTAMP")
        params.append(user_id)
        
        query = f"UPDATE users SET {', '.join(update_fields)} WHERE id = %s"
        cur.execute(query, params)
        conn.commit()
        cur.close()
        
        # If this user is the current user and permissions were updated, 
        # mark session as needing refresh (next request will reload)
        if user_id == session.get('user_id'):
            session['permissions_need_refresh'] = True
            if default_station_touched:
                session['default_station_id'] = default_station_id
            logger.info(f"User {user['name']} updated their own permissions - session will refresh on next request")
        
        logger.info(f"User {user_id} updated successfully")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating user: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


def count_other_active_admins(cur, user_id):
    """Number of active admins besides ``user_id``.

    The primary-admin check (id 1) is not enough: id 1 can be demoted, and any
    other admin can be the last one. Removing every admin locks the settings,
    users and permissions screens away from everyone.
    """
    cur.execute(
        "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = TRUE AND id != %s",
        (user_id,)
    )
    row = cur.fetchone()
    return int(row['n']) if row else 0


@bp.route('/api/users/<int:user_id>', methods=['DELETE'])
@login_required
@granular_permission_required('users.delete')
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
        cur.execute("SELECT role FROM users WHERE id = %s", (user_id,))
        target = cur.fetchone()
        if not target:
            cur.close()
            return jsonify({'success': False, 'error': 'User not found'}), 404
        if target['role'] == 'admin' and count_other_active_admins(cur, user_id) == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Cannot delete the last admin'}), 400
        
        cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'User not found'}), 404
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting user: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/users/<int:user_id>/reset-pin', methods=['POST'])
@login_required
@granular_permission_required('users.reset_pin')
def reset_user_pin(user_id):
    """Reset another user's PIN"""
    conn = None
    try:
        data = request.json
        new_pin = data.get('pin')
        
        if not new_pin or len(new_pin) < 6 or len(new_pin) > 8 or not new_pin.isdigit():
            return jsonify({'success': False, 'error': 'PIN must be 6-8 digits'}), 400
        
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
