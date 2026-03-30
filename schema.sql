-- =============================================
-- DATABASE SCHEMA - Restaurant POS System
-- =============================================

CREATE DATABASE restaurant_pos;
\c restaurant_pos;

-- =============================================
-- DROP TABLES (fresh install)
-- =============================================
DROP TABLE IF EXISTS inventory_transactions CASCADE;
DROP TABLE IF EXISTS daily_sales CASCADE;
DROP TABLE IF EXISTS kitchen_orders CASCADE;
DROP TABLE IF EXISTS recipe_ingredients CASCADE;
DROP TABLE IF EXISTS inventory_items CASCADE;
DROP TABLE IF EXISTS menu_items CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS branches CASCADE;
DROP TABLE IF EXISTS restaurant_info CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- =============================================
-- USERS TABLE
-- =============================================
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    pin_hash VARCHAR(64) UNIQUE NOT NULL,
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
    branch_id INTEGER,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- BRANCHES TABLE
-- =============================================
CREATE TABLE branches (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    code VARCHAR(50) UNIQUE NOT NULL,
    address TEXT,
    phone VARCHAR(50),
    email VARCHAR(255),
    manager VARCHAR(255),
    is_default BOOLEAN DEFAULT FALSE,
    settings JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
    tax_rate DECIMAL(5,2) DEFAULT 16.0,
    logo TEXT,
    branch_id INTEGER REFERENCES branches(id),
    CONSTRAINT single_row CHECK (id = 1)
);

-- =============================================
-- MENU ITEMS TABLE
-- =============================================
CREATE TABLE menu_items (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    category VARCHAR(50) NOT NULL CHECK (category IN ('Mains', 'Sides', 'Drinks', 'Appetizers', 'Desserts')),
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- INVENTORY ITEMS TABLE
-- =============================================
CREATE TABLE inventory_items (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    stock DECIMAL(10,2) NOT NULL DEFAULT 0,
    unit VARCHAR(50) NOT NULL DEFAULT 'each',
    reorder INTEGER NOT NULL DEFAULT 10,
    cost DECIMAL(10,2),
    status VARCHAR(20) DEFAULT 'out',
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(name, branch_id)
);

-- =============================================
-- INVENTORY TRANSACTIONS TABLE
-- =============================================
CREATE TABLE inventory_transactions (
    id VARCHAR(50) PRIMARY KEY,
    item_id INTEGER REFERENCES inventory_items(id) ON DELETE CASCADE,
    item_name VARCHAR(255),
    quantity DECIMAL(10,2),
    type VARCHAR(20) CHECK (type IN ('received', 'sold', 'adjusted')),
    order_id BIGINT,
    timestamp VARCHAR(50),
    staff VARCHAR(255),
    unit VARCHAR(50),
    cost_per_unit DECIMAL(10,2),
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- CUSTOMERS TABLE
-- =============================================
CREATE TABLE customers (
    id BIGINT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(50),
    email VARCHAR(255),
    birthday DATE,
    loyalty_points INTEGER DEFAULT 0,
    total_spent DECIMAL(10,2) DEFAULT 0,
    visit_count INTEGER DEFAULT 0,
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- KITCHEN ORDERS TABLE
-- =============================================
CREATE TABLE kitchen_orders (
    id BIGINT PRIMARY KEY,
    table_number VARCHAR(50) NOT NULL,
    time VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'new',
    created_by VARCHAR(255),
    items JSONB NOT NULL,
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT kitchen_orders_status_check CHECK (status IN ('new', 'preparing', 'ready', 'completed'))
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
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- AUDIT LOGS TABLE
-- =============================================
CREATE TABLE audit_logs (
    id BIGINT PRIMARY KEY,
    timestamp VARCHAR(50),
    username VARCHAR(100),
    action VARCHAR(50),
    details TEXT,
    ip VARCHAR(50),
    branch_id INTEGER REFERENCES branches(id)
);

-- =============================================
-- HARDWARE SETTINGS TABLE
-- =============================================
CREATE TABLE hardware_settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    settings JSONB,
    branch_id INTEGER REFERENCES branches(id),
    CONSTRAINT unique_branch_hardware UNIQUE(branch_id)
);

-- =============================================
-- CURRENCY SETTINGS TABLE
-- =============================================
CREATE TABLE currency_settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    symbol VARCHAR(10),
    code VARCHAR(3),
    rate DECIMAL(10, 4),
    branch_id INTEGER REFERENCES branches(id),
    CONSTRAINT unique_branch_currency UNIQUE(branch_id)
);

-- =============================================
-- INDEXES
-- =============================================
CREATE INDEX idx_users_pin_hash ON users(pin_hash);
CREATE INDEX idx_users_branch ON users(branch_id);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_branches_code ON branches(code);
CREATE INDEX idx_branches_default ON branches(is_default);
CREATE INDEX idx_menu_items_branch ON menu_items(branch_id);
CREATE INDEX idx_menu_items_category ON menu_items(category);
CREATE INDEX idx_menu_items_name ON menu_items(name);
CREATE INDEX idx_inventory_branch ON inventory_items(branch_id);
CREATE INDEX idx_inventory_status ON inventory_items(status);
CREATE INDEX idx_inventory_items_name ON inventory_items(name);
CREATE INDEX idx_kitchen_orders_branch ON kitchen_orders(branch_id);
CREATE INDEX idx_kitchen_orders_status ON kitchen_orders(status);
CREATE INDEX idx_kitchen_orders_created_at ON kitchen_orders(created_at);
CREATE INDEX idx_daily_sales_branch ON daily_sales(branch_id);
CREATE INDEX idx_daily_sales_date ON daily_sales(date);
CREATE INDEX idx_daily_sales_timestamp ON daily_sales(timestamp);
CREATE INDEX idx_customers_branch ON customers(branch_id);
CREATE INDEX idx_customers_phone ON customers(phone);
CREATE INDEX idx_customers_points ON customers(loyalty_points);
CREATE INDEX idx_customers_name ON customers(name);
CREATE INDEX idx_inventory_transactions_timestamp ON inventory_transactions(created_at);

-- =============================================
-- TRIGGERS
-- =============================================

-- Inventory status trigger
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

-- Updated_at triggers
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_update_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_update_branches_updated_at
    BEFORE UPDATE ON branches
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_update_menu_items_updated_at
    BEFORE UPDATE ON menu_items
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_update_inventory_items_updated_at
    BEFORE UPDATE ON inventory_items
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER trigger_update_customers_updated_at
    BEFORE UPDATE ON customers
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- =============================================
-- DEFAULT DATA
-- =============================================
INSERT INTO branches (name, code, address, is_default)
VALUES ('Main Branch', 'MAIN', '123 Main Street', TRUE)
ON CONFLICT (code) DO NOTHING;

-- =============================================
-- FOREIGN KEY CONSTRAINTS
-- =============================================
ALTER TABLE users ADD CONSTRAINT fk_users_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE menu_items ADD CONSTRAINT fk_menu_items_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE inventory_items ADD CONSTRAINT fk_inventory_items_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE recipe_ingredients ADD CONSTRAINT fk_recipe_ingredients_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE kitchen_orders ADD CONSTRAINT fk_kitchen_orders_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE daily_sales ADD CONSTRAINT fk_daily_sales_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE customers ADD CONSTRAINT fk_customers_branch 
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;

-- =============================================
-- COMPLETION MESSAGE
-- =============================================
DO $$
BEGIN
    RAISE NOTICE '----------------------------------------';
    RAISE NOTICE '✅ Database schema created successfully!';
    RAISE NOTICE '----------------------------------------';
END $$;