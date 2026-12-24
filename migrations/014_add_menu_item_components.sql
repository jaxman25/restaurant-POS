-- Migration: 014_add_menu_item_components
-- Description: Combo dishes — the parts a combo menu item is made of
-- Date: 2026-12-24
--
-- A combo ("Coke + Fries") is a normal menu_items row sold at one price. The
-- rows here say what it is made of: one row per part, with how many of that
-- part one combo contains. An item with no rows is a plain item, exactly as
-- before, so no new column is needed on menu_items.
--
-- The part's own recipe moves the stock. A combo must not have its own
-- recipe_ingredients rows; the API refuses them.
--
-- ON DELETE CASCADE is a database safety net only. The API blocks deleting a
-- menu item that is used by a combo, so a combo never silently loses a part.
--
-- Order history needs no migration: daily_sales.items and kitchen_orders.items
-- are JSONB, so a stored line carries combo_components, and the kitchen lines
-- carry combo_name.

-- UP Migration

-- =============================================
-- MENU ITEM COMPONENTS (combo parts)
-- =============================================
CREATE TABLE IF NOT EXISTS menu_item_components (
    id SERIAL PRIMARY KEY,
    combo_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    component_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    quantity DECIMAL(8,3) NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT menu_item_components_not_self CHECK (combo_item_id <> component_item_id),
    CONSTRAINT menu_item_components_quantity_positive CHECK (quantity > 0),
    CONSTRAINT uq_menu_item_components UNIQUE (combo_item_id, component_item_id)
);

-- The menu list and the order transaction read one combo's parts in this order.
CREATE INDEX IF NOT EXISTS idx_menu_item_components_combo
    ON menu_item_components (combo_item_id, sort_order, id);

-- "Which combos use this item?" — the delete guard and the manager dialog.
CREATE INDEX IF NOT EXISTS idx_menu_item_components_component
    ON menu_item_components (component_item_id);

-- Branch scoping on every read.
CREATE INDEX IF NOT EXISTS idx_menu_item_components_branch
    ON menu_item_components (branch_id);

-- DOWN Migration

DROP TABLE IF EXISTS menu_item_components;
