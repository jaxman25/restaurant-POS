-- Migration: 016_add_kitchen_station_printers
-- Description: Kitchen Stations v2 B1 — per-station printer routing
-- Date: 2026-12-30
--
-- A printer name and type per kitchen station. A null printer_name means "use
-- the branch fallback printer", stored in branches.settings->>'fallback_printer'.
-- No printer at all (no station printer and no fallback) keeps today's single
-- ticket. Printing is a browser preview only: physical printer output has not
-- been verified.
--
-- One printer per station needs only two columns; a separate table is not used.

-- UP Migration

ALTER TABLE kitchen_stations
    ADD COLUMN IF NOT EXISTS printer_name VARCHAR(120) NULL,
    ADD COLUMN IF NOT EXISTS printer_type VARCHAR(20) NOT NULL DEFAULT 'default';

-- DOWN Migration

ALTER TABLE kitchen_stations
    DROP COLUMN IF EXISTS printer_type,
    DROP COLUMN IF EXISTS printer_name;
