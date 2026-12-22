"""Phase 12 step 2: kitchen station CRUD.

Covers listing, creation (default rules), update, the delete guards, branch
scoping and permissions. Writes and removes its own stations, menu items and
kitchen tickets:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_kitchen_stations_phase12 -v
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the kitchen station tests')
class KitchenStationApiTest(unittest.TestCase):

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
        cls.main_station = cls._default_station()
        if not cls.main_station:
            raise unittest.SkipTest('branch has no default kitchen station')

    @classmethod
    def _default_station(cls):
        response = cls.client.get('/api/kitchen-stations')
        if response.status_code != 200:
            return None
        for station in response.get_json().get('stations') or []:
            if station.get('is_default'):
                return station
        return None

    # ---- helpers -------------------------------------------------------

    def setUp(self):
        self.created = []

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

    def unique_code(self):
        return 'T' + uuid.uuid4().hex[:6].upper()

    def create_station(self, **overrides):
        payload = {
            'name': f'Station {uuid.uuid4().hex[:6]}',
            'code': self.unique_code(),
        }
        payload.update(overrides)
        response = self.client.post('/api/kitchen-stations', json=payload)
        if response.status_code == 200:
            self.created.append(response.get_json()['id'])
        return response

    def restore_default(self):
        """Leave the branch with its Kitchen station as default."""
        current = self._default_station()
        if current:
            return
        self.db_execute(
            "UPDATE kitchen_stations SET is_default = TRUE "
            "WHERE id = %s AND branch_id = %s",
            (self.main_station['id'], self.branch_id),
        )

    def tearDown(self):
        self.restore_default()
        for station_id in self.created:
            response = self.client.delete(f'/api/kitchen-stations/{station_id}')
            if response.status_code != 200:
                # Used by a fixture that already cleaned itself, or left over
                # from a failing assertion: remove it directly.
                self.db_execute("DELETE FROM kitchen_stations WHERE id = %s", (station_id,))
        self.db_execute(
            "DELETE FROM kitchen_orders WHERE items::text LIKE %s",
            ('%T12-STATION-%',),
        )

    # ---- read ----------------------------------------------------------

    def test_list_has_one_default_kitchen(self):
        response = self.client.get('/api/kitchen-stations')
        self.assertEqual(response.status_code, 200)
        payload = response.get_json()
        self.assertTrue(payload['success'])
        stations = payload['stations']
        defaults = [s for s in stations if s['is_default']]
        self.assertEqual(len(defaults), 1, stations)
        self.assertEqual(defaults[0]['code'], 'MAIN')
        self.assertEqual(defaults[0]['name'], 'Kitchen')
        self.assertIn('item_count', defaults[0])

    # ---- create / update ----------------------------------------------

    def test_create_station_is_not_default(self):
        response = self.create_station(name='Grill Test')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = response.get_json()
        self.assertTrue(payload['success'])
        self.assertFalse(payload['is_default'])
        self.assertTrue(payload['id'])

        listed = self.client.get('/api/kitchen-stations').get_json()['stations']
        created = next(s for s in listed if s['id'] == payload['id'])
        self.assertEqual(created['name'], 'Grill Test')
        self.assertFalse(created['is_default'])

    def test_first_station_in_a_branch_becomes_default(self):
        code = f'B{uuid.uuid4().hex[:5].upper()}'
        row = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('T12 Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'T12-{code}',),
        )
        branch_id = row['id']
        try:
            with self.client.session_transaction() as session:
                original = session.get('branch_id')
                session['branch_id'] = branch_id
            try:
                response = self.create_station(name='Only Station', code='ONLY')
                self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
                self.assertTrue(response.get_json()['is_default'])
                listed = self.client.get('/api/kitchen-stations').get_json()['stations']
                self.assertEqual([s['code'] for s in listed], ['ONLY'])
            finally:
                with self.client.session_transaction() as session:
                    session['branch_id'] = original
        finally:
            self.db_execute("DELETE FROM branches WHERE id = %s", (branch_id,))

    def test_update_name_order_and_default(self):
        created = self.create_station(name='Grill Test').get_json()
        station_id = created['id']

        response = self.client.put(
            f'/api/kitchen-stations/{station_id}',
            json={'name': 'Grill Line', 'sort_order': 5},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        response = self.client.put(
            f'/api/kitchen-stations/{station_id}',
            json={'is_default': True},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        listed = self.client.get('/api/kitchen-stations').get_json()['stations']
        defaults = [s for s in listed if s['is_default']]
        self.assertEqual([s['id'] for s in defaults], [station_id])
        updated = next(s for s in listed if s['id'] == station_id)
        self.assertEqual(updated['name'], 'Grill Line')
        self.assertEqual(updated['sort_order'], 5)

        # Clearing the default directly is refused; set another station instead.
        response = self.client.put(
            f'/api/kitchen-stations/{station_id}',
            json={'is_default': False},
        )
        self.assertEqual(response.status_code, 400)

        # Restore the Kitchen station as default so the delete guard can run.
        response = self.client.put(
            f"/api/kitchen-stations/{self.main_station['id']}",
            json={'is_default': True},
        )
        self.assertEqual(response.status_code, 200)

    def test_inactive_station_cannot_become_default(self):
        created = self.create_station(name='Inactive Bar', code='INAC1').get_json()
        station_id = created['id']

        response = self.client.put(
            f'/api/kitchen-stations/{station_id}',
            json={'is_active': False},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        response = self.client.put(
            f'/api/kitchen-stations/{station_id}',
            json={'is_default': True},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('activate', response.get_json()['error'].lower())

        response = self.client.put(
            f'/api/kitchen-stations/{station_id}',
            json={'is_active': True},
        )
        self.assertEqual(response.status_code, 200)

    def test_duplicate_name_or_code_is_rejected(self):
        created = self.create_station(name='Cold Kitchen', code='COLD1')
        self.assertEqual(created.status_code, 200)

        same_code = self.create_station(name='Another Name', code='COLD1')
        self.assertEqual(same_code.status_code, 400)

        same_name = self.create_station(name='Cold Kitchen', code='COLD2')
        self.assertEqual(same_name.status_code, 400)

    def test_invalid_code_is_rejected(self):
        response = self.create_station(name='Bad Code', code='no spaces!')
        self.assertEqual(response.status_code, 400)
        self.assertIn('code', response.get_json()['error'].lower())

    # ---- delete guards -------------------------------------------------

    def test_default_station_cannot_be_deleted(self):
        response = self.client.delete(f"/api/kitchen-stations/{self.main_station['id']}")
        self.assertEqual(response.status_code, 409)
        self.assertIn('default', response.get_json()['error'].lower())

    def test_unknown_station_returns_404(self):
        response = self.client.delete('/api/kitchen-stations/999999')
        self.assertEqual(response.status_code, 404)

    def test_delete_blocked_by_menu_item_and_open_ticket(self):
        created = self.create_station(name='Bar Test', code='BART1').get_json()
        station_id = created['id']

        item = self.client.post('/api/menu-items', json={
            'name': f'T12 Item {uuid.uuid4().hex[:6]}',
            'price': 120,
            'category': 'Drinks',
        }).get_json()
        item_id = item['id']
        self.db_execute(
            "INSERT INTO menu_item_stations (menu_item_id, station_id) VALUES (%s, %s)",
            (item_id, station_id),
        )

        ticket = self.db_one(
            "INSERT INTO kitchen_orders (table_number, time, status, created_by, items, branch_id) "
            "VALUES ('Takeout', '09:00 AM', 'new', 'T12 Test', %s::jsonb, %s) RETURNING id",
            (
                '[{"name": "T12-STATION-Drink", "quantity": 1, "station_code": "BART1", '
                 '"station_name": "Bar Test", "station_status": {"BART1": "new"}}]',
                self.branch_id,
            ),
        )

        try:
            response = self.client.delete(f'/api/kitchen-stations/{station_id}')
            self.assertEqual(response.status_code, 409, response.get_data(as_text=True))
            payload = response.get_json()
            self.assertIn('1 menu item', payload['error'])
            self.assertIn('1 open ticket', payload['error'])
            self.assertEqual(payload['menu_items'], 1)
            self.assertEqual(payload['open_tickets'], 1)

            # Closed history must not block the delete.
            self.db_execute(
                "UPDATE kitchen_orders SET status = 'completed' WHERE id = %s",
                (ticket['id'],),
            )
            self.db_execute(
                "DELETE FROM menu_item_stations WHERE menu_item_id = %s",
                (item_id,),
            )

            response = self.client.delete(f'/api/kitchen-stations/{station_id}')
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        finally:
            self.db_execute("DELETE FROM kitchen_orders WHERE id = %s", (ticket['id'],))
            self.client.delete(f'/api/menu-items/{item_id}')

    # ---- permissions ---------------------------------------------------

    def test_cook_can_read_but_not_manage(self):
        cook = self.app.test_client()
        cook.post('/api/auth/login', json={'pin': PIN})
        with cook.session_transaction() as session:
            session['user_role'] = 'cook'
            session['permissions_granular'] = {
                'kitchen.view_orders': True,
                'kitchen.update_status': True,
            }

        self.assertEqual(cook.get('/api/kitchen-stations').status_code, 200)

        create = cook.post('/api/kitchen-stations', json={
            'name': 'Cook Station',
            'code': 'COOK1',
        })
        self.assertEqual(create.status_code, 403)

        update = cook.put(
            f"/api/kitchen-stations/{self.main_station['id']}",
            json={'name': 'Nope'},
        )
        self.assertEqual(update.status_code, 403)
        self.assertEqual(
            cook.delete(f"/api/kitchen-stations/{self.main_station['id']}").status_code,
            403,
        )


if __name__ == '__main__':
    unittest.main()
