-- =============================================
-- DATABASE SCHEMA - Restaurant POS System
-- =============================================

CREATE DATABASE restaurant_pos;
\c restaurant_pos;

-- =============================================
-- DROP TABLES (fresh install)
-- =============================================
DROP TABLE IF EXISTS inventory_transactions CASCADE;
DROP TABLE IF EXISTS loyalty_transactions CASCADE;
DROP TABLE IF EXISTS daily_sales CASCADE;
DROP TABLE IF EXISTS kitchen_station_events CASCADE;
DROP TABLE IF EXISTS kitchen_orders CASCADE;
DROP TABLE IF EXISTS menu_item_components CASCADE;
DROP TABLE IF EXISTS menu_item_variants CASCADE;
DROP TABLE IF EXISTS menu_item_stations CASCADE;
DROP TABLE IF EXISTS kitchen_stations CASCADE;
DROP TABLE IF EXISTS recipe_ingredients CASCADE;
DROP TABLE IF EXISTS inventory_items CASCADE;
DROP TABLE IF EXISTS menu_items CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS branches CASCADE;
DROP TABLE IF EXISTS restaurant_info CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- =============================================
-- BRANCHES TABLE (Must be created first)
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
    receipt_footer TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- USERS TABLE (with branch support and granular permissions)
-- =============================================
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    pin_hash VARCHAR(255) UNIQUE NOT NULL,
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
    permissions_granular JSONB DEFAULT '{}'::jsonb,
    role_template VARCHAR(50) DEFAULT NULL,
    permission_version INTEGER DEFAULT 1,
    branch_id INTEGER,
    last_branch_id INTEGER,
    default_station_id INTEGER NULL,
    branch_permissions JSONB DEFAULT '{
        "viewAllBranches": false, 
        "canSwitchBranch": false, 
        "canManageBranches": false, 
        "assignedBranches": []
    }'::jsonb,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
    FOREIGN KEY (last_branch_id) REFERENCES branches(id) ON DELETE SET NULL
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
    receipt_footer TEXT DEFAULT 'Thank you for dining with us! Please come again.',
    branch_id INTEGER UNIQUE REFERENCES branches(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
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
    description TEXT,
    image_url TEXT,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT menu_items_name_branch_unique UNIQUE (name, branch_id)
);

-- =============================================
-- KITCHEN STATIONS TABLE
-- =============================================
CREATE TABLE kitchen_stations (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    code VARCHAR(20) NOT NULL,
    sort_order INTEGER DEFAULT 0,
    is_default BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    printer_name VARCHAR(120) NULL,
    printer_type VARCHAR(20) DEFAULT 'default',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Station names and codes are unique per branch, ignoring case.
CREATE UNIQUE INDEX idx_kitchen_stations_branch_name
    ON kitchen_stations (branch_id, LOWER(name));
CREATE UNIQUE INDEX idx_kitchen_stations_branch_code
    ON kitchen_stations (branch_id, UPPER(code));

-- Exactly one default station per branch.
CREATE UNIQUE INDEX idx_kitchen_stations_one_default
    ON kitchen_stations (branch_id)
    WHERE is_default;

-- A user's default KDS station. A deleted station falls back to All.
ALTER TABLE users
    ADD CONSTRAINT users_default_station_fk
    FOREIGN KEY (default_station_id) REFERENCES kitchen_stations(id) ON DELETE SET NULL;

-- =============================================
-- MENU ITEM COMPONENTS (combo parts)
-- =============================================
CREATE TABLE menu_item_components (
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
CREATE INDEX idx_menu_item_components_combo
    ON menu_item_components (combo_item_id, sort_order, id);

-- "Which combos use this item?" — the delete guard and the manager dialog.
CREATE INDEX idx_menu_item_components_component
    ON menu_item_components (component_item_id);

-- Branch scoping on every read.
CREATE INDEX idx_menu_item_components_branch
    ON menu_item_components (branch_id);

-- =============================================
-- MENU ITEM -> STATION ROUTING
-- =============================================
CREATE TABLE menu_item_stations (
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    station_id INTEGER NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    PRIMARY KEY (menu_item_id, station_id)
);

-- =============================================
-- CATEGORY -> STATION ROUTING RULES (migration 015)
-- =============================================
-- A default station per menu category. An explicit menu_item_stations row still
-- wins; a missing rule falls back to the branch default station.
CREATE TABLE IF NOT EXISTS kitchen_station_category_rules (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    category VARCHAR(60) NOT NULL,
    station_id INTEGER NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- One station per category, ignoring case.
CREATE UNIQUE INDEX IF NOT EXISTS uq_kitchen_station_category_rules
    ON kitchen_station_category_rules (branch_id, LOWER(category));

CREATE INDEX IF NOT EXISTS idx_kitchen_station_category_rules_branch
    ON kitchen_station_category_rules (branch_id);
CREATE INDEX IF NOT EXISTS idx_kitchen_station_category_rules_station
    ON kitchen_station_category_rules (station_id);

-- =============================================
-- MENU ITEM VARIANTS TABLE (sizes and portions)
-- =============================================
CREATE TABLE menu_item_variants (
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
CREATE UNIQUE INDEX idx_menu_item_variants_item_name
    ON menu_item_variants (menu_item_id, LOWER(name));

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
    category VARCHAR(50) DEFAULT 'Other',
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inventory_items_name_branch_unique UNIQUE (name, branch_id)
);

-- =============================================
-- RECIPE INGREDIENTS TABLE (Links Menu Items to Inventory)
-- =============================================
CREATE TABLE recipe_ingredients (
    id SERIAL PRIMARY KEY,
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    quantity DECIMAL(10,2) NOT NULL,
    unit VARCHAR(50) NOT NULL,
    notes TEXT,
    branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT recipe_ingredients_unique UNIQUE (menu_item_id, inventory_item_id)
);

-- =============================================
-- INVENTORY TRANSACTIONS TABLE
-- =============================================
CREATE TABLE inventory_transactions (
    id VARCHAR(50) PRIMARY KEY,
    item_id INTEGER REFERENCES inventory_items(id) ON DELETE CASCADE,
    item_name VARCHAR(255),
    quantity DECIMAL(10,2),
    type VARCHAR(20) CHECK (type IN ('received', 'sold', 'adjusted', 'waste')),
    order_id BIGINT,
    timestamp VARCHAR(50),
    staff VARCHAR(255),
    unit VARCHAR(50),
    cost_per_unit DECIMAL(10,2),
    notes TEXT,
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
    lifetime_points INTEGER NOT NULL DEFAULT 0,
    total_spent DECIMAL(10,2) DEFAULT 0,
    visit_count INTEGER DEFAULT 0,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- LOYALTY TRANSACTIONS (points ledger, migration 020)
-- =============================================
-- One row per point change. customers.loyalty_points equals the sum of
-- points_delta for the customer. lifetime_points is backfilled from the
-- balance at migration; historical earned points are not counted toward it.
CREATE TABLE loyalty_transactions (
    id BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    points_delta INTEGER NOT NULL,
    reason VARCHAR(20) NOT NULL,
    order_id BIGINT,
    staff VARCHAR(255),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT loyalty_transactions_delta_nonzero CHECK (points_delta <> 0),
    CONSTRAINT loyalty_transactions_reason_check
        CHECK (reason IN ('earned', 'redeemed', 'adjustment')),
    CONSTRAINT loyalty_transactions_sign_check CHECK (
        (reason = 'earned' AND points_delta > 0)
        OR (reason = 'redeemed' AND points_delta < 0)
        OR (reason = 'adjustment' AND points_delta <> 0)
    )
);

-- =============================================
-- KITCHEN ORDERS TABLE
-- =============================================
CREATE TABLE kitchen_orders (
    id SERIAL PRIMARY KEY,
    order_number BIGINT UNIQUE,
    table_number VARCHAR(50) NOT NULL,
    time VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'new',
    station_status JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by VARCHAR(255),
    items JSONB NOT NULL,
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT kitchen_orders_status_check CHECK (status IN ('new', 'preparing', 'ready', 'completed'))
);

-- =============================================
-- KITCHEN STATION EVENTS (migration 018)
-- =============================================
-- Append-only history of per-station status changes. station_status keeps the
-- current state; this table keeps when each station group started, became
-- ready, completed or reopened. Old tickets have no rows: no timer, not an error.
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

-- =============================================
-- DAILY SALES TABLE
-- =============================================
CREATE TABLE daily_sales (
    id SERIAL PRIMARY KEY,
    order_number BIGINT UNIQUE,
    date VARCHAR(20) NOT NULL,
    hour INTEGER,
    total DECIMAL(10,2) NOT NULL,
    subtotal DECIMAL(10,2),
    items JSONB,
    table_number VARCHAR(50),
    payment_method VARCHAR(50),
    staff VARCHAR(255),
    tip DECIMAL(10,2) DEFAULT 0,
    tendered DECIMAL(10,2),
    change DECIMAL(10,2),
    timestamp VARCHAR(50),
    branch_id INTEGER REFERENCES branches(id),
    customer_id BIGINT,
    customer_name VARCHAR(255),
    loyalty_discount DECIMAL(10,2) DEFAULT 0,
    points_earned INTEGER DEFAULT 0,
    points_redeemed INTEGER DEFAULT 0,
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
-- TABLE MANAGEMENT SCHEMA
-- =============================================

-- Table sections 
CREATE TABLE table_sections (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    color VARCHAR(20) DEFAULT '#3498db',
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT table_sections_name_branch_unique UNIQUE (name, branch_id)
);

-- Restaurant tables
CREATE TABLE restaurant_tables (
    id SERIAL PRIMARY KEY,
    table_number VARCHAR(50) NOT NULL,
    section_id INTEGER NOT NULL REFERENCES table_sections(id) ON DELETE CASCADE,
    capacity INTEGER DEFAULT 4,
    status VARCHAR(20) DEFAULT 'available',
    current_order_id BIGINT,
    occupied_at TIMESTAMP,
    occupied_by VARCHAR(255),
    notes TEXT,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    display_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    -- NEW COLUMNS (add these directly to CREATE TABLE)
    reserved_until TIMESTAMP,
    reserved_by VARCHAR(255),
    reservation_id VARCHAR(100),
    version INTEGER DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT restaurant_tables_number_section_unique UNIQUE (table_number, section_id, branch_id),
    CONSTRAINT restaurant_tables_status_check CHECK (status IN ('available', 'occupied', 'reserved', 'cleaning'))
);

-- Table reservation/order history
CREATE TABLE table_occupancy_history (
    id SERIAL PRIMARY KEY,
    table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE CASCADE,
    order_id BIGINT,
    status VARCHAR(20) NOT NULL,
    started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMP,
    staff_name VARCHAR(255),
    notes TEXT,
    branch_id INTEGER REFERENCES branches(id)
);

-- =============================================
-- CUSTOMER 360° PROFILE TABLES
-- =============================================

-- Customer preferences table
CREATE TABLE IF NOT EXISTS customer_preferences (
    id SERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    favorite_items TEXT[] DEFAULT '{}',
    favorite_category VARCHAR(50),
    dietary_restrictions TEXT,
    seating_preference VARCHAR(100),
    table_preference VARCHAR(50),
    newsletter_opt_in BOOLEAN DEFAULT FALSE,
    sms_opt_in BOOLEAN DEFAULT FALSE,
    special_notes TEXT,
    preferred_payment_method VARCHAR(50),
    language VARCHAR(10) DEFAULT 'en',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(customer_id)
);

-- Customer communication log
CREATE TABLE IF NOT EXISTS customer_communications (
    id SERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    type VARCHAR(50) NOT NULL,
    subject VARCHAR(255),
    content TEXT,
    status VARCHAR(50) DEFAULT 'sent',
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    opened_at TIMESTAMP,
    clicked_at TIMESTAMP,
    branch_id INTEGER REFERENCES branches(id)
);

-- Customer feedback/reviews
CREATE TABLE IF NOT EXISTS customer_feedback (
    id SERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    order_id BIGINT,
    rating INTEGER CHECK (rating >= 1 AND rating <= 5),
    comment TEXT,
    category VARCHAR(50),
    response TEXT,
    responded_by VARCHAR(255),
    responded_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    branch_id INTEGER REFERENCES branches(id)
);

-- Customer visit notes (staff observations)
CREATE TABLE IF NOT EXISTS customer_visit_notes (
    id SERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    staff_name VARCHAR(255) NOT NULL,
    note TEXT NOT NULL,
    category VARCHAR(50) DEFAULT 'general',
    visit_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    branch_id INTEGER REFERENCES branches(id)
);

-- Customer segment assignment
CREATE TABLE IF NOT EXISTS customer_segments (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    criteria JSONB,
    color VARCHAR(20) DEFAULT '#3498db',
    branch_id INTEGER REFERENCES branches(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Customer segment mapping
CREATE TABLE IF NOT EXISTS customer_segment_members (
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    segment_id INTEGER NOT NULL REFERENCES customer_segments(id) ON DELETE CASCADE,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    assigned_by VARCHAR(255),
    PRIMARY KEY (customer_id, segment_id)
);

-- Customer churn prediction scores
CREATE TABLE IF NOT EXISTS customer_churn_risk (
    id SERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    risk_score DECIMAL(5,2) DEFAULT 0,
    risk_level VARCHAR(20),
    days_since_last_visit INTEGER,
    avg_visit_frequency DECIMAL(5,2),
    predicted_churn_date DATE,
    last_assessment TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    recommendations TEXT,
    UNIQUE(customer_id)
);

-- =============================================
-- IDEMPOTENCY KEYS TABLE (for payment/order processing)
-- =============================================
CREATE TABLE IF NOT EXISTS idempotency_keys (
    key_hash VARCHAR(64) PRIMARY KEY,
    order_id INTEGER,
    order_number BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours'),
    user_id INTEGER,
    branch_id INTEGER
);

-- =============================================
-- M-PESA CONFIGURATION TABLE
-- =============================================

-- Create encryption key storage (optional, for key rotation)
CREATE TABLE IF NOT EXISTS encryption_keys (
    id SERIAL PRIMARY KEY,
    key_id VARCHAR(50) NOT NULL,
    key_value TEXT NOT NULL,
    is_active BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Main M-Pesa configuration table
CREATE TABLE IF NOT EXISTS mpesa_config (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    
    -- Business Details
    business_name VARCHAR(255),
    business_short_name VARCHAR(100),
    
    -- Payment Method Configuration
    payment_method VARCHAR(20) DEFAULT 'paybill',
    shortcode VARCHAR(50) NOT NULL,
    till_number VARCHAR(50),
    
    -- API Credentials (Encrypted)
    consumer_key TEXT NOT NULL,
    consumer_secret TEXT NOT NULL,
    passkey TEXT NOT NULL,
    
    -- Environment Settings
    environment VARCHAR(20) DEFAULT 'sandbox',
    
    -- Callback Configuration
    callback_url VARCHAR(500),
    
    -- Operational Settings
    is_active BOOLEAN DEFAULT TRUE,
    is_default BOOLEAN DEFAULT FALSE,
    
    -- Transaction Limits
    min_amount DECIMAL(10,2) DEFAULT 1,
    max_amount DECIMAL(10,2) DEFAULT 150000,
    
    -- Metadata
    settings JSONB DEFAULT '{}'::jsonb,
    last_tested_at TIMESTAMP,
    last_test_status VARCHAR(50),
    
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- Constraints
    CONSTRAINT unique_branch_config UNIQUE (branch_id),
    CONSTRAINT valid_payment_method CHECK (payment_method IN ('paybill', 'till')),
    CONSTRAINT valid_environment CHECK (environment IN ('sandbox', 'production'))
);

-- M-Pesa Transactions table for tracking all payments
CREATE TABLE IF NOT EXISTS mpesa_transactions (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER REFERENCES branches(id),
    
    -- Request Identifiers
    checkout_request_id VARCHAR(100) UNIQUE NOT NULL,
    merchant_request_id VARCHAR(100),
    
    -- Transaction Details
    amount DECIMAL(10,2) NOT NULL,
    phone_number VARCHAR(20) NOT NULL,
    account_reference VARCHAR(50),
    transaction_desc VARCHAR(50),
    
    -- Payment Result
    receipt_number VARCHAR(50),
    transaction_date VARCHAR(20),
    result_code VARCHAR(10),
    result_desc TEXT,
    
    -- Status Tracking
    status VARCHAR(20) DEFAULT 'pending',
    payment_status VARCHAR(20),
    
    -- Order Association
    order_id BIGINT,
    sale_id INTEGER,
    
    -- Timestamps
    initiated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP,
    
    -- Raw Callback Data (for audit)
    callback_data JSONB
);

-- M-Pesa Webhook Logs (for debugging)
CREATE TABLE IF NOT EXISTS mpesa_webhook_logs (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER,
    request_id VARCHAR(100),
    request_type VARCHAR(50),
    request_payload JSONB,
    response_payload JSONB,
    status_code INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Update trigger for updated_at
DROP TRIGGER IF EXISTS trigger_update_mpesa_config_updated_at ON mpesa_config;
CREATE TRIGGER trigger_update_mpesa_config_updated_at
    BEFORE UPDATE ON mpesa_config
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- =============================================
-- INDEXES
-- =============================================
CREATE INDEX idx_users_pin_hash ON users(pin_hash);
CREATE INDEX idx_users_branch ON users(branch_id);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_last_branch ON users(last_branch_id);
CREATE INDEX idx_users_branch_permissions ON users USING gin(branch_permissions);
CREATE INDEX idx_users_permissions_granular ON users USING gin(permissions_granular);

CREATE INDEX idx_branches_code ON branches(code);
CREATE INDEX idx_branches_default ON branches(is_default);

CREATE INDEX idx_menu_items_branch ON menu_items(branch_id);
CREATE INDEX idx_menu_items_category ON menu_items(category);
CREATE INDEX idx_menu_items_name ON menu_items(name);

CREATE INDEX idx_kitchen_stations_branch ON kitchen_stations(branch_id);
CREATE INDEX idx_menu_item_stations_station ON menu_item_stations(station_id);

CREATE INDEX idx_menu_item_variants_item_order ON menu_item_variants(menu_item_id, sort_order, id);
CREATE INDEX idx_menu_item_variants_branch ON menu_item_variants(branch_id, is_active);

CREATE INDEX idx_inventory_branch ON inventory_items(branch_id);
CREATE INDEX idx_inventory_status ON inventory_items(status);
CREATE INDEX idx_inventory_items_name ON inventory_items(name);
CREATE INDEX idx_inventory_items_category ON inventory_items(category);

CREATE INDEX idx_recipe_menu_item ON recipe_ingredients(menu_item_id);
CREATE INDEX idx_recipe_inventory_item ON recipe_ingredients(inventory_item_id);
CREATE INDEX idx_recipe_branch ON recipe_ingredients(branch_id);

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

CREATE INDEX idx_loyalty_transactions_customer
    ON loyalty_transactions(customer_id, created_at DESC, id DESC);
CREATE INDEX idx_loyalty_transactions_branch_created
    ON loyalty_transactions(branch_id, created_at);
CREATE INDEX idx_loyalty_transactions_order
    ON loyalty_transactions(order_id)
    WHERE order_id IS NOT NULL;

CREATE INDEX idx_inventory_transactions_timestamp ON inventory_transactions(created_at);
CREATE INDEX idx_inventory_transactions_item ON inventory_transactions(item_id);
CREATE INDEX idx_inventory_transactions_type ON inventory_transactions(type);

CREATE INDEX idx_restaurant_info_branch ON restaurant_info(branch_id);

CREATE INDEX idx_table_sections_branch ON table_sections(branch_id);
CREATE INDEX idx_restaurant_tables_section ON restaurant_tables(section_id);
CREATE INDEX idx_restaurant_tables_branch ON restaurant_tables(branch_id);
CREATE INDEX idx_restaurant_tables_status ON restaurant_tables(status);
CREATE INDEX idx_table_occupancy_history_table ON table_occupancy_history(table_id);

CREATE INDEX idx_customer_preferences_customer ON customer_preferences(customer_id);
CREATE INDEX idx_customer_communications_customer ON customer_communications(customer_id);
CREATE INDEX idx_customer_communications_sent_at ON customer_communications(sent_at);
CREATE INDEX idx_customer_feedback_customer ON customer_feedback(customer_id);
CREATE INDEX idx_customer_feedback_rating ON customer_feedback(rating);
CREATE INDEX idx_customer_notes_customer ON customer_visit_notes(customer_id);
CREATE INDEX idx_customer_segments_branch ON customer_segments(branch_id);
CREATE INDEX idx_customer_churn_risk_score ON customer_churn_risk(risk_score);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at ON idempotency_keys(expires_at);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_user_id ON idempotency_keys(user_id);

CREATE INDEX IF NOT EXISTS idx_mpesa_config_branch ON mpesa_config(branch_id);
CREATE INDEX IF NOT EXISTS idx_mpesa_config_active ON mpesa_config(is_active);
CREATE INDEX IF NOT EXISTS idx_mpesa_transactions_checkout ON mpesa_transactions(checkout_request_id);
CREATE INDEX IF NOT EXISTS idx_mpesa_transactions_status ON mpesa_transactions(status);
CREATE INDEX IF NOT EXISTS idx_mpesa_transactions_order ON mpesa_transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_mpesa_transactions_branch ON mpesa_transactions(branch_id);
CREATE INDEX IF NOT EXISTS idx_mpesa_transactions_initiated ON mpesa_transactions(initiated_at);
CREATE INDEX IF NOT EXISTS idx_mpesa_webhook_created ON mpesa_webhook_logs(created_at);

CREATE INDEX IF NOT EXISTS idx_customer_visit_notes_category 
ON customer_visit_notes(category);

CREATE INDEX IF NOT EXISTS idx_customer_visit_notes_customer_date 
ON customer_visit_notes(customer_id, visit_date DESC);

-- =============================================
-- ADD RESERVATION COLUMNS TO restaurant_tables
-- =============================================

ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS reserved_until TIMESTAMP;
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS reserved_by VARCHAR(255);
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS reservation_id VARCHAR(100);
ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;

-- Add index for reservation cleanup
CREATE INDEX IF NOT EXISTS idx_restaurant_tables_reserved_until ON restaurant_tables(reserved_until) WHERE reserved_until IS NOT NULL;

-- Add trigger to auto-clean expired reservations
CREATE OR REPLACE FUNCTION cleanup_expired_reservations()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE restaurant_tables 
    SET status = 'available', 
        reserved_until = NULL, 
        reserved_by = NULL,
        reservation_id = NULL,
        version = version + 1
    WHERE status = 'reserved' 
      AND reserved_until < NOW();
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION check_reservation_expiry()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'reserved' AND NEW.status = 'reserved' THEN
        IF NEW.reserved_until < NOW() THEN
            NEW.status := 'available';
            NEW.reserved_until := NULL;
            NEW.reserved_by := NULL;
            NEW.reservation_id := NULL;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_check_reservation_expiry ON restaurant_tables;
CREATE TRIGGER trigger_check_reservation_expiry
    BEFORE UPDATE ON restaurant_tables
    FOR EACH ROW
    EXECUTE FUNCTION check_reservation_expiry();

-- Ensure sequence exists with proper starting value
CREATE SEQUENCE IF NOT EXISTS order_number_seq 
    START WITH 1000 
    INCREMENT BY 1 
    NO CYCLE;

-- Add function to generate order numbers safely
CREATE OR REPLACE FUNCTION generate_order_number()
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
    new_number BIGINT;
BEGIN
    SELECT nextval('order_number_seq') INTO new_number;
    RETURN new_number;
END;
$$;

-- =============================================
-- PERFORMANCE INDEXES
-- =============================================

-- Order lookup indexes
CREATE INDEX IF NOT EXISTS idx_daily_sales_customer_id ON daily_sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_daily_sales_order_number ON daily_sales(order_number);
CREATE INDEX IF NOT EXISTS idx_kitchen_orders_order_number ON kitchen_orders(order_number);

-- Inventory transaction indexes
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_order_id ON inventory_transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_type_created ON inventory_transactions(type, created_at);

-- Table management indexes
CREATE INDEX IF NOT EXISTS idx_restaurant_tables_status_branch ON restaurant_tables(status, branch_id);
CREATE INDEX IF NOT EXISTS idx_restaurant_tables_current_order ON restaurant_tables(current_order_id);
CREATE INDEX IF NOT EXISTS idx_table_occupancy_history_active ON table_occupancy_history(table_id) WHERE ended_at IS NULL;

-- Composite indexes for common queries
CREATE INDEX IF NOT EXISTS idx_daily_sales_date_branch ON daily_sales(date, branch_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_category_branch ON menu_items(category, branch_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_status_branch ON inventory_items(status, branch_id);

-- Partial indexes for active data
CREATE INDEX IF NOT EXISTS idx_kitchen_orders_active ON kitchen_orders(status, created_at) 
    WHERE status IN ('new', 'preparing');
CREATE INDEX IF NOT EXISTS idx_restaurant_tables_occupied ON restaurant_tables(status, occupied_at) 
    WHERE status = 'occupied';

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

CREATE TRIGGER trigger_update_recipe_ingredients_updated_at
    BEFORE UPDATE ON recipe_ingredients
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- =============================================
-- VIEW FOR MENU ITEMS WITH INGREDIENTS COUNT
-- =============================================
CREATE OR REPLACE VIEW menu_items_with_recipe_status AS
SELECT 
    m.id,
    m.name,
    m.price,
    m.category,
    m.branch_id,
    COUNT(ri.id) as ingredient_count,
    CASE 
        WHEN COUNT(ri.id) = 0 THEN 'no_recipe'
        ELSE 'has_recipe'
    END as recipe_status
FROM menu_items m
LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
GROUP BY m.id, m.name, m.price, m.category, m.branch_id;

-- =============================================
-- DEFAULT DATA
-- =============================================
INSERT INTO branches (name, code, address, is_default)
VALUES ('Main Branch', 'MAIN', '123 Main Street', TRUE)
ON CONFLICT (code) DO NOTHING;

-- =============================================
-- COMPLETION MESSAGE
-- =============================================
DO $$
BEGIN
    RAISE NOTICE '----------------------------------------';
    RAISE NOTICE '✅ Database schema created successfully!';
    RAISE NOTICE '✅ Granular permissions enabled!';
    RAISE NOTICE '✅ Recipe-based inventory tracking enabled!';
    RAISE NOTICE '✅ Branch switching support enabled!';
    RAISE NOTICE '----------------------------------------';
END $$;