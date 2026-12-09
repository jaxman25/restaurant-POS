"""Phase 4 of docs/TESTING_STRATEGY.md: inventory integrity.

Each case builds its own inventory item, menu item and recipe, sells through the
real order endpoint and then removes the fixtures. **It writes real rows** and is
opt-in:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_inventory_phase4 -v

What is checked: a sale removes exactly the recipe quantity (times the line
quantity), receiving stock leaves a visible movement, an oversell is refused
instead of going negative, the low-stock boundary is inclusive, and two tills
selling the last unit cannot both succeed.
"""
import os
import threading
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the inventory tests')
class InventoryTest(unittest.TestCase):
    RECIPE_QUANTITY = 2

    @classmethod
    def setUpClass(cls):
        if not database_available():
            raise unittest.SkipTest('database unavailable')
        cls.app = create_app()
        cls.client = cls.app.test_client()
        response = cls.client.post('/api/auth/login', json={'pin': PIN})
        if response.status_code != 200:
            raise unittest.SkipTest(f'login failed: {response.status_code}')

    # ---- fixture -------------------------------------------------------

    def setUp(self):
        tag = uuid.uuid4().hex[:8]
        self.fixtures = {}
        self.build_fixture(f'P4 Stock {tag}', stock=10, reorder=5)

    def build_fixture(self, name, stock, reorder):
        """Create inventory item + menu item + recipe; remember ids to clean up."""
        inv = self.client.post('/api/inventory', json={
            'name': name, 'unit': 'g', 'reorder': reorder,
            'cost': 2.0, 'stock': stock, 'category': 'Other',
        }).get_json()
        self.assertTrue(inv.get('success'), inv)
        self.fixtures['inventory_id'] = inv['id']

        menu = self.client.post('/api/menu-items', json={
            'name': f'{name} Dish', 'price': 120, 'category': 'Drinks',
        }).get_json()
        self.assertTrue(menu.get('success'), menu)
        self.fixtures['menu_item_id'] = menu.get('id') or menu.get('item_id')

        recipe = self.client.post(
            f"/api/menu-items/{self.fixtures['menu_item_id']}/ingredients",
            json={
                'inventory_item_id': self.fixtures['inventory_id'],
                'quantity': self.RECIPE_QUANTITY,
                'unit': 'g',
            },
        ).get_json()
        self.assertTrue(recipe.get('success'), recipe)
        self.fixtures['recipe_id'] = recipe['id']
        return self.fixtures

    @classmethod
    def tearDownClass(cls):
        # Every fixture in this suite is named "P4 ..."; remove the sales they
        # booked so a run does not leave phantom trading behind.
        purge_test_sales(['P4 '])

    def tearDown(self):
        # Recipe first: the inventory item is referenced by it.
        if 'recipe_id' in self.fixtures:
            self.client.delete(f"/api/recipe-ingredients/{self.fixtures['recipe_id']}")
        if 'menu_item_id' in self.fixtures:
            self.client.delete(f"/api/menu-items/{self.fixtures['menu_item_id']}")
        if 'inventory_id' in self.fixtures:
            self.client.delete(f"/api/inventory/{self.fixtures['inventory_id']}")

    # ---- helpers -------------------------------------------------------

    def stock(self, client=None):
        client = client or self.client
        payload = client.get('/api/inventory').get_json()
        for item in payload.get('inventory') or []:
            if item['id'] == self.fixtures['inventory_id']:
                return round(float(item['stock']), 3)
        self.fail('inventory item disappeared')

    def movements(self, kind=None, client=None):
        client = client or self.client
        payload = client.get('/api/inventory/transactions').get_json()
        rows = [row for row in payload.get('transactions') or []
                if row.get('item_id') == self.fixtures['inventory_id']]
        if kind:
            rows = [row for row in rows if row.get('type') == kind]
        return rows

    def place(self, quantity=1, key=None, client=None):
        client = client or self.client
        headers = {'X-Idempotency-Key': key or f'phase4-{uuid.uuid4()}'}
        return client.post('/api/orders', json={
            'items': [{
                'id': self.fixtures['menu_item_id'],
                'name': f"P4 Dish {self.fixtures['menu_item_id']}",
                'price': 120,
                'quantity': quantity,
            }],
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }, headers=headers)

    def receive(self, quantity):
        return self.client.post(
            f"/api/inventory/{self.fixtures['inventory_id']}/receive",
            json={'quantity': quantity},
        )

    # ---- cases ---------------------------------------------------------

    def test_sale_decrements_exactly_the_recipe_quantity(self):
        self.assertEqual(self.stock(), 10)
        first = self.place(quantity=1).get_json()
        self.assertTrue(first['success'], first)
        self.assertEqual(self.stock(), 8, 'one sale should consume one recipe unit')

        second = self.place(quantity=3).get_json()
        self.assertTrue(second['success'], second)
        self.assertEqual(self.stock(), 2, 'quantity 3 should consume 3 recipe units')

        sold = self.movements('sold')
        self.assertEqual(len(sold), 2, sold)
        self.assertEqual(sorted(float(row['quantity']) for row in sold), [2.0, 6.0])

    def test_receive_writes_a_visible_movement_row(self):
        response = self.receive(5)
        self.assertTrue(response.get_json()['success'], response.get_data(as_text=True))
        self.assertEqual(self.stock(), 15)

        received = self.movements('received')
        self.assertEqual(len(received), 1, 'received stock left no visible movement')
        self.assertEqual(float(received[0]['quantity']), 5.0)
        self.assertEqual(received[0].get('branch_id'), self.branch_id())

    def test_oversell_is_refused(self):
        response = self.place(quantity=6).get_json()  # needs 12 g, has 10
        self.assertFalse(response['success'], response)
        self.assertIn('Insufficient stock', response['error'])
        self.assertIsNone(response.get('order_id'))
        self.assertEqual(self.stock(), 10, 'a refused sale still moved stock')
        self.assertEqual(self.movements('sold'), [])

    def test_low_stock_boundary_is_inclusive(self):
        # Recipe consumes 2, so 12 -> 10 (above 8) -> 8 (exactly on it).
        self.tearDown()
        self.fixtures = {}
        self.build_fixture(f'P4 Boundary {uuid.uuid4().hex[:6]}', stock=12, reorder=8)

        above = self.place(quantity=1).get_json()
        self.assertTrue(above['success'], above)
        self.assertEqual(self.stock(), 10)
        self.assertNotIn('warnings', above, 'stock above the threshold flagged as low')

        at_threshold = self.place(quantity=1).get_json()
        self.assertTrue(at_threshold['success'], at_threshold)
        self.assertEqual(self.stock(), 8)
        warnings = at_threshold.get('warnings', {}).get('low_stock') or []
        self.assertTrue(warnings, 'stock at or below the threshold was not flagged')

    def test_two_tills_cannot_sell_the_last_unit(self):
        self.tearDown()
        self.fixtures = {}
        self.build_fixture(f'P4 Last {uuid.uuid4().hex[:6]}', stock=2, reorder=1)

        barrier = threading.Barrier(2)
        results = []

        def sell():
            client = self.app.test_client()
            client.post('/api/auth/login', json={'pin': PIN})
            barrier.wait(timeout=10)
            body = self.place(quantity=1, client=client).get_json()
            results.append(body.get('success'))

        threads = [threading.Thread(target=sell) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(len(results), 2, f'both threads did not finish: {results}')
        self.assertEqual(sorted(results), [False, True],
                         f'exactly one sale should win, got {results}')
        self.assertEqual(self.stock(), 0, 'stock went past zero or was not deducted')
        self.assertEqual(len(self.movements('sold')), 1)

    def branch_id(self):
        with self.client.session_transaction() as session:
            return session.get('branch_id')


if __name__ == '__main__':
    unittest.main()
