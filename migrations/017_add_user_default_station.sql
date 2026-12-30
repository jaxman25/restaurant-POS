-- Migration: 017_add_user_default_station
-- Description: Kitchen Stations v2 B2 — per-user default KDS station
-- Date: 2026-12-30
--
-- A default kitchen station per user. ON DELETE SET NULL so deleting a station
-- falls back to All stations instead of keeping a dangling id. The default is a
-- convenience only: the cook can still switch tabs.

-- UP Migration

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS default_station_id INTEGER NULL
    REFERENCES kitchen_stations(id) ON DELETE SET NULL;

-- DOWN Migration

ALTER TABLE users
    DROP COLUMN IF EXISTS default_station_id;
