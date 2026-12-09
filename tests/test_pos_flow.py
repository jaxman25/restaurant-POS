"""End-to-end smoke tests for authentication and the POS order flow.

Two tiers:

* Always on (needs a reachable database): the login endpoint rejects malformed
  and unknown PINs. These are read-only and safe to run anywhere.
* Opt-in: logs in with a real PIN and places one order end-to-end. Enabled only
  when ``POS_SMOKE_PIN`` is set, because it WRITES a real sale row:

      POS_SMOKE_PIN=123456 python -m unittest tests.test_pos_flow -v

``POS_SMOKE_PIN`` must be a 6-8 digit PIN that already exists in the database.
"""
import os
import unittest
import uuid

from app import create_app
from db import get_db_connection, release_db_connection

SMOKE_PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    """True when the configured PostgreSQL instance accepts a connection."""
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


class LoginSmokeTest(unittest.TestCase):
    """Read-only checks against the real login endpoint."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def setUp(self):
        if not database_available():
            self.skipTest('database unavailable')

    def test_login_rejects_malformed_pin(self):
        response = self.client.post('/api/auth/login', json={'pin': 'abc'})
        if response.status_code == 429:
            self.skipTest('login rate limited; retry in a minute')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.get_json()['success'])

    def test_login_rejects_unknown_pin(self):
        response = self.client.post('/api/auth/login', json={'pin': '918273'})
        if response.status_code == 429:
            self.skipTest('login rate limited; retry in a minute')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.get_json()['error'], 'Invalid PIN')


@unittest.skipUnless(SMOKE_PIN, 'set POS_SMOKE_PIN to run the POS order flow')
class PosOrderFlowSmokeTest(unittest.TestCase):
    """Full login -> menu -> order -> kitchen flow. Writes one sale row."""

    @classmethod
    def setUpClass(cls):
        if not database_available():
            raise unittest.SkipTest('database unavailable')
        cls.app = create_app()
        cls.client = cls.app.test_client()

        response = cls.client.post('/api/auth/login', json={'pin': SMOKE_PIN})
        if response.status_code == 429:
            raise unittest.SkipTest('login rate limited; retry in a minute')
        if response.status_code != 200:
            raise unittest.SkipTest(
                f"POS_SMOKE_PIN login failed ({response.status_code}): "
                f"{response.get_data(as_text=True)[:200]}"
            )
        cls.login_payload = response.get_json()

    def test_01_login_returns_permissions(self):
        payload = self.login_payload
        self.assertTrue(payload['success'])
        self.assertIn('user', payload)
        self.assertIsInstance(payload['user'].get('permissions'), dict)
        self.assertIsInstance(payload['user'].get('permissions_granular'), dict)
        self.assertIn('branch', payload)

    def test_02_menu_is_available(self):
        response = self.client.get('/api/menu-items')
        self.assertEqual(response.status_code, 200)
        payload = response.get_json()
        self.assertTrue(payload['success'])
        self.assertIsInstance(payload['items'], list)

    def test_03_place_order_and_see_it_in_the_kitchen(self):
        menu = self.client.get('/api/menu-items').get_json()
        items = menu.get('items') or []
        if not items:
            self.skipTest('no menu items in this database')

        item = items[0]
        idempotency_key = f"smoke-test-{uuid.uuid4()}"

        order_payload = {
            'items': [{
                'id': item['id'],
                'name': item.get('name'),
                'price': item.get('price'),
                'quantity': 1,
            }],
            'total': 0,          # server recalculates and does not trust the client
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }

        response = self.client.post(
            '/api/orders',
            json=order_payload,
            headers={'X-Idempotency-Key': idempotency_key},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        created = response.get_json()
        self.assertTrue(created['success'], created)
        self.assertIsNotNone(created.get('order_id'))

        # Idempotency: replaying the same key must not create a second order.
        replay = self.client.post(
            '/api/orders',
            json=order_payload,
            headers={'X-Idempotency-Key': idempotency_key},
        )
        self.assertEqual(replay.status_code, 200)
        self.assertTrue(replay.get_json().get('idempotent'))

        # The kitchen feed must show the order we just created.
        kitchen = self.client.get('/api/kitchen-orders')
        self.assertEqual(kitchen.status_code, 200)
        orders = kitchen.get_json().get('orders') or []
        self.assertTrue(orders, 'kitchen feed is empty after creating an order')

        # The kitchen feed carries its own row id plus the display order number;
        # the API's order_id is the display number, not the primary key.
        ids = {
            str(value)
            for order in orders
            for value in (order.get('order_number'), order.get('id'), order.get('order_id'))
            if value is not None
        }
        self.assertIn(str(created['order_id']), ids)


if __name__ == '__main__':
    unittest.main()
