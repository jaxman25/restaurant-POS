"""Phase 13 step 1: menu item variants — schema and read path.

Covers migration 013 (table, checks, unique name index) and the variants array
on GET /api/menu-items: order, inactive rows included, and an empty array for an
item with no variants. Creates and removes its own menu items and variants:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_menu_variants_phase13 -v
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the menu variant tests')
class MenuVariantSchemaTest(unittest.TestCase):
    """Migration 013: the table, its checks and its unique name index."""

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

    def tearDown(self):
        for item_id in self.item_ids:
            self.client.delete(f'/api/menu-items/{item_id}')
            self.db_execute('DELETE FROM menu_items WHERE id = %s', (item_id,))

    # ---- helpers -------------------------------------------------------

    def create_item(self, name=None):
        payload = {
            'name': name or f'Variant Test {uuid.uuid4().hex[:8]}',
            'price': 100,
            'category': 'Mains',
        }
        response = self.client.post('/api/menu-items', json=payload)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.item_ids.append(item_id)
        return item_id

    def add_variant(self, item_id, name, price, sort_order=0, is_active=True,
                    recipe_multiplier=1.0):
        self.db_execute(
            """
            INSERT INTO menu_item_variants
                (menu_item_id, branch_id, name, price, recipe_multiplier,
                 sort_order, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (item_id, self.branch_id, name, price, recipe_multiplier, sort_order, is_active),
        )

    # ---- tests ---------------------------------------------------------

    def test_the_variant_table_and_its_indexes_exist(self):
        table = self.db_one(
            "SELECT 1 FROM information_schema.tables "
            "WHERE table_schema = 'public' AND table_name = 'menu_item_variants'"
        )
        self.assertIsNotNone(table, 'menu_item_variants is missing; run migration 013')

        indexes = {row['indexname'] for row in self._indexes()}
        for name in (
            'idx_menu_item_variants_item_name',
            'idx_menu_item_variants_item_order',
            'idx_menu_item_variants_branch',
        ):
            self.assertIn(name, indexes, f'{name} is missing')

    def _indexes(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT indexname FROM pg_indexes WHERE tablename = 'menu_item_variants'"
            )
            rows = cur.fetchall()
            cur.close()
            return rows
        finally:
            release_db_connection(conn)

    def test_the_same_name_is_refused_twice_on_one_item(self):
        item_id = self.create_item()
        self.add_variant(item_id, '1/2 kg', 900)
        with self.assertRaises(Exception):
            self.add_variant(item_id, '1/2 KG', 950)
        self.db_execute('DELETE FROM menu_item_variants WHERE menu_item_id = %s', (item_id,))

    def test_the_same_name_is_allowed_on_two_items(self):
        first = self.create_item()
        second = self.create_item()
        self.add_variant(first, 'Large', 800)
        self.add_variant(second, 'Large', 900)
        count = self.db_one(
            'SELECT COUNT(*) AS n FROM menu_item_variants WHERE menu_item_id = ANY(%s)',
            ([first, second],),
        )
        self.assertEqual(count['n'], 2)

    def test_a_negative_price_is_refused(self):
        item_id = self.create_item()
        with self.assertRaises(Exception):
            self.add_variant(item_id, 'Small', -1)
        self.db_execute('DELETE FROM menu_item_variants WHERE menu_item_id = %s', (item_id,))

    def test_a_zero_multiplier_is_refused(self):
        item_id = self.create_item()
        with self.assertRaises(Exception):
            self.add_variant(item_id, 'Small', 500, recipe_multiplier=0)
        self.db_execute('DELETE FROM menu_item_variants WHERE menu_item_id = %s', (item_id,))

    def test_deleting_the_item_removes_its_variants(self):
        item_id = self.create_item()
        self.add_variant(item_id, 'Small', 500)
        response = self.client.delete(f'/api/menu-items/{item_id}')
        self.assertEqual(response.status_code, 200)
        self.item_ids.remove(item_id)
        left = self.db_one(
            'SELECT COUNT(*) AS n FROM menu_item_variants WHERE menu_item_id = %s',
            (item_id,),
        )
        self.assertEqual(left['n'], 0)


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the menu variant tests')
class MenuVariantPayloadTest(unittest.TestCase):
    """GET /api/menu-items carries every item's sizes."""

    def setUp(self):
        if not database_available():
            self.skipTest('database unavailable')
        self.app = create_app()
        self.client = self.app.test_client()
        response = self.client.post('/api/auth/login', json={'pin': PIN})
        if response.status_code != 200:
            self.skipTest(f'login failed: {response.status_code}')
        with self.client.session_transaction() as session:
            self.branch_id = session.get('branch_id')
        self.item_ids = []

    def tearDown(self):
        for item_id in self.item_ids:
            self.db_execute('DELETE FROM menu_items WHERE id = %s', (item_id,))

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

    def create_item(self):
        response = self.client.post('/api/menu-items', json={
            'name': f'Variant Payload {uuid.uuid4().hex[:8]}',
            'price': 100,
            'category': 'Mains',
        })
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.item_ids.append(item_id)
        return item_id

    def add_variant(self, item_id, name, price, sort_order=0, is_active=True,
                    recipe_multiplier=1.0):
        self.db_execute(
            """
            INSERT INTO menu_item_variants
                (menu_item_id, branch_id, name, price, recipe_multiplier,
                 sort_order, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (item_id, self.branch_id, name, price, recipe_multiplier, sort_order, is_active),
        )

    def menu_item(self, item_id):
        body = self.client.get('/api/menu-items').get_json()
        for item in body.get('items') or []:
            if item['id'] == item_id:
                return item
        self.fail(f'menu item {item_id} not in GET /api/menu-items')

    def test_variants_come_back_in_sort_order_with_every_row(self):
        item_id = self.create_item()
        self.add_variant(item_id, 'Large', 1800, sort_order=2)
        self.add_variant(item_id, 'Small', 500, sort_order=0)
        self.add_variant(item_id, 'Medium', 900, sort_order=1, is_active=False)

        variants = self.menu_item(item_id)['variants']

        self.assertEqual(['Small', 'Medium', 'Large'], [v['name'] for v in variants])
        self.assertEqual([500.0, 900.0, 1800.0], [v['price'] for v in variants])
        self.assertEqual([True, False, True], [v['is_active'] for v in variants])
        self.assertEqual(
            {'id', 'name', 'price', 'recipe_multiplier', 'sort_order', 'is_active'},
            set(variants[0]),
        )
        self.assertEqual(1.0, variants[0]['recipe_multiplier'])
        self.assertIsInstance(variants[0]['price'], float)

    def test_an_item_without_variants_gets_an_empty_list(self):
        item_id = self.create_item()
        self.assertEqual([], self.menu_item(item_id)['variants'])

    def test_every_item_in_the_payload_has_a_variants_list(self):
        self.create_item()
        body = self.client.get('/api/menu-items').get_json()
        for item in body.get('items') or []:
            self.assertIn('variants', item, f"item {item['id']} has no variants key")
            self.assertIsInstance(item['variants'], list)

    def test_two_variants_of_one_item_are_two_rows(self):
        item_id = self.create_item()
        self.add_variant(item_id, '1/4 kg', 500, sort_order=0, recipe_multiplier=0.25)
        self.add_variant(item_id, '1 kg', 1800, sort_order=1, recipe_multiplier=1.0)
        variants = self.menu_item(item_id)['variants']
        self.assertEqual(2, len(variants))
        self.assertEqual([0.25, 1.0], [v['recipe_multiplier'] for v in variants])


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the menu variant tests')
class MenuVariantApiTest(unittest.TestCase):
    """Step 2: the manager API that writes the sizes.

    PUT /api/menu-items/<id>/variants replaces the whole list. POST
    /api/menu-items takes an optional list. Both keep the item price equal to
    the lowest positive active size price.
    """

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

    # ---- helpers -------------------------------------------------------

    def setUp(self):
        self.item_ids = []
        self.branch_ids = []

    def tearDown(self):
        for item_id in self.item_ids:
            self.client.delete(f'/api/menu-items/{item_id}')
            self.db_execute('DELETE FROM menu_items WHERE id = %s', (item_id,))
        for branch_id in self.branch_ids:
            self.db_execute('DELETE FROM branches WHERE id = %s', (branch_id,))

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

    def create_item(self, name=None, price=1000, variants=None):
        payload = {
            'name': name or f'Variant API {uuid.uuid4().hex[:8]}',
            'price': price,
            'category': 'Mains',
        }
        if variants is not None:
            payload['variants'] = variants
        response = self.client.post('/api/menu-items', json=payload)
        if response.status_code == 200:
            item_id = response.get_json()['id']
            self.item_ids.append(item_id)
            return item_id, response
        return None, response

    def put_variants(self, item_id, variants):
        return self.client.put(
            f'/api/menu-items/{item_id}/variants', json={'variants': variants}
        )

    def menu_item(self, item_id):
        body = self.client.get('/api/menu-items').get_json()
        for item in body.get('items') or []:
            if item['id'] == item_id:
                return item
        self.fail(f'menu item {item_id} not in GET /api/menu-items')

    def names(self, variants):
        return [variant['name'] for variant in variants]

    # ---- replace -------------------------------------------------------

    def test_replace_inserts_updates_removes_and_reorders(self):
        item_id, _ = self.create_item(price=1000)

        response = self.put_variants(item_id, [
            {'name': 'Small', 'price': 500, 'recipe_multiplier': 0.5},
            {'name': 'Large', 'price': 900},
        ])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        saved = self.menu_item(item_id)['variants']
        self.assertEqual(['Small', 'Large'], self.names(saved))
        self.assertEqual([0, 1], [v['sort_order'] for v in saved])
        self.assertEqual([0.5, 1.0], [v['recipe_multiplier'] for v in saved])
        small_id, large_id = saved[0]['id'], saved[1]['id']

        # Reorder and rename one saved row, drop the other, add one new row.
        response = self.put_variants(item_id, [
            {'id': large_id, 'name': 'Extra Large', 'price': 1200},
            {'name': 'Medium', 'price': 700, 'is_active': False},
        ])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        saved = self.menu_item(item_id)['variants']
        self.assertEqual(['Extra Large', 'Medium'], self.names(saved))
        self.assertEqual([0, 1], [v['sort_order'] for v in saved])
        self.assertEqual(large_id, saved[0]['id'], 'a saved row keeps its id')
        self.assertEqual(1200.0, saved[0]['price'])
        self.assertEqual([False], [saved[1]['is_active']])
        self.assertNotIn(small_id, [v['id'] for v in saved], 'the dropped row is gone')

        # An empty list removes every size.
        response = self.put_variants(item_id, [])
        self.assertEqual(response.status_code, 200)
        self.assertEqual([], self.menu_item(item_id)['variants'])
        self.assertEqual(
            0,
            self.db_one(
                'SELECT COUNT(*) AS n FROM menu_item_variants WHERE menu_item_id = %s',
                (item_id,),
            )['n'],
        )

    def test_swapping_two_saved_names_is_allowed(self):
        item_id, _ = self.create_item()
        self.put_variants(item_id, [
            {'name': 'Small', 'price': 500},
            {'name': 'Large', 'price': 900},
        ])
        saved = self.menu_item(item_id)['variants']
        small_id, large_id = saved[0]['id'], saved[1]['id']

        response = self.put_variants(item_id, [
            {'id': small_id, 'name': 'Large', 'price': 500},
            {'id': large_id, 'name': 'Small', 'price': 900},
        ])
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(['Large', 'Small'], self.names(self.menu_item(item_id)['variants']))

    # ---- parent price --------------------------------------------------

    def test_parent_price_follows_the_lowest_positive_active_size(self):
        item_id, _ = self.create_item(price=1000)

        self.put_variants(item_id, [
            {'name': 'Small', 'price': 500},
            {'name': 'Large', 'price': 900},
        ])
        self.assertEqual(500.0, self.menu_item(item_id)['price'])

        # An inactive cheap size and a free size do not pull the price down.
        self.put_variants(item_id, [
            {'name': 'Tiny', 'price': 300, 'is_active': False},
            {'name': 'Free', 'price': 0},
            {'name': 'Small', 'price': 500},
            {'name': 'Large', 'price': 900},
        ])
        self.assertEqual(500.0, self.menu_item(item_id)['price'])

        # A cheaper active positive size becomes the parent price.
        response = self.put_variants(item_id, [
            {'name': 'Small', 'price': 400},
            {'name': 'Large', 'price': 900},
        ])
        self.assertEqual(400.0, response.get_json()['price'])
        self.assertEqual(400.0, self.menu_item(item_id)['price'])

    def test_all_zero_or_all_inactive_sizes_keep_the_parent_price(self):
        item_id, _ = self.create_item(price=750)

        self.put_variants(item_id, [
            {'name': 'Free A', 'price': 0},
            {'name': 'Free B', 'price': 0},
        ])
        self.assertEqual(750.0, self.menu_item(item_id)['price'])

        self.put_variants(item_id, [
            {'name': 'Off A', 'price': 300, 'is_active': False},
            {'name': 'Off B', 'price': 900, 'is_active': False},
        ])
        self.assertEqual(750.0, self.menu_item(item_id)['price'])

    # ---- validation ----------------------------------------------------

    def test_a_duplicate_name_is_refused_and_nothing_is_written(self):
        item_id, _ = self.create_item()
        self.put_variants(item_id, [{'name': 'Small', 'price': 500}])
        before = self.menu_item(item_id)['variants']

        response = self.put_variants(item_id, [
            {'name': 'Large', 'price': 900},
            {'name': 'large', 'price': 950},
        ])
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            'A size with this name already exists', response.get_json()['error']
        )
        self.assertEqual(before, self.menu_item(item_id)['variants'])

    def test_a_bad_price_is_refused(self):
        item_id, _ = self.create_item()
        for bad in ('abc', -1, None):
            response = self.put_variants(item_id, [
                {'name': f'Bad {bad}', 'price': bad},
            ])
            self.assertEqual(response.status_code, 400, f'price {bad!r} was accepted')
            self.assertIn('price', response.get_json()['error'].lower())
        self.assertEqual([], self.menu_item(item_id)['variants'])

    def test_a_bad_multiplier_or_an_empty_name_is_refused(self):
        item_id, _ = self.create_item()
        for bad in (0, -0.5, 'half', None):
            response = self.put_variants(item_id, [
                {'name': 'Small', 'price': 500, 'recipe_multiplier': bad},
            ])
            self.assertEqual(response.status_code, 400, f'multiplier {bad!r} was accepted')
            self.assertIn('multiplier', response.get_json()['error'].lower())

        response = self.put_variants(item_id, [{'name': '   ', 'price': 500}])
        self.assertEqual(response.status_code, 400)
        self.assertIn('name', response.get_json()['error'].lower())

    def test_more_than_twenty_sizes_are_refused(self):
        item_id, _ = self.create_item()
        too_many = [
            {'name': f'Size {index}', 'price': 100 + index} for index in range(21)
        ]
        response = self.put_variants(item_id, too_many)
        self.assertEqual(response.status_code, 400)
        self.assertEqual('Too many sizes (maximum 20)', response.get_json()['error'])
        self.assertEqual([], self.menu_item(item_id)['variants'])

        response = self.put_variants(item_id, too_many[:20])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(20, len(self.menu_item(item_id)['variants']))

    # ---- branch scoping ------------------------------------------------

    def other_branch(self):
        row = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('Variant Other Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'VB-{uuid.uuid4().hex[:6].upper()}',),
        )
        self.branch_ids.append(row['id'])
        return row['id']

    def test_an_item_from_another_branch_returns_404(self):
        branch_id = self.other_branch()
        foreign_item = self.db_one(
            "INSERT INTO menu_items (name, price, category, branch_id) "
            "VALUES (%s, 100, 'Mains', %s) RETURNING id",
            (f'Foreign Variant Item {uuid.uuid4().hex[:6]}', branch_id),
        )
        response = self.put_variants(foreign_item['id'], [{'name': 'Small', 'price': 500}])
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            0,
            self.db_one(
                'SELECT COUNT(*) AS n FROM menu_item_variants WHERE menu_item_id = %s',
                (foreign_item['id'],),
            )['n'],
        )

    def test_a_size_id_from_another_branch_is_refused(self):
        branch_id = self.other_branch()
        foreign_item = self.db_one(
            "INSERT INTO menu_items (name, price, category, branch_id) "
            "VALUES (%s, 100, 'Mains', %s) RETURNING id",
            (f'Foreign Size Item {uuid.uuid4().hex[:6]}', branch_id),
        )
        foreign_variant = self.db_one(
            "INSERT INTO menu_item_variants (menu_item_id, branch_id, name, price) "
            "VALUES (%s, %s, 'Small', 500) RETURNING id",
            (foreign_item['id'], branch_id),
        )

        item_id, _ = self.create_item()
        response = self.put_variants(item_id, [
            {'id': foreign_variant['id'], 'name': 'Small', 'price': 500},
        ])
        self.assertEqual(response.status_code, 400)
        self.assertEqual('Size not found for this item', response.get_json()['error'])
        self.assertEqual([], self.menu_item(item_id)['variants'])

    def test_a_size_id_from_another_item_is_refused(self):
        first, _ = self.create_item()
        second, _ = self.create_item()
        self.put_variants(first, [{'name': 'Small', 'price': 500}])
        foreign_id = self.menu_item(first)['variants'][0]['id']

        response = self.put_variants(second, [
            {'id': foreign_id, 'name': 'Small', 'price': 500},
        ])
        self.assertEqual(response.status_code, 400)
        self.assertEqual([], self.menu_item(second)['variants'])
        self.assertEqual(['Small'], self.names(self.menu_item(first)['variants']))

    # ---- permission ----------------------------------------------------

    def test_put_requires_menu_edit(self):
        item_id, _ = self.create_item()
        self.put_variants(item_id, [{'name': 'Small', 'price': 500}])

        with self.app.test_client() as cashier:
            with cashier.session_transaction() as session:
                session['user_id'] = 1
                session['user_name'] = 'variant-tester'
                session['user_role'] = 'cashier'
                session['branch_id'] = self.branch_id
                session['permissions_granular'] = {'menu.view': True}
            response = cashier.put(
                f'/api/menu-items/{item_id}/variants',
                json={'variants': [{'name': 'Large', 'price': 900}]},
            )
            self.assertEqual(response.status_code, 403)
            self.assertIn('menu.edit', response.get_json()['error'])

        self.assertEqual(['Small'], self.names(self.menu_item(item_id)['variants']))

    # ---- create with sizes ---------------------------------------------

    def test_post_creates_the_item_with_sizes_in_one_transaction(self):
        item_id, response = self.create_item(
            price=1000,
            variants=[
                {'name': '1/4 kg', 'price': 500, 'recipe_multiplier': 0.25},
                {'name': '1 kg', 'price': 1800},
            ],
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        item = self.menu_item(item_id)
        self.assertEqual(['1/4 kg', '1 kg'], self.names(item['variants']))
        self.assertEqual([0.25, 1.0], [v['recipe_multiplier'] for v in item['variants']])
        self.assertEqual(500.0, item['price'], 'the parent price is the lowest size price')

    def test_post_refuses_a_bad_list_before_it_writes_the_item(self):
        name = f'Bad Variant Item {uuid.uuid4().hex[:8]}'
        item_id, response = self.create_item(
            name=name,
            variants=[{'name': 'Small', 'price': 500}, {'name': 'small', 'price': 600}],
        )
        self.assertIsNone(item_id)
        self.assertEqual(400, response.status_code)
        self.assertEqual(
            'A size with this name already exists', response.get_json()['error']
        )
        self.assertIsNone(
            self.db_one('SELECT id FROM menu_items WHERE name = %s', (name,)),
            'no item row was left behind',
        )

    def test_post_refuses_more_than_twenty_sizes(self):
        name = f'Many Variant Item {uuid.uuid4().hex[:8]}'
        item_id, response = self.create_item(
            name=name,
            variants=[{'name': f'Size {i}', 'price': 100 + i} for i in range(21)],
        )
        self.assertIsNone(item_id)
        self.assertEqual(400, response.status_code)
        self.assertEqual('Too many sizes (maximum 20)', response.get_json()['error'])
        self.assertIsNone(self.db_one('SELECT id FROM menu_items WHERE name = %s', (name,)))


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the menu variant tests')
class MenuVariantOrderTest(unittest.TestCase):
    """Step 3: an order line can carry a size.

    The server prices the line from the size row, stores the size name on the
    line and deducts the recipe times the size multiplier. Each case builds its
    own inventory item, menu item and recipe, then removes them.
    """

    RECIPE_QUANTITY = 1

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

    @classmethod
    def tearDownClass(cls):
        # Every fixture here is named "MV ..."; drop the sales it booked.
        purge_test_sales(['MV '])

    def setUp(self):
        self.fixtures = {}
        self.branch_ids = []
        self.build_fixture(f'MV Dish {uuid.uuid4().hex[:8]}', stock=10)

    def tearDown(self):
        if 'recipe_id' in self.fixtures:
            self.client.delete(f"/api/recipe-ingredients/{self.fixtures['recipe_id']}")
        if 'menu_item_id' in self.fixtures:
            self.client.delete(f"/api/menu-items/{self.fixtures['menu_item_id']}")
        if 'inventory_id' in self.fixtures:
            self.client.delete(f"/api/inventory/{self.fixtures['inventory_id']}")
        for branch_id in self.branch_ids:
            self.db_execute('DELETE FROM branches WHERE id = %s', (branch_id,))

    # ---- helpers -------------------------------------------------------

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

    def build_fixture(self, name, stock=10, with_recipe=True):
        inventory = self.client.post('/api/inventory', json={
            'name': f'MV Stock {uuid.uuid4().hex[:8]}', 'unit': 'g',
            'reorder': 1, 'cost': 2.0, 'stock': stock, 'category': 'Other',
        }).get_json()
        self.assertTrue(inventory.get('success'), inventory)
        self.fixtures['inventory_id'] = inventory['id']

        menu = self.client.post('/api/menu-items', json={
            'name': name, 'price': 1000, 'category': 'Mains',
        }).get_json()
        self.assertTrue(menu.get('success'), menu)
        self.fixtures['menu_item_id'] = menu['id']

        if with_recipe:
            recipe = self.client.post(
                f"/api/menu-items/{menu['id']}/ingredients",
                json={
                    'inventory_item_id': inventory['id'],
                    'quantity': self.RECIPE_QUANTITY,
                    'unit': 'g',
                },
            ).get_json()
            self.assertTrue(recipe.get('success'), recipe)
            self.fixtures['recipe_id'] = recipe['id']
        return self.fixtures

    def set_variants(self, variants):
        response = self.client.put(
            f"/api/menu-items/{self.fixtures['menu_item_id']}/variants",
            json={'variants': variants},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        return {v['name']: v for v in response.get_json()['variants']}

    def stock(self):
        payload = self.client.get('/api/inventory').get_json()
        for item in payload.get('inventory') or []:
            if item['id'] == self.fixtures['inventory_id']:
                return round(float(item['stock']), 3)
        self.fail('inventory item disappeared')

    def place(self, lines):
        items = []
        for line in lines:
            payload = {'quantity': 1}
            payload.update(line)
            items.append(payload)
        return self.client.post('/api/orders', json={
            'items': items,
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }, headers={'X-Idempotency-Key': f'variants-{uuid.uuid4()}'})

    def sale(self, order_number):
        row = self.db_one(
            'SELECT subtotal, total, items FROM daily_sales '
            'WHERE order_number = %s AND branch_id = %s',
            (order_number, self.branch_id),
        )
        self.assertIsNotNone(row, f'no sale for order {order_number}')
        items = row['items']
        if isinstance(items, str):
            import json as _json
            items = _json.loads(items)
        return row['subtotal'], row['total'], items

    def ticket(self, order_number):
        row = self.db_one(
            'SELECT items, station_status FROM kitchen_orders '
            'WHERE order_number = %s AND branch_id = %s',
            (order_number, self.branch_id),
        )
        self.assertIsNotNone(row, f'no kitchen ticket for order {order_number}')
        items = row['items']
        if isinstance(items, str):
            import json as _json
            items = _json.loads(items)
        return items, row['station_status']

    def item_id(self):
        return self.fixtures['menu_item_id']

    def item_name(self):
        payload = self.client.get('/api/menu-items').get_json()
        for item in payload.get('items') or []:
            if item['id'] == self.item_id():
                return item['name']
        self.fail('menu item disappeared')

    # ---- pricing -------------------------------------------------------

    def test_a_size_price_is_used_and_the_client_price_is_ignored(self):
        sizes = self.set_variants([
            {'name': 'Small', 'price': 500, 'recipe_multiplier': 0.25},
            {'name': 'Large', 'price': 1800},
        ])

        response = self.place([{
            'id': self.item_id(), 'name': self.item_name(),
            'price': 1, 'variant_id': sizes['Large']['id'],
        }])
        body = response.get_json()
        self.assertTrue(body.get('success'), body)

        subtotal, total, items = self.sale(body['order_id'])
        self.assertEqual(1800.0, float(subtotal), 'the size price must win')
        self.assertEqual(1800.0, float(items[0]['price']))
        self.assertEqual(sizes['Large']['id'], items[0]['variant_id'])
        self.assertEqual('Large', items[0]['variant_name'])
        self.assertEqual(self.item_name(), items[0]['name'], 'the line keeps the item name')
        self.assertGreater(float(total), 0)

    # ---- rejections ----------------------------------------------------

    def test_an_item_with_sizes_needs_a_size(self):
        self.set_variants([{'name': 'Small', 'price': 500}])
        body = self.place([{'id': self.item_id(), 'name': self.item_name()}]).get_json()
        self.assertFalse(body.get('success'), body)
        self.assertEqual(f'Choose a size for {self.item_name()}', body['error'])

    def test_a_size_on_an_item_without_sizes_is_refused(self):
        body = self.place([{
            'id': self.item_id(), 'name': self.item_name(), 'variant_id': 999999,
        }]).get_json()
        self.assertFalse(body.get('success'), body)
        self.assertEqual(f'{self.item_name()} has no sizes', body['error'])

    def test_a_size_from_another_item_is_refused(self):
        self.set_variants([{'name': 'Small', 'price': 500}])
        other = self.client.post('/api/menu-items', json={
            'name': f'MV Other {uuid.uuid4().hex[:8]}',
            'price': 900,
            'category': 'Mains',
        }).get_json()
        other_id = other['id']
        self.addCleanup(lambda: self.client.delete(f'/api/menu-items/{other_id}'))
        other_size = self.client.put(
            f'/api/menu-items/{other_id}/variants',
            json={'variants': [{'name': 'Huge', 'price': 900}]},
        ).get_json()['variants'][0]

        body = self.place([{
            'id': self.item_id(), 'name': self.item_name(),
            'variant_id': other_size['id'],
        }]).get_json()
        self.assertFalse(body.get('success'), body)
        self.assertEqual(f'Size not found for {self.item_name()}', body['error'])

    def test_a_size_from_another_branch_is_refused(self):
        branch = self.db_one(
            "INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings) "
            "VALUES ('MV Other Branch', %s, '', '', '', 'Test', FALSE, '{}'::jsonb) RETURNING id",
            (f'MVO-{uuid.uuid4().hex[:6].upper()}',),
        )
        self.branch_ids.append(branch['id'])

        self.set_variants([{'name': 'Small', 'price': 500}])
        # A size row that carries another branch id cannot be read here.
        foreign = self.db_one(
            "INSERT INTO menu_item_variants (menu_item_id, branch_id, name, price) "
            "VALUES (%s, %s, 'Foreign', 300) RETURNING id",
            (self.item_id(), branch['id']),
        )

        body = self.place([{
            'id': self.item_id(), 'name': self.item_name(),
            'variant_id': foreign['id'],
        }]).get_json()
        self.assertFalse(body.get('success'), body)
        self.assertEqual(f'Size not found for {self.item_name()}', body['error'])

    def test_an_inactive_size_is_refused(self):
        sizes = self.set_variants([
            {'name': 'Small', 'price': 500},
            {'name': 'Large', 'price': 1800, 'is_active': False},
        ])
        body = self.place([{
            'id': self.item_id(), 'name': self.item_name(),
            'variant_id': sizes['Large']['id'],
        }]).get_json()
        self.assertFalse(body.get('success'), body)
        self.assertEqual(
            f'Large of {self.item_name()} is no longer available', body['error']
        )

    def test_an_item_with_only_inactive_sizes_never_uses_the_parent_price(self):
        self.set_variants([
            {'name': 'Small', 'price': 500, 'is_active': False},
            {'name': 'Large', 'price': 1800, 'is_active': False},
        ])
        body = self.place([{'id': self.item_id(), 'name': self.item_name()}]).get_json()
        self.assertFalse(body.get('success'), body)
        self.assertEqual(f'{self.item_name()} is not available', body['error'])
        self.assertEqual(10, self.stock())

    # ---- kitchen ticket ------------------------------------------------

    def test_the_kitchen_line_has_the_size_and_the_parent_station(self):
        sizes = self.set_variants([
            {'name': 'Small', 'price': 500, 'recipe_multiplier': 0.25},
            {'name': 'Large', 'price': 1800},
        ])
        body = self.place([
            {'id': self.item_id(), 'name': self.item_name(),
             'variant_id': sizes['Small']['id']},
            {'id': self.item_id(), 'name': self.item_name(),
             'variant_id': sizes['Large']['id']},
            {'id': self.item_id(), 'name': self.item_name(),
             'variant_id': sizes['Large']['id']},
        ]).get_json()
        self.assertTrue(body.get('success'), body)

        items, station_status = self.ticket(body['order_id'])
        labels = sorted((line.get('variant_name'), line['quantity']) for line in items)
        self.assertEqual([('Large', 2), ('Small', 1)], labels)
        for line in items:
            self.assertEqual(self.item_name(), line['name'])
            if self.default_station:
                self.assertEqual(self.default_station['code'], line.get('station_code'))

        # station_status keeps one key per station code. A size adds no key.
        self.assertEqual(
            {self.default_station['code']} if self.default_station else set(),
            set(station_status.keys()),
        )

    def test_a_line_without_a_size_keeps_the_old_ticket_shape(self):
        name = self.item_name()
        body = self.place([{'id': self.item_id(), 'name': name}]).get_json()
        self.assertTrue(body.get('success'), body)
        items, _ = self.ticket(body['order_id'])
        self.assertEqual(1, len(items))
        self.assertNotIn('variant_name', items[0])
        self.assertNotIn('variant_id', items[0])
        self.assertEqual(name, items[0]['name'])

    # ---- inventory -----------------------------------------------------

    def test_two_sizes_of_one_item_use_one_and_a_quarter_recipe_units(self):
        sizes = self.set_variants([
            {'name': '1/4 kg', 'price': 500, 'recipe_multiplier': 0.25},
            {'name': '1 kg', 'price': 1800},
        ])
        self.assertEqual(10, self.stock())

        body = self.place([
            {'id': self.item_id(), 'name': self.item_name(),
             'variant_id': sizes['1/4 kg']['id']},
            {'id': self.item_id(), 'name': self.item_name(),
             'variant_id': sizes['1 kg']['id']},
        ]).get_json()
        self.assertTrue(body.get('success'), body)

        self.assertEqual(8.75, self.stock(), '0.25 + 1.0 recipe units must leave 8.75')
        sold = [
            row for row in self.client.get('/api/inventory/transactions').get_json()
            .get('transactions') or []
            if row.get('item_id') == self.fixtures['inventory_id'] and row.get('type') == 'sold'
        ]
        self.assertEqual(1, len(sold), sold)
        self.assertEqual(1.25, round(float(sold[0]['quantity']), 3))

    def test_an_item_without_sizes_deducts_as_before(self):
        self.assertEqual(10, self.stock())
        body = self.place([{
            'id': self.item_id(), 'name': self.item_name(), 'quantity': 2,
        }]).get_json()
        self.assertTrue(body.get('success'), body)
        self.assertEqual(8, self.stock(), 'two lines must consume two recipe units')


if __name__ == '__main__':
    unittest.main()
