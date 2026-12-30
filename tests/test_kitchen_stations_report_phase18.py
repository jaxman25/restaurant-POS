"""Kitchen Stations v2 C2: per-station analytics report.

Covers GET /api/reports/kitchen-stations: aggregation from seeded
kitchen_station_events (tickets, items, average wait, average prep, percent
ready under five minutes), date range filtering, old tickets without events
being excluded, a reopen restarting prep, branch scoping and the
reports.view_sales permission. Read-only; no new table.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_kitchen_stations_report_phase18 -v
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the kitchen stations report tests')
class KitchenStationsReportTest(unittest.TestCase):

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
        if not cls.branch_id:
            raise unittest.SkipTest('admin session has no branch')

    def setUp(self):
        self.created_stations = []
        self.created_tickets = []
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
        name = f'Report Station {uuid.uuid4().hex[:6]}'
        code = 'RP' + uuid.uuid4().hex[:6].upper()
        response = self.client.post(
            '/api/kitchen-stations', json={'name': name, 'code': code},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        station_id = response.get_json()['id']
        self.created_stations.append(station_id)
        return {'id': station_id, 'name': name, 'code': code}

    def create_order(self, items, created_at, branch_id=None, status='ready'):
        branch = self.branch_id if branch_id is None else branch_id
        row = self.db_one(
            "INSERT INTO kitchen_orders "
            "(table_number, time, status, station_status, created_by, items, branch_id, created_at) "
            "VALUES ('Takeout', '10:00 AM', %s, '{}'::jsonb, 'C2 Report Test', %s::jsonb, %s, %s) "
            "RETURNING id",
            (status, json.dumps(items), branch, created_at),
        )
        ticket_id = row['id']
        self.created_tickets.append(ticket_id)
        return ticket_id

    def add_event(self, order_id, station_code, event, created_at, branch_id=None):
        branch = self.branch_id if branch_id is None else branch_id
        self.db_execute(
            "INSERT INTO kitchen_station_events "
            "(order_id, branch_id, station_code, event, created_at) "
            "VALUES (%s, %s, %s, %s, %s)",
            (order_id, branch, station_code, event, created_at),
        )

    def get_report(self, start_date, end_date):
        response = self.client.get(
            f'/api/reports/kitchen-stations?start_date={start_date}&end_date={end_date}'
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = response.get_json()
        self.assertTrue(payload['success'], payload)
        return payload['report']

    def station_row(self, report, code):
        return next((s for s in report['stations'] if s['station_code'] == code), None)

    # ---- aggregation ---------------------------------------------------

    def test_report_aggregates_seeded_events(self):
        a = self.create_station()
        b = self.create_station()
        # Order 1: A wait 120s, prep 120s (<5 min); B wait 60s, prep 420s.
        order1 = self.create_order(
            [
                {'name': 'Grill A', 'quantity': 2, 'station_code': a['code']},
                {'name': 'Bar B', 'quantity': 1, 'station_code': b['code']},
            ],
            '2001-01-02 10:00:00',
        )
        self.add_event(order1, a['code'], 'started', '2001-01-02 10:02:00')
        self.add_event(order1, a['code'], 'ready', '2001-01-02 10:04:00')
        self.add_event(order1, b['code'], 'started', '2001-01-02 10:01:00')
        self.add_event(order1, b['code'], 'ready', '2001-01-02 10:08:00')

        # Order 2: A wait 60s, prep 120s (<5 min), one item.
        order2 = self.create_order(
            [{'name': 'Grill A', 'quantity': 1, 'station_code': a['code']}],
            '2001-01-03 11:00:00',
        )
        self.add_event(order2, a['code'], 'started', '2001-01-03 11:01:00')
        self.add_event(order2, a['code'], 'ready', '2001-01-03 11:03:00')

        # Old ticket without events: must be excluded, not an error.
        self.create_order(
            [{'name': 'Old Line', 'quantity': 4}],
            '2001-01-03 12:00:00',
        )

        # Order outside the range: excluded from this query.
        outside = self.create_order(
            [{'name': 'Outside', 'quantity': 5, 'station_code': a['code']}],
            '2001-02-10 10:00:00',
        )
        self.add_event(outside, a['code'], 'started', '2001-02-10 10:01:00')
        self.add_event(outside, a['code'], 'ready', '2001-02-10 10:02:00')

        report = self.get_report('2001-01-01', '2001-01-31')

        row_a = self.station_row(report, a['code'])
        row_b = self.station_row(report, b['code'])
        self.assertIsNotNone(row_a)
        self.assertIsNotNone(row_b)
        self.assertEqual(row_a['station_name'], a['name'])
        self.assertEqual(row_a['tickets'], 2)
        self.assertEqual(row_a['items'], 3)
        self.assertAlmostEqual(row_a['avg_wait_seconds'], 90.0)
        self.assertAlmostEqual(row_a['avg_prep_seconds'], 120.0)
        self.assertAlmostEqual(row_a['percent_under_5_min'], 100.0)

        self.assertEqual(row_b['tickets'], 1)
        self.assertEqual(row_b['items'], 1)
        self.assertAlmostEqual(row_b['avg_wait_seconds'], 60.0)
        self.assertAlmostEqual(row_b['avg_prep_seconds'], 420.0)
        self.assertAlmostEqual(row_b['percent_under_5_min'], 0.0)

        summary = report['summary']
        self.assertEqual(summary['total_tickets'], 2)
        self.assertEqual(summary['total_items'], 4)
        self.assertAlmostEqual(summary['avg_wait_seconds'], 80.0)
        self.assertAlmostEqual(summary['avg_prep_seconds'], 220.0)
        self.assertAlmostEqual(summary['percent_under_5_min'], 66.7)
        # The earliest event for the branch is the first seeded event.
        self.assertEqual(report['history_since'], '2001-01-02')

    def test_reopen_restarts_prep_from_the_reopened_event(self):
        station = self.create_station()
        order = self.create_order(
            [{'name': 'Reopen Line', 'quantity': 1, 'station_code': station['code']}],
            '2001-03-01 09:59:00',
        )
        self.add_event(order, station['code'], 'started', '2001-03-01 10:00:00')
        self.add_event(order, station['code'], 'ready', '2001-03-01 10:01:00')
        self.add_event(order, station['code'], 'reopened', '2001-03-01 10:10:00')
        self.add_event(order, station['code'], 'ready', '2001-03-01 10:12:00')

        report = self.get_report('2001-03-01', '2001-03-01')
        row = self.station_row(report, station['code'])
        self.assertIsNotNone(row)
        # Wait is from order created to the first start; prep is from the
        # reopen to the final ready, not the old 60 s ready.
        self.assertAlmostEqual(row['avg_wait_seconds'], 60.0)
        self.assertAlmostEqual(row['avg_prep_seconds'], 120.0)
        self.assertAlmostEqual(row['percent_under_5_min'], 100.0)

    # ---- date range and old tickets ------------------------------------

    def test_date_range_and_old_ticket_only_range(self):
        station = self.create_station()
        order = self.create_order(
            [{'name': 'Range Line', 'quantity': 1, 'station_code': station['code']}],
            '2002-05-10 10:00:00',
        )
        self.add_event(order, station['code'], 'started', '2002-05-10 10:00:30')
        self.add_event(order, station['code'], 'ready', '2002-05-10 10:01:00')

        inside = self.get_report('2002-05-10', '2002-05-10')
        self.assertIsNotNone(self.station_row(inside, station['code']))
        self.assertEqual(inside['summary']['total_tickets'], 1)

        outside = self.get_report('2002-05-11', '2002-05-20')
        self.assertEqual(outside['stations'], [])
        self.assertEqual(outside['summary']['total_tickets'], 0)
        self.assertEqual(outside['summary']['total_items'], 0)
        self.assertIsNone(outside['summary']['avg_wait_seconds'])
        self.assertIsNone(outside['summary']['avg_prep_seconds'])
        self.assertIsNone(outside['summary']['percent_under_5_min'])

        # Only an old ticket in the range: stations stays empty.
        self.create_order(
            [{'name': 'Old Only', 'quantity': 1, 'station_code': station['code']}],
            '2002-06-01 10:00:00',
        )
        old_only = self.get_report('2002-06-01', '2002-06-01')
        self.assertEqual(old_only['stations'], [])
        self.assertEqual(old_only['summary']['total_tickets'], 0)

    # ---- branch scoping ------------------------------------------------

    def test_report_is_branch_scoped(self):
        station = self.create_station()
        order = self.create_order(
            [{'name': 'Mine', 'quantity': 1, 'station_code': station['code']}],
            '2003-01-05 10:00:00',
        )
        self.add_event(order, station['code'], 'started', '2003-01-05 10:01:00')
        self.add_event(order, station['code'], 'ready', '2003-01-05 10:02:00')

        other_branch = self.db_one(
            "INSERT INTO branches (name, code) VALUES (%s, %s) RETURNING id",
            (f'C2 Other {uuid.uuid4().hex[:6]}', 'C2' + uuid.uuid4().hex[:6].upper()),
        )['id']
        self.temp_branches.append(other_branch)
        other_code = ('OB' + uuid.uuid4().hex[:6].upper())[:20]
        self.db_one(
            "INSERT INTO kitchen_stations (branch_id, name, code) "
            "VALUES (%s, %s, %s) RETURNING id",
            (other_branch, 'Other Branch Grill', other_code),
        )
        other_order = self.create_order(
            [{'name': 'Theirs', 'quantity': 1, 'station_code': other_code}],
            '1999-12-01 10:00:00',
            branch_id=other_branch,
        )
        self.add_event(
            other_order, other_code, 'started', '1999-12-01 10:01:00', branch_id=other_branch,
        )
        self.add_event(
            other_order, other_code, 'ready', '1999-12-01 10:02:00', branch_id=other_branch,
        )

        report = self.get_report('2003-01-01', '2003-01-31')
        codes = [s['station_code'] for s in report['stations']]
        self.assertEqual(codes, [station['code']])
        self.assertNotIn('Other Branch Grill', [s['station_name'] for s in report['stations']])
        # The other branch's older event does not move this branch's history date.
        self.assertNotEqual(report['history_since'], '1999-12-01')

        other_report = self.get_report('1999-12-01', '1999-12-31')
        self.assertEqual(other_report['stations'], [])
        self.assertEqual(other_report['summary']['total_tickets'], 0)

    # ---- permission and validation -------------------------------------

    def test_requires_reports_view_sales(self):
        with self.app.test_client() as cashier:
            with cashier.session_transaction() as session:
                session['user_id'] = 1
                session['user_name'] = 'report-tester'
                session['user_role'] = 'cashier'
                session['branch_id'] = self.branch_id
                session['permissions_granular'] = {'reports.view_inventory': True}
            response = cashier.get(
                '/api/reports/kitchen-stations?start_date=2001-01-01&end_date=2001-01-31'
            )
            self.assertEqual(response.status_code, 403)
            with cashier.session_transaction() as session:
                session['permissions_granular'] = {'reports.view_sales': True}
            response = cashier.get(
                '/api/reports/kitchen-stations?start_date=2001-01-01&end_date=2001-01-31'
            )
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

    def test_rejects_missing_or_bad_dates(self):
        for query in (
            '',
            '?start_date=2001-01-01',
            '?start_date=not-a-date&end_date=2001-01-31',
            '?start_date=2001-01-31&end_date=2001-01-01',
        ):
            response = self.client.get('/api/reports/kitchen-stations' + query)
            self.assertEqual(response.status_code, 400, query)


if __name__ == '__main__':
    unittest.main()
