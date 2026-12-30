"""Kitchen Stations v2 B2: per-user default KDS station.

Covers migration 017 (users.default_station_id, ON DELETE SET NULL),
PUT /api/users/<id> validation (branch scope, active only), clearing the
binding, GET /api/auth/me and the login response returning it, and the
users.edit permission (no new route).

    POS_SMOKE_PIN=123456 python -m unittest tests.test_user_default_station_phase17 -v
"""
import os
import random
import unittest
import uuid

from app import create_app
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the default station tests')
class UserDefaultStationTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        if not database_available():
            raise unittest.SkipTest('database unavailable')
        cls.app = create_app()
        cls.client = cls.app.test_client()
        response = cls.client.post('/api/auth/login', json={'pin': PIN})
        if response.status_code != 200:
            raise unittest.SkipTest(f'login failed: {response.status_code}')
        with cls.client.session_transaction() as session:
            cls.admin_id = session.get('user_id')
            cls.branch_id = session.get('branch_id')
        cls.original_admin_default = cls.client.get('/api/auth/me').get_json()[
            'user'
        ].get('default_station_id')

    # ---- helpers -------------------------------------------------------

    def setUp(self):
        self.created_stations = []
        self.created_users = []
        self.station_id = self.create_station().get_json()['id']
        self.other_branch_station_id = None
        self.temp_branch_id = None

    def tearDown(self):
        # Admin default station back exactly as it was.
        self.client.put(
            f'/api/users/{self.admin_id}',
            json={'default_station_id': self.original_admin_default},
        )
        for user_id in self.created_users:
            self.client.delete(f'/api/users/{user_id}')
        for station_id in self.created_stations:
            response = self.client.delete(f'/api/kitchen-stations/{station_id}')
            if response.status_code != 200:
                self.db_execute(
                    "DELETE FROM kitchen_stations WHERE id = %s", (station_id,)
                )
        if self.other_branch_station_id:
            self.db_execute(
                "DELETE FROM kitchen_stations WHERE id = %s",
                (self.other_branch_station_id,),
            )
        if self.temp_branch_id:
            self.db_execute(
                "DELETE FROM branches WHERE id = %s", (self.temp_branch_id,)
            )

    def db_one(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            row = cur.fetchone()
            conn.commit()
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

    def create_station(self, branch_id=None):
        if branch_id is None:
            response = self.client.post(
                '/api/kitchen-stations',
                json={
                    'name': f'Default {uuid.uuid4().hex[:6]}',
                    'code': 'D' + uuid.uuid4().hex[:6].upper(),
                },
            )
            if response.status_code == 200:
                self.created_stations.append(response.get_json()['id'])
            return response
        # A station in another branch, inserted directly (the API is branch-scoped).
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO kitchen_stations (branch_id, name, code) "
                "VALUES (%s, %s, %s) RETURNING id",
                (
                    branch_id,
                    f'Other {uuid.uuid4().hex[:6]}',
                    'O' + uuid.uuid4().hex[:6].upper(),
                ),
            )
            station_id = cur.fetchone()['id']
            conn.commit()
            cur.close()
            return station_id
        finally:
            release_db_connection(conn)

    def create_user(self):
        payload = {
            'name': f'Default Station User {uuid.uuid4().hex[:6]}',
            'pin': str(random.randint(1000000, 9999999)),
            'role_template': 'cook',
        }
        response = self.client.post('/api/users', json=payload)
        if response.status_code != 200:
            self.skipTest(
                'could not create a temp user: ' + response.get_data(as_text=True)
            )
        user_id = response.get_json()['id']
        self.created_users.append(user_id)
        return user_id

    def put_user(self, user_id, payload):
        return self.client.put(f'/api/users/{user_id}', json=payload)

    def user_row(self, user_id):
        return self.db_one(
            "SELECT default_station_id FROM users WHERE id = %s", (user_id,)
        )

    # ---- migration -----------------------------------------------------

    def test_migration_017_column_and_fk(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("""
                SELECT column_name, is_nullable
                FROM information_schema.columns
                WHERE table_name = 'users' AND column_name = 'default_station_id'
            """)
            columns = cur.fetchall()
            cur.close()
        finally:
            release_db_connection(conn)
        self.assertEqual(len(columns), 1)
        self.assertEqual(columns[0]['is_nullable'], 'YES')

        # The foreign key deletes to NULL, not to a dangling id.
        fk = self.db_one("""
            SELECT rc.delete_rule, ccu.table_name AS ref_table
            FROM information_schema.table_constraints tc
            JOIN information_schema.constraint_column_usage ccu
              ON ccu.constraint_name = tc.constraint_name
             AND ccu.table_schema = tc.table_schema
            JOIN information_schema.referential_constraints rc
              ON rc.constraint_name = tc.constraint_name
             AND rc.constraint_schema = tc.table_schema
            WHERE tc.table_name = 'users'
              AND tc.constraint_type = 'FOREIGN KEY'
              AND ccu.table_name = 'kitchen_stations'
            LIMIT 1
        """)
        self.assertIsNotNone(fk)
        self.assertEqual(fk['delete_rule'], 'SET NULL')

        row = self.db_one(
            "SELECT MAX(version) AS version FROM schema_migrations WHERE version = 17"
        )
        self.assertEqual(row['version'], 17)

    # ---- PUT validation ------------------------------------------------

    def test_put_stores_and_clears_default_station(self):
        user_id = self.create_user()
        response = self.put_user(user_id, {'default_station_id': self.station_id})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(
            self.user_row(user_id)['default_station_id'], self.station_id
        )

        # Listed for the Settings -> Users form.
        listed = self.client.get('/api/users').get_json()['users']
        found = next(u for u in listed if u['id'] == user_id)
        self.assertEqual(found['default_station_id'], self.station_id)

        # Empty string clears it to All stations.
        response = self.put_user(user_id, {'default_station_id': ''})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertIsNone(self.user_row(user_id)['default_station_id'])

        # Null also clears it.
        self.put_user(user_id, {'default_station_id': self.station_id})
        response = self.put_user(user_id, {'default_station_id': None})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertIsNone(self.user_row(user_id)['default_station_id'])

    def test_put_rejects_a_station_from_another_branch(self):
        user_id = self.create_user()
        other_branch = self.db_one(
            "SELECT id FROM branches WHERE id <> %s ORDER BY id LIMIT 1",
            (self.branch_id,),
        )
        if other_branch:
            other_branch_id = other_branch['id']
        else:
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute(
                    "INSERT INTO branches (name, code) VALUES (%s, %s) RETURNING id",
                    (f'Other {uuid.uuid4().hex[:6]}', 'OB' + uuid.uuid4().hex[:6].upper()),
                )
                other_branch_id = cur.fetchone()['id']
                conn.commit()
                cur.close()
            finally:
                release_db_connection(conn)
            self.temp_branch_id = other_branch_id
        self.other_branch_station_id = self.create_station(
            branch_id=other_branch_id
        )
        response = self.put_user(
            user_id, {'default_station_id': self.other_branch_station_id}
        )
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('branch', response.get_json()['error'].lower())
        self.assertIsNone(self.user_row(user_id)['default_station_id'])

    def test_put_rejects_an_inactive_station(self):
        user_id = self.create_user()
        response = self.client.put(
            f'/api/kitchen-stations/{self.station_id}', json={'is_active': False}
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        response = self.put_user(user_id, {'default_station_id': self.station_id})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('active', response.get_json()['error'].lower())
        self.assertIsNone(self.user_row(user_id)['default_station_id'])

    def test_put_rejects_a_bad_value(self):
        user_id = self.create_user()
        response = self.put_user(user_id, {'default_station_id': 'not a station'})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('default_station_id', response.get_json()['error'])

    # ---- me and login --------------------------------------------------

    def test_me_and_login_return_default_station_id(self):
        response = self.put_user(
            self.admin_id, {'default_station_id': self.station_id}
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        me = self.client.get('/api/auth/me').get_json()
        self.assertEqual(me['user']['default_station_id'], self.station_id)

        login = self.client.post('/api/auth/login', json={'pin': PIN})
        self.assertEqual(login.status_code, 200, login.get_data(as_text=True))
        self.assertEqual(
            login.get_json()['user']['default_station_id'], self.station_id
        )

    def test_me_has_null_when_no_default(self):
        self.put_user(self.admin_id, {'default_station_id': None})
        me = self.client.get('/api/auth/me').get_json()
        self.assertIn('default_station_id', me['user'])
        self.assertIsNone(me['user']['default_station_id'])

    # ---- permissions ---------------------------------------------------

    def test_default_station_needs_users_edit(self):
        cook = self.app.test_client()
        with cook.session_transaction() as session:
            session['user_id'] = 1
            session['user_name'] = 'cook'
            session['user_role'] = 'cook'
            session['permissions_granular'] = {
                'kitchen.view_orders': True,
                'kitchen.update_status': True,
            }
            session['branch_id'] = self.branch_id

        response = cook.put(
            f'/api/users/{self.admin_id}',
            json={'default_station_id': self.station_id},
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn('users.edit', response.get_json()['error'])


if __name__ == '__main__':
    unittest.main()
