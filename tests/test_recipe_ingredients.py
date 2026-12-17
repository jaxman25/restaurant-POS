"""Tests for editing the quantity of an existing recipe ingredient.

These write real inventory, menu item and recipe rows, then remove them, so they
are opt-in:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_recipe_ingredients -v

What is checked: PUT /api/recipe-ingredients/<id> saves a positive quantity and
reads it back, rejects non-positive values, refuses a session on another branch,
and requires the menu.manage_recipes permission.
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the recipe ingredient tests')
class RecipeIngredientUpdateTest(unittest.TestCase):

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

    def setUp(self):
        tag = uuid.uuid4().hex[:8]
        self.fixtures = {}

        inv = self.client.post('/api/inventory', json={
            'name': f'RecipeQty {tag} stock', 'unit': 'g', 'reorder': 5,
            'cost': 2.0, 'stock': 100, 'category': 'Other',
        }).get_json()
        self.assertTrue(inv.get('success'), inv)
        self.fixtures['inventory_id'] = inv['id']

        menu = self.client.post('/api/menu-items', json={
            'name': f'RecipeQty {tag} dish', 'price': 120, 'category': 'Drinks',
        }).get_json()
        self.assertTrue(menu.get('success'), menu)
        self.fixtures['menu_item_id'] = menu.get('id') or menu.get('item_id')

        recipe = self.client.post(
            f"/api/menu-items/{self.fixtures['menu_item_id']}/ingredients",
            json={
                'inventory_item_id': self.fixtures['inventory_id'],
                'quantity': 2,
                'unit': 'g',
            },
        ).get_json()
        self.assertTrue(recipe.get('success'), recipe)
        self.fixtures['recipe_id'] = recipe['id']

    def tearDown(self):
        if 'recipe_id' in self.fixtures:
            self.client.delete(f"/api/recipe-ingredients/{self.fixtures['recipe_id']}")
        if 'menu_item_id' in self.fixtures:
            self.client.delete(f"/api/menu-items/{self.fixtures['menu_item_id']}")
        if 'inventory_id' in self.fixtures:
            self.client.delete(f"/api/inventory/{self.fixtures['inventory_id']}")
        if 'branch_id' in self.fixtures:
            self.client.delete(f"/api/branches/{self.fixtures['branch_id']}")

    def quantity(self, client=None):
        client = client or self.client
        payload = client.get(
            f"/api/menu-items/{self.fixtures['menu_item_id']}/ingredients"
        ).get_json()
        for ing in payload.get('ingredients') or []:
            if ing['id'] == self.fixtures['recipe_id']:
                return float(ing['quantity'])
        self.fail('recipe ingredient disappeared')

    def recipe_url(self):
        return f"/api/recipe-ingredients/{self.fixtures['recipe_id']}"

    def test_update_quantity_persists(self):
        response = self.client.put(self.recipe_url(), json={'quantity': 4.5})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        body = response.get_json()
        self.assertTrue(body.get('success'), body)
        self.assertAlmostEqual(float(body.get('quantity')), 4.5)
        self.assertAlmostEqual(self.quantity(), 4.5)

    def test_rejects_non_positive_quantity(self):
        for bad in (0, -1, 'abc', None, ''):
            with self.subTest(quantity=bad):
                response = self.client.put(self.recipe_url(), json={'quantity': bad})
                self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
                self.assertFalse(response.get_json().get('success'))
        self.assertAlmostEqual(self.quantity(), 2)

    def test_other_branch_cannot_edit(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT id FROM branches WHERE id <> %s ORDER BY id LIMIT 1",
                (self.branch_id,),
            )
            row = cur.fetchone()
            cur.close()
        finally:
            release_db_connection(conn)
        other_branch_id = row['id'] if row else None
        if not other_branch_id:
            tag = uuid.uuid4().hex[:6]
            created = self.client.post('/api/branches', json={
                'name': f'RecipeQty Branch {tag}', 'code': f'RQ{tag}',
            }).get_json()
            self.assertTrue(created.get('success'), created)
            other_branch_id = created['id']
            self.fixtures['branch_id'] = other_branch_id

        other = self.app.test_client()
        with self.client.session_transaction() as source:
            copied = dict(source)
        with other.session_transaction() as session:
            session.update(copied)
            session['branch_id'] = other_branch_id

        response = other.put(self.recipe_url(), json={'quantity': 9})
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))
        self.assertFalse(response.get_json().get('success'))
        self.assertAlmostEqual(self.quantity(), 2)

    def test_permission_is_enforced(self):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session['user_id'] = 424242
            session['user_name'] = 'recipe-no-manage'
            session['user_role'] = 'staff'
            session['permissions_granular'] = {'menu.view': True, 'menu.create': True}
            session['branch_id'] = self.branch_id

        response = client.put(self.recipe_url(), json={'quantity': 9})
        self.assertEqual(response.status_code, 403, response.get_data(as_text=True))
        self.assertFalse(response.get_json().get('success'))
        self.assertIn('menu.manage_recipes', response.get_json().get('error', ''))
        self.assertAlmostEqual(self.quantity(), 2)


if __name__ == '__main__':
    unittest.main()
