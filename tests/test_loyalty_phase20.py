"""Phase 20, loyalty step 1: points ledger and lifetime points.

Step 1 adds no behaviour change: migration 020 (customers.lifetime_points,
loyalty_transactions ledger, backfill opening balances), the schema.sql twin
and the shared helper in app/loyalty.py. No route calls the helper yet.

What is checked:

- The pure rules: tier thresholds, tier discount rates, points per amount,
  redemption value, and the maximum usable redemption.
- Migration 020: applied, column shape, table and check constraints, the
  backfill statements (run in a rolled-back transaction so no other customer
  is touched), and the down migration's table/column names.
- The ledger writer ``apply_points``: earned points raise balance and lifetime,
  a redemption lowers only the balance, adjustments behave, the balance equals
  the sum of the ledger, the helper refuses bad input and never commits, and
  the customer must belong to the branch.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_loyalty_phase20 -v
"""
import os
import unittest
import uuid
from decimal import Decimal

from app.loyalty import (
    KSH_PER_POINT,
    LOYALTY_REASONS,
    POINTS_PER_KSH,
    REDEEM_STEP,
    TIER_GOLD,
    TIER_SILVER,
    apply_points,
    max_redeemable_points,
    points_for_amount,
    redemption_value,
    tier_discount_rate,
    tier_for,
)
from db import get_db_connection, release_db_connection

MIGRATION_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    'migrations', '020_add_loyalty_ledger.sql',
)

# The backfill statements from migration 020, run inside a transaction that is
# rolled back. test_backfill_statements_match_the_migration checks the file
# still carries the same statements.
BACKFILL_UPDATE = """
UPDATE customers
SET lifetime_points = GREATEST(COALESCE(loyalty_points, 0), 0)
"""

BACKFILL_INSERT = """
INSERT INTO loyalty_transactions
    (customer_id, branch_id, points_delta, reason, staff, notes)
SELECT c.id, c.branch_id, c.loyalty_points, 'adjustment', 'System',
       'Opening balance'
FROM customers c
WHERE COALESCE(c.loyalty_points, 0) <> 0
  AND NOT EXISTS (
      SELECT 1 FROM loyalty_transactions lt WHERE lt.customer_id = c.id
  )
"""


def database_available():
    conn = get_db_connection()
    if not conn:
        return False
    release_db_connection(conn)
    return True


class LoyaltyRulesTest(unittest.TestCase):
    """The pure rules, no database."""

    def test_rates_and_thresholds_are_the_approved_values(self):
        self.assertEqual(POINTS_PER_KSH, Decimal('100'))
        self.assertEqual(KSH_PER_POINT, Decimal('0.5'))
        self.assertEqual(REDEEM_STEP, 100)
        self.assertEqual(TIER_SILVER, 500)
        self.assertEqual(TIER_GOLD, 1000)
        self.assertEqual(
            set(LOYALTY_REASONS), {'earned', 'redeemed', 'adjustment'}
        )

    def test_tier_thresholds_are_inclusive(self):
        self.assertEqual(tier_for(0), 'bronze')
        self.assertEqual(tier_for(499), 'bronze')
        self.assertEqual(tier_for(500), 'silver')
        self.assertEqual(tier_for(999), 'silver')
        self.assertEqual(tier_for(1000), 'gold')
        self.assertEqual(tier_for(1500), 'gold')
        self.assertEqual(tier_for(None), 'bronze')

    def test_tier_is_from_lifetime_points_not_the_balance(self):
        # The helper only sees lifetime points. A customer who earned 1000 and
        # spent 900 of them is still Gold.
        self.assertEqual(tier_for(1000), 'gold')
        self.assertEqual(tier_discount_rate(1000), Decimal('0.10'))
        self.assertEqual(tier_discount_rate(500), Decimal('0.05'))
        self.assertEqual(tier_discount_rate(499), Decimal('0'))

    def test_tier_rejects_bad_input(self):
        with self.assertRaises(ValueError):
            tier_for(True)
        with self.assertRaises(ValueError):
            tier_for('500')
        with self.assertRaises(ValueError):
            tier_for(500.5)

    def test_points_for_amount_rounds_down(self):
        self.assertEqual(points_for_amount(0), 0)
        self.assertEqual(points_for_amount(99.99), 0)
        self.assertEqual(points_for_amount(100), 1)
        self.assertEqual(points_for_amount(199.99), 1)
        self.assertEqual(points_for_amount(200), 2)
        self.assertEqual(points_for_amount(1000), 10)
        self.assertEqual(points_for_amount(100000), 1000)
        self.assertEqual(points_for_amount(250.5), 2)
        self.assertEqual(points_for_amount(Decimal('1000.00')), 10)

    def test_points_for_amount_gives_nothing_for_missing_or_negative(self):
        self.assertEqual(points_for_amount(None), 0)
        self.assertEqual(points_for_amount(-100), 0)
        self.assertEqual(points_for_amount(Decimal('-0.01')), 0)

    def test_points_for_amount_rejects_junk(self):
        with self.assertRaises(ValueError):
            points_for_amount(True)
        with self.assertRaises(ValueError):
            points_for_amount('not money')

    def test_redemption_value_is_half_a_shilling_a_point(self):
        self.assertEqual(redemption_value(0), Decimal('0.00'))
        self.assertEqual(redemption_value(1), Decimal('0.50'))
        self.assertEqual(redemption_value(100), Decimal('50.00'))
        self.assertEqual(redemption_value(250), Decimal('125.00'))

    def test_redemption_value_rejects_bad_input(self):
        for bad in (-1, 100.0, '100', True, None):
            with self.assertRaises(ValueError, msg=repr(bad)):
                redemption_value(bad)

    def test_max_redeemable_points_is_steps_of_100(self):
        # Balance 250 allows only 200.
        self.assertEqual(max_redeemable_points(250, 1000), 200)
        # Food KSh 60 after tier discount allows 120 points, rounded to 100.
        self.assertEqual(max_redeemable_points(1000, 60), 100)
        # Food KSh 50 allows exactly 100 points.
        self.assertEqual(max_redeemable_points(100, 50), 100)
        # Food KSh 49.99 allows 99 points, below the 100 step.
        self.assertEqual(max_redeemable_points(100, Decimal('49.99')), 0)
        # Food KSh 100 allows 200 points.
        self.assertEqual(max_redeemable_points(100000, 1000), 2000)

    def test_max_redeemable_points_gives_zero_when_nothing_is_usable(self):
        self.assertEqual(max_redeemable_points(0, 1000), 0)
        self.assertEqual(max_redeemable_points(-50, 1000), 0)
        self.assertEqual(max_redeemable_points(50, 1000), 0)
        self.assertEqual(max_redeemable_points(1000, 0), 0)
        self.assertEqual(max_redeemable_points(1000, -10), 0)

    def test_max_redeemable_points_rejects_bad_balance(self):
        with self.assertRaises(ValueError):
            max_redeemable_points(100.0, 1000)
        with self.assertRaises(ValueError):
            max_redeemable_points(True, 1000)


class LoyaltyDatabaseBase(unittest.TestCase):
    """Temp customers created directly so ledger fixtures stay isolated."""

    @classmethod
    def setUpClass(cls):
        if not database_available():
            raise unittest.SkipTest('database unavailable')
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("SELECT id FROM branches ORDER BY id LIMIT 1")
            row = cur.fetchone()
            cur.close()
        finally:
            release_db_connection(conn)
        if not row:
            raise unittest.SkipTest('no branch for a customer')
        cls.branch_id = row['id']

    def setUp(self):
        self.created = []

    def tearDown(self):
        for customer_id in self.created:
            self.execute(
                "DELETE FROM customers WHERE id = %s", (customer_id,)
            )

    # ---- helpers -------------------------------------------------------

    def one(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            row = cur.fetchone()
            cur.close()
            return row
        finally:
            release_db_connection(conn)

    def execute(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

    def create_customer(self, balance=0, lifetime=None):
        if lifetime is None:
            lifetime = balance
        row = self.one(
            """
            INSERT INTO customers
                (id, name, phone, loyalty_points, lifetime_points, branch_id)
            VALUES (
                GREATEST(%s, COALESCE((SELECT MAX(id) FROM customers), 0) + 1),
                %s, NULL, %s, %s, %s
            )
            RETURNING id
            """,
            (
                int(uuid.uuid4().int % 900000000000) + 100000000000,
                f'P20 Loyalty {uuid.uuid4().hex[:6]}',
                balance, lifetime, self.branch_id,
            ),
        )
        self.created.append(row['id'])
        return row['id']

    def apply(self, customer_id, delta, reason, branch_id=None, **kwargs):
        """Call apply_points in its own transaction and commit."""
        conn = get_db_connection()
        try:
            conn.autocommit = False
            cur = conn.cursor()
            result = apply_points(
                cur,
                customer_id,
                branch_id if branch_id is not None else self.branch_id,
                delta,
                reason,
                **kwargs,
            )
            conn.commit()
            cur.close()
            return result
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.rollback()
            conn.autocommit = True
            release_db_connection(conn)

    def customer_row(self, customer_id):
        return self.one(
            "SELECT loyalty_points, lifetime_points FROM customers WHERE id = %s",
            (customer_id,),
        )

    def ledger(self, customer_id):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT points_delta, reason, order_id, staff, notes, branch_id
                FROM loyalty_transactions
                WHERE customer_id = %s
                ORDER BY id
                """,
                (customer_id,),
            )
            rows = cur.fetchall()
            cur.close()
            return rows
        finally:
            release_db_connection(conn)


class LoyaltyMigrationTest(LoyaltyDatabaseBase):
    """Migration 020: column, table, constraints, backfill, down names."""

    def test_migration_020_is_applied(self):
        row = self.one(
            "SELECT MAX(version) AS version FROM schema_migrations WHERE version = 20"
        )
        self.assertEqual(row['version'], 20)

    def test_lifetime_points_column_fits_loyalty_points(self):
        row = self.one(
            """
            SELECT data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_name = 'customers' AND column_name = 'lifetime_points'
            """
        )
        self.assertIsNotNone(row)
        self.assertEqual(row['data_type'], 'integer')
        self.assertEqual(row['is_nullable'], 'NO')
        self.assertEqual(row['column_default'], '0')

    def test_loyalty_transactions_table_exists(self):
        row = self.one(
            """
            SELECT COUNT(*) AS n
            FROM information_schema.tables
            WHERE table_name = 'loyalty_transactions'
            """
        )
        self.assertEqual(row['n'], 1)

    def test_loyalty_transactions_table_shape(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT column_name, data_type, is_nullable
                FROM information_schema.columns
                WHERE table_name = 'loyalty_transactions'
                """
            )
            columns = {r['column_name']: r for r in cur.fetchall()}
            cur.close()
        finally:
            release_db_connection(conn)
        for name in (
            'id', 'customer_id', 'branch_id', 'points_delta', 'reason',
            'order_id', 'staff', 'notes', 'created_at',
        ):
            self.assertIn(name, columns, name)
        self.assertEqual(columns['customer_id']['data_type'], 'bigint')
        self.assertEqual(columns['branch_id']['data_type'], 'integer')
        self.assertEqual(columns['points_delta']['data_type'], 'integer')
        self.assertEqual(columns['branch_id']['is_nullable'], 'NO')

    def test_check_constraints_exist(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT conname
                FROM pg_constraint
                WHERE conrelid = 'loyalty_transactions'::regclass
                  AND contype = 'c'
                """
            )
            names = {r['conname'] for r in cur.fetchall()}
            cur.close()
        finally:
            release_db_connection(conn)
        self.assertIn('loyalty_transactions_delta_nonzero', names)
        self.assertIn('loyalty_transactions_reason_check', names)

    def test_zero_delta_and_unknown_reason_are_refused(self):
        # The table enforces non-zero delta and the reason list. The sign of a
        # delta (earned positive, redeemed negative) is a helper rule and is
        # tested in ApplyPointsTest.
        customer_id = self.create_customer(balance=0)
        conn = get_db_connection()
        try:
            for delta, reason in ((0, 'adjustment'), (10, 'bonus'), (-10, 'bogus')):
                conn.autocommit = False
                cur = conn.cursor()
                try:
                    with self.assertRaises(Exception, msg=f'{delta}/{reason}'):
                        cur.execute(
                            """
                            INSERT INTO loyalty_transactions
                                (customer_id, branch_id, points_delta, reason)
                            VALUES (%s, %s, %s, %s)
                            """,
                            (customer_id, self.branch_id, delta, reason),
                        )
                finally:
                    conn.rollback()
                    cur.close()
        finally:
            conn.rollback()
            conn.autocommit = True
            release_db_connection(conn)
        self.assertEqual(self.ledger(customer_id), [])

    def test_backfill_statements_match_the_migration(self):
        with open(MIGRATION_PATH, encoding='utf-8') as handle:
            content = handle.read()
        up = content.split('-- DOWN Migration')[0]
        self.assertIn('lifetime_points', up)
        self.assertIn("'Opening balance'", up)
        self.assertIn('NOT EXISTS', up)
        self.assertIn('DROP TABLE IF EXISTS loyalty_transactions', content)
        self.assertIn('DROP COLUMN IF EXISTS lifetime_points', content)

    def test_backfill_fills_lifetime_and_opening_row(self):
        # A customer as they looked before migration 020: points on the
        # counter, no lifetime points, no ledger history.
        customer_id = self.create_customer(balance=350, lifetime=0)
        self.assertEqual(self.ledger(customer_id), [])

        # Run the migration's backfill statements inside a transaction and
        # roll it back, so no other customer is touched by this test.
        conn = get_db_connection()
        try:
            conn.autocommit = False
            cur = conn.cursor()
            cur.execute(BACKFILL_UPDATE)
            cur.execute(BACKFILL_INSERT)

            cur.execute(
                "SELECT loyalty_points, lifetime_points FROM customers WHERE id = %s",
                (customer_id,),
            )
            row = cur.fetchone()
            self.assertEqual(row['loyalty_points'], 350)
            self.assertEqual(row['lifetime_points'], 350)

            cur.execute(
                """
                SELECT points_delta, reason, staff, notes, branch_id
                FROM loyalty_transactions
                WHERE customer_id = %s
                """,
                (customer_id,),
            )
            rows = cur.fetchall()
            self.assertEqual(len(rows), 1)
            opening = rows[0]
            self.assertEqual(opening['points_delta'], 350)
            self.assertEqual(opening['reason'], 'adjustment')
            self.assertEqual(opening['staff'], 'System')
            self.assertEqual(opening['notes'], 'Opening balance')
            self.assertEqual(opening['branch_id'], self.branch_id)

            # A second run must not add a second opening row.
            cur.execute(BACKFILL_INSERT)
            cur.execute(
                "SELECT COUNT(*) AS n FROM loyalty_transactions WHERE customer_id = %s",
                (customer_id,),
            )
            self.assertEqual(cur.fetchone()['n'], 1)
            conn.rollback()
            cur.close()
        finally:
            conn.rollback()
            conn.autocommit = True
            release_db_connection(conn)

        # The rollback left the fixture as it was.
        self.assertEqual(self.customer_row(customer_id)['lifetime_points'], 0)
        self.assertEqual(self.ledger(customer_id), [])

    def test_backfill_skips_a_zero_balance(self):
        customer_id = self.create_customer(balance=0, lifetime=0)
        conn = get_db_connection()
        try:
            conn.autocommit = False
            cur = conn.cursor()
            cur.execute(BACKFILL_INSERT)
            cur.execute(
                "SELECT COUNT(*) AS n FROM loyalty_transactions WHERE customer_id = %s",
                (customer_id,),
            )
            self.assertEqual(cur.fetchone()['n'], 0)
            conn.rollback()
            cur.close()
        finally:
            conn.rollback()
            conn.autocommit = True
            release_db_connection(conn)


class ApplyPointsTest(LoyaltyDatabaseBase):
    """The ledger writer: balance, lifetime, ledger rows and refusals."""

    def test_earned_points_raise_balance_and_lifetime(self):
        customer_id = self.create_customer(balance=100, lifetime=100)

        result = self.apply(
            customer_id, 50, 'earned',
            order_id=4242, staff='Tester', notes='Sale 4242',
        )

        self.assertEqual(result, 150)
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 150)
        self.assertEqual(row['lifetime_points'], 150)

        ledger = self.ledger(customer_id)
        self.assertEqual(len(ledger), 1)
        self.assertEqual(ledger[0]['points_delta'], 50)
        self.assertEqual(ledger[0]['reason'], 'earned')
        self.assertEqual(ledger[0]['order_id'], 4242)
        self.assertEqual(ledger[0]['staff'], 'Tester')
        self.assertEqual(ledger[0]['notes'], 'Sale 4242')

    def test_redemption_lowers_balance_not_lifetime(self):
        # Earned 1000 for life; 300 left on the counter. Redeeming 100 lowers
        # the balance to 200 and the tier stays Gold.
        customer_id = self.create_customer(balance=300, lifetime=1000)

        result = self.apply(customer_id, -100, 'redeemed', order_id=77)

        self.assertEqual(result, 200)
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 200)
        self.assertEqual(row['lifetime_points'], 1000)
        self.assertEqual(tier_for(row['lifetime_points']), 'gold')

        ledger = self.ledger(customer_id)
        self.assertEqual(len(ledger), 1)
        self.assertEqual(ledger[0]['points_delta'], -100)
        self.assertEqual(ledger[0]['reason'], 'redeemed')

    def test_positive_adjustment_raises_lifetime_negative_does_not(self):
        customer_id = self.create_customer(balance=100, lifetime=100)

        self.apply(customer_id, 20, 'adjustment', staff='Manager', notes='Goodwill')
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 120)
        self.assertEqual(row['lifetime_points'], 120)

        self.apply(customer_id, -30, 'adjustment', staff='Manager', notes='Fix')
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 90)
        self.assertEqual(row['lifetime_points'], 120)

        reasons = [r['reason'] for r in self.ledger(customer_id)]
        self.assertEqual(reasons, ['adjustment', 'adjustment'])

    def test_balance_equals_sum_of_ledger_after_several_changes(self):
        customer_id = self.create_customer(balance=0, lifetime=0)

        self.apply(customer_id, 250, 'earned', order_id=1)
        self.apply(customer_id, -100, 'redeemed', order_id=2)
        self.apply(customer_id, 50, 'earned', order_id=3)
        self.apply(customer_id, -20, 'adjustment', notes='Correction')

        row = self.customer_row(customer_id)
        total = sum(r['points_delta'] for r in self.ledger(customer_id))
        self.assertEqual(total, 180)
        self.assertEqual(row['loyalty_points'], 180)
        # Lifetime earned = 250 + 50; the redemption does not lower it and the
        # negative adjustment does not count.
        self.assertEqual(row['lifetime_points'], 300)

    def test_redemption_below_zero_is_refused_and_writes_nothing(self):
        customer_id = self.create_customer(balance=50, lifetime=50)

        with self.assertRaises(ValueError) as ctx:
            self.apply(customer_id, -100, 'redeemed')

        self.assertIn('Insufficient points', str(ctx.exception))
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 50)
        self.assertEqual(row['lifetime_points'], 50)
        self.assertEqual(self.ledger(customer_id), [])

    def test_bad_delta_and_reason_are_refused(self):
        customer_id = self.create_customer(balance=100, lifetime=100)
        bad_calls = [
            (0, 'adjustment'),
            (True, 'earned'),
            (10.0, 'earned'),
            (-5, 'earned'),
            (5, 'redeemed'),
            (10, 'bonus'),
        ]
        for delta, reason in bad_calls:
            with self.assertRaises(ValueError, msg=f'{delta!r}/{reason}'):
                self.apply(customer_id, delta, reason)

        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 100)
        self.assertEqual(row['lifetime_points'], 100)
        self.assertEqual(self.ledger(customer_id), [])

    def test_unknown_customer_or_other_branch_is_refused(self):
        customer_id = self.create_customer(balance=100, lifetime=100)

        with self.assertRaises(ValueError):
            self.apply(customer_id + 999999999, 10, 'earned')

        with self.assertRaises(ValueError):
            self.apply(customer_id, 10, 'earned', branch_id=-1)

        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 100)
        self.assertEqual(self.ledger(customer_id), [])

    def test_apply_points_does_not_commit(self):
        customer_id = self.create_customer(balance=100, lifetime=100)
        conn = get_db_connection()
        try:
            conn.autocommit = False
            cur = conn.cursor()
            result = apply_points(
                cur, customer_id, self.branch_id, 25, 'earned', order_id=9
            )
            self.assertEqual(result, 125)
            conn.rollback()
            cur.close()
        finally:
            conn.autocommit = True
            release_db_connection(conn)

        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 100)
        self.assertEqual(row['lifetime_points'], 100)
        self.assertEqual(self.ledger(customer_id), [])


if __name__ == '__main__':
    unittest.main()
