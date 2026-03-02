-- Create database if not exists
CREATE DATABASE restaurant_pos;

-- Connect to database
\c restaurant_pos;

-- =============================================
-- DROP TABLES IF THEY EXIST (to start fresh)
-- =============================================
DROP TABLE IF EXISTS inventory_transactions CASCADE;
DROP TABLE IF EXISTS daily_sales CASCADE;
DROP TABLE IF EXISTS kitchen_orders CASCADE;
DROP TABLE IF EXISTS recipe_ingredients CASCADE;
DROP TABLE IF EXISTS inventory_items CASCADE;
DROP TABLE IF EXISTS menu_items CASCADE;
DROP TABLE IF EXISTS restaurant_info CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- =============================================
-- USERS TABLE
-- =============================================
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    pin VARCHAR(4) UNIQUE NOT NULL,
    email VARCHAR(255),
    role VARCHAR(50) NOT NULL DEFAULT 'staff',
    permissions JSONB NOT NULL DEFAULT '{
        "pos": true,
        "kitchen": false,
        "inventory": false,
        "reports": false,
        "settings": false,
        "manageUsers": false
    }'::jsonb,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- RESTAURANT INFO TABLE
-- =============================================
CREATE TABLE restaurant_info (
    id INTEGER PRIMARY KEY DEFAULT 1,
    name VARCHAR(255) NOT NULL DEFAULT '',
    address VARCHAR(255),
    city VARCHAR(100),
    state VARCHAR(50),
    zip VARCHAR(20),
    phone VARCHAR(50),
    tax_rate DECIMAL(5,2) DEFAULT 8.5,
    logo TEXT,
    CONSTRAINT single_row CHECK (id = 1)
);

-- =============================================
-- MENU ITEMS TABLE
-- =============================================
CREATE TABLE menu_items (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    category VARCHAR(50) NOT NULL CHECK (category IN ('Mains', 'Sides', 'Drinks', 'Appetizers', 'Desserts'))
);

-- =============================================
-- INVENTORY ITEMS TABLE
-- =============================================
CREATE TABLE inventory_items (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE,
    stock DECIMAL(10,2) NOT NULL DEFAULT 0,
    unit VARCHAR(50) NOT NULL DEFAULT 'each',
    reorder INTEGER NOT NULL DEFAULT 10,
    cost DECIMAL(10,2),
    status VARCHAR(20) DEFAULT 'out'
);

-- =============================================
-- RECIPE INGREDIENTS TABLE
-- =============================================
CREATE TABLE recipe_ingredients (
    id SERIAL PRIMARY KEY,
    menu_item_name VARCHAR(255) NOT NULL,
    inventory_item_name VARCHAR(255) NOT NULL,
    quantity DECIMAL(10,2) NOT NULL,
    unit VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- KITCHEN ORDERS TABLE
-- =============================================
CREATE TABLE kitchen_orders (
    id BIGINT PRIMARY KEY,
    table_number VARCHAR(50) NOT NULL,
    time VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('new', 'preparing', 'ready')),
    created_by VARCHAR(255),
    items JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- DAILY SALES TABLE
-- =============================================
CREATE TABLE daily_sales (
    id SERIAL PRIMARY KEY,
    date VARCHAR(20) NOT NULL,
    hour INTEGER,
    total DECIMAL(10,2) NOT NULL,
    items JSONB,
    table_number VARCHAR(50),
    payment_method VARCHAR(50),
    staff VARCHAR(255),
    tip DECIMAL(10,2) DEFAULT 0,
    tendered DECIMAL(10,2),
    change DECIMAL(10,2),
    timestamp VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- INVENTORY TRANSACTIONS TABLE
-- =============================================
CREATE TABLE inventory_transactions (
    id VARCHAR(50) PRIMARY KEY,
    item_id INTEGER REFERENCES inventory_items(id),
    item_name VARCHAR(255),
    quantity DECIMAL(10,2),
    type VARCHAR(20) CHECK (type IN ('received', 'sold', 'adjusted')),
    order_id BIGINT,
    timestamp VARCHAR(50),
    staff VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- CREATE INDEXES FOR PERFORMANCE
-- =============================================
CREATE INDEX idx_users_pin ON users(pin);
CREATE INDEX idx_menu_items_category ON menu_items(category);
CREATE INDEX idx_inventory_status ON inventory_items(status);
CREATE INDEX idx_kitchen_orders_status ON kitchen_orders(status);
CREATE INDEX idx_daily_sales_date ON daily_sales(date);

-- =============================================
-- CREATE TRIGGER FOR INVENTORY STATUS
-- =============================================
CREATE OR REPLACE FUNCTION update_inventory_status()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.stock <= 0 THEN
        NEW.status = 'out';
    ELSIF NEW.stock <= NEW.reorder THEN
        NEW.status = 'low';
    ELSE
        NEW.status = 'ok';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_inventory_status ON inventory_items;
CREATE TRIGGER trigger_update_inventory_status
    BEFORE INSERT OR UPDATE OF stock ON inventory_items
    FOR EACH ROW
    EXECUTE FUNCTION update_inventory_status();

-- =============================================
-- PRINT COMPLETION MESSAGE
-- =============================================
DO $$
BEGIN
    RAISE NOTICE '----------------------------------------';
    RAISE NOTICE 'Database schema created successfully!';
    RAISE NOTICE 'No demo data inserted - create through UI';
    RAISE NOTICE '----------------------------------------';
END $$;