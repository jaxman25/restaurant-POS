"""Application factory, request hooks and error handlers."""
import json
import os
import re
import secrets
from datetime import datetime, timedelta
from decimal import Decimal

from flask import Flask, current_app, jsonify, render_template, request, session
from flask_cors import CORS

from app.extensions import socketio
from app.logging_config import BASE_DIR, configure_logging, logger
from app.permissions import *
from app.security import *
from db import get_db_connection, release_db_connection

class CustomJSONEncoder(json.JSONEncoder):
    """Custom JSON encoder to handle Decimal and other non-serializable types"""
    def default(self, obj):
        if isinstance(obj, Decimal):
            return float(obj)
        if isinstance(obj, datetime):
            return obj.isoformat()
        return super().default(obj)


def detect_sql_injection_attempts():
    """Log and block obvious SQL injection attempts in request data"""
    
    # Skip for static files, health checks, and DELETE requests (they have no body)
    if request.path.startswith('/static/') or request.path == '/api/health' or request.method == 'DELETE':
        return None
    
    # Also skip OPTIONS requests (CORS preflight)
    if request.method == 'OPTIONS':
        return None
    
    # Skip branch switch endpoint - it doesn't need a JSON body
    if '/api/branches/' in request.path and '/switch' in request.path:
        return None
    
    # Patterns that indicate SQL injection attempts
    sql_patterns = [
        r"(\bSELECT\b.*\bFROM\b)",
        r"(\bINSERT\b.*\bINTO\b)",
        r"(\bUPDATE\b.*\bSET\b)",
        r"(\bDELETE\b.*\bFROM\b)",
        r"(\bDROP\b.*\bTABLE\b)",
        r"(\bUNION\b.*\bSELECT\b)",
        r"(--)",
        r"(;.*\bDROP\b)",
        r"('.*\bOR\b.*'=')",
        r"(\bEXEC\b.*\bxp_)",
        r"(\bWAITFOR\b.*\bDELAY\b)"
    ]
    
    # Check request data (JSON body) - only for methods that have a body
    if request.is_json and request.method in ['POST', 'PUT', 'PATCH']:
        try:
            data_str = json.dumps(request.json).lower()
            for pattern in sql_patterns:
                if re.search(pattern, data_str, re.IGNORECASE):
                    client_ip = request.remote_addr
                    logger.warning(f"Potential SQL injection detected from {client_ip} in path {request.path}")
                    logger.warning(f"Pattern matched: {pattern}")
                    # Return 400 Bad Request instead of executing
                    return jsonify({
                        'success': False, 
                        'error': 'Invalid request parameters'
                    }), 400
        except Exception as e:
            # If request.json fails (no body), just skip the check
            logger.debug(f"Skipping SQL injection check for {request.path}: {e}")
            pass
    
    # Check query parameters
    for key, value in request.args.items():
        if isinstance(value, str):
            value_lower = value.lower()
            for pattern in sql_patterns:
                if re.search(pattern, value_lower, re.IGNORECASE):
                    logger.warning(f"Potential SQL injection in query param '{key}' from {request.remote_addr}")
                    return jsonify({
                        'success': False, 
                        'error': 'Invalid request parameters'
                    }), 400
    
    return None


def refresh_permissions_if_needed():
    """Check if user permissions need refresh and reload them"""
    if 'user_id' in session and session.get('permissions_need_refresh'):
        # Clear the flag
        session.pop('permissions_need_refresh', None)
        
        # Reload user permissions from database
        conn = None
        try:
            conn = get_db_connection()
            if conn:
                cur = conn.cursor()
                cur.execute("""
                    SELECT role, permissions_granular, role_template, branch_permissions
                    FROM users WHERE id = %s
                """, (session['user_id'],))
                user = cur.fetchone()
                cur.close()
                
                if user:
                    session['user_role'] = user['role']
                    session['permissions_granular'] = dict(user['permissions_granular']) if user['permissions_granular'] else {}
                    session['role_template'] = user.get('role_template')
                    session['branch_permissions'] = dict(user['branch_permissions']) if user['branch_permissions'] else {}
                    
                    # Rebuild legacy permissions from the same category map the
                    # decorators use, so login and refresh agree.
                    session['permissions'] = build_legacy_permissions(
                        session['permissions_granular'], user['role']
                    )
                    
                    logger.info(f"Refreshed permissions for user {session.get('user_name')}")
        except Exception as e:
            logger.error(f"Error refreshing permissions: {e}")
        finally:
            if conn:
                release_db_connection(conn)


def bad_request(e):
    """Handle 400 Bad Request errors"""
    logger.warning(f"Bad request: {e}, path: {request.path}")
    return jsonify({'success': False, 'error': 'Bad request', 'message': str(e)}), 400


def unauthorized(e):
    """Handle 401 Unauthorized errors"""
    logger.warning(f"Unauthorized access to {request.path}")
    return jsonify({'success': False, 'error': 'Unauthorized'}), 401


def forbidden(e):
    """Handle 403 Forbidden errors"""
    logger.warning(f"Forbidden access to {request.path}")
    return jsonify({'success': False, 'error': 'Forbidden'}), 403


def not_found(e):
    """Handle 404 Not Found errors"""
    if request.path.startswith('/api/'):
        logger.info(f"API endpoint not found: {request.path}")
        return jsonify({'success': False, 'error': 'API endpoint not found'}), 404
    if request.path.startswith('/static/'):
        # Never answer a missing asset with the SPA: the browser would try to
        # parse HTML as JS/CSS and the real 404 would be hidden.
        logger.warning(f"Static asset not found: {request.path}")
        return 'Not found', 404
    # For non-API routes, serve the dashboard
    return render_template('dashboard.html'), 200


def method_not_allowed(e):
    """Handle 405 Method Not Allowed errors.

    The SPA catch-all only accepts GET, so a POST to a removed API path such
    as the old redeem-points route would answer 405 instead of 404. When no
    real API rule matches the path for any method, answer 404.
    """
    if request.path.startswith('/api/'):
        adapter = current_app.url_map.bind('localhost')
        real_route = False
        for method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE'):
            try:
                endpoint, _ = adapter.match(request.path, method=method)
            except Exception:
                continue
            if endpoint != 'system.serve_dashboard':
                real_route = True
                break
        if not real_route:
            return not_found(e)
        logger.warning(f"Method not allowed: {request.method} {request.path}")
    return jsonify({'success': False, 'error': 'Method not allowed'}), 405


def internal_error(e):
    """Handle 500 Internal Server errors"""
    logger.error(f"Internal server error: {e}, path: {request.path}")
    return jsonify({'success': False, 'error': 'An internal error occurred. Please try again.'}), 500


def add_security_headers(response):
    """Add security headers to all responses"""
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['X-XSS-Protection'] = '1; mode=block'
    return response


def validate_environment():
    """Validate all required environment variables and configurations"""
    errors = []
    warnings = []
    
    # Check secret key
    if not os.environ.get('SECRET_KEY'):
        warnings.append("SECRET_KEY not set - using temporary key")
    
    # Check database connection
    try:
        conn = get_db_connection()
        if conn:
            release_db_connection(conn)
    except Exception as e:
        errors.append(f"Database connection failed: {e}")
    
    # Check upload directory
    if not os.path.exists('static/uploads'):
        try:
            os.makedirs('static/uploads')
        except Exception as e:
            warnings.append(f"Cannot create uploads directory: {e}")
    
    # Check log directory
    if not os.path.exists('logs'):
        try:
            os.makedirs('logs')
        except Exception as e:
            warnings.append(f"Cannot create logs directory: {e}")
    
    if errors:
        logger.error(f"Environment validation failed: {errors}")
        return False
    if warnings:
        logger.warning(f"Environment warnings: {warnings}")
    
    return True


def register_blueprints(app):
    """Register all API blueprints; ``system`` owns the catch-all and goes last."""
    from app.api import (
        auth, setup, restaurant, menu, inventory, orders, kitchen, kitchen_stations,
        customers, users, branches, tables, reports, mpesa, system,
    )

    for module in (auth, setup, restaurant, menu, inventory, orders, kitchen,
                   kitchen_stations, customers, users, branches, tables, reports,
                   mpesa):
        app.register_blueprint(module.bp)

    app.register_blueprint(system.bp)


def create_app():
    """Build and configure the Flask application."""
    configure_logging()

    # Keep templates/ and static/ resolved from the project root, not app/
    app = Flask(__name__, root_path=BASE_DIR)

    # Handle Decimal/datetime values in JSON responses
    app.json_encoder = CustomJSONEncoder

    # Use environment variable for secret key, or generate one for development
    app.secret_key = os.environ.get('SECRET_KEY', secrets.token_hex(32))

    if not os.environ.get('SECRET_KEY'):
        logger.warning("\u26a0\ufe0f SECRET_KEY not set in environment! Using temporary key. Sessions will be invalidated on restart.")
        logger.warning("\u26a0\ufe0f For production, set SECRET_KEY in .env file!")

    # Configure CORS properly for all methods
    CORS(app,
         supports_credentials=True,
         origins=["http://127.0.0.1:5000", "http://localhost:5000"],
         methods=['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
         allow_headers=['Content-Type', 'X-Requested-With', 'Authorization'],
         expose_headers=['Content-Type'])

    # Session configuration
    app.config.update(
        SESSION_COOKIE_SAMESITE='Lax',
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SECURE=False,
        PERMANENT_SESSION_LIFETIME=timedelta(hours=8)
    )

    app.before_request(detect_sql_injection_attempts)
    app.before_request(refresh_permissions_if_needed)
    app.after_request(add_security_headers)

    app.register_error_handler(400, bad_request)
    app.register_error_handler(401, unauthorized)
    app.register_error_handler(403, forbidden)
    app.register_error_handler(404, not_found)
    app.register_error_handler(405, method_not_allowed)
    app.register_error_handler(500, internal_error)

    # Socket.IO handlers are registered on the shared instance at import time
    from app import websockets  # noqa: F401

    socketio_kwargs = dict(
        cors_allowed_origins="*",
        async_mode='eventlet',
        logger=True,
        engineio_logger=True,
        ping_timeout=60,
        ping_interval=25,
        max_http_buffer_size=1e8,
        allow_upgrades=True,
        always_connect=True,
    )
    # Without a message queue each Gunicorn worker keeps its own client list,
    # so an emit on one worker never reaches clients on another. Pass a queue
    # only when REDIS_URL is non-empty; an unset or empty value must not create
    # a Redis manager that retries publishing to a missing server.
    redis_url = (os.environ.get('REDIS_URL') or '').strip()
    if redis_url:
        socketio_kwargs['message_queue'] = redis_url
    socketio.init_app(app, **socketio_kwargs)

    register_blueprints(app)

    return app
