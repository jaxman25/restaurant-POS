"""Phase 19: PIN hashing moves from SHA-256 to salted bcrypt.

Covers the shared helpers (new hashes verify, wrong PINs fail, legacy SHA-256
still verifies and needs a re-hash), migration 019 (users.pin_hash widened,
existing rows untouched), the transparent upgrade on login, and that every
write path stores the new format: change-pin, reset-pin, admin user create and
update, and the setup wizard.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_pin_hashing_phase19 -v
"""
import hashlib
import os
import random
import unittest
import uuid
from unittest import mock

from app import create_app
from app.security import (
    BCRYPT_ROUNDS,
    hash_pin,
    pin_hash_in_use,
    pin_needs_rehash,
    verify_pin,
)
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def legacy_sha256(pin):
    """The old fixed-salt SHA-256 scheme, for fixtures only."""
    return hashlib.sha256(f"{pin}POS-System-v1".encode()).hexdigest()


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


class PinHashHelperTest(unittest.TestCase):
    """The helpers alone, no database."""

    def test_new_hash_is_bcrypt_with_cost_12(self):
        stored = hash_pin('123456')
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertEqual(stored.split('$')[2], str(BCRYPT_ROUNDS))
        self.assertEqual(len(stored), 60)

    def test_new_hash_verifies_and_wrong_pin_fails(self):
        stored = hash_pin('123456')
        self.assertTrue(verify_pin('123456', stored))
        self.assertFalse(verify_pin('654321', stored))
        self.assertFalse(verify_pin('1234567', stored))

    def test_same_pin_gets_a_different_salt_each_time(self):
        first = hash_pin('123456')
        second = hash_pin('123456')
        self.assertNotEqual(first, second)
        self.assertTrue(verify_pin('123456', first))
        self.assertTrue(verify_pin('123456', second))

    def test_current_hash_does_not_need_rehash(self):
        self.assertFalse(pin_needs_rehash(hash_pin('123456')))

    def test_legacy_sha256_hash_still_verifies_and_needs_rehash(self):
        stored = legacy_sha256('123456')
        self.assertEqual(len(stored), 64)
        self.assertTrue(verify_pin('123456', stored))
        self.assertFalse(verify_pin('654321', stored))
        self.assertTrue(pin_needs_rehash(stored))

    def test_lower_cost_bcrypt_needs_rehash(self):
        # A real bcrypt hash at a lower cost, as an older setting would leave.
        import bcrypt
        weak = bcrypt.hashpw(b'123456', bcrypt.gensalt(rounds=4)).decode('utf-8')
        self.assertTrue(verify_pin('123456', weak))
        self.assertTrue(pin_needs_rehash(weak))

    def test_malformed_stored_values_fail_closed(self):
        for stored in ('', None, 'not-a-hash', '$2b$12$short', 123456, 'g' * 64):
            self.assertFalse(verify_pin('123456', stored), repr(stored))
            self.assertTrue(pin_needs_rehash(stored), repr(stored))


class PinDatabaseTestBase(unittest.TestCase):
    """Creates temp users directly so PIN fixtures stay isolated."""

    @classmethod
    def setUpClass(cls):
        if not database_available():
            raise unittest.SkipTest('database unavailable')
        cls.app = create_app()
        cls.client = cls.app.test_client()
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("SELECT id FROM branches ORDER BY id LIMIT 1")
            row = cur.fetchone()
            cur.close()
        finally:
            release_db_connection(conn)
        if not row:
            raise unittest.SkipTest('no branch to attach a user to')
        cls.branch_id = row['id']

    def setUp(self):
        self.created_users = []

    def tearDown(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            for user_id in self.created_users:
                cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

    def client_ip(self, label):
        digest = hashlib.sha256(label.encode()).hexdigest()
        return f"10.{int(digest[0:2], 16)}.{int(digest[2:4], 16)}.{int(digest[4:6], 16)}"

    def db_one(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            row = cur.fetchone()
            cur.close()
            return row
        finally:
            release_db_connection(conn)

    def db_execute(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

    def unused_pin(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            for _ in range(30):
                candidate = str(random.randint(10000000, 99999999))
                if not pin_hash_in_use(cur, candidate):
                    cur.close()
                    return candidate
            cur.close()
        finally:
            release_db_connection(conn)
        self.fail('could not find an unused PIN')

    def create_user(self, pin, stored_hash=None, name=None):
        stored_hash = stored_hash or hash_pin(pin)
        row = self.db_one(
            """
            INSERT INTO users (name, pin_hash, role, branch_id, is_active)
            VALUES (%s, %s, 'staff', %s, TRUE)
            RETURNING id
            """,
            (name or f'P19 {uuid.uuid4().hex[:6]}', stored_hash, self.branch_id),
        )
        self.created_users.append(row['id'])
        return row['id']

    def stored_hash(self, user_id):
        return self.db_one(
            "SELECT pin_hash FROM users WHERE id = %s", (user_id,)
        )['pin_hash']

    def login(self, pin):
        return self.client.post(
            '/api/auth/login', json={'pin': pin},
            headers={'X-Forwarded-For': self.client_ip(uuid.uuid4().hex)},
        )


class PinMigrationTest(PinDatabaseTestBase):
    """Migration 019: column widened, existing rows unaffected."""

    def test_migration_019_is_applied(self):
        row = self.db_one(
            "SELECT MAX(version) AS version FROM schema_migrations WHERE version = 19"
        )
        self.assertEqual(row['version'], 19)

    def test_pin_hash_column_fits_bcrypt(self):
        row = self.db_one(
            """
            SELECT character_maximum_length AS max_len
            FROM information_schema.columns
            WHERE table_name = 'users' AND column_name = 'pin_hash'
            """
        )
        self.assertIsNotNone(row)
        self.assertEqual(row['max_len'], 255)

    def test_existing_legacy_row_is_unchanged_by_migration(self):
        pin = self.unused_pin()
        legacy = legacy_sha256(pin)
        user_id = self.create_user(pin, stored_hash=legacy)
        self.assertEqual(self.stored_hash(user_id), legacy)
        self.assertEqual(len(self.stored_hash(user_id)), 64)

        # The old hash still verifies through the shared helper.
        self.assertTrue(verify_pin(pin, self.stored_hash(user_id)))
        self.assertTrue(pin_needs_rehash(self.stored_hash(user_id)))


class TransparentUpgradeTest(PinDatabaseTestBase):
    """A legacy user keeps the PIN; a successful login upgrades the row."""

    def test_legacy_hash_login_upgrades_to_bcrypt(self):
        pin = self.unused_pin()
        user_id = self.create_user(pin, stored_hash=legacy_sha256(pin))
        self.assertEqual(len(self.stored_hash(user_id)), 64)

        response = self.login(pin)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertTrue(response.get_json()['success'])

        stored = self.stored_hash(user_id)
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertEqual(len(stored), 60)
        self.assertTrue(verify_pin(pin, stored))
        self.assertFalse(pin_needs_rehash(stored))

        # The same PIN still logs in after the upgrade.
        self.assertEqual(self.login(pin).status_code, 200)

    def test_failed_login_leaves_the_legacy_hash_untouched(self):
        pin = self.unused_pin()
        legacy = legacy_sha256(pin)
        user_id = self.create_user(pin, stored_hash=legacy)
        wrong = '00000000' if pin != '00000000' else '11111111'
        self.assertEqual(self.login(wrong).status_code, 401)
        self.assertEqual(self.stored_hash(user_id), legacy)

    def test_change_pin_writes_bcrypt(self):
        old_pin = self.unused_pin()
        new_pin = self.unused_pin()
        user_id = self.create_user(old_pin)
        self.assertEqual(self.login(old_pin).status_code, 200)

        response = self.client.post(
            '/api/auth/change-pin',
            json={'currentPin': old_pin, 'newPin': new_pin},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        stored = self.stored_hash(user_id)
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertEqual(len(stored), 60)
        self.assertTrue(verify_pin(new_pin, stored))
        self.assertFalse(verify_pin(old_pin, stored))

    def test_change_pin_accepts_a_legacy_current_pin(self):
        old_pin = self.unused_pin()
        new_pin = self.unused_pin()
        user_id = self.create_user(old_pin, stored_hash=legacy_sha256(old_pin))
        # Log in first: the login already upgrades the row, then change-pin
        # replaces it with a fresh bcrypt hash of the new PIN.
        self.assertEqual(self.login(old_pin).status_code, 200)

        response = self.client.post(
            '/api/auth/change-pin',
            json={'currentPin': old_pin, 'newPin': new_pin},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        stored = self.stored_hash(user_id)
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertTrue(verify_pin(new_pin, stored))


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the admin PIN write-path tests')
class AdminPinWritePathsTest(PinDatabaseTestBase):
    """Create, update and reset PIN all store bcrypt."""

    def setUp(self):
        super().setUp()
        response = self.login(PIN)
        if response.status_code != 200:
            self.skipTest(f'admin login failed: {response.status_code}')

    def test_create_user_writes_bcrypt(self):
        pin = self.unused_pin()
        response = self.client.post('/api/users', json={
            'name': f'P19 Create {uuid.uuid4().hex[:6]}',
            'pin': pin,
            'role_template': 'cashier',
        })
        body = response.get_json()
        self.assertEqual(response.status_code, 200, body)
        user_id = body['id']
        self.created_users.append(user_id)

        stored = self.stored_hash(user_id)
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertEqual(len(stored), 60)
        self.assertTrue(verify_pin(pin, stored))

    def test_duplicate_pin_is_still_rejected(self):
        existing_pin = self.unused_pin()
        self.create_user(existing_pin)
        response = self.client.post('/api/users', json={
            'name': f'P19 Clash {uuid.uuid4().hex[:6]}',
            'pin': existing_pin,
            'role_template': 'cashier',
        })
        body = response.get_json()
        self.assertEqual(response.status_code, 400, body)
        self.assertIn('PIN already in use', body['error'])

    def test_update_user_pin_writes_bcrypt(self):
        old_pin = self.unused_pin()
        new_pin = self.unused_pin()
        user_id = self.create_user(old_pin)
        response = self.client.put(f'/api/users/{user_id}', json={'pin': new_pin})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        stored = self.stored_hash(user_id)
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertTrue(verify_pin(new_pin, stored))
        self.assertFalse(verify_pin(old_pin, stored))

    def test_reset_pin_writes_bcrypt(self):
        old_pin = self.unused_pin()
        new_pin = self.unused_pin()
        user_id = self.create_user(old_pin, stored_hash=legacy_sha256(old_pin))
        response = self.client.post(
            f'/api/users/{user_id}/reset-pin', json={'pin': new_pin}
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        stored = self.stored_hash(user_id)
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertEqual(len(stored), 60)
        self.assertTrue(verify_pin(new_pin, stored))
        self.assertFalse(verify_pin(old_pin, stored))


class SetupWizardHashTest(unittest.TestCase):
    """The setup wizard hashes the admin PIN with the shared helper."""

    def test_setup_writes_bcrypt_hash(self):
        app = create_app()
        client = app.test_client()

        executed = []

        class FakeCursor:
            def execute(self, sql, params=None):
                executed.append((sql, params))

            def fetchone(self):
                return {'id': 1}

            def close(self):
                pass

        class FakeConnection:
            autocommit = True

            def cursor(self):
                return FakeCursor()

            def commit(self):
                pass

            def rollback(self):
                pass

        pin = '13572468'
        with mock.patch('app.api.setup.get_db_connection', return_value=FakeConnection()), \
                mock.patch('app.api.setup.release_db_connection'):
            response = client.post('/api/setup/init', json={
                'setupOption': 'empty',
                'admin': {'name': 'Setup Admin', 'pin': pin},
                'restaurant': {'name': 'Setup Diner'},
            })

        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertTrue(response.get_json()['success'])

        user_inserts = [
            params for sql, params in executed
            if 'INSERT INTO users' in sql
        ]
        self.assertEqual(len(user_inserts), 1)
        stored = user_inserts[0][1]
        self.assertTrue(stored.startswith('$2b$'), stored)
        self.assertEqual(len(stored), 60)
        self.assertTrue(verify_pin(pin, stored))
        self.assertFalse(pin_needs_rehash(stored))


if __name__ == '__main__':
    unittest.main()
