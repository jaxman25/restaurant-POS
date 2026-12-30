"""Kitchen Stations v2 B1: per-station printer routing.

Covers migration 016 (the printer columns), the GET payload (printer fields and
the branch fallback printer), PUT validation and trimming, a station with no
printer returning null, printer_type defaults, the branch fallback printer
stored through the existing station PUT (no new route), and the write
permission.

Printing itself is a browser preview only; physical printer output cannot be
verified here.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_printer_routing_phase16 -v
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the printer routing tests')
class PrinterRoutingTest(unittest.TestCase):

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
        active = [s for s in stations if s.get('is_active')]
        if not active:
            raise unittest.SkipTest('branch has no active kitchen station')
        cls.default_station = next((s for s in active if s.get('is_default')), active[0])

    # ---- helpers -------------------------------------------------------

    def setUp(self):
        self.created = []
        listed = self.client.get('/api/kitchen-stations').get_json()
        self.original_fallback = listed.get('fallback_printer')
        self.station = self.create_station().get_json()
        self.station_id = self.station['id']

    def tearDown(self):
        # Put the branch fallback printer back exactly as it was.
        self.client.put(
            f"/api/kitchen-stations/{self.default_station['id']}",
            json={'fallback_printer': self.original_fallback},
        )
        for station_id in self.created:
            response = self.client.delete(f'/api/kitchen-stations/{station_id}')
            if response.status_code != 200:
                self.db_execute("DELETE FROM kitchen_stations WHERE id = %s", (station_id,))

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

    def create_station(self, **overrides):
        payload = {
            'name': f'Printer {uuid.uuid4().hex[:6]}',
            'code': 'P' + uuid.uuid4().hex[:6].upper(),
        }
        payload.update(overrides)
        response = self.client.post('/api/kitchen-stations', json=payload)
        if response.status_code == 200:
            self.created.append(response.get_json()['id'])
        return response

    def listed_station(self, station_id):
        listed = self.client.get('/api/kitchen-stations').get_json()['stations']
        return next(s for s in listed if s['id'] == station_id)

    def put(self, payload):
        return self.client.put(
            f'/api/kitchen-stations/{self.station_id}',
            json=payload,
        )

    # ---- migration -----------------------------------------------------

    def test_migration_016_columns_exist(self):
        columns = {}
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("""
                SELECT column_name, character_maximum_length, column_default, is_nullable
                FROM information_schema.columns
                WHERE table_name = 'kitchen_stations'
                  AND column_name IN ('printer_name', 'printer_type')
            """)
            for row in cur.fetchall():
                columns[row['column_name']] = row
            cur.close()
        finally:
            release_db_connection(conn)

        self.assertIn('printer_name', columns)
        self.assertIn('printer_type', columns)
        self.assertEqual(columns['printer_name']['character_maximum_length'], 120)
        self.assertEqual(columns['printer_name']['is_nullable'], 'YES')
        self.assertEqual(columns['printer_type']['character_maximum_length'], 20)
        self.assertIn('default', str(columns['printer_type']['column_default']))

        row = self.db_one(
            "SELECT MAX(version) AS version FROM schema_migrations WHERE version = 16"
        )
        self.assertEqual(row['version'], 16)

    # ---- read ----------------------------------------------------------

    def test_station_with_no_printer_returns_null_and_type_default(self):
        station = self.listed_station(self.station_id)
        self.assertIn('printer_name', station)
        self.assertIn('printer_type', station)
        self.assertIsNone(station['printer_name'])
        self.assertEqual(station['printer_type'], 'default')

    def test_list_includes_fallback_printer_key(self):
        payload = self.client.get('/api/kitchen-stations').get_json()
        self.assertTrue(payload['success'])
        self.assertIn('fallback_printer', payload)

    # ---- update --------------------------------------------------------

    def test_put_trims_and_stores_the_printer(self):
        response = self.put({
            'printer_name': '  Grill Printer  ',
            'printer_type': ' Network ',
        })
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        station = self.listed_station(self.station_id)
        self.assertEqual(station['printer_name'], 'Grill Printer')
        self.assertEqual(station['printer_type'], 'network')

    def test_put_blank_printer_name_means_fallback(self):
        response = self.put({'printer_name': 'Bar Printer'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.listed_station(self.station_id)['printer_name'], 'Bar Printer')

        response = self.put({'printer_name': '   '})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        station = self.listed_station(self.station_id)
        self.assertIsNone(station['printer_name'])
        self.assertEqual(station['printer_type'], 'default')

    def test_put_rejects_a_long_printer_name(self):
        response = self.put({'printer_name': 'P' * 121})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('120', response.get_json()['error'])
        self.assertIsNone(self.listed_station(self.station_id)['printer_name'])

        response = self.put({'printer_name': 'P' * 120})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

    def test_put_rejects_a_bad_printer_type(self):
        response = self.put({'printer_type': 'not a type with spaces'})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('printer_type', response.get_json()['error'])

        response = self.put({'printer_type': 'x' * 21})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))

        response = self.put({'printer_type': ''})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.listed_station(self.station_id)['printer_type'], 'default')

    def test_fallback_printer_is_stored_and_returned(self):
        response = self.put({'fallback_printer': '  Front Printer  '})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = self.client.get('/api/kitchen-stations').get_json()
        self.assertEqual(payload['fallback_printer'], 'Front Printer')
        # The fallback lives on the branch, not on the station.
        self.assertIsNone(self.listed_station(self.station_id)['printer_name'])

        long_fallback = self.put({'fallback_printer': 'F' * 121})
        self.assertEqual(long_fallback.status_code, 400)

        response = self.put({'fallback_printer': '   '})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = self.client.get('/api/kitchen-stations').get_json()
        self.assertIsNone(payload['fallback_printer'])

    # ---- permissions ---------------------------------------------------

    def test_printer_write_needs_the_kitchen_stations_permission(self):
        cook = self.app.test_client()
        with cook.session_transaction() as session:
            session['user_id'] = 1
            session['user_name'] = 'cook'
            session['user_role'] = 'cook'
            session['permissions_granular'] = {
                'kitchen.view_orders': True,
                'kitchen.print_tickets': True,
            }
            session['branch_id'] = self.branch_id

        read = cook.get('/api/kitchen-stations')
        self.assertEqual(read.status_code, 200, read.get_data(as_text=True))

        update = cook.put(
            f'/api/kitchen-stations/{self.station_id}',
            json={'printer_name': 'Nope', 'fallback_printer': 'Nope'},
        )
        self.assertEqual(update.status_code, 403)
        self.assertIn('settings.kitchen_stations', update.get_json()['error'])


if __name__ == '__main__':
    unittest.main()
