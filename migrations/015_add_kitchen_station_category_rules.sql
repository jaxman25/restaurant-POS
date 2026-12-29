-- Migration: 015_add_kitchen_station_category_rules
-- Description: Kitchen Stations v2 A2 — one station per menu category
-- Date: 2026-12-29
--
-- A rule says "every item in Drinks goes to the Bar". It is a default, not a
-- lock: an explicit menu_item_stations row still wins, and a missing rule falls
-- back to the branch default station, exactly as before.
--
-- The category is a string because menu categories are strings, not a lookup
-- table. The unique index ignores case, so "Drinks" and "drinks" cannot hold
-- two different stations.
--
-- ON DELETE CASCADE on station_id is the safety net: deleting a station removes
-- its rules, and the items it routed keep their explicit rows.

-- UP Migration

-- =============================================
-- CATEGORY -> STATION ROUTING RULES
-- =============================================
CREATE TABLE IF NOT EXISTS kitchen_station_category_rules (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    category VARCHAR(60) NOT NULL,
    station_id INTEGER NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- One station per category, ignoring case (a table constraint cannot hold
-- LOWER(), so this is a unique index).
CREATE UNIQUE INDEX IF NOT EXISTS uq_kitchen_station_category_rules
    ON kitchen_station_category_rules (branch_id, LOWER(category));

-- Branch scoping on every read, and the station lookup on delete.
CREATE INDEX IF NOT EXISTS idx_kitchen_station_category_rules_branch
    ON kitchen_station_category_rules (branch_id);
CREATE INDEX IF NOT EXISTS idx_kitchen_station_category_rules_station
    ON kitchen_station_category_rules (station_id);

-- DOWN Migration

DROP TABLE IF EXISTS kitchen_station_category_rules;
