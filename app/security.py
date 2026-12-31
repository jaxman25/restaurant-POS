"""Validation, sanitisation, rate limiting and PIN hashing."""
import hashlib
import hmac
import os
import re
import secrets
import time
from collections import OrderedDict
from functools import wraps
from threading import Lock

import bcrypt
from flask import jsonify, request

from app.logging_config import logger
from db import get_db_connection, release_db_connection

class Validator:
    """Centralized validation functions"""
    
    @staticmethod
    def validate_pin(pin):
        """Validate PIN format.

        ``str.isdigit`` alone accepts non-ASCII digits such as '١٢٣٤٥٦', which can
        never match a stored PIN, and a JSON number would raise on ``len()``. Both
        are rejected here so callers always get a clean 400.
        """
        if not pin:
            return False, "PIN is required"
        if not isinstance(pin, str):
            return False, "PIN must be 6-8 digits"
        if len(pin) < 6 or len(pin) > 8:
            return False, "PIN must be 6-8 digits"
        if not (pin.isascii() and pin.isdigit()):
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
        # Largest window any caller has used. Cleanup must never evict an entry
        # that is still inside someone's window (LOGIN_RATE_WINDOW can raise it).
        self._observed_window = 0
        
        logger.info(f"Rate limiter initialized: max_cache_size={max_cache_size}, cleanup_interval={cleanup_interval}s")
    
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
            logger.warning(f"Rate limiter evicted {remove_count} entries (cache size: {len(self._cache)})")
    
    def _cleanup_expired_if_needed(self):
        """Periodically clean up expired entries"""
        now = time.time()
        if now - self._last_cleanup > self._cleanup_interval:
            self._cleanup_expired(now)
            self._last_cleanup = now
    
    def _cleanup_expired(self, now):
        """Remove expired entries to free memory"""
        expiry_window = max(120, self._observed_window * 2)
        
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
                logger.info(f"Rate limiter cleaned up {removed} expired entries (cache size: {after_count})")
    
    def peek(self, client_ip, endpoint=None, limit=5, window=60):
        """
        Report a client's standing without recording a request.
        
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
        if window > self._observed_window:
            self._observed_window = window
        
        # Periodic cleanup (doesn't need to be in the main lock for reads)
        self._cleanup_expired_if_needed()
        
        with self._lock:
            client_data = self._cache.get(client_id)
            if client_data is None:
                return True, limit, 0
            
            # Move to end (LRU - most recently used)
            self._cache.move_to_end(client_id)
            
            cutoff = now - window
            valid_requests = [(ts, count) for ts, count in client_data['requests'] if ts > cutoff]
            total_requests = sum(count for _, count in valid_requests)
            
            if total_requests >= limit:
                oldest_ts = min(ts for ts, _ in valid_requests)
                retry_after = max(1, int(oldest_ts + window - now) + 1)
                return False, 0, retry_after
            
            return True, limit - total_requests, 0
    
    def consume(self, client_ip, endpoint=None, window=60):
        """
        Record one request in the client's sliding window.
        
        ``peek`` decides and ``consume`` records, so a caller can count only the
        requests it considers failures.
        """
        client_id = self._get_client_id(client_ip, endpoint)
        now = time.time()
        if window > self._observed_window:
            self._observed_window = window
        
        with self._lock:
            if client_id not in self._cache:
                self._cache[client_id] = {
                    'count': 1,
                    'first_request': now,
                    'last_request': now,
                    'requests': [(now, 1)]
                }
                self._miss_count += 1
                self._evict_lru_if_needed()
                return
            
            self._cache.move_to_end(client_id)
            client_data = self._cache[client_id]
            self._hit_count += 1
            
            cutoff = now - window
            valid_requests = [(ts, count) for ts, count in client_data['requests'] if ts > cutoff]
            valid_requests.append((now, 1))
            client_data['requests'] = valid_requests
            client_data['count'] = sum(count for _, count in valid_requests)
            client_data['last_request'] = now
    
    def check(self, client_ip, endpoint=None, limit=5, window=60):
        """
        Check the limit and record the request when it is allowed.
        
        Args:
            client_ip: Client IP address
            endpoint: Endpoint name for per-endpoint limits
            limit: Maximum number of requests allowed
            window: Time window in seconds
            
        Returns:
            tuple: (allowed, remaining_attempts, retry_after_seconds)
        """
        allowed, remaining, retry_after = self.peek(client_ip, endpoint, limit, window)
        if not allowed:
            return False, 0, retry_after
        self.consume(client_ip, endpoint, window)
        return True, max(0, remaining - 1), 0
    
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


_rate_limiter = None


def get_rate_limiter():
    """Get or create the global rate limiter instance"""
    global _rate_limiter
    if _rate_limiter is None:
        max_cache_size = int(os.environ.get('RATE_LIMITER_MAX_CACHE', 10000))
        cleanup_interval = int(os.environ.get('RATE_LIMITER_CLEANUP_INTERVAL', 300))
        _rate_limiter = RateLimiter(max_cache_size=max_cache_size, cleanup_interval=cleanup_interval)
    return _rate_limiter


def rate_limit(limit=5, window=60, count_failures_only=False):
    """
    Rate limiting decorator with sliding window algorithm.
    
    Args:
        limit: Maximum number of requests allowed
        window: Time window in seconds
        count_failures_only: Record only responses with a status of 400 or above.
            Login uses this: staff may switch users as often as a busy shift needs,
            while wrong PINs are still throttled.
    
    Usage:
        @bp.route('/api/login')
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
            
            # Decide first, record later: a successful login must not spend quota.
            limiter = get_rate_limiter()
            allowed, remaining, retry_after = limiter.peek(
                client_ip=client_ip,
                endpoint=endpoint_name,
                limit=limit,
                window=window
            )
            
            # Add rate limit headers to response
            def add_rate_limit_headers(response):
                if hasattr(response, 'headers'):
                    response.headers['X-RateLimit-Limit'] = str(limit)
                    response.headers['X-RateLimit-Remaining'] = str(max(0, remaining))
                    if not allowed:
                        response.headers['Retry-After'] = str(retry_after)
                return response
            
            if not allowed:
                logger.warning(f"Rate limit exceeded for {client_ip} on {endpoint_name}")
                # Build the response first: the tuple below has no .headers, which
                # used to drop Retry-After from every 429.
                response = jsonify({
                    'success': False,
                    'error': f'Too many requests. Please try again in {retry_after} seconds.',
                    'retry_after': retry_after
                })
                response.status_code = 429
                return add_rate_limit_headers(response)
            
            # Execute the actual function
            result = f(*args, **kwargs)
            
            status = result[1] if isinstance(result, tuple) and len(result) > 1 else getattr(result, 'status_code', 200)
            if not count_failures_only or status >= 400:
                limiter.consume(client_ip=client_ip, endpoint=endpoint_name, window=window)
                remaining = max(0, remaining - 1)
            
            # Handle tuple responses (response, status_code)
            if isinstance(result, tuple):
                return add_rate_limit_headers(result[0]), result[1]
            
            return add_rate_limit_headers(result)
        
        return decorated_function
    return decorator


# bcrypt cost. A 6-8 digit PIN has little entropy, so the work factor is what
# makes a stolen hash expensive to attack, not the PIN length. The stored hash
# carries its own algorithm marker ($2b$) and cost, so a future change can
# detect and upgrade old rows.
BCRYPT_ROUNDS = 12


def _legacy_sha256_pin(pin):
    """The old fixed-salt SHA-256 scheme, kept only for verification."""
    return hashlib.sha256(f"{pin}POS-System-v1".encode()).hexdigest()


def _is_bcrypt_hash(value):
    return (
        isinstance(value, str)
        and value.startswith(('$2a$', '$2b$', '$2y$'))
        and len(value) == 60
    )


def _is_legacy_sha256_hash(value):
    return (
        isinstance(value, str)
        and len(value) == 64
        and all(c in '0123456789abcdef' for c in value.lower())
    )


def hash_pin(pin):
    """Hash a PIN with bcrypt (cost 12, per-hash salt)."""
    return bcrypt.hashpw(
        pin.encode('utf-8'), bcrypt.gensalt(rounds=BCRYPT_ROUNDS)
    ).decode('utf-8')


def verify_pin(pin, stored_hash):
    """Check a PIN against a stored hash in any supported format.

    Accepts the current bcrypt format and the legacy SHA-256 hex format, so
    existing users keep their PIN. Never raises on malformed stored values.
    """
    try:
        if not isinstance(pin, str) or not isinstance(stored_hash, str):
            return False
        if _is_bcrypt_hash(stored_hash):
            return bcrypt.checkpw(
                pin.encode('utf-8'), stored_hash.encode('utf-8')
            )
        if _is_legacy_sha256_hash(stored_hash):
            return hmac.compare_digest(
                _legacy_sha256_pin(pin), stored_hash.lower()
            )
        return False
    except (ValueError, TypeError):
        return False


def pin_needs_rehash(stored_hash):
    """True when a stored hash is not the current format or cost."""
    if not _is_bcrypt_hash(stored_hash):
        return True
    try:
        return int(stored_hash.split('$')[2]) < BCRYPT_ROUNDS
    except (IndexError, ValueError):
        return True


def pin_hash_in_use(cur, pin, exclude_user_id=None):
    """True when another user already has this PIN.

    Salted hashes cannot be compared with SQL equality, so every stored hash is
    verified with the same helper. The user table is small.
    """
    if exclude_user_id is None:
        cur.execute("SELECT id, pin_hash FROM users")
    else:
        cur.execute(
            "SELECT id, pin_hash FROM users WHERE id != %s", (exclude_user_id,)
        )
    for row in cur.fetchall():
        if verify_pin(pin, row['pin_hash']):
            return True
    return False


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
