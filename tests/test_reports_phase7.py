"""Phase 7 of docs/TESTING_STRATEGY.md: reporting and analytics.

Every case inserts its own sales rows under a reserved order_number range, asks
the report endpoints for a window, and compares the answer with the same figure
computed directly in SQL. Dates are historic (2020) unless the case is about
"today", so the numbers cannot drift with real trading.

**Opt-in**: it writes real daily_sales rows, all deleted afterwards:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_reports_phase7 -v
"""
import os
import random
import unittest
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime

from app import create_app
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')
# Reserved id space for report fixtures, far above any real order number.
BASE_ORDER = 990000000000


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the report tests')
class ReportTest(unittest.TestCase):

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

    def setUp(self):
        self.order_numbers = []

    def tearDown(self):
        if self.order_numbers:
            self.execute(
                "DELETE FROM daily_sales WHERE order_number = ANY(%s)",
                (self.order_numbers,),
            )

    # ---- helpers -------------------------------------------------------

    def execute(self, query, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(query, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

    def fetch_one(self, query, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(query, params)
            row = cur.fetchone()
            cur.close()
            return row
        finally:
            release_db_connection(conn)

    def sale(self, when, total=100.0, tip=0.0, method='Cash', staff='John'):
        """Insert one dated sale and return its order number."""
        order_number = BASE_ORDER + random.randint(1, 999999999)
        self.execute("""
            INSERT INTO daily_sales
                (order_number, date, hour, total, subtotal, payment_method, staff,
                 tip, timestamp, branch_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            order_number,
            when.strftime('%m/%d/%Y'),
            when.hour,
            total,
            total,
            method,
            staff,
            tip,
            when.strftime('%m/%d/%Y, %I:%M:%S %p'),
            self.branch_id,
        ))
        self.order_numbers.append(order_number)
        return order_number

    def orders_in(self, sales):
        return {sale['order_number'] for sale in sales}

    def sales_for(self, period):
        """Fetched sales, failing loudly if the endpoint errored."""
        response = self.client.get(f'/api/sales?period={period}')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        body = response.get_json()
        self.assertTrue(body.get('success'), body)
        return body['sales']

    # ---- period windows ------------------------------------------------

    def test_today_period_includes_todays_sales(self):
        order = self.sale(datetime.now())
        self.assertIn(order, self.orders_in(self.sales_for('today')),
                      'a sale made today is missing from the today report')

    def test_yesterday_period_excludes_today(self):
        today = self.sale(datetime.now())
        yesterday = self.sale(datetime.now() - timedelta(days=1))
        orders = self.orders_in(self.sales_for('yesterday'))
        self.assertIn(yesterday, orders)
        self.assertNotIn(today, orders)

    def test_week_window_includes_recent_and_excludes_older(self):
        today = self.sale(datetime.now())
        three_days = self.sale(datetime.now() - timedelta(days=3))
        long_ago = self.sale(datetime.now() - timedelta(days=40))
        orders = self.orders_in(self.sales_for('week'))
        self.assertIn(today, orders)
        self.assertIn(three_days, orders)
        self.assertNotIn(long_ago, orders)

    def test_month_window_straddles_a_month_boundary(self):
        # 35 days ago is always in a previous calendar month for a "month" view.
        inside = self.sale(datetime.now() - timedelta(days=25))
        outside = self.sale(datetime.now() - timedelta(days=45))
        orders = self.orders_in(self.sales_for('month'))
        self.assertIn(inside, orders)
        self.assertNotIn(outside, orders)

    # ---- totals against SQL --------------------------------------------

    def test_financial_summary_matches_sql(self):
        rows = [
            self.sale(datetime(2020, 2, 10, 12, 0), total=100.50, tip=10),
            self.sale(datetime(2020, 2, 11, 12, 0), total=200.00, tip=0),
            self.sale(datetime(2020, 2, 12, 12, 0), total=49.50, tip=5),
        ]
        expected = self.fetch_one("""
            SELECT COUNT(*) AS orders, SUM(total) AS revenue, SUM(tip) AS tips
            FROM daily_sales
            WHERE order_number = ANY(%s)
        """, (rows,))

        report = self.client.get(
            '/api/reports/financial?start_date=2020-02-10&end_date=2020-02-12'
        ).get_json()['report']
        summary = report['summary']

        self.assertEqual(summary['total_orders'], expected['orders'])
        self.assertAlmostEqual(summary['total_revenue'], float(expected['revenue']), places=2)
        self.assertAlmostEqual(summary['total_tips'], float(expected['tips']), places=2)

        cogs = float(summary['total_cogs'])
        margin = round((summary['total_revenue'] - cogs) / summary['total_revenue'] * 100, 2)
        self.assertAlmostEqual(float(summary['profit_margin']), margin, places=2)
        self.assertAlmostEqual(summary['gross_profit'],
                               summary['total_revenue'] - cogs, places=2)

    def test_financial_range_is_inclusive(self):
        first = self.sale(datetime(2020, 3, 1, 9, 0))
        last = self.sale(datetime(2020, 3, 2, 21, 0))
        outside = self.sale(datetime(2020, 3, 3, 9, 0))

        breakdown = self.client.get(
            '/api/reports/financial?start_date=2020-03-01&end_date=2020-03-02'
        ).get_json()['report']['daily_breakdown']
        days = self.day_strings(breakdown)
        self.assertIn('2020-03-01', days, 'the start date was excluded')
        self.assertIn('2020-03-02', days, 'the end date was excluded')
        self.assertNotIn('2020-03-03', days)

        # The rows themselves are the fixture's; assert they exist to make the
        # boundary comparison meaningful.
        counted = self.count_in_range('2020-03-01', '2020-03-02')
        self.assertEqual(counted, 2)
        self.assertIsNotNone(outside)
        self.assertIsNotNone(first)
        self.assertIsNotNone(last)

    def day_strings(self, breakdown):
        """Flask serialises the date column as an HTTP date, not ISO."""
        days = set()
        for day in breakdown:
            days.add(parsedate_to_datetime(str(day['sale_date'])).date().isoformat())
        return days

    def count_in_range(self, start, end):
        row = self.fetch_one("""
            SELECT COUNT(*) AS n FROM daily_sales
            WHERE order_number = ANY(%s)
              AND DATE(timestamp) BETWEEN %s AND %s
        """, (self.order_numbers, start, end))
        return row['n']

    def test_midnight_boundary_belongs_to_one_day(self):
        late = self.sale(datetime(2020, 3, 5, 23, 59, 59))
        early = self.sale(datetime(2020, 3, 6, 0, 0, 0))

        breakdown = self.client.get(
            '/api/reports/financial?start_date=2020-03-05&end_date=2020-03-05'
        ).get_json()['report']['daily_breakdown']
        self.assertEqual(self.day_strings(breakdown), {'2020-03-05'})
        self.assertEqual(breakdown[0]['order_count'], 1,
                         'a sale either side of midnight was counted on the wrong day')

        self.assertIsNotNone(late)
        self.assertIsNotNone(early)

    def test_empty_range_reports_zero_not_nan(self):
        response = self.client.get(
            '/api/reports/financial?start_date=2001-01-01&end_date=2001-01-02'
        )
        body = response.get_json()['report']
        self.assertEqual(body['daily_breakdown'], [])
        summary = body['summary']
        self.assertEqual(summary['total_orders'], 0)
        self.assertEqual(summary['total_revenue'], 0.0)
        self.assertEqual(summary['total_cogs'], 0.0)
        self.assertNotEqual(str(summary['profit_margin']).lower(), 'nan')
        self.assertNotIn('NaN', response.get_data(as_text=True))

    # ---- branch scoping ------------------------------------------------

    def test_sales_list_is_branch_scoped(self):
        """A tilt in this branch must not see another branch's takings."""
        import uuid
        code = f'P7-{uuid.uuid4().hex[:6].upper()}'
        created = self.client.post('/api/branches', json={
            'name': f'P7 Branch {code}', 'code': code,
        }).get_json()
        self.assertTrue(created.get('success'), created)
        other_branch = created['id']

        foreign_order = BASE_ORDER + random.randint(1, 999999999)
        self.execute("""
            INSERT INTO daily_sales (order_number, date, total, branch_id, timestamp)
            VALUES (%s, %s, %s, %s, %s)
        """, (
            foreign_order,
            datetime.now().strftime('%m/%d/%Y'),
            777.0,
            other_branch,
            datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p'),
        ))
        self.order_numbers.append(foreign_order)

        try:
            sales = self.sales_for('today')
            self.assertNotIn(foreign_order, self.orders_in(sales),
                             "another branch's sales appeared in this report")
            today = datetime.now().strftime('%Y-%m-%d')
            summary = self.client.get(
                f'/api/reports/financial?start_date={today}&end_date={today}'
            ).get_json()['report']['summary']
            expected = self.fetch_one("""
                SELECT COALESCE(SUM(total), 0) AS revenue FROM daily_sales
                WHERE branch_id = %s AND TO_DATE(date, 'MM/DD/YYYY') = %s
            """, (self.branch_id, datetime.now().date()))
            self.assertAlmostEqual(summary['total_revenue'], float(expected['revenue']), places=2,
                                   msg="another branch's takings reached the financial summary")
        finally:
            self.execute("DELETE FROM daily_sales WHERE order_number = %s", (foreign_order,))
            self.order_numbers.remove(foreign_order)
            self.client.delete(f'/api/branches/{other_branch}')


if __name__ == '__main__':
    unittest.main()
