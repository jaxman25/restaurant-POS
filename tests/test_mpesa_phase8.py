"""Phase 8 of docs/TESTING_STRATEGY.md: integrations.

Callbacks are the risky half of M-Pesa, so the tests drive the real endpoint with
locally inserted transactions: no network, no live credentials, no stubbed HTTP.

**Opt-in**: it writes mpesa_transactions rows, all deleted afterwards:

    POS_SMOKE_PIN=123456 python -m unittest tests.test_mpesa_phase8 -v
"""
import os
import unittest
import uuid
from unittest.mock import patch

from app import create_app
from app.services.mpesa import (
    decrypt_value, encrypt_value, get_api_base_url,
    mpesa_timestamp, transaction_description,
)
from db import get_db_connection, release_db_connection

PIN = os.environ.get('POS_SMOKE_PIN')


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the M-Pesa tests')
class MpesaCallbackTest(unittest.TestCase):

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
        self.checkout_ids = []
        self.menu_items = []
        self.orders = []

    def tearDown(self):
        for order_number in self.orders:
            self.execute("DELETE FROM daily_sales WHERE order_number = %s", (order_number,))
            self.execute("DELETE FROM kitchen_orders WHERE order_number = %s", (order_number,))
        if self.checkout_ids:
            self.execute(
                "DELETE FROM mpesa_transactions WHERE checkout_request_id = ANY(%s)",
                (self.checkout_ids,),
            )
        for item_id in self.menu_items:
            self.client.delete(f'/api/menu-items/{item_id}')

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

    def pending_transaction(self, amount=150.0):
        checkout_id = f'ws_CO_{uuid.uuid4().hex[:16]}'
        self.execute("""
            INSERT INTO mpesa_transactions
                (checkout_request_id, branch_id, amount, phone_number,
                 status, payment_status, order_id)
            VALUES (%s, %s, %s, %s, 'pending', 'unpaid', %s)
        """, (checkout_id, self.branch_id, amount, '254712345678', 900000 + len(self.checkout_ids)))
        self.checkout_ids.append(checkout_id)
        return checkout_id

    def callback_payload(self, checkout_id, result_code=0, amount=150.0, receipt='QK12ABC34'):
        body = {'stkCallback': {
            'ResultCode': result_code,
            'ResultDesc': 'The service request is processed successfully.' if result_code == 0 else 'Cancelled by user',
            'CheckoutRequestID': checkout_id,
            'MerchantRequestID': 'merchant-1',
        }}
        if result_code == 0:
            items = [
                {'Name': 'Amount', 'Value': amount},
                {'Name': 'MpesaReceiptNumber', 'Value': receipt},
                {'Name': 'TransactionDate', 'Value': 20261209120000},
                {'Name': 'PhoneNumber', 'Value': 254712345678},
            ]
            body['stkCallback']['CallbackMetadata'] = {'Item': items}
        return {'Body': body}

    def status_of(self, checkout_id):
        return self.fetch_one(
            "SELECT status, payment_status, receipt_number FROM mpesa_transactions "
            "WHERE checkout_request_id = %s",
            (checkout_id,),
        )

    # ---- callbacks -----------------------------------------------------

    def test_successful_callback_marks_paid(self):
        checkout_id = self.pending_transaction(150.0)
        response = self.client.post(
            '/api/mpesa/callback',
            json=self.callback_payload(checkout_id, amount=150.0),
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        row = self.status_of(checkout_id)
        self.assertEqual(row['status'], 'completed')
        self.assertEqual(row['payment_status'], 'paid')
        self.assertEqual(row['receipt_number'], 'QK12ABC34')

    def test_replayed_callback_does_not_change_the_outcome(self):
        checkout_id = self.pending_transaction(150.0)
        payload = self.callback_payload(checkout_id, amount=150.0, receipt='QK12ABC34')

        for _ in range(2):
            response = self.client.post('/api/mpesa/callback', json=payload)
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        row = self.status_of(checkout_id)
        self.assertEqual(row['status'], 'completed')
        self.assertEqual(row['payment_status'], 'paid')
        self.assertEqual(row['receipt_number'], 'QK12ABC34')
        self.assertEqual(
            self.fetch_one(
                "SELECT COUNT(*) AS n FROM mpesa_transactions WHERE checkout_request_id = %s",
                (checkout_id,),
            )['n'],
            1,
            'a replayed callback created another transaction row',
        )

    def test_underpayment_does_not_settle_the_transaction(self):
        checkout_id = self.pending_transaction(150.0)
        response = self.client.post(
            '/api/mpesa/callback',
            json=self.callback_payload(checkout_id, amount=1.0),
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        row = self.status_of(checkout_id)
        self.assertEqual(row['payment_status'], 'unpaid',
                         'a 1.00 payment settled a 150.00 sale')
        note = self.fetch_one(
            "SELECT transaction_desc FROM mpesa_transactions WHERE checkout_request_id = %s",
            (checkout_id,),
        )['transaction_desc']
        self.assertIn('mismatch', (note or '').lower())

    def test_failed_callback_marks_failed(self):
        checkout_id = self.pending_transaction(150.0)
        response = self.client.post(
            '/api/mpesa/callback',
            json=self.callback_payload(checkout_id, result_code=1032),
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))

        row = self.status_of(checkout_id)
        self.assertEqual(row['status'], 'failed')
        self.assertEqual(row['payment_status'], 'unpaid')

    def test_unknown_checkout_is_acknowledged_without_writing_a_transaction(self):
        unknown = f'ws_CO_{uuid.uuid4().hex[:16]}'
        response = self.client.post(
            '/api/mpesa/callback',
            json=self.callback_payload(unknown),
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertIsNone(self.status_of(unknown))

    def test_callback_requires_the_secret_when_configured(self):
        checkout_id = self.pending_transaction(150.0)
        payload = self.callback_payload(checkout_id, amount=150.0)

        with patch.dict(os.environ, {'MPESA_CALLBACK_SECRET': 'shared-secret'}):
            without = self.client.post('/api/mpesa/callback', json=payload)
            self.assertEqual(without.status_code, 401, without.get_data(as_text=True))
            self.assertEqual(self.status_of(checkout_id)['status'], 'pending',
                             'an unauthenticated callback changed the transaction')

            wrong = self.client.post('/api/mpesa/callback?token=nope', json=payload)
            self.assertEqual(wrong.status_code, 401)

            right = self.client.post('/api/mpesa/callback?token=shared-secret', json=payload)
            self.assertEqual(right.status_code, 200, right.get_data(as_text=True))

        self.assertEqual(self.status_of(checkout_id)['status'], 'completed')

    def test_order_created_after_a_paid_callback_still_succeeds(self):
        """The callback can land before the sale is written; the sale must survive."""
        name = f'P8 Item {uuid.uuid4().hex[:6]}'
        created = self.client.post('/api/menu-items', json={
            'name': name, 'price': 100, 'category': 'Drinks',
        }).get_json()
        self.assertTrue(created.get('success'), created)
        self.menu_items.append(created['id'])

        checkout_id = self.pending_transaction(100.0)
        paid = self.client.post('/api/mpesa/callback', json=self.callback_payload(checkout_id, amount=100.0))
        self.assertEqual(paid.status_code, 200)

        response = self.client.post('/api/orders', json={
            'items': [{'id': created['id'], 'name': name, 'price': 100, 'quantity': 1}],
            'total': 0,
            'paymentMethod': 'M-Pesa',
            'table': 'takeout',
            'tip': 0,
            'checkout_request_id': checkout_id,
        }, headers={'X-Idempotency-Key': f'phase8-{uuid.uuid4()}'})
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        body = response.get_json()
        self.assertTrue(body.get('success'), body)
        self.orders.append(body['order_id'])

        linked = self.fetch_one(
            "SELECT sale_id FROM mpesa_transactions WHERE checkout_request_id = %s",
            (checkout_id,),
        )
        self.assertIsNotNone(linked['sale_id'], 'the payment was not linked to the sale')

    def test_malformed_callback_body_is_not_a_crash(self):
        response = self.client.post('/api/mpesa/callback', data='not json',
                                    content_type='application/json')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))


class MpesaServiceTest(unittest.TestCase):
    """Pure functions: no database, no network, so these always run."""

    def test_sandbox_and_production_use_different_hosts(self):
        self.assertEqual(get_api_base_url('sandbox'), 'https://sandbox.safaricom.co.ke')
        self.assertEqual(get_api_base_url('production'), 'https://api.safaricom.co.ke')
        self.assertEqual(get_api_base_url('anything-else'), 'https://sandbox.safaricom.co.ke',
                         'an unknown environment must not reach production')

    def test_stk_timestamp_uses_east_africa_time(self):
        from datetime import datetime, timezone
        fixed_utc = datetime(2026, 12, 17, 9, 3, 56, tzinfo=timezone.utc)
        self.assertEqual(mpesa_timestamp(fixed_utc), '20261217120356')
        self.assertRegex(mpesa_timestamp(), r'^\d{14}$')

    def test_transaction_desc_falls_back_when_business_name_is_empty(self):
        expected = f'Payment for {"Restaurant POS"[:13]}'
        self.assertEqual(transaction_description(''), expected)
        self.assertEqual(transaction_description(None), expected)
        self.assertEqual(transaction_description('  '), expected)
        self.assertEqual(transaction_description('Cafe'), 'Payment for Cafe')

    def test_stored_credentials_are_encrypted(self):
        encrypted = encrypt_value('consumer-secret-value')
        self.assertNotIn('consumer-secret-value', encrypted)
        self.assertEqual(decrypt_value(encrypted), 'consumer-secret-value')

    def test_plaintext_credentials_still_work(self):
        self.assertEqual(decrypt_value('legacy-plaintext'), 'legacy-plaintext')


if __name__ == '__main__':
    unittest.main()
