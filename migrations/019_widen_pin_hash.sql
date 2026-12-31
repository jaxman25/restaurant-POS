-- Migration: 019_widen_pin_hash
-- Description: Widen users.pin_hash for bcrypt hashes (60 chars, 255 for headroom)
-- Date: 2026-12-31
--
-- PINs move from 64-character SHA-256 hex to salted bcrypt hashes. The column
-- was VARCHAR(64), the exact length of the old hex digest, so it must grow
-- before any row is upgraded. Existing rows are untouched by this migration:
-- login still accepts the legacy format and re-hashes on success.

-- UP Migration

ALTER TABLE users
    ALTER COLUMN pin_hash TYPE VARCHAR(255);

-- DOWN Migration

-- Narrowing back only works when no bcrypt rows remain (legacy hashes are 64
-- chars). Upgrade every row or reset PINs before running this down step.
ALTER TABLE users
    ALTER COLUMN pin_hash TYPE VARCHAR(64);
