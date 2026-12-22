"""Permission categories, role templates and access-control decorators."""
import json

from flask import jsonify, session
from functools import wraps

from app.logging_config import logger
from db import get_db_connection, release_db_connection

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
            ("settings.kitchen_stations", "Manage kitchen stations"),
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
            "settings.restaurant", "settings.tax", "settings.currency", "settings.hardware", "settings.kitchen_stations", "settings.language", "settings.security", "settings.backup",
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


# Category name -> the granular permissions that belong to it.
# Derived from PERMISSION_CATEGORIES so the two cannot drift apart.
CATEGORY_PERMISSION_KEYS = {
    category: [key for key, _ in data['permissions']]
    for category, data in PERMISSION_CATEGORIES.items()
}

# Legacy session['permissions'] keys kept for frontend compatibility.
LEGACY_CATEGORY_ALIASES = {
    'pos': 'pos',
    'kitchen': 'kitchen',
    'inventory': 'inventory',
    'reports': 'reports',
    'settings': 'settings',
    'manageUsers': 'users',
}


def category_allows(user_permissions, category):
    """True if the user holds ANY granular permission in this category."""
    category_key = LEGACY_CATEGORY_ALIASES.get(category, category)
    keys = CATEGORY_PERMISSION_KEYS.get(category_key)
    if keys is None:
        return bool(user_permissions.get(category, False))
    return any(user_permissions.get(key, False) for key in keys)


def build_legacy_permissions(user_permissions, user_role=None):
    """Build the category flags the frontend reads from session['permissions']."""
    flags = {
        alias: category_allows(user_permissions, alias)
        for alias in LEGACY_CATEGORY_ALIASES
    }
    if user_role == 'admin':
        flags = {key: True for key in flags}
    return flags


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
        decorated_function.required_permission = permission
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
            
            logger.warning(f"Permission denied for {session.get('user_name')}: none of {permissions}")
            return jsonify({'success': False, 'error': 'Permission denied'}), 403
        decorated_function.required_any_permissions = tuple(permissions)
        return decorated_function
    return decorator


def login_required(f):
    """Decorator to require login for routes"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'success': False, 'error': 'Not authenticated'}), 401
        return f(*args, **kwargs)
    decorated_function.requires_login = True
    return decorated_function


def permission_required(permission):
    """Category-level gate, backed by the same granular permissions.

    ``permission`` may be a category name (e.g. 'settings') or an explicit
    dot-notation permission (e.g. 'settings.hardware').
    """
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if 'user_id' not in session:
                return jsonify({'success': False, 'error': 'Not authenticated'}), 401

            user_permissions = session.get('permissions_granular', {})

            if session.get('user_role') == 'admin':
                return f(*args, **kwargs)

            if '.' in permission:
                allowed = bool(user_permissions.get(permission, False))
            else:
                allowed = category_allows(user_permissions, permission)

            if not allowed:
                logger.warning(f"Permission denied for {session.get('user_name')}: {permission}")
                return jsonify({'success': False, 'error': f'Permission denied: {permission}'}), 403

            return f(*args, **kwargs)
        decorated_function.required_permission = permission
        return decorated_function
    return decorator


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

