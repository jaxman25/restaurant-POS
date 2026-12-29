"""Phase 5 of docs/TESTING_STRATEGY.md: catalog and configuration.

Settings round-trips, the validation that protects money-adjacent fields (tax
rate), menu name/category/duplicate rules, branch scoping, the role_template
contract on user creation, and what happens when a second branch asks for its
own restaurant details.

**Opt-in**: it edits real settings and creates/deletes real menu items, users and
branches (all restored or removed):

    POS_SMOKE_PIN=123456 python -m unittest tests.test_config_phase5 -v
"""
import os
import random
import unittest
import uuid

from app import create_app
from app.security import hash_pin
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the configuration tests')
class ConfigurationTest(unittest.TestCase):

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
        cls.info = cls.client.get('/api/restaurant/info').get_json()
        if not cls.info.get('name'):
            raise unittest.SkipTest('restaurant info is not configured')

    # ---- helpers -------------------------------------------------------

    def save_info(self, **overrides):
        payload = {
            'name': self.info.get('name'),
            'address': self.info.get('address') or '',
            'city': self.info.get('city') or '',
            'state': self.info.get('state') or '',
            'zip': self.info.get('zip') or '',
            'phone': self.info.get('phone') or '',
            'tax_rate': float(self.info.get('tax_rate') or 16),
            'receipt_footer': self.info.get('receipt_footer') or '',
        }
        payload.update(overrides)
        return self.client.post('/api/restaurant/info', json=payload)

    def stored_tax_rate(self):
        return float(self.client.get('/api/restaurant/info').get_json()['tax_rate'])

    def create_menu_item(self, **overrides):
        payload = {
            'name': f'P5 Item {uuid.uuid4().hex[:8]}',
            'price': 100,
            'category': 'Drinks',
        }
        payload.update(overrides)
        return self.client.post('/api/menu-items', json=payload)

    # ---- settings ------------------------------------------------------

    def test_settings_round_trip(self):
        response = self.save_info()
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        after = self.client.get('/api/restaurant/info').get_json()
        self.assertEqual(after['name'], self.info['name'])
        self.assertAlmostEqual(float(after['tax_rate']), float(self.info['tax_rate']), places=2)

    def test_receipt_station_setting_round_trip(self):
        """show_station_on_receipt is a branch setting, off by default."""
        before = self.client.get('/api/restaurant/info').get_json()
        original = before.get('show_station_on_receipt')
        self.assertIn(original, (True, False), before)
        try:
            on = self.save_info(show_station_on_receipt=True)
            self.assertEqual(on.status_code, 200, on.get_data(as_text=True))
            self.assertIs(
                self.client.get('/api/restaurant/info').get_json()['show_station_on_receipt'],
                True,
            )

            off = self.save_info(show_station_on_receipt=False)
            self.assertEqual(off.status_code, 200, off.get_data(as_text=True))
            self.assertIs(
                self.client.get('/api/restaurant/info').get_json()['show_station_on_receipt'],
                False,
            )

            bad = self.save_info(show_station_on_receipt='maybe')
            self.assertEqual(bad.status_code, 400, bad.get_data(as_text=True))
            self.assertIs(
                self.client.get('/api/restaurant/info').get_json()['show_station_on_receipt'],
                False,
                'a rejected value still changed the setting',
            )

            # A save that omits the key leaves it alone (older clients).
            self.save_info(show_station_on_receipt=True)
            self.save_info()
            self.assertIs(
                self.client.get('/api/restaurant/info').get_json()['show_station_on_receipt'],
                True,
                'a save without the key reset the setting',
            )
        finally:
            self.save_info(show_station_on_receipt=bool(original))

    def test_tax_rate_is_validated(self):
        original = self.stored_tax_rate()
        for bad in (-1, 101, 'abc'):
            with self.subTest(tax_rate=bad):
                response = self.save_info(tax_rate=bad)
                self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertAlmostEqual(self.stored_tax_rate(), original, places=2,
                               msg='a rejected tax rate still changed the setting')

    def test_overlong_name_is_rejected(self):
        response = self.save_info(name='x' * 300)
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('255', response.get_json()['error'])

    # ---- menu ----------------------------------------------------------

    def test_duplicate_menu_item_is_rejected(self):
        created = self.create_menu_item(name=f'P5 Dup {uuid.uuid4().hex[:6]}')
        body = created.get_json()
        self.assertTrue(body.get('success'), body)
        try:
            duplicate = self.create_menu_item(name=self.item_name(body['id']))
            self.assertEqual(duplicate.status_code, 400, duplicate.get_data(as_text=True))
            self.assertIn('already exists', duplicate.get_json()['error'])
        finally:
            self.client.delete(f"/api/menu-items/{body['id']}")

    def item_name(self, item_id):
        items = self.client.get('/api/menu-items').get_json().get('items') or []
        for item in items:
            if item['id'] == item_id:
                return item['name']
        self.fail('menu item not found')

    def test_invalid_category_is_rejected(self):
        response = self.create_menu_item(category='Nope')
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))

    def test_menu_item_is_scoped_to_its_branch(self):
        body = self.create_menu_item().get_json()
        self.assertTrue(body.get('success'), body)
        try:
            other = self.app.test_client()
            with other.session_transaction() as session:
                session['user_id'] = 424242
                session['user_name'] = 'branch-other'
                session['user_role'] = 'admin'
                session['permissions_granular'] = {}
                session['branch_id'] = 1
            elsewhere = other.get('/api/menu-items').get_json().get('items') or []
            self.assertNotIn(body['id'], [item['id'] for item in elsewhere],
                             'a menu item leaked into another branch')
        finally:
            self.client.delete(f"/api/menu-items/{body['id']}")

    # ---- users ---------------------------------------------------------

    def test_invalid_role_template_is_rejected(self):
        response = self.client.post('/api/users', json={
            'name': 'P5 Bad Template', 'pin': self.unused_pin(), 'role_template': 'wizard',
        })
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('Invalid role template', response.get_json()['error'])

    def test_user_is_created_with_a_valid_template(self):
        pin = self.unused_pin()
        created = self.client.post('/api/users', json={
            'name': f'P5 User {uuid.uuid4().hex[:6]}', 'pin': pin, 'role_template': 'cashier',
        })
        body = created.get_json()
        self.assertTrue(body.get('success'), body)
        user_id = body.get('id') or body.get('user_id')
        try:
            users = self.client.get('/api/users').get_json().get('users') or []
            match = [user for user in users if user['id'] == user_id]
            self.assertTrue(match, 'created user is not listed')
            self.assertEqual(match[0].get('role_template'), 'cashier')
        finally:
            if user_id:
                self.client.delete(f'/api/users/{user_id}')

    def test_unused_pin_is_rejected_when_duplicated(self):
        response = self.client.post('/api/users', json={
            'name': f'P5 Clash {uuid.uuid4().hex[:6]}', 'pin': str(PIN), 'role_template': 'cashier',
        })
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('PIN already in use', response.get_json()['error'])

    def unused_pin(self):
        """A random PIN no existing user has, checked without creating one."""
        for _ in range(20):
            candidate = str(random.randint(100000, 99999999))
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT id FROM users WHERE pin_hash = %s", (hash_pin(candidate),))
                taken = cur.fetchone()
                cur.close()
            finally:
                release_db_connection(conn)
            if not taken:
                return candidate
        self.fail('could not find an unused PIN')

    # ---- branches ------------------------------------------------------

    def test_second_branch_can_be_created(self):
        """Branch creation must not die on the single-row restaurant_info copy."""
        code = f'P5-{uuid.uuid4().hex[:6].upper()}'
        created = self.client.post('/api/branches', json={
            'name': f'P5 Branch {code}', 'code': code,
        })
        body = created.get_json()
        self.assertEqual(created.status_code, 200, body)
        self.assertTrue(body.get('success'), body)
        new_id = body['id']
        try:
            with self.client.session_transaction() as session:
                session['branch_id'] = new_id
            attempt = self.save_info(name=f'P5 Branch {code}')
            self.assertNotEqual(attempt.status_code, 500,
                                'saving details for a new branch crashed')
            if attempt.status_code == 409:
                self.assertIn('migration 010', attempt.get_json()['error'])
                self.assertNotIn('constraint', attempt.get_json()['error'].lower())
            else:
                self.assertEqual(attempt.status_code, 200, attempt.get_data(as_text=True))
        finally:
            with self.client.session_transaction() as session:
                session['branch_id'] = self.branch_id
            self.client.delete(f'/api/branches/{new_id}')


if __name__ == '__main__':
    unittest.main()
