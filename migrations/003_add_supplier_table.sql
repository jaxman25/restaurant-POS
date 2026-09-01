-- Migration: add_supplier_table
-- Version: 3
-- Created: 2024-01-01

-- UP Migration
CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    contact_person VARCHAR(255),
    phone VARCHAR(50),
    email VARCHAR(255),
    address TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_supplier_id ON inventory_items(supplier_id);

-- DOWN Migration
DROP INDEX IF EXISTS idx_inventory_items_supplier_id;
ALTER TABLE inventory_items DROP COLUMN IF EXISTS supplier_id;
DROP TABLE IF EXISTS suppliers;