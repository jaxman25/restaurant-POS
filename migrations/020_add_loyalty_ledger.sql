-- Migration: 020_add_loyalty_ledger
-- Description: Loyalty points ledger and lifetime earned points for tiers
-- Date: 2026-12-31
--
-- Until now a customer's points were one counter on customers.loyalty_points,
-- changed in place with no history, and the tier (Silver 500, Gold 1000) was
-- read from that same balance. Spending points dropped the tier.
--
-- This migration adds:
--   1. customers.lifetime_points — points earned for life, never reduced by a
--      redemption. Tier is based on this column from the next step onward.
--   2. loyalty_transactions — one row per point change (earned, redeemed,
--      adjustment), with customer, branch, sale, staff, notes and time.
--
-- LIMITATION, stated plainly: historical earned points before this change are
-- not counted toward lifetime. lifetime_points is backfilled from the balance
-- at migration time, and the ledger gets one "Opening balance" adjustment row
-- for that balance. Tier is therefore the balance at migration plus future
-- earned points. A customer who redeemed a lot stays at their current tier,
-- not a higher one: a customer with 200 points today may have earned 2,000 in
-- the past, but their lifetime points start at 200 (Bronze), not 2,000 (Gold).
--
-- Invariant after this migration: customers.loyalty_points equals the sum of
-- loyalty_transactions.points_delta for that customer. Backfill is guarded by
-- NOT EXISTS so a re-run cannot double the opening row.

-- UP Migration

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS lifetime_points INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    points_delta INTEGER NOT NULL,
    reason VARCHAR(20) NOT NULL,
    order_id BIGINT,
    staff VARCHAR(255),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT loyalty_transactions_delta_nonzero CHECK (points_delta <> 0),
    CONSTRAINT loyalty_transactions_reason_check
        CHECK (reason IN ('earned', 'redeemed', 'adjustment'))
);

-- The statement for one customer, newest first.
CREATE INDEX IF NOT EXISTS idx_loyalty_transactions_customer
    ON loyalty_transactions (customer_id, created_at DESC, id DESC);

-- The branch loyalty report reads rows in a date range.
CREATE INDEX IF NOT EXISTS idx_loyalty_transactions_branch_created
    ON loyalty_transactions (branch_id, created_at);

-- Reversals and lookups by sale. Most rows have no order.
CREATE INDEX IF NOT EXISTS idx_loyalty_transactions_order
    ON loyalty_transactions (order_id)
    WHERE order_id IS NOT NULL;

-- Backfill: lifetime points start at the current balance, and one opening
-- adjustment row makes the ledger sum to the balance from day one.
UPDATE customers
SET lifetime_points = GREATEST(COALESCE(loyalty_points, 0), 0);

INSERT INTO loyalty_transactions
    (customer_id, branch_id, points_delta, reason, staff, notes)
SELECT c.id, c.branch_id, c.loyalty_points, 'adjustment', 'System',
       'Opening balance'
FROM customers c
WHERE COALESCE(c.loyalty_points, 0) <> 0
  AND NOT EXISTS (
      SELECT 1 FROM loyalty_transactions lt WHERE lt.customer_id = c.id
  );

-- DOWN Migration

-- Dropping the ledger loses the statement history. The points balance on
-- customers.loyalty_points is not changed.
DROP TABLE IF EXISTS loyalty_transactions;

ALTER TABLE customers
    DROP COLUMN IF EXISTS lifetime_points;
