"""Health checks, admin stats, static files and the dashboard catch-all."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

import sys

from flask import Flask

from app import shutdown as _shutdown

bp = Blueprint('system', __name__)

@bp.route('/api/admin/rate-limiter/stats', methods=['GET'])
@login_required
@granular_permission_required('settings.security')
def get_rate_limiter_stats():
    """Get rate limiter statistics (admin only)"""
    limiter = get_rate_limiter()
    stats = limiter.get_stats()
    return jsonify({
        'success': True,
        'stats': stats
    })


@bp.route('/api/health', methods=['GET'])
def health_check():
    """Simple health check endpoint to verify connection"""
    return jsonify({
        'success': True, 
        'status': 'online', 
        'timestamp': datetime.now().isoformat(),
        'shutting_down': _shutdown.graceful_shutdown.is_shutting_down() if _shutdown.graceful_shutdown else False
    })


@bp.route('/api/health/detailed', methods=['GET'])
@login_required
@granular_permission_required('settings.security')
def detailed_health_check():
    """Detailed health check for system monitoring"""
    try:
        # Check database connection
        db_status = "unknown"
        db_latency = None
        conn = get_db_connection()
        if conn:
            try:
                start = time.time()
                cur = conn.cursor()
                cur.execute("SELECT 1")
                cur.fetchone()
                db_latency = (time.time() - start) * 1000  # ms
                db_status = "connected"
                cur.close()
            except Exception as e:
                db_status = f"error: {str(e)}"
            finally:
                release_db_connection(conn)
        else:
            db_status = "disconnected"
        
        # Get connection pool stats
        pool_stats = {}
        try:
            from db_connection import _connection_pool
            if _connection_pool:
                pool_stats = {
                    "min_connections": _connection_pool.minconn,
                    "max_connections": _connection_pool.maxconn,
                    "closed": _connection_pool.closed
                }
        except:
            pass
        
        return jsonify({
            'success': True,
            'timestamp': datetime.now().isoformat(),
            'shutting_down': _shutdown.graceful_shutdown.is_shutting_down() if _shutdown.graceful_shutdown else False,
            'database': {
                'status': db_status,
                'latency_ms': db_latency,
                'pool': pool_stats
            },
            'environment': {
                'python_version': sys.version,
                'flask_version': Flask.__version__
            }
        })
    except Exception as e:
        logger.error(f"Health check error: {e}")
        return jsonify({
            'success': False,
            'error': str(e),
            'shutting_down': _shutdown.graceful_shutdown.is_shutting_down() if _shutdown.graceful_shutdown else False
        }), 500


@bp.route('/api/health/db', methods=['GET'])
@login_required
def db_health():
    """Detailed database health check"""
    try:
        from db import _connection_pool
        pool_stats = {
            'min_connections': _connection_pool.minconn,
            'max_connections': _connection_pool.maxconn,
            'closed': _connection_pool.closed,
            'connections_in_use': getattr(_connection_pool, '_used', 0)
        }
        
        # Test connection
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT 1")
        cur.close()
        release_db_connection(conn)
        
        return jsonify({
            'success': True,
            'pool': pool_stats,
            'status': 'healthy'
        })
    except Exception as e:
        return jsonify({
            'success': False,
            'error': str(e),
            'status': 'unhealthy'
        }), 500


@bp.route('/api/test-delete/<int:item_id>', methods=['DELETE', 'OPTIONS'])
@login_required
def test_delete(item_id):
    """Test endpoint for debugging DELETE requests"""
    if request.method == 'OPTIONS':
        response = jsonify({'success': True})
        response.headers.add('Access-Control-Allow-Methods', 'DELETE, OPTIONS')
        response.headers.add('Access-Control-Allow-Headers', 'Content-Type')
        return response, 200
    
    logger.info(f"TEST DELETE called for item {item_id}")
    logger.info(f"Request method: {request.method}")
    logger.info(f"Session user_id: {session.get('user_id')}")
    return jsonify({
        'success': True, 
        'message': 'Test endpoint working', 
        'item_id': item_id,
        'user_id': session.get('user_id')
    })


@bp.route('/', defaults={'path': ''})
@bp.route('/<path:path>')
def serve_dashboard(path):
    """Serve the main dashboard HTML for all non-API routes"""
    # If it's an API route that wasn't matched, return 404
    if path.startswith('api/'):
        return jsonify({'error': f'API endpoint {path} not found'}), 404

    # Flask's built-in static route handles /static/* before this catch-all.

    # For everything else, serve the dashboard
    logger.info(f"Serving dashboard for path: {path}")
    return render_template('dashboard.html')
