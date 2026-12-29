"""Combo step 3: the order expands a combo into parts, stations and stock.

A combo is a normal menu item that owns component rows. Selling it must produce
one sale line at the combo price with the parts nested, flat kitchen lines, one
station group per part station, and one recipe deduction per part. These cases
build their own stations, menu items, recipes and stock, sell through the real
order endpoint, and remove everything afterwards.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_combo_order_phase3 -v
"""
import json
import os
import unittest
import uuid
from datetime import datetime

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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the combo order tests')
class ComboOrderTest(unittest.TestCase):
    COKE_RECIPE = 2
    FRIES_RECIPE = 3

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

    @classmethod
    def tearDownClass(cls):
        # Every fixture in this suite is named "C3 ..."; the combo lines also
        # carry their part names, so delete the sales by the fixture name.
        purge_test_sales(['C3 '])

    # ---- helpers -------------------------------------------------------

    def setUp(self):
        self.item_ids = []
        self.combo_ids = []
        self.station_ids = []
        self.inventory_ids = []
        self.recipe_ids = []
        self.order_numbers = []

    def tearDown(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            for order_number in self.order_numbers:
                cur.execute('DELETE FROM kitchen_orders WHERE order_number = %s', (order_number,))
                cur.execute('DELETE FROM daily_sales WHERE order_number = %s', (order_number,))
            for sale_id in getattr(self, 'extra_sale_ids', []):
                cur.execute('DELETE FROM daily_sales WHERE id = %s', (sale_id,))
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

        for recipe_id in self.recipe_ids:
            self.client.delete(f'/api/recipe-ingredients/{recipe_id}')
        # Combos first: a part cannot be deleted while a combo uses it.
        for combo_id in self.combo_ids:
            self.client.delete(f'/api/menu-items/{combo_id}')
        for item_id in self.item_ids:
            self.client.delete(f'/api/menu-items/{item_id}')
        for station_id in self.station_ids:
            self.client.delete(f'/api/kitchen-stations/{station_id}')
        for inventory_id in self.inventory_ids:
            self.client.delete(f'/api/inventory/{inventory_id}')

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

    def create_station(self, label):
        tag = uuid.uuid4().hex[:6]
        payload = {'name': f'C3 {label} {tag}', 'code': 'C3' + tag.upper()}
        response = self.client.post('/api/kitchen-stations', json=payload)
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        station_id = response.get_json()['id']
        self.station_ids.append(station_id)
        return {'id': station_id, 'name': payload['name'], 'code': payload['code']}

    def create_item(self, name, price, station_id=None):
        payload = {
            'name': f'C3 {name} {uuid.uuid4().hex[:6]}',
            'price': price,
            'category': 'Mains',
        }
        if station_id is not None:
            payload['station_ids'] = [station_id]
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.item_ids.append(item_id)
        return {'id': item_id, 'name': payload['name']}

    def create_combo(self, name, price, parts):
        payload = {
            'name': f'C3 {name} {uuid.uuid4().hex[:6]}',
            'price': price,
            'category': 'Mains',
            'components': [
                {'component_item_id': part['id'], 'quantity': quantity}
                for part, quantity in parts
            ],
        }
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        combo_id = response.get_json()['id']
        self.combo_ids.append(combo_id)
        return {'id': combo_id, 'name': payload['name']}

    def add_recipe(self, item, inventory, quantity):
        response = self.client.post(
            f"/api/menu-items/{item['id']}/ingredients",
            json={'inventory_item_id': inventory['id'], 'quantity': quantity, 'unit': 'g'},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.recipe_ids.append(response.get_json()['id'])

    def create_inventory(self, name, stock):
        payload = {
            'name': f'C3 {name} {uuid.uuid4().hex[:6]}',
            'unit': 'g',
            'reorder': 0,
            'cost': 1,
            'stock': stock,
            'category': 'Other',
        }
        response = self.client.post('/api/inventory', json=payload)
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        inventory_id = response.get_json()['id']
        self.inventory_ids.append(inventory_id)
        return {'id': inventory_id, 'name': payload['name']}

    def stock_of(self, inventory):
        body = self.client.get('/api/inventory').get_json()
        for row in body.get('inventory') or []:
            if row['id'] == inventory['id']:
                return round(float(row['stock']), 3)
        self.fail('inventory item disappeared from the list')

    def menu_item(self, item_id):
        body = self.client.get('/api/menu-items').get_json()
        for item in body.get('items') or []:
            if item['id'] == item_id:
                return item
        self.fail(f'menu item {item_id} is not in the list')

    def place(self, lines, quantity=1, key=None):
        """Post one order. lines: [{id, variant_id?}]."""
        payload = {
            'items': [
                {
                    'id': line['id'],
                    'name': 'C3 client name',
                    'price': 1,
                    'quantity': line.get('quantity', quantity),
                    **({'variant_id': line['variant_id']} if line.get('variant_id') else {}),
                }
                for line in lines
            ],
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }
        response = self.client.post(
            '/api/orders',
            json=payload,
            headers={'X-Idempotency-Key': key or f'c3-{uuid.uuid4()}'},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        body = response.get_json()
        if body.get('success'):
            self.order_numbers.append(body['order_id'])
        return body

    def order(self, lines, quantity=1):
        body = self.place(lines, quantity=quantity)
        self.assertTrue(body.get('success'), body)
        return body['order_id']

    def sale_line_items(self, order_number):
        row = self.db_one(
            'SELECT items, subtotal, total FROM daily_sales WHERE order_number = %s',
            (order_number,),
        )
        self.assertIsNotNone(row, 'the sale row is missing')
        items = row['items']
        if isinstance(items, str):
            items = json.loads(items)
        return items, row

    def ticket(self, order_number):
        response = self.client.get('/api/kitchen-orders')
        self.assertEqual(200, response.status_code)
        for order in response.get_json()['orders']:
            if order.get('order_number') == order_number:
                return order
        self.fail(f'order {order_number} is not in the kitchen feed')

    def combo_fixture(self, coke_stock=10, fries_stock=10):
        """Two parts on two stations, a combo of both, one recipe each."""
        bar = self.create_station('Bar')
        grill = self.create_station('Grill')
        coke = self.create_item('Coke', 100, bar['id'])
        fries = self.create_item('Fries', 100, grill['id'])
        coke_stock_item = self.create_inventory('Coke syrup', coke_stock)
        fries_stock_item = self.create_inventory('Fries stock', fries_stock)
        self.add_recipe(coke, coke_stock_item, self.COKE_RECIPE)
        self.add_recipe(fries, fries_stock_item, self.FRIES_RECIPE)
        combo = self.create_combo('Coke + Fries', 350, [(coke, 1), (fries, 1)])
        return {
            'bar': bar,
            'grill': grill,
            'coke': coke,
            'fries': fries,
            'coke_stock': coke_stock_item,
            'fries_stock': fries_stock_item,
            'combo': combo,
        }

    # ---- one combo ------------------------------------------------------

    def test_one_combo_is_one_sale_line_with_its_parts_inside(self):
        fixture = self.combo_fixture()
        order_number = self.order([{'id': fixture['combo']['id']}])

        items, row = self.sale_line_items(order_number)
        self.assertEqual(1, len(items), 'a combo is one sale line')
        line = items[0]
        self.assertEqual(
            {'id', 'name', 'price', 'quantity', 'category', 'combo_components'},
            set(line),
        )
        self.assertEqual(fixture['combo']['id'], line['id'])
        self.assertEqual(350.0, float(line['price']))
        self.assertEqual(1, line['quantity'])
        self.assertEqual([], [key for key in line if key == 'station_code'],
                         'a combo has no single station')
        self.assertEqual(350.0, float(row['subtotal']))

        parts = line['combo_components']
        self.assertEqual(2, len(parts))
        self.assertEqual(
            {fixture['coke']['id'], fixture['fries']['id']},
            {part['id'] for part in parts},
        )
        by_id = {part['id']: part for part in parts}
        self.assertEqual(
            {'id', 'name', 'quantity', 'station_code', 'station_name'},
            set(by_id[fixture['coke']['id']]),
        )
        self.assertEqual(fixture['coke']['name'], by_id[fixture['coke']['id']]['name'])
        self.assertEqual(1.0, by_id[fixture['coke']['id']]['quantity'])
        self.assertEqual(fixture['bar']['code'], by_id[fixture['coke']['id']]['station_code'])
        self.assertEqual(fixture['bar']['name'], by_id[fixture['coke']['id']]['station_name'])
        self.assertEqual(fixture['grill']['code'], by_id[fixture['fries']['id']]['station_code'])
        for part in parts:
            self.assertNotIn('price', part, 'a part carries no price')

    def test_one_combo_makes_two_kitchen_lines_on_two_stations(self):
        fixture = self.combo_fixture()
        order_number = self.order([{'id': fixture['combo']['id']}])
        ticket = self.ticket(order_number)

        lines = ticket['items']
        self.assertEqual(2, len(lines), 'the parts, not the combo, are cooked')
        names = {line['name'] for line in lines}
        self.assertEqual({fixture['coke']['name'], fixture['fries']['name']}, names)
        self.assertNotIn(fixture['combo']['name'], names,
                         'the combo parent must not get a kitchen line')
        for line in lines:
            self.assertEqual(1, line['quantity'])
            self.assertEqual(fixture['combo']['name'], line['combo_name'])
            self.assertEqual(1, line['combo_quantity'])
            self.assertNotIn('variant_name', line)

        by_name = {line['name']: line for line in lines}
        self.assertEqual(fixture['bar']['code'], by_name[fixture['coke']['name']]['station_code'])
        self.assertEqual(fixture['grill']['code'], by_name[fixture['fries']['name']]['station_code'])
        self.assertEqual(
            {fixture['bar']['code']: 'new', fixture['grill']['code']: 'new'},
            ticket['station_status'],
            'a combo adds one station group per part station',
        )
        self.assertEqual('new', ticket['status'])

    def test_one_combo_takes_each_recipe_off_stock_once(self):
        fixture = self.combo_fixture()
        self.order([{'id': fixture['combo']['id']}])

        self.assertEqual(
            10 - self.COKE_RECIPE, self.stock_of(fixture['coke_stock']),
            'the Coke recipe must come off once',
        )
        self.assertEqual(
            10 - self.FRIES_RECIPE, self.stock_of(fixture['fries_stock']),
            'the Fries recipe must come off once',
        )

    # ---- two combos -----------------------------------------------------

    def test_two_combos_double_the_line_the_kitchen_and_both_recipes(self):
        fixture = self.combo_fixture(coke_stock=20, fries_stock=20)
        order_number = self.order([{'id': fixture['combo']['id'], 'quantity': 2}])

        items, _ = self.sale_line_items(order_number)
        self.assertEqual(2, items[0]['quantity'])
        self.assertEqual(700.0, float(items[0]['price']) * items[0]['quantity'])

        ticket = self.ticket(order_number)
        self.assertEqual(2, len(ticket['items']))
        for line in ticket['items']:
            self.assertEqual(2, line['quantity'])
            self.assertEqual(2, line['combo_quantity'])

        self.assertEqual(20 - 2 * self.COKE_RECIPE, self.stock_of(fixture['coke_stock']))
        self.assertEqual(20 - 2 * self.FRIES_RECIPE, self.stock_of(fixture['fries_stock']))

    # ---- a part asked for more than one ---------------------------------

    def test_a_part_quantity_above_one_is_cooked_and_deducted_that_many_times(self):
        bar = self.create_station('Bar')
        coke = self.create_item('Coke', 100, bar['id'])
        # A combo needs at least 2 parts, so the second part is a free extra
        # with no recipe. The Coke part is still asked for twice.
        napkin = self.create_item('Napkin', 0, bar['id'])
        coke_stock = self.create_inventory('Coke syrup', 20)
        self.add_recipe(coke, coke_stock, self.COKE_RECIPE)
        combo = self.create_combo('Double Coke', 250, [(coke, 2), (napkin, 1)])

        order_number = self.order([{'id': combo['id']}])

        items, _ = self.sale_line_items(order_number)
        coke_part = next(
            part for part in items[0]['combo_components']
            if part['id'] == coke['id']
        )
        self.assertEqual(2.0, coke_part['quantity'])

        ticket = self.ticket(order_number)
        self.assertEqual(2, len(ticket['items']))
        coke_line = next(
            line for line in ticket['items'] if line['name'] == coke['name']
        )
        self.assertEqual(2, coke_line['quantity'],
                         '2 x Coke in one combo is two Coke lines of work')
        self.assertEqual(1, coke_line['combo_quantity'])
        self.assertEqual(20 - 2 * self.COKE_RECIPE, self.stock_of(coke_stock))

    # ---- a combo with sizes ---------------------------------------------

    def test_a_combo_size_sets_the_price_and_keeps_the_same_parts(self):
        fixture = self.combo_fixture()
        response = self.client.put(
            f"/api/menu-items/{fixture['combo']['id']}/variants",
            json={'variants': [
                {'name': 'Small', 'price': 300, 'recipe_multiplier': 1},
                {'name': 'Large', 'price': 500, 'recipe_multiplier': 1},
            ]},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        variants = self.menu_item(fixture['combo']['id'])['variants']
        large = next(v for v in variants if v['name'] == 'Large')

        order_number = self.order([{'id': fixture['combo']['id'], 'variant_id': large['id']}])

        items, _ = self.sale_line_items(order_number)
        line = items[0]
        self.assertEqual(500.0, float(line['price']), 'the price comes from the size row')
        self.assertEqual('Large', line['variant_name'])
        self.assertEqual(large['id'], line['variant_id'])
        self.assertEqual(2, len(line['combo_components']))

        # The size multiplier does not reach the parts: each recipe once.
        self.assertEqual(10 - self.COKE_RECIPE, self.stock_of(fixture['coke_stock']))
        self.assertEqual(10 - self.FRIES_RECIPE, self.stock_of(fixture['fries_stock']))

        ticket = self.ticket(order_number)
        self.assertEqual(2, len(ticket['items']))

    # ---- insufficient stock ---------------------------------------------

    def test_insufficient_stock_on_one_part_fails_the_whole_order(self):
        fixture = self.combo_fixture(coke_stock=1, fries_stock=20)

        body = self.place([{'id': fixture['combo']['id'], 'quantity': 2}])
        self.assertFalse(body.get('success'), body)
        self.assertIn('Insufficient stock', body['error'])

        # Nothing was written, and the part that had stock is untouched.
        self.assertEqual(
            0,
            self.db_one(
                'SELECT COUNT(*) AS n FROM daily_sales WHERE items::text LIKE %s',
                (f'%{fixture["combo"]["name"]}%',),
            )['n'],
        )
        self.assertEqual(20, self.stock_of(fixture['fries_stock']))
        self.assertEqual(1, self.stock_of(fixture['coke_stock']))

    # ---- plain orders stay the same -------------------------------------

    def test_a_plain_order_keeps_its_old_line_shapes(self):
        bar = self.create_station('Bar')
        item = self.create_item('Plain', 120, bar['id'])
        order_number = self.order([{'id': item['id']}])

        items, _ = self.sale_line_items(order_number)
        # A1 adds the station to the sale line so the receipt can name it. It is
        # the only new key; an older stored sale keeps its own shape (see
        # test_a_sale_without_parts_reads_back_unchanged).
        self.assertEqual(
            {'id', 'name', 'price', 'quantity', 'category', 'station_code', 'station_name'},
            set(items[0]),
        )

        ticket = self.ticket(order_number)
        self.assertEqual(1, len(ticket['items']))
        self.assertEqual(
            {'name', 'quantity', 'station_code', 'station_name'},
            set(ticket['items'][0]),
            'a plain kitchen line must not gain a combo key',
        )
        self.assertEqual({bar['code']: 'new'}, ticket['station_status'])

    def test_a_sale_without_parts_reads_back_unchanged(self):
        now = datetime.now()
        row = self.db_one(
            'INSERT INTO daily_sales (date, hour, total, subtotal, items, table_number, '
            'payment_method, staff, tip, timestamp, branch_id, order_number) '
            'VALUES (%s, %s, 100, 100, %s::jsonb, %s, %s, %s, 0, %s, %s, %s) RETURNING id',
            (
                now.strftime('%m/%d/%Y'),
                now.hour,
                '[{"id": 900001, "name": "C3 Old Line", "price": 100, "quantity": 1, '
                '"category": "Mains"}]',
                'Takeout',
                'Cash',
                'Legacy',
                now.strftime('%m/%d/%Y, %I:%M:%S %p'),
                self.branch_id,
                uuid.uuid4().int % 100000000,
            ),
        )
        self.extra_sale_ids = getattr(self, 'extra_sale_ids', [])
        self.extra_sale_ids.append(row['id'])

        body = self.client.get('/api/sales?period=today').get_json()
        self.assertTrue(body.get('success'), body)
        sale = next((s for s in body.get('sales') or [] if s.get('id') == row['id']), None)
        self.assertIsNotNone(sale, 'a sale without parts must still be listed')
        items = sale.get('items')
        if isinstance(items, str):
            items = json.loads(items)
        self.assertEqual(1, len(items))
        self.assertEqual(
            {'id', 'name', 'price', 'quantity', 'category'}, set(items[0]),
            'a sale made before combos must read back with no extra key',
        )
        self.assertEqual('C3 Old Line', items[0]['name'])

    # ---- delete guard ---------------------------------------------------

    def test_an_open_combo_ticket_blocks_deleting_a_part_station(self):
        fixture = self.combo_fixture()
        order_number = self.order([{'id': fixture['combo']['id']}])
        ticket = self.ticket(order_number)

        response = self.client.delete(f"/api/kitchen-stations/{fixture['grill']['id']}")
        self.assertEqual(409, response.status_code,
                         'an open combo ticket still needs the grill')
        self.assertIn('ticket', response.get_json()['error'].lower())

        response = self.client.put(
            f"/api/kitchen-orders/{ticket['id']}/status", json={'status': 'completed'}
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))

        # The ticket is closed; only the part item still sits on the station.
        body = self.client.delete(
            f"/api/kitchen-stations/{fixture['grill']['id']}"
        ).get_json()
        self.assertEqual(0, body.get('open_tickets'), body)

        # Move the part off the station: the delete is then allowed.
        response = self.client.put(
            f"/api/menu-items/{fixture['fries']['id']}/stations",
            json={'station_ids': [fixture['bar']['id']]},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))

        response = self.client.delete(f"/api/kitchen-stations/{fixture['grill']['id']}")
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.station_ids.remove(fixture['grill']['id'])


if __name__ == '__main__':
    unittest.main()
