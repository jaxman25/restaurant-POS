"""Loyalty points rules and the ledger writer.

One place for the rates, the tier thresholds and the ledger write. The order
transaction and the customer routes will call ``apply_points``; no route
updates ``customers.loyalty_points`` directly after loyalty step 2.

Rules (approved 2026-12-31):

- 1 point per KSh 100 of payable food: the taxable food amount after the tier
  discount and after the points discount (what the customer actually pays for
  food, before VAT and tip).
- 100 points = KSh 50. One point is worth KSh 0.50.
- Tier is based on lifetime earned points: Bronze 0-499, Silver 500-999,
  Gold 1000+.
- Tier discount applies to the taxable food amount: Bronze 0%, Silver 5%,
  Gold 10%.
- Minimum redemption is 100 points, in steps of 100, capped by the balance and
  by the food amount after the tier discount.

Backfill limitation (migration 020): historical earned points before this
change are not counted toward lifetime. ``lifetime_points`` starts at the
balance at migration time, plus points earned after it. A customer who
redeemed a lot stays at their current tier, not a higher one.
"""
from decimal import Decimal, InvalidOperation, ROUND_DOWN


# --- rates and thresholds ------------------------------------------------

#: KSh of payable food that earns one point.
POINTS_PER_KSH = Decimal('100')

#: KSh value of one point (100 points = KSh 50).
KSH_PER_POINT = Decimal('0.5')

#: Redemption is allowed in steps of this many points, and not below it.
REDEEM_STEP = 100

#: Lifetime earned points needed for each tier.
TIER_SILVER = 500
TIER_GOLD = 1000

#: Discount on the taxable food amount for each tier.
TIER_DISCOUNT_RATES = {
    'bronze': Decimal('0'),
    'silver': Decimal('0.05'),
    'gold': Decimal('0.10'),
}

REASON_EARNED = 'earned'
REASON_REDEEMED = 'redeemed'
REASON_ADJUSTMENT = 'adjustment'
LOYALTY_REASONS = (REASON_EARNED, REASON_REDEEMED, REASON_ADJUSTMENT)


def _to_decimal(value):
    """Convert a money amount to Decimal, refusing bool and junk."""
    if value is None:
        return Decimal('0')
    if isinstance(value, Decimal):
        return value
    if isinstance(value, bool):
        raise ValueError('Invalid amount')
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError('Invalid amount')


def _whole_number(value, name):
    """Return value as int when it is a whole number, else raise ValueError."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f'{name} must be a whole number')
    return value


# --- pure rules ----------------------------------------------------------

def tier_for(lifetime_points):
    """Return 'bronze', 'silver' or 'gold' from lifetime earned points."""
    points = _whole_number(lifetime_points if lifetime_points is not None else 0,
                           'lifetime_points')
    if points >= TIER_GOLD:
        return 'gold'
    if points >= TIER_SILVER:
        return 'silver'
    return 'bronze'


def tier_discount_rate(lifetime_points):
    """Return the tier discount rate (Decimal) for the taxable food amount."""
    return TIER_DISCOUNT_RATES[tier_for(lifetime_points)]


def points_for_amount(payable_food):
    """Points earned on the payable food amount: whole points, rounded down.

    Negative or missing amounts earn nothing.
    """
    payable = _to_decimal(payable_food)
    if payable <= 0:
        return 0
    points = (payable / POINTS_PER_KSH).to_integral_value(rounding=ROUND_DOWN)
    return max(0, int(points))


def redemption_value(points):
    """KSh value of a number of points, to 2 decimals (100 points = 50.00)."""
    count = _whole_number(points, 'points')
    if count < 0:
        raise ValueError('Points cannot be negative')
    return (Decimal(count) * KSH_PER_POINT).quantize(Decimal('0.01'))


def max_redeemable_points(balance, after_tier_discount):
    """Largest usable redemption: a step of 100 points.

    Limited by the points balance and by the food amount left after the tier
    discount, so a redemption can never be worth more than that amount.
    """
    have = _whole_number(balance, 'balance')
    if have <= 0:
        return 0
    food = _to_decimal(after_tier_discount)
    if food <= 0:
        return 0
    by_amount = int((food / KSH_PER_POINT).to_integral_value(rounding=ROUND_DOWN))
    capped = min(have, by_amount)
    return (capped // REDEEM_STEP) * REDEEM_STEP


# --- ledger writer -------------------------------------------------------

def apply_points(cur, customer_id, branch_id, points_delta, reason,
                 order_id=None, staff=None, notes=None):
    """Change a customer's points and write the ledger row, without commit.

    The caller owns the transaction (``conn.autocommit = False``) and commits
    or rolls back. The customer row is locked first, so two sales for the same
    customer cannot both spend the same points.

    ``points_delta`` is signed: positive for earned and positive adjustments,
    negative for redeemed and negative adjustments. ``earned`` must be
    positive and ``redeemed`` must be negative. ``lifetime_points`` rises by
    earned points and by positive adjustments only; a redemption never lowers
    it.

    Returns the new ``loyalty_points`` balance.
    """
    delta = _whole_number(points_delta, 'points_delta')
    if delta == 0:
        raise ValueError('points_delta cannot be zero')
    if reason not in LOYALTY_REASONS:
        raise ValueError(f'Unknown loyalty reason: {reason}')
    if reason == REASON_EARNED and delta < 0:
        raise ValueError('Earned points cannot be negative')
    if reason == REASON_REDEEMED and delta > 0:
        raise ValueError('Redeemed points cannot be positive')
    customer_id = _whole_number(customer_id, 'customer_id')
    branch_id = _whole_number(branch_id, 'branch_id')

    cur.execute(
        """
        SELECT loyalty_points, lifetime_points
        FROM customers
        WHERE id = %s AND branch_id = %s
        FOR UPDATE
        """,
        (customer_id, branch_id),
    )
    row = cur.fetchone()
    if not row:
        raise ValueError('Customer not found')

    current = int(row['loyalty_points'] or 0)
    lifetime = int(row['lifetime_points'] or 0)

    new_balance = current + delta
    if new_balance < 0:
        raise ValueError(
            f'Insufficient points. Customer has {current} points'
        )

    lifetime_add = 0
    if reason == REASON_EARNED:
        lifetime_add = delta
    elif reason == REASON_ADJUSTMENT and delta > 0:
        lifetime_add = delta
    new_lifetime = lifetime + lifetime_add

    cur.execute(
        """
        UPDATE customers
        SET loyalty_points = %s,
            lifetime_points = %s,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = %s AND branch_id = %s
        """,
        (new_balance, new_lifetime, customer_id, branch_id),
    )

    cur.execute(
        """
        INSERT INTO loyalty_transactions
            (customer_id, branch_id, points_delta, reason, order_id, staff, notes)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (customer_id, branch_id, delta, reason, order_id, staff, notes),
    )

    return new_balance
