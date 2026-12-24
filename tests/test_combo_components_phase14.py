"""Phase 14 step 1: combo parts — migration 014 only.

Covers the `menu_item_components` table: columns, checks, unique pair and
indexes. No route or order behaviour is exercised here; those come in the later
steps of `docs/COMBO_DISHES_PLAN.md`.

The cases write rows straight to the table, then remove their own menu items:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_combo_components_phase14 -v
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the combo part tests')
class ComboComponentsSchemaTest(unittest.TestCase):
    """Migration 014: the table, its checks, its indexes and its cascades."""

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

    def db_all(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            rows = cur.fetchall()
            conn.commit()
            cur.close()
            return rows
        finally:
            release_db_connection(conn)

    def setUp(self):
        self.item_ids = []

    def tearDown(self):
        # ON DELETE CASCADE takes the component rows with the menu items.
        for item_id in self.item_ids:
            self.db_execute('DELETE FROM menu_items WHERE id = %s', (item_id,))

    def create_item(self, price=100):
        """A plain menu row, made through the API so the name rule is honoured."""
        response = self.client.post('/api/menu-items', json={
            'name': f'Combo Test {uuid.uuid4().hex[:8]}',
            'price': price,
            'category': 'Mains',
        })
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        item_id = response.get_json()['id']
        self.item_ids.append(item_id)
        return item_id

    def add_part(self, combo_id, component_id, quantity=1, sort_order=0):
        self.db_execute(
            """
            INSERT INTO menu_item_components
                (combo_item_id, component_item_id, branch_id, quantity, sort_order)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (combo_id, component_id, self.branch_id, quantity, sort_order),
        )

    def parts_of(self, combo_id):
        return self.db_all(
            'SELECT component_item_id, quantity, sort_order FROM menu_item_components '
            'WHERE combo_item_id = %s ORDER BY sort_order, id',
            (combo_id,),
        )

    # ---- table ---------------------------------------------------------

    def test_the_component_table_exists(self):
        table = self.db_one(
            "SELECT 1 FROM information_schema.tables "
            "WHERE table_schema = 'public' AND table_name = 'menu_item_components'"
        )
        self.assertIsNotNone(
            table, 'menu_item_components is missing; run migration 014'
        )

    def test_the_component_table_has_the_expected_columns(self):
        rows = self.db_all(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'menu_item_components'"
        )
        columns = {row['column_name']: row for row in rows}
        for name in (
            'id', 'combo_item_id', 'component_item_id', 'branch_id',
            'quantity', 'sort_order', 'created_at',
        ):
            self.assertIn(name, columns, f'{name} is missing')
        self.assertEqual('NO', columns['combo_item_id']['is_nullable'])
        self.assertEqual('NO', columns['component_item_id']['is_nullable'])
        self.assertEqual('NO', columns['branch_id']['is_nullable'])
        self.assertEqual('NO', columns['quantity']['is_nullable'])

    def test_the_component_indexes_exist(self):
        indexes = {
            row['indexname']
            for row in self.db_all(
                "SELECT indexname FROM pg_indexes WHERE tablename = 'menu_item_components'"
            )
        }
        for name in (
            'idx_menu_item_components_combo',
            'idx_menu_item_components_component',
            'idx_menu_item_components_branch',
        ):
            self.assertIn(name, indexes, f'{name} is missing')

    # ---- a combo is a normal menu item plus its parts -------------------

    def test_a_combo_is_one_menu_row_and_two_part_rows(self):
        combo = self.create_item(price=350)
        coke = self.create_item(price=100)
        fries = self.create_item(price=250)

        self.add_part(combo, coke, quantity=1, sort_order=0)
        self.add_part(combo, fries, quantity=1, sort_order=1)

        parts = self.parts_of(combo)
        self.assertEqual(2, len(parts))
        self.assertEqual([coke, fries], [row['component_item_id'] for row in parts])
        self.assertEqual([1.0, 1.0], [float(row['quantity']) for row in parts])
        # The combo is a plain menu row: no flag, no extra item for the parts.
        self.assertEqual(350.0, float(self.db_one(
            'SELECT price FROM menu_items WHERE id = %s', (combo,)
        )['price']))

    def test_a_part_quantity_above_one_is_stored_as_given(self):
        combo = self.create_item()
        coke = self.create_item()
        self.add_part(combo, coke, quantity=2)
        self.assertEqual(2.0, float(self.parts_of(combo)[0]['quantity']))

        self.db_execute(
            'UPDATE menu_item_components SET quantity = %s WHERE combo_item_id = %s',
            (1.5, combo),
        )
        self.assertEqual(1.5, float(self.parts_of(combo)[0]['quantity']))

    # ---- checks --------------------------------------------------------

    def test_an_item_cannot_be_its_own_part(self):
        combo = self.create_item()
        with self.assertRaises(Exception):
            self.add_part(combo, combo)
        self.assertEqual([], self.parts_of(combo))

    def test_a_zero_or_negative_quantity_is_refused(self):
        combo = self.create_item()
        coke = self.create_item()
        for bad in (0, -1):
            with self.assertRaises(Exception):
                self.add_part(combo, coke, quantity=bad)
        self.assertEqual([], self.parts_of(combo))

    def test_the_same_part_appears_only_once_in_a_combo(self):
        combo = self.create_item()
        coke = self.create_item()
        self.add_part(combo, coke, quantity=1)
        with self.assertRaises(Exception):
            self.add_part(combo, coke, quantity=2)
        self.assertEqual(1.0, float(self.parts_of(combo)[0]['quantity']))

    def test_the_same_part_may_repeat_in_two_combos(self):
        fries = self.create_item(price=250)
        first = self.create_item(price=350)
        second = self.create_item(price=400)
        self.add_part(first, fries)
        self.add_part(second, fries)
        count = self.db_one(
            'SELECT COUNT(*) AS n FROM menu_item_components WHERE component_item_id = %s',
            (fries,),
        )
        self.assertEqual(2, count['n'])

    # ---- cascades ------------------------------------------------------

    def test_deleting_the_combo_removes_its_parts(self):
        combo = self.create_item()
        coke = self.create_item()
        self.add_part(combo, coke)
        self.db_execute('DELETE FROM menu_items WHERE id = %s', (combo,))
        self.item_ids.remove(combo)
        self.assertEqual([], self.parts_of(combo))

    def test_deleting_a_part_removes_the_row_that_used_it(self):
        combo = self.create_item()
        coke = self.create_item()
        self.add_part(combo, coke)
        self.db_execute('DELETE FROM menu_items WHERE id = %s', (coke,))
        self.item_ids.remove(coke)
        self.assertEqual([], self.parts_of(combo))


if __name__ == '__main__':
    unittest.main()
