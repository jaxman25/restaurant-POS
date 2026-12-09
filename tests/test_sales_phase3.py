"""Phase 3 of docs/TESTING_STRATEGY.md: the money path.

Checks that the server, not the client, decides what a sale costs, that a
quantity is charged and cooked, that a replayed request cannot double-charge,
and that a discount cannot exceed the sale it is applied to.

**This tier writes real sales rows** (one per case, plus one kitchen ticket),
because the totals only exist once they are persisted. It is opt-in for that
reason:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_sales_phase3 -v

It uses the two cheapest menu items and never deletes anything, so the rows it
leaves behind are ordinary small sales. There is no void endpoint yet — the
strategy's void case has nothing to call.
"""
import os
import unittest
import uuid

from app import create_app
from db import get_db_connection, release_db_connection
from tests.support import purge_test_sales

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the money-path tests')
class MoneyPathTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        if not database_available():
            raise unittest.SkipTest('database unavailable')
        cls.app = create_app()
        cls.client = cls.app.test_client()

        response = cls.client.post('/api/auth/login', json={'pin': PIN})
        if response.status_code != 200:
            raise unittest.SkipTest(f'login failed: {response.status_code}')

        menu = cls.client.get('/api/menu-items').get_json()
        items = [item for item in (menu.get('items') or []) if float(item.get('price') or 0) > 0]

        # This branch has no menu at all, so the money path has nothing to sell.
        # Create two clearly-named items and remove them when the class is done.
        cls.created = []
        if len(items) < 2:
            for index, (name, price) in enumerate([('Phase3 Test Item A', 150.0),
                                                  ('Phase3 Test Item B', 220.0)]):
                response = cls.client.post('/api/menu-items', json={
                    'name': f'{name} {uuid.uuid4().hex[:6]}',
                    'price': price,
                    'category': 'Drinks',
                })
                body = response.get_json() or {}
                if not body.get('success'):
                    raise unittest.SkipTest(f'cannot create a test menu item: {body}')
                cls.created.append(body.get('id') or body.get('item_id'))
            items = cls.client.get('/api/menu-items').get_json().get('items') or []
            items = [item for item in items if float(item.get('price') or 0) > 0]

        if len(items) < 2:
            raise unittest.SkipTest('need at least two priced menu items')
        cls.items = sorted(items, key=lambda item: float(item['price']))[:2]

    @classmethod
    def tearDownClass(cls):
        for item_id in getattr(cls, 'created', []):
            cls.client.delete(f'/api/menu-items/{item_id}')
        # The sales these items produced would otherwise show up as today's
        # trading for the next suite that reads the reports.
        purge_test_sales(['Phase3 Test Item'])

    # ---- helpers -------------------------------------------------------

    def place(self, lines, key=None, **overrides):
        payload = {
            'items': lines,
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }
        payload.update(overrides)
        headers = {'X-Idempotency-Key': key} if key else {}
        return self.client.post('/api/orders', json=payload, headers=headers)

    @staticmethod
    def line(item, quantity=1):
        return {
            'id': item['id'],
            'name': item['name'],
            'price': float(item['price']),
            'quantity': quantity,
        }

    @staticmethod
    def sale(order_number):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("SELECT * FROM daily_sales WHERE order_number = %s", (order_number,))
            row = cur.fetchone()
            cur.close()
            return row
        finally:
            release_db_connection(conn)

    @staticmethod
    def count_rows(table, order_number):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) AS n FROM {table} WHERE order_number = %s", (order_number,))
            row = cur.fetchone()
            cur.close()
            return int(row['n'])
        finally:
            release_db_connection(conn)

    def kitchen_ticket(self, order_number):
        response = self.client.get('/api/kitchen-orders')
        self.assertEqual(response.status_code, 200)
        for order in response.get_json().get('orders') or []:
            if str(order.get('order_number')) == str(order_number):
                return order
        self.fail(f'no kitchen ticket for order {order_number}')

    # ---- cases ---------------------------------------------------------

    def test_total_equals_the_line_items(self):
        item = self.items[0]
        price = float(item['price'])
        response = self.place([self.line(item)])
        body = response.get_json()
        self.assertTrue(body['success'], body)

        sale = self.sale(body['order_id'])
        self.assertIsNotNone(sale, 'sale was not persisted')
        # Prices are VAT-inclusive, so the total equals the line items.
        self.assertAlmostEqual(float(sale['subtotal']), price, places=2)
        self.assertAlmostEqual(float(sale['total']), price, places=2, delta=0.01)

        stored = sale['items']
        self.assertEqual(len(stored), 1)
        self.assertEqual(int(stored[0]['quantity']), 1)

    def test_quantity_is_charged_and_cooked(self):
        item = self.items[0]
        price = float(item['price'])
        quantity = 3
        response = self.place([self.line(item, quantity)])
        body = response.get_json()
        self.assertTrue(body['success'], body)

        sale = self.sale(body['order_id'])
        self.assertAlmostEqual(float(sale['subtotal']), price * quantity, places=2)
        self.assertAlmostEqual(float(sale['total']), price * quantity, places=2, delta=0.01)
        self.assertEqual(int(sale['items'][0]['quantity']), quantity)

        ticket = self.kitchen_ticket(body['order_id'])
        counted = sum(
            int(entry.get('quantity') or 0)
            for entry in (ticket.get('items') or [])
            if entry.get('name') == item['name']
        )
        self.assertEqual(counted, quantity, 'kitchen ticket lost the quantity')

    def test_client_cannot_shave_the_total(self):
        item = self.items[0]
        price = float(item['price'])
        response = self.place([self.line(item)], total=price - 0.5)
        body = response.get_json()
        self.assertTrue(body['success'], body)

        sale = self.sale(body['order_id'])
        self.assertAlmostEqual(float(sale['total']), price, places=2, delta=0.01,
                               msg='server adopted the client-supplied total')

    def test_cash_tender_below_the_total_is_refused(self):
        item = self.items[0]
        price = float(item['price'])
        response = self.place(
            [self.line(item)],
            total=price,
            paymentMethod='cash',
            tendered=max(0.0, price - 5),
        )
        body = response.get_json()
        self.assertFalse(body['success'], body)
        self.assertIn('less than the total', body['error'])
        self.assertIsNone(body.get('order_id'))

    def test_replayed_request_creates_one_sale(self):
        item = self.items[1]
        key = f'phase3-{uuid.uuid4()}'
        first = self.place([self.line(item)], key=key).get_json()
        self.assertTrue(first['success'], first)

        replay = self.place([self.line(item)], key=key).get_json()
        self.assertTrue(replay['success'])
        self.assertTrue(replay.get('idempotent'))
        self.assertEqual(replay['order_id'], first['order_id'])

        self.assertEqual(self.count_rows('daily_sales', first['order_id']), 1)
        self.assertEqual(self.count_rows('kitchen_orders', first['order_id']), 1)

    def test_invalid_quantity_is_refused(self):
        item = self.items[0]
        for quantity in (0, -2, 'many', 1000):
            with self.subTest(quantity=quantity):
                body = self.place([self.line(item, quantity)]).get_json()
                self.assertFalse(body['success'], body)
                self.assertIn('Invalid quantity', body['error'])

    def test_discount_cannot_exceed_the_sale(self):
        item = self.items[0]
        price = float(item['price'])
        created = self.place([self.line(item)]).get_json()
        self.assertTrue(created['success'], created)
        sale_id = created['order_internal_id']

        too_much = self.client.post(
            '/api/pos/apply-discount',
            json={'order_id': sale_id, 'discount_amount': price + 100},
        )
        self.assertEqual(too_much.status_code, 400, too_much.get_data(as_text=True))

        negative = self.client.post(
            '/api/pos/apply-discount',
            json={'order_id': sale_id, 'discount_amount': -1},
        )
        self.assertEqual(negative.status_code, 400, negative.get_data(as_text=True))

        self.assertAlmostEqual(
            float(self.sale(created['order_id'])['total']), price, places=2, delta=0.01,
            msg='a rejected discount still changed the sale',
        )


if __name__ == '__main__':
    unittest.main()
