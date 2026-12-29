"""Step 5: order lines carry their station, status is per station group.

The ticket stores station_code on each line and a station_status map keyed by
station code (not id). The delete guard in app/api/kitchen_stations.py matches
both by code, so this file checks that contract plus the legacy read-time
default and the derived order status.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_order_station_routing_phase5 -v
"""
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the station routing tests')
class OrderStationRoutingTest(unittest.TestCase):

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
        self.created_stations = []
        self.created_items = []
        self.created_combos = []
        self.created_order_numbers = []
        self.created_ticket_ids = []

    def tearDown(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            for ticket_id in self.created_ticket_ids:
                cur.execute("DELETE FROM kitchen_orders WHERE id = %s", (ticket_id,))
            for order_number in self.created_order_numbers:
                cur.execute("DELETE FROM kitchen_orders WHERE order_number = %s", (order_number,))
                cur.execute("DELETE FROM daily_sales WHERE order_number = %s", (order_number,))
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

        # Combos first: a part cannot be deleted while a combo uses it.
        for combo_id in self.created_combos:
            self.client.delete(f'/api/menu-items/{combo_id}')
        for item_id in self.created_items:
            self.client.delete(f'/api/menu-items/{item_id}')
        for station_id in self.created_stations:
            self.client.delete(f'/api/kitchen-stations/{station_id}')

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

    def create_station(self):
        name = f'Route Station {uuid.uuid4().hex[:6]}'
        code = 'R' + uuid.uuid4().hex[:6].upper()
        response = self.client.post('/api/kitchen-stations', json={'name': name, 'code': code})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        station_id = response.get_json()['id']
        self.created_stations.append(station_id)
        return {'id': station_id, 'name': name, 'code': code}

    def create_item(self, station_id=None, category='Mains'):
        payload = {
            'name': f'Route Item {uuid.uuid4().hex[:8]}',
            'price': 150,
            'category': category,
        }
        if station_id is not None:
            payload['station_ids'] = [station_id]
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.created_items.append(item_id)
        return item_id

    def create_combo(self, part_ids, price=300):
        payload = {
            'name': f'Route Combo {uuid.uuid4().hex[:8]}',
            'price': price,
            'category': 'Mains',
            'components': [
                {'component_item_id': part_id, 'quantity': 1}
                for part_id in part_ids
            ],
        }
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        combo_id = response.get_json()['id']
        self.created_combos.append(combo_id)
        return {'id': combo_id, 'name': payload['name']}

    def place_order(self, item_ids):
        payload = {
            'items': [
                {'id': item_id, 'name': f'Item {item_id}', 'price': 150, 'quantity': 1}
                for item_id in item_ids
            ],
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }
        response = self.client.post(
            '/api/orders',
            json=payload,
            headers={'X-Idempotency-Key': f'route-test-{uuid.uuid4()}'},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        created = response.get_json()
        self.assertTrue(created['success'], created)
        self.created_order_numbers.append(created['order_id'])
        return created['order_id']

    def kitchen_ticket(self, order_number):
        response = self.client.get('/api/kitchen-orders')
        self.assertEqual(response.status_code, 200)
        for order in response.get_json()['orders']:
            if order.get('order_number') == order_number:
                return order
        self.fail(f'order {order_number} not in the kitchen feed')

    def set_status(self, ticket_id, status, station_id=None):
        url = f'/api/kitchen-orders/{ticket_id}/status'
        if station_id is not None:
            url += f'?station_id={station_id}'
        return self.client.put(url, json={'status': status})

    def set_category_rule(self, category, station_id):
        """Replace the branch's rules, keeping the others."""
        current = self.client.get('/api/kitchen-stations/category-rules').get_json().get('rules') or []
        kept = [
            {'category': row['category'], 'station_id': row['station_id']}
            for row in current
            if row['category'].lower() != category.lower()
        ]
        if station_id is not None:
            kept.append({'category': category, 'station_id': station_id})
        response = self.client.put('/api/kitchen-stations/category-rules', json={'rules': kept})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

    # ---- order creation ------------------------------------------------

    def test_category_rule_supplies_the_station_for_an_unmapped_item(self):
        """No explicit row: the category rule picks the station at sale time."""
        sides = self.create_station()
        self.set_category_rule('Sides', sides['id'])
        self.addCleanup(self.set_category_rule, 'Sides', None)

        item_id = self.create_item(category='Sides')
        order_number = self.place_order([item_id])
        ticket = self.kitchen_ticket(order_number)

        codes = {line.get('station_code') for line in ticket['items']}
        self.assertEqual(codes, {sides['code']})
        self.assertEqual(ticket['station_status'], {sides['code']: 'new'})

    def test_order_lines_and_status_are_keyed_by_station_code(self):
        grill = self.create_station()
        grill_item = self.create_item(grill['id'])
        default_item = self.create_item()

        order_number = self.place_order([grill_item, default_item])
        ticket = self.kitchen_ticket(order_number)

        codes = {line.get('station_code') for line in ticket['items']}
        self.assertEqual(codes, {grill['code'], self.default_station['code']})

        names = {line.get('station_name') for line in ticket['items']}
        self.assertIn(grill['name'], names)

        # The grouping key gained a combo slot, but it must stay out of a plain
        # line, exactly like variant_name.
        for line in ticket['items']:
            self.assertNotIn('combo_name', line)
            self.assertNotIn('combo_quantity', line)

        # Keyed by code, never by serial id.
        self.assertEqual(
            ticket['station_status'],
            {grill['code']: 'new', self.default_station['code']: 'new'},
        )
        self.assertNotIn(str(grill['id']), ticket['station_status'])
        self.assertEqual(ticket['status'], 'new')

    def test_a_dish_sold_plain_and_in_a_combo_stays_two_lines(self):
        grill = self.create_station()
        dish = self.create_item(grill['id'])
        side = self.create_item(grill['id'])
        combo = self.create_combo([dish, side])

        order_number = self.place_order([dish, combo['id']])
        ticket = self.kitchen_ticket(order_number)

        lines = ticket['items']
        plain = [line for line in lines if 'combo_name' not in line]
        self.assertEqual(
            1, len(plain),
            'the plain dish keeps its own line',
        )
        dish_name = plain[0]['name']
        inside = [
            line for line in lines
            if line.get('combo_name') == combo['name'] and line['name'] == dish_name
        ]
        self.assertEqual(
            1, len(inside),
            'the same dish plain and inside a combo must not merge into one line',
        )
        self.assertEqual(1, plain[0]['quantity'])
        self.assertEqual(1, inside[0]['quantity'])
        self.assertEqual(1, inside[0]['combo_quantity'])
        for line in lines:
            self.assertEqual(grill['code'], line['station_code'])
        self.assertEqual({grill['code']: 'new'}, ticket['station_status'])

    # ---- station scoped status ----------------------------------------

    def test_station_status_is_scoped_and_order_status_is_derived(self):
        grill = self.create_station()
        grill_item = self.create_item(grill['id'])
        default_item = self.create_item()
        order_number = self.place_order([grill_item, default_item])
        ticket_id = self.kitchen_ticket(order_number)['id']

        # Only the grill group moves; the ticket is still preparing.
        response = self.set_status(ticket_id, 'ready', station_id=grill['id'])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = response.get_json()
        self.assertEqual(payload['station_status'][grill['code']], 'ready')
        self.assertEqual(payload['station_status'][self.default_station['code']], 'new')
        self.assertEqual(payload['status'], 'preparing')

        # The other station catches up: every group is ready.
        response = self.set_status(ticket_id, 'ready', station_id=self.default_station['id'])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        payload = response.get_json()
        self.assertEqual(payload['status'], 'ready')

        # A ready group plus a cooking group is "preparing" again.
        response = self.set_status(ticket_id, 'preparing', station_id=grill['id'])
        self.assertEqual(response.get_json()['status'], 'preparing')

        # All view (no station_id) moves the whole ticket, as before.
        response = self.set_status(ticket_id, 'completed')
        payload = response.get_json()
        self.assertEqual(payload['status'], 'completed')
        self.assertEqual(
            set(payload['station_status'].values()), {'completed'}
        )

    # ---- legacy tickets ------------------------------------------------

    def test_old_ticket_without_station_falls_back_to_default(self):
        row = self.db_one(
            "INSERT INTO kitchen_orders (table_number, time, status, created_by, items, branch_id) "
            "VALUES ('Takeout', '10:00 AM', 'new', 'Legacy', %s::jsonb, %s) RETURNING id",
            ('[{"name": "Old Line", "quantity": 2}]', self.branch_id),
        )
        ticket_id = row['id']
        self.created_ticket_ids.append(ticket_id)

        response = self.client.get('/api/kitchen-orders')
        orders = response.get_json()['orders']
        ticket = next((o for o in orders if o['id'] == ticket_id), None)
        self.assertIsNotNone(ticket, 'legacy ticket was hidden from the feed')

        line = ticket['items'][0]
        self.assertEqual(line['station_code'], self.default_station['code'])
        self.assertEqual(line['station_name'], self.default_station['name'])
        self.assertEqual(
            ticket['station_status'],
            {self.default_station['code']: 'new'},
        )

        response = self.set_status(ticket_id, 'preparing')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(response.get_json()['status'], 'preparing')
        self.assertEqual(
            response.get_json()['station_status'],
            {self.default_station['code']: 'preparing'},
        )

    # ---- delete guard --------------------------------------------------

    def test_open_ticket_blocks_station_delete_until_it_is_closed(self):
        grill = self.create_station()
        row = self.db_one(
            "INSERT INTO kitchen_orders (table_number, time, status, station_status, created_by, items, branch_id) "
            "VALUES ('Takeout', '10:30 AM', 'new', %s::jsonb, 'Guard', %s::jsonb, %s) RETURNING id",
            (
                '{"%s": "new"}' % grill['code'],
                '[{"name": "Guard Line", "quantity": 1, "station_code": "%s"}]' % grill['code'],
                self.branch_id,
            ),
        )
        ticket_id = row['id']
        self.created_ticket_ids.append(ticket_id)

        response = self.client.delete(f"/api/kitchen-stations/{grill['id']}")
        self.assertEqual(response.status_code, 409)
        message = response.get_json()['error']
        self.assertIn('1', message)

        response = self.set_status(ticket_id, 'completed')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        response = self.client.delete(f"/api/kitchen-stations/{grill['id']}")
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.created_stations.remove(grill['id'])

    # ---- permission ----------------------------------------------------

    def test_station_status_update_requires_kitchen_permission(self):
        grill = self.create_station()
        grill_item = self.create_item(grill['id'])
        order_number = self.place_order([grill_item])
        ticket_id = self.kitchen_ticket(order_number)['id']

        with self.app.test_client() as cashier:
            with cashier.session_transaction() as session:
                session['user_id'] = 1
                session['user_name'] = 'route-tester'
                session['user_role'] = 'cashier'
                session['branch_id'] = self.branch_id
                session['permissions_granular'] = {'kitchen.view_orders': True}
            response = cashier.put(
                f'/api/kitchen-orders/{ticket_id}/status',
                json={'status': 'ready'},
            )
            self.assertEqual(response.status_code, 403)


if __name__ == '__main__':
    unittest.main()
