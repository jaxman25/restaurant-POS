"""Kitchen display order feed."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers
from app.kitchen_routing import (
    attach_stations,
    derive_order_status,
    normalise_station_status,
)

bp = Blueprint('kitchen', __name__)

@bp.route('/api/kitchen-orders', methods=['GET'])
@login_required
@granular_permission_required('kitchen.view_orders')
def get_kitchen_orders():
    """Get active kitchen orders for current branch"""
    conn = None
    try:
        logger.info("GET /api/kitchen-orders called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'orders': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT * FROM kitchen_orders 
                WHERE status IN ('new', 'preparing', 'ready') AND branch_id = %s
                ORDER BY 
                    CASE status 
                        WHEN 'new' THEN 1 
                        WHEN 'preparing' THEN 2 
                        WHEN 'ready' THEN 3 
                        ELSE 4 
                    END,
                    id DESC
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT * FROM kitchen_orders 
                WHERE status IN ('new', 'preparing', 'ready')
                ORDER BY 
                    CASE status 
                        WHEN 'new' THEN 1 
                        WHEN 'preparing' THEN 2 
                        WHEN 'ready' THEN 3 
                        ELSE 4 
                    END,
                    id DESC
            """)
        
        orders = cur.fetchall()

        # Old tickets have no station on their lines. They are shown under the
        # branch default station and are never hidden.
        default_station = None
        if branch_id:
            cur.execute("""
                SELECT id, code, name FROM kitchen_stations
                WHERE branch_id = %s AND is_default
                ORDER BY id LIMIT 1
            """, (branch_id,))
            default_station = cur.fetchone()
        cur.close()

        orders_out = []
        for order in orders:
            row = dict(order)
            lines = row.get('items')
            if isinstance(lines, str):
                try:
                    lines = json.loads(lines)
                except ValueError:
                    lines = []
            row['items'] = attach_stations(lines, {}, default_station)
            row['station_status'] = normalise_station_status(
                row.get('station_status'),
                row.get('status'),
                default_station['code'] if default_station else None,
            )
            orders_out.append(row)

        return jsonify({'success': True, 'orders': orders_out})
        
    except Exception as e:
        logger.error(f"Error getting kitchen orders: {e}")
        return jsonify({'success': False, 'error': str(e), 'orders': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/kitchen-orders/<int:order_id>/status', methods=['PUT'])
@login_required
@granular_permission_required('kitchen.update_status')
def update_order_status(order_id):
    """Update kitchen order status"""
    conn = None
    try:
        data = request.json
        new_status = data.get('status')
        
        valid_statuses = ['new', 'preparing', 'ready', 'completed', 'done']
        if new_status not in valid_statuses:
            return jsonify({'success': False, 'error': f'Invalid status. Must be one of: {valid_statuses}'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')

        # Verify order exists
        if branch_id:
            cur.execute(
                "SELECT id, status, station_status FROM kitchen_orders WHERE id = %s AND branch_id = %s",
                (order_id, branch_id),
            )
        else:
            cur.execute(
                "SELECT id, status, station_status FROM kitchen_orders WHERE id = %s",
                (order_id,),
            )
        order = cur.fetchone()
        if not order:
            cur.close()
            return jsonify({'success': False, 'error': 'Order not found'}), 404

        # A station view sends station_id: only that station group moves. The
        # All view sends no station_id and moves the whole ticket, as before.
        raw_station_id = request.args.get('station_id') or (data or {}).get('station_id')
        station_code = None
        if raw_station_id not in (None, '', 'all'):
            try:
                station_id = int(raw_station_id)
            except (TypeError, ValueError):
                cur.close()
                return jsonify({'success': False, 'error': 'Invalid station_id'}), 400
            if branch_id:
                cur.execute(
                    "SELECT code FROM kitchen_stations WHERE id = %s AND branch_id = %s",
                    (station_id, branch_id),
                )
            else:
                cur.execute(
                    "SELECT code FROM kitchen_stations WHERE id = %s",
                    (station_id,),
                )
            station = cur.fetchone()
            if not station:
                cur.close()
                return jsonify({'success': False, 'error': 'Station not found'}), 404
            station_code = station['code']

        default_station = None
        if branch_id:
            cur.execute("""
                SELECT code FROM kitchen_stations
                WHERE branch_id = %s AND is_default
                ORDER BY id LIMIT 1
            """, (branch_id,))
            default_station = cur.fetchone()

        station_status = normalise_station_status(
            order.get('station_status'),
            order.get('status'),
            default_station['code'] if default_station else None,
        )

        if station_code:
            station_status[station_code] = new_status
            derived_status = derive_order_status(station_status) or new_status
        else:
            derived_status = new_status
            for code in list(station_status.keys()):
                station_status[code] = new_status

        cur.execute("""
            UPDATE kitchen_orders
            SET status = %s, station_status = %s::jsonb, updated_at = CURRENT_TIMESTAMP
            WHERE id = %s
        """, (derived_status, json.dumps(station_status), order_id))
        conn.commit()
        cur.close()

        # Emit status change via WebSocket
        if branch_id:
            socketio.emit('order_status_changed', {
                'order_id': order_id,
                'status': derived_status,
                'station_status': station_status,
            }, room=f'kitchen_{branch_id}')

        return jsonify({
            'success': True,
            'status': derived_status,
            'station_status': station_status,
        })
        
    except Exception as e:
        logger.error(f"Error updating order status: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/kitchen-orders/completed', methods=['DELETE'])
@login_required
@permission_required('kitchen.update_status')
@granular_permission_required('reports.print')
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
