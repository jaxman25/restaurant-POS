"""Locks the permission category map and the consolidated decorators.

`permission_required` is the legacy category-level gate; it must stay backed by
the same granular permissions as `granular_permission_required`, so these tests
pin both the mapping and the runtime behaviour.
"""
import unittest

from flask import Flask

from app.permissions import (
    CATEGORY_PERMISSION_KEYS,
    LEGACY_CATEGORY_ALIASES,
    PERMISSION_CATEGORIES,
    build_legacy_permissions,
    category_allows,
    permission_required,
)

# Deliberate snapshot: changing a category's permissions must be reviewed.
EXPECTED_CATEGORY_KEYS = {
    'pos': [
        'pos.add_to_cart', 'pos.apply_discount', 'pos.manage_customers',
        'pos.print_receipt', 'pos.process_payment', 'pos.view_menu',
        'pos.view_orders', 'pos.void_transaction',
    ],
    'kitchen': [
        'kitchen.add_notes', 'kitchen.print_tickets',
        'kitchen.update_status', 'kitchen.view_orders',
    ],
    'inventory': [
        'inventory.add', 'inventory.adjust', 'inventory.delete',
        'inventory.edit', 'inventory.export', 'inventory.receive',
        'inventory.set_reorder', 'inventory.view', 'inventory.view_transactions',
    ],
    'reports': [
        'reports.export', 'reports.print', 'reports.view_clv',
        'reports.view_customers', 'reports.view_financial',
        'reports.view_inventory', 'reports.view_sales', 'reports.view_staff',
    ],
    'settings': [
        'settings.backup', 'settings.currency', 'settings.hardware',
        'settings.kitchen_stations', 'settings.language', 'settings.restaurant',
        'settings.security', 'settings.tax',
    ],
    'users': [
        'users.assign_permissions', 'users.create', 'users.delete',
        'users.edit', 'users.manage_branch_access', 'users.reset_pin',
        'users.view',
    ],
    'menu': [
        'menu.create', 'menu.delete', 'menu.edit',
        'menu.manage_recipes', 'menu.view',
    ],
    'customers': [
        'customers.create', 'customers.delete', 'customers.edit',
        'customers.export', 'customers.manage_points', 'customers.view',
        'customers.view_clv',
    ],
    'branches': [
        'branches.create', 'branches.delete', 'branches.edit',
        'branches.switch', 'branches.view', 'branches.view_all',
    ],
    'tables': [
        'tables.create', 'tables.delete', 'tables.delete_cascade',
        'tables.edit', 'tables.manage_status', 'tables.view',
    ],
}

LEGACY_KEYS = {'pos', 'kitchen', 'inventory', 'reports', 'settings', 'manageUsers'}


class PermissionCategoryMapTest(unittest.TestCase):

    def test_category_keys_match_snapshot(self):
        actual = {name: sorted(keys) for name, keys in CATEGORY_PERMISSION_KEYS.items()}
        self.assertEqual(actual, EXPECTED_CATEGORY_KEYS)

    def test_keys_derive_from_permission_categories(self):
        """The map must be derived, never hand-maintained."""
        for name, data in PERMISSION_CATEGORIES.items():
            expected = [key for key, _ in data['permissions']]
            self.assertEqual(CATEGORY_PERMISSION_KEYS[name], expected)

    def test_no_permission_belongs_to_two_categories(self):
        seen = {}
        for name, keys in CATEGORY_PERMISSION_KEYS.items():
            for key in keys:
                self.assertNotIn(key, seen, f"{key} appears in {seen.get(key)} and {name}")
                seen[key] = name

    def test_legacy_aliases_resolve(self):
        self.assertEqual(LEGACY_CATEGORY_ALIASES['manageUsers'], 'users')
        for alias, target in LEGACY_CATEGORY_ALIASES.items():
            self.assertIn(target, CATEGORY_PERMISSION_KEYS, f"alias {alias} -> unknown {target}")


class CategoryAllowsTest(unittest.TestCase):

    def test_any_permission_in_category_grants_access(self):
        for category, keys in CATEGORY_PERMISSION_KEYS.items():
            self.assertFalse(category_allows({}, category), category)
            for key in keys:
                self.assertTrue(category_allows({key: True}, category),
                                f"{key} should grant {category}")

    def test_unrelated_permission_does_not_grant_access(self):
        self.assertFalse(category_allows({'pos.view_menu': True}, 'settings'))
        self.assertFalse(category_allows({'settings.tax': True}, 'pos'))

    def test_unknown_category_falls_back_to_literal_key(self):
        self.assertTrue(category_allows({'custom.key': True}, 'custom.key'))
        self.assertFalse(category_allows({}, 'custom.key'))


class LegacyPermissionsTest(unittest.TestCase):

    def test_returns_exactly_the_frontend_keys(self):
        flags = build_legacy_permissions({})
        self.assertEqual(set(flags), LEGACY_KEYS)
        self.assertFalse(any(flags.values()))

    def test_admin_gets_everything(self):
        flags = build_legacy_permissions({}, 'admin')
        self.assertTrue(all(flags.values()))

    def test_category_flags_follow_granular_permissions(self):
        flags = build_legacy_permissions({'settings.currency': True, 'reports.view_inventory': True})
        self.assertTrue(flags['settings'])
        self.assertTrue(flags['reports'])
        self.assertFalse(flags['pos'])

    def test_manage_users_alias_reads_users_permissions(self):
        self.assertTrue(build_legacy_permissions({'users.create': True})['manageUsers'])


class PermissionDecoratorTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.app = Flask(__name__)
        cls.app.secret_key = 'test'

        @cls.app.route('/category')
        @permission_required('settings')
        def category_route():
            return 'ok'

        @cls.app.route('/explicit')
        @permission_required('settings.hardware')
        def explicit_route():
            return 'ok'

    def call(self, path, granular=None, role='cashier', authenticated=True):
        with self.app.test_client() as client:
            if authenticated:
                with client.session_transaction() as session:
                    session['user_id'] = 1
                    session['user_name'] = 'tester'
                    session['user_role'] = role
                    session['permissions_granular'] = granular or {}
            return client.get(path).status_code

    def test_unauthenticated_is_401(self):
        self.assertEqual(self.call('/category', authenticated=False), 401)

    def test_category_gate_allows_any_permission_in_category(self):
        self.assertEqual(self.call('/category', {'settings.currency': True}), 200)

    def test_category_gate_denies_unrelated_permissions(self):
        self.assertEqual(self.call('/category', {'pos.view_menu': True}), 403)

    def test_category_gate_admin_bypass(self):
        self.assertEqual(self.call('/category', {}, role='admin'), 200)

    def test_explicit_permission_gate(self):
        self.assertEqual(self.call('/explicit', {'settings.hardware': True}), 200)
        self.assertEqual(self.call('/explicit', {'settings.currency': True}), 403)


if __name__ == '__main__':
    unittest.main()
