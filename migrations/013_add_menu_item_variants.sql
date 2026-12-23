-- Migration: 013_add_menu_item_variants
-- Description: Selectable sizes/portions for a menu item, each with its own price
-- Date: 2026-12-23
--
-- A menu item can sell in sizes (Nyama Choma 1/4 kg, 1/2 kg, 1 kg; Pizza Small,
-- Medium, Large). Each size is a row here with its own price. An item with no
-- rows sells as one simple item, exactly as before.
--
-- The parent menu_items.price stays. It is the price shown on the menu tile and
-- is kept equal to the lowest active positive size price by the variants API.
--
-- recipe_multiplier says how much of the parent recipe one unit of this size
-- uses: 1/4 kg of a 1 kg recipe is 0.25. The order transaction multiplies the
-- line quantity by it before it deducts stock.
--
-- Order history needs no migration: daily_sales.items and kitchen_orders.items
-- are JSONB, so the stored line carries variant_id and variant_name.

-- UP Migration

-- =============================================
-- MENU ITEM VARIANTS (sizes and portions)
-- =============================================

CREATE TABLE IF NOT EXISTS menu_item_variants (
    id SERIAL PRIMARY KEY,
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    recipe_multiplier DECIMAL(10,3) NOT NULL DEFAULT 1.000,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT menu_item_variants_price_positive CHECK (price >= 0),
    CONSTRAINT menu_item_variants_multiplier_positive CHECK (recipe_multiplier > 0)
);

-- One name per item, ignoring case. The same name may repeat on other items.
CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_item_variants_item_name
    ON menu_item_variants (menu_item_id, LOWER(name));

-- The POS and the menu list read one item's sizes in this order.
CREATE INDEX IF NOT EXISTS idx_menu_item_variants_item_order
    ON menu_item_variants (menu_item_id, sort_order, id);

-- Branch scoping on every read.
CREATE INDEX IF NOT EXISTS idx_menu_item_variants_branch
    ON menu_item_variants (branch_id, is_active);

-- DOWN Migration

DROP TABLE IF EXISTS menu_item_variants;
