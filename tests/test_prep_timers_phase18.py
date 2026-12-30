"""Kitchen Stations v2 C1: prep timer event history.

Covers migration 018 (kitchen_station_events table, foreign keys, indexes),
the status PUT writing events only when a status really changes
(started -> ready, repeated ready writes nothing, reopen writes reopened,
new writes nothing), GET /api/kitchen-orders?with_timers=1 returning events,
old tickets having none, and branch scoping. No new route.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_prep_timers_phase18 -v
"""
import json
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the prep timer tests')
class PrepTimerEventsTest(unittest.TestCase):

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
        self.created_tickets = []
        self.created_stations = []
        self.temp_branches = []

    def tearDown(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            for ticket_id in self.created_tickets:
                cur.execute("DELETE FROM kitchen_orders WHERE id = %s", (ticket_id,))
            for branch_id in self.temp_branches:
                cur.execute("DELETE FROM branches WHERE id = %s", (branch_id,))
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)
        for station_id in self.created_stations:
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

    def create_station(self):
        name = f'Timer Station {uuid.uuid4().hex[:6]}'
        code = 'TM' + uuid.uuid4().hex[:6].upper()
        response = self.client.post(
            '/api/kitchen-stations', json={'name': name, 'code': code},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        station_id = response.get_json()['id']
        self.created_stations.append(station_id)
        return {'id': station_id, 'name': name, 'code': code}

    def create_ticket(self, station_status, items, status='new', branch_id=None):
        branch = self.branch_id if branch_id is None else branch_id
        row = self.db_one(
            "INSERT INTO kitchen_orders "
            "(table_number, time, status, station_status, created_by, items, branch_id) "
            "VALUES ('Takeout', '10:00 AM', %s, %s::jsonb, 'C1 Timer Test', %s::jsonb, %s) "
            "RETURNING id",
            (status, json.dumps(station_status), json.dumps(items), branch),
        )
        ticket_id = row['id']
        self.created_tickets.append(ticket_id)
        return ticket_id

    def set_status(self, ticket_id, status, station_id=None):
        url = f'/api/kitchen-orders/{ticket_id}/status'
        if station_id is not None:
            url += f'?station_id={station_id}'
        return self.client.put(url, json={'status': status})

    def events_for(self, ticket_id, station_code=None):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT event, station_code, branch_id FROM kitchen_station_events "
                "WHERE order_id = %s ORDER BY id",
                (ticket_id,),
            )
            rows = cur.fetchall()
            cur.close()
        finally:
            release_db_connection(conn)
        if station_code is not None:
            rows = [r for r in rows if r['station_code'] == station_code]
        return [r['event'] for r in rows]

    def feed_ticket(self, ticket_id):
        response = self.client.get('/api/kitchen-orders?with_timers=1')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = response.get_json()
        ticket = next((o for o in payload['orders'] if o['id'] == ticket_id), None)
        return ticket, payload

    # ---- migration -----------------------------------------------------

    def test_migration_018_creates_table_with_foreign_keys_and_indexes(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT column_name, data_type, is_nullable "
                "FROM information_schema.columns "
                "WHERE table_name = 'kitchen_station_events'"
            )
            columns = {r['column_name']: r for r in cur.fetchall()}
            for name in ('id', 'order_id', 'branch_id', 'station_code', 'event', 'created_at'):
                self.assertIn(name, columns, f'missing column {name}')
            for name in ('order_id', 'branch_id', 'station_code', 'event'):
                self.assertEqual(columns[name]['is_nullable'], 'NO', f'{name} must be NOT NULL')

            cur.execute("""
                SELECT confrelid::regclass::text AS ref_table, confdeltype AS delete_rule
                FROM pg_constraint
                WHERE conrelid = 'kitchen_station_events'::regclass
                  AND contype = 'f'
            """)
            fks = {r['ref_table']: r['delete_rule'] for r in cur.fetchall()}
            self.assertEqual(fks.get('kitchen_orders'), 'c')
            self.assertEqual(fks.get('branches'), 'c')

            cur.execute(
                "SELECT indexdef FROM pg_indexes "
                "WHERE tablename = 'kitchen_station_events'"
            )
            defs = ' '.join(r['indexdef'] for r in cur.fetchall())
            self.assertRegex(defs, r'\(order_id, station_code\)')
            self.assertRegex(defs, r'\(branch_id, created_at\)')
            cur.close()
        finally:
            release_db_connection(conn)

    # ---- write path ----------------------------------------------------

    def test_started_then_ready_writes_two_events(self):
        station = self.create_station()
        ticket_id = self.create_ticket(
            {station['code']: 'new'},
            [{'name': 'Timer Line', 'quantity': 1, 'station_code': station['code']}],
        )
        response = self.set_status(ticket_id, 'preparing', station['id'])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(self.events_for(ticket_id), ['started'])

        response = self.set_status(ticket_id, 'ready', station['id'])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(self.events_for(ticket_id), ['started', 'ready'])
        self.assertEqual(
            [e['event'] for e in response.get_json()['station_events'][station['code']]],
            ['started', 'ready'],
        )
        # The map stays current state only: values are plain status strings.
        self.assertEqual(response.get_json()['station_status'][station['code']], 'ready')

    def test_repeated_ready_writes_nothing(self):
        station = self.create_station()
        ticket_id = self.create_ticket(
            {station['code']: 'preparing'},
            [{'name': 'Repeat Line', 'quantity': 1, 'station_code': station['code']}],
        )
        response = self.set_status(ticket_id, 'ready', station['id'])
        self.assertEqual(response.status_code, 200)
        response = self.set_status(ticket_id, 'ready', station['id'])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.events_for(ticket_id), ['ready'])

    def test_new_and_all_view_updates_write_only_real_changes(self):
        station = self.create_station()
        ticket_id = self.create_ticket(
            {station['code']: 'new'},
            [{'name': 'No Event Line', 'quantity': 1, 'station_code': station['code']}],
        )
        # new -> new writes no event.
        response = self.set_status(ticket_id, 'new', station['id'])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.events_for(ticket_id), [])

        # Whole-ticket move marks every group.
        response = self.set_status(ticket_id, 'preparing')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.events_for(ticket_id), ['started'])
        # A station group moved to 'done' writes the one 'completed' event.
        response = self.set_status(ticket_id, 'done', station['id'])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(self.events_for(ticket_id), ['started', 'completed'])
        self.assertEqual(self.events_for(ticket_id, station['code']), ['started', 'completed'])

    def test_reopen_ready_to_preparing_writes_reopened(self):
        station = self.create_station()
        ticket_id = self.create_ticket(
            {station['code']: 'new'},
            [{'name': 'Reopen Line', 'quantity': 1, 'station_code': station['code']}],
        )
        self.set_status(ticket_id, 'preparing', station['id'])
        self.set_status(ticket_id, 'ready', station['id'])
        response = self.set_status(ticket_id, 'preparing', station['id'])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(self.events_for(ticket_id), ['started', 'ready', 'reopened'])

    # ---- read path -----------------------------------------------------

    def test_with_timers_returns_events_only_when_asked(self):
        station = self.create_station()
        ticket_id = self.create_ticket(
            {station['code']: 'new'},
            [{'name': 'Read Line', 'quantity': 1, 'station_code': station['code']}],
        )
        self.set_status(ticket_id, 'preparing', station['id'])

        plain = self.client.get('/api/kitchen-orders').get_json()
        ticket = next(o for o in plain['orders'] if o['id'] == ticket_id)
        self.assertNotIn('station_events', ticket)
        self.assertNotIn('server_time', plain)

        ticket, payload = self.feed_ticket(ticket_id)
        self.assertIsNotNone(ticket)
        events = ticket['station_events'][station['code']]
        self.assertEqual([e['event'] for e in events], ['started'])
        self.assertTrue(events[0]['created_at'].endswith('Z'))
        self.assertIn('server_time', payload)

    def test_old_ticket_has_no_events_and_no_error(self):
        ticket_id = self.create_ticket(
            {}, [{'name': 'Old Line', 'quantity': 2}],
        )
        response = self.client.get('/api/kitchen-orders?with_timers=1')
        self.assertEqual(response.status_code, 200)
        ticket = next(o for o in response.get_json()['orders'] if o['id'] == ticket_id)
        self.assertEqual(ticket['station_events'], {})
        self.assertEqual(ticket['items'][0]['station_code'], self.default_station['code'])

    def test_event_writes_and_reads_are_branch_scoped(self):
        other_branch = self.db_one(
            "INSERT INTO branches (name, code) VALUES (%s, %s) RETURNING id",
            (f'C1 Other {uuid.uuid4().hex[:6]}', 'C1' + uuid.uuid4().hex[:6].upper()),
        )['id']
        self.temp_branches.append(other_branch)
        other_code = ('OB' + uuid.uuid4().hex[:6].upper())[:20]
        other_station_id = self.db_one(
            "INSERT INTO kitchen_stations (branch_id, name, code) "
            "VALUES (%s, %s, %s) RETURNING id",
            (other_branch, 'Other Branch Station', other_code),
        )['id']

        # An order in another branch is not on this branch's feed and cannot be
        # moved with this session's branch.
        other_ticket = self.create_ticket(
            {other_code: 'new'},
            [{'name': 'Other Branch Line', 'quantity': 1, 'station_code': other_code}],
            branch_id=other_branch,
        )
        response = self.set_status(other_ticket, 'preparing', other_station_id)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.events_for(other_ticket), [])

        ticket_id = self.create_ticket(
            {self.default_station['code']: 'new'},
            [{'name': 'Scoped Line', 'quantity': 1, 'station_code': self.default_station['code']}],
        )
        self.set_status(ticket_id, 'preparing', self.default_station['id'])
        # Events that claim another branch are not returned for this order.
        self.db_execute(
            "INSERT INTO kitchen_station_events (order_id, branch_id, station_code, event) "
            "VALUES (%s, %s, %s, 'ready')",
            (ticket_id, other_branch, self.default_station['code']),
        )
        ticket, _ = self.feed_ticket(ticket_id)
        events = ticket['station_events'][self.default_station['code']]
        self.assertEqual([e['event'] for e in events], ['started'])
        ids = [o['id'] for o in self.client.get('/api/kitchen-orders?with_timers=1').get_json()['orders']]
        self.assertNotIn(other_ticket, ids)


if __name__ == '__main__':
    unittest.main()
