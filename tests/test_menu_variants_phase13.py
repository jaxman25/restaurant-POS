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


if __name__ == '__main__':
    unittest.main()
