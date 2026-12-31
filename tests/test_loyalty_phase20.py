"""Phase 20, loyalty steps 1 and 2.

Step 1 adds no behaviour change: migration 020 (customers.lifetime_points,
loyalty_transactions ledger, backfill opening balances), the schema.sql twin
and the shared helper in app/loyalty.py.

Step 2 fixes the sale path: the order transaction uses the helper, validates
redemption (400, never clamps), earns on the food amount after both discounts,
and applies both the redemption and the earned points in the same sale.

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
- The sale path (needs POS_SMOKE_PIN): a redeem sale applies both the
  redemption and the earned points, a bad redemption is refused with 400 and
  no sale, tier is from lifetime points and survives a redemption, no customer
  writes no ledger row, and a replay books the points once.

    POS_SMOKE_PIN=123456 python -m unittest tests.test_loyalty_phase20 -v
"""
import os
import unittest
import uuid
from datetime import datetime
from decimal import Decimal

from app import create_app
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
from tests.support import purge_test_sales

PIN = os.environ.get('POS_SMOKE_PIN')

MIGRATION_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    'migrations', '020_add_loyalty_ledger.sql',
)

MIGRATION_021_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    'migrations', '021_add_loyalty_sign_check.sql',
)

SCHEMA_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    'schema.sql',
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

    def test_migration_021_is_applied(self):
        row = self.one(
            "SELECT MAX(version) AS version FROM schema_migrations WHERE version = 21"
        )
        self.assertEqual(row['version'], 21)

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
        self.assertIn('loyalty_transactions_sign_check', names)

    def test_sign_check_is_defined_on_the_table(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT pg_get_constraintdef(oid) AS definition
                FROM pg_constraint
                WHERE conrelid = 'loyalty_transactions'::regclass
                  AND conname = 'loyalty_transactions_sign_check'
                """
            )
            row = cur.fetchone()
            cur.close()
        finally:
            release_db_connection(conn)
        self.assertIsNotNone(row, 'loyalty_transactions_sign_check is missing')
        definition = row['definition']
        self.assertIn("earned", definition)
        self.assertIn("redeemed", definition)
        self.assertIn("adjustment", definition)

    def test_sign_check_rejects_negative_earned_and_positive_redeemed(self):
        # The table itself, not only apply_points, refuses a wrong sign.
        customer_id = self.create_customer(balance=0)
        conn = get_db_connection()
        try:
            for delta, reason in ((-10, 'earned'), (10, 'redeemed')):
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

            # The allowed signs for each reason are accepted (rolled back).
            conn.autocommit = False
            cur = conn.cursor()
            try:
                for delta, reason in (
                    (10, 'earned'), (-10, 'redeemed'),
                    (10, 'adjustment'), (-10, 'adjustment'),
                ):
                    cur.execute(
                        """
                        INSERT INTO loyalty_transactions
                            (customer_id, branch_id, points_delta, reason)
                        VALUES (%s, %s, %s, %s)
                        """,
                        (customer_id, self.branch_id, delta, reason),
                    )
                conn.rollback()
                cur.close()
            except Exception:
                conn.rollback()
                cur.close()
                raise
        finally:
            conn.rollback()
            conn.autocommit = True
            release_db_connection(conn)
        self.assertEqual(self.ledger(customer_id), [])

    def test_migration_021_and_schema_twin_carry_the_sign_check(self):
        with open(MIGRATION_021_PATH, encoding='utf-8') as handle:
            migration = handle.read()
        with open(SCHEMA_PATH, encoding='utf-8') as handle:
            schema = handle.read()
        for content in (migration, schema):
            self.assertIn('loyalty_transactions_sign_check', content)
            self.assertIn("reason = 'earned' AND points_delta > 0", content)
            self.assertIn("reason = 'redeemed' AND points_delta < 0", content)
            self.assertIn("reason = 'adjustment' AND points_delta <> 0", content)
        self.assertIn('DROP CONSTRAINT IF EXISTS loyalty_transactions_sign_check', migration)

    def test_zero_delta_and_unknown_reason_are_refused(self):
        # The table enforces non-zero delta and the reason list. The sign rule
        # (earned positive, redeemed negative) also lives on the table now; it
        # is checked in test_sign_check_rejects_negative_earned_and_positive_redeemed.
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


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the loyalty sale-path tests')
class LoyaltyOrderSaleTest(unittest.TestCase):
    """Step 2: the order transaction validates, redeems and earns."""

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
            cls.staff_name = session.get('user_name')

        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                "SELECT tax_rate FROM restaurant_info WHERE branch_id = %s",
                (cls.branch_id,),
            )
            row = cur.fetchone()
            cur.close()
        finally:
            release_db_connection(conn)
        cls.tax_rate = float(row['tax_rate']) if row else 16.0

        # Two items: one with a taxable amount of KSh 1000, one of KSh 100.
        cls.items = {}
        cls.created_items = []
        for label, taxable in (('big', 1000.0), ('small', 100.0)):
            price = round(taxable * (100 + cls.tax_rate) / 100, 2)
            payload = {
                'name': f'L20 Test Item {label} {uuid.uuid4().hex[:6]}',
                'price': price,
                'category': 'Mains',
            }
            created = cls.client.post('/api/menu-items', json=payload)
            body = created.get_json() or {}
            if not body.get('success'):
                raise unittest.SkipTest(f'cannot create a test menu item: {body}')
            cls.created_items.append(body['id'])
            cls.items[label] = {'id': body['id'], 'name': payload['name'], 'price': price}

    @classmethod
    def tearDownClass(cls):
        for item_id in getattr(cls, 'created_items', []):
            cls.client.delete(f'/api/menu-items/{item_id}')
        purge_test_sales(['L20 Test Item'])

    def setUp(self):
        self.created_customers = []
        self.order_numbers = []

    def tearDown(self):
        self.db_execute(
            "DELETE FROM daily_sales WHERE items::text LIKE %s",
            ('%L20 Test Item%',),
        )
        self.db_execute(
            "DELETE FROM kitchen_orders WHERE items::text LIKE %s",
            ('%L20 Test Item%',),
        )
        for customer_id in self.created_customers:
            self.db_execute("DELETE FROM customers WHERE id = %s", (customer_id,))

    # ---- helpers -------------------------------------------------------

    def db_execute(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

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

    def create_customer(self, balance, lifetime=None):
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
                f'L20 Sale Customer {uuid.uuid4().hex[:6]}',
                balance, lifetime, self.branch_id,
            ),
        )
        self.created_customers.append(row['id'])
        return row['id']

    def expected_numbers(self, price, lifetime, points_used):
        """The server money formula for an order of one item at ``price``."""
        vat_fraction = self.tax_rate / (100 + self.tax_rate)
        vat_amount = round(price * vat_fraction, 2)
        taxable = round(price - vat_amount, 2)
        rate = float(tier_discount_rate(lifetime))
        loyalty_discount = round(taxable * rate, 2)
        after_loyalty = round(taxable - loyalty_discount, 2)
        points_discount = (
            float(redemption_value(points_used)) if points_used else 0
        )
        payable_food = round(after_loyalty - points_discount, 2)
        earned = points_for_amount(payable_food)
        total = round(payable_food + vat_amount, 2)
        return {
            'taxable': taxable,
            'loyalty_discount': loyalty_discount,
            'after_loyalty': after_loyalty,
            'points_discount': points_discount,
            'payable_food': payable_food,
            'earned': earned,
            'total': total,
        }

    def place(self, item, customer_id=None, points_used=0, key=None):
        payload = {
            'items': [{
                'id': item['id'],
                'name': item['name'],
                'price': item['price'],
                'quantity': 1,
            }],
            'total': 0,
            'paymentMethod': 'Cash',
            'table': 'takeout',
            'tip': 0,
        }
        if customer_id is not None:
            payload['customer'] = {
                'id': customer_id,
                'name': 'L20 Sale Customer',
                'pointsUsed': points_used,
            }
        response = self.client.post(
            '/api/orders',
            json=payload,
            headers={'X-Idempotency-Key': key or f'l20-{uuid.uuid4()}'},
        )
        body = response.get_json()
        if body.get('success'):
            self.order_numbers.append(body['order_id'])
        return response, body

    def sale(self, order_number):
        return self.one(
            "SELECT * FROM daily_sales WHERE order_number = %s", (order_number,)
        )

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
                SELECT points_delta, reason, order_id, staff, branch_id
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

    # ---- cases ---------------------------------------------------------

    def test_redeem_and_earn_both_apply_in_one_sale(self):
        item = self.items['big']
        customer_id = self.create_customer(balance=1000, lifetime=1000)
        expected = self.expected_numbers(item['price'], 1000, 100)

        response, body = self.place(item, customer_id, points_used=100)
        self.assertEqual(response.status_code, 200, body)
        self.assertTrue(body.get('success'), body)

        sale = self.sale(body['order_id'])
        self.assertIsNotNone(sale)
        # Tier is Gold (lifetime 1000): 10% off the food amount.
        self.assertAlmostEqual(float(sale['loyalty_discount']), expected['loyalty_discount'], places=2)
        self.assertEqual(int(sale['points_redeemed']), 100)
        self.assertEqual(int(sale['points_earned']), expected['earned'])
        self.assertAlmostEqual(float(sale['total']), expected['total'], places=2, delta=0.01)

        # Both ledger rows were written with the sale id and the staff name.
        rows = self.ledger(customer_id)
        self.assertEqual([row['reason'] for row in rows], ['redeemed', 'earned'])
        self.assertEqual([row['points_delta'] for row in rows],
                         [-100, expected['earned']])
        for row in rows:
            self.assertEqual(row['order_id'], sale['id'])
            self.assertEqual(row['staff'], self.staff_name)
            self.assertEqual(row['branch_id'], self.branch_id)

        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 1000 - 100 + expected['earned'])
        self.assertEqual(row['lifetime_points'], 1000 + expected['earned'])

        self.assertEqual(body.get('loyalty'), {
            'earned': expected['earned'],
            'redeemed': 100,
            'balance': 1000 - 100 + expected['earned'],
            'tier': 'gold',
        })

    def test_bad_redemption_is_refused_with_400_and_no_sale(self):
        item = self.items['big']
        customer_id = self.create_customer(balance=1000, lifetime=1000)
        before_sales = self.one(
            "SELECT COUNT(*) AS n FROM daily_sales WHERE customer_id = %s",
            (customer_id,),
        )['n']

        cases = [
            (150, 'multiple of 100'),
            (50, 'multiple of 100'),
            (-100, 'cannot be negative'),
            (12.5, 'whole number'),
            ('100', 'whole number'),
        ]
        for points_used, message in cases:
            with self.subTest(points_used=points_used):
                response, body = self.place(item, customer_id, points_used=points_used)
                self.assertEqual(response.status_code, 400, body)
                self.assertFalse(body.get('success'), body)
                self.assertIn(message, body.get('error', ''))

        after_sales = self.one(
            "SELECT COUNT(*) AS n FROM daily_sales WHERE customer_id = %s",
            (customer_id,),
        )['n']
        self.assertEqual(after_sales, before_sales, 'a refused redemption still made a sale')
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 1000)
        self.assertEqual(row['lifetime_points'], 1000)
        self.assertEqual(self.ledger(customer_id), [])

    def test_redemption_over_balance_is_refused_with_400(self):
        item = self.items['big']
        customer_id = self.create_customer(balance=200, lifetime=200)

        response, body = self.place(item, customer_id, points_used=300)
        self.assertEqual(response.status_code, 400, body)
        self.assertIn('Insufficient points. You have 200 points', body.get('error', ''))

        self.assertEqual(
            self.one(
                "SELECT COUNT(*) AS n FROM daily_sales WHERE customer_id = %s",
                (customer_id,),
            )['n'],
            0,
        )
        self.assertEqual(self.ledger(customer_id), [])

    def test_redemption_over_food_amount_is_refused_with_400(self):
        # Gold tier on a KSh 100 food item: 10% off leaves KSh 90; 200 points
        # are worth KSh 100, more than the food amount. It must be refused, not
        # clamped.
        item = self.items['small']
        customer_id = self.create_customer(balance=1000, lifetime=1000)

        response, body = self.place(item, customer_id, points_used=200)
        self.assertEqual(response.status_code, 400, body)
        self.assertIn('exceed the food amount', body.get('error', ''))

        self.assertEqual(
            self.one(
                "SELECT COUNT(*) AS n FROM daily_sales WHERE customer_id = %s",
                (customer_id,),
            )['n'],
            0,
        )
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 1000)
        self.assertEqual(self.ledger(customer_id), [])

    def test_tier_from_lifetime_points_survives_redemption(self):
        item = self.items['big']
        customer_id = self.create_customer(balance=1000, lifetime=1000)
        first = self.expected_numbers(item['price'], 1000, 500)

        response, body = self.place(item, customer_id, points_used=500)
        self.assertEqual(response.status_code, 200, body)
        self.assertTrue(body.get('success'), body)
        sale = self.sale(body['order_id'])
        self.assertAlmostEqual(float(sale['loyalty_discount']), first['loyalty_discount'], places=2)

        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 1000 - 500 + first['earned'])
        self.assertEqual(row['lifetime_points'], 1000 + first['earned'])

        # The balance dropped, the tier did not: the next sale still gets Gold.
        second = self.expected_numbers(item['price'], row['lifetime_points'], 0)
        response, body = self.place(item, customer_id)
        self.assertEqual(response.status_code, 200, body)
        self.assertTrue(body.get('success'), body)
        second_sale = self.sale(body['order_id'])
        self.assertAlmostEqual(
            float(second_sale['loyalty_discount']), second['loyalty_discount'], places=2
        )
        self.assertEqual(body['loyalty']['tier'], 'gold')

    def test_order_without_customer_writes_no_ledger_row(self):
        item = self.items['big']
        before = self.one("SELECT COUNT(*) AS n FROM loyalty_transactions")['n']

        response, body = self.place(item)
        self.assertEqual(response.status_code, 200, body)
        self.assertTrue(body.get('success'), body)
        self.assertNotIn('loyalty', body)

        sale = self.sale(body['order_id'])
        self.assertEqual(int(sale['points_earned']), 0)
        self.assertEqual(int(sale['points_redeemed']), 0)
        after = self.one("SELECT COUNT(*) AS n FROM loyalty_transactions")['n']
        self.assertEqual(after, before, 'a sale without a customer wrote a ledger row')

    def test_replay_books_the_points_once(self):
        item = self.items['big']
        customer_id = self.create_customer(balance=1000, lifetime=1000)
        expected = self.expected_numbers(item['price'], 1000, 100)
        key = f'l20-replay-{uuid.uuid4()}'

        first_response, first = self.place(item, customer_id, points_used=100, key=key)
        self.assertEqual(first_response.status_code, 200, first)
        self.assertTrue(first.get('success'), first)

        replay_response, replay = self.place(item, customer_id, points_used=100, key=key)
        self.assertEqual(replay_response.status_code, 200, replay)
        self.assertTrue(replay.get('success'))
        self.assertTrue(replay.get('idempotent'))
        self.assertEqual(replay.get('order_id'), first.get('order_id'))
        self.assertNotIn('loyalty', replay)

        rows = self.ledger(customer_id)
        self.assertEqual(len(rows), 2, rows)
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 1000 - 100 + expected['earned'])
        self.assertEqual(row['lifetime_points'], 1000 + expected['earned'])


@unittest.skipUnless(PIN, 'set POS_SMOKE_PIN to run the loyalty route tests')
class LoyaltyRoutesTest(unittest.TestCase):
    """Step 3: side doors closed, loyalty statement, adjust and preferences."""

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
            cls.staff_name = session.get('user_name')

    def setUp(self):
        self.created = []

    def tearDown(self):
        for customer_id in self.created:
            self.db_execute(
                "DELETE FROM daily_sales WHERE customer_id = %s", (customer_id,)
            )
            self.db_execute("DELETE FROM customers WHERE id = %s", (customer_id,))

    # ---- helpers -------------------------------------------------------

    def db_execute(self, sql, params=()):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)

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
                f'L20 Route Customer {uuid.uuid4().hex[:6]}',
                balance, lifetime, self.branch_id,
            ),
        )
        self.created.append(row['id'])
        return row['id']

    def client_with(self, permissions=None, branch_id=None, role='staff'):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session['user_id'] = 424243
            session['user_name'] = 'loyalty-route-tester'
            session['user_role'] = role
            session['permissions_granular'] = permissions or {}
            session['branch_id'] = (
                self.branch_id if branch_id is None else branch_id
            )
        return client

    def customer_row(self, customer_id):
        return self.one(
            """
            SELECT loyalty_points, lifetime_points, name, phone, email, birthday
            FROM customers WHERE id = %s
            """,
            (customer_id,),
        )

    def ledger(self, customer_id):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT points_delta, reason, staff, notes
                FROM loyalty_transactions
                WHERE customer_id = %s ORDER BY id
                """,
                (customer_id,),
            )
            rows = cur.fetchall()
            cur.close()
            return rows
        finally:
            release_db_connection(conn)

    # ---- PUT /api/customers/<id> --------------------------------------

    def test_put_refuses_the_three_counters(self):
        customer_id = self.create_customer(balance=120, lifetime=120)
        for field in (
            'loyaltyPoints', 'loyalty_points',
            'totalSpent', 'total_spent',
            'visitCount', 'visit_count',
        ):
            with self.subTest(field=field):
                response = self.client.put(
                    f'/api/customers/{customer_id}',
                    json={field: 999, 'name': 'Should Not Save'},
                )
                self.assertEqual(
                    response.status_code, 400,
                    response.get_data(as_text=True),
                )
                self.assertIn('cannot be edited', response.get_json()['error'])
        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 120)
        self.assertEqual(row['lifetime_points'], 120)
        self.assertTrue(row['name'].startswith('L20 Route Customer'))

    def test_put_still_edits_the_profile_fields(self):
        customer_id = self.create_customer(balance=0)
        response = self.client.put(
            f'/api/customers/{customer_id}',
            json={
                'name': 'Renamed Customer',
                'email': 'renamed@example.com',
                'birthday': '1990-05-04',
            },
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        row = self.customer_row(customer_id)
        self.assertEqual(row['name'], 'Renamed Customer')
        self.assertEqual(row['email'], 'renamed@example.com')
        self.assertEqual(str(row['birthday']), '1990-05-04')

    # ---- removed redemption path --------------------------------------

    def test_redeem_points_route_is_gone(self):
        customer_id = self.create_customer(balance=500)
        response = self.client.post(
            f'/api/customers/{customer_id}/redeem-points',
            json={'points': 100},
        )
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))
        self.assertEqual(self.customer_row(customer_id)['loyalty_points'], 500)
        self.assertEqual(self.ledger(customer_id), [])

    # ---- GET /api/customers -------------------------------------------

    def test_customer_list_carries_lifetime_points_and_tier(self):
        customer_id = self.create_customer(balance=100, lifetime=600)
        response = self.client.get('/api/customers')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        customers = response.get_json()['customers']
        match = next(c for c in customers if c['id'] == customer_id)
        self.assertEqual(match['lifetime_points'], 600)
        self.assertEqual(match['tier'], 'silver')

    def test_customer_analytics_tier_comes_from_lifetime_points(self):
        customer_id = self.create_customer(balance=100, lifetime=1200)
        response = self.client.get('/api/customers/analytics')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        analytics = response.get_json()['analytics']
        match = next(
            c for c in analytics['customers'] if c['id'] == customer_id
        )
        self.assertEqual(match['tier'], 'Gold')
        self.assertEqual(match['lifetime_points'], 1200)
        self.assertEqual(match['loyalty_points'], 100)

    # ---- GET .../loyalty ----------------------------------------------

    def test_loyalty_statement_returns_tier_gap_and_ledger(self):
        customer_id = self.create_customer(balance=250, lifetime=600)
        adjusted = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': 50, 'notes': 'Goodwill'},
        )
        self.assertEqual(adjusted.status_code, 200, adjusted.get_data(as_text=True))

        response = self.client.get(f'/api/customers/{customer_id}/loyalty')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        body = response.get_json()
        self.assertEqual(body['balance'], 300)
        self.assertEqual(body['lifetime_points'], 650)
        self.assertEqual(body['tier'], 'silver')
        self.assertEqual(body['next_tier'], 'gold')
        self.assertEqual(body['points_to_next_tier'], 350)
        self.assertEqual(len(body['transactions']), 1)
        row = body['transactions'][0]
        self.assertEqual(row['delta'], 50)
        self.assertEqual(row['reason'], 'adjustment')
        self.assertEqual(row['notes'], 'Goodwill')
        self.assertEqual(row['staff'], self.staff_name)
        self.assertIn('date', row)

    def test_loyalty_statement_gap_for_bronze_and_gold(self):
        bronze = self.create_customer(balance=0, lifetime=400)
        body = self.client.get(f'/api/customers/{bronze}/loyalty').get_json()
        self.assertEqual(body['tier'], 'bronze')
        self.assertEqual(body['next_tier'], 'silver')
        self.assertEqual(body['points_to_next_tier'], 100)

        gold = self.create_customer(balance=0, lifetime=1200)
        body = self.client.get(f'/api/customers/{gold}/loyalty').get_json()
        self.assertEqual(body['tier'], 'gold')
        self.assertIsNone(body['next_tier'])
        self.assertEqual(body['points_to_next_tier'], 0)

    def test_loyalty_statement_returns_last_50_rows(self):
        customer_id = self.create_customer(balance=55, lifetime=55)
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO loyalty_transactions
                    (customer_id, branch_id, points_delta, reason, staff, notes)
                SELECT %s, %s, 1, 'adjustment', 'Tester', 'row ' || n
                FROM generate_series(1, 55) AS n
                """,
                (customer_id, self.branch_id),
            )
            conn.commit()
            cur.close()
        finally:
            release_db_connection(conn)
        body = self.client.get(f'/api/customers/{customer_id}/loyalty').get_json()
        self.assertEqual(len(body['transactions']), 50)

    def test_loyalty_statement_permission_and_branch_scope(self):
        customer_id = self.create_customer(balance=10)
        url = f'/api/customers/{customer_id}/loyalty'

        denied = self.client_with({}).get(url)
        self.assertEqual(denied.status_code, 403, denied.get_data(as_text=True))

        allowed = self.client_with({'customers.view': True}).get(url)
        self.assertEqual(allowed.status_code, 200, allowed.get_data(as_text=True))

        other_branch = self.client_with(
            {'customers.view': True}, branch_id=1,
        ).get(url)
        self.assertEqual(other_branch.status_code, 404, other_branch.get_data(as_text=True))

    # ---- POST .../points-adjust ---------------------------------------

    def test_points_adjust_needs_manage_points(self):
        customer_id = self.create_customer(balance=10)
        url = f'/api/customers/{customer_id}/points-adjust'
        denied = self.client_with({'customers.view': True}).post(
            url, json={'points': 10, 'notes': 'test'},
        )
        self.assertEqual(denied.status_code, 403, denied.get_data(as_text=True))
        self.assertEqual(self.customer_row(customer_id)['loyalty_points'], 10)
        self.assertEqual(self.ledger(customer_id), [])

        allowed = self.client_with({'customers.manage_points': True}).post(
            url, json={'points': 10, 'notes': 'test'},
        )
        self.assertEqual(allowed.status_code, 200, allowed.get_data(as_text=True))
        self.assertEqual(self.customer_row(customer_id)['loyalty_points'], 20)

    def test_points_adjust_positive_raises_lifetime_and_ledger_matches(self):
        customer_id = self.create_customer(balance=100, lifetime=100)
        response = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': 50, 'notes': 'Goodwill gesture'},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        body = response.get_json()
        self.assertEqual(body['balance'], 150)
        self.assertEqual(body['lifetime_points'], 150)
        self.assertEqual(body['tier'], 'bronze')

        ledger = self.ledger(customer_id)
        self.assertEqual(len(ledger), 1)
        self.assertEqual(ledger[0]['points_delta'], 50)
        self.assertEqual(ledger[0]['reason'], 'adjustment')
        self.assertEqual(ledger[0]['notes'], 'Goodwill gesture')
        self.assertEqual(ledger[0]['staff'], self.staff_name)

    def test_points_adjust_ledger_sum_equals_balance(self):
        customer_id = self.create_customer(balance=0, lifetime=0)
        first = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': 100, 'notes': 'Bonus'},
        )
        second = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': -40, 'notes': 'Correction'},
        )
        self.assertEqual(first.status_code, 200, first.get_data(as_text=True))
        self.assertEqual(second.status_code, 200, second.get_data(as_text=True))

        row = self.customer_row(customer_id)
        self.assertEqual(row['loyalty_points'], 60)
        self.assertEqual(row['lifetime_points'], 100)
        total = sum(r['points_delta'] for r in self.ledger(customer_id))
        self.assertEqual(total, row['loyalty_points'])

    def test_points_adjust_over_negative_is_refused(self):
        customer_id = self.create_customer(balance=30, lifetime=30)
        response = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': -31, 'notes': 'Too much'},
        )
        self.assertEqual(response.status_code, 400, response.get_data(as_text=True))
        self.assertIn('Insufficient points', response.get_json()['error'])
        self.assertEqual(self.customer_row(customer_id)['loyalty_points'], 30)
        self.assertEqual(self.ledger(customer_id), [])

    def test_points_adjust_validates_points_and_note(self):
        customer_id = self.create_customer(balance=10)
        url = f'/api/customers/{customer_id}/points-adjust'
        bad_payloads = [
            {'points': 0, 'notes': 'zero'},
            {'points': True, 'notes': 'bool'},
            {'points': 1.5, 'notes': 'float'},
            {'points': '10', 'notes': 'text'},
            {'points': 10},
            {'points': 10, 'notes': ''},
            {'points': 10, 'notes': '   '},
        ]
        for payload in bad_payloads:
            with self.subTest(payload=payload):
                response = self.client.post(url, json=payload)
                self.assertEqual(
                    response.status_code, 400,
                    response.get_data(as_text=True),
                )
        self.assertEqual(self.customer_row(customer_id)['loyalty_points'], 10)
        self.assertEqual(self.ledger(customer_id), [])

    def test_points_adjust_is_branch_scoped(self):
        customer_id = self.create_customer(balance=10)
        other_branch = self.client_with(
            {'customers.manage_points': True}, branch_id=1,
        )
        response = other_branch.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': 5, 'notes': 'Other branch'},
        )
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))
        self.assertEqual(self.customer_row(customer_id)['loyalty_points'], 10)
        self.assertEqual(self.ledger(customer_id), [])

    # ---- PUT .../preferences ------------------------------------------

    def test_preferences_upsert_round_trips(self):
        customer_id = self.create_customer(balance=0)
        url = f'/api/customers/{customer_id}/preferences'
        payload = {
            'favorite_items': ['Ugali', 'Chicken'],
            'favorite_category': 'Mains',
            'dietary_restrictions': 'No nuts',
            'seating_preference': 'Window',
            'table_preference': 'T5',
            'newsletter_opt_in': True,
            'sms_opt_in': False,
            'special_notes': 'VIP guest',
            'preferred_payment_method': 'Cash',
            'language': 'sw',
        }
        response = self.client.put(url, json=payload)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        body = response.get_json()
        self.assertTrue(body['success'])
        saved = body['preferences']
        for key, value in payload.items():
            self.assertEqual(saved[key], value, key)

        fetched = self.client.get(url).get_json()['preferences']
        for key, value in payload.items():
            self.assertEqual(fetched[key], value, key)

        updated = self.client.put(url, json={
            'favorite_category': 'Drinks', 'sms_opt_in': True,
        })
        self.assertEqual(updated.status_code, 200, updated.get_data(as_text=True))
        saved = updated.get_json()['preferences']
        self.assertEqual(saved['favorite_category'], 'Drinks')
        self.assertTrue(saved['sms_opt_in'])
        self.assertEqual(saved['favorite_items'], ['Ugali', 'Chicken'])
        self.assertEqual(saved['language'], 'sw')

        row = self.one(
            "SELECT COUNT(*) AS n FROM customer_preferences WHERE customer_id = %s",
            (customer_id,),
        )
        self.assertEqual(row['n'], 1)

    def test_preferences_validation_permission_and_branch_scope(self):
        customer_id = self.create_customer(balance=0)
        url = f'/api/customers/{customer_id}/preferences'

        denied = self.client_with({'customers.view': True}).put(
            url, json={'language': 'en'},
        )
        self.assertEqual(denied.status_code, 403, denied.get_data(as_text=True))

        allowed = self.client_with({'customers.edit': True}).put(
            url, json={'language': 'fr'},
        )
        self.assertEqual(allowed.status_code, 200, allowed.get_data(as_text=True))

        other_branch = self.client_with(
            {'customers.edit': True}, branch_id=1,
        ).put(url, json={'language': 'en'})
        self.assertEqual(other_branch.status_code, 404, other_branch.get_data(as_text=True))

        for bad in (
            {'newsletter_opt_in': 'yes'},
            {'favorite_items': 'Ugali'},
            {'language': 'x' * 11},
            {},
        ):
            with self.subTest(payload=bad):
                response = self.client.put(url, json=bad)
                self.assertEqual(
                    response.status_code, 400,
                    response.get_data(as_text=True),
                )

    # ---- GET .../churn-risk -------------------------------------------

    def add_sale(self, customer_id, days_ago):
        self.db_execute(
            """
            INSERT INTO daily_sales (date, total, branch_id, customer_id, created_at)
            VALUES ('01/01/2026', 100, %s, %s, NOW() - INTERVAL '%s days')
            """,
            (self.branch_id, customer_id, int(days_ago)),
        )

    def test_churn_risk_is_computed_on_read_and_stored(self):
        customer_id = self.create_customer(balance=0)
        url = f'/api/customers/{customer_id}/churn-risk'

        response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertIsNone(response.get_json()['churn_risk'])

        # Two visits 15 days apart, the last one 30 days ago: high risk.
        self.add_sale(customer_id, 45)
        self.add_sale(customer_id, 30)
        body = self.client.get(url).get_json()
        risk = body['churn_risk']
        self.assertIsNotNone(risk)
        self.assertEqual(risk['days_since_last_visit'], 30)
        self.assertAlmostEqual(risk['avg_visit_frequency'], 15.0, places=2)
        self.assertEqual(risk['risk_level'], 'high')
        self.assertTrue(risk['recommendations'])

        row = self.one(
            """
            SELECT risk_level, days_since_last_visit
            FROM customer_churn_risk WHERE customer_id = %s
            """,
            (customer_id,),
        )
        self.assertIsNotNone(row)
        self.assertEqual(row['risk_level'], 'high')
        self.assertEqual(row['days_since_last_visit'], 30)

        # A visit today lowers the risk and updates the stored row.
        self.add_sale(customer_id, 0)
        risk = self.client.get(url).get_json()['churn_risk']
        self.assertEqual(risk['days_since_last_visit'], 0)
        self.assertEqual(risk['risk_level'], 'low')
        row = self.one(
            "SELECT risk_level FROM customer_churn_risk WHERE customer_id = %s",
            (customer_id,),
        )
        self.assertEqual(row['risk_level'], 'low')

    def test_churn_risk_is_branch_scoped(self):
        customer_id = self.create_customer(balance=0)
        other_branch = self.client_with(
            permissions={'customers.view': True}, branch_id=999999
        )
        response = other_branch.get(f'/api/customers/{customer_id}/churn-risk')
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))

    # ---- GET /api/reports/loyalty --------------------------------------

    def test_loyalty_report_totals_match_sql_and_reconcile(self):
        today = datetime.now().strftime('%Y-%m-%d')
        customer_id = self.create_customer(balance=100, lifetime=100)
        adjusted = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': 40, 'notes': 'Goodwill'},
        )
        self.assertEqual(adjusted.status_code, 200, adjusted.get_data(as_text=True))
        adjusted = self.client.post(
            f'/api/customers/{customer_id}/points-adjust',
            json={'points': -10, 'notes': 'Correction'},
        )
        self.assertEqual(adjusted.status_code, 200, adjusted.get_data(as_text=True))

        # One earned and one redeemed row on the same sale.
        self.db_execute(
            """
            INSERT INTO loyalty_transactions
                (customer_id, branch_id, points_delta, reason, order_id, staff, notes)
            VALUES (%s, %s, 75, 'earned', 4242, 'tester', 'Sale earn')
            """,
            (customer_id, self.branch_id),
        )
        self.db_execute(
            """
            INSERT INTO loyalty_transactions
                (customer_id, branch_id, points_delta, reason, order_id, staff, notes)
            VALUES (%s, %s, -25, 'redeemed', 4242, 'tester', 'Sale redeem')
            """,
            (customer_id, self.branch_id),
        )
        self.db_execute(
            "UPDATE customers SET loyalty_points = 180, lifetime_points = 215 WHERE id = %s",
            (customer_id,),
        )

        response = self.client.get(
            f'/api/reports/loyalty?start_date={today}&end_date={today}'
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        report = response.get_json()['report']
        summary = report['summary']

        expected = self.one(
            """
            SELECT COALESCE(SUM(CASE WHEN reason = 'earned' AND points_delta > 0
                                     THEN points_delta ELSE 0 END), 0) AS issued,
                   COALESCE(ABS(SUM(CASE WHEN reason = 'redeemed' AND points_delta < 0
                                         THEN points_delta ELSE 0 END)), 0) AS redeemed,
                   COALESCE(SUM(CASE WHEN reason = 'adjustment'
                                     THEN points_delta ELSE 0 END), 0) AS adjusted,
                   COALESCE(SUM(points_delta), 0) AS net,
                   COUNT(DISTINCT CASE WHEN reason = 'earned'
                                       THEN customer_id END) AS earning
            FROM loyalty_transactions
            WHERE branch_id = %s AND created_at::date BETWEEN %s AND %s
            """,
            (self.branch_id, today, today),
        )
        self.assertEqual(summary['points_issued'], expected['issued'])
        self.assertEqual(summary['points_redeemed'], expected['redeemed'])
        self.assertEqual(summary['points_adjusted'], expected['adjusted'])
        self.assertEqual(summary['net_change'], expected['net'])
        self.assertEqual(summary['customers_earning'], expected['earning'])

        outstanding = self.one(
            "SELECT COALESCE(SUM(loyalty_points), 0) AS s FROM customers WHERE branch_id = %s",
            (self.branch_id,),
        )['s']
        self.assertEqual(summary['outstanding_points'], outstanding)
        self.assertAlmostEqual(
            summary['outstanding_liability'], float(outstanding) * 0.5, places=2
        )

        ledger_rows = self.one(
            """
            SELECT COUNT(*) AS n FROM loyalty_transactions
            WHERE branch_id = %s AND created_at::date BETWEEN %s AND %s
            """,
            (self.branch_id, today, today),
        )['n']
        self.assertEqual(len(report['ledger']), ledger_rows)
        mine = [row for row in report['ledger'] if row['customer_id'] == customer_id]
        self.assertEqual(len(mine), 4)
        self.assertTrue(any(
            row['reason'] == 'earned' and row['points'] == 75 and row['sale'] == 4242
            for row in mine
        ))
        self.assertTrue(any(
            row['reason'] == 'redeemed' and row['points'] == -25 and row['sale'] == 4242
            for row in mine
        ))

        month_issued = sum(row['issued'] for row in report['by_month'])
        month_redeemed = sum(row['redeemed'] for row in report['by_month'])
        self.assertEqual(month_issued, expected['issued'])
        self.assertEqual(month_redeemed, expected['redeemed'])

        top = next(
            c for c in report['top_customers'] if c['customer_id'] == customer_id
        )
        self.assertEqual(top['points_earned'], 75)
        self.assertEqual(top['points_redeemed'], 25)
        self.assertEqual(top['lifetime_points'], 215)
        self.assertEqual(top['tier'], 'bronze')

    def test_loyalty_report_validation_permission_and_branch_scope(self):
        bad = self.client.get(
            '/api/reports/loyalty?start_date=bad&end_date=2026-12-31'
        )
        self.assertEqual(bad.status_code, 400, bad.get_data(as_text=True))
        backwards = self.client.get(
            '/api/reports/loyalty?start_date=2026-12-31&end_date=2026-12-30'
        )
        self.assertEqual(backwards.status_code, 400, backwards.get_data(as_text=True))

        staff = self.client_with(permissions={})
        denied = staff.get(
            '/api/reports/loyalty?start_date=2026-01-01&end_date=2026-12-31'
        )
        self.assertEqual(denied.status_code, 403)

        customer_id = self.create_customer(balance=50, lifetime=50)
        today = datetime.now().strftime('%Y-%m-%d')
        self.db_execute(
            """
            INSERT INTO loyalty_transactions
                (customer_id, branch_id, points_delta, reason, order_id, staff, notes)
            VALUES (%s, %s, 50, 'earned', 5151, 'tester', 'Sale earn')
            """,
            (customer_id, self.branch_id),
        )
        other_branch = self.client_with(
            permissions={'reports.view_customers': True}, branch_id=999999
        )
        response = other_branch.get(
            f'/api/reports/loyalty?start_date={today}&end_date={today}'
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        report = response.get_json()['report']
        self.assertEqual(report['ledger'], [])
        self.assertEqual(report['top_customers'], [])

    # ---- customer report ----------------------------------------------

    def test_customer_report_tier_comes_from_lifetime_points(self):
        customer_id = self.create_customer(balance=0, lifetime=1200)
        response = self.client.get('/api/reports/customers')
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        report = response.get_json()['report']
        match = next(
            c for c in report['customers'] if c['id'] == customer_id
        )
        self.assertEqual(match['tier'], 'Gold')
        self.assertEqual(match['lifetime_points'], 1200)


if __name__ == '__main__':
    unittest.main()
