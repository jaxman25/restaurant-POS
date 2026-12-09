"""Phase 9 of docs/TESTING_STRATEGY.md: resilience and offline.

A queued order is replayed by the browser after a reload, a reconnect, or a
double-click, so the server must never book the same payment twice. These tests
drive that contract through the real endpoint.

**Opt-in**: it sells real menu items and writes sales rows:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_idempotency_phase9 -v
"""
import os
import threading
import unittest
import uuid

from app import create_app
from app.idempotency import idempotency_store
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the replay tests')
class OrderReplayTest(unittest.TestCase):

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

        name = f'Phase9 Item {uuid.uuid4().hex[:6]}'
        body = cls.client.post('/api/menu-items', json={
            'name': name, 'price': 100, 'category': 'Drinks',
        }).get_json() or {}
        if not body.get('success'):
            raise unittest.SkipTest(f'cannot create a test menu item: {body}')
        cls.item = {'id': body.get('id') or body.get('item_id'), 'name': name, 'price': 100}

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, 'item', None):
            cls.client.delete(f"/api/menu-items/{cls.item['id']}")
        conn = get_db_connection()
        if conn:
            cur = conn.cursor()
            cur.execute("DELETE FROM daily_sales WHERE items::text LIKE %s",
                        (f"%{cls.item['name']}%",))
            cur.execute("DELETE FROM kitchen_orders WHERE items::text LIKE %s",
                        (f"%{cls.item['name']}%",))
            cur.execute(
                "DELETE FROM idempotency_keys WHERE order_number IN "
                "(SELECT order_number FROM daily_sales WHERE items::text LIKE %s)",
                (f"%{cls.item['name']}%",),
            )
            conn.commit()
            cur.close()
            release_db_connection(conn)

    # ---- helpers -------------------------------------------------------

    def body(self):
        return {
            'items': [{'id': self.item['id'], 'name': self.item['name'],
                       'price': 100, 'quantity': 1}],
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }

    def post(self, key, client=None, body=None):
        return (client or self.client).post(
            '/api/orders',
            json=body if body is not None else self.body(),
            headers={'X-Idempotency-Key': key} if key else {},
        )

    def sales_for_item(self):
        return self.fetch_one(
            "SELECT COUNT(*) AS n FROM daily_sales WHERE items::text LIKE %s",
            (f"%{self.item['name']}%",),
        )['n']

    def setUp(self):
        # Every test in this class shares one menu item, so counts are deltas.
        self.before = self.sales_for_item()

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

    def execute(self, query, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(query, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

    # ---- replay --------------------------------------------------------

    def test_replayed_order_is_booked_once(self):
        key = f'phase9-{uuid.uuid4()}'
        first = self.post(key)
        self.assertEqual(first.status_code, 200, first.get_data(as_text=True))
        first_body = first.get_json()
        self.assertTrue(first_body.get('success'), first_body)

        second = self.post(key)
        self.assertEqual(second.status_code, 200, second.get_data(as_text=True))
        self.assertTrue(second.get_json().get('idempotent'))
        self.assertEqual(second.get_json().get('order_id'), first_body.get('order_id'))

        self.assertEqual(self.sales_for_item() - self.before, 1, 'the replayed order was booked twice')

    def test_double_click_in_two_threads_books_one_order(self):
        key = f'phase9-{uuid.uuid4()}'
        results = []

        def hit():
            client = self.app.test_client()
            client.post('/api/auth/login', json={'pin': PIN})
            results.append(self.post(key, client=client).status_code)

        threads = [threading.Thread(target=hit) for _ in range(3)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        # Whoever loses the race is told to retry; only one order may exist.
        self.assertTrue(all(status in (200, 429) for status in results), results)
        self.assertIn(200, results)
        self.assertEqual(self.sales_for_item() - self.before, 1,
                         f'a double-click booked several orders: {results}')

    def test_another_branch_cannot_replay_the_key(self):
        key = f'phase9-{uuid.uuid4()}'
        first = self.post(key)
        self.assertEqual(first.status_code, 200)
        other_order = first.get_json().get('order_id')

        other = self.app.test_client()
        other.post('/api/auth/login', json={'pin': PIN})
        with other.session_transaction() as session:
            session['branch_id'] = self.branch_id + 1

        replay = self.post(key, client=other)
        body = replay.get_json()
        self.assertFalse(
            body.get('idempotent') and body.get('order_id') == other_order,
            'another branch was handed this branch\'s order as if it were its own ',
        )
        # (That branch has no such menu item, so its own attempt is refused
        # anyway; what matters is that it is not handed this branch's order.)

        # The key still belongs to this branch and still de-duplicates there.
        again = self.post(key)
        self.assertEqual(again.status_code, 200, again.get_data(as_text=True))
        self.assertTrue(again.get_json().get('idempotent'))
        self.assertEqual(again.get_json().get('order_id'), other_order)
        self.assertEqual(self.sales_for_item() - self.before, 1)

    def test_expired_key_does_not_block_a_new_order(self):
        key = f'phase9-{uuid.uuid4()}'
        first = self.post(key)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(self.sales_for_item() - self.before, 1)

        self.execute(
            "UPDATE idempotency_keys SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 hour' "
            "WHERE order_number = %s AND branch_id = %s",
            (first.get_json().get('order_id'), self.branch_id),
        )

        again = self.post(key)
        self.assertEqual(again.status_code, 200, again.get_data(as_text=True))
        self.assertEqual(self.sales_for_item() - self.before, 2,
                         'an expired key suppressed a genuine new order')

    def test_no_key_still_takes_the_order(self):
        """A caller without a key gets no de-duplication, but must not be refused."""
        first = self.post(None)
        second = self.post(None)
        self.assertEqual(first.status_code, 200, first.get_data(as_text=True))
        self.assertEqual(second.status_code, 200, second.get_data(as_text=True))
        self.assertNotIn('idempotent', second.get_json())
        self.assertEqual(self.sales_for_item() - self.before, 2)


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the idempotency store tests')
class IdempotencyStoreTest(unittest.TestCase):

    def setUp(self):
        self.keys = []

    def tearDown(self):
        for key in self.keys:
            conn = get_db_connection()
            if conn:
                cur = conn.cursor()
                cur.execute("DELETE FROM idempotency_keys WHERE key_hash = %s",
                            (idempotency_store._hash_key(key, 1),))
                conn.commit()
                cur.close()
                release_db_connection(conn)

    def test_first_order_wins_when_a_key_is_stored_twice(self):
        if not database_available():
            self.skipTest('database unavailable')
        app = create_app()
        with app.test_request_context('/'):
            from flask import session
            session['branch_id'] = 1
            key = f'phase9-{uuid.uuid4()}'
            self.keys.append(key)
            self.assertTrue(idempotency_store.set(key, 111, 111))
            self.assertTrue(idempotency_store.set(key, 222, 222))
            self.assertEqual(idempotency_store.get(key), 111,
                             'a stored key was repointed at a later order')

    def test_expiry_is_twenty_four_hours_on_the_database_clock(self):
        """A key lives 24h from the database's now, not this process's clock."""
        if not database_available():
            self.skipTest('database unavailable')
        app = create_app()
        with app.test_request_context('/'):
            from flask import session
            session['branch_id'] = 1
            key = f'phase9-{uuid.uuid4()}'
            self.keys.append(key)
            idempotency_store.set(key, 333, 333)
            self.assertEqual(idempotency_store.get(key), 333)

            remaining = self.fetch_one(
                "SELECT EXTRACT(EPOCH FROM (expires_at - CURRENT_TIMESTAMP)) AS seconds "
                "FROM idempotency_keys WHERE key_hash = %s",
                (idempotency_store._hash_key(key, 1),),
            )
            self.assertGreater(remaining['seconds'], 23 * 3600)
            self.assertLess(remaining['seconds'], 25 * 3600)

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


if __name__ == '__main__':
    unittest.main()
