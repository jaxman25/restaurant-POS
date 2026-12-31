"""Authentication: login, logout, session and PIN change."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('auth', __name__)

# 5 logins per minute per IP. Local development legitimately exceeds that
# (scripted logins, reruns), so it can be raised without touching the code:
#
#     LOGIN_RATE_LIMIT=1000 python run.py
#
# The default is what production gets; neither value weakens anything else.
LOGIN_RATE_LIMIT = int(os.environ.get('LOGIN_RATE_LIMIT', '5'))
LOGIN_RATE_WINDOW = int(os.environ.get('LOGIN_RATE_WINDOW', '60'))


@bp.route('/api/auth/login', methods=['POST'])
@rate_limit(limit=LOGIN_RATE_LIMIT, window=LOGIN_RATE_WINDOW, count_failures_only=True)
def login():
    """Log in with a PIN and start a session."""
    conn = None
    try:
        # A body of `null` or a non-JSON request must be a 400, not a 500.
        data = request.get_json(silent=True) or {}
        pin = data.get('pin') if isinstance(data, dict) else None
        
        is_valid, error = Validator.validate_pin(pin)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get user with all necessary fields
        cur.execute("""
            SELECT 
                u.id, u.name, u.email, u.role, 
                COALESCE(u.permissions_granular, '{}'::jsonb) as permissions_granular,
                u.role_template, 
                COALESCE(u.branch_id, 1) as branch_id, 
                u.last_branch_id,
                u.default_station_id,
                COALESCE(u.branch_permissions, '{"viewAllBranches": false, "canSwitchBranch": false, "canManageBranches": false, "assignedBranches": []}'::jsonb) as branch_permissions,
                u.created_at,
                b.name as branch_name, 
                b.code as branch_code,
                u.permission_version,
                u.pin_hash
            FROM users u
            LEFT JOIN branches b ON COALESCE(u.last_branch_id, u.branch_id, 1) = b.id
            WHERE u.is_active = TRUE
            ORDER BY u.id
        """)
        
        # Hashes are salted, so the PIN is checked against each active user
        # with the shared verifier instead of matching a hash in SQL.
        user = None
        for candidate in cur.fetchall():
            if verify_pin(pin, candidate['pin_hash']):
                user = candidate
                break
        
        if user:
            # Transparent upgrade: a legacy SHA-256 hash (or a lower cost) is
            # replaced with the current bcrypt hash after a successful login.
            # The old PIN keeps working; the user sees nothing.
            if pin_needs_rehash(user['pin_hash']):
                try:
                    cur.execute(
                        "UPDATE users SET pin_hash = %s WHERE id = %s",
                        (hash_pin(pin), user['id']),
                    )
                    conn.commit()
                except Exception as upgrade_error:
                    logger.warning(
                        f"PIN hash upgrade failed for user id {user['id']}: {upgrade_error}"
                    )
        cur.close()
        
        if user:
            # Get granular permissions (ensure it's a dict)
            granular_permissions = dict(user['permissions_granular']) if user['permissions_granular'] else {}
            user_role = user['role']
            branch_permissions = dict(user['branch_permissions']) if user['branch_permissions'] else {}
            
            # Build legacy permissions from the single category map in
            # app.permissions, so login and permission refresh cannot drift.
            legacy_permissions = build_legacy_permissions(granular_permissions, user_role)
            
            # Determine branch ID (priority: last_branch_id > branch_id > 1)
            branch_id = user.get('last_branch_id') or user.get('branch_id') or 1
            
            # Check if user has access to this branch
            can_view_all = branch_permissions.get('viewAllBranches', False)
            assigned_branches = branch_permissions.get('assignedBranches', [])
            
            # If user doesn't have viewAllBranches and branch not assigned, use default branch
            if not can_view_all and assigned_branches and str(branch_id) not in [str(b) for b in assigned_branches]:
                # Find first assigned branch
                branch_id = int(assigned_branches[0]) if assigned_branches else 1
            
            # Set session variables
            session['user_id'] = user['id']
            session['user_name'] = user['name']
            session['user_role'] = user_role
            session['permissions_granular'] = granular_permissions
            session['permissions'] = legacy_permissions  # IMPORTANT: For frontend compatibility
            session['role_template'] = user.get('role_template')
            session['branch_permissions'] = branch_permissions
            session['branch_id'] = branch_id
            session['branch_name'] = user.get('branch_name', 'Main Branch')
            session['permission_version'] = user.get('permission_version', 2)
            session['default_station_id'] = user.get('default_station_id')
            
            session.permanent = True
            
            # Log successful login
            logger.info(f"User {user['name']} logged in successfully. Role: {user_role}, Branch: {branch_id}")
            logger.info(f"   Permissions: {legacy_permissions}")
            
            return jsonify({
                'success': True,
                'user': {
                    'id': user['id'],
                    'name': user['name'],
                    'role': user_role,
                    'permissions': legacy_permissions,
                    'permissions_granular': granular_permissions,
                    'role_template': user.get('role_template'),
                    'branch_permissions': branch_permissions,
                    'default_station_id': user.get('default_station_id')
                },
                'branch': {
                    'id': branch_id,
                    'name': user.get('branch_name', 'Main Branch'),
                    'code': user.get('branch_code')
                }
            })
        else:
            logger.warning("Failed login attempt")
            return jsonify({'success': False, 'error': 'Invalid PIN'}), 401
            
    except Exception as e:
        logger.error(f"Login error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': 'Login failed. Please try again.'}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/auth/permissions', methods=['GET'])
@login_required
def get_current_permissions():
    """Get current user's granular permissions and legacy permissions"""
    try:
        user_permissions = session.get('permissions_granular', {})
        user_role = session.get('user_role')
        
        # Create legacy permissions object for compatibility
        pos_permission = (
            user_permissions.get('pos.view_menu', False) or
            user_permissions.get('pos.add_to_cart', False) or
            user_permissions.get('pos.process_payment', False) or
            user_role == 'admin'
        )
        
        kitchen_permission = (
            any(key.startswith('kitchen.') and value for key, value in user_permissions.items()) or
            user_role in ['admin', 'cook', 'chef']
        )
        
        inventory_permission = (
            any(key.startswith('inventory.') and value for key, value in user_permissions.items()) or
            user_role in ['admin', 'manager', 'stock_manager']
        )
        
        reports_permission = (
            any(key.startswith('reports.') and value for key, value in user_permissions.items()) or
            user_role in ['admin', 'manager', 'accountant']
        )
        
        settings_permission = (
            any(key.startswith('settings.') and value for key, value in user_permissions.items()) or
            user_role == 'admin'
        )
        
        manage_users_permission = (
            user_permissions.get('users.assign_permissions', False) or
            user_permissions.get('users.create', False) or
            user_permissions.get('users.edit', False) or
            user_permissions.get('users.delete', False) or
            user_role == 'admin'
        )
        
        legacy_permissions = {
            'pos': pos_permission,
            'kitchen': kitchen_permission,
            'inventory': inventory_permission,
            'reports': reports_permission,
            'settings': settings_permission,
            'manageUsers': manage_users_permission
        }
        
        return jsonify({
            'success': True,
            'permissions': user_permissions,
            'legacy_permissions': legacy_permissions,
            'role': user_role,
            'role_template': session.get('role_template')
        })
        
    except Exception as e:
        logger.error(f"Error getting permissions: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500


@bp.route('/api/auth/logout', methods=['POST'])
def logout():
    """Logout user"""
    session.clear()
    return jsonify({'success': True})


@bp.route('/api/auth/me', methods=['GET'])
def get_current_user():
    """Get current authenticated user with permissions"""
    if 'user_id' in session:
        return jsonify({
            'authenticated': True,
            'user': {
                'id': session['user_id'],
                'name': session['user_name'],
                'role': session['user_role'],
                'permissions': session.get('permissions', {}),
                'permissions_granular': session.get('permissions_granular', {}),
                'default_station_id': session.get('default_station_id')
            }
        })
    else:
        return jsonify({'authenticated': False}), 401


@bp.route('/api/auth/change-pin', methods=['POST'])
@login_required
def change_pin():
    """Change user PIN with verification"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            data = {}
        current_pin = data.get('currentPin')
        new_pin = data.get('newPin')
        user_id = session['user_id']
        
        if not current_pin or not new_pin:
            return jsonify({'success': False, 'error': 'Current PIN and new PIN required'}), 400
        
        # Same rules as login, so a number or non-ASCII digits are a 400 here too.
        new_pin_valid, _ = Validator.validate_pin(new_pin)
        if not new_pin_valid:
            return jsonify({'success': False, 'error': 'New PIN must be 6-8 digits'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current user's PIN hash
        cur.execute("SELECT pin_hash FROM users WHERE id = %s", (user_id,))
        user = cur.fetchone()
        
        if not user:
            return jsonify({'success': False, 'error': 'User not found'}), 404
        
        # Verify current PIN (accepts a legacy hash, then it is replaced below)
        if not verify_pin(current_pin, user['pin_hash']):
            return jsonify({'success': False, 'error': 'Current PIN is incorrect'}), 401
        
        # Check if new PIN already exists
        if pin_hash_in_use(cur, new_pin, exclude_user_id=user_id):
            return jsonify({'success': False, 'error': 'PIN already in use by another user'}), 400
        
        # Update to new PIN
        new_hash = hash_pin(new_pin)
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
