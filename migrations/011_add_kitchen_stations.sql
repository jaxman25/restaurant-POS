-- Migration: 011_add_kitchen_stations
-- Description: Kitchen stations, menu item routing, and one default station per branch
-- Date: 2026-12-22
--
-- A restaurant can define stations (Grill, Bar, Cold Kitchen, Bakery) and route
-- menu items to them. The routing table is a many-to-many join so a later
-- version can send one item to more than one station (for example a combo). The
-- first version uses one station per item.
--
-- Existing behaviour is kept: every existing item is mapped to a default
-- "Kitchen" station, so with one station the Kitchen Display looks the same as
-- before. Stations are optional; a restaurant that never adds a second station
-- never sees the feature.
--
-- The default station is seeded here for existing branches. New branches get
-- one from the API (see app/api/branches.py and app/api/setup.py).

-- UP Migration

-- =============================================
-- KITCHEN STATIONS
-- =============================================

CREATE TABLE IF NOT EXISTS kitchen_stations (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    code VARCHAR(20) NOT NULL,
    sort_order INTEGER DEFAULT 0,
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Station names and codes are unique per branch, ignoring case.
CREATE UNIQUE INDEX IF NOT EXISTS idx_kitchen_stations_branch_name
    ON kitchen_stations (branch_id, LOWER(name));
CREATE UNIQUE INDEX IF NOT EXISTS idx_kitchen_stations_branch_code
    ON kitchen_stations (branch_id, UPPER(code));

-- Exactly one default station per branch.
CREATE UNIQUE INDEX IF NOT EXISTS idx_kitchen_stations_one_default
    ON kitchen_stations (branch_id)
    WHERE is_default;

CREATE INDEX IF NOT EXISTS idx_kitchen_stations_branch
    ON kitchen_stations (branch_id, is_active, sort_order);

-- =============================================
-- MENU ITEM -> STATION ROUTING
-- =============================================

CREATE TABLE IF NOT EXISTS menu_item_stations (
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    station_id INTEGER NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    PRIMARY KEY (menu_item_id, station_id)
);

CREATE INDEX IF NOT EXISTS idx_menu_item_stations_station
    ON menu_item_stations (station_id);

-- =============================================
-- SEED: one default station per existing branch
-- =============================================

INSERT INTO kitchen_stations (branch_id, name, code, sort_order, is_default, is_active)
SELECT b.id, 'Kitchen', 'MAIN', 0, TRUE, TRUE
FROM branches b
WHERE NOT EXISTS (
    SELECT 1 FROM kitchen_stations s WHERE s.branch_id = b.id
)
ON CONFLICT DO NOTHING;

-- =============================================
-- SEED: every existing menu item goes to its branch default
-- =============================================

INSERT INTO menu_item_stations (menu_item_id, station_id)
SELECT m.id, s.id
FROM menu_items m
JOIN kitchen_stations s
  ON s.branch_id = m.branch_id
 AND s.is_default
WHERE NOT EXISTS (
    SELECT 1 FROM menu_item_stations mis WHERE mis.menu_item_id = m.id
)
ON CONFLICT DO NOTHING;

-- DOWN Migration

DROP TABLE IF EXISTS menu_item_stations;
DROP TABLE IF EXISTS kitchen_stations;
