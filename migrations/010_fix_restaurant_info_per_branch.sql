-- Migration: 010_fix_restaurant_info_per_branch
-- Description: Let every branch keep its own restaurant_info row
-- Date: 2026-12-04
--
-- schema.sql pins restaurant_info to one row (CHECK (id = 1)) while the API has
-- written per-branch rows since migration 005. 005 is not idempotent and, once
-- applied, left id with no default, so it was never safe to replay. This does
-- the same job idempotently: drop the single-row check and give id a sequence.
--
-- Until this runs, POST /api/restaurant/info answers 409 for any branch that
-- does not own the single existing row.

-- UP Migration

ALTER TABLE restaurant_info DROP CONSTRAINT IF EXISTS single_row;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = 'restaurant_info_id_seq') THEN
        CREATE SEQUENCE restaurant_info_id_seq;
    END IF;

    -- Start above the highest existing id so the current row is untouched.
    PERFORM setval(
        'restaurant_info_id_seq',
        GREATEST(COALESCE((SELECT MAX(id) FROM restaurant_info), 0) + 1, 1),
        false
    );

    ALTER TABLE restaurant_info ALTER COLUMN id SET DEFAULT nextval('restaurant_info_id_seq');
    ALTER SEQUENCE restaurant_info_id_seq OWNED BY restaurant_info.id;
END $$;


-- DOWN Migration
-- Only safe while at most one row exists; extra branch rows must be removed first.

ALTER TABLE restaurant_info ALTER COLUMN id DROP DEFAULT;
ALTER TABLE restaurant_info ADD CONSTRAINT single_row CHECK (id = 1);
