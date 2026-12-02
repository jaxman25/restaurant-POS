"""Table sections, tables and reservations."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('tables', __name__)

@bp.route('/api/table-sections', methods=['GET'])
@login_required
@granular_permission_required('tables.view')
def get_table_sections():
    """Get all table sections for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'sections': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': True, 'sections': []})
        
        cur.execute("""
            SELECT * FROM table_sections 
            WHERE branch_id = %s AND is_active = TRUE 
            ORDER BY display_order, name
        """, (branch_id,))
        
        sections = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float for JSON
        sections_list = []
        for section in sections:
            section_dict = dict(section)
            sections_list.append(section_dict)
        
        return jsonify({'success': True, 'sections': sections_list})
        
    except Exception as e:
        logger.error(f"Error getting table sections: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e), 'sections': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/table-sections', methods=['POST'])
@login_required
@granular_permission_required('tables.create')
def create_table_section():
    """Create a new table section"""
    conn = None
    try:
        data = request.json
        
        if not data.get('name'):
            return jsonify({'success': False, 'error': 'Section name is required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Check if section name already exists
        cur.execute("SELECT id FROM table_sections WHERE name = %s AND branch_id = %s", (data['name'], branch_id))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Section name already exists'}), 400
        
        cur.execute("""
            INSERT INTO table_sections (name, description, color, branch_id, display_order)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
        """, (
            data['name'],
            data.get('description', ''),
            data.get('color', '#3498db'),
            branch_id,
            data.get('display_order', 0)
        ))
        
        section_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Table section created: {data['name']} (ID: {section_id})")
        return jsonify({'success': True, 'id': section_id})
        
    except Exception as e:
        logger.error(f"Error creating table section: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/table-sections/<int:section_id>', methods=['PUT'])
@login_required
@granular_permission_required('tables.edit')
def update_table_section(section_id):
    """Update a table section"""
    conn = None
    try:
        data = request.json
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if section belongs to current branch
        cur.execute("SELECT id FROM table_sections WHERE id = %s AND branch_id = %s", (section_id, branch_id))
        if not cur.fetchone():
            return jsonify({'success': False, 'error': 'Section not found'}), 404
        
        update_fields = []
        params = []
        
        if 'name' in data:
            update_fields.append("name = %s")
            params.append(data['name'])
        if 'description' in data:
            update_fields.append("description = %s")
            params.append(data['description'])
        if 'color' in data:
            update_fields.append("color = %s")
            params.append(data['color'])
        if 'display_order' in data:
            update_fields.append("display_order = %s")
            params.append(data['display_order'])
        if 'is_active' in data:
            update_fields.append("is_active = %s")
            params.append(data['is_active'])
        
        if update_fields:
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            params.append(section_id)
            cur.execute(f"UPDATE table_sections SET {', '.join(update_fields)} WHERE id = %s", params)
            conn.commit()
        
        cur.close()
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating table section: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables', methods=['GET'])
@login_required
@granular_permission_required('tables.view')
def get_restaurant_tables():
    """Get all tables for current branch with section info"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'tables': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        logger.info(f"🔍 Getting tables for branch_id: {branch_id} (from session)")
        
        if not branch_id:
            logger.warning("No branch_id in session, returning empty tables")
            return jsonify({'success': True, 'tables': []})
        
        cur.execute("""
            SELECT 
                t.*,
                s.name as section_name,
                s.color as section_color,
                s.display_order as section_order
            FROM restaurant_tables t
            JOIN table_sections s ON t.section_id = s.id
            WHERE t.branch_id = %s AND t.is_active = TRUE
            ORDER BY s.display_order, t.display_order, t.table_number
        """, (branch_id,))
        
        tables = cur.fetchall()
        cur.close()
        
        logger.info(f"✅ Found {len(tables)} tables for branch {branch_id}")
        
        tables_list = []
        for table in tables:
            table_dict = dict(table)
            tables_list.append(table_dict)
        
        return jsonify({'success': True, 'tables': tables_list})
        
    except Exception as e:
        logger.error(f"Error getting restaurant tables: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e), 'tables': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables', methods=['POST'])
@login_required
@granular_permission_required('tables.create')
def create_restaurant_table():
    """Create a new restaurant table"""
    conn = None
    try:
        data = request.json
        
        if not data.get('table_number'):
            return jsonify({'success': False, 'error': 'Table number is required'}), 400
        
        if not data.get('section_id'):
            return jsonify({'success': False, 'error': 'Section is required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Check if table number already exists in this section
        cur.execute("""
            SELECT id FROM restaurant_tables 
            WHERE table_number = %s AND section_id = %s AND branch_id = %s
        """, (data['table_number'], data['section_id'], branch_id))
        
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Table number already exists in this section'}), 400
        
        cur.execute("""
            INSERT INTO restaurant_tables (table_number, section_id, capacity, status, notes, branch_id, display_order)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            data['table_number'],
            data['section_id'],
            data.get('capacity', 4),
            data.get('status', 'available'),
            data.get('notes', ''),
            branch_id,
            data.get('display_order', 0)
        ))
        
        table_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Table created: {data['table_number']} (ID: {table_id})")
        return jsonify({'success': True, 'id': table_id})
        
    except Exception as e:
        logger.error(f"Error creating table: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/<int:table_id>', methods=['PUT'])
@login_required
@granular_permission_required('tables.edit')
def update_restaurant_table(table_id):
    """Update a restaurant table"""
    conn = None
    try:
        data = request.json
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if table belongs to current branch
        cur.execute("SELECT id FROM restaurant_tables WHERE id = %s AND branch_id = %s", (table_id, branch_id))
        if not cur.fetchone():
            return jsonify({'success': False, 'error': 'Table not found'}), 404
        
        update_fields = []
        params = []
        
        if 'table_number' in data:
            update_fields.append("table_number = %s")
            params.append(data['table_number'])
        if 'section_id' in data:
            update_fields.append("section_id = %s")
            params.append(data['section_id'])
        if 'capacity' in data:
            update_fields.append("capacity = %s")
            params.append(data['capacity'])
        if 'status' in data:
            update_fields.append("status = %s")
            params.append(data['status'])
        if 'notes' in data:
            update_fields.append("notes = %s")
            params.append(data['notes'])
        if 'display_order' in data:
            update_fields.append("display_order = %s")
            params.append(data['display_order'])
        if 'is_active' in data:
            update_fields.append("is_active = %s")
            params.append(data['is_active'])
        
        if update_fields:
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            params.append(table_id)
            cur.execute(f"UPDATE restaurant_tables SET {', '.join(update_fields)} WHERE id = %s", params)
            conn.commit()
        
        cur.close()
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating table: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/<int:table_id>', methods=['DELETE'])
@login_required
@granular_permission_required('tables.delete')
def delete_restaurant_table(table_id):
    """Delete a restaurant table"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if table is currently occupied
        cur.execute("SELECT status FROM restaurant_tables WHERE id = %s AND branch_id = %s", (table_id, branch_id))
        table = cur.fetchone()
        
        if table and table['status'] == 'occupied':
            return jsonify({'success': False, 'error': 'Cannot delete an occupied table. Free the table first.'}), 400
        
        cur.execute("DELETE FROM restaurant_tables WHERE id = %s AND branch_id = %s", (table_id, branch_id))
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting table: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/status', methods=['PUT'])
@login_required
@granular_permission_required('tables.edit')
def update_table_status():
    """Update table status (occupied, available, reserved, cleaning)"""
    conn = None
    try:
        data = request.json
        
        # Log the received data
        logger.info(f"📝 Table status update request: {data}")
        
        table_id = data.get('table_id')
        new_status = data.get('status')
        order_id = data.get('order_id')
        
        if table_id is None:
            logger.error("Missing table_id in request")
            return jsonify({'success': False, 'error': 'Table ID required'}), 400
        
        # Convert table_id to int
        try:
            table_id = int(table_id)
        except (ValueError, TypeError):
            logger.error(f"Invalid table_id: {table_id}")
            return jsonify({'success': False, 'error': 'Invalid table ID format'}), 400
        
        if not new_status:
            logger.error("Missing status in request")
            return jsonify({'success': False, 'error': 'Status required'}), 400
        
        valid_statuses = ['available', 'occupied', 'reserved', 'cleaning']
        if new_status not in valid_statuses:
            return jsonify({'success': False, 'error': f'Invalid status. Must be one of: {valid_statuses}'}), 400
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        staff_name = session.get('user_name', 'System')
        
        if not branch_id:
            logger.error("No branch_id in session")
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        logger.info(f"🔍 Updating table {table_id} in branch {branch_id} to status {new_status}")
        
        # Start transaction
        conn.autocommit = False
        
        # First, check if the table exists in the current branch
        cur.execute("SELECT id, status, current_order_id FROM restaurant_tables WHERE id = %s AND branch_id = %s", (table_id, branch_id))
        table = cur.fetchone()
        
        if not table:
            conn.rollback()
            logger.warning(f"❌ Table {table_id} not found in branch {branch_id}")
            return jsonify({'success': False, 'error': 'Table not found'}), 404
        
        old_status = table['status']
        current_order_id = table['current_order_id']
        
        logger.info(f"✅ Found table: old_status={old_status}, current_order_id={current_order_id}")
        
        # Update table_occupancy_history
        if new_status == 'occupied' and old_status != 'occupied':
            logger.info(f"📝 Recording occupancy start for table {table_id}")
            cur.execute("""
                INSERT INTO table_occupancy_history (table_id, order_id, status, started_at, staff_name, branch_id)
                VALUES (%s, %s, %s, CURRENT_TIMESTAMP, %s, %s)
            """, (table_id, order_id, new_status, staff_name, branch_id))
        elif old_status == 'occupied' and new_status != 'occupied':
            logger.info(f"📝 Recording occupancy end for table {table_id}")
            cur.execute("""
                UPDATE table_occupancy_history 
                SET ended_at = CURRENT_TIMESTAMP, status = %s
                WHERE table_id = %s AND ended_at IS NULL
            """, (new_status, table_id))
        
        # Update the table status
        if new_status == 'occupied':
            # When occupying, set occupied_at, occupied_by, and optionally current_order_id
            cur.execute("""
                UPDATE restaurant_tables 
                SET status = %s, 
                    occupied_at = CURRENT_TIMESTAMP,
                    occupied_by = %s,
                    current_order_id = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s AND branch_id = %s
            """, (new_status, staff_name, order_id, table_id, branch_id))
        else:
            # When freeing/reserving/cleaning, clear occupation fields
            cur.execute("""
                UPDATE restaurant_tables 
                SET status = %s, 
                    occupied_at = NULL,
                    occupied_by = NULL,
                    current_order_id = NULL,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s AND branch_id = %s
            """, (new_status, table_id, branch_id))
        
        # Check if update was successful
        if cur.rowcount == 0:
            conn.rollback()
            logger.error(f"❌ No rows updated for table {table_id}")
            return jsonify({'success': False, 'error': 'Failed to update table status - no rows affected'}), 500
        
        conn.commit()
        cur.close()
        
        # Emit WebSocket update
        try:
            socketio.emit('table_status_changed', {
                'table_id': table_id,
                'status': new_status,
                'old_status': old_status,
                'updated_by': staff_name
            }, room=f'pos_{branch_id}')
            logger.info(f"📡 WebSocket update emitted for table {table_id}")
        except Exception as ws_error:
            logger.warning(f"⚠️ WebSocket emit failed (non-critical): {ws_error}")
        
        logger.info(f"✅ Table {table_id} status changed from {old_status} to {new_status} by {staff_name}")
        return jsonify({'success': True, 'message': f'Table status updated to {new_status}'})
        
    except Exception as e:
        logger.error(f"❌ Error updating table status: {e}")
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
            try:
                conn.autocommit = True
            except:
                pass
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/<int:table_id>/reserve', methods=['POST'])
@login_required
def reserve_table_with_lock(table_id):
    """
    Reserve a table at the START of order building (not payment).
    Uses optimistic locking with version checking.
    """
    conn = None
    try:
        data = request.json
        order_session_id = data.get('order_session_id', str(uuid.uuid4()))
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # First, get current table with FOR UPDATE (row-level lock)
        cur.execute("""
            SELECT id, status, version, reserved_until, reserved_by 
            FROM restaurant_tables 
            WHERE id = %s AND branch_id = %s 
            FOR UPDATE
        """, (table_id, branch_id))
        
        table = cur.fetchone()
        
        if not table:
            cur.close()
            return jsonify({'success': False, 'error': 'Table not found'}), 404
        
        current_status = table['status']
        current_version = table['version']
        
        # Check if table is available or if reservation is expired
        if current_status == 'occupied':
            cur.close()
            return jsonify({
                'success': False, 
                'error': 'Table is already occupied',
                'status': 'occupied'
            }), 400
        
        if current_status == 'reserved':
            reserved_until = table['reserved_until']
            if reserved_until and reserved_until > datetime.now():
                # Still reserved by someone else
                cur.close()
                return jsonify({
                    'success': False,
                    'error': f'Table is reserved until {reserved_until.strftime("%I:%M %p")}',
                    'status': 'reserved',
                    'reserved_until': reserved_until.isoformat()
                }), 400
        
        # Generate reservation ID
        reservation_id = f"res_{table_id}_{order_session_id}_{int(time.time())}"
        
        # Reserve the table with version check (optimistic locking)
        cur.execute("""
            UPDATE restaurant_tables 
            SET status = 'reserved', 
                reserved_until = NOW() + INTERVAL '15 minutes',
                reserved_by = %s,
                reservation_id = %s,
                version = version + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = %s AND version = %s
            RETURNING version
        """, (session.get('user_name'), reservation_id, table_id, current_version))
        
        updated = cur.fetchone()
        
        if not updated:
            conn.rollback()
            cur.close()
            return jsonify({
                'success': False,
                'error': 'Table was just taken by another user. Please try again.',
                'conflict': True
            }), 409
        
        conn.commit()
        cur.close()
        
        # Store reservation info in session for this order session
        session[f'table_reservation_{order_session_id}'] = {
            'table_id': table_id,
            'reservation_id': reservation_id,
            'expires_at': (datetime.now() + timedelta(minutes=15)).isoformat()
        }
        session.modified = True
        
        return jsonify({
            'success': True,
            'reservation_id': reservation_id,
            'order_session_id': order_session_id,
            'expires_in': 900,  # 15 minutes in seconds
            'expires_at': (datetime.now() + timedelta(minutes=15)).isoformat()
        })
        
    except Exception as e:
        logger.error(f"Error reserving table: {e}")
        if conn:
            try:
                conn.rollback()
            except:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/reservation/keep-alive', methods=['POST'])
@login_required
def keep_table_reservation_alive():
    """Extend reservation expiration (called periodically from frontend)"""
    conn = None
    try:
        data = request.json
        table_id = data.get('table_id')
        reservation_id = data.get('reservation_id')
        order_session_id = data.get('order_session_id')
        
        if not table_id or not reservation_id:
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400
        
        conn = get_db_connection()
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Check if reservation is still valid
        cur.execute("""
            UPDATE restaurant_tables 
            SET reserved_until = NOW() + INTERVAL '15 minutes'
            WHERE id = %s 
              AND branch_id = %s 
              AND status = 'reserved'
              AND reservation_id = %s
              AND reserved_until > NOW()
            RETURNING id
        """, (table_id, branch_id, reservation_id))
        
        updated = cur.fetchone()
        
        if updated:
            conn.commit()
            cur.close()
            
            # Update session - with safety check
            if order_session_id:
                session_key = f'table_reservation_{order_session_id}'
                if session_key in session:
                    session[session_key]['expires_at'] = (datetime.now() + timedelta(minutes=15)).isoformat()
                    session.modified = True
                else:
                    logger.warning(f"Session key {session_key} not found for reservation extension")
            
            return jsonify({'success': True, 'extended': True})
        else:
            cur.close()
            return jsonify({
                'success': False, 
                'extended': False,
                'error': 'Reservation expired or invalid'
            }), 400
            
    except Exception as e:
        logger.error(f"Error extending reservation: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/reservation/release', methods=['POST'])
@login_required
def release_table_reservation():
    """Release a reserved table (user cancelled or changed table)"""
    conn = None
    try:
        data = request.json
        table_id = data.get('table_id')
        reservation_id = data.get('reservation_id')
        
        conn = get_db_connection()
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        cur.execute("""
            UPDATE restaurant_tables 
            SET status = 'available', 
                reserved_until = NULL, 
                reserved_by = NULL,
                reservation_id = NULL,
                version = version + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = %s 
              AND branch_id = %s 
              AND reservation_id = %s
              AND status = 'reserved'
        """, (table_id, branch_id, reservation_id))
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error releasing reservation: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant-tables/<int:table_id>/confirm-occupancy', methods=['POST'])
@login_required
def confirm_table_occupancy(table_id):
    """Convert reserved table to occupied at payment completion"""
    conn = None
    try:
        data = request.json
        order_id = data.get('order_id')
        reservation_id = data.get('reservation_id')
        
        if not order_id:
            return jsonify({'success': False, 'error': 'Order ID required'}), 400
        
        conn = get_db_connection()
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Start transaction
        conn.autocommit = False
        
        # Lock and update the table
        cur.execute("""
            SELECT status, reservation_id, version FROM restaurant_tables 
            WHERE id = %s AND branch_id = %s 
            FOR UPDATE
        """, (table_id, branch_id))
        
        table = cur.fetchone()
        
        if not table:
            conn.rollback()
            return jsonify({'success': False, 'error': 'Table not found'}), 404
        
        if table['status'] != 'reserved':
            conn.rollback()
            return jsonify({'success': False, 'error': f'Table is {table["status"]}, not reserved'}), 400
        
        if reservation_id and table['reservation_id'] != reservation_id:
            conn.rollback()
            return jsonify({'success': False, 'error': 'Reservation mismatch'}), 400
        
        # Convert to occupied
        cur.execute("""
            UPDATE restaurant_tables 
            SET status = 'occupied', 
                occupied_at = CURRENT_TIMESTAMP,
                occupied_by = %s,
                current_order_id = %s,
                reserved_until = NULL,
                reserved_by = NULL,
                reservation_id = NULL,
                version = version + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = %s
        """, (session.get('user_name'), order_id, table_id))
        
        # Record occupancy history
        cur.execute("""
            INSERT INTO table_occupancy_history (table_id, order_id, status, started_at, staff_name, branch_id)
            VALUES (%s, %s, 'occupied', CURRENT_TIMESTAMP, %s, %s)
        """, (table_id, order_id, session.get('user_name'), branch_id))
        
        conn.commit()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error confirming occupancy: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)


@bp.route('/api/table-sections/<int:section_id>', methods=['DELETE'])
@login_required
@granular_permission_required('tables.delete')
def delete_table_section(section_id):
    """Delete a table section with optional cascade - requires separate permission for cascade"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        
        # Parse request - prefer JSON body over query param for cascade
        cascade = False
        confirmation_token = None
        
        if request.is_json:
            data = request.get_json() or {}
            cascade = data.get('cascade', False)
            confirmation_token = data.get('confirmation_token')
        else:
            # Fallback to query param (deprecated, warn in logs)
            cascade = request.args.get('cascade', 'false').lower() == 'true'
            if cascade:
                logger.warning(f"Cascade delete using query param (deprecated) from {session.get('user_name')}")
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if section exists and belongs to branch
        cur.execute("SELECT id, name FROM table_sections WHERE id = %s AND branch_id = %s", (section_id, branch_id))
        section = cur.fetchone()
        
        if not section:
            cur.close()
            return jsonify({'success': False, 'error': 'Section not found'}), 404
        
        # Check if section has tables
        cur.execute("SELECT COUNT(*) as count FROM restaurant_tables WHERE section_id = %s AND branch_id = %s", (section_id, branch_id))
        table_count = cur.fetchone()['count']
        
        # Require confirmation token for cascade deletes (prevents accidental bulk deletion)
        if table_count > 0:
            if not cascade:
                cur.close()
                return jsonify({
                    'success': False,
                    'error': f'Cannot delete section with {table_count} table(s). Use cascade=true to delete all tables in this section.',
                    'table_count': table_count,
                    'requires_cascade': True
                }), 400
            
            # Verify cascade permission (separate from base delete permission)
            user_permissions = session.get('permissions_granular', {})
            user_role = session.get('user_role')
            
            has_cascade_permission = (
                user_role == 'admin' or
                user_permissions.get('tables.delete_cascade', False)
            )
            
            if not has_cascade_permission:
                logger.warning(f"User {session.get('user_name')} attempted cascade delete without permission")
                return jsonify({
                    'success': False,
                    'error': f'Cascade deletion requires additional permission: tables.delete_cascade. You are deleting {table_count} table(s).'
                }), 403
            
            # Require confirmation token for cascades with >5 tables (extra safety)
            if table_count > 5:
                expected_token = hashlib.sha256(
                    f"{section_id}:{branch_id}:{session.get('user_id')}:cascade_delete".encode()
                ).hexdigest()[:16]
                
                if not confirmation_token or confirmation_token != expected_token:
                    cur.close()
                    return jsonify({
                        'success': False,
                        'error': f'This will delete {table_count} tables. Please confirm by providing the confirmation token.',
                        'table_count': table_count,
                        'confirmation_required': True,
                        'confirmation_token': expected_token
                    }), 400
            
            # Log cascade delete attempt before execution
            logger.warning(
                f"CASCADE DELETE: User {session.get('user_name')} (ID: {session.get('user_id')}) "
                f"deleting section '{section['name']}' (ID: {section_id}) with {table_count} tables"
            )
            
            # Delete all tables in this section first
            cur.execute(
                "DELETE FROM restaurant_tables WHERE section_id = %s AND branch_id = %s",
                (section_id, branch_id)
            )
            
            # Audit log for cascade deletion
            audit_id = int(datetime.now().timestamp() * 1000)
            cur.execute("""
                INSERT INTO audit_logs (id, timestamp, username, action, details, ip, branch_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                audit_id,
                datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                session.get('user_name'),
                'CASCADE_DELETE',
                f"Deleted section '{section['name']}' with {table_count} tables",
                request.remote_addr,
                branch_id
            ))
            
            logger.info(f"Deleted {table_count} tables from section {section_id}")
        
        # Delete the section
        cur.execute("DELETE FROM table_sections WHERE id = %s AND branch_id = %s", (section_id, branch_id))
        conn.commit()
        cur.close()
        
        return jsonify({
            'success': True,
            'message': f'Section "{section["name"]}" deleted successfully',
            'tables_deleted': table_count if cascade else 0
        })
        
    except Exception as e:
        logger.error(f"Error deleting table section: {e}")
        if conn:
            try:
                conn.rollback()
            except:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
