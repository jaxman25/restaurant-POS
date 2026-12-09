"""Phase 6 of docs/TESTING_STRATEGY.md: customers and CRM.

Boundary rules on the customer profile (name, phone, duplicate phone), that a
freshly created customer has an empty 360 instead of errors, that notes and
feedback stay attached to their own customer, that a customer with sales history
cannot be deleted, and that one branch cannot edit another branch's customer.

**Opt-in**: it writes real customers and one synthetic sales row, all removed:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_customers_phase6 -v
"""
import os
import random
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the customer tests')
class CustomerTest(unittest.TestCase):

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
        self.created = []
        self.sales = []

    def tearDown(self):
        for sale_id in self.sales:
            self.execute("DELETE FROM daily_sales WHERE id = %s", (sale_id,))
        for customer_id in self.created:
            self.execute("DELETE FROM customers WHERE id = %s", (customer_id,))

    # ---- helpers -------------------------------------------------------

    def execute(self, query, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(query, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

    def fetch_one(self, query, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(query, params)
            row = cur.fetchone()
            cur.close()
            return row
        finally:
            release_db_connection(conn)

    def phone(self):
        return '07' + ''.join(random.choice('0123456789') for _ in range(8))

    def new_customer(self, **overrides):
        payload = {
            'name': f'P6 Customer {uuid.uuid4().hex[:6]}',
            'phone': self.phone(),
        }
        payload.update(overrides)
        response = self.client.post('/api/customers', json=payload)
        body = response.get_json() or {}
        if body.get('success'):
            self.created.append(body['id'])
        return response

    def add_sale_for(self, customer_id):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO daily_sales (date, total, branch_id, customer_id)
                VALUES (%s, %s, %s, %s) RETURNING id
            """, ('01/01/2026', 250, self.branch_id, customer_id))
            sale_id = cur.fetchone()['id']
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)
        self.sales.append(sale_id)
        return sale_id

    # ---- profile rules -------------------------------------------------

    def test_customer_requires_a_name(self):
        response = self.client.post('/api/customers', json={'phone': self.phone()})
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('name is required', response.get_json()['error'])

    def test_phone_must_be_kenyan(self):
        response = self.client.post('/api/customers', json={
            'name': 'P6 Bad Phone', 'phone': '123',
        })
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('Invalid phone', response.get_json()['error'])

    def test_duplicate_phone_is_rejected(self):
        phone = self.phone()
        first = self.new_customer(phone=phone)
        self.assertEqual(first.status_code, 200, first.get_data(as_text=True))
        second = self.new_customer(phone=phone)
        self.assertEqual(second.status_code, 400, second.get_data(as_text=True))
        self.assertIn('already exists', second.get_json()['error'])

    def test_new_customer_starts_with_empty_counters(self):
        response = self.new_customer(
            loyaltyPoints=5000, totalSpent=999999, visitCount=99,
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        row = self.fetch_one(
            "SELECT loyalty_points, total_spent, visit_count FROM customers WHERE id = %s",
            (response.get_json()['id'],),
        )
        self.assertEqual(row['loyalty_points'], 0)
        self.assertEqual(float(row['total_spent']), 0.0)
        self.assertEqual(row['visit_count'], 0)

    def test_ids_are_unique_within_one_millisecond(self):
        ids = []
        for _ in range(3):
            response = self.new_customer()
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
            ids.append(response.get_json()['id'])
        self.assertEqual(len(set(ids)), 3, f'duplicate customer ids: {ids}')

    def test_new_customer_has_an_empty_360(self):
        customer_id = self.new_customer().get_json()['id']
        for path in ('purchases', 'notes', 'feedback'):
            with self.subTest(path=path):
                body = self.client.get(f'/api/customers/{customer_id}/{path}').get_json()
                self.assertTrue(body.get('success'), body)
                rows = body.get(path) or []
                self.assertEqual(rows, [], f'{path} was not empty for a new customer')

    # ---- notes and feedback --------------------------------------------

    def test_notes_stay_with_their_customer(self):
        owner = self.new_customer().get_json()['id']
        other = self.new_customer().get_json()['id']

        added = self.client.post(f'/api/customers/{owner}/notes', json={
            'note': 'Allergic to peanuts', 'category': 'dietary',
        })
        self.assertTrue(added.get_json()['success'], added.get_data(as_text=True))

        mine = self.client.get(f'/api/customers/{owner}/notes').get_json()['notes']
        theirs = self.client.get(f'/api/customers/{other}/notes').get_json()['notes']
        self.assertEqual(len(mine), 1)
        self.assertEqual(mine[0]['note'], 'Allergic to peanuts')
        self.assertEqual(theirs, [], 'a note leaked onto another customer')

    def test_note_for_unknown_customer_is_refused(self):
        # Ids are millisecond based, so 1 belongs to nobody.
        response = self.client.post('/api/customers/1/notes', json={'note': 'ghost'})
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))

    def test_feedback_is_validated_and_scoped(self):
        owner = self.new_customer().get_json()['id']
        other = self.new_customer().get_json()['id']

        for bad in (0, 6, '5'):
            with self.subTest(rating=bad):
                response = self.client.post(f'/api/customers/{owner}/feedback', json={
                    'rating': bad, 'comment': 'x',
                })
                self.assertEqual(response.status_code, 400, response.get_data(as_text=True))

        good = self.client.post(f'/api/customers/{owner}/feedback', json={
            'rating': 5, 'comment': 'Great service',
        })
        self.assertTrue(good.get_json()['success'], good.get_data(as_text=True))

        mine = self.client.get(f'/api/customers/{owner}/feedback').get_json()['feedback']
        theirs = self.client.get(f'/api/customers/{other}/feedback').get_json()['feedback']
        self.assertEqual(len(mine), 1)
        self.assertEqual(theirs, [], 'feedback leaked onto another customer')

    # ---- deletion ------------------------------------------------------

    def test_customer_with_sales_history_cannot_be_deleted(self):
        customer_id = self.new_customer().get_json()['id']
        self.add_sale_for(customer_id)

        response = self.client.delete(f'/api/customers/{customer_id}')
        self.assertEqual(response.status_code, 409, response.get_data(as_text=True))
        self.assertIn('sales history', response.get_json()['error'])
        self.assertTrue(
            self.fetch_one("SELECT id FROM customers WHERE id = %s", (customer_id,)),
            'the customer was deleted despite having sales',
        )

    def test_customer_without_history_can_be_deleted(self):
        customer_id = self.new_customer().get_json()['id']
        response = self.client.delete(f'/api/customers/{customer_id}')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.created.remove(customer_id)

    # ---- branch scoping ------------------------------------------------

    def test_another_branch_cannot_edit_the_customer(self):
        customer_id = self.new_customer().get_json()['id']
        original = self.fetch_one("SELECT name FROM customers WHERE id = %s", (customer_id,))['name']

        other = self.app.test_client()
        with other.session_transaction() as session:
            session['user_id'] = 424242
            session['user_name'] = 'branch-other'
            session['user_role'] = 'admin'
            session['permissions_granular'] = {}
            session['branch_id'] = 1

        response = other.put(f'/api/customers/{customer_id}', json={'name': 'Hijacked'})
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))
        after = self.fetch_one("SELECT name FROM customers WHERE id = %s", (customer_id,))['name']
        self.assertEqual(after, original, 'another branch edited the customer')


if __name__ == '__main__':
    unittest.main()
