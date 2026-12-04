"""Phase 2 of docs/TESTING_STRATEGY.md: the authorization matrix.

Three things are checked here.

1. **Classification is reviewed, not accidental.** Every ``/api`` route must be
   in exactly one bucket: permission-guarded, public, or login-only. The two
   allowlists below are the reviewed answer, so a new route that forgets its
   decorator fails the suite instead of shipping open.
2. **The gate holds for every role.** Each role template's permissions are
   derived from ``ROLE_TEMPLATES`` and every guarded endpoint is called with
   that session: the ones the template does not grant must answer 403.
3. **Declared permissions exist.** A typo in ``@permission_required('pos.prces_payment')``
   would lock everyone out silently; the key must exist in the permission map.

Denied calls never reach a handler, so they need no database. Allowed calls are
made with GET only, for the same reason (a handler for a write endpoint is
somebody else's test), and are skipped when PostgreSQL is unreachable.
"""
import pathlib
import re
import unittest

from app import create_app
from app.api.users import count_other_active_admins
from app.permissions import (
    CATEGORY_PERMISSION_KEYS,
    ROLE_TEMPLATES,
    build_legacy_permissions,
    category_allows,
    get_permissions_for_template,
)
from db import get_db_connection, release_db_connection

# Reachable without a session, by design:
#   login/logout/me      - they define the session
#   health               - load balancer probe, no data
#   setup/status, init   - first-run wizard runs before any user exists
#   restaurant/info      - the login screen shows the restaurant name
#   mpesa/callback       - Safaricom posts to it, it cannot carry a cookie
PUBLIC_ENDPOINTS = {
    ('POST', '/api/auth/login'),
    ('POST', '/api/auth/logout'),
    ('GET', '/api/auth/me'),
    ('GET', '/api/health'),
    ('POST', '/api/mpesa/callback'),
    ('GET', '/api/restaurant/info'),
    ('POST', '/api/setup/init'),
    ('GET', '/api/setup/status'),
}

# Session required, no specific permission. Each entry is a deliberate choice;
# adding one means asking whether a permission should gate it instead.
LOGIN_ONLY_ENDPOINTS = {
    ('POST', '/api/auth/change-pin'),          # acts on your own PIN
    ('GET', '/api/auth/permissions'),          # describes your own session
    ('POST', '/api/branches/<int:branch_id>/switch'),   # self-service switch
    ('GET', '/api/health/db'),                 # connection probe only
    ('POST', '/api/mpesa/query-status'),       # reads back a payment you started
    ('GET', '/api/mpesa/status'),              # same
    ('GET', '/api/ngrok/detect'),              # hardware helper, no data
    ('POST', '/api/restaurant-tables/<int:table_id>/confirm-occupancy'),  # POS floor
    ('POST', '/api/restaurant-tables/<int:table_id>/reserve'),            # POS floor
    ('POST', '/api/restaurant-tables/reservation/keep-alive'),            # lock heartbeat
    ('POST', '/api/restaurant-tables/reservation/release'),               # lock cleanup
}

LEGACY_ROLE = {
    'admin': 'admin', 'manager': 'manager', 'supervisor': 'manager',
    'cashier': 'staff', 'cashier_senior': 'staff', 'cook': 'cook',
    'chef': 'cook', 'waiter': 'staff', 'bartender': 'staff',
    'stock_manager': 'manager', 'stock_assistant': 'staff',
    'accountant': 'staff', 'auditor': 'staff',
}


def concrete(path):
    """Replace every <converter:name> placeholder with a usable value."""
    return re.sub(r'<[^>]+>', '1', path)


def classify(app):
    """Map every (method, rule) to (bucket, value)."""
    table = {}
    for rule in app.url_map.iter_rules():
        path = str(rule)
        if not path.startswith('/api'):
            continue
        view = app.view_functions[rule.endpoint]
        permission = getattr(view, 'required_permission', None)
        any_permissions = getattr(view, 'required_any_permissions', None)
        if permission:
            bucket = ('perm', permission)
        elif any_permissions:
            bucket = ('any', any_permissions)
        elif getattr(view, 'requires_login', False):
            bucket = ('login', None)
        else:
            bucket = ('public', None)
        for method in rule.methods - {'HEAD', 'OPTIONS'}:
            table[(method, path)] = bucket
    return table


class RouteClassificationTest(unittest.TestCase):
    """Every /api route is in a bucket somebody chose."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.table = classify(cls.app)

    def test_public_set_is_the_reviewed_set(self):
        public = {key for key, (bucket, _) in self.table.items() if bucket == 'public'}
        self.assertEqual(public - PUBLIC_ENDPOINTS, set(),
                         'new endpoint reachable without a session')
        self.assertEqual(PUBLIC_ENDPOINTS - public, set(),
                         'endpoint listed as public is now guarded; update the list')

    def test_login_only_set_is_the_reviewed_set(self):
        login_only = {key for key, (bucket, _) in self.table.items() if bucket == 'login'}
        self.assertEqual(login_only - LOGIN_ONLY_ENDPOINTS, set(),
                         'new endpoint needs a permission or a reviewed exception')
        self.assertEqual(LOGIN_ONLY_ENDPOINTS - login_only, set(),
                         'endpoint is now permission-guarded; update the list')

    def test_declared_permissions_exist(self):
        known = {key for keys in CATEGORY_PERMISSION_KEYS.values() for key in keys}
        for (method, path), (bucket, value) in self.table.items():
            if bucket == 'perm':
                if '.' in value:
                    self.assertIn(value, known, f'{method} {path} requires unknown {value}')
                else:
                    self.assertIn(value, CATEGORY_PERMISSION_KEYS,
                                  f'{method} {path} requires unknown category {value}')
            elif bucket == 'any':
                for permission in value:
                    self.assertIn(permission, known, f'{method} {path} requires unknown {permission}')

    def test_no_permission_is_declared_for_a_nonexistent_route(self):
        """Guards on the matrix itself: the app really has the routes we test."""
        self.assertGreater(len(self.table), 50)


class UnauthenticatedTest(unittest.TestCase):
    """Nothing but the public set answers without a session."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.table = classify(cls.app)

    def test_every_guarded_endpoint_is_401_without_a_session(self):
        for (method, path), (bucket, _) in sorted(self.table.items()):
            if bucket == 'public':
                continue
            with self.subTest(method=method, path=path):
                response = self.client.open(concrete(path), method=method)
                self.assertEqual(response.status_code, 401, response.get_data(as_text=True))


class RoleMatrixTest(unittest.TestCase):
    """Each role template against each guarded endpoint."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.table = classify(cls.app)
        cls.database = database_available()

    def session_client(self, role):
        client = self.app.test_client()
        permissions = get_permissions_for_template(role)
        legacy = LEGACY_ROLE[role]
        with client.session_transaction() as session:
            session['user_id'] = 424242
            session['user_name'] = f'matrix-{role}'
            session['user_role'] = legacy
            session['role_template'] = role
            session['permissions_granular'] = permissions
            session['permissions'] = build_legacy_permissions(permissions, legacy)
        return client, permissions

    @staticmethod
    def is_allowed(role, permissions, bucket, value):
        if role == 'admin':
            return True
        if bucket == 'perm':
            if '.' in value:
                return bool(permissions.get(value, False))
            return category_allows(permissions, value)
        if bucket == 'any':
            return any(permissions.get(permission, False) for permission in value)
        return True

    def test_roles_are_denied_what_their_template_lacks(self):
        for role in ROLE_TEMPLATES:
            client, permissions = self.session_client(role)
            for (method, path), (bucket, value) in sorted(self.table.items()):
                if bucket == 'public':
                    continue
                if self.is_allowed(role, permissions, bucket, value):
                    continue
                with self.subTest(role=role, method=method, path=path):
                    response = client.open(concrete(path), method=method)
                    self.assertEqual(response.status_code, 403,
                                     f'{role} reached {method} {path}: {response.get_data(as_text=True)[:120]}')

    def test_allowed_get_endpoints_are_not_denied(self):
        """The other direction: a granted permission must actually open the gate."""
        if not self.database:
            self.skipTest('database unavailable')
        for role in ROLE_TEMPLATES:
            client, permissions = self.session_client(role)
            for (method, path), (bucket, value) in sorted(self.table.items()):
                if method != 'GET' or bucket == 'public':
                    continue
                if not self.is_allowed(role, permissions, bucket, value):
                    continue
                with self.subTest(role=role, path=path):
                    response = client.open(concrete(path), method=method)
                    self.assertNotEqual(response.status_code, 403,
                                        f'{role} was denied {path}')
                    self.assertLess(response.status_code, 500,
                                    f'{role} hit a server error on {path}: {response.get_data(as_text=True)[:160]}')

    def test_admin_is_never_denied(self):
        client, _ = self.session_client('admin')
        for (method, path), (bucket, _) in sorted(self.table.items()):
            if bucket == 'public' or method != 'GET':
                continue
            if not self.database:
                self.skipTest('database unavailable')
            with self.subTest(path=path):
                self.assertNotEqual(client.open(concrete(path), method=method).status_code, 403)


class LastAdminGuardTest(unittest.TestCase):
    """The count that keeps a self-locked-out system from happening."""

    class Cursor:
        def __init__(self, row):
            self.row = row
            self.calls = []

        def execute(self, sql, params=None):
            self.calls.append((sql, params))

        def fetchone(self):
            return self.row

    def test_counts_other_active_admins(self):
        cursor = self.Cursor({'n': 2})
        self.assertEqual(count_other_active_admins(cursor, 7), 2)

    def test_query_excludes_the_target_and_inactive_admins(self):
        cursor = self.Cursor({'n': 0})
        count_other_active_admins(cursor, 7)
        sql, params = cursor.calls[0]
        self.assertIn('is_active', sql)
        self.assertIn('role', sql)
        self.assertEqual(params, (7,))

    def test_missing_row_counts_as_zero(self):
        self.assertEqual(count_other_active_admins(self.Cursor(None), 7), 0)


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


class SelfPermissionEditTest(unittest.TestCase):
    """You may not strip your own permissions; that is how people lock out."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()

    def test_cannot_edit_own_permissions(self):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session['user_id'] = 424242
            session['user_name'] = 'self-editor'
            session['user_role'] = 'admin'
            session['permissions_granular'] = {'users.edit': True}
        response = client.put('/api/users/424242', json={'permissions_granular': {'users.edit': False}})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('own permissions', response.get_json()['error'])


class RolePreviewParityTest(unittest.TestCase):
    """The new-user form's preview must match the permissions login enforces.

    The form shows a category grid per role and sends ``role_template``; the
    backend then grants the template's permissions. When the two drift, an admin
    is shown a role weaker or stronger than what they are actually creating.
    """

    JS = pathlib.Path(__file__).resolve().parent.parent / 'static/js/features/08-users.js'

    @classmethod
    def setUpClass(cls):
        cls.source = cls.JS.read_text(encoding='utf-8')

    def role_to_template(self):
        block = re.search(r'const roleToTemplate = \{(.*?)\};', self.source, re.S)
        self.assertIsNotNone(block, 'roleToTemplate map not found in 08-users.js')
        return dict(re.findall(r'(\w+):\s*"(\w+)"', block.group(1)))

    def previews(self):
        found = {}
        # Comments may sit between the case label and its return.
        for match in re.finditer(r'case "(\w+)":.*?return \{(.*?)\};', self.source, re.S):
            flags = dict(re.findall(r'(\w+):\s*(true|false)', match.group(2)))
            found[match.group(1)] = {key: value == 'true' for key, value in flags.items()}
        default = re.search(r'default:[^\n]*\n\s*return \{(.*?)\};', self.source, re.S)
        if default:
            flags = dict(re.findall(r'(\w+):\s*(true|false)', default.group(1)))
            found.setdefault('staff', {key: value == 'true' for key, value in flags.items()})
        return found

    def test_every_ui_role_maps_to_a_known_template(self):
        mapping = self.role_to_template()
        self.assertTrue(mapping, 'no role mappings found')
        for role, template in mapping.items():
            with self.subTest(role=role):
                self.assertIn(template, ROLE_TEMPLATES)

    def test_preview_matches_enforced_permissions(self):
        mapping = self.role_to_template()
        previews = self.previews()
        self.assertEqual(set(previews), set(mapping),
                         'every role in the dropdown needs a preview and a template')
        for role, preview in previews.items():
            with self.subTest(role=role):
                template = mapping.get(role)
                self.assertIsNotNone(template, f'{role} has no template mapping')
                enforced = build_legacy_permissions(
                    get_permissions_for_template(template), role
                )
                self.assertEqual(preview, enforced,
                                 f'{role} preview disagrees with template {template}')


if __name__ == '__main__':
    unittest.main()
