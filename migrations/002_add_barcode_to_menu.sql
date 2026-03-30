-- Migration: add_barcode_to_menu
-- Version: 2
-- Created: 2024-01-01

-- UP Migration
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS barcode VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_menu_items_barcode ON menu_items(barcode);

-- DOWN Migration
DROP INDEX IF EXISTS idx_menu_items_barcode;
ALTER TABLE menu_items DROP COLUMN IF EXISTS barcode;