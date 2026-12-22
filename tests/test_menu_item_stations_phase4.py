"""Step 4: menu item -> kitchen station mapping.

Covers the stations join on GET, the default-station fallback on POST, the
replace endpoint, the one-station limit for the first version, branch scoping
and the menu.edit permission. Creates and removes its own stations and menu
items in the live database:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_menu_item_stations_phase4 -v
"""
import os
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the menu item station tests')
class MenuItemStationApiTest(unittest.TestCase):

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
            cls.branch_id = session.get('branch_id')

        stations = cls.client.get('/api/kitchen-stations').get_json().get('stations') or []
        cls.default_station = next((s for s in stations if s.get('is_default')), None)
        if not cls.default_station:
            raise unittest.SkipTest('branch has no default kitchen station')

    # ---- helpers -------------------------------------------------------

    def setUp(self):
        self.created_stations = []
        self.created_items = []

    def tearDown(self):
        for item_id in self.created_items:
            response = self.client.delete(f'/api/menu-items/{item_id}')
            if response.status_code != 200:
                self.db_execute('DELETE FROM menu_items WHERE id = %s', (item_id,))
        for station_id in self.created_stations:
            response = self.client.delete(f'/api/kitchen-stations/{station_id}')
            if response.status_code != 200:
                self.db_execute('DELETE FROM kitchen_stations WHERE id = %s', (station_id,))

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

    def create_station(self, name=None, code=None):
        station_name = name or f'Map Station {uuid.uuid4().hex[:6]}'
        station_code = code or ('M' + uuid.uuid4().hex[:6].upper())
        response = self.client.post('/api/kitchen-stations', json={
            'name': station_name,
            'code': station_code,
        })
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        station_id = response.get_json()['id']
        self.created_stations.append(station_id)
        return {'id': station_id, 'name': station_name, 'code': station_code}

    def create_item(self, station_ids=None):
        payload = {
            'name': f'Map Item {uuid.uuid4().hex[:8]}',
            'price': 250,
            'category': 'Mains',
        }
        if station_ids is not None:
            payload['station_ids'] = station_ids
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.created_items.append(item_id)
        return item_id

    def listed_item(self, item_id):
        response = self.client.get('/api/menu-items')
        self.assertEqual(response.status_code, 200)
        for item in response.get_json()['items']:
            if item['id'] == item_id:
                return item
        self.fail(f'menu item {item_id} not in GET /api/menu-items')

    # ---- read ----------------------------------------------------------

    def test_get_lists_stations_per_item(self):
        station = self.create_station()
        item_id = self.create_item([station['id']])

        item = self.listed_item(item_id)
        self.assertEqual(
            item['stations'],
            [{'id': station['id'], 'name': station['name'], 'code': station['code']}],
        )

        # Every other item still has a list, not a missing key.
        for other in self.client.get('/api/menu-items').get_json()['items']:
            self.assertIsInstance(other['stations'], list)

    # ---- create --------------------------------------------------------

    def test_post_defaults_to_branch_default_station(self):
        item_id = self.create_item()
        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [self.default_station['id']])

        # An explicit empty list is the same as omitting the field.
        empty_item_id = self.create_item([])
        empty_item = self.listed_item(empty_item_id)
        self.assertEqual([s['id'] for s in empty_item['stations']], [self.default_station['id']])

    def test_post_rejects_more_than_one_station(self):
        first = self.create_station()
        second = self.create_station()
        response = self.client.post('/api/menu-items', json={
            'name': f'Map Item {uuid.uuid4().hex[:8]}',
            'price': 100,
            'category': 'Sides',
            'station_ids': [first['id'], second['id']],
        })
        self.assertEqual(response.status_code, 400)
        self.assertIn('one station', response.get_json()['error'])

    # ---- replace -------------------------------------------------------

    def test_put_replaces_the_item_station(self):
        first = self.create_station()
        second = self.create_station()
        item_id = self.create_item([first['id']])

        response = self.client.put(
            f'/api/menu-items/{item_id}/stations',
            json={'station_ids': [second['id']]},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual([s['id'] for s in response.get_json()['stations']], [second['id']])

        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [second['id']])

        # An empty list restores the branch default station.
        response = self.client.put(
            f'/api/menu-items/{item_id}/stations',
            json={'station_ids': []},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [self.default_station['id']])

    def test_put_rejects_two_stations_and_unknown_station(self):
        first = self.create_station()
        second = self.create_station()
        item_id = self.create_item([first['id']])

        response = self.client.put(
            f'/api/menu-items/{item_id}/stations',
            json={'station_ids': [first['id'], second['id']]},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('one station', response.get_json()['error'])

        response = self.client.put(
            f'/api/menu-items/{item_id}/stations',
            json={'station_ids': [99999999]},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('not found', response.get_json()['error'].lower())

        # The failed calls left the original mapping in place.
        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [first['id']])

    # ---- branch scoping ------------------------------------------------

    def test_station_from_another_branch_is_rejected(self):
        other_branch = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('T4 Other Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'T4-{uuid.uuid4().hex[:6].upper()}',),
        )
        branch_id = other_branch['id']
        try:
            foreign_station = self.db_one(
                "INSERT INTO kitchen_stations (branch_id, name, code, is_default) "
                "VALUES (%s, 'Foreign Grill', %s, TRUE) RETURNING id",
                (branch_id, 'F' + uuid.uuid4().hex[:6].upper()),
            )
            foreign_id = foreign_station['id']

            item_id = self.create_item()

            response = self.client.post('/api/menu-items', json={
                'name': f'Map Item {uuid.uuid4().hex[:8]}',
                'price': 100,
                'category': 'Mains',
                'station_ids': [foreign_id],
            })
            self.assertEqual(response.status_code, 400)
            self.assertIn('this branch', response.get_json()['error'])

            response = self.client.put(
                f'/api/menu-items/{item_id}/stations',
                json={'station_ids': [foreign_id]},
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn('this branch', response.get_json()['error'])

            item = self.listed_item(item_id)
            self.assertEqual([s['id'] for s in item['stations']], [self.default_station['id']])
        finally:
            self.db_execute('DELETE FROM branches WHERE id = %s', (branch_id,))

    def test_item_from_another_branch_returns_404(self):
        other_branch = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('T4 Item Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'T4I-{uuid.uuid4().hex[:6].upper()}',),
        )
        branch_id = other_branch['id']
        try:
            foreign_item = self.db_one(
                "INSERT INTO menu_items (name, price, category, branch_id) "
                "VALUES (%s, 100, 'Mains', %s) RETURNING id",
                (f'Foreign Item {uuid.uuid4().hex[:6]}', branch_id),
            )
            response = self.client.put(
                f"/api/menu-items/{foreign_item['id']}/stations",
                json={'station_ids': [self.default_station['id']]},
            )
            self.assertEqual(response.status_code, 404)
        finally:
            self.db_execute('DELETE FROM branches WHERE id = %s', (branch_id,))

    # ---- permissions ---------------------------------------------------

    def test_put_requires_menu_edit(self):
        item_id = self.create_item()

        with self.app.test_client() as cashier:
            with cashier.session_transaction() as session:
                session['user_id'] = 1
                session['user_name'] = 'map-tester'
                session['user_role'] = 'cashier'
                session['branch_id'] = self.branch_id
                session['permissions_granular'] = {'menu.view': True}
            response = cashier.put(
                f'/api/menu-items/{item_id}/stations',
                json={'station_ids': [self.default_station['id']]},
            )
            self.assertEqual(response.status_code, 403)
            self.assertIn('menu.edit', response.get_json()['error'])


if __name__ == '__main__':
    unittest.main()
