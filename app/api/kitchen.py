"""Kitchen display order feed."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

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
        cur.close()
        
        return jsonify({'success': True, 'orders': orders})
        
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
        
        # Verify order exists
        cur.execute("SELECT id FROM kitchen_orders WHERE id = %s", (order_id,))
        if not cur.fetchone():
            cur.close()
            return jsonify({'success': False, 'error': 'Order not found'}), 404
        
        cur.execute("""
            UPDATE kitchen_orders 
            SET status = %s
            WHERE id = %s
        """, (new_status, order_id))
        conn.commit()
        cur.close()
        
        # Emit status change via WebSocket
        branch_id = session.get('branch_id')
        if branch_id:
            socketio.emit('order_status_changed', {
                'order_id': order_id,
                'status': new_status
            }, room=f'kitchen_{branch_id}')
        
        return jsonify({'success': True})
        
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
