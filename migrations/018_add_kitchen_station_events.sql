-- Migration: 018_add_kitchen_station_events
-- Description: Kitchen Stations v2 C1 — prep timer event history per station
-- Date: 2026-12-30
--
-- Append-only history of station status changes. station_status keeps the
-- current state; these rows keep when each group started, became ready,
-- completed or reopened. old tickets have no rows: no timer, not an error.

-- UP Migration

CREATE TABLE IF NOT EXISTS kitchen_station_events (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES kitchen_orders(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    station_code VARCHAR(20) NOT NULL,
    event VARCHAR(20) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT kitchen_station_events_event_check
        CHECK (event IN ('started', 'ready', 'completed', 'reopened'))
);

CREATE INDEX IF NOT EXISTS idx_kitchen_station_events_order_station
    ON kitchen_station_events (order_id, station_code);

CREATE INDEX IF NOT EXISTS idx_kitchen_station_events_branch_created
    ON kitchen_station_events (branch_id, created_at);

-- DOWN Migration

DROP TABLE IF EXISTS kitchen_station_events;
