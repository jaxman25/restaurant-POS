"""Phase 14 step 2: the combo parts API.

Covers the parts on GET /api/menu-items, components on POST /api/menu-items, the
new PUT /api/menu-items/<id>/components route, every validation message, branch
scoping, and the three guards (combo recipe, delete used part, combo size
multiplier). It creates and removes its own menu items:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_combo_components_api -v
"""
import os
import unittest
import uuid
from unittest import mock

from app import create_app
from app.api import menu as menu_api
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the combo API tests')
class ComboComponentsApiTest(unittest.TestCase):
    """The parts API: read, create, replace, validate, guard."""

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
            except Exception:
                conn.rollback()
                raise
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

    def create_item(self, name=None, price=1000, components=None):
        payload = {
            'name': name or f'Combo API {uuid.uuid4().hex[:8]}',
            'price': price,
            'category': 'Mains',
        }
        if components is not None:
            payload['components'] = components
        response = self.client.post('/api/menu-items', json=payload)
        if response.status_code != 200:
            return None, response
        item_id = response.get_json()['id']
        self.item_ids.append(item_id)
        return item_id, response

    def put_components(self, item_id, components):
        return self.client.put(
            f'/api/menu-items/{item_id}/components',
            json={'components': components},
        )

    def add_component_row(self, combo_id, part_id, quantity=1, sort_order=0):
        self.db_execute(
            """
            INSERT INTO menu_item_components
                (combo_item_id, component_item_id, branch_id, quantity,
                 sort_order)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (combo_id, part_id, self.branch_id, quantity, sort_order),
        )

    def menu_item(self, item_id):
        body = self.client.get('/api/menu-items').get_json()
        for item in body.get('items') or []:
            if item['id'] == item_id:
                return item
        return None

    def part_names(self, item):
        return [row['name'] for row in item['components']]

    def other_branch(self):
        row = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('Combo Other Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'CB-{uuid.uuid4().hex[:6].upper()}',),
        )
        self.branch_ids.append(row['id'])
        return row['id']

    # ---- GET shape -----------------------------------------------------

    def test_get_shows_parts_and_the_combo_flag(self):
        combo, _ = self.create_item(name=f'Combo Show {uuid.uuid4().hex[:6]}')
        coke, _ = self.create_item(name=f'Coke {uuid.uuid4().hex[:6]}')
        fries, _ = self.create_item(name=f'Fries {uuid.uuid4().hex[:6]}')
        self.add_component_row(combo, coke, quantity=1, sort_order=0)
        self.add_component_row(combo, fries, quantity=2, sort_order=1)

        item = self.menu_item(combo)
        self.assertTrue(item['has_components'])
        self.assertEqual(2, len(item['components']))
        first, second = item['components']
        self.assertEqual(coke, first['component_item_id'])
        self.assertEqual(1.0, first['quantity'])
        self.assertEqual(0, first['sort_order'])
        self.assertEqual(fries, second['component_item_id'])
        self.assertEqual(2.0, second['quantity'])
        self.assertEqual(1, second['sort_order'])
        for row in item['components']:
            self.assertEqual(
                {'id', 'component_item_id', 'name', 'quantity', 'sort_order'},
                set(row),
            )
            self.assertTrue(row['name'])

        plain = self.menu_item(fries)
        self.assertFalse(plain['has_components'])
        self.assertEqual([], plain['components'])

    def test_the_parts_lookup_is_one_statement(self):
        class FakeCursor:
            def __init__(self):
                self.statements = []

            def execute(self, sql, params=None):
                self.statements.append(sql)

            def fetchall(self):
                return []

        cursor = FakeCursor()
        self.assertEqual({}, menu_api._components_by_item(cursor, [1, 2, 3]))
        self.assertEqual(1, len(cursor.statements))
        self.assertIn('= ANY(%s)', cursor.statements[0])

        empty = FakeCursor()
        menu_api._components_by_item(empty, [])
        self.assertEqual([], empty.statements)

    def test_components_load_once_for_the_whole_list(self):
        combo, _ = self.create_item()
        part, _ = self.create_item()
        self.add_component_row(combo, part)

        calls = []
        original = menu_api._components_by_item

        def counting(cur, item_ids):
            calls.append(list(item_ids))
            return original(cur, item_ids)

        with mock.patch.object(menu_api, '_components_by_item', counting):
            body = self.client.get('/api/menu-items').get_json()

        self.assertTrue(body['success'])
        self.assertEqual(1, len(calls), 'the parts must load in one query, not one per item')
        self.assertGreater(len(calls[0]), 1)

    # ---- POST with components -----------------------------------------

    def test_post_creates_a_combo_with_its_parts(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo, response = self.create_item(
            components=[
                {'component_item_id': coke, 'quantity': 1},
                {'component_item_id': fries, 'quantity': 3},
            ],
        )
        self.assertIsNotNone(combo, response.get_data(as_text=True))
        item = self.menu_item(combo)
        self.assertTrue(item['has_components'])
        self.assertEqual([coke, fries], [r['component_item_id'] for r in item['components']])
        self.assertEqual([1.0, 3.0], [r['quantity'] for r in item['components']])
        self.assertEqual([0, 1], [r['sort_order'] for r in item['components']])

    def test_post_without_components_stays_a_plain_item(self):
        item_id, response = self.create_item()
        self.assertEqual(200, response.status_code)
        self.assertFalse(self.menu_item(item_id)['has_components'])

    def test_post_refuses_a_bad_part_before_it_writes_the_item(self):
        part, _ = self.create_item()
        name = f'Bad Combo {uuid.uuid4().hex[:8]}'
        item_id, response = self.create_item(
            name=name,
            components=[{'component_item_id': part, 'quantity': 0}],
        )
        self.assertIsNone(item_id)
        self.assertEqual(400, response.status_code)
        self.assertEqual(
            'Component quantity must be greater than zero',
            response.get_json()['error'],
        )
        self.assertIsNone(
            self.db_one('SELECT id FROM menu_items WHERE name = %s', (name,))
        )

    # ---- PUT replaces the whole list -----------------------------------

    def test_put_inserts_updates_removes_and_reorders(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        water, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': coke, 'quantity': 1},
            {'component_item_id': fries, 'quantity': 1},
        ])

        response = self.put_components(combo, [
            {'component_item_id': fries, 'quantity': 2},
            {'component_item_id': water, 'quantity': 1},
        ])
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        body = response.get_json()
        self.assertTrue(body['success'])
        self.assertTrue(body['has_components'])
        self.assertEqual([fries, water], [r['component_item_id'] for r in body['components']])
        self.assertEqual([2.0, 1.0], [r['quantity'] for r in body['components']])
        self.assertEqual([0, 1], [r['sort_order'] for r in body['components']])

        item = self.menu_item(combo)
        self.assertEqual([fries, water], [r['component_item_id'] for r in item['components']])
        self.assertEqual(
            0,
            self.db_one(
                'SELECT COUNT(*) AS n FROM menu_item_components '
                'WHERE combo_item_id = %s AND component_item_id = %s',
                (combo, coke),
            )['n'],
            'the removed part must be gone',
        )

    def test_put_accepts_a_row_id_from_the_read(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': coke},
            {'component_item_id': fries},
        ])
        saved = self.menu_item(combo)['components'][0]

        response = self.put_components(combo, [
            {'id': saved['id'], 'component_item_id': coke, 'quantity': 5},
            {'component_item_id': fries, 'quantity': 1},
        ])
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.assertEqual([5.0, 1.0], [r['quantity'] for r in self.menu_item(combo)['components']])

    def test_put_with_an_empty_list_makes_a_plain_item(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': coke},
            {'component_item_id': fries},
        ])
        response = self.put_components(combo, [])
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.assertFalse(response.get_json()['has_components'])
        self.assertFalse(self.menu_item(combo)['has_components'])

    def test_put_on_a_missing_item_returns_404(self):
        response = self.put_components(99999999, [])
        self.assertEqual(404, response.status_code)

    # ---- validation ----------------------------------------------------

    def test_every_bad_list_is_refused_with_a_clear_message(self):
        combo, _ = self.create_item()
        part, _ = self.create_item()
        other_combo, _ = self.create_item()
        inner, _ = self.create_item()
        self.add_component_row(other_combo, inner)

        too_many = [
            {'component_item_id': part, 'quantity': 1} for _ in range(21)
        ]
        cases = [
            ('not a list', 'yes', 'components must be a list'),
            ('too many', too_many, 'Too many components (maximum 20)'),
            ('row is not an object', ['Coke'], 'Each component must be an object'),
            ('id missing', [{'quantity': 1}], 'Component item id must be a whole number'),
            ('id is text', [{'component_item_id': 'abc'}],
             'Component item id must be a whole number'),
            ('twice', [{'component_item_id': part}, {'component_item_id': part}],
             'A component can appear only once'),
            ('itself', [{'component_item_id': combo}], 'A combo cannot contain itself'),
            ('quantity text', [{'component_item_id': part, 'quantity': 'many'}],
             'Component quantity must be a number'),
            ('quantity zero', [{'component_item_id': part, 'quantity': 0}],
             'Component quantity must be greater than zero'),
            ('quantity negative', [{'component_item_id': part, 'quantity': -2}],
             'Component quantity must be greater than zero'),
            ('quantity too big', [{'component_item_id': part, 'quantity': 100}],
             'Component quantity must be 99 or less'),
            ('unknown item', [{'component_item_id': 99999999}],
             'Component item 99999999 not found in this branch'),
            ('nested combo', [{'component_item_id': other_combo}],
             ' is a combo. A combo cannot contain another combo.'),
            ('one part', [{'component_item_id': part}],
             'A combo needs at least 2 parts.'),
        ]
        for label, payload, message in cases:
            with self.subTest(label):
                response = self.put_components(combo, payload)
                self.assertEqual(400, response.status_code, label)
                self.assertIn(message, response.get_json()['error'], label)
        self.assertFalse(self.menu_item(combo)['has_components'])

    def test_twenty_parts_are_accepted(self):
        combo, _ = self.create_item()
        parts = [self.create_item()[0] for _ in range(20)]
        response = self.put_components(
            combo, [{'component_item_id': part} for part in parts]
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.assertEqual(20, len(self.menu_item(combo)['components']))

    def test_a_refused_request_writes_nothing(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': coke, 'quantity': 2},
            {'component_item_id': fries, 'quantity': 1},
        ])
        before = self.menu_item(combo)['components']

        response = self.put_components(combo, [
            {'component_item_id': coke, 'quantity': 9},
            {'component_item_id': combo},
        ])
        self.assertEqual(400, response.status_code)
        self.assertEqual(before, self.menu_item(combo)['components'])

    # ---- branch scoping ------------------------------------------------

    def test_an_item_from_another_branch_returns_404(self):
        branch_id = self.other_branch()
        foreign = self.db_one(
            "INSERT INTO menu_items (name, price, category, branch_id) "
            "VALUES (%s, 100, 'Mains', %s) RETURNING id",
            (f'Foreign Combo {uuid.uuid4().hex[:6]}', branch_id),
        )
        part, _ = self.create_item()
        response = self.put_components(foreign['id'], [{'component_item_id': part}])
        self.assertEqual(404, response.status_code)
        self.assertEqual(
            0,
            self.db_one(
                'SELECT COUNT(*) AS n FROM menu_item_components WHERE combo_item_id = %s',
                (foreign['id'],),
            )['n'],
        )

    def test_a_part_from_another_branch_is_refused(self):
        branch_id = self.other_branch()
        foreign_part = self.db_one(
            "INSERT INTO menu_items (name, price, category, branch_id) "
            "VALUES (%s, 100, 'Mains', %s) RETURNING id",
            (f'Foreign Part {uuid.uuid4().hex[:6]}', branch_id),
        )
        combo, _ = self.create_item()
        response = self.put_components(
            combo, [{'component_item_id': foreign_part['id']}]
        )
        self.assertEqual(400, response.status_code)
        self.assertIn('not found in this branch', response.get_json()['error'])
        self.assertFalse(self.menu_item(combo)['has_components'])

    # ---- guards --------------------------------------------------------

    def test_a_combo_recipe_is_refused(self):
        part, _ = self.create_item()
        second, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': part},
            {'component_item_id': second},
        ])
        stock = self.db_one('SELECT id FROM inventory_items LIMIT 1')
        if not stock:
            self.skipTest('no inventory item to add')

        response = self.client.post(
            f'/api/menu-items/{combo}/ingredients',
            json={
                'inventory_item_id': stock['id'],
                'quantity': 1,
                'unit': 'kg',
            },
        )
        self.assertEqual(400, response.status_code)
        self.assertEqual(
            "A combo uses its components' recipes.", response.get_json()['error']
        )
        self.assertEqual(
            0,
            self.db_one(
                'SELECT COUNT(*) AS n FROM recipe_ingredients WHERE menu_item_id = %s',
                (combo,),
            )['n'],
        )

    def test_deleting_a_part_used_by_a_combo_is_refused(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo_name = f'Lunch Combo {uuid.uuid4().hex[:6]}'
        combo, _ = self.create_item(
            name=combo_name,
            components=[
                {'component_item_id': coke},
                {'component_item_id': fries},
            ],
        )

        response = self.client.delete(f'/api/menu-items/{coke}')
        self.assertEqual(400, response.status_code)
        body = response.get_json()
        self.assertEqual([combo_name], body['combos'])
        self.assertIn(combo_name, body['error'])
        self.assertIn('1 combo', body['error'])
        self.assertEqual(coke, self.db_one(
            'SELECT id FROM menu_items WHERE id = %s', (coke,)
        )['id'])

        # Deleting the combo first makes the part deletable again.
        self.assertEqual(200, self.client.delete(f'/api/menu-items/{combo}').status_code)
        self.assertEqual(200, self.client.delete(f'/api/menu-items/{coke}').status_code)

    def test_deleting_a_part_used_by_two_combos_names_both(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        first = f'Combo One {uuid.uuid4().hex[:6]}'
        second = f'Combo Two {uuid.uuid4().hex[:6]}'
        parts = [
            {'component_item_id': coke},
            {'component_item_id': fries},
        ]
        combo_a, _ = self.create_item(name=first, components=parts)
        combo_b, _ = self.create_item(name=second, components=parts)

        response = self.client.delete(f'/api/menu-items/{coke}')
        self.assertEqual(400, response.status_code)
        body = response.get_json()
        self.assertEqual(sorted([first, second]), sorted(body['combos']))
        self.assertIn('2 combos', body['error'])
        self.assertIsNotNone(self.menu_item(combo_a))
        self.assertIsNotNone(self.menu_item(combo_b))

    def test_a_combo_size_multiplier_must_be_one(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': coke},
            {'component_item_id': fries},
        ])

        response = self.client.put(
            f'/api/menu-items/{combo}/variants',
            json={'variants': [
                {'name': 'Small', 'price': 500, 'recipe_multiplier': 0.5},
            ]},
        )
        self.assertEqual(400, response.status_code)
        self.assertEqual(
            'A combo size changes the price only. Set the recipe multiplier to 1.',
            response.get_json()['error'],
        )
        self.assertEqual([], self.menu_item(combo)['variants'])

        response = self.client.put(
            f'/api/menu-items/{combo}/variants',
            json={'variants': [
                {'name': 'Small', 'price': 500, 'recipe_multiplier': 1},
                {'name': 'Large', 'price': 900},
            ]},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))
        self.assertEqual(2, len(self.menu_item(combo)['variants']))

    def test_a_plain_item_still_takes_a_multiplier(self):
        item_id, _ = self.create_item()
        response = self.client.put(
            f'/api/menu-items/{item_id}/variants',
            json={'variants': [{'name': '1/2 kg', 'price': 500, 'recipe_multiplier': 0.5}]},
        )
        self.assertEqual(200, response.status_code, response.get_data(as_text=True))

    # ---- permission ----------------------------------------------------

    def test_put_requires_menu_edit(self):
        coke, _ = self.create_item()
        fries, _ = self.create_item()
        combo, _ = self.create_item(components=[
            {'component_item_id': coke},
            {'component_item_id': fries},
        ])

        with self.app.test_client() as cashier:
            with cashier.session_transaction() as session:
                session['user_id'] = 1
                session['user_name'] = 'combo-tester'
                session['user_role'] = 'cashier'
                session['branch_id'] = self.branch_id
                session['permissions_granular'] = {'menu.view': True}
            response = cashier.put(
                f'/api/menu-items/{combo}/components',
                json={'components': [
                    {'component_item_id': coke, 'quantity': 5},
                    {'component_item_id': fries, 'quantity': 1},
                ]},
            )
            self.assertEqual(403, response.status_code)
            self.assertIn('menu.edit', response.get_json()['error'])

        self.assertEqual(
            [1.0, 1.0],
            [r['quantity'] for r in self.menu_item(combo)['components']],
        )


if __name__ == '__main__':
    unittest.main()
