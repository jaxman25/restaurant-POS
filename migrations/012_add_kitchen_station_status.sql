-- Migration: 012_add_kitchen_station_status
-- Description: Per-station ticket status on kitchen orders, keyed by station code
-- Date: 2026-12-22
--
-- An order can hold lines for more than one kitchen station. Each station has
-- its own progress, so the ticket stores a map keyed by the station code:
--
--     station_status = {"MAIN": "preparing", "GRILL": "ready"}
--
-- The key is the station code, not the serial id: codes are stable in the
-- printed ticket and the delete guard in app/api/kitchen_stations.py matches
-- them. Old rows keep an empty map; the API fills the branch default station at
-- read time, so old tickets are never hidden.

-- UP Migration

ALTER TABLE kitchen_orders
    ADD COLUMN IF NOT EXISTS station_status JSONB NOT NULL DEFAULT '{}'::jsonb;

-- DOWN Migration

ALTER TABLE kitchen_orders DROP COLUMN IF EXISTS station_status;
