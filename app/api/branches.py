"""Multi-branch management and switching."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('branches', __name__)


def copy_restaurant_info(cur, branch_id, existing, data):
    """Give a new branch its own restaurant_info row, copied where possible."""
    if existing:
        source = dict(existing)
    else:
        source = {
            'name': data['name'],
            'address': data.get('address', ''),
            'city': '', 'state': '', 'zip': '',
            'phone': data.get('phone', ''),
            'tax_rate': 16.0,
            'logo': None,
            'receipt_footer': 'Thank you for dining with us! Please come again.',
        }
    cur.execute("""
        INSERT INTO restaurant_info (branch_id, name, address, city, state, zip, phone, tax_rate, logo, receipt_footer)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (branch_id) DO NOTHING
    """, (
        branch_id,
        source.get('name') or data['name'],
        source.get('address', ''),
        source.get('city', ''),
        source.get('state', ''),
        source.get('zip', ''),
        source.get('phone', ''),
        source.get('tax_rate', 16.0),
        source.get('logo'),
        source.get('receipt_footer', 'Thank you for dining with us! Please come again.'),
    ))

@bp.route('/api/branches', methods=['GET'])
@login_required
@granular_permission_required('branches.view')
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


@bp.route('/api/branches', methods=['POST'])
@login_required
@granular_permission_required('branches.create')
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
        
        # Start transaction
        conn.autocommit = False
        
        try:
            # Check if branch code already exists
            cur.execute("SELECT id FROM branches WHERE code = %s", (data['code'],))
            if cur.fetchone():
                conn.rollback()
                return jsonify({'success': False, 'error': 'Branch code already exists'}), 400
            
            # If setting as default, remove default from others
            if data.get('is_default', False):
                cur.execute("UPDATE branches SET is_default = FALSE")
            
            # Insert the new branch
            cur.execute("""
                INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb)
                RETURNING id
            """, (
                data['name'],
                data['code'],
                data.get('address', ''),
                data.get('phone', ''),
                data.get('email', ''),
                data.get('manager', ''),
                data.get('is_default', False),
                json.dumps(data.get('settings', {}))
            ))
            
            branch_id = cur.fetchone()['id']
            
            # Give the branch a default kitchen station. Guarded in a savepoint
            # like the restaurant_info copy below: before migration 011 the
            # table does not exist, and creating the branch matters more.
            cur.execute("SAVEPOINT kitchen_station_seed")
            try:
                cur.execute("""
                    INSERT INTO kitchen_stations (branch_id, name, code, sort_order, is_default, is_active)
                    VALUES (%s, 'Kitchen', 'MAIN', 0, TRUE, TRUE)
                    ON CONFLICT DO NOTHING
                """, (branch_id,))
            except Exception as station_error:
                logger.warning(f"Could not create the default kitchen station for branch {branch_id}: {station_error}")
                cur.execute("ROLLBACK TO SAVEPOINT kitchen_station_seed")
            cur.execute("RELEASE SAVEPOINT kitchen_station_seed")
            
            # Create restaurant_info for the new branch by copying from an existing branch
            # First, try to find any existing restaurant_info
            cur.execute("""
                SELECT name, address, city, state, zip, phone, tax_rate, logo, receipt_footer 
                FROM restaurant_info 
                WHERE branch_id IS NOT NULL 
                LIMIT 1
            """)
            default_restaurant = cur.fetchone()
            
            # Until migration 010 runs, restaurant_info still carries
            # CHECK (id = 1), so the copy below cannot succeed for a second
            # branch. Guard it in a savepoint: creating the branch matters more
            # than copying its details, and an aborted transaction would lose it.
            cur.execute("SAVEPOINT restaurant_info_copy")
            try:
                copy_restaurant_info(cur, branch_id, default_restaurant, data)
            except Exception as copy_error:
                logger.warning(f"Could not copy restaurant info to branch {branch_id}: {copy_error}")
                cur.execute("ROLLBACK TO SAVEPOINT restaurant_info_copy")
            cur.execute("RELEASE SAVEPOINT restaurant_info_copy")
            
            # Create default table sections for the new branch
            cur.execute("""
                INSERT INTO table_sections (name, description, color, branch_id, display_order, is_active)
                VALUES 
                    ('Indoor', 'Main indoor dining area', '#3498db', %s, 1, TRUE),
                    ('Outdoor', 'Outdoor patio seating', '#27ae60', %s, 2, TRUE),
                    ('VIP', 'VIP lounge area', '#9b59b6', %s, 3, TRUE),
                    ('Bar', 'Bar counter and high-top tables', '#f39c12', %s, 4, TRUE)
                ON CONFLICT DO NOTHING
            """, (branch_id, branch_id, branch_id, branch_id))
            
            conn.commit()
            cur.close()
            
            logger.info(f"✅ Branch created: {data['name']} (ID: {branch_id})")
            return jsonify({'success': True, 'id': branch_id})
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Transaction error: {e}")
            import traceback
            traceback.print_exc()
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        logger.error(f"Error creating branch: {e}")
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
            conn.autocommit = True
            release_db_connection(conn)


@bp.route('/api/branches/<int:branch_id>/switch', methods=['POST', 'OPTIONS'])
@login_required
def switch_branch(branch_id):
    """Switch current branch - loads branch-specific data into session"""
    if request.method == 'OPTIONS':
        response = jsonify({'success': True})
        response.headers.add('Access-Control-Allow-Methods', 'POST, OPTIONS')
        response.headers.add('Access-Control-Allow-Headers', 'Content-Type')
        return response, 200
    
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if branch exists
        cur.execute("SELECT id, name, code, address, phone, email, manager, is_default, settings FROM branches WHERE id = %s", (branch_id,))
        branch = cur.fetchone()
        
        if not branch:
            cur.close()
            return jsonify({'success': False, 'error': 'Branch not found'}), 404
        
        # Get user info
        user_id = session.get('user_id')
        if not user_id:
            cur.close()
            return jsonify({'success': False, 'error': 'User not authenticated'}), 401
        
        # Update user's last_branch_id
        cur.execute("UPDATE users SET last_branch_id = %s WHERE id = %s", (branch_id, user_id))
        conn.commit()
        
        # Store branch in session
        session['branch_id'] = branch_id
        session['branch_name'] = branch['name']
        session['branch_code'] = branch.get('code', '')
        session.modified = True
        
        cur.close()
        
        logger.info(f"User {session.get('user_name')} switched to branch: {branch['name']} (ID: {branch_id}) - saved for next login")
        
        # Convert branch data for JSON response
        branch_data = {}
        for key, value in dict(branch).items():
            if isinstance(value, datetime):
                branch_data[key] = value.isoformat()
            elif isinstance(value, Decimal):
                branch_data[key] = float(value)
            else:
                branch_data[key] = value
        
        return jsonify({
            'success': True,
            'branch': branch_data,
            'message': f'Switched to {branch["name"]}'
        })
        
    except Exception as e:
        logger.error(f"Error switching branch: {e}")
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


@bp.route('/api/branches/<int:branch_id>', methods=['PUT'])
@login_required
@granular_permission_required('branches.edit')
def update_branch(branch_id):
    """Update a branch with SQL injection protection"""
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
        
        # Build update query with validated fields
        update_fields = []
        params = []
        
        # Allowed fields for branches table
        allowed_branch_fields = {
            'name', 'code', 'address', 'phone', 'email', 'manager', 'is_default'
        }
        
        for field, value in data.items():
            if field in allowed_branch_fields:
                # Validate the column name
                validate_column_name(field, 'branches')
                update_fields.append(f"{field} = %s")
                params.append(value)
        
        if 'settings' in data:
            validate_column_name('settings', 'branches')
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
        logger.info(f"📝 Executing safe update query")
        
        cur.execute(query, params)
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Branch {branch_id} updated successfully")
        return jsonify({'success': True})
        
    except ValueError as e:
        logger.error(f"Validation error updating branch: {e}")
        return jsonify({'success': False, 'error': str(e)}), 400
    except Exception as e:
        logger.error(f"Error updating branch: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/branches/<int:branch_id>', methods=['DELETE'])
@login_required
@granular_permission_required('branches.delete')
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


@bp.route('/api/branches/<int:branch_id>/set-default', methods=['POST'])
@login_required
@granular_permission_required('branches.edit')
def set_default_branch(branch_id):
    """Set a branch as the default"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if branch exists
        cur.execute("SELECT id FROM branches WHERE id = %s", (branch_id,))
        if not cur.fetchone():
            return jsonify({'success': False, 'error': 'Branch not found'}), 404
        
        # Remove default from all branches, then set this one
        cur.execute("UPDATE branches SET is_default = FALSE")
        cur.execute("UPDATE branches SET is_default = TRUE WHERE id = %s", (branch_id,))
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error setting default branch: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
