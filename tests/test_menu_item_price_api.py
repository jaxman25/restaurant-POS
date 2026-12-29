"""PUT /api/menu-items/<id>: edit a menu item's price.

Covers the new price route (route count 101), its validation, branch scoping
and the menu.edit permission, the rule that an item with active sizes takes
its price from the lowest size, and the price that PUT .../components writes
together with the parts in one request.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_menu_item_price_api -v
"""
import os
import unittest
import uuid

from app import create_app
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')
SIZE_PRICE_ERROR = 'This item has sizes. Edit the price in the Sizes dialog.'
MIN_PARTS_ERROR = 'A combo needs at least 2 parts.'


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the menu price tests')
class MenuItemPriceApiTest(unittest.TestCase):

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

    def db_execute(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            try:
                cur.execute(sql, params)
                conn.commit()
            finally:
                cur.close()
        finally:
            release_db_connection(conn)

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

    def setUp(self):
        self.item_ids = []
        self.branch_ids = []

    def tearDown(self):
        for item_id in self.item_ids:
            self.client.delete(f'/api/menu-items/{item_id}')
            self.db_execute('DELETE FROM menu_items WHERE id = %s', (item_id,))
        for branch_id in self.branch_ids:
            self.db_execute('DELETE FROM menu_items WHERE branch_id = %s', (branch_id,))
            self.db_execute('DELETE FROM branches WHERE id = %s', (branch_id,))

    # ---- helpers -------------------------------------------------------

    def create_item(self, name=None, price=1000, variants=None, components=None):
        payload = {
            'name': name or f'Price API {uuid.uuid4().hex[:8]}',
            'price': price,
            'category': 'Mains',
        }
        if variants is not None:
            payload['variants'] = variants
        if components is not None:
            payload['components'] = components
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.item_ids.append(item_id)
        return item_id

    def put_price(self, item_id, body):
        return self.client.put(f'/api/menu-items/{item_id}', json=body)

    def put_components(self, item_id, body):
        return self.client.put(
            f'/api/menu-items/{item_id}/components', json=body
        )

    def menu_item(self, item_id):
        body = self.client.get('/api/menu-items').get_json()
        for item in body.get('items') or []:
            if item['id'] == item_id:
                return item
        return None

    def other_branch(self):
        row = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('Price Other Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'PB-{uuid.uuid4().hex[:6].upper()}',),
        )
        self.branch_ids.append(row['id'])
        return row['id']

    # ---- the price route -----------------------------------------------

    def test_put_sets_a_plain_item_price(self):
        item_id = self.create_item(price=1000)
        response = self.put_price(item_id, {'price': 1250.5})
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        body = response.get_json()
        self.assertTrue(body['success'])
        self.assertEqual(1250.5, body['price'])
        self.assertEqual(1250.5, self.menu_item(item_id)['price'])

    def test_bad_prices_are_refused(self):
        item_id = self.create_item(price=1000)
        cases = [
            ('zero', {'price': 0}, 'Price must be greater than zero'),
            ('negative', {'price': -5}, 'Price cannot be negative'),
            ('text', {'price': 'abc'}, 'Invalid price format'),
            ('missing', {}, 'Invalid price format'),
        ]
        for label, body, message in cases:
            with self.subTest(label):
                response = self.put_price(item_id, body)
                self.assertEqual(400, response.status_code, label)
                self.assertEqual(message, response.get_json()['error'])
        self.assertEqual(1000, self.menu_item(item_id)['price'])

    def test_price_is_branch_scoped(self):
        branch_id = self.other_branch()
        foreign = self.db_one(
            "INSERT INTO menu_items (name, price, category, branch_id) "
            "VALUES (%s, 100, 'Mains', %s) RETURNING id",
            (f'Foreign Price {uuid.uuid4().hex[:6]}', branch_id),
        )
        response = self.put_price(foreign['id'], {'price': 200})
        self.assertEqual(404, response.status_code)
        self.assertEqual('Menu item not found', response.get_json()['error'])
        self.assertEqual(
            100,
            self.db_one('SELECT price FROM menu_items WHERE id = %s', (foreign['id'],))['price'],
        )

    def test_price_needs_menu_edit(self):
        item_id = self.create_item(price=1000)
        with self.app.test_client() as cashier:
            with cashier.session_transaction() as session:
                session['user_id'] = 1
                session['user_name'] = 'price-tester'
                session['user_role'] = 'cashier'
                session['branch_id'] = self.branch_id
                session['permissions_granular'] = {'menu.view': True}
            response = cashier.put(
                f'/api/menu-items/{item_id}', json={'price': 200}
            )
            self.assertEqual(403, response.status_code)
            self.assertIn('menu.edit', response.get_json()['error'])
        self.assertEqual(1000, self.menu_item(item_id)['price'])

    # ---- the sizes rule ------------------------------------------------

    def test_an_item_with_active_sizes_points_at_the_sizes_dialog(self):
        item_id = self.create_item(price=1000, variants=[
            {'name': 'Small', 'price': 500},
            {'name': 'Large', 'price': 900},
        ])
        self.assertEqual(500, self.menu_item(item_id)['price'])

        response = self.put_price(item_id, {'price': 700})
        self.assertEqual(400, response.status_code)
        self.assertEqual(SIZE_PRICE_ERROR, response.get_json()['error'])
        self.assertEqual(500, self.menu_item(item_id)['price'])

        # With every size switched off the parent price is editable again.
        response = self.client.put(
            f'/api/menu-items/{item_id}/variants',
            json={'variants': [
                {'name': 'Small', 'price': 500, 'is_active': False},
                {'name': 'Large', 'price': 900, 'is_active': False},
            ]},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        response = self.put_price(item_id, {'price': 700})
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.assertEqual(700, self.menu_item(item_id)['price'])

    # ---- price saved with the parts ------------------------------------

    def test_components_put_writes_the_price_in_one_request(self):
        coke = self.create_item()
        fries = self.create_item()
        combo = self.create_item(price=400)
        response = self.put_components(combo, {
            'components': [
                {'component_item_id': coke, 'quantity': 1},
                {'component_item_id': fries, 'quantity': 1},
            ],
            'price': 350,
        })
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        body = response.get_json()
        self.assertEqual(350, body['price'])
        item = self.menu_item(combo)
        self.assertEqual(350, item['price'])
        self.assertEqual(2, len(item['components']))
        self.assertTrue(item['has_components'])

    def test_components_put_without_a_price_keeps_the_price(self):
        coke = self.create_item()
        fries = self.create_item()
        combo = self.create_item(price=400)
        response = self.put_components(combo, {
            'components': [
                {'component_item_id': coke, 'quantity': 1},
                {'component_item_id': fries, 'quantity': 1},
            ],
        })
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.assertEqual(400, response.get_json()['price'])
        self.assertEqual(400, self.menu_item(combo)['price'])

    def test_a_refused_price_leaves_the_parts_alone(self):
        coke = self.create_item()
        fries = self.create_item()
        combo = self.create_item(price=400, components=[
            {'component_item_id': coke, 'quantity': 1},
            {'component_item_id': fries, 'quantity': 2},
        ])
        before = self.menu_item(combo)['components']

        response = self.put_components(combo, {
            'components': [
                {'component_item_id': coke, 'quantity': 9},
                {'component_item_id': fries, 'quantity': 1},
            ],
            'price': 0,
        })
        self.assertEqual(400, response.status_code)
        self.assertEqual('Price must be greater than zero', response.get_json()['error'])
        item = self.menu_item(combo)
        self.assertEqual(before, item['components'])
        self.assertEqual(400, item['price'])

    def test_a_sized_combo_price_is_refused_with_the_parts(self):
        coke = self.create_item()
        fries = self.create_item()
        combo = self.create_item(
            price=300,
            components=[
                {'component_item_id': coke, 'quantity': 1},
                {'component_item_id': fries, 'quantity': 1},
            ],
            variants=[{'name': 'Small', 'price': 300}, {'name': 'Large', 'price': 500}],
        )
        response = self.put_components(combo, {
            'components': [
                {'component_item_id': coke, 'quantity': 2},
                {'component_item_id': fries, 'quantity': 1},
            ],
            'price': 450,
        })
        self.assertEqual(400, response.status_code)
        self.assertEqual(SIZE_PRICE_ERROR, response.get_json()['error'])
        item = self.menu_item(combo)
        self.assertEqual([1.0, 1.0], [r['quantity'] for r in item['components']])
        self.assertEqual(300, item['price'])

    # ---- one part is not a combo ---------------------------------------

    def test_one_part_is_not_a_combo(self):
        coke = self.create_item()
        response = self.put_components(self.create_item(), {
            'components': [{'component_item_id': coke, 'quantity': 1}],
        })
        self.assertEqual(400, response.status_code)
        self.assertEqual(MIN_PARTS_ERROR, response.get_json()['error'])


if __name__ == '__main__':
    unittest.main()
