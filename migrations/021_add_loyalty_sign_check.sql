-- Migration: 021_add_loyalty_sign_check
-- Description: Refuse a wrong sign for each loyalty reason at the table level
-- Date: 2026-12-31
--
-- Migration 020 added loyalty_transactions with a non-zero delta and a reason
-- list, but the link between a reason and the sign of the delta lived only in
-- app.loyalty.apply_points. The table now refuses nonsense itself:
--   earned     -> points_delta > 0
--   redeemed   -> points_delta < 0
--   adjustment -> points_delta <> 0
--
-- The existing rows already satisfy this: opening balances are positive
-- adjustments and sale rows are written by apply_points.

-- UP Migration

ALTER TABLE loyalty_transactions
    DROP CONSTRAINT IF EXISTS loyalty_transactions_sign_check;

ALTER TABLE loyalty_transactions
    ADD CONSTRAINT loyalty_transactions_sign_check CHECK (
        (reason = 'earned' AND points_delta > 0)
        OR (reason = 'redeemed' AND points_delta < 0)
        OR (reason = 'adjustment' AND points_delta <> 0)
    );

-- DOWN Migration

ALTER TABLE loyalty_transactions
    DROP CONSTRAINT IF EXISTS loyalty_transactions_sign_check;
