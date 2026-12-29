"""Kitchen Stations v2 A2: auto-routing by category.

Covers the rule list and replace endpoint, the routing precedence (explicit row,
then category rule, then branch default), an explicit mapping still winning, a
removed rule falling back to the default, the category validation, branch
scoping, the write permission, and the rule that a changed rule never moves an
item that already has its own station.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_category_routing_phase15 -v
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the category routing tests')
class CategoryRoutingTest(unittest.TestCase):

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
        active = [s for s in stations if s.get('is_active')]
        if len(active) < 2:
            raise unittest.SkipTest('need at least two active stations')
        cls.default_station = next((s for s in active if s.get('is_default')), active[0])
        cls.other_station = next(s for s in active if s['id'] != cls.default_station['id'])

        # Keep the branch's own rules and put them back when the run ends.
        cls.original_rules = cls.client.get('/api/kitchen-stations/category-rules').get_json().get('rules') or []

    @classmethod
    def tearDownClass(cls):
        cls.client.put('/api/kitchen-stations/category-rules', json={
            'rules': [
                {'category': row['category'], 'station_id': row['station_id']}
                for row in cls.original_rules
            ],
        })

    def setUp(self):
        self.created_items = []
        self.rules = self.client.get('/api/kitchen-stations/category-rules').get_json()
        self.categories = self.rules.get('categories') or []

    def tearDown(self):
        for item_id in self.created_items:
            self.client.delete(f'/api/menu-items/{item_id}')

    # ---- helpers -------------------------------------------------------

    def put_rules(self, rules):
        return self.client.put('/api/kitchen-stations/category-rules', json={'rules': rules})

    def set_rule(self, category, station_id):
        """Replace the whole list, keeping the branch's other rules."""
        current = self.client.get('/api/kitchen-stations/category-rules').get_json().get('rules') or []
        kept = [
            {'category': row['category'], 'station_id': row['station_id']}
            for row in current
            if row['category'].lower() != category.lower()
        ]
        return self.put_rules(kept + [{'category': category, 'station_id': station_id}])

    def create_item(self, category, station_ids=None):
        payload = {
            'name': f'A2 Item {uuid.uuid4().hex[:8]}',
            'price': 150,
            'category': category,
        }
        if station_ids is not None:
            payload['station_ids'] = station_ids
        response = self.client.post('/api/menu-items', json=payload)
        body = response.get_json()
        self.assertTrue(body.get('success'), body)
        self.created_items.append(body['id'])
        return body['id']

    def listed_item(self, item_id):
        for item in self.client.get('/api/menu-items').get_json()['items']:
            if item['id'] == item_id:
                return item
        self.fail(f'menu item {item_id} is not in GET /api/menu-items')

    # ---- list and replace ---------------------------------------------

    def test_rules_list_returns_categories(self):
        body = self.client.get('/api/kitchen-stations/category-rules').get_json()
        self.assertTrue(body['success'], body)
        self.assertIsInstance(body['rules'], list)
        self.assertIn('Drinks', body['categories'])
        for rule in body['rules']:
            self.assertIn('category', rule)
            self.assertIn('station_id', rule)

    def test_unknown_category_is_rejected(self):
        response = self.put_rules([{'category': 'Nope', 'station_id': self.other_station['id']}])
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('Unknown category', response.get_json()['error'])

    def test_duplicate_category_is_rejected(self):
        response = self.put_rules([
            {'category': 'Desserts', 'station_id': self.other_station['id']},
            {'category': 'desserts', 'station_id': self.other_station['id']},
        ])
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('more than once', response.get_json()['error'])

    def test_unknown_station_is_rejected(self):
        response = self.put_rules([{'category': 'Desserts', 'station_id': 999999}])
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('Station not found', response.get_json()['error'])

    # ---- routing -------------------------------------------------------

    def test_category_rule_routes_a_new_item(self):
        self.set_rule('Desserts', self.other_station['id'])
        item_id = self.create_item('Desserts')
        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [self.other_station['id']])
        self.assertEqual(item['station_source'], 'category')

    def test_explicit_mapping_still_wins(self):
        self.set_rule('Desserts', self.other_station['id'])
        item_id = self.create_item('Desserts', station_ids=[self.default_station['id']])
        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [self.default_station['id']])
        self.assertEqual(item['station_source'], 'explicit')

    def test_deleting_a_rule_falls_back_to_the_default(self):
        self.set_rule('Desserts', self.other_station['id'])
        self.set_rule('Desserts', None)
        item_id = self.create_item('Desserts')
        item = self.listed_item(item_id)
        self.assertEqual([s['id'] for s in item['stations']], [self.default_station['id']])
        self.assertEqual(item['station_source'], 'explicit')

    def test_a_new_rule_does_not_move_an_existing_item(self):
        item_id = self.create_item('Desserts', station_ids=[self.default_station['id']])
        self.set_rule('Desserts', self.other_station['id'])
        item = self.listed_item(item_id)
        self.assertEqual(
            [s['id'] for s in item['stations']],
            [self.default_station['id']],
            'a new rule rerouted an item that already had a station',
        )

    # ---- scoping and permissions ---------------------------------------

    def test_rules_are_branch_scoped(self):
        self.set_rule('Desserts', self.other_station['id'])
        other = self.app.test_client()
        with other.session_transaction() as session:
            session['user_id'] = 424242
            session['user_name'] = 'branch-other'
            session['user_role'] = 'admin'
            session['permissions_granular'] = {}
            session['branch_id'] = 999999
        response = other.get('/api/kitchen-stations/category-rules')
        self.assertIn(response.status_code, (200, 400))
        rules = response.get_json().get('rules') or []
        self.assertEqual(
            [r for r in rules if r['category'] == 'Desserts'], [],
            'a rule leaked into another branch',
        )

    def test_write_needs_the_kitchen_stations_permission(self):
        cashier = self.app.test_client()
        with cashier.session_transaction() as session:
            session['user_id'] = 1
            session['user_name'] = 'cashier'
            session['user_role'] = 'staff'
            session['permissions_granular'] = {'menu.view': True}
            session['branch_id'] = self.branch_id
        response = cashier.put('/api/kitchen-stations/category-rules', json={
            'rules': [{'category': 'Desserts', 'station_id': self.other_station['id']}],
        })
        self.assertEqual(response.status_code, 403)
        self.assertIn('settings.kitchen_stations', response.get_json()['error'])

        read = cashier.get('/api/kitchen-stations/category-rules')
        self.assertEqual(read.status_code, 200, read.get_data(as_text=True))


if __name__ == '__main__':
    unittest.main()
