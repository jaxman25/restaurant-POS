"""Phase 11 of docs/TESTING_STRATEGY.md: performance and soak.

These assert properties, not timings on a particular laptop: an order's cost must
not grow with the number of lines, a hundred sales must not slow down or leak
connections, ten cashiers racing for the last unit produce one winner, a session
older than its lifetime is refused, and repeated sales do not grow the process.

**Opt-in**: it writes real sales, menu items and stock.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_perf_phase11 -v
"""
import hashlib
import os
import statistics
import threading
import time
import tracemalloc
import unittest
import uuid
from unittest.mock import patch

import db as db_module
from app import create_app
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


class PerfBase(unittest.TestCase):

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
        cls.created_items = []
        cls.created_inventory = []

    @classmethod
    def tearDownClass(cls):
        for item_id in cls.created_items:
            cls.client.delete(f'/api/menu-items/{item_id}')
        for stock_id in cls.created_inventory:
            cls.client.delete(f'/api/inventory/{stock_id}')
        conn = get_db_connection()
        if conn:
            cur = conn.cursor()
            for pattern in ('Phase11 %', 'Perf %'):
                cur.execute("DELETE FROM daily_sales WHERE items::text LIKE %s", (f'%{pattern}%',))
                cur.execute("DELETE FROM kitchen_orders WHERE items::text LIKE %s", (f'%{pattern}%',))
            conn.commit()
            cur.close()
            release_db_connection(conn)

    # ---- helpers -------------------------------------------------------

    def sql(self, query, params=(), fetch=True):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(query, params)
            rows = cur.fetchall() if fetch else None
            conn.commit()
            cur.close()
            return rows
        finally:
            release_db_connection(conn)

    def recipe_scans(self):
        # PG15+: force the shared statistics to flush so the counter is current.
        self.sql("SELECT pg_stat_force_next_flush()")
        return self.sql(
            "SELECT COALESCE(seq_scan, 0) + COALESCE(idx_scan, 0) AS n "
            "FROM pg_stat_user_tables WHERE relname = 'recipe_ingredients'"
        )[0]['n']

    def stocked_item(self, name=None):
        name = name or f'Phase11 {uuid.uuid4().hex[:6]}'
        item = self.client.post('/api/menu-items', json={
            'name': name, 'price': 100, 'category': 'Drinks',
        }).get_json() or {}
        stock = self.client.post('/api/inventory', json={
            'name': f'{name} stock', 'stock': 500, 'unit': 'piece', 'cost': 1,
        }).get_json() or {}
        item_id = item.get('id') or item.get('item_id')
        stock_id = stock.get('id') or stock.get('item_id')
        self.assertIsNotNone(item_id, item)
        self.__class__.created_items.append(item_id)
        if stock_id:
            self.__class__.created_inventory.append(stock_id)
        if item_id and stock_id:
            self.sql(
                "INSERT INTO recipe_ingredients "
                "(menu_item_id, inventory_item_id, quantity, unit, branch_id) "
                "VALUES (%s, %s, 1, 'piece', %s)",
                (item_id, stock_id, self.branch_id), fetch=False,
            )
        return item_id, stock_id, name

    def place(self, lines, client=None):
        return (client or self.client).post(
            '/api/orders',
            json={
                'items': [{'id': i, 'name': n, 'price': 100, 'quantity': q}
                          for i, n, q in lines],
                'total': 0, 'paymentMethod': 'Cash', 'table': 'takeout', 'tip': 0,
            },
            headers={'X-Idempotency-Key': f'phase11-{uuid.uuid4()}'},
        )


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the performance tests')
class SalePathCostTest(PerfBase):

    def test_recipe_lookup_does_not_grow_with_order_lines(self):
        """This was one query per menu item: a 5-line order read the recipes 5x."""
        items = [self.stocked_item() for _ in range(5)]

        single = [(items[0][0], items[0][2], 1)]
        before = self.recipe_scans()
        response = self.place(single)
        self.assertTrue(response.get_json().get('success'), response.get_json())
        one_line_cost = self.recipe_scans() - before

        five = [(i, n, 1) for i, _, n in items]
        before = self.recipe_scans()
        response = self.place(five)
        self.assertTrue(response.get_json().get('success'), response.get_json())
        five_line_cost = self.recipe_scans() - before

        self.assertLessEqual(
            five_line_cost, one_line_cost + 1,
            f'cost grew from {one_line_cost} to {five_line_cost} table reads when the '
            f'order went from 1 to 5 lines; the recipe lookup is per item again',
        )

    def test_a_hundred_sales_keep_latency_flat_and_return_their_connections(self):
        item_id, _, name = self.stocked_item()
        line = [(item_id, name, 1)]

        durations = []
        for index in range(100):
            started = time.perf_counter()
            response = self.place(line)
            durations.append((time.perf_counter() - started) * 1000)
            self.assertEqual(response.status_code, 200, f'sale {index} failed')
            self.assertTrue(response.get_json().get('success'), f'sale {index}: {response.get_json()}')

        first = statistics.median(durations[:25])
        last = statistics.median(durations[-25:])
        self.assertLess(
            last, first * 3 + 50,
            f'the last 25 sales took {last:.0f}ms against {first:.0f}ms for the first 25',
        )

        pool = db_module._connection_pool
        self.assertIsNotNone(pool, 'the connection pool was never initialised')
        self.assertEqual(len(pool._used), 0, 'sales did not return their connections to the pool')

    def test_ten_cashiers_racing_for_the_last_unit(self):
        item_id, stock_id, name = self.stocked_item()
        self.sql("UPDATE inventory_items SET stock = 1 WHERE id = %s", (stock_id,), fetch=False)

        outcomes = []
        barrier = threading.Barrier(10)

        def sell():
            client = self.app.test_client()
            client.post('/api/auth/login', json={'pin': PIN})
            barrier.wait()
            response = self.place([(item_id, name, 1)], client=client)
            outcomes.append((response.status_code, response.get_json()))

        threads = [threading.Thread(target=sell) for _ in range(10)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        successes = [body for _, body in outcomes if body and body.get('success')]
        self.assertEqual(len(successes), 1, f'last unit sold {len(successes)} times')
        self.assertEqual(self.sql("SELECT stock FROM inventory_items WHERE id = %s",
                                  (stock_id,))[0]['stock'], 0)

    def test_repeated_sales_do_not_grow_the_process(self):
        item_id, _, name = self.stocked_item()
        line = [(item_id, name, 1)]

        for _ in range(5):  # warm the caches before measuring
            self.place(line)

        tracemalloc.start()
        try:
            baseline, _ = tracemalloc.get_traced_memory()
            for _ in range(50):
                self.place(line)
            peak, _ = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()

        growth_mb = (peak - baseline) / (1024 * 1024)
        self.assertLess(growth_mb, 10, f'50 sales held {growth_mb:.1f}MB, which looks like a leak')

    def test_list_endpoints_answer_quickly_with_a_realistic_menu(self):
        for _ in range(40):
            self.stocked_item()
        for endpoint in ('/api/menu-items', '/api/kitchen-orders', '/api/sales'):
            started = time.perf_counter()
            response = self.client.get(endpoint)
            elapsed = (time.perf_counter() - started) * 1000
            self.assertEqual(response.status_code, 200, endpoint)
            self.assertLess(elapsed, 2000, f'{endpoint} took {elapsed:.0f}ms')


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the session timeout test')
class SessionLifetimeTest(unittest.TestCase):

    def test_a_session_older_than_its_lifetime_is_refused(self):
        """Eight hours is the configured lifetime; an old cookie must not work."""
        from flask.json.tag import TaggedJSONSerializer
        from itsdangerous import URLSafeTimedSerializer

        if not database_available():
            self.skipTest('database unavailable')
        app = create_app()
        client = app.test_client()
        self.assertEqual(client.post('/api/auth/login', json={'pin': PIN}).status_code, 200)
        with client.session_transaction() as session:
            payload = dict(session)

        serializer = URLSafeTimedSerializer(
            app.secret_key,
            salt='cookie-session',
            serializer=TaggedJSONSerializer(),
            signer_kwargs={'key_derivation': 'hmac', 'digest_method': hashlib.sha1},
        )

        nine_hours_ago = time.time() - 9 * 3600
        with patch('itsdangerous.timed.time.time', return_value=nine_hours_ago):
            stale = serializer.dumps(payload)

        fresh_client = app.test_client()
        fresh_client.set_cookie('session', stale)
        response = fresh_client.get('/api/menu-items')
        self.assertIn(
            response.status_code, (401, 302),
            f'an expired session cookie was accepted (status {response.status_code})',
        )

        # The same cookie, newly signed, must work: the rejection is about age.
        current = serializer.dumps(payload)
        fresh_client.set_cookie('session', current)
        self.assertEqual(fresh_client.get('/api/menu-items').status_code, 200)


if __name__ == '__main__':
    unittest.main()
