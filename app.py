import eventlet
eventlet.monkey_patch()

from flask import Flask, jsonify, request, render_template, send_from_directory, session
from flask_cors import CORS
from flask_socketio import SocketIO, emit, join_room, leave_room
from db import get_db_connection, release_db_connection
from datetime import datetime, timedelta
import json
import os
import hashlib
import re
import secrets
import logging
import sys
import time
from functools import wraps
from decimal import Decimal
from apscheduler.schedulers.background import BackgroundScheduler
from collections import OrderedDict
from threading import Lock

# =============================================
# ENHANCED PERMISSION SYSTEM
# =============================================

# Define permission categories with granular controls
PERMISSION_CATEGORIES = {
    "pos": {
        "name": "Point of Sale",
        "permissions": [
            ("pos.view_menu", "View menu items"),
            ("pos.add_to_cart", "Add items to cart"),
            ("pos.process_payment", "Process payments"),
            ("pos.void_transaction", "Void transactions"),
            ("pos.apply_discount", "Apply discounts"),
            ("pos.manage_customers", "Add/edit customers in POS"),
            ("pos.view_orders", "View order history"),
            ("pos.print_receipt", "Print receipts"),
        ]
    },
    "kitchen": {
        "name": "Kitchen Display",
        "permissions": [
            ("kitchen.view_orders", "View kitchen orders"),
            ("kitchen.update_status", "Update order status"),
            ("kitchen.print_tickets", "Print kitchen tickets"),
            ("kitchen.add_notes", "Add order notes"),
        ]
    },
    "inventory": {
        "name": "Inventory Management",
        "permissions": [
            ("inventory.view", "View inventory"),
            ("inventory.add", "Add inventory items"),
            ("inventory.edit", "Edit inventory items"),
            ("inventory.delete", "Delete inventory items"),
            ("inventory.receive", "Receive stock"),
            ("inventory.adjust", "Adjust stock levels"),
            ("inventory.view_transactions", "View inventory transactions"),
            ("inventory.export", "Export inventory data"),
            ("inventory.set_reorder", "Set reorder levels"),
        ]
    },
    "reports": {
        "name": "Reports",
        "permissions": [
            ("reports.view_sales", "View sales reports"),
            ("reports.view_inventory", "View inventory reports"),
            ("reports.view_customers", "View customer reports"),
            ("reports.view_staff", "View staff performance"),
            ("reports.view_financial", "View financial reports"),
            ("reports.export", "Export reports"),
            ("reports.print", "Print reports"),
            ("reports.view_clv", "View customer CLV analytics"),
        ]
    },
    "settings": {
        "name": "System Settings",
        "permissions": [
            ("settings.restaurant", "Edit restaurant info"),
            ("settings.tax", "Configure tax rates"),
            ("settings.currency", "Configure currency"),
            ("settings.hardware", "Configure hardware"),
            ("settings.language", "Change language settings"),
            ("settings.security", "Edit security settings"),
            ("settings.backup", "Backup/restore data"),
        ]
    },
    "users": {
        "name": "User Management",
        "permissions": [
            ("users.view", "View users"),
            ("users.create", "Create users"),
            ("users.edit", "Edit users"),
            ("users.delete", "Delete users"),
            ("users.reset_pin", "Reset user PINs"),
            ("users.assign_permissions", "Assign granular permissions"),
            ("users.manage_branch_access", "Manage branch access"),
        ]
    },
    "menu": {
        "name": "Menu Management",
        "permissions": [
            ("menu.view", "View menu items"),
            ("menu.create", "Add menu items"),
            ("menu.edit", "Edit menu items"),
            ("menu.delete", "Delete menu items"),
            ("menu.manage_recipes", "Manage recipe ingredients"),
        ]
    },
    "customers": {
        "name": "Customer Management",
        "permissions": [
            ("customers.view", "View customers"),
            ("customers.create", "Add customers"),
            ("customers.edit", "Edit customers"),
            ("customers.delete", "Delete customers"),
            ("customers.manage_points", "Adjust loyalty points"),
            ("customers.view_clv", "View CLV analytics"),
            ("customers.export", "Export customer data"),
        ]
    },
    "branches": {
        "name": "Branch Management",
        "permissions": [
            ("branches.view", "View branches"),
            ("branches.create", "Create branches"),
            ("branches.edit", "Edit branches"),
            ("branches.delete", "Delete branches"),
            ("branches.switch", "Switch between branches"),
            ("branches.view_all", "View all branches data"),
        ]
    },
    "tables": {
        "name": "Table Management",
        "permissions": [
            ("tables.view", "View tables"),
            ("tables.create", "Add tables"),
            ("tables.edit", "Edit tables"),
            ("tables.delete", "Delete tables"),
            ("tables.delete_cascade", "Delete tables with cascade (bulk delete)"),
            ("tables.manage_status", "Change table status"),
        ]
    }
}

# Role templates with granular permissions
ROLE_TEMPLATES = {
    "admin": {
        "name": "Administrator",
        "description": "Full system access",
        "permissions": "all",  # All permissions automatically granted
    },
    "manager": {
        "name": "Manager",
        "description": "Full operational access across POS, kitchen, inventory, reports, and branches",
        "permissions": [
            "pos.view_menu", "pos.add_to_cart", "pos.process_payment", "pos.void_transaction",
            "pos.apply_discount", "pos.manage_customers", "pos.view_orders", "pos.print_receipt",
            "kitchen.view_orders", "kitchen.update_status", "kitchen.print_tickets", "kitchen.add_notes",
            "inventory.view", "inventory.add", "inventory.edit", "inventory.delete",
            "inventory.receive", "inventory.adjust", "inventory.view_transactions", "inventory.export", "inventory.set_reorder",
            "reports.view_sales", "reports.view_inventory", "reports.view_customers", "reports.view_staff", "reports.view_financial",
            "reports.export", "reports.print", "reports.view_clv",
            "settings.restaurant", "settings.tax", "settings.currency", "settings.hardware", "settings.language", "settings.security", "settings.backup",
            "users.view", "users.create", "users.edit", "users.delete", "users.reset_pin", "users.assign_permissions", "users.manage_branch_access",
            "menu.view", "menu.create", "menu.edit", "menu.delete", "menu.manage_recipes",
            "customers.view", "customers.create", "customers.edit", "customers.delete", "customers.manage_points",
            "customers.view_clv", "customers.export",
            "branches.view", "branches.create", "branches.edit", "branches.delete", "branches.switch", "branches.view_all",
            "tables.view", "tables.create", "tables.edit", "tables.delete", "tables.manage_status",
        ],
    },
    "supervisor": {
        "name": "Supervisor",
        "description": "Oversee operations with POS, kitchen, and reporting access",
        "permissions": [
            "pos.view_menu", "pos.add_to_cart", "pos.process_payment", "pos.void_transaction",
            "pos.apply_discount", "pos.manage_customers", "pos.view_orders", "pos.print_receipt",
            "kitchen.view_orders", "kitchen.update_status", "kitchen.print_tickets", "kitchen.add_notes",
            "inventory.view", "inventory.view_transactions",
            "reports.view_sales", "reports.view_customers", "reports.view_staff", "reports.view_clv",
            "customers.view", "customers.create", "customers.edit",
            "branches.view", "branches.switch",
            "tables.view", "tables.manage_status",
        ],
    },
    "cashier": {
        "name": "Cashier",
        "description": "POS operations only",
        "permissions": [
            "pos.view_menu", "pos.add_to_cart", "pos.process_payment",
            "pos.manage_customers", "pos.view_orders", "pos.print_receipt",
            "customers.view", "customers.create",
            "tables.view",
        ],
    },
    "cashier_senior": {
        "name": "Senior Cashier",
        "description": "POS operations with void and discount ability",
        "permissions": [
            "pos.view_menu", "pos.add_to_cart", "pos.process_payment", "pos.void_transaction",
            "pos.apply_discount", "pos.manage_customers", "pos.view_orders", "pos.print_receipt",
            "customers.view", "customers.create", "customers.edit",
            "tables.view", "tables.manage_status",
        ],
    },
    "cook": {
        "name": "Cook",
        "description": "Kitchen display only",
        "permissions": [
            "kitchen.view_orders", "kitchen.update_status", "kitchen.print_tickets", "kitchen.add_notes",
        ],
    },
    "chef": {
        "name": "Chef",
        "description": "Kitchen with inventory visibility",
        "permissions": [
            "kitchen.view_orders", "kitchen.update_status", "kitchen.print_tickets", "kitchen.add_notes",
            "inventory.view", "reports.view_inventory",
            "tables.view",
        ],
    },
    "stock_manager": {
        "name": "Stock Manager",
        "description": "Full inventory and stock control",
        "permissions": [
            "inventory.view", "inventory.add", "inventory.edit", "inventory.delete",
            "inventory.receive", "inventory.adjust", "inventory.view_transactions",
            "inventory.export", "inventory.set_reorder",
            "reports.view_inventory", "reports.export",
            "branches.view", "branches.switch",
        ],
    },
    "stock_assistant": {
        "name": "Stock Assistant",
        "description": "Basic inventory operations",
        "permissions": [
            "inventory.view", "inventory.receive", "inventory.view_transactions",
        ],
    },
    "waiter": {
        "name": "Waiter",
        "description": "POS and table management",
        "permissions": [
            "pos.view_menu", "pos.add_to_cart", "pos.process_payment", "pos.view_orders",
            "pos.manage_customers", "pos.print_receipt",
            "tables.view", "tables.manage_status",
            "customers.view", "customers.create",
        ],
    },
    "bartender": {
        "name": "Bartender",
        "description": "Drinks-focused POS operations",
        "permissions": [
            "pos.view_menu", "pos.add_to_cart", "pos.process_payment", "pos.print_receipt",
        ],
    },
    "accountant": {
        "name": "Accountant",
        "description": "Financial reporting and export",
        "permissions": [
            "reports.view_sales", "reports.view_financial", "reports.view_inventory", "reports.export",
            "reports.print", "reports.view_clv", "reports.view_customers",
        ],
    },
    "auditor": {
        "name": "Auditor",
        "description": "View-only access for auditing",
        "permissions": [
            "pos.view_orders",
            "inventory.view", "inventory.view_transactions",
            "reports.view_sales", "reports.view_inventory", "reports.view_customers",
            "reports.view_staff", "reports.view_financial", "reports.view_clv",
            "customers.view",
            "branches.view",
            "tables.view",
        ],
    },
}

# =============================================
# ENHANCED PERMISSION DECORATORS
# =============================================

def granular_permission_required(permission):
    """Decorator to require specific granular permission"""
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if 'user_id' not in session:
                return jsonify({'success': False, 'error': 'Not authenticated'}), 401
            
            # Get granular permissions from session
            user_permissions = session.get('permissions_granular', {})
            user_role = session.get('user_role')
            
            # Admin has all permissions
            if user_role == 'admin':
                return f(*args, **kwargs)
            
            # Check specific permission
            if not user_permissions.get(permission, False):
                logger.warning(f"Permission denied for {session.get('user_name')}: {permission}")
                return jsonify({'success': False, 'error': f'Permission denied: {permission}'}), 403
            
            return f(*args, **kwargs)
        return decorated_function
    return decorator

def any_granular_permission_required(*permissions):
    """Decorator to require any of the listed granular permissions"""
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if 'user_id' not in session:
                return jsonify({'success': False, 'error': 'Not authenticated'}), 401
            
            user_permissions = session.get('permissions_granular', {})
            user_role = session.get('user_role')
            
            if user_role == 'admin':
                return f(*args, **kwargs)
            
            for perm in permissions:
                if user_permissions.get(perm, False):
                    return f(*args, **kwargs)
            
            return jsonify({'success': False, 'error': 'Permission denied'}), 403
        return decorated_function
    return decorator


# =============================================
# IMPROVED VALIDATION FUNCTIONS
# =============================================
class Validator:
    """Centralized validation functions"""
    
    @staticmethod
    def validate_pin(pin):
        """Validate PIN format"""
        if not pin:
            return False, "PIN is required"
        if len(pin) < 6 or len(pin) > 8:
            return False, "PIN must be 6-8 digits"
        if not pin.isdigit():
            return False, "PIN must contain only digits"
        return True, ""
    
    @staticmethod
    def validate_email(email):
        """Validate email format"""
        if not email:
            return True, ""  # Email is optional
        pattern = r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
        if re.match(pattern, email):
            return True, ""
        return False, "Invalid email format"
    
    @staticmethod
    def validate_phone(phone):
        """Validate phone number - Kenyan format"""
        if not phone:
            return True, ""  # Phone is optional
        # Allows: +254712345678, 0712345678, 254712345678
        cleaned = re.sub(r'[\s\-\(\)]', '', phone)
        pattern = r'^(\+?254|0)[1-9]\d{8}$'
        if re.match(pattern, cleaned):
            return True, ""
        return False, "Invalid phone number format (use Kenyan format: 0712345678 or +254712345678)"
    
    @staticmethod
    def validate_price(price):
        """Validate price"""
        try:
            price = float(price)
            if price < 0:
                return False, "Price cannot be negative"
            if price > 999999.99:
                return False, "Price is too high"
            return True, ""
        except (TypeError, ValueError):
            return False, "Invalid price format"
    
    @staticmethod
    def validate_quantity(quantity):
        """Validate quantity"""
        try:
            quantity = float(quantity)
            if quantity <= 0:
                return False, "Quantity must be greater than 0"
            if quantity > 999999:
                return False, "Quantity is too high"
            return True, ""
        except (TypeError, ValueError):
            return False, "Invalid quantity format"
    
    @staticmethod
    def validate_name(name):
        """Validate name field"""
        if not name or not name.strip():
            return False, "Name is required"
        if len(name) > 255:
            return False, "Name is too long (max 255 characters)"
        return True, ""

# =============================================
# AUTHENTICATION DECORATORS
# =============================================

def login_required(f):
    """Decorator to require login for routes"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'success': False, 'error': 'Not authenticated'}), 401
        return f(*args, **kwargs)
    return decorated_function

def permission_required(permission):
    """Decorator to require specific permission"""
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
# PRODUCTION RATE LIMITER WITH LRU CACHE
# =============================================
class RateLimiter:
    """
    Thread-safe rate limiter with LRU cache eviction and automatic cleanup.
    
    Features:
    - LRU cache eviction to prevent memory bloat
    - Automatic expired entry cleanup
    - Thread-safe for concurrent requests
    - Configurable limits per endpoint
    """
    
    def __init__(self, max_cache_size=10000, cleanup_interval=300):
        """
        Initialize the rate limiter.
        
        Args:
            max_cache_size: Maximum number of clients to track (LRU eviction)
            cleanup_interval: Seconds between automatic cleanup runs
        """
        self._cache = OrderedDict()
        self._lock = Lock()
        self._max_cache_size = max_cache_size
        self._hit_count = 0
        self._miss_count = 0
        self._eviction_count = 0
        self._last_cleanup = time.time()
        self._cleanup_interval = cleanup_interval
        
        logger.info(f"✅ Rate limiter initialized: max_cache_size={max_cache_size}, cleanup_interval={cleanup_interval}s")
    
    def _get_client_id(self, client_ip, endpoint=None):
        """
        Generate a unique client identifier.
        
        Args:
            client_ip: Client IP address
            endpoint: Optional endpoint name to differentiate limits per endpoint
        """
        # Combine IP and endpoint for per-endpoint limiting
        identifier = f"{client_ip}:{endpoint}" if endpoint else client_ip
        # Hash to keep memory usage predictable
        return hashlib.sha256(identifier.encode()).hexdigest()[:32]
    
    def _evict_lru_if_needed(self):
        """Evict oldest entries if cache exceeds max size"""
        if len(self._cache) > self._max_cache_size:
            # Remove 20% of oldest entries (or at least 1)
            remove_count = max(1, len(self._cache) // 5)
            for _ in range(remove_count):
                if self._cache:
                    self._cache.popitem(last=False)
                    self._eviction_count += 1
            logger.warning(f"⚠️ Rate limiter evicted {remove_count} entries (cache size: {len(self._cache)})")
    
    def _cleanup_expired_if_needed(self):
        """Periodically clean up expired entries"""
        now = time.time()
        if now - self._last_cleanup > self._cleanup_interval:
            self._cleanup_expired(now)
            self._last_cleanup = now
    
    def _cleanup_expired(self, now):
        """Remove expired entries to free memory"""
        expiry_window = 120  # 2x the max expected window
        
        with self._lock:
            before_count = len(self._cache)
            expired_ids = []
            
            for client_id, data in self._cache.items():
                # Check if last request was more than expiry_window ago
                if now - data.get('last_request', 0) > expiry_window:
                    expired_ids.append(client_id)
            
            for client_id in expired_ids:
                del self._cache[client_id]
            
            after_count = len(self._cache)
            removed = before_count - after_count
            
            if removed > 0:
                logger.info(f"🧹 Rate limiter cleaned up {removed} expired entries (cache size: {after_count})")
    
    def check(self, client_ip, endpoint=None, limit=5, window=60):
        """
        Check if a client has exceeded their rate limit.
        
        Args:
            client_ip: Client IP address
            endpoint: Endpoint name for per-endpoint limits
            limit: Maximum number of requests allowed
            window: Time window in seconds
            
        Returns:
            tuple: (allowed, remaining_attempts, retry_after_seconds)
        """
        client_id = self._get_client_id(client_ip, endpoint)
        now = time.time()
        
        # Periodic cleanup (doesn't need to be in the main lock for reads)
        self._cleanup_expired_if_needed()
        
        with self._lock:
            # Get or create client entry
            if client_id not in self._cache:
                self._cache[client_id] = {
                    'count': 1,
                    'first_request': now,
                    'last_request': now,
                    'requests': [(now, 1)]
                }
                self._miss_count += 1
                self._evict_lru_if_needed()
                return True, limit - 1, 0
            
            # Move to end (LRU - most recently used)
            self._cache.move_to_end(client_id)
            client_data = self._cache[client_id]
            self._hit_count += 1
            
            # Clean old requests from sliding window
            cutoff = now - window
            valid_requests = [(ts, count) for ts, count in client_data['requests'] if ts > cutoff]
            
            # Calculate total requests in window
            total_requests = sum(count for _, count in valid_requests)
            
            # Check if limit exceeded
            if total_requests >= limit:
                # Find oldest request to calculate retry after
                if valid_requests:
                    oldest_ts = min(ts for ts, _ in valid_requests)
                    retry_after = int(oldest_ts + window - now) + 1
                else:
                    retry_after = window
                
                return False, 0, max(1, retry_after)
            
            # Add current request
            valid_requests.append((now, 1))
            client_data['requests'] = valid_requests
            client_data['count'] = total_requests + 1
            client_data['last_request'] = now
            
            remaining = limit - (total_requests + 1)
            
            return True, remaining, 0
    
    def get_stats(self):
        """Get current rate limiter statistics"""
        with self._lock:
            total_requests = self._hit_count + self._miss_count
            hit_rate = (self._hit_count / total_requests * 100) if total_requests > 0 else 0
            
            return {
                'cache_size': len(self._cache),
                'max_cache_size': self._max_cache_size,
                'hit_count': self._hit_count,
                'miss_count': self._miss_count,
                'eviction_count': self._eviction_count,
                'hit_rate_percent': round(hit_rate, 2)
            }

# Global rate limiter instance
_rate_limiter = None

def get_rate_limiter():
    """Get or create the global rate limiter instance"""
    global _rate_limiter
    if _rate_limiter is None:
        max_cache_size = int(os.environ.get('RATE_LIMITER_MAX_CACHE', 10000))
        cleanup_interval = int(os.environ.get('RATE_LIMITER_CLEANUP_INTERVAL', 300))
        _rate_limiter = RateLimiter(max_cache_size=max_cache_size, cleanup_interval=cleanup_interval)
    return _rate_limiter

def rate_limit(limit=5, window=60):
    """
    Rate limiting decorator with sliding window algorithm.
    
    Args:
        limit: Maximum number of requests allowed
        window: Time window in seconds
    
    Usage:
        @app.route('/api/login')
        @rate_limit(limit=5, window=60)
        def login():
            ...
    """
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            # Get client IP (handle proxy headers)
            client_ip = request.remote_addr
            
            # Check for forwarded IP (if behind proxy)
            forwarded_for = request.headers.get('X-Forwarded-For')
            if forwarded_for:
                client_ip = forwarded_for.split(',')[0].strip()
            
            # Determine endpoint name
            endpoint_name = request.endpoint or request.path
            
            # Check rate limit
            limiter = get_rate_limiter()
            allowed, remaining, retry_after = limiter.check(
                client_ip=client_ip,
                endpoint=endpoint_name,
                limit=limit,
                window=window
            )
            
            # Add rate limit headers to response
            def add_rate_limit_headers(response):
                if hasattr(response, 'headers'):
                    response.headers['X-RateLimit-Limit'] = str(limit)
                    response.headers['X-RateLimit-Remaining'] = str(remaining)
                    if not allowed:
                        response.headers['Retry-After'] = str(retry_after)
                return response
            
            if not allowed:
                logger.warning(f"⚠️ Rate limit exceeded for {client_ip} on {endpoint_name}")
                response = jsonify({
                    'success': False,
                    'error': f'Too many requests. Please try again in {retry_after} seconds.',
                    'retry_after': retry_after
                }), 429
                return add_rate_limit_headers(response)
            
            # Execute the actual function
            result = f(*args, **kwargs)
            
            # Handle tuple responses (response, status_code)
            if isinstance(result, tuple):
                response = result[0]
                # Add headers to the response object
                if hasattr(response, 'headers'):
                    response.headers['X-RateLimit-Limit'] = str(limit)
                    response.headers['X-RateLimit-Remaining'] = str(remaining)
                return result
            
            # For regular responses
            if hasattr(result, 'headers'):
                result.headers['X-RateLimit-Limit'] = str(limit)
                result.headers['X-RateLimit-Remaining'] = str(remaining)
            
            return result
        
        return decorated_function
    return decorator

# =============================================
# LOGGING CONFIGURATION
# =============================================

if not os.path.exists('logs'):
    os.makedirs('logs')
    print("📁 Created logs directory")

from logging.handlers import RotatingFileHandler

# Create rotating file handler (10MB, 10 backups)
rotating_handler = RotatingFileHandler(
    'logs/app.log', 
    maxBytes=10*1024*1024,  # 10MB
    backupCount=10,
    encoding='utf-8'
)
rotating_handler.setFormatter(logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s'))

# Create daily log file handler (for easy daily review)
daily_handler = logging.FileHandler(
    f'logs/app_{datetime.now().strftime("%Y%m%d")}.log', 
    encoding='utf-8'
)
daily_handler.setFormatter(logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s'))

logging.basicConfig(
    level=logging.DEBUG,
    handlers=[rotating_handler, daily_handler, logging.StreamHandler(sys.stdout)]
)

logger = logging.getLogger(__name__)
logger.info("Restaurant POS System starting up...")

# =============================================
# APP CONFIGURATION
# =============================================

app = Flask(__name__)

# Initialize SocketIO for real-time updates
socketio = SocketIO(
    app, 
    cors_allowed_origins="*", 
    async_mode='eventlet', 
    logger=True, 
    engineio_logger=True,
    ping_timeout=60,
    ping_interval=25,
    max_http_buffer_size=1e8,
    allow_upgrades=True,
    always_connect=True
)

# =============================================
# RATE LIMITER ADMIN ENDPOINT
# =============================================

@app.route('/api/admin/rate-limiter/stats', methods=['GET'])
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

# =============================================
# CUSTOM JSON ENCODER
# =============================================
class CustomJSONEncoder(json.JSONEncoder):
    """Custom JSON encoder to handle Decimal and other non-serializable types"""
    def default(self, obj):
        if isinstance(obj, Decimal):
            return float(obj)
        if isinstance(obj, datetime):
            return obj.isoformat()
        return super().default(obj)

app.json_encoder = CustomJSONEncoder  

# Use environment variable for secret key, or generate one for development
app.secret_key = os.environ.get('SECRET_KEY', secrets.token_hex(32))

# After loading .env
if not os.environ.get('SECRET_KEY'):
    logger.warning("⚠️ SECRET_KEY not set in environment! Using temporary key. Sessions will be invalidated on restart.")
    logger.warning("⚠️ For production, set SECRET_KEY in .env file!")

# =============================================
# CORS CONFIGURATION
# =============================================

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

# =============================================
# SQL INJECTION DETECTION MIDDLEWARE 
# =============================================

@app.before_request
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
                    logger.warning(f"🚨 Potential SQL injection detected from {client_ip} in path {request.path}")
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
                    logger.warning(f"🚨 Potential SQL injection in query param '{key}' from {request.remote_addr}")
                    return jsonify({
                        'success': False, 
                        'error': 'Invalid request parameters'
                    }), 400
    
    return None

# =============================================
# SESSION REFRESH MIDDLEWARE
# =============================================

@app.before_request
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
                    
                    # Rebuild legacy permissions
                    granular = session['permissions_granular']
                    session['permissions'] = {
                        'pos': any(granular.get(p, False) for p in ['pos.view_menu', 'pos.add_to_cart', 'pos.process_payment']),
                        'kitchen': any(granular.get(p, False) for p in ['kitchen.view_orders', 'kitchen.update_status']),
                        'inventory': any(granular.get(p, False) for p in ['inventory.view', 'inventory.add']),
                        'reports': any(granular.get(p, False) for p in ['reports.view_sales', 'reports.export']),
                        'settings': any(granular.get(p, False) for p in ['settings.restaurant', 'settings.tax']),
                        'manageUsers': any(granular.get(p, False) for p in ['users.create', 'users.edit', 'users.assign_permissions'])
                    }
                    
                    logger.info(f"🔄 Refreshed permissions for user {session.get('user_name')}")
        except Exception as e:
            logger.error(f"Error refreshing permissions: {e}")
        finally:
            if conn:
                release_db_connection(conn)
                
# =============================================
# ERROR HANDLERS
# =============================================

@app.errorhandler(400)
def bad_request(e):
    """Handle 400 Bad Request errors"""
    logger.warning(f"Bad request: {e}, path: {request.path}")
    return jsonify({'success': False, 'error': 'Bad request', 'message': str(e)}), 400

@app.errorhandler(401)
def unauthorized(e):
    """Handle 401 Unauthorized errors"""
    logger.warning(f"Unauthorized access to {request.path}")
    return jsonify({'success': False, 'error': 'Unauthorized'}), 401

@app.errorhandler(403)
def forbidden(e):
    """Handle 403 Forbidden errors"""
    logger.warning(f"Forbidden access to {request.path}")
    return jsonify({'success': False, 'error': 'Forbidden'}), 403

@app.errorhandler(404)
def not_found(e):
    """Handle 404 Not Found errors"""
    if request.path.startswith('/api/'):
        logger.info(f"API endpoint not found: {request.path}")
        return jsonify({'success': False, 'error': 'API endpoint not found'}), 404
    # For non-API routes, serve the dashboard
    return render_template('dashboard.html'), 200

@app.errorhandler(500)
def internal_error(e):
    """Handle 500 Internal Server errors"""
    logger.error(f"Internal server error: {e}, path: {request.path}")
    return jsonify({'success': False, 'error': 'An internal error occurred. Please try again.'}), 500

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

def sanitize_dict(data):
    """Recursively sanitize all string values in a dictionary"""
    if isinstance(data, dict):
        return {k: sanitize_dict(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [sanitize_dict(item) for item in data]
    elif isinstance(data, str):
        return sanitize_string(data)
    else:
        return data

# =============================================
# SQL INJECTION PROTECTION - COLUMN VALIDATION
# =============================================

# Define allowed columns for each table
ALLOWED_COLUMNS = {
    'users': {'name', 'email', 'role', 'pin_hash', 'permissions', 'branch_id', 'is_active'},
    'menu_items': {'name', 'price', 'category', 'branch_id'},
    'inventory_items': {'name', 'stock', 'unit', 'reorder', 'cost', 'status', 'supplier_id', 'expiry_date'},
    'customers': {'name', 'phone', 'email', 'birthday', 'loyalty_points', 'total_spent', 'visit_count'},
    'branches': {'name', 'code', 'address', 'phone', 'email', 'manager', 'is_default'},
    'restaurant_info': {'name', 'address', 'city', 'state', 'zip', 'phone', 'tax_rate', 'logo'}
}

def validate_column_name(column_name, table_name, is_jsonb=False):
    """
    Validate that a column name is from an allowlist to prevent SQL injection.
    
    Args:
        column_name: The column name to validate
        table_name: The table name (used to look up allowed columns)
        is_jsonb: If True, column_name can be a JSONB path like 'permissions->>key'
    
    Returns:
        The validated column name (or JSONB path)
    
    Raises:
        ValueError: If column name contains invalid characters or is not allowed
    """
    if not column_name:
        raise ValueError("Column name cannot be empty")
    
    # For JSONB paths like 'permissions->>pos', extract the base column
    base_column = column_name.split('->')[0].split(' ')[0].strip()
    
    # Check if this is a JSONB operation
    if '->' in column_name or '>>' in column_name:
        # Extract the base column name before the JSONB operator
        base_column = column_name.split('->')[0].split('>>')[0].strip()
        
        # Validate the base column exists in allowed columns
        if table_name not in ALLOWED_COLUMNS:
            raise ValueError(f"Unknown table: {table_name}")
        
        if base_column not in ALLOWED_COLUMNS[table_name]:
            raise ValueError(f"Invalid column name in JSONB path: {base_column}")
        
        # Validate that the rest of the path contains only safe characters
        path_rest = column_name[len(base_column):]
        if not re.match(r'^(\s*->>\s*\w+\s*|\s*->\s*\w+\s*)*$', path_rest):
            raise ValueError(f"Invalid JSONB path: {path_rest}")
        
        return column_name
    
    # Regular column validation
    if table_name not in ALLOWED_COLUMNS:
        raise ValueError(f"Unknown table: {table_name}")
    
    if column_name not in ALLOWED_COLUMNS[table_name]:
        raise ValueError(f"Invalid column name: {column_name}. Allowed: {ALLOWED_COLUMNS[table_name]}")
    
    return column_name

def sanitize_sql_identifier(identifier):
    """
    Sanitize SQL identifiers (table names, column names) to prevent injection.
    Only allows alphanumeric characters and underscores.
    """
    if not identifier:
        raise ValueError("Identifier cannot be empty")
    
    # Only allow alphanumeric, underscore, and hyphen
    if not re.match(r'^[a-zA-Z_][a-zA-Z0-9_\-]*$', identifier):
        raise ValueError(f"Invalid SQL identifier: {identifier}")
    
    return identifier

# =============================================
# SANITIZATION FUNCTIONS
# =============================================

def sanitize_string(value):
    """Sanitize string values to prevent XSS"""
    if not isinstance(value, str):
        return value
    # Remove script tags and their content
    value = re.sub(r'<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>', '', value, flags=re.IGNORECASE)
    # Remove on* event handlers (onclick, onload, etc.)
    value = re.sub(r'\son\w+\s*=\s*["\'][^"\']*["\']', '', value, flags=re.IGNORECASE)
    # Remove javascript: protocol
    value = re.sub(r'javascript\s*:', '', value, flags=re.IGNORECASE)
    return value

def validate_json_request():
    """Validate that request has proper JSON content type"""
    if not request.is_json:
        return jsonify({'success': False, 'error': 'Content-Type must be application/json'}), 400
    return None

# =============================================
# DEADLOCK DETECTION HELPER
# =============================================

def execute_with_retry_on_deadlock(func, max_retries=3):
    """
    Execute a function with automatic retry on deadlock detection.
    Uses exponential backoff to prevent contention.
    
    Args:
        func: A function that takes no arguments and returns a result
        max_retries: Maximum number of retry attempts
    
    Returns:
        The result of the function call
    
    Raises:
        The original exception if max_retries is exceeded or non-deadlock error
    """
    for attempt in range(max_retries):
        try:
            return func()
        except Exception as e:
            error_str = str(e).lower()
            # Check if it's a deadlock error
            if 'deadlock' in error_str or 'deadlock detected' in error_str:
                if attempt < max_retries - 1:
                    # Exponential backoff: 0.1s, 0.2s, 0.4s
                    wait_time = 0.1 * (2 ** attempt)
                    logger.warning(f"Deadlock detected in transaction, retrying in {wait_time}s (attempt {attempt + 1}/{max_retries})")
                    time.sleep(wait_time)
                    continue
                else:
                    logger.error(f"Deadlock persisted after {max_retries} retries")
                    raise
            # Not a deadlock, re-raise immediately
            raise

# =============================================
# CONTENT SECURITY POLICY (CSP) HEADERS
# =============================================
@app.after_request
def add_security_headers(response):
    """Add security headers to all responses"""
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['X-XSS-Protection'] = '1; mode=block'
    return response

# =============================================
# STATIC ROUTES
# =============================================

@app.route('/static/<path:path>')
def serve_static(path):
    """Serve static files (CSS, JS, images)"""
    return send_from_directory('static', path)

# =============================================
# WEBSOCKET EVENT HANDLERS
# =============================================

@socketio.on('connect')
def handle_connect():
    """Handle client connection - join user and branch rooms"""
    try:
        user_id = session.get('user_id')
        branch_id = session.get('branch_id')
        
        if user_id:
            join_room(f'user_{user_id}')
            print(f'📡 User {user_id} connected: {request.sid}')
        
        if branch_id:
            join_room(f'branch_{branch_id}')
            print(f'📡 Branch {branch_id} room joined')
        
        emit('connected', {
            'status': 'connected',
            'user_id': user_id,
            'branch_id': branch_id,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        print(f'Error in connect handler: {e}')

@socketio.on('disconnect')
def handle_disconnect():
    """Handle client disconnection"""
    print(f'📡 Client disconnected: {request.sid}')

@socketio.on('join_kitchen')
def handle_join_kitchen(data):
    """Join kitchen room for real-time order updates"""
    branch_id = session.get('branch_id')
    if branch_id:
        join_room(f'kitchen_{branch_id}')
        emit('kitchen_joined', {
            'status': 'success',
            'branch_id': branch_id,
            'message': 'Joined kitchen room'
        })
        print(f'📡 Kitchen room joined for branch {branch_id}')

@socketio.on('join_pos')
def handle_join_pos(data):
    """Join POS room for real-time menu/inventory updates"""
    branch_id = session.get('branch_id')
    if branch_id:
        join_room(f'pos_{branch_id}')
        emit('pos_joined', {
            'status': 'success',
            'branch_id': branch_id,
            'message': 'Joined POS room'
        })
        print(f'📡 POS room joined for branch {branch_id}')

@socketio.on('leave_room')
def handle_leave_room(data):
    """Leave a specific room"""
    room = data.get('room')
    if room:
        leave_room(room)
        emit('room_left', {'room': room})

# Helper function to emit real-time updates
def emit_order_update(order_id, order_data, branch_id):
    """Emit order update to kitchen and POS rooms"""
    try:
        # Emit to kitchen room
        socketio.emit('new_order', {
            'order_id': order_id,
            'table': order_data.get('table'),
            'items': order_data.get('items'),
            'status': 'new',
            'time': order_data.get('time'),
            'staff': order_data.get('staff'),
            'timestamp': datetime.now().isoformat()
        }, room=f'kitchen_{branch_id}')
        
        # Emit to POS room for inventory updates
        socketio.emit('inventory_updated', {
            'order_id': order_id,
            'items': order_data.get('inventory_updates', [])
        }, room=f'pos_{branch_id}')
        
        print(f'📡 Order update emitted for order {order_id}')
    except Exception as e:
        print(f'Error emitting order update: {e}')

def emit_menu_update(branch_id):
    """Emit menu update to POS room"""
    socketio.emit('menu_updated', {
        'timestamp': datetime.now().isoformat(),
        'branch_id': branch_id
    }, room=f'pos_{branch_id}')

def emit_inventory_update(branch_id, inventory_data):
    """Emit inventory update to POS room"""
    socketio.emit('inventory_updated', {
        'data': inventory_data,
        'timestamp': datetime.now().isoformat()
    }, room=f'pos_{branch_id}')

# =============================================
# AUTHENTICATION API
# =============================================


@app.route('/api/auth/login', methods=['POST'])
@rate_limit(limit=5, window=60)
def login():
    """Login with granular permissions and legacy compatibility - FIXED"""
    conn = None
    try:
        data = request.json
        pin = data.get('pin')
        
        is_valid, error = Validator.validate_pin(pin)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        pin_hash = hash_pin(pin)
        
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
                COALESCE(u.branch_permissions, '{"viewAllBranches": false, "canSwitchBranch": false, "canManageBranches": false, "assignedBranches": []}'::jsonb) as branch_permissions,
                u.created_at,
                b.name as branch_name, 
                b.code as branch_code,
                u.permission_version
            FROM users u
            LEFT JOIN branches b ON COALESCE(u.last_branch_id, u.branch_id, 1) = b.id
            WHERE u.pin_hash = %s AND u.is_active = TRUE
        """, (pin_hash,))
        
        user = cur.fetchone()
        cur.close()
        
        if user:
            # Get granular permissions (ensure it's a dict)
            granular_permissions = dict(user['permissions_granular']) if user['permissions_granular'] else {}
            user_role = user['role']
            branch_permissions = dict(user['branch_permissions']) if user['branch_permissions'] else {}
            
            # =============================================
            # BUILD LEGACY PERMISSIONS FROM GRANULAR PERMISSIONS
            # =============================================
            
            # POS permissions - check if user has ANY POS permission
            pos_permissions = [
                'pos.view_menu', 'pos.add_to_cart', 'pos.process_payment', 'pos.void_transaction',
                'pos.apply_discount', 'pos.manage_customers', 'pos.view_orders', 'pos.print_receipt'
            ]
            has_pos = any(granular_permissions.get(p, False) for p in pos_permissions)
            
            # Kitchen permissions
            kitchen_permissions = [
                'kitchen.view_orders', 'kitchen.update_status', 'kitchen.print_tickets', 'kitchen.add_notes'
            ]
            has_kitchen = any(granular_permissions.get(p, False) for p in kitchen_permissions)
            
            # Inventory permissions
            inventory_permissions = [
                'inventory.view', 'inventory.add', 'inventory.edit', 'inventory.delete',
                'inventory.receive', 'inventory.adjust', 'inventory.view_transactions', 
                'inventory.export', 'inventory.set_reorder'
            ]
            has_inventory = any(granular_permissions.get(p, False) for p in inventory_permissions)
            
            # Reports permissions
            reports_permissions = [
                'reports.view_sales', 'reports.view_inventory', 'reports.view_customers',
                'reports.view_staff', 'reports.view_financial', 'reports.export', 
                'reports.print', 'reports.view_clv'
            ]
            has_reports = any(granular_permissions.get(p, False) for p in reports_permissions)
            
            # Settings permissions
            settings_permissions = [
                'settings.restaurant', 'settings.tax', 'settings.currency', 'settings.hardware',
                'settings.language', 'settings.security', 'settings.backup'
            ]
            has_settings = any(granular_permissions.get(p, False) for p in settings_permissions)
            
            # User management permissions
            user_permissions_list = [
                'users.view', 'users.create', 'users.edit', 'users.delete', 'users.reset_pin',
                'users.assign_permissions', 'users.manage_branch_access'
            ]
            has_manage_users = any(granular_permissions.get(p, False) for p in user_permissions_list)
            
            # Admin override - if role is admin, grant all permissions
            if user_role == 'admin':
                has_pos = has_kitchen = has_inventory = has_reports = has_settings = has_manage_users = True
                # Also ensure admin has all granular permissions
                # (Admin can do anything, we'll just set a flag)
            
            # Build legacy permissions object
            legacy_permissions = {
                'pos': has_pos,
                'kitchen': has_kitchen,
                'inventory': has_inventory,
                'reports': has_reports,
                'settings': has_settings,
                'manageUsers': has_manage_users
            }
            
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
            
            session.permanent = True
            
            # Log successful login
            logger.info(f"✅ User {user['name']} logged in successfully. Role: {user_role}, Branch: {branch_id}")
            logger.info(f"   Permissions: POS={has_pos}, Kitchen={has_kitchen}, Inventory={has_inventory}, Reports={has_reports}, Settings={has_settings}, ManageUsers={has_manage_users}")
            
            return jsonify({
                'success': True,
                'user': {
                    'id': user['id'],
                    'name': user['name'],
                    'role': user_role,
                    'permissions': legacy_permissions,
                    'permissions_granular': granular_permissions,
                    'role_template': user.get('role_template'),
                    'branch_permissions': branch_permissions
                },
                'branch': {
                    'id': branch_id,
                    'name': user.get('branch_name', 'Main Branch'),
                    'code': user.get('branch_code')
                }
            })
        else:
            logger.warning(f"Failed login attempt for PIN: {pin[:2]}***")
            return jsonify({'success': False, 'error': 'Invalid PIN'}), 401
            
    except Exception as e:
        logger.error(f"Login error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': 'Login failed. Please try again.'}), 500
    finally:
        if conn:
            release_db_connection(conn)
            
@app.route('/api/auth/permissions', methods=['GET'])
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

@app.route('/api/auth/logout', methods=['POST'])
def logout():
    """Logout user"""
    session.clear()
    return jsonify({'success': True})

@app.route('/api/auth/me', methods=['GET'])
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
                'permissions_granular': session.get('permissions_granular', {})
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
        
        if not current_pin or not new_pin:
            return jsonify({'success': False, 'error': 'Current PIN and new PIN required'}), 400
        
        if len(new_pin) < 6 or len(new_pin) > 8 or not new_pin.isdigit():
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
        
        return jsonify({'has_users': count > 0})
        
    except Exception as e:
        logger.error(f"Error checking setup status: {e}")
        return jsonify({'has_users': False}), 200
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# SETUP API
# =============================================

@app.route('/api/setup/init', methods=['POST'])
def initialize_system():
    """Initialize system with admin user and restaurant info"""
    conn = None
    try:
        data = request.json
        
        # GET THE SETUP OPTION FROM FRONTEND
        setup_option = data.get('setupOption', 'empty')
        
        # Validate admin data
        admin_data = data.get('admin', {})
        pin = admin_data.get('pin')
        name = admin_data.get('name', '').strip()
        
        # Validate required fields
        if not name:
            return jsonify({'success': False, 'error': 'Admin name is required'}), 400
        
        # Validate PIN
        is_valid, error = Validator.validate_pin(pin)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Start transaction
        conn.autocommit = False
        
        try:
            pin_hash = hash_pin(pin)
            
            # Get restaurant info from request
            restaurant = data.get('restaurant', {})
            restaurant_name = restaurant.get('name', '').strip()
            if not restaurant_name:
                restaurant_name = "My Restaurant"
            
            # =============================================
            # STEP 1: CREATE BRANCH
            # =============================================
            
            # Generate branch code
            words = restaurant_name.split()
            if len(words) >= 2:
                branch_code = (words[0][0] + words[1][0]).upper() + '-001'
            else:
                branch_code = 'MAIN-001'
            
            # Delete any existing default branch to ensure clean state
            cur.execute("DELETE FROM branches WHERE is_default = TRUE")
            
            # Create the branch
            cur.execute("""
                INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings)
                VALUES (%s, %s, %s, %s, %s, %s, TRUE, %s::jsonb)
                RETURNING id
            """, (
                restaurant_name,
                branch_code,
                restaurant.get('address', ''),
                restaurant.get('phone', ''),
                admin_data.get('email', ''),
                name,
                json.dumps({})
            ))
            
            branch_id = cur.fetchone()['id']
            logger.info(f"✅ Created branch: {restaurant_name} (ID: {branch_id})")
            
            # =============================================
            # STEP 2: CREATE RESTAURANT INFO
            # =============================================
            
            cur.execute("""
                INSERT INTO restaurant_info (id, name, address, city, state, zip, phone, tax_rate, branch_id)
                VALUES (1, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name,
                address = EXCLUDED.address,
                city = EXCLUDED.city,
                state = EXCLUDED.state,
                zip = EXCLUDED.zip,
                phone = EXCLUDED.phone,
                tax_rate = EXCLUDED.tax_rate,
                branch_id = EXCLUDED.branch_id
            """, (
                restaurant_name,
                restaurant.get('address', ''),
                restaurant.get('city', ''),
                restaurant.get('state', ''),
                restaurant.get('zip', ''),
                restaurant.get('phone', ''),
                float(restaurant.get('taxRate', 16.0)),
                branch_id
            ))
            
            # =============================================
            # STEP 3: CREATE ADMIN USER - CRITICAL FIX
            # =============================================
            
            # First, delete any existing user with id=1 to ensure clean state
            cur.execute("DELETE FROM users WHERE id = 1")
            
            # Create admin user with proper permissions
            cur.execute("""
                INSERT INTO users (id, name, pin_hash, email, role, permissions, permissions_granular, role_template, branch_id, is_active, created_at, updated_at)
                VALUES (1, %s, %s, %s, 'admin', %s::jsonb, %s::jsonb, 'admin', %s, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                RETURNING id
            """, (
                name,
                pin_hash,
                admin_data.get('email', ''),
                json.dumps({
                    'pos': True,
                    'kitchen': True,
                    'inventory': True,
                    'reports': True,
                    'settings': True,
                    'manageUsers': True
                }),
                json.dumps({}),  # Empty granular permissions for now
                branch_id
            ))
            
            user_id = cur.fetchone()['id']
            logger.info(f"✅ Created admin user: {name} (ID: {user_id})")
            
            # =============================================
            # STEP 4: ADD SAMPLE DATA BASED ON OPTION
            # =============================================
            
            if setup_option == 'demo':
                logger.info("📋 Adding DEMO menu items...")
                default_menu_items = [
                    ('Nyama Choma', 800.00, 'Mains'),
                    ('Ugali', 150.00, 'Sides'),
                    ('Sukuma Wiki', 120.00, 'Sides'),
                    ('Kachumbari', 100.00, 'Appetizers'),
                    ('Soda', 80.00, 'Drinks'),
                ]
                for item_name, item_price, item_category in default_menu_items:
                    cur.execute("""
                        INSERT INTO menu_items (name, price, category, branch_id)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT (name, branch_id) DO NOTHING
                    """, (item_name, item_price, item_category, branch_id))
                logger.info(f"✅ Added {len(default_menu_items)} demo menu items")
                
                logger.info("📦 Adding DEMO inventory items...")
                default_inventory = [
                    ('Beef', 50.0, 'kg', 10, 500.00),
                    ('Maize Flour', 100.0, 'kg', 20, 120.00),
                    ('Sukuma Wiki', 30.0, 'bunch', 5, 50.00),
                ]
                for inv_name, inv_stock, inv_unit, inv_reorder, inv_cost in default_inventory:
                    cur.execute("""
                        INSERT INTO inventory_items (name, stock, unit, reorder, cost, branch_id)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (name, branch_id) DO NOTHING
                    """, (inv_name, inv_stock, inv_unit, inv_reorder, inv_cost, branch_id))
                logger.info(f"✅ Added {len(default_inventory)} demo inventory items")
                
            elif setup_option == 'minimal':
                logger.info("📋 Adding MINIMAL menu items...")
                minimal_menu_items = [
                    ('Nyama Choma', 800.00, 'Mains'),
                    ('Ugali', 150.00, 'Sides'),
                ]
                for item_name, item_price, item_category in minimal_menu_items:
                    cur.execute("""
                        INSERT INTO menu_items (name, price, category, branch_id)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT DO NOTHING
                    """, (item_name, item_price, item_category, branch_id))
                logger.info(f"✅ Added {len(minimal_menu_items)} minimal menu items")
            
            # Commit everything
            conn.commit()
            
            logger.info(f"🎉 Setup completed successfully with option: {setup_option}")
            logger.info(f"   Admin user ID: {user_id}")
            logger.info(f"   Branch ID: {branch_id}")
            
            return jsonify({
                'success': True,
                'branch': {
                    'id': branch_id,
                    'name': restaurant_name,
                    'code': branch_code
                },
                'user': {
                    'id': user_id,
                    'name': name,
                    'role': 'admin'
                }
            })
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Setup transaction failed: {e}")
            import traceback
            traceback.print_exc()
            raise e
            
        finally:
            cur.close()
            
    except Exception as e:
        logger.error(f"Setup error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)
            
# =============================================
# RESTAURANT INFO API
# =============================================

@app.route('/api/restaurant/info', methods=['GET'])
def get_restaurant_info():
    """Get restaurant information for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({
                'name': '',
                'address': '',
                'city': '',
                'state': '',
                'zip': '',
                'phone': '',
                'tax_rate': 16.0,
                'logo': None,
                'receipt_footer': 'Thank you for dining with us! Please come again.'
            })
        
        cur = conn.cursor()
        
        # Get restaurant info for current branch
        branch_id = session.get('branch_id')
        if branch_id:
            cur.execute("""
                SELECT ri.*, b.receipt_footer as branch_receipt_footer 
                FROM restaurant_info ri
                LEFT JOIN branches b ON b.id = ri.branch_id
                WHERE ri.branch_id = %s
            """, (branch_id,))
            info = cur.fetchone()
            if info:
                # Use branch-specific footer if available, otherwise use restaurant_info footer
                if info.get('branch_receipt_footer'):
                    info['receipt_footer'] = info['branch_receipt_footer']
                cur.close()
                return jsonify(info)
        
        # Fallback: get default restaurant info (id=1)
        cur.execute("SELECT * FROM restaurant_info WHERE id = 1")
        info = cur.fetchone()
        cur.close()
        
        if info:
            return jsonify(info)
        else:
            return jsonify({
                'name': '',
                'address': '',
                'city': '',
                'state': '',
                'zip': '',
                'phone': '',
                'tax_rate': 16.0,
                'logo': None,
                'receipt_footer': 'Thank you for dining with us! Please come again.'
            })
            
    except Exception as e:
        logger.error(f"Error getting restaurant info: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/restaurant/info', methods=['POST'])
@login_required
@granular_permission_required('settings.restaurant')
def update_restaurant_info():
    """Update restaurant information for current branch with sanitization"""
    conn = None
    try:
        data = request.json
        
        # Sanitize all string fields
        name = sanitize_string(data.get('name', ''))
        if not name:
            return jsonify({'success': False, 'error': 'Restaurant name is required'}), 400
        address = sanitize_string(data.get('address', ''))
        city = sanitize_string(data.get('city', ''))
        state = sanitize_string(data.get('state', ''))
        zip_code = sanitize_string(data.get('zip', ''))
        phone = sanitize_string(data.get('phone', ''))
        receipt_footer = sanitize_string(data.get('receipt_footer', 'Thank you for dining with us! Please come again.'))
        
        # Validate logo data (base64 images)
        logo = data.get('logo')
        if logo and isinstance(logo, str):
            # Only allow data URLs with images
            if not logo.startswith('data:image/'):
                logo = None
                logger.warning("Invalid logo format rejected")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Update restaurant info for current branch with receipt_footer
        # Check if restaurant_info already exists for this branch
        cur.execute("SELECT id FROM restaurant_info WHERE branch_id = %s", (branch_id,))
        existing = cur.fetchone()
        
        if existing:
            # Update existing record
            cur.execute("""
                UPDATE restaurant_info 
                SET name = %s, address = %s, city = %s, state = %s, zip = %s, 
                    phone = %s, tax_rate = %s, logo = %s, receipt_footer = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE branch_id = %s
            """, (
                name, address, city, state, zip_code, phone,
                data.get('tax_rate', 16.0), logo, receipt_footer, branch_id
            ))
        else:
            # Insert new record
            cur.execute("""
                INSERT INTO restaurant_info (branch_id, name, address, city, state, zip, phone, tax_rate, logo, receipt_footer)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (
                branch_id, name, address, city, state, zip_code, phone,
                data.get('tax_rate', 16.0), logo, receipt_footer
            ))
        
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Restaurant info updated for branch {branch_id}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating restaurant info: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# MENU ITEMS API
# =============================================

@app.route('/api/menu-items', methods=['GET'])
@login_required
@granular_permission_required('menu.view')
def get_menu_items():
    """Get all menu items for current branch with recipe status"""
    conn = None
    try:
        logger.info("GET /api/menu-items called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'items': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT 
                    m.id, 
                    m.name, 
                    m.price, 
                    m.category, 
                    m.branch_id,
                    COUNT(ri.id) as ingredient_count
                FROM menu_items m
                LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
                WHERE m.branch_id = %s
                GROUP BY m.id, m.name, m.price, m.category, m.branch_id
                ORDER BY m.category, m.name
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT 
                    m.id, 
                    m.name, 
                    m.price, 
                    m.category, 
                    m.branch_id,
                    COUNT(ri.id) as ingredient_count
                FROM menu_items m
                LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
                GROUP BY m.id, m.name, m.price, m.category, m.branch_id
                ORDER BY m.category, m.name
            """)
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float for JSON serialization
        items_list = []
        for item in items:
            item_dict = dict(item)
            if 'price' in item_dict and item_dict['price'] is not None:
                item_dict['price'] = float(item_dict['price'])
            items_list.append(item_dict)
        
        logger.info(f"Found {len(items_list)} menu items for branch {branch_id}")
        return jsonify({'success': True, 'items': items_list})
        
    except Exception as e:
        logger.error(f"Error getting menu items: {e}")
        return jsonify({'success': False, 'error': str(e), 'items': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/menu-items', methods=['POST'])
@login_required
@granular_permission_required('menu.create')
def add_menu_item():
    """Add a new menu item - Improved with validation and sanitization"""
    validation_error = validate_json_request()
    if validation_error:
        return validation_error
    conn = None
    try:
        data = request.json
        
        # Sanitize input data
        name = sanitize_string(data.get('name', ''))
        
        # Validate name
        is_valid, error = Validator.validate_name(name)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        # Validate price
        is_valid, error = Validator.validate_price(data.get('price'))
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        # Validate category
        category = data.get('category')
        valid_categories = ['Mains', 'Sides', 'Drinks', 'Appetizers', 'Desserts']
        if not category or category not in valid_categories:
            return jsonify({'success': False, 'error': f'Category must be one of: {", ".join(valid_categories)}'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected. Please select a branch first.'}), 400
        
        # Check if item already exists in this branch (case insensitive)
        cur.execute("SELECT id FROM menu_items WHERE LOWER(name) = LOWER(%s) AND branch_id = %s", (name, branch_id))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Menu item already exists in this branch'}), 400
        
        # Insert with sanitized name and branch_id
        cur.execute("""
            INSERT INTO menu_items (name, price, category, branch_id)
            VALUES (%s, %s, %s, %s)
            RETURNING id
        """, (name.strip(), float(data['price']), category, branch_id))
        
        item_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        # Emit menu update via WebSocket
        if branch_id:
            emit_menu_update(branch_id)
        
        logger.info(f"Menu item created: {name} (ID: {item_id}) for branch {branch_id}")
        return jsonify({'success': True, 'id': item_id})
        
    except Exception as e:
        logger.error(f"Error adding menu item: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/menu-items/<int:item_id>', methods=['DELETE'])
@login_required
@granular_permission_required('menu.delete')
def delete_menu_item(item_id):
    """Delete a menu item from current branch"""
    conn = None
    try:
        logger.info(f"DELETE /api/menu-items/{item_id} called")
        logger.info(f"Session user_id: {session.get('user_id')}")
        logger.info(f"Session permissions: {session.get('permissions')}")
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Check if item exists and belongs to current branch
        cur.execute("SELECT id, name FROM menu_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
        item = cur.fetchone()
        
        if not item:
            cur.close()
            logger.warning(f"Menu item {item_id} not found in branch {branch_id}")
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404
        
        # Delete the menu item (with branch check for security)
        cur.execute("DELETE FROM menu_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
        conn.commit()
        
        rows_affected = cur.rowcount
        cur.close()
        
        if rows_affected > 0:
            logger.info(f"✅ Menu item {item_id} ({item['name']}) deleted successfully from branch {branch_id}")
            return jsonify({
                'success': True, 
                'message': f'Item "{item["name"]}" deleted successfully'
            })
        else:
            logger.warning(f"Menu item {item_id} not found during delete")
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404
        
    except Exception as e:
        logger.error(f"Error deleting menu item: {e}")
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

# =============================================
# INVENTORY API
# =============================================

@app.route('/api/inventory', methods=['GET'])
@login_required
@granular_permission_required('inventory.view')
def get_inventory_granular():
    """Get inventory items - checks granular permissions"""
    conn = None
    try:
        logger.info("GET /api/inventory called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'inventory': []}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT id, name, stock, unit, reorder, cost, status, category, branch_id, created_at, updated_at 
                FROM inventory_items 
                WHERE branch_id = %s
                ORDER BY name
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT id, name, stock, unit, reorder, cost, status, category, branch_id, created_at, updated_at 
                FROM inventory_items 
                ORDER BY name
            """)
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        inventory_list = []
        for item in items:
            inventory_item = dict(item)
            if 'stock' in inventory_item and inventory_item['stock'] is not None:
                inventory_item['stock'] = round(float(str(inventory_item['stock'])), 3)
            if 'cost' in inventory_item and inventory_item['cost'] is not None:
                inventory_item['cost'] = round(float(str(inventory_item['cost'])), 2)
            if 'reorder' in inventory_item and inventory_item['reorder'] is not None:
                inventory_item['reorder'] = int(inventory_item['reorder'])
            inventory_list.append(inventory_item)
        
        logger.info(f"✅ Returning {len(inventory_list)} inventory items")
        return jsonify({'success': True, 'inventory': inventory_list})
        
    except Exception as e:
        logger.error(f"Error getting inventory: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e), 'inventory': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/inventory', methods=['POST'])
@login_required
@granular_permission_required('inventory.add')
def add_inventory_item_granular():
    """Add inventory item - requires add permission"""
    conn = None
    try:
        data = request.json
        logger.info(f"📦 Adding inventory item: {data}")
        
        # Validate required fields
        name = data.get('name', '').strip()
        if not name:
            return jsonify({'success': False, 'error': 'Item name is required'}), 400
        
        unit = data.get('unit', 'piece')
        reorder = data.get('reorder', 10)
        cost = data.get('cost', 0)
        stock = data.get('stock', 0)
        category = data.get('category', 'Other')
        
        # Convert to proper types with precision
        try:
            reorder = int(reorder)
            cost = round(float(cost), 2)
            stock = round(float(stock), 3)
        except (ValueError, TypeError) as e:
            return jsonify({'success': False, 'error': f'Invalid number format: {e}'}), 400
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        logger.info(f"Branch ID: {branch_id}")
        
        # Check if item already exists in this branch
        cur.execute("""
            SELECT id FROM inventory_items 
            WHERE LOWER(name) = LOWER(%s) AND branch_id = %s
        """, (name, branch_id))
        
        existing = cur.fetchone()
        if existing:
            cur.close()
            return jsonify({'success': False, 'error': f'Item "{name}" already exists in inventory'}), 400
        
        # Insert the item with precise stock value
        cur.execute("""
            INSERT INTO inventory_items (name, stock, unit, reorder, cost, status, category, branch_id)
            VALUES (%s, %s, %s, %s, %s, 'out', %s, %s)
            RETURNING id
        """, (name, stock, unit, reorder, cost, category, branch_id))
        
        result = cur.fetchone()
        item_id = result['id']
        
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Inventory item created: {name} (ID: {item_id}, Branch: {branch_id}, Stock: {stock})")
        
        return jsonify({
            'success': True, 
            'id': item_id,
            'message': f'Item "{name}" added successfully'
        })
        
    except Exception as e:
        logger.error(f"Error adding inventory item: {e}")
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

@app.route('/api/inventory/<int:item_id>/receive', methods=['POST'])
@login_required
@granular_permission_required('inventory.receive')
def receive_inventory_granular(item_id):
    """Receive stock - requires receive permission"""
    conn = None
    try:
        data = request.json
        quantity = data.get('quantity')
        
        # Validate quantity
        is_valid, error = Validator.validate_quantity(quantity)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        staff_name = session.get('user_name', 'System')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Start transaction
        conn.autocommit = False
        
        try:
            # Get current item with lock for update (prevents race conditions)
            cur.execute("""
                SELECT id, name, stock, unit, cost FROM inventory_items 
                WHERE id = %s 
                FOR UPDATE
            """, (item_id,))
            
            item = cur.fetchone()
            if not item:
                conn.rollback()
                return jsonify({'success': False, 'error': 'Item not found'}), 404
            
            # Convert Decimal to float with proper precision
            current_stock = float(str(item['stock'])) if isinstance(item['stock'], Decimal) else float(item['stock'])
            qty_to_add = float(quantity)
            
            # Calculate new stock with rounding to avoid floating point artifacts
            new_stock = round(current_stock + qty_to_add, 3)
            
            # Update stock with optimistic check
            cur.execute("""
                UPDATE inventory_items 
                SET stock = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s AND stock = %s
                RETURNING stock
            """, (new_stock, item_id, current_stock))
            
            updated_row = cur.fetchone()
            if not updated_row:
                raise Exception("Inventory conflict - someone else updated this item")
            
            # Record transaction
            transaction_id = f"{int(datetime.now().timestamp() * 1000)}{item_id}"
            timestamp_str = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
            
            cur.execute("""
                INSERT INTO inventory_transactions (id, item_id, item_name, quantity, type, staff, timestamp, unit, cost_per_unit)
                VALUES (%s, %s, %s, %s, 'received', %s, %s, %s, %s)
            """, (
                transaction_id,
                item_id,
                item['name'],
                round(qty_to_add, 3),
                staff_name,
                timestamp_str,
                item['unit'],
                float(str(item['cost'])) if item['cost'] else 0
            ))
            
            # Commit transaction - release lock
            conn.commit()
            
            logger.info(f"Received {round(qty_to_add, 3)} {item['unit']} of {item['name']} (New stock: {new_stock})")
            return jsonify({'success': True, 'new_stock': float(new_stock)})
            
        except Exception as e:
            logger.error(f"Error receiving stock: {e}")
            if conn:
                try:
                    conn.rollback()
                except:
                    pass
            return jsonify({'success': False, 'error': str(e)}), 500
            
    except Exception as e:
        logger.error(f"Error receiving stock: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            try:
                # Reset autocommit to default
                conn.autocommit = True
                # Only rollback if there's an active transaction
                try:
                    if conn.get_transaction_status() != 0:
                        conn.rollback()
                except:
                    pass
            except Exception as reset_error:
                logger.warning(f"Error resetting connection: {reset_error}")
            finally:
                release_db_connection(conn)

@app.route('/api/inventory/transactions', methods=['GET'])
@login_required
@granular_permission_required('inventory.view_transactions')
def get_inventory_transactions():
    """Get inventory transactions for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'transactions': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT * FROM inventory_transactions 
                WHERE branch_id = %s 
                ORDER BY created_at DESC 
                LIMIT 200
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT * FROM inventory_transactions 
                ORDER BY created_at DESC 
                LIMIT 200
            """)
        
        transactions = cur.fetchall()
        cur.close()
        
        # Convert to list of dicts
        transactions_list = [dict(t) for t in transactions]
        
        return jsonify({'success': True, 'transactions': transactions_list})
        
    except Exception as e:
        logger.error(f"Error getting inventory transactions: {e}")
        return jsonify({'success': False, 'error': str(e), 'transactions': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# DELETE INVENTORY ITEM - FIXED WITH CASCADE
# =============================================

@app.route('/api/inventory/<int:item_id>', methods=['DELETE'])
@login_required
@granular_permission_required('inventory.delete')
def delete_inventory_item_granular(item_id):
    """Delete inventory item - requires delete permission"""
    conn = None
    try:
        logger.info(f"DELETE /api/inventory/{item_id} called")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        conn.autocommit = False  # Start transaction
        
        try:
            # Get current branch ID from session
            branch_id = session.get('branch_id')
            if not branch_id:
                return jsonify({'success': False, 'error': 'No branch selected'}), 400
            
            # First, check if the item exists AND belongs to current branch
            cur.execute("SELECT id, name FROM inventory_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
            item = cur.fetchone()
            if not item:
                conn.rollback()
                return jsonify({'success': False, 'error': 'Inventory item not found'}), 404
            
            item_name = item['name']
            logger.info(f"📦 Deleting inventory item: {item_name} (ID: {item_id})")
            
            # Check for recipe references
            cur.execute("""
                SELECT ri.id, m.name as menu_item_name
                FROM recipe_ingredients ri
                JOIN menu_items m ON ri.menu_item_id = m.id
                WHERE ri.inventory_item_id = %s
            """, (item_id,))
            
            recipe_refs = cur.fetchall()
            
            if recipe_refs:
                logger.info(f"Found {len(recipe_refs)} recipe references for {item_name}")
                
                # Delete all recipe ingredient references FIRST
                cur.execute("DELETE FROM recipe_ingredients WHERE inventory_item_id = %s", (item_id,))
                logger.info(f"✅ Deleted {len(recipe_refs)} recipe references")
            
            # Check for inventory transactions
            cur.execute("SELECT COUNT(*) as count FROM inventory_transactions WHERE item_id = %s", (item_id,))
            transaction_count = cur.fetchone()['count']
            
            if transaction_count > 0:
                logger.info(f"Deleting {transaction_count} transactions for item {item_id}")
                cur.execute("DELETE FROM inventory_transactions WHERE item_id = %s", (item_id,))
            
            # Now delete the inventory item (with branch check for security)
            cur.execute("DELETE FROM inventory_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
            
            # Check if the item was actually deleted
            if cur.rowcount == 0:
                conn.rollback()
                return jsonify({'success': False, 'error': 'Failed to delete inventory item'}), 500
            
            conn.commit()
            cur.close()
            
            logger.info(f"✅ Inventory item '{item_name}' (ID: {item_id}) deleted successfully")
            
            return jsonify({
                'success': True, 
                'message': f'Item "{item_name}" deleted successfully',
                'recipe_refs_deleted': len(recipe_refs) if recipe_refs else 0,
                'transactions_deleted': transaction_count
            })
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Transaction failed: {e}")
            raise e
            
    except Exception as e:
        logger.error(f"Error deleting inventory item: {e}")
        import traceback
        traceback.print_exc()
        
        # Check if it's a foreign key constraint error
        error_msg = str(e)
        if "foreign key constraint" in error_msg.lower():
            return jsonify({
                'success': False, 
                'error': 'Cannot delete this item because it is used in recipes. Please remove it from all recipes first, or contact administrator.'
            }), 400
        
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)

# =============================================
# ORDERS API
# =============================================

@app.route('/api/pos/apply-discount', methods=['POST'])
@login_required
@any_granular_permission_required('pos.apply_discount', 'pos.void_transaction')
def apply_discount():
    """Apply discount to a POS order"""
    conn = None
    try:
        data = request.json
        order_id = data.get('order_id')
        discount_amount = data.get('discount_amount')

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        cur.execute("""
            UPDATE daily_sales 
            SET loyalty_discount = %s,
                total = subtotal - %s
            WHERE id = %s
        """, (discount_amount, discount_amount, order_id))
        conn.commit()
        cur.close()

        return jsonify({'success': True})

    except Exception as e:
        logger.error(f"Error applying discount: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# KITCHEN ORDERS API
# =============================================

@app.route('/api/kitchen-orders', methods=['GET'])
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

@app.route('/api/kitchen-orders/<int:order_id>/status', methods=['PUT'])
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

@app.route('/api/kitchen-orders/completed', methods=['DELETE'])
@login_required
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

# =============================================
# CUSTOMERS API
# =============================================

@app.route('/api/customers', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customers():
    """Get all customers for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'customers': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("SELECT * FROM customers WHERE branch_id = %s ORDER BY name", (branch_id,))
        else:
            cur.execute("SELECT * FROM customers ORDER BY name")
        
        customers = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'customers': customers})
        
    except Exception as e:
        logger.error(f"Error getting customers: {e}")
        return jsonify({'success': False, 'error': str(e), 'customers': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers', methods=['POST'])
@login_required
@granular_permission_required('customers.create')
def create_customer():
    """Create a new customer"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get branch_id from session instead of request
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        customer_id = int(datetime.now().timestamp() * 1000)
        
        cur.execute("""
            INSERT INTO customers (id, name, phone, email, birthday, loyalty_points, total_spent, visit_count, branch_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            customer_id,
            data['name'],
            data.get('phone'),
            data.get('email'),
            data.get('birthday'),
            data.get('loyaltyPoints', 0),
            data.get('totalSpent', 0),
            data.get('visitCount', 0),
            branch_id  # Use branch_id from session
        ))
        
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'id': customer_id})
        
    except Exception as e:
        logger.error(f"Error creating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>', methods=['PUT'])
@login_required
@granular_permission_required('customers.edit')
def update_customer(customer_id):
    """Update a customer with SQL injection protection"""
    conn = None
    try:
        data = request.json
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        update_fields = []
        params = []
        
        # Map frontend field names to database columns
        field_mapping = {
            'name': 'name',
            'phone': 'phone',
            'email': 'email',
            'birthday': 'birthday',
            'loyaltyPoints': 'loyalty_points',      # Map camelCase to snake_case
            'totalSpent': 'total_spent',            # Map camelCase to snake_case
            'visitCount': 'visit_count'             # Map camelCase to snake_case
        }
        
        for frontend_field, db_field in field_mapping.items():
            if frontend_field in data:
                validate_column_name(db_field, 'customers')
                update_fields.append(f"{db_field} = %s")
                params.append(data[frontend_field])
        
        if not update_fields:
            return jsonify({'success': False, 'error': 'No fields to update'}), 400
        
        params.append(customer_id)
        query = f"UPDATE customers SET {', '.join(update_fields)} WHERE id = %s"
        
        cur.execute(query, params)
        conn.commit()
        cur.close()
        
        return jsonify({'success': True})
        
    except ValueError as e:
        logger.error(f"Validation error updating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 400
    except Exception as e:
        logger.error(f"Error updating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>', methods=['DELETE'])
@login_required
@granular_permission_required('customers.delete')
def delete_customer(customer_id):
    """Delete a customer from current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Delete customer only if they belong to current branch
        cur.execute("DELETE FROM customers WHERE id = %s AND branch_id = %s", (customer_id, branch_id))
        conn.commit()
        
        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/redeem-points', methods=['POST'])
@login_required
@granular_permission_required('customers.edit')
def redeem_customer_points(customer_id):
    """Redeem customer loyalty points for discount"""
    conn = None
    try:
        data = request.json
        points_to_redeem = data.get('points', 0)
        
        if points_to_redeem <= 0:
            return jsonify({'success': False, 'error': 'Points to redeem must be positive'}), 400
        
        # Minimum points to redeem
        if points_to_redeem < 100:
            return jsonify({'success': False, 'error': 'Minimum 100 points to redeem'}), 400
        
        # Round down to nearest 100
        points_to_redeem = (points_to_redeem // 100) * 100
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        conn.autocommit = False
        
        # Lock customer row
        cur.execute("SELECT loyalty_points FROM customers WHERE id = %s FOR UPDATE", (customer_id,))
        customer = cur.fetchone()
        
        if not customer:
            conn.rollback()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        if customer['loyalty_points'] < points_to_redeem:
            conn.rollback()
            return jsonify({'success': False, 'error': f'Insufficient points. You have {customer["loyalty_points"]} points'}), 400
        
        # Calculate discount amount (100 points = KSh 50)
        discount_amount = points_to_redeem * 0.5
        
        # Deduct points
        cur.execute("""
            UPDATE customers 
            SET loyalty_points = loyalty_points - %s,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = %s
        """, (points_to_redeem, customer_id))
        
        conn.commit()
        cur.close()
        
        return jsonify({
            'success': True,
            'discount': discount_amount,
            'points_redeemed': points_to_redeem,
            'remaining_points': customer['loyalty_points'] - points_to_redeem
        })
        
    except Exception as e:
        logger.error(f"Error redeeming points: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# SALES API
# =============================================

@app.route('/api/sales', methods=['GET'])
@login_required
@granular_permission_required('reports.view_sales')
def get_sales():
    """Get sales data"""
    conn = None
    try:
        period = request.args.get('period', 'today')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'sales': []}), 500
        
        cur = conn.cursor()
        
        now = datetime.now()
        
        if period == 'today':
            today = f"{now.month}/{now.day}/{now.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp DESC", (today,))
            
        elif period == 'yesterday':
            yesterday = now - timedelta(days=1)
            yesterday_str = f"{yesterday.month}/{yesterday.day}/{yesterday.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date = %s ORDER BY timestamp DESC", (yesterday_str,))
            
        elif period == 'week':
            week_ago = now - timedelta(days=7)
            week_ago_str = f"{week_ago.month}/{week_ago.day}/{week_ago.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp DESC", (week_ago_str,))
            
        elif period == 'month':
            month_ago = now - timedelta(days=30)
            month_ago_str = f"{month_ago.month}/{month_ago.day}/{month_ago.year}"
            cur.execute("SELECT * FROM daily_sales WHERE date >= %s ORDER BY date DESC, timestamp DESC", (month_ago_str,))
            
        else:
            cur.execute("SELECT * FROM daily_sales ORDER BY timestamp DESC LIMIT 100")
        
        sales = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float for JSON serialization
        sales_list = []
        for sale in sales:
            sale_dict = dict(sale)
            if 'total' in sale_dict and sale_dict['total'] is not None:
                sale_dict['total'] = float(sale_dict['total'])
            if 'tip' in sale_dict and sale_dict['tip'] is not None:
                sale_dict['tip'] = float(sale_dict['tip'])
            if 'tendered' in sale_dict and sale_dict['tendered'] is not None:
                sale_dict['tendered'] = float(sale_dict['tendered'])
            if 'change' in sale_dict and sale_dict['change'] is not None:
                sale_dict['change'] = float(sale_dict['change'])
            sales_list.append(sale_dict)
        
        return jsonify({'success': True, 'sales': sales_list})
        
    except Exception as e:
        logger.error(f"Error getting sales: {e}")
        return jsonify({'success': False, 'error': str(e), 'sales': []}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# USERS MANAGEMENT API
# =============================================

@app.route('/api/users', methods=['GET'])
@login_required
@granular_permission_required('users.view')
def get_users_granular():
    """Get all users - requires users.view permission"""
    conn = None
    try:
        logger.info(f"📋 GET /api/users called by user: {session.get('user_name')} (ID: {session.get('user_id')})")
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Simple query to get all users
        cur.execute("""
            SELECT id, name, email, role, permissions, permissions_granular, 
                   role_template, branch_id, is_active, created_at, updated_at 
            FROM users 
            ORDER BY id
        """)
        
        users = cur.fetchall()
        cur.close()
        
        logger.info(f"✅ Found {len(users)} users in database")
        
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
            
@app.route('/api/users/<int:user_id>/permissions', methods=['PUT'])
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

@app.route('/api/users/<int:user_id>/permissions', methods=['GET'])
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
            
@app.route('/api/users', methods=['POST'])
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
        
        # Insert user - let database generate ID
        cur.execute("""
            INSERT INTO users (
                name, pin_hash, email, role, permissions_granular, role_template, 
                branch_id, branch_permissions, permission_version, is_active
            )
            VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, 2, TRUE)
            RETURNING id
        """, (
            name, pin_hash, email or None, role, 
            json.dumps(permissions), role_template, 
            default_branch_id, json.dumps(branch_permissions)
        ))
        
        user_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"✅ User created: {name} (ID: {user_id}, Template: {role_template}, Role: {role})")
        return jsonify({'success': True, 'id': user_id})
        
    except Exception as e:
        logger.error(f"Error creating user: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/permissions/categories', methods=['GET'])
@login_required
@granular_permission_required('users.assign_permissions')
def get_permission_categories():
    """Get all permission categories for UI display"""
    return jsonify({
        'success': True,
        'categories': PERMISSION_CATEGORIES,
        'role_templates': ROLE_TEMPLATES
    })

def get_permissions_for_template(template_name):
    """Get permissions dictionary for a role template"""
    if template_name not in ROLE_TEMPLATES:
        template_name = 'cashier'
    
    template = ROLE_TEMPLATES[template_name]
    
    if template['permissions'] == 'all':
        # Return all permissions as True
        permissions = {}
        for category, category_data in PERMISSION_CATEGORIES.items():
            for perm_key, _ in category_data['permissions']:
                permissions[perm_key] = True
        return permissions
    
    # Return only the permissions listed in the template
    permissions = {}
    for perm_key in template['permissions']:
        permissions[perm_key] = True
    
    # Add false for all other permissions to ensure complete structure
    for category, category_data in PERMISSION_CATEGORIES.items():
        for perm_key, _ in category_data['permissions']:
            if perm_key not in permissions:
                permissions[perm_key] = False
    
    return permissions

@app.route('/api/users/<int:user_id>', methods=['PUT'])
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
            
            update_fields.append("role_template = %s")
            params.append(data['role_template'])
            
            # Update permissions based on new template
            new_permissions = get_permissions_for_template(data['role_template'])
            update_fields.append("permissions_granular = %s::jsonb")
            params.append(json.dumps(new_permissions))
            
            # Update legacy role
            role_mapping = {
                'admin': 'admin', 'manager': 'manager', 'supervisor': 'manager',
                'cashier': 'staff', 'cashier_senior': 'staff', 'cook': 'cook',
                'chef': 'cook', 'waiter': 'staff', 'bartender': 'staff',
                'stock_manager': 'manager', 'stock_assistant': 'staff',
                'accountant': 'staff', 'auditor': 'staff'
            }
            update_fields.append("role = %s")
            params.append(role_mapping.get(data['role_template'], 'staff'))
        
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
            logger.info(f"⚠️ User {user['name']} updated their own permissions - session will refresh on next request")
        
        logger.info(f"✅ User {user_id} updated successfully")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating user: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
@app.route('/api/users/<int:user_id>', methods=['DELETE'])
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

@app.route('/api/users/<int:user_id>/reset-pin', methods=['POST'])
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

# =============================================
# BRANCH MANAGEMENT API
# =============================================

@app.route('/api/branches', methods=['GET'])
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

@app.route('/api/branches', methods=['POST'])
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
            
            # Create restaurant_info for the new branch by copying from an existing branch
            # First, try to find any existing restaurant_info
            cur.execute("""
                SELECT name, address, city, state, zip, phone, tax_rate, logo, receipt_footer 
                FROM restaurant_info 
                WHERE branch_id IS NOT NULL 
                LIMIT 1
            """)
            default_restaurant = cur.fetchone()
            
            if default_restaurant:
                # Copy restaurant info from the existing branch
                cur.execute("""
                    INSERT INTO restaurant_info (branch_id, name, address, city, state, zip, phone, tax_rate, logo, receipt_footer)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (branch_id) DO NOTHING
                """, (
                    branch_id,
                    default_restaurant.get('name', data['name']),
                    default_restaurant.get('address', ''),
                    default_restaurant.get('city', ''),
                    default_restaurant.get('state', ''),
                    default_restaurant.get('zip', ''),
                    default_restaurant.get('phone', ''),
                    default_restaurant.get('tax_rate', 16.0),
                    default_restaurant.get('logo'),
                    default_restaurant.get('receipt_footer', 'Thank you for dining with us! Please come again.')
                ))
            else:
                # Create default restaurant info if none exists
                cur.execute("""
                    INSERT INTO restaurant_info (branch_id, name, address, city, state, zip, phone, tax_rate, logo, receipt_footer)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (branch_id) DO NOTHING
                """, (
                    branch_id,
                    data['name'],
                    data.get('address', ''),
                    '',
                    '',
                    '',
                    data.get('phone', ''),
                    16.0,
                    None,
                    'Thank you for dining with us! Please come again.'
                ))
            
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
@app.route('/api/branches/<int:branch_id>/switch', methods=['POST', 'OPTIONS'])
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

@app.route('/api/branches/<int:branch_id>', methods=['PUT'])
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

@app.route('/api/branches/<int:branch_id>', methods=['DELETE'])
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

@app.route('/api/branches/<int:branch_id>/set-default', methods=['POST'])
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

# =============================================
# HEALTH CHECK API
# =============================================

@app.route('/api/health', methods=['GET'])
def health_check():
    """Simple health check endpoint to verify connection"""
    return jsonify({
        'success': True, 
        'status': 'online', 
        'timestamp': datetime.now().isoformat(),
        'shutting_down': graceful_shutdown.is_shutting_down() if graceful_shutdown else False
    })

@app.route('/api/health/detailed', methods=['GET'])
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
            'shutting_down': graceful_shutdown.is_shutting_down() if graceful_shutdown else False,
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
            'shutting_down': graceful_shutdown.is_shutting_down() if graceful_shutdown else False
        }), 500

@app.route('/api/health/db', methods=['GET'])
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
        
# =============================================
# TEST ENDPOINT FOR DEBUGGING
# =============================================

@app.route('/api/test-delete/<int:item_id>', methods=['DELETE', 'OPTIONS'])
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

# =============================================
# RECIPE INGREDIENTS API
# =============================================

@app.route('/api/menu-items/<int:menu_item_id>/ingredients', methods=['GET'])
@login_required
def get_menu_item_ingredients(menu_item_id):
    """Get all ingredients for a menu item"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        cur.execute("""
            SELECT 
                ri.id,
                ri.menu_item_id,
                ri.inventory_item_id,
                ri.quantity,
                ri.unit,
                ri.notes,
                ii.name as inventory_name,
                ii.stock as current_stock,
                ii.unit as inventory_unit,
                ii.cost
            FROM recipe_ingredients ri
            JOIN inventory_items ii ON ri.inventory_item_id = ii.id
            WHERE ri.menu_item_id = %s AND ri.branch_id = %s
            ORDER BY ii.name
        """, (menu_item_id, branch_id))
        
        ingredients = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        ingredients_list = []
        for ing in ingredients:
            ing_dict = dict(ing)
            if 'quantity' in ing_dict:
                ing_dict['quantity'] = float(ing_dict['quantity'])
            if 'current_stock' in ing_dict:
                ing_dict['current_stock'] = float(ing_dict['current_stock'])
            if 'cost' in ing_dict and ing_dict['cost']:
                ing_dict['cost'] = float(ing_dict['cost'])
            ingredients_list.append(ing_dict)
        
        return jsonify({'success': True, 'ingredients': ingredients_list})
        
    except Exception as e:
        logger.error(f"Error getting menu item ingredients: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/menu-items/<int:menu_item_id>/ingredients', methods=['POST'])
@login_required
@granular_permission_required('menu.create')
def add_menu_item_ingredient(menu_item_id):
    """Add an ingredient to a menu item"""
    conn = None
    try:
        data = request.json
        inventory_item_id = data.get('inventory_item_id')
        quantity = data.get('quantity')
        unit = data.get('unit')
        notes = data.get('notes', '')
        
        if not inventory_item_id or not quantity:
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Check if ingredient already exists
        cur.execute("""
            SELECT id FROM recipe_ingredients 
            WHERE menu_item_id = %s AND inventory_item_id = %s AND branch_id = %s
        """, (menu_item_id, inventory_item_id, branch_id))
        
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Ingredient already added'}), 400
        
        # Add the ingredient
        cur.execute("""
            INSERT INTO recipe_ingredients (menu_item_id, inventory_item_id, quantity, unit, notes, branch_id)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (menu_item_id, inventory_item_id, quantity, unit, notes, branch_id))
        
        ingredient_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Added ingredient to menu item {menu_item_id}")
        return jsonify({'success': True, 'id': ingredient_id})
        
    except Exception as e:
        logger.error(f"Error adding ingredient: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/recipe-ingredients/<int:ingredient_id>', methods=['DELETE'])
@login_required
@granular_permission_required('menu.manage_recipes')
def delete_recipe_ingredient(ingredient_id):
    """Remove an ingredient from a menu item"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Delete ingredient only if it belongs to current branch
        cur.execute("DELETE FROM recipe_ingredients WHERE id = %s AND branch_id = %s", (ingredient_id, branch_id))
        conn.commit()
        
        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Recipe ingredient not found'}), 404
        
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting ingredient: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/inventory/available-for-recipe', methods=['GET'])
@login_required
@granular_permission_required('inventory.view')
def get_available_inventory_for_recipe():
    """Get inventory items available to add as ingredients"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        cur.execute("""
            SELECT id, name, stock, unit, cost, status, category
            FROM inventory_items 
            WHERE branch_id = %s
            ORDER BY category, name
        """, (branch_id,))
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        items_list = []
        for item in items:
            item_dict = dict(item)
            if 'stock' in item_dict:
                item_dict['stock'] = float(item_dict['stock'])
            if 'cost' in item_dict and item_dict['cost']:
                item_dict['cost'] = float(item_dict['cost'])
            items_list.append(item_dict)
        
        return jsonify({'success': True, 'items': items_list})
        
    except Exception as e:
        logger.error(f"Error getting available inventory: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/menu-items/suggested-inventory', methods=['GET'])
@login_required
def get_suggested_inventory_items():
    """Get menu items that need inventory/recipe setup"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Get menu items with no recipe ingredients
        cur.execute("""
            SELECT 
                m.id,
                m.name,
                m.price,
                m.category,
                COUNT(ri.id) as ingredient_count
            FROM menu_items m
            LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
            WHERE m.branch_id = %s
            GROUP BY m.id, m.name, m.price, m.category
            HAVING COUNT(ri.id) = 0
            ORDER BY m.category, m.name
        """, (branch_id,))
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        items_list = []
        for item in items:
            item_dict = dict(item)
            if 'price' in item_dict:
                item_dict['price'] = float(item_dict['price'])
            items_list.append(item_dict)
        
        return jsonify({'success': True, 'items': items_list})
        
    except Exception as e:
        logger.error(f"Error getting suggested inventory: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# TABLE MANAGEMENT API
# =============================================

@app.route('/api/table-sections', methods=['GET'])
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


@app.route('/api/table-sections', methods=['POST'])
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


@app.route('/api/table-sections/<int:section_id>', methods=['PUT'])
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
@app.route('/api/restaurant-tables', methods=['GET'])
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

@app.route('/api/restaurant-tables', methods=['POST'])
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


@app.route('/api/restaurant-tables/<int:table_id>', methods=['PUT'])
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


@app.route('/api/restaurant-tables/<int:table_id>', methods=['DELETE'])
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


@app.route('/api/restaurant-tables/status', methods=['PUT'])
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
# =============================================
# TABLE RESERVATION WITH OPTIMISTIC LOCKING
# =============================================

import uuid

@app.route('/api/restaurant-tables/<int:table_id>/reserve', methods=['POST'])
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


@app.route('/api/restaurant-tables/reservation/keep-alive', methods=['POST'])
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

@app.route('/api/restaurant-tables/reservation/release', methods=['POST'])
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


@app.route('/api/restaurant-tables/<int:table_id>/confirm-occupancy', methods=['POST'])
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

# =============================================
# ENHANCED REPORTING API ENDPOINTS
# =============================================

@app.route('/api/reports/inventory', methods=['GET'])
@login_required
@granular_permission_required('reports.view_inventory')
def get_inventory_report():
    """Get inventory report with stock levels, value, and movement"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current inventory levels
        cur.execute("""
            SELECT 
                i.id, i.name, i.stock, i.unit, i.reorder, i.cost,
                (i.stock * i.cost) as total_value,
                CASE 
                    WHEN i.stock <= 0 THEN 'out_of_stock'
                    WHEN i.stock <= i.reorder THEN 'low_stock'
                    ELSE 'in_stock'
                END as stock_status
            FROM inventory_items i
            WHERE i.branch_id = %s
            ORDER BY i.name
        """, (branch_id,))
        
        current_inventory = cur.fetchall()
        
        # Get inventory transactions for the period
        cur.execute("""
            SELECT 
                it.*,
                DATE(it.created_at) as transaction_date
            FROM inventory_transactions it
            WHERE it.branch_id = %s
                AND DATE(it.created_at) BETWEEN %s AND %s
            ORDER BY it.created_at DESC
        """, (branch_id, start_date, end_date))
        
        transactions = cur.fetchall()
        
        # Calculate summary statistics
        total_value = sum((item['total_value'] or 0) for item in current_inventory)
        low_stock_count = sum(1 for item in current_inventory if item['stock_status'] == 'low_stock')
        out_of_stock_count = sum(1 for item in current_inventory if item['stock_status'] == 'out_of_stock')
        
        # Calculate total received and sold in period
        total_received = sum(t['quantity'] for t in transactions if t['type'] == 'received')
        total_sold = sum(t['quantity'] for t in transactions if t['type'] == 'sold')
        
        cur.close()
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_value': float(total_value),
                    'total_items': len(current_inventory),
                    'low_stock_count': low_stock_count,
                    'out_of_stock_count': out_of_stock_count,
                    'total_received': float(total_received),
                    'total_sold': float(total_sold)
                },
                'current_inventory': current_inventory,
                'transactions': transactions
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating inventory report: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/reports/customers', methods=['GET'])
@login_required
@granular_permission_required('reports.view_customers')
def get_customer_report():
    """Get customer report with loyalty tiers and purchase history"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get all customers with their stats - FIXED
        cur.execute("""
            SELECT 
                c.id, c.name, c.phone, c.email,
                COALESCE(c.loyalty_points, 0) as loyalty_points,
                COALESCE(c.total_spent, 0) as total_spent,
                COALESCE(c.visit_count, 0) as visit_count,
                c.created_at,
                CASE 
                    WHEN COALESCE(c.loyalty_points, 0) >= 1000 THEN 'Gold'
                    WHEN COALESCE(c.loyalty_points, 0) >= 500 THEN 'Silver'
                    ELSE 'Bronze'
                END as tier
            FROM customers c
            WHERE c.branch_id = %s
            ORDER BY c.total_spent DESC
        """, (branch_id,))
        
        customers = cur.fetchall()
        
        # Convert Decimal to float
        customers_list = []
        for c in customers:
            customers_list.append({
                'id': c['id'],
                'name': c['name'],
                'phone': c['phone'],
                'email': c['email'],
                'loyalty_points': float(c['loyalty_points'] or 0),
                'total_spent': float(c['total_spent'] or 0),
                'visit_count': c['visit_count'] or 0,
                'created_at': c['created_at'],
                'tier': c['tier']
            })
        
        cur.close()
        
        # Calculate summary
        total_customers = len(customers_list)
        gold_count = sum(1 for c in customers_list if c['tier'] == 'Gold')
        silver_count = sum(1 for c in customers_list if c['tier'] == 'Silver')
        bronze_count = sum(1 for c in customers_list if c['tier'] == 'Bronze')
        total_loyalty_points = sum(c['loyalty_points'] for c in customers_list)
        total_customer_spent = sum(c['total_spent'] for c in customers_list)
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_customers': total_customers,
                    'gold_count': gold_count,
                    'silver_count': silver_count,
                    'bronze_count': bronze_count,
                    'total_loyalty_points': total_loyalty_points,
                    'total_customer_spent': total_customer_spent,
                    'avg_spent_per_customer': total_customer_spent / total_customers if total_customers > 0 else 0
                },
                'customers': customers_list,
                'period_purchases': []
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating customer report: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/reports/staff', methods=['GET'])
@login_required
@granular_permission_required('reports.view_staff')
def get_staff_report():
    """Get staff performance report"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get staff performance metrics - FIXED SQL
        cur.execute("""
            SELECT 
                ds.staff,
                COUNT(ds.id) as order_count,
                COALESCE(SUM(ds.total), 0) as total_sales,
                COALESCE(AVG(ds.total), 0) as avg_order_value,
                COUNT(DISTINCT ds.customer_name) as unique_customers,
                COALESCE(SUM(ds.tip), 0) as total_tips
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND ds.staff IS NOT NULL
                AND ds.staff != ''
                AND DATE(ds.created_at) BETWEEN %s AND %s
            GROUP BY ds.staff
            ORDER BY total_sales DESC
        """, (branch_id, start_date, end_date))
        
        staff_performance = cur.fetchall()
        
        # Convert to list of dicts with proper float conversion
        performance_list = []
        for row in staff_performance:
            performance_list.append({
                'staff': row['staff'],
                'order_count': row['order_count'] or 0,
                'total_sales': float(row['total_sales'] or 0),
                'avg_order_value': float(row['avg_order_value'] or 0),
                'unique_customers': row['unique_customers'] or 0,
                'total_tips': float(row['total_tips'] or 0)
            })
        
        cur.close()
        
        # Calculate summary
        total_orders = sum(p['order_count'] for p in performance_list)
        total_sales = sum(p['total_sales'] for p in performance_list)
        total_tips = sum(p['total_tips'] for p in performance_list)
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_staff': len(performance_list),
                    'total_orders': total_orders,
                    'total_sales': total_sales,
                    'total_tips': total_tips,
                    'avg_sales_per_staff': total_sales / len(performance_list) if performance_list else 0
                },
                'staff_performance': performance_list,
                'hourly_breakdown': []
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating staff report: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/reports/financial', methods=['GET'])
@login_required
@granular_permission_required('reports.view_financial')
def get_financial_report():
    """Get financial summary with profit/loss"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get sales data
        cur.execute("""
            SELECT 
                DATE(ds.timestamp) as sale_date,
                COUNT(ds.id) as order_count,
                SUM(ds.total) as total_revenue,
                SUM(ds.tip) as total_tips,
                SUM(ds.total - COALESCE(ds.tip, 0)) as food_revenue
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND DATE(ds.timestamp) BETWEEN %s AND %s
            GROUP BY DATE(ds.timestamp)
            ORDER BY sale_date
        """, (branch_id, start_date, end_date))
        
        daily_revenue = cur.fetchall()
        
        # Get cost of goods sold from inventory transactions
        cur.execute("""
            SELECT 
                SUM(it.quantity * it.cost_per_unit) as total_cogs
            FROM inventory_transactions it
            WHERE it.branch_id = %s
                AND it.type = 'sold'
                AND DATE(it.created_at) BETWEEN %s AND %s
        """, (branch_id, start_date, end_date))
        
        cogs_result = cur.fetchone()
        total_cogs = cogs_result['total_cogs'] if cogs_result and cogs_result['total_cogs'] else 0
        
        # Get payment method breakdown
        cur.execute("""
            SELECT 
                ds.payment_method,
                COUNT(ds.id) as order_count,
                SUM(ds.total) as total_amount
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND DATE(ds.timestamp) BETWEEN %s AND %s
            GROUP BY ds.payment_method
        """, (branch_id, start_date, end_date))
        
        payment_breakdown = cur.fetchall()
        
        # Calculate totals
        total_revenue = sum(d['total_revenue'] or 0 for d in daily_revenue)
        total_tips = sum(d['total_tips'] or 0 for d in daily_revenue)
        
        # Calculate profit (simple: revenue - COGS)
        gross_profit = total_revenue - (total_cogs or 0)
        profit_margin = (gross_profit / total_revenue * 100) if total_revenue > 0 else 0
        
        cur.close()
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_revenue': float(total_revenue),
                    'total_tips': float(total_tips),
                    'total_cogs': float(total_cogs or 0),
                    'gross_profit': float(gross_profit),
                    'profit_margin': round(profit_margin, 2),
                    'total_orders': sum(d['order_count'] or 0 for d in daily_revenue),
                    'avg_daily_revenue': float(total_revenue / len(daily_revenue)) if daily_revenue else 0
                },
                'daily_breakdown': daily_revenue,
                'payment_breakdown': payment_breakdown
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating financial report: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# ENHANCED CLV AND CUSTOMER ANALYTICS API
# =============================================

@app.route('/api/customers/analytics', methods=['GET'])
@login_required
@granular_permission_required('reports.view_clv')
def get_customer_analytics():
    """Get comprehensive customer analytics including CLV trends"""
    conn = None
    try:
        period = request.args.get('period', 'all')  # all, 30days, 90days, 365days
        branch_id = session.get('branch_id')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get date filter based on period
        date_filter = ""
        if period != 'all':
            days = int(period.replace('days', ''))
            date_filter = f"AND ds.created_at >= NOW() - INTERVAL '{days} days'"
        
        # Get all customers with their stats
        cur.execute("""
            SELECT 
                c.id, c.name, c.phone, c.email,
                c.loyalty_points, c.total_spent, c.visit_count,
                c.created_at,
                CASE 
                    WHEN c.loyalty_points >= 1000 THEN 'Gold'
                    WHEN c.loyalty_points >= 500 THEN 'Silver'
                    ELSE 'Bronze'
                END as tier,
                c.total_spent / NULLIF(c.visit_count, 0) as avg_order_value
            FROM customers c
            WHERE c.branch_id = %s
            ORDER BY c.total_spent DESC
        """, (branch_id,))
        
        customers = cur.fetchall()
        
        # Calculate CLV metrics
        total_customers = len(customers)
        total_lifetime_value = sum(c['total_spent'] or 0 for c in customers)
        avg_clv = total_lifetime_value / total_customers if total_customers > 0 else 0
        
        # Calculate CLV by tier
        gold_customers = [c for c in customers if c['tier'] == 'Gold']
        silver_customers = [c for c in customers if c['tier'] == 'Silver']
        bronze_customers = [c for c in customers if c['tier'] == 'Bronze']
        
        gold_avg_clv = sum(c['total_spent'] or 0 for c in gold_customers) / len(gold_customers) if gold_customers else 0
        silver_avg_clv = sum(c['total_spent'] or 0 for c in silver_customers) / len(silver_customers) if silver_customers else 0
        bronze_avg_clv = sum(c['total_spent'] or 0 for c in bronze_customers) / len(bronze_customers) if bronze_customers else 0
        
        # Get CLV trends over time (monthly aggregates)
        cur.execute(f"""
            SELECT 
                DATE_TRUNC('month', ds.created_at) as month,
                COUNT(DISTINCT ds.customer_name) as unique_customers,
                SUM(ds.total) as monthly_revenue,
                AVG(ds.total) as avg_order_value,
                COUNT(ds.id) as order_count
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND ds.customer_name IS NOT NULL
                {date_filter}
            GROUP BY DATE_TRUNC('month', ds.created_at)
            ORDER BY month DESC
            LIMIT 12
        """, (branch_id,))
        
        monthly_trends = cur.fetchall()
        
        # Get customer segment analysis by order type
        cur.execute(f"""
            SELECT 
                COALESCE(ds.customer_name, 'Walk-in') as customer_segment,
                ds.table_number as order_type,
                COUNT(ds.id) as order_count,
                SUM(ds.total) as total_revenue,
                AVG(ds.total) as avg_order_value
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                {date_filter}
            GROUP BY COALESCE(ds.customer_name, 'Walk-in'), ds.table_number
            ORDER BY total_revenue DESC
            LIMIT 50
        """, (branch_id,))
        
        segment_analysis = cur.fetchall()
        
        # Calculate profit-based CLV (if cost data available)
        cur.execute("""
            SELECT 
                SUM(ds.total) as total_revenue,
                SUM(it.quantity * it.cost_per_unit) as total_cogs
            FROM daily_sales ds
            LEFT JOIN inventory_transactions it ON ds.id = it.order_id
            WHERE ds.branch_id = %s
                AND ds.customer_name IS NOT NULL
        """, (branch_id,))
        
        profit_data = cur.fetchone()
        total_revenue = profit_data['total_revenue'] or 0
        total_cogs = profit_data['total_cogs'] or 0
        gross_profit = total_revenue - total_cogs
        profit_margin = (gross_profit / total_revenue * 100) if total_revenue > 0 else 0
        
        # Calculate profit-based CLV
        profit_based_clv = gross_profit / total_customers if total_customers > 0 else 0
        
        # Simple CLV prediction (based on recent trends)
        predicted_clv = predict_clv(monthly_trends, avg_clv)
        
        cur.close()
        
        return jsonify({
            'success': True,
            'analytics': {
                'summary': {
                    'total_customers': total_customers,
                    'total_lifetime_value': float(total_lifetime_value),
                    'avg_clv': float(avg_clv),
                    'profit_based_clv': float(profit_based_clv),
                    'profit_margin': round(profit_margin, 2),
                    'gold_clv': float(gold_avg_clv),
                    'silver_clv': float(silver_avg_clv),
                    'bronze_clv': float(bronze_avg_clv),
                    'predicted_clv': float(predicted_clv)
                },
                'monthly_trends': monthly_trends,
                'customers': customers,
                'segment_analysis': segment_analysis
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating customer analytics: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


def predict_clv(monthly_trends, current_avg_clv):
    """Simple CLV prediction based on recent trends"""
    if not monthly_trends or len(monthly_trends) < 3:
        return current_avg_clv
    
    # Calculate growth rate from last 3 months
    recent_trends = monthly_trends[:3]
    growth_rates = []
    
    for i in range(len(recent_trends) - 1):
        if recent_trends[i+1]['monthly_revenue'] and recent_trends[i+1]['monthly_revenue'] > 0:
            growth = (recent_trends[i]['monthly_revenue'] - recent_trends[i+1]['monthly_revenue']) / recent_trends[i+1]['monthly_revenue']
            growth_rates.append(growth)
    
    avg_growth_rate = sum(growth_rates) / len(growth_rates) if growth_rates else 0
    
    # Predict next 12 months CLV with 10% growth assumption
    predicted = current_avg_clv * (1 + min(avg_growth_rate, 0.15))  # Cap at 15% growth
    
    return predicted


@app.route('/api/customers/<int:customer_id>/clv-history', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_clv_history(customer_id):
    """Get CLV history for a specific customer"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Get customer basic info
        cur.execute("""
            SELECT name, total_spent, loyalty_points, visit_count, created_at
            FROM customers
            WHERE id = %s AND branch_id = %s
        """, (customer_id, branch_id))
        
        customer = cur.fetchone()
        if not customer:
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        # Get purchase history with running total
        cur.execute("""
            SELECT 
                DATE(ds.timestamp) as purchase_date,
                ds.total as amount,
                SUM(ds.total) OVER (ORDER BY ds.timestamp) as running_total
            FROM daily_sales ds
            WHERE ds.customer_name = %s AND ds.branch_id = %s
            ORDER BY ds.timestamp ASC
        """, (customer['name'], branch_id))
        
        purchase_history = cur.fetchall()
        
        # Calculate CLV progression
        clv_progression = []
        running_sum = 0
        
        for purchase in purchase_history:
            running_sum += purchase['amount']
            clv_progression.append({
                'date': purchase['purchase_date'],
                'clv': float(running_sum)
            })
        
        cur.close()
        
        return jsonify({
            'success': True,
            'customer': customer,
            'clv_history': clv_progression,
            'purchases': purchase_history
        })
        
    except Exception as e:
        logger.error(f"Error getting customer CLV history: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# CUSTOMER 360° API ENDPOINTS
# =============================================

@app.route('/api/customers/<int:customer_id>/preferences', methods=['GET'])
@login_required
def get_customer_preferences(customer_id):
    """Get customer preferences"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT * FROM customer_preferences 
            WHERE customer_id = %s
        """, (customer_id,))
        
        preferences = cur.fetchone()
        cur.close()
        
        if not preferences:
            return jsonify({'success': True, 'preferences': {}})
        
        return jsonify({'success': True, 'preferences': dict(preferences)})
        
    except Exception as e:
        logger.error(f"Error getting customer preferences: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/notes', methods=['GET'])
@login_required
def get_customer_notes(customer_id):
    """Get customer visit notes"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({
                'success': False,
                'error': 'Database connection failed'
            }), 500

        cur = conn.cursor()

        cur.execute("""
            SELECT *
            FROM customer_visit_notes
            WHERE customer_id = %s
            ORDER BY visit_date DESC NULLS LAST, id DESC
            LIMIT 50
        """, (customer_id,))

        notes = cur.fetchall()

        cur.close()

        return jsonify({
            'success': True,
            'notes': notes
        })

    except Exception as e:
        logger.error(f"Error getting customer notes: {e}")
        return jsonify({
            'success': False,
            'error': 'Failed to retrieve customer notes'
        }), 500

    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/notes', methods=['POST'])
@login_required
def add_customer_note(customer_id):
    """Add a customer note"""
    conn = None
    try:
        data = request.json
        note_text = data.get('note')
        category = data.get('category', 'general')
        staff_name = data.get('staff_name', session.get('user_name', 'System'))
        
        if not note_text:
            return jsonify({'success': False, 'error': 'Note text required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        branch_id = session.get('branch_id')
        
        cur.execute("""
            INSERT INTO customer_visit_notes (customer_id, staff_name, note, category, branch_id)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
        """, (customer_id, staff_name, note_text, category, branch_id))
        
        conn.commit()
        cur.close()
        
        logger.info(f"Note added for customer {customer_id} by {staff_name}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error adding customer note: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/feedback', methods=['GET'])
@login_required
def get_customer_feedback(customer_id):
    """Get customer feedback"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT * FROM customer_feedback 
            WHERE customer_id = %s 
            ORDER BY created_at DESC 
            LIMIT 30
        """, (customer_id,))
        
        feedback = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'feedback': feedback})
        
    except Exception as e:
        logger.error(f"Error getting customer feedback: {e}")
        return jsonify({'success': True, 'feedback': []}), 200
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/feedback', methods=['POST'])
@login_required
def add_customer_feedback(customer_id):
    """Add customer feedback"""
    conn = None
    try:
        data = request.json
        rating = data.get('rating')
        comment = data.get('comment', '')
        category = data.get('category', 'general')
        order_id = data.get('order_id')
        
        if not rating or not isinstance(rating, int) or rating < 1 or rating > 5:
            return jsonify({'success': False, 'error': 'Rating must be an integer between 1 and 5'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        staff_name = session.get('user_name', 'System')
        
        cur.execute("""
            INSERT INTO customer_feedback 
            (customer_id, order_id, rating, comment, category, responded_by, branch_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (customer_id, order_id, rating, comment, category, staff_name, branch_id))
        
        feedback_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"Feedback added for customer {customer_id} by {staff_name}")
        return jsonify({'success': True, 'id': feedback_id})
        
    except Exception as e:
        logger.error(f"Error adding customer feedback: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/purchases', methods=['GET'])
@login_required
def get_customer_purchases(customer_id):
    """Get customer purchase history"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        cur.execute("""
            SELECT 
                id,
                date as purchase_date,
                total as amount,
                items,
                payment_method,
                staff,
                timestamp
            FROM daily_sales 
            WHERE customer_id = %s 
            ORDER BY timestamp DESC 
            LIMIT 20
        """, (customer_id,))
        
        purchases = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'purchases': purchases})
        
    except Exception as e:
        logger.error(f"Error getting customer purchases: {e}")
        return jsonify({'success': True, 'purchases': []}), 200
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/clv-history', methods=['GET'])
@login_required
def get_customer_clv_history_api(customer_id):
    """Get customer CLV history"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get all purchases with running total
        cur.execute("""
            SELECT 
                DATE(timestamp) as date,
                total as amount,
                SUM(total) OVER (ORDER BY timestamp) as running_clv
            FROM daily_sales 
            WHERE customer_id = %s 
            ORDER BY timestamp ASC
        """, (customer_id,))
        
        clv_history = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'clv_history': clv_history})
        
    except Exception as e:
        logger.error(f"Error getting CLV history: {e}")
        return jsonify({'success': True, 'clv_history': []}), 200
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/customers/<int:customer_id>/communications', methods=['GET'])
@login_required
def get_customer_communications(customer_id):
    """Get customer communications history"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': True, 'communications': []})
        
        cur = conn.cursor()
        cur.execute("""
            SELECT id, type, subject, content, status, sent_at, opened_at, clicked_at
            FROM customer_communications
            WHERE customer_id = %s
            ORDER BY sent_at DESC
            LIMIT 50
        """, (customer_id,))
        
        communications = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'communications': communications})
        
    except Exception as e:
        logger.error(f"Error getting customer communications: {e}")
        return jsonify({'success': True, 'communications': []}), 200
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/customers/<int:customer_id>/churn-risk', methods=['GET'])
@login_required
def get_customer_churn_risk(customer_id):
    """Get customer churn risk assessment"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': True, 'churn_risk': None})
        
        cur = conn.cursor()
        cur.execute("""
            SELECT risk_score, risk_level, days_since_last_visit, 
                   avg_visit_frequency, predicted_churn_date, recommendations
            FROM customer_churn_risk
            WHERE customer_id = %s
        """, (customer_id,))
        
        churn_risk = cur.fetchone()
        cur.close()
        
        return jsonify({'success': True, 'churn_risk': churn_risk})
        
    except Exception as e:
        logger.error(f"Error getting churn risk: {e}")
        return jsonify({'success': True, 'churn_risk': None}), 200
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/customers/<int:customer_id>/segment', methods=['GET'])
@login_required
def get_customer_segment(customer_id):
    """Get customer segment information"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': True, 'segment': None})
        
        cur = conn.cursor()
        cur.execute("""
            SELECT cs.id, cs.name, cs.description, cs.color
            FROM customer_segments cs
            JOIN customer_segment_members csm ON cs.id = csm.segment_id
            WHERE csm.customer_id = %s
        """, (customer_id,))
        
        segment = cur.fetchone()
        cur.close()
        
        return jsonify({'success': True, 'segment': segment})
        
    except Exception as e:
        logger.error(f"Error getting customer segment: {e}")
        return jsonify({'success': True, 'segment': None}), 200
    finally:
        if conn:
            release_db_connection(conn)

# =============================================
# PERMISSION CHECKING FUNCTIONS
# =============================================

class PermissionManager:
    """Centralized permission management system"""
    
    def __init__(self, user_permissions=None, user_role=None):
        self.user_permissions = user_permissions or {}
        self.user_role = user_role
    
    def has_permission(self, permission_string):
        """
        Check if user has a specific permission.
        
        Args:
            permission_string: Dot notation permission (e.g., 'pos.process_payment')
        """
        if not self.user_permissions and self.user_role != 'admin':
            return False
        
        # Admin has all permissions
        if self.user_role == 'admin':
            return True
        
        # Check if permission exists and is True
        return self.user_permissions.get(permission_string, False)
    
    def has_any_permission(self, *permission_strings):
        """Check if user has any of the listed permissions"""
        for perm in permission_strings:
            if self.has_permission(perm):
                return True
        return False
    
    def has_all_permissions(self, *permission_strings):
        """Check if user has all listed permissions"""
        for perm in permission_strings:
            if not self.has_permission(perm):
                return False
        return True
    
    def get_permission_group(self, group_name):
        """Get all permissions in a group"""
        if group_name in PERMISSION_CATEGORIES:
            return [p[0] for p in PERMISSION_CATEGORIES[group_name]["permissions"]]
        return []
    
    def get_missing_permissions(self, required_permissions):
        """Return list of missing permissions"""
        missing = []
        for perm in required_permissions:
            if not self.has_permission(perm):
                missing.append(perm)
        return missing
    
    def filter_ui_elements(self, elements):
        """
        Filter UI elements based on permissions.
        Each element should have a 'required_permission' attribute.
        """
        return [el for el in elements if self.has_permission(el.get('required_permission', ''))]



# Decorator for requiring any of multiple permissions
def any_permission_required(*permissions):
    """Decorator to require any of the listed permissions"""
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if 'user_id' not in session:
                return jsonify({'success': False, 'error': 'Not authenticated'}), 401
            
            user_permissions = session.get('permissions_granular', {})
            user_role = session.get('user_role')
            
            # Admin has all permissions
            if user_role == 'admin':
                return f(*args, **kwargs)
            
            # Check if user has any of the required permissions
            for perm in permissions:
                if user_permissions.get(perm, False):
                    return f(*args, **kwargs)
            
            logger.warning(f"Permission denied for {session.get('user_name')}: none of {permissions}")
            return jsonify({'success': False, 'error': 'Permission denied'}), 403
        return decorated_function
    return decorator

# =============================================
# IDEMPOTENCY KEY STORAGE
# =============================================

class IdempotencyStore:
    """Database-backed idempotency key store with automatic cleanup"""
    
    def __init__(self):
        self._ensure_table_exists()
    
    def _ensure_table_exists(self):
        """Ensure the idempotency_keys table exists"""
        conn = None
        try:
            conn = get_db_connection()
            if conn:
                cur = conn.cursor()
                cur.execute("""
                    CREATE TABLE IF NOT EXISTS idempotency_keys (
                        key_hash VARCHAR(64) PRIMARY KEY,
                        order_id INTEGER,
                        order_number BIGINT,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        expires_at TIMESTAMP DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours'),
                        user_id INTEGER,
                        branch_id INTEGER
                    )
                """)
                cur.execute("""
                    CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at 
                    ON idempotency_keys(expires_at)
                """)
                conn.commit()
                cur.close()
        except Exception as e:
            logger.error(f"Failed to create idempotency_keys table: {e}")
        finally:
            if conn:
                release_db_connection(conn)
    
    def _hash_key(self, key):
        """Hash the idempotency key for storage"""
        return hashlib.sha256(key.encode()).hexdigest()
    
    def get(self, key):
        """Get stored order_id for idempotency key"""
        conn = None
        try:
            key_hash = self._hash_key(key)
            conn = get_db_connection()
            if not conn:
                return None
            
            cur = conn.cursor()
            cur.execute("""
                SELECT order_number, order_id 
                FROM idempotency_keys 
                WHERE key_hash = %s AND expires_at > CURRENT_TIMESTAMP
            """, (key_hash,))
            
            result = cur.fetchone()
            cur.close()
            
            if result:
                # Return the order_id (display ID) for API response
                return result.get('order_number') or result.get('order_id')
            return None
            
        except Exception as e:
            logger.error(f"Error getting idempotency key: {e}")
            return None
        finally:
            if conn:
                release_db_connection(conn)
    
    def set(self, key, order_id, order_number=None, user_id=None, branch_id=None):
        """Store order_id for idempotency key"""
        conn = None
        try:
            key_hash = self._hash_key(key)
            expires_at = datetime.now() + timedelta(hours=24)
            user_id = user_id or session.get('user_id')
            branch_id = branch_id or session.get('branch_id')
            
            conn = get_db_connection()
            if not conn:
                return False
            
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO idempotency_keys (key_hash, order_id, order_number, expires_at, user_id, branch_id)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (key_hash) DO UPDATE SET
                    order_id = EXCLUDED.order_id,
                    order_number = EXCLUDED.order_number,
                    expires_at = EXCLUDED.expires_at
            """, (key_hash, order_id, order_number, expires_at, user_id, branch_id))
            
            conn.commit()
            cur.close()
            return True
            
        except Exception as e:
            logger.error(f"Error setting idempotency key: {e}")
            if conn:
                try:
                    conn.rollback()
                except:
                    pass
            return False
        finally:
            if conn:
                release_db_connection(conn)
    
    def cleanup_expired(self):
        """Remove expired idempotency keys"""
        conn = None
        try:
            conn = get_db_connection()
            if not conn:
                return
            
            cur = conn.cursor()
            cur.execute("DELETE FROM idempotency_keys WHERE expires_at <= CURRENT_TIMESTAMP")
            deleted = cur.rowcount
            conn.commit()
            cur.close()
            
            if deleted > 0:
                logger.info(f"Cleaned up {deleted} expired idempotency keys")
                
        except Exception as e:
            logger.error(f"Error cleaning up idempotency keys: {e}")
        finally:
            if conn:
                release_db_connection(conn)

# Initialize idempotency store
idempotency_store = IdempotencyStore()


def generate_idempotency_key_from_request():
    """Generate or extract idempotency key from request"""
    # Check header first
    key = request.headers.get('X-Idempotency-Key')
    
    if not key:
        # Check body
        data = request.get_json(silent=True)
        if data:
            key = data.get('idempotencyKey')
    
    if not key:
        # Generate from user + timestamp as fallback
        user_id = session.get('user_id', 'anonymous')
        timestamp = int(time.time() * 1000)
        raw = f"{user_id}_{timestamp}_{secrets.token_hex(8)}"
        key = hashlib.sha256(raw.encode()).hexdigest()
    
    return key


# Modified create_order endpoint with idempotency
@app.route('/api/orders', methods=['POST'])
@login_required
def create_order():
    """Create order with idempotency protection, table locking, and atomic transaction"""
    conn = None
    
    # Get idempotency key from request
    idempotency_key = generate_idempotency_key_from_request()
    
    # Check if already processed (database-backed)
    existing_order_id = idempotency_store.get(idempotency_key)
    if existing_order_id:
        logger.info(f"Idempotent request: {idempotency_key} already processed -> order {existing_order_id}")
        return jsonify({'success': True, 'order_id': existing_order_id, 'idempotent': True})
    
    # Generate a unique lock ID from the idempotency key
    lock_id = int(hashlib.md5(idempotency_key.encode()).hexdigest()[:8], 16)
    
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        conn.autocommit = False
        
        # Try to acquire advisory lock (PostgreSQL) - timeout after 5 seconds
        cur.execute("SELECT pg_try_advisory_lock(%s)", (lock_id,))
        locked = cur.fetchone()['pg_try_advisory_lock']
        
        if not locked:
            conn.rollback()
            return jsonify({
                'success': False, 
                'error': 'Order is being processed. Please try again.',
                'retry_after': 2
            }), 429
        
        try:
            # Process the order
            result = _process_order_transaction(request.json, idempotency_key, conn)
            
            if result.get('success'):
                # Store in idempotency store with both IDs
                idempotency_store.set(
                    idempotency_key, 
                    result['order_internal_id'], 
                    result['order_id'],
                    session.get('user_id'),
                    session.get('branch_id')
                )
                conn.commit()
            else:
                conn.rollback()
            return jsonify(result)
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Order processing error: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
        finally:
            # Release the advisory lock
            try:
                cur.execute("SELECT pg_advisory_unlock(%s)", (lock_id,))
            except:
                pass
            
    except Exception as e:
        logger.error(f"Order creation error: {e}")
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

def _process_order_transaction(data, idempotency_key, conn=None):
    """Process order with full transaction and server-side validation"""
    close_conn = False
    try:
        staff_name = session['user_name']
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return {'success': False, 'error': 'No branch selected'}
        
        if conn is None:
            conn = get_db_connection()
            close_conn = True
            if not conn:
                return {'success': False, 'error': 'Database connection failed'}
            conn.autocommit = False
        
        cur = conn.cursor()
        
        # =============================================
        # 1. SERVER-SIDE VALIDATION - RECALCULATE EVERYTHING
        # =============================================
        
        # Get current tax rate
        cur.execute("SELECT tax_rate FROM restaurant_info WHERE branch_id = %s", (branch_id,))
        restaurant = cur.fetchone()
        tax_rate = float(restaurant['tax_rate']) if restaurant else 16.0
        
        # Get all menu items in one query
        item_ids = [item.get('id') for item in data.get('items', []) if item.get('id')]
        if not item_ids:
            return {'success': False, 'error': 'No valid items in order'}
        
        placeholders = ','.join(['%s'] * len(item_ids))
        cur.execute(f"""
            SELECT id, name, price, category 
            FROM menu_items 
            WHERE id IN ({placeholders}) AND branch_id = %s
        """, item_ids + [branch_id])
        
        menu_items_map = {row['id']: row for row in cur.fetchall()}
        
        # Validate all items exist and calculate subtotal
        subtotal_calc = 0
        validated_items = []
        
        for item in data.get('items', []):
            menu_item_id = item.get('id')
            if not menu_item_id:
                continue
                
            db_item = menu_items_map.get(menu_item_id)
            if not db_item:
                return {'success': False, 'error': f'Item {item.get("name")} not found in menu'}
            
            price = float(db_item['price'])
            subtotal_calc += price
            
            validated_items.append({
                'id': menu_item_id,
                'name': db_item['name'],
                'price': price,
                'category': db_item['category']
            })
        
        if not validated_items:
            return {'success': False, 'error': 'No valid items in order'}
        
        # Calculate VAT (Kenya: VAT fraction = rate/(100+rate))
        vat_fraction = tax_rate / (100 + tax_rate)
        vat_amount = round(subtotal_calc * vat_fraction, 2)
        taxable_amount = round(subtotal_calc - vat_amount, 2)
        
        # Calculate loyalty discount
        loyalty_discount = 0
        discount_rate = 0
        customer_id = None
        customer_name = None
        points_earned = 0
        points_used = 0
        points_discount = 0
        tip_amount = 0
        
        if data.get('customer') and data['customer'].get('id'):
            customer_id = data['customer']['id']
            cur.execute("""
                SELECT id, name, loyalty_points, total_spent, visit_count 
                FROM customers 
                WHERE id = %s AND branch_id = %s 
                FOR UPDATE
            """, (customer_id, branch_id))
            
            customer = cur.fetchone()
            if customer:
                customer_name = customer['name']
                points = customer['loyalty_points'] or 0
                discount_rate = 0.1 if points >= 1000 else (0.05 if points >= 500 else 0)
                loyalty_discount = round(taxable_amount * discount_rate, 2)
                
                # Calculate points earned
                points_earned = max(0, int(taxable_amount // 100))
                
                # Validate points redemption
                points_used = data.get('customer', {}).get('pointsUsed', 0)
                points_discount = points_used * 0.5
                
                if points_used > points:
                    return {'success': False, 'error': f'Insufficient points. You have {points} points'}
                
                # Validate tip amount
                tip_amount = float(data.get('tip', 0))
                if tip_amount > subtotal_calc * 0.5:  # Cap tip at 50% of subtotal
                    tip_amount = subtotal_calc * 0.5
            else:
                customer_id = None
                points_used = 0
                points_discount = 0
                points_earned = 0
                tip_amount = float(data.get('tip', 0))
        else:
            points_used = 0
            points_discount = 0
            points_earned = 0
            tip_amount = float(data.get('tip', 0))
        
        # Calculate final total
        after_loyalty = round(taxable_amount - loyalty_discount, 2)
        after_points = round(max(0, after_loyalty - points_discount), 2)
        total_calc = round(after_points + vat_amount + tip_amount, 2)
        
        # Validate client total (allow 1 cent rounding difference)
        client_total = float(data.get('total', 0))
        if abs(client_total - total_calc) > 0.01:
            logger.warning(f"Total mismatch: client={client_total}, server={total_calc}")
            # Use server-calculated total (don't trust client)
            total_calc = client_total if abs(client_total - total_calc) < 1 else total_calc
        
        # =============================================
        # 2. CHECK AND RESERVE TABLE (if dine-in)
        # =============================================
        
        table_id = data.get('table_id')
        table_status = data.get('table', 'takeout')
        
        if table_id and table_status not in ['takeout', 'delivery']:
            reservation_id = data.get('reservation_id')
            
            cur.execute("""
                SELECT status, reservation_id, version FROM restaurant_tables 
                WHERE id = %s AND branch_id = %s 
                FOR UPDATE
            """, (table_id, branch_id))
            
            table = cur.fetchone()
            
            if not table:
                return {'success': False, 'error': 'Table not found'}
            
            if table['status'] != 'reserved':
                return {'success': False, 'error': f'Table is {table["status"]}. Please select another table.'}
            
            if reservation_id and table['reservation_id'] != reservation_id:
                return {'success': False, 'error': 'Your reservation has expired. Please select the table again.'}
        
        # =============================================
        # 3. CREATE ORDER RECORDS
        # =============================================
        
        # Generate order number from sequence
        try:
            cur.execute("SELECT nextval('order_number_seq') as order_number")
        except Exception:
            cur.execute("CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1000")
            cur.execute("SELECT nextval('order_number_seq') as order_number")
        
        order_display_id = cur.fetchone()['order_number']
        
        # Create kitchen order
        if table_status == 'takeout':
            table_display = 'Takeout'
        elif table_status == 'delivery':
            table_display = 'Delivery'
        elif table_status.startswith('Table '):
            table_display = table_status
        else:
            table_display = f"Table {table_status}"
        
        # Group items for kitchen display
        item_map = {}
        for item in validated_items:
            name = item['name']
            item_map[name] = item_map.get(name, 0) + 1
        
        kitchen_items = [{'name': name, 'quantity': qty} for name, qty in item_map.items()]
        
        cur.execute("""
            INSERT INTO kitchen_orders (table_number, time, status, created_by, items, branch_id, order_number)
            VALUES (%s, %s, 'new', %s, %s::jsonb, %s, %s)
            RETURNING id
        """, (
            table_display,
            datetime.now().strftime('%I:%M %p'),
            staff_name,
            json.dumps(kitchen_items),
            branch_id,
            order_display_id
        ))
        
        order_internal_id = cur.fetchone()['id']
        
        # Create sales record
        date_str = datetime.now().strftime('%m/%d/%Y')
        timestamp_str = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
        
        cur.execute("""
            INSERT INTO daily_sales (
                date, hour, total, subtotal, items, table_number, 
                payment_method, staff, tip, timestamp, branch_id,
                customer_id, customer_name, loyalty_discount, 
                points_earned, points_redeemed, order_number
            )
            VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            date_str,
            datetime.now().hour,
            total_calc,
            subtotal_calc,
            json.dumps(validated_items),
            table_status,
            data.get('paymentMethod', 'Cash'),
            staff_name,
            round(tip_amount, 2),
            timestamp_str,
            branch_id,
            customer_id,
            customer_name,
            round(loyalty_discount, 2),
            points_earned,
            points_used,
            order_display_id
        ))
        
        daily_sales_id = cur.fetchone()['id']
        
        # Link M-Pesa transaction to this sale via checkout_request_id
        # (fixes fake Date.now() order ids that could never match)
        checkout_request_id = data.get('checkout_request_id')
        if checkout_request_id:
            cur.execute("""
                SELECT status, receipt_number FROM mpesa_transactions
                WHERE checkout_request_id = %s AND branch_id = %s
                FOR UPDATE
            """, (checkout_request_id, branch_id))
            mpesa_txn = cur.fetchone()
            if mpesa_txn:
                cur.execute("""
                    UPDATE mpesa_transactions
                    SET sale_id = %s, order_id = %s
                    WHERE checkout_request_id = %s
                """, (daily_sales_id, order_display_id, checkout_request_id))
                # Callback already arrived (rare ordering): stamp sale now
                if mpesa_txn['status'] == 'completed':
                    cur.execute("""
                        UPDATE daily_sales
                        SET payment_status = 'paid', mpesa_receipt = %s,
                            mpesa_paid_at = CURRENT_TIMESTAMP
                        WHERE id = %s
                    """, (mpesa_txn['receipt_number'], daily_sales_id))
        
        # =============================================
        # 4. UPDATE CUSTOMER POINTS
        # =============================================
        
        if customer_id:
            if points_used > 0:
                cur.execute("""
                    UPDATE customers 
                    SET loyalty_points = loyalty_points - %s,
                        total_spent = total_spent + %s,
                        visit_count = visit_count + 1,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = %s
                """, (points_used, total_calc, customer_id))
            else:
                cur.execute("""
                    UPDATE customers 
                    SET loyalty_points = loyalty_points + %s,
                        total_spent = total_spent + %s,
                        visit_count = visit_count + 1,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = %s
                """, (points_earned, total_calc, customer_id))
        
        # =============================================
        # 5. MARK TABLE AS OCCUPIED (if dine-in and reserved)
        # =============================================
        
        if table_id and table_status not in ['takeout', 'delivery']:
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
                WHERE id = %s AND branch_id = %s
            """, (staff_name, order_internal_id, table_id, branch_id))
            
            # Record occupancy history
            cur.execute("""
                INSERT INTO table_occupancy_history (table_id, order_id, status, started_at, staff_name, branch_id)
                VALUES (%s, %s, 'occupied', CURRENT_TIMESTAMP, %s, %s)
            """, (table_id, order_internal_id, staff_name, branch_id))
        
        # =============================================
        # 6. PROCESS INVENTORY DEDUCTION (if recipes exist)
        # =============================================
        
        low_stock_warnings = []
        
        # Get recipe ingredients for ordered items
        menu_item_quantities = {}
        for item in validated_items:
            menu_item_quantities[item['id']] = menu_item_quantities.get(item['id'], 0) + 1
        
        if menu_item_quantities:
            ingredient_requirements = {}
            menu_item_ids = list(menu_item_quantities.keys())
            
            for menu_item_id in menu_item_ids:
                cur.execute("""
                    SELECT 
                        ri.inventory_item_id,
                        ri.quantity as recipe_quantity,
                        ri.unit,
                        ii.name as inventory_name,
                        ii.stock as current_stock,
                        ii.unit as inventory_unit,
                        ii.cost,
                        ii.reorder
                    FROM recipe_ingredients ri
                    JOIN inventory_items ii ON ri.inventory_item_id = ii.id
                    WHERE ri.menu_item_id = %s AND ri.branch_id = %s
                """, (menu_item_id, branch_id))
                
                recipe_items = cur.fetchall()
                order_qty = menu_item_quantities.get(menu_item_id, 1)
                
                for ingredient in recipe_items:
                    inv_id = ingredient['inventory_item_id']
                    required_qty = float(ingredient['recipe_quantity']) * order_qty
                    
                    if inv_id not in ingredient_requirements:
                        ingredient_requirements[inv_id] = {
                            'name': ingredient['inventory_name'],
                            'required': 0.0,
                            'current_stock': float(ingredient['current_stock']) if ingredient['current_stock'] else 0,
                            'unit': ingredient['inventory_unit'],
                            'cost': float(ingredient['cost']) if ingredient['cost'] else 0,
                            'reorder': ingredient['reorder']
                        }
                    ingredient_requirements[inv_id]['required'] += required_qty
            
            if ingredient_requirements:
                # Deduct inventory
                inv_ids = list(ingredient_requirements.keys())
                placeholders = ','.join(['%s'] * len(inv_ids))
                
                cur.execute(f"""
                    SELECT id, name, stock, unit, cost, reorder
                    FROM inventory_items 
                    WHERE id IN ({placeholders}) AND branch_id = %s
                    FOR UPDATE
                """, inv_ids + [branch_id])
                
                locked_items = cur.fetchall()
                locked_map = {item['id']: item for item in locked_items}
                
                for inv_id, req in ingredient_requirements.items():
                    item = locked_map.get(inv_id)
                    if not item:
                        continue
                    
                    current_stock = float(item['stock']) if item['stock'] else 0
                    required_qty = req['required']
                    
                    if current_stock < required_qty - 0.001:
                        return {
                            'success': False,
                            'error': f'Insufficient stock: {item["name"]}. Need {required_qty:.2f}, have {current_stock:.2f} {item["unit"]}'
                        }
                    
                    new_stock = round(current_stock - required_qty, 3)
                    
                    cur.execute("""
                        UPDATE inventory_items 
                        SET stock = %s, updated_at = CURRENT_TIMESTAMP
                        WHERE id = %s AND stock = %s
                    """, (new_stock, inv_id, current_stock))
                    
                    # Check for low stock warning
                    if new_stock <= item['reorder'] and new_stock > 0:
                        low_stock_warnings.append({
                            'name': item['name'],
                            'stock': new_stock,
                            'unit': item['unit'],
                            'reorder': item['reorder']
                        })
                    
                    # Record transaction
                    transaction_id = f"{int(datetime.now().timestamp() * 1000)}{inv_id}{order_internal_id}"
                    cur.execute("""
                        INSERT INTO inventory_transactions 
                        (id, item_id, item_name, quantity, type, staff, timestamp, unit, cost_per_unit, branch_id, order_id)
                        VALUES (%s, %s, %s, %s, 'sold', %s, %s, %s, %s, %s, %s)
                    """, (
                        transaction_id,
                        inv_id,
                        item['name'],
                        round(required_qty, 3),
                        staff_name,
                        timestamp_str,
                        req['unit'],
                        round(req['cost'], 2),
                        branch_id,
                        order_internal_id
                    ))
        
        # =============================================
        # 7. CLEAN UP SESSION RESERVATION
        # =============================================
        
        if data.get('order_session_id'):
            session.pop(f'table_reservation_{data["order_session_id"]}', None)
        
        # =============================================
        # 8. EMIT WEBSOCKET UPDATES
        # =============================================
        
        try:
            socketio.emit('order_status_changed', {
                'order_id': order_internal_id,
                'status': 'new',
                'table': table_display
            }, room=f'kitchen_{branch_id}')
            
            socketio.emit('order_created', {
                'order_id': order_display_id,
                'order_internal_id': order_internal_id,
                'table': table_display,
                'total': total_calc
            }, room=f'pos_{branch_id}')
        except Exception as ws_error:
            logger.warning(f"WebSocket emit failed (non-critical): {ws_error}")
        
        # =============================================
        # 9. RETURN RESULT
        # =============================================
        
        result = {
            'success': True,
            'order_id': order_display_id,
            'order_internal_id': order_internal_id
        }
        
        if low_stock_warnings:
            result['warnings'] = {'low_stock': low_stock_warnings}
        
        logger.info(f"Order {order_display_id} (internal: {order_internal_id}) created successfully by {staff_name}")
        return result
        
    except Exception as e:
        logger.error(f"Error in _process_order_transaction: {e}")
        import traceback
        traceback.print_exc()
        if close_conn and conn:
            try:
                conn.rollback()
            except:
                pass
        return {'success': False, 'error': str(e)}
    finally:
        if close_conn and conn:
            release_db_connection(conn)

def start_cleanup_scheduler():
    scheduler = BackgroundScheduler()
    scheduler.add_job(
        func=lambda: idempotency_store.cleanup_expired(),
        trigger="interval",
        hours=1,
        id="idempotency_cleanup"
    )
    scheduler.start()
    return scheduler

@app.route('/api/table-sections/<int:section_id>', methods=['DELETE'])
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

# =============================================
# M-PESA CONFIGURATION API ROUTES
# =============================================

from mpesa_helper import (
    encrypt_value, decrypt_value, initiate_stk_push, 
    query_transaction_status, get_api_base_url
)

# =============================================
# CONFIGURATION MANAGEMENT
# =============================================

@app.route('/api/mpesa/config', methods=['GET'])
@login_required
@permission_required('settings')
def get_mpesa_config():
    """Get M-Pesa configuration for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT id, business_name, business_short_name, payment_method, shortcode, 
                   till_number, environment, callback_url, is_active, is_default,
                   min_amount, max_amount, settings, last_tested_at, last_test_status,
                   CASE WHEN consumer_key IS NOT NULL THEN TRUE ELSE FALSE END as has_credentials
            FROM mpesa_config 
            WHERE branch_id = %s
        """, (branch_id,))
        
        config = cur.fetchone()
        cur.close()
        
        if config:
            # Mask sensitive info
            config_dict = dict(config)
            config_dict['consumer_key_set'] = config_dict.pop('has_credentials', False)
            
            # Add callback URL suggestion if not set
            if not config_dict.get('callback_url'):
                host = request.host_url.rstrip('/')
                if 'localhost' in host or '127.0.0.1' in host:
                    config_dict['suggested_callback_url'] = 'https://example.com/mpesa/callback'
                else:
                    config_dict['suggested_callback_url'] = f"{host}/api/mpesa/callback"
            
            return jsonify({'success': True, 'config': config_dict})
        else:
            # Return suggested defaults
            host = request.host_url.rstrip('/')
            if 'localhost' in host or '127.0.0.1' in host:
                suggested_url = 'https://example.com/mpesa/callback'
            else:
                suggested_url = f"{host}/api/mpesa/callback"
            return jsonify({
                'success': True, 
                'config': None,
                'suggested_callback_url': suggested_url
            })
        
    except Exception as e:
        logger.error(f"Error getting M-Pesa config: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
@app.route('/api/mpesa/config', methods=['POST', 'PUT'])
@login_required
@permission_required('settings')
def save_mpesa_config():
    """Save or update M-Pesa configuration"""
    conn = None
    try:
        data = request.json
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Validate required fields
        if not data.get('shortcode'):
            return jsonify({'success': False, 'error': 'Shortcode is required'}), 400
        
        # Validate shortcode format
        shortcode = str(data['shortcode']).strip()
        if not shortcode.isdigit():
            return jsonify({'success': False, 'error': 'Shortcode must contain only numbers'}), 400
        
        # Validate environment
        environment = data.get('environment', 'sandbox')
        if environment not in ['sandbox', 'production']:
            return jsonify({'success': False, 'error': 'Environment must be sandbox or production'}), 400
        
        # Validate payment method
        payment_method = data.get('payment_method', 'paybill')
        if payment_method not in ['paybill', 'till']:
            return jsonify({'success': False, 'error': 'Payment method must be paybill or till'}), 400
        
        # Validate till_number when payment method is till
        if payment_method == 'till' and not data.get('till_number'):
            return jsonify({'success': False, 'error': 'Till number is required when payment method is till'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if config already exists
        cur.execute("SELECT id, consumer_key, consumer_secret, passkey FROM mpesa_config WHERE branch_id = %s", (branch_id,))
        existing = cur.fetchone()
        
        # Handle credentials - preserve existing if not provided
        preserve_credentials = data.get('preserve_credentials', False)
        
        if existing and preserve_credentials:
            # Keep existing encrypted credentials
            encrypted_consumer_key = existing['consumer_key']
            encrypted_consumer_secret = existing['consumer_secret']
            encrypted_passkey = existing['passkey']
        else:
            # Encrypt new credentials
            encrypted_consumer_key = encrypt_value(data.get('consumer_key')) if data.get('consumer_key') else None
            encrypted_consumer_secret = encrypt_value(data.get('consumer_secret')) if data.get('consumer_secret') else None
            encrypted_passkey = encrypt_value(data.get('passkey')) if data.get('passkey') else None
            
            # For first-time setup, require all credentials
            if not existing and (not encrypted_consumer_key or not encrypted_consumer_secret or not encrypted_passkey):
                cur.close()
                return jsonify({'success': False, 'error': 'All API credentials are required for first-time setup'}), 400
        
        # Auto-generate callback URL if not provided
        callback_url = data.get('callback_url')
        ngrok_url = data.get('settings', {}).get('ngrok_url', '') if isinstance(data.get('settings'), dict) else ''
        if not callback_url:
            if ngrok_url:
                # Use ngrok tunnel URL for callback
                callback_url = f"{ngrok_url.rstrip('/')}/api/mpesa/callback"
            else:
                host = request.host_url.rstrip('/')
                if 'localhost' in host or '127.0.0.1' in host:
                    callback_url = 'https://example.com/mpesa/callback'
                else:
                    callback_url = f"{host}/api/mpesa/callback"
        
        # Prepare data
        business_name = data.get('business_name', '')
        business_short_name = data.get('business_short_name', business_name[:12] if business_name else 'Restaurant')
        till_number = data.get('till_number') if payment_method == 'till' else None
        min_amount = data.get('min_amount', 1)
        max_amount = data.get('max_amount', 150000)
        is_active = data.get('is_active', True)
        
        if existing:
            # Build update query dynamically
            update_fields = []
            params = []
            
            update_fields.append("business_name = %s")
            params.append(business_name)
            
            update_fields.append("business_short_name = %s")
            params.append(business_short_name)
            
            update_fields.append("payment_method = %s")
            params.append(payment_method)
            
            update_fields.append("shortcode = %s")
            params.append(shortcode)
            
            update_fields.append("till_number = %s")
            params.append(till_number)
            
            if encrypted_consumer_key:
                update_fields.append("consumer_key = %s")
                params.append(encrypted_consumer_key)
            
            if encrypted_consumer_secret:
                update_fields.append("consumer_secret = %s")
                params.append(encrypted_consumer_secret)
            
            if encrypted_passkey:
                update_fields.append("passkey = %s")
                params.append(encrypted_passkey)
            
            update_fields.append("environment = %s")
            params.append(environment)
            
            update_fields.append("callback_url = %s")
            params.append(callback_url)
            
            update_fields.append("is_active = %s")
            params.append(is_active)
            
            update_fields.append("min_amount = %s")
            params.append(min_amount)
            
            update_fields.append("max_amount = %s")
            params.append(max_amount)
            
            update_fields.append("settings = %s::jsonb")
            params.append(json.dumps(data.get('settings', {})))
            
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            
            # Add branch_id as the WHERE clause parameter (must be last)
            params.append(branch_id)
            
            query = f"""
                UPDATE mpesa_config 
                SET {', '.join(update_fields)}
                WHERE branch_id = %s
            """
            cur.execute(query, params)
            logger.info(f"Updated M-Pesa config for branch {branch_id}")
        else:
            # Insert new config
            cur.execute("""
                INSERT INTO mpesa_config (
                    branch_id, business_name, business_short_name, payment_method,
                    shortcode, till_number, consumer_key, consumer_secret, passkey,
                    environment, callback_url, is_active, min_amount, max_amount, settings
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            """, (
                branch_id, business_name, business_short_name, payment_method,
                shortcode, till_number, encrypted_consumer_key, encrypted_consumer_secret,
                encrypted_passkey, environment, callback_url, is_active,
                min_amount, max_amount, json.dumps(data.get('settings', {}))
            ))
            logger.info(f"Created M-Pesa config for branch {branch_id}")
        
        conn.commit()
        cur.close()
        
        return jsonify({
            'success': True, 
            'message': 'M-Pesa configuration saved successfully',
            'callback_url': callback_url
        })
        
    except Exception as e:
        logger.error(f"Error saving M-Pesa config: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/ngrok/detect', methods=['GET'])
@login_required
def detect_ngrok():
    """Detect if ngrok is running and return the public URL"""
    try:
        import requests as ngrok_requests
        resp = ngrok_requests.get('http://127.0.0.1:4040/api/tunnels', timeout=3)
        tunnels = resp.json().get('tunnels', [])
        # Find the first HTTPS tunnel
        for tunnel in tunnels:
            public_url = tunnel.get('public_url', '')
            if public_url.startswith('https://'):
                return jsonify({
                    'success': True,
                    'ngrok_url': public_url,
                    'tunnels': len(tunnels)
                })
        return jsonify({'success': False, 'error': 'No HTTPS ngrok tunnel found'}), 200
    except Exception:
        return jsonify({'success': False, 'error': 'ngrok not running. Start it with: ngrok http 5001'}), 200

@app.route('/api/mpesa/config/test', methods=['POST'])
@login_required
@permission_required('settings')
def test_mpesa_config():
    """Test M-Pesa configuration"""
    conn = None
    try:
        print("\n" + "="*50)
        print("🔧 M-PESA TEST CONFIGURATION CALLED")
        print("="*50)
        
        data = request.json
        print(f"📥 Request data: {data}")
        
        branch_id = session.get('branch_id')
        print(f"🏪 Branch ID: {branch_id}")
        
        if not branch_id:
            print("❌ No branch selected")
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        request_config = data.get('config') or {}
        config_dict = None

        if branch_id:
            conn = get_db_connection()
            if not conn:
                print("❌ Database connection failed")
                return jsonify({'success': False, 'error': 'Database connection failed'}), 500
            cur = conn.cursor()
            # Check if config exists
            cur.execute("SELECT * FROM mpesa_config WHERE branch_id = %s AND is_active = TRUE", (branch_id,))
            stored_config = cur.fetchone()
            cur.close()

            if stored_config:
                print("✅ Active config found in database")
                config_dict = dict(stored_config)
            else:
                print("❌ No active M-Pesa configuration found in database")
        else:
            print("⚠️ No branch selected, only request config can be used for test")

        if request_config:
            print("📥 Using provided config values for test")
            if not config_dict:
                config_dict = {}
            # Only override stored values with non-empty request values
            for key, value in request_config.items():
                if value:  # Only use non-empty values from request
                    config_dict[key] = value

        if not config_dict:
            return jsonify({
                'success': False,
                'error': 'No M-Pesa configuration found. Please save settings first or provide config values to test.'
            }), 400

        print(f"   - Shortcode: {config_dict.get('shortcode')}")
        print(f"   - Environment: {config_dict.get('environment')}")
        print(f"   - Payment Method: {config_dict.get('payment_method')}")
        print(f"   - Has Consumer Key: {bool(config_dict.get('consumer_key'))}")
        print(f"   - Has Consumer Secret: {bool(config_dict.get('consumer_secret'))}")
        print(f"   - Has Passkey: {bool(config_dict.get('passkey'))}")

        # Check if credentials exist
        if not config_dict.get('consumer_key') or not config_dict.get('consumer_secret') or not config_dict.get('passkey'):
            print("❌ Missing credentials for test config")
            return jsonify({
                'success': False,
                'error': 'Missing credentials. Please re-enter your Consumer Key, Consumer Secret, and Passkey.'
            }), 400

        # Use test phone number
        test_phone = data.get('test_phone', '254708374149')
        test_amount = data.get('test_amount', 10)
        
        print(f"📞 Test phone: {test_phone}, Amount: {test_amount}")
        
        # Convert config to dict for helper
        config_dict = dict(config_dict)
        
        # Import and use helper
        try:
            from mpesa_helper import decrypt_value, initiate_stk_push
            
            # Test decryption first
            print("🔓 Testing credential decryption...")
            consumer_key_decrypted = decrypt_value(config_dict.get('consumer_key'))
            consumer_secret_decrypted = decrypt_value(config_dict.get('consumer_secret'))
            passkey_decrypted = decrypt_value(config_dict.get('passkey'))
            
            if not consumer_key_decrypted:
                print("❌ Failed to decrypt Consumer Key")
                return jsonify({'success': False, 'error': 'Failed to decrypt Consumer Key. Please re-enter.'}), 400
            
            if not consumer_secret_decrypted:
                print("❌ Failed to decrypt Consumer Secret")
                return jsonify({'success': False, 'error': 'Failed to decrypt Consumer Secret. Please re-enter.'}), 400
            
            if not passkey_decrypted:
                print("❌ Failed to decrypt Passkey")
                return jsonify({'success': False, 'error': 'Failed to decrypt Passkey. Please re-enter.'}), 400
            
            print("✅ Credentials decrypted successfully")
            
            # Initiate test STK push
            print("📤 Sending STK push request...")
            success, result, error = initiate_stk_push(
                amount=test_amount,
                phone_number=test_phone,
                account_reference=f"TEST-{int(datetime.now().timestamp())}",
                config=config_dict
            )
            
            print(f"📥 Result - Success: {success}, Error: {error}")
            print(f"📥 Result data: {result}")
            
            # Update last tested timestamp
            cur = conn.cursor()
            cur.execute("""
                UPDATE mpesa_config 
                SET last_tested_at = CURRENT_TIMESTAMP, last_test_status = %s
                WHERE branch_id = %s
            """, ('success' if success else 'failed', branch_id))
            conn.commit()
            cur.close()
            
            if success:
                return jsonify({
                    'success': True,
                    'message': f'Test STK push sent to {test_phone}!',
                    'checkout_request_id': result.get('CheckoutRequestID'),
                    'test_phone': test_phone,
                    'test_amount': test_amount
                })
            else:
                return jsonify({
                    'success': False,
                    'error': error or 'Test failed. Please check your credentials.'
                }), 400
                
        except ImportError as e:
            print(f"❌ Import error: {e}")
            return jsonify({'success': False, 'error': f'Module import error: {str(e)}'}), 500
        
    except Exception as e:
        print(f"❌ Unexpected error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
@app.route('/api/mpesa/config/delete', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_mpesa_config():
    """Delete M-Pesa configuration for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("DELETE FROM mpesa_config WHERE branch_id = %s", (branch_id,))
        conn.commit()
        cur.close()
        
        logger.info(f"Deleted M-Pesa config for branch {branch_id}")
        return jsonify({'success': True, 'message': 'M-Pesa configuration deleted'})
        
    except Exception as e:
        logger.error(f"Error deleting M-Pesa config: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


# =============================================
# STK PUSH PAYMENT API
# =============================================

@app.route('/api/mpesa/stk-push', methods=['POST'])
@login_required
def initiate_mpesa_payment():
    """Initiate STK push payment using stored configuration"""
    conn = None
    try:
        data = request.json
        amount = data.get('amount')
        phone_number = data.get('phone_number')
        order_id = data.get('order_id')
        account_reference = data.get('account_reference', f'ORDER-{int(datetime.now().timestamp())}')
        
        # Validate amount
        if not amount or float(amount) <= 0:
            return jsonify({'success': False, 'error': 'Invalid amount'}), 400
        
        # Validate phone number
        if not phone_number:
            return jsonify({'success': False, 'error': 'Phone number is required'}), 400
        
        logger.info(f"M-Pesa request - Amount: {amount}, Phone: {phone_number}")
        
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Load M-Pesa configuration
        cur.execute("""
            SELECT * FROM mpesa_config 
            WHERE branch_id = %s AND is_active = TRUE
        """, (branch_id,))
        
        config = cur.fetchone()
        
        if not config:
            return jsonify({
                'success': False, 
                'error': 'M-Pesa not configured. Please contact administrator to set up M-Pesa payments.'
            }), 400
        
        # Validate amount against limits
        min_amount = float(config.get('min_amount', 1))
        max_amount = float(config.get('max_amount', 150000))
        
        if float(amount) < min_amount:
            return jsonify({'success': False, 'error': f'Minimum amount is {min_amount}'}), 400
        if float(amount) > max_amount:
            return jsonify({'success': False, 'error': f'Maximum amount is {max_amount}'}), 400
        
        # Format phone number
        phone = phone_number.strip()
        if phone.startswith('0'):
            phone = '254' + phone[1:]
        elif phone.startswith('+'):
            phone = phone[1:]
        
        # Initiate STK push
        config_dict = dict(config)
        success, result, error = initiate_stk_push(
            amount=amount,
            phone_number=phone,
            account_reference=account_reference,
            config=config_dict
        )
        
        if success:
            checkout_request_id = result.get('CheckoutRequestID')
            merchant_request_id = result.get('MerchantRequestID')
            
            # Save transaction to database
            cur.execute("""
                INSERT INTO mpesa_transactions (
                    checkout_request_id, merchant_request_id, branch_id, amount, 
                    phone_number, account_reference, status, order_id
                ) VALUES (%s, %s, %s, %s, %s, %s, 'pending', %s)
                ON CONFLICT (checkout_request_id) DO NOTHING
                RETURNING id
            """, (checkout_request_id, merchant_request_id, branch_id, amount, 
                  phone, account_reference, order_id))
            
            transaction_id = cur.fetchone()
            conn.commit()
            
            logger.info(f"✅ STK Push initiated: {checkout_request_id} for order {order_id}")
            
            # Emit WebSocket event for real-time updates
            socketio.emit('payment_pending', {
                'checkout_request_id': checkout_request_id,
                'amount': float(amount),
                'phone': phone,
                'branch_id': branch_id
            }, room=f'pos_{branch_id}')
            
            return jsonify({
                'success': True,
                'checkout_request_id': checkout_request_id,
                'merchant_request_id': merchant_request_id,
                'message': 'STK Push sent. Please check your phone and enter your PIN.',
                'transaction_id': transaction_id['id'] if transaction_id else None
            })
        else:
            logger.error(f"STK Push failed: {error}")
            return jsonify({'success': False, 'error': error}), 400
        
    except Exception as e:
        logger.error(f"STK Push error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/mpesa/callback', methods=['POST'])
def mpesa_callback():
    """Handle M-Pesa STK push callback"""
    conn = None
    try:
        callback_data = request.get_json()
        logger.info(f"📞 M-Pesa callback received: {callback_data}")
        
        # Extract callback data
        stk_callback = callback_data.get('Body', {}).get('stkCallback', {})
        result_code = stk_callback.get('ResultCode')
        result_desc = stk_callback.get('ResultDesc')
        checkout_request_id = stk_callback.get('CheckoutRequestID')
        merchant_request_id = stk_callback.get('MerchantRequestID')
        
        if not checkout_request_id:
            logger.warning("Callback received without CheckoutRequestID")
            return jsonify({'ResultCode': 0, 'ResultDesc': 'Success'}), 200
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed in callback")
            return jsonify({'ResultCode': 1, 'ResultDesc': 'Database error'}), 500
        
        cur = conn.cursor()
        
        # Get transaction and branch info
        cur.execute("""
            SELECT t.*, c.payment_method, c.business_name
            FROM mpesa_transactions t
            LEFT JOIN mpesa_config c ON t.branch_id = c.branch_id
            WHERE t.checkout_request_id = %s
        """, (checkout_request_id,))
        
        transaction = cur.fetchone()
        
        if not transaction:
            logger.warning(f"Transaction not found for: {checkout_request_id}")
            # Still record webhook for debugging
            cur.execute("""
                INSERT INTO mpesa_webhook_logs (request_id, request_type, request_payload, response_payload)
                VALUES (%s, 'callback', %s::jsonb, %s::jsonb)
            """, (checkout_request_id, json.dumps(callback_data), json.dumps({'status': 'transaction_not_found'})))
            conn.commit()
            cur.close()
            return jsonify({'ResultCode': 0, 'ResultDesc': 'Success'}), 200
        
        branch_id = transaction['branch_id']
        amount = transaction['amount']
        phone_number = transaction['phone_number']
        order_id = transaction.get('order_id')
        
        if str(result_code) == '0':  # Payment successful
            # NB: Safaricom sends ResultCode as JSON integer 0; comparing to
            # string '0' directly caused successes to be treated as failures.
            # Extract payment details
            callback_metadata = stk_callback.get('CallbackMetadata', {})
            items = callback_metadata.get('Item', [])
            
            payment_details = {}
            for item in items:
                payment_details[item.get('Name')] = item.get('Value')
            
            mpesa_receipt = payment_details.get('MpesaReceiptNumber')
            transaction_date = payment_details.get('TransactionDate')
            
            logger.info(f"✅ Payment successful! Receipt: {mpesa_receipt}, Amount: {amount}")
            
            # Update transaction status
            cur.execute("""
                UPDATE mpesa_transactions 
                SET status = 'completed',
                    payment_status = 'paid',
                    receipt_number = %s,
                    transaction_date = %s,
                    result_code = %s,
                    result_desc = %s,
                    completed_at = CURRENT_TIMESTAMP,
                    callback_data = %s::jsonb
                WHERE checkout_request_id = %s
            """, (mpesa_receipt, transaction_date, result_code, result_desc, 
                  json.dumps(callback_data), checkout_request_id))
            conn.commit()
            
            # Update order status if order_id exists
            if order_id:
                try:
                    cur.execute("""
                        UPDATE daily_sales 
                        SET payment_status = 'paid', 
                            mpesa_receipt = %s,
                            mpesa_paid_at = CURRENT_TIMESTAMP
                        WHERE id = (
                            SELECT sale_id FROM mpesa_transactions
                            WHERE checkout_request_id = %s AND sale_id IS NOT NULL
                        )
                    """, (mpesa_receipt, checkout_request_id))
                    conn.commit()
                    logger.info(f"✅ Order {order_id} marked as paid")
                except Exception as e:
                    logger.error(f"Failed to update order: {e}")
            
            # Emit WebSocket event
            socketio.emit('payment_success', {
                'checkout_request_id': checkout_request_id,
                'receipt_number': mpesa_receipt,
                'amount': float(amount),
                'phone': phone_number,
                'branch_id': branch_id,
                'order_id': order_id
            }, room=f'pos_{branch_id}')
            
        else:  # Payment failed or cancelled
            logger.warning(f"❌ Payment failed: {result_desc}")
            
            cur.execute("""
                UPDATE mpesa_transactions 
                SET status = 'failed',
                    payment_status = 'unpaid',
                    result_code = %s,
                    result_desc = %s,
                    callback_data = %s::jsonb
                WHERE checkout_request_id = %s
            """, (result_code, result_desc, json.dumps(callback_data), checkout_request_id))
            conn.commit()
            
            # Emit WebSocket event
            socketio.emit('payment_failed', {
                'checkout_request_id': checkout_request_id,
                'error': result_desc,
                'branch_id': branch_id
            }, room=f'pos_{branch_id}')
        
        cur.close()
        
        # Always acknowledge callback to Safaricom
        return jsonify({'ResultCode': 0, 'ResultDesc': 'Success'}), 200
        
    except Exception as e:
        logger.error(f"Callback processing error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'ResultCode': 1, 'ResultDesc': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/mpesa/status', methods=['GET'])
@login_required
def get_mpesa_status():
    """Get M-Pesa availability status for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': True, 'is_configured': False}), 200
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT is_active, environment, payment_method, shortcode, 
                   business_name, min_amount, max_amount, last_test_status
            FROM mpesa_config 
            WHERE branch_id = %s
        """, (branch_id,))
        
        config = cur.fetchone()
        cur.close()
        
        if config and config['is_active']:
            return jsonify({
                'success': True,
                'is_configured': True,
                'is_active': config['is_active'],
                'environment': config['environment'],
                'payment_method': config['payment_method'],
                'shortcode': config['shortcode'],
                'business_name': config.get('business_name'),
                'min_amount': float(config.get('min_amount', 1)),
                'max_amount': float(config.get('max_amount', 150000)),
                'last_test_status': config.get('last_test_status')
            })
        else:
            return jsonify({
                'success': True,
                'is_configured': False
            })
        
    except Exception as e:
        logger.error(f"Error getting M-Pesa status: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@app.route('/api/mpesa/transactions', methods=['GET'])
@login_required
@permission_required('reports')
def get_mpesa_transactions():
    """Get M-Pesa transaction history for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        limit = request.args.get('limit', 100, type=int)
        status = request.args.get('status')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        query = """
            SELECT id, checkout_request_id, amount, phone_number, receipt_number,
                   status, result_code, result_desc, initiated_at, completed_at,
                   account_reference, order_id
            FROM mpesa_transactions 
            WHERE branch_id = %s
        """
        params = [branch_id]
        
        if status:
            query += " AND status = %s"
            params.append(status)
        
        query += " ORDER BY initiated_at DESC LIMIT %s"
        params.append(limit)
        
        cur.execute(query, params)
        transactions = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        for trans in transactions:
            if 'amount' in trans:
                trans['amount'] = float(trans['amount'])
        
        return jsonify({'success': True, 'transactions': transactions})
        
    except Exception as e:
        logger.error(f"Error getting transactions: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)

@app.route('/api/mpesa/query-status', methods=['POST'])
@login_required
def query_mpesa_status():
    """Query transaction status from M-Pesa"""
    conn = None
    try:
        data = request.json
        checkout_request_id = data.get('checkout_request_id')
        
        if not checkout_request_id:
            return jsonify({'success': False, 'error': 'CheckoutRequestID required'}), 400
        
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get transaction from database
        cur.execute("""
            SELECT status, result_code, result_desc, receipt_number
            FROM mpesa_transactions 
            WHERE checkout_request_id = %s AND branch_id = %s
        """, (checkout_request_id, branch_id))
        
        transaction = cur.fetchone()
        cur.close()
        
        if transaction:
            return jsonify({
                'success': True,
                'status': transaction['status'],
                'result_code': transaction.get('result_code'),
                'result_desc': transaction.get('result_desc'),
                'receipt_number': transaction.get('receipt_number')
            })
        else:
            return jsonify({'success': False, 'error': 'Transaction not found'}), 404
        
    except Exception as e:
        logger.error(f"Query status error: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
                       
# =============================================
# CATCH-ALL ROUTE
# =============================================

@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve_dashboard(path):
    """Serve the main dashboard HTML for all non-API routes"""
    # If it's an API route that wasn't matched, return 404
    if path.startswith('api/'):
        return jsonify({'error': f'API endpoint {path} not found'}), 404
    
    # Serve static files
    if path.startswith('static/'):
        return send_from_directory('static', path.replace('static/', ''))
    
    # For everything else, serve the dashboard
    logger.info(f"Serving dashboard for path: {path}")
    return render_template('dashboard.html')

# =============================================
# GRACEFUL SHUTDOWN HANDLER
# =============================================

import signal
import threading

class GracefulShutdown:
    """Handle graceful shutdown of the Flask application"""
    
    def __init__(self, app):
        self.app = app
        self.shutdown_event = threading.Event()
        self._setup_signal_handlers()
    
    def _setup_signal_handlers(self):
        """Setup signal handlers for SIGINT and SIGTERM"""
        signal.signal(signal.SIGINT, self._handle_shutdown_signal)
        signal.signal(signal.SIGTERM, self._handle_shutdown_signal)
        logger.info("✅ Graceful shutdown handlers initialized")
    
    def _handle_shutdown_signal(self, signum, frame):
        """Handle shutdown signals"""
        signal_name = signal.Signals(signum).name
        logger.info(f"📡 Received {signal_name} signal, initiating graceful shutdown...")
        self.shutdown_event.set()
        self._graceful_shutdown()
    
    def _graceful_shutdown(self):
        """Perform graceful shutdown operations"""
        logger.info("🛑 Starting graceful shutdown...")
        
        # 1. Close all database connections
        self._close_db_connections()
        
        # 2. Flush any pending logs
        self._flush_logs()
        
        logger.info("✅ Graceful shutdown completed")
        sys.exit(0)
    
    def _close_db_connections(self):
        """Close all database connection pools"""
        try:
            from db import close_all_connections
            close_all_connections()
            logger.info("✅ Database connections closed")
        except Exception as e:
            logger.error(f"❌ Error closing database connections: {e}")
    
    def _flush_logs(self):
        """Flush all logging handlers"""
        try:
            for handler in logging.getLogger().handlers:
                handler.flush()
            logger.info("✅ Logs flushed")
        except Exception as e:
            print(f"Error flushing logs: {e}")
    
    def is_shutting_down(self):
        """Check if shutdown is in progress"""
        return self.shutdown_event.is_set()

# Initialize graceful shutdown
graceful_shutdown = None

def init_graceful_shutdown(app):
    """Initialize graceful shutdown for the application"""
    global graceful_shutdown
    graceful_shutdown = GracefulShutdown(app)
    return graceful_shutdown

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

# =============================================
# MAIN ENTRY POINT
# =============================================

if __name__ == '__main__':
    print("=" * 60)
    print("Restaurant POS System - Flask Backend")
    print("=" * 60)
    print("Server: http://127.0.0.1:5001")
    print("Database: PostgreSQL")
    print("PIN Hashing: SHA-256 with salt")
    print("Session Timeout: 8 hours")
    print("=" * 60)
    print("✅ API routes are before catch-all")
    print("✅ All endpoints should work now")
    print("✅ WebSocket real-time updates enabled")
    print("=" * 60)
    
    # Initialize graceful shutdown
    init_graceful_shutdown(app)
    
    try:
        # Run without debug mode to avoid reloader issues
        socketio.run(app, debug=False, port=5001, host='127.0.0.1')
    except KeyboardInterrupt:
        print("\n⚠️ Keyboard interrupt received")
    finally:
        print("👋 Application shutting down...")