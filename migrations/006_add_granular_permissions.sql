-- =============================================
-- MIGRATION: Add Granular Permissions System
-- Version: 002
-- Date: 2024
-- Description: Adds granular permission system with role templates
-- =============================================

-- Start transaction
BEGIN;

-- =============================================
-- STEP 1: Add new columns to users table
-- =============================================

ALTER TABLE users 
ADD COLUMN IF NOT EXISTS permission_version INTEGER DEFAULT 1,
ADD COLUMN IF NOT EXISTS permissions_granular JSONB DEFAULT '{}'::jsonb,
ADD COLUMN IF NOT EXISTS role_template VARCHAR(50);

-- Create index for faster permission lookups
CREATE INDEX IF NOT EXISTS idx_users_permissions_granular ON users USING gin(permissions_granular);
CREATE INDEX IF NOT EXISTS idx_users_role_template ON users(role_template);

-- =============================================
-- STEP 2: Migration Function
-- =============================================

CREATE OR REPLACE FUNCTION migrate_to_granular_permissions()
RETURNS text AS $$
DECLARE
    user_record RECORD;
    new_permissions JSONB;
    migrated_count INTEGER := 0;
    skipped_count INTEGER := 0;
    default_menu_permissions JSONB;
    default_customer_permissions JSONB;
    default_branch_permissions JSONB;
    default_table_permissions JSONB;
BEGIN
    -- Loop through users that haven't been migrated (permission_version = 1 or NULL)
    FOR user_record IN 
        SELECT id, role, permissions, branch_permissions, name
        FROM users 
        WHERE (permission_version = 1 OR permission_version IS NULL)
        AND is_active = true
    LOOP
        -- Initialize empty permissions object
        new_permissions = '{}'::jsonb;
        
        -- =============================================
        -- POS PERMISSIONS
        -- =============================================
        IF user_record.permissions->>'pos' = 'true' OR user_record.role IN ('admin', 'manager', 'cashier', 'waiter') THEN
            new_permissions = new_permissions || jsonb_build_object(
                'pos.view_menu', true,
                'pos.add_to_cart', true,
                'pos.process_payment', true,
                'pos.void_transaction', (user_record.role IN ('admin', 'manager', 'supervisor', 'cashier_senior')),
                'pos.apply_discount', (user_record.role IN ('admin', 'manager', 'supervisor', 'cashier_senior')),
                'pos.manage_customers', true,
                'pos.view_orders', true,
                'pos.print_receipt', true
            );
        ELSE
            new_permissions = new_permissions || jsonb_build_object(
                'pos.view_menu', false,
                'pos.add_to_cart', false,
                'pos.process_payment', false,
                'pos.void_transaction', false,
                'pos.apply_discount', false,
                'pos.manage_customers', false,
                'pos.view_orders', false,
                'pos.print_receipt', false
            );
        END IF;
        
        -- =============================================
        -- KITCHEN PERMISSIONS
        -- =============================================
        IF user_record.permissions->>'kitchen' = 'true' OR user_record.role IN ('admin', 'manager', 'cook', 'chef') THEN
            new_permissions = new_permissions || jsonb_build_object(
                'kitchen.view_orders', true,
                'kitchen.update_status', true,
                'kitchen.print_tickets', true,
                'kitchen.add_notes', (user_record.role IN ('admin', 'manager', 'chef'))
            );
        ELSE
            new_permissions = new_permissions || jsonb_build_object(
                'kitchen.view_orders', false,
                'kitchen.update_status', false,
                'kitchen.print_tickets', false,
                'kitchen.add_notes', false
            );
        END IF;
        
        -- =============================================
        -- INVENTORY PERMISSIONS
        -- =============================================
        IF user_record.permissions->>'inventory' = 'true' OR user_record.role IN ('admin', 'manager', 'stock_manager') THEN
            new_permissions = new_permissions || jsonb_build_object(
                'inventory.view', true,
                'inventory.add', (user_record.role IN ('admin', 'manager', 'stock_manager')),
                'inventory.edit', (user_record.role IN ('admin', 'manager', 'stock_manager')),
                'inventory.delete', (user_record.role = 'admin'),
                'inventory.receive', true,
                'inventory.adjust', (user_record.role IN ('admin', 'manager', 'stock_manager')),
                'inventory.view_transactions', true,
                'inventory.export', (user_record.role IN ('admin', 'manager', 'stock_manager')),
                'inventory.set_reorder', (user_record.role IN ('admin', 'manager', 'stock_manager'))
            );
        ELSIF user_record.role = 'stock_assistant' THEN
            new_permissions = new_permissions || jsonb_build_object(
                'inventory.view', true,
                'inventory.add', false,
                'inventory.edit', false,
                'inventory.delete', false,
                'inventory.receive', true,
                'inventory.adjust', false,
                'inventory.view_transactions', true,
                'inventory.export', false,
                'inventory.set_reorder', false
            );
        ELSE
            new_permissions = new_permissions || jsonb_build_object(
                'inventory.view', false,
                'inventory.add', false,
                'inventory.edit', false,
                'inventory.delete', false,
                'inventory.receive', false,
                'inventory.adjust', false,
                'inventory.view_transactions', false,
                'inventory.export', false,
                'inventory.set_reorder', false
            );
        END IF;
        
        -- =============================================
        -- REPORTS PERMISSIONS
        -- =============================================
        IF user_record.permissions->>'reports' = 'true' OR user_record.role IN ('admin', 'manager', 'accountant', 'auditor') THEN
            new_permissions = new_permissions || jsonb_build_object(
                'reports.view_sales', true,
                'reports.view_inventory', (user_record.role IN ('admin', 'manager', 'stock_manager')),
                'reports.view_customers', true,
                'reports.view_staff', (user_record.role IN ('admin', 'manager')),
                'reports.view_financial', (user_record.role IN ('admin', 'manager', 'accountant')),
                'reports.export', (user_record.role IN ('admin', 'manager', 'accountant')),
                'reports.print', true,
                'reports.view_clv', (user_record.role IN ('admin', 'manager', 'accountant'))
            );
        ELSE
            new_permissions = new_permissions || jsonb_build_object(
                'reports.view_sales', false,
                'reports.view_inventory', false,
                'reports.view_customers', false,
                'reports.view_staff', false,
                'reports.view_financial', false,
                'reports.export', false,
                'reports.print', false,
                'reports.view_clv', false
            );
        END IF;
        
        -- =============================================
        -- SETTINGS PERMISSIONS
        -- =============================================
        IF user_record.permissions->>'settings' = 'true' OR user_record.role = 'admin' THEN
            new_permissions = new_permissions || jsonb_build_object(
                'settings.restaurant', (user_record.role = 'admin'),
                'settings.tax', (user_record.role = 'admin'),
                'settings.currency', (user_record.role IN ('admin', 'manager')),
                'settings.hardware', (user_record.role = 'admin'),
                'settings.language', true,
                'settings.security', (user_record.role = 'admin'),
                'settings.backup', (user_record.role = 'admin')
            );
        ELSE
            new_permissions = new_permissions || jsonb_build_object(
                'settings.restaurant', false,
                'settings.tax', false,
                'settings.currency', false,
                'settings.hardware', false,
                'settings.language', true,
                'settings.security', false,
                'settings.backup', false
            );
        END IF;
        
        -- =============================================
        -- USER MANAGEMENT PERMISSIONS
        -- =============================================
        IF user_record.permissions->>'manageUsers' = 'true' OR user_record.role = 'admin' THEN
            new_permissions = new_permissions || jsonb_build_object(
                'users.view', true,
                'users.create', (user_record.role = 'admin'),
                'users.edit', (user_record.role = 'admin'),
                'users.delete', (user_record.role = 'admin'),
                'users.reset_pin', (user_record.role = 'admin'),
                'users.assign_permissions', (user_record.role = 'admin'),
                'users.manage_branch_access', (user_record.role = 'admin')
            );
        ELSE
            new_permissions = new_permissions || jsonb_build_object(
                'users.view', false,
                'users.create', false,
                'users.edit', false,
                'users.delete', false,
                'users.reset_pin', false,
                'users.assign_permissions', false,
                'users.manage_branch_access', false
            );
        END IF;
        
        -- =============================================
        -- MENU PERMISSIONS
        -- =============================================
        IF user_record.role IN ('admin', 'manager') THEN
            default_menu_permissions = jsonb_build_object(
                'menu.view', true,
                'menu.create', true,
                'menu.edit', true,
                'menu.delete', (user_record.role = 'admin'),
                'menu.manage_recipes', true
            );
        ELSIF user_record.role = 'chef' THEN
            default_menu_permissions = jsonb_build_object(
                'menu.view', true,
                'menu.create', true,
                'menu.edit', true,
                'menu.delete', false,
                'menu.manage_recipes', true
            );
        ELSE
            default_menu_permissions = jsonb_build_object(
                'menu.view', true,
                'menu.create', false,
                'menu.edit', false,
                'menu.delete', false,
                'menu.manage_recipes', false
            );
        END IF;
        new_permissions = new_permissions || default_menu_permissions;
        
        -- =============================================
        -- CUSTOMER PERMISSIONS
        -- =============================================
        IF user_record.role IN ('admin', 'manager') THEN
            default_customer_permissions = jsonb_build_object(
                'customers.view', true,
                'customers.create', true,
                'customers.edit', true,
                'customers.delete', (user_record.role = 'admin'),
                'customers.manage_points', (user_record.role IN ('admin', 'manager')),
                'customers.view_clv', true,
                'customers.export', true
            );
        ELSE
            default_customer_permissions = jsonb_build_object(
                'customers.view', true,
                'customers.create', true,
                'customers.edit', false,
                'customers.delete', false,
                'customers.manage_points', false,
                'customers.view_clv', false,
                'customers.export', false
            );
        END IF;
        new_permissions = new_permissions || default_customer_permissions;
        
        -- =============================================
        -- BRANCH PERMISSIONS
        -- =============================================
        IF user_record.role = 'admin' THEN
            default_branch_permissions = jsonb_build_object(
                'branches.view', true,
                'branches.create', true,
                'branches.edit', true,
                'branches.delete', true,
                'branches.switch', true,
                'branches.view_all', true
            );
        ELSIF user_record.role = 'manager' THEN
            default_branch_permissions = jsonb_build_object(
                'branches.view', true,
                'branches.create', false,
                'branches.edit', false,
                'branches.delete', false,
                'branches.switch', true,
                'branches.view_all', true
            );
        ELSE
            -- Use existing branch_permissions or defaults
            default_branch_permissions = jsonb_build_object(
                'branches.view', COALESCE((user_record.branch_permissions->>'viewAllBranches')::boolean, false),
                'branches.create', false,
                'branches.edit', false,
                'branches.delete', false,
                'branches.switch', COALESCE((user_record.branch_permissions->>'canSwitchBranch')::boolean, false),
                'branches.view_all', COALESCE((user_record.branch_permissions->>'viewAllBranches')::boolean, false)
            );
        END IF;
        new_permissions = new_permissions || default_branch_permissions;
        
        -- =============================================
        -- TABLE PERMISSIONS
        -- =============================================
        IF user_record.role IN ('admin', 'manager', 'supervisor', 'waiter') THEN
            default_table_permissions = jsonb_build_object(
                'tables.view', true,
                'tables.create', (user_record.role = 'admin'),
                'tables.edit', (user_record.role = 'admin'),
                'tables.delete', (user_record.role = 'admin'),
                'tables.manage_status', true
            );
        ELSE
            default_table_permissions = jsonb_build_object(
                'tables.view', false,
                'tables.create', false,
                'tables.edit', false,
                'tables.delete', false,
                'tables.manage_status', false
            );
        END IF;
        new_permissions = new_permissions || default_table_permissions;
        
        -- Update user with new granular permissions
        UPDATE users 
        SET 
            permissions_granular = new_permissions,
            permission_version = 2,
            role_template = user_record.role
        WHERE id = user_record.id;
        
        migrated_count := migrated_count + 1;
        
        RAISE NOTICE '✓ Migrated user: % (ID: %, Role: %)', user_record.name, user_record.id, user_record.role;
        
    END LOOP;
    
    -- Count skipped users (already migrated)
    SELECT COUNT(*) INTO skipped_count 
    FROM users 
    WHERE permission_version = 2;
    
    RETURN format('Migration completed! Migrated: %s users, Already migrated: %s users', 
                  migrated_count, skipped_count);
END;
$$ LANGUAGE plpgsql;

-- =============================================
-- STEP 3: Permission Helper Function
-- =============================================

CREATE OR REPLACE FUNCTION user_has_permission(
    p_user_id INTEGER,
    p_permission VARCHAR(100)
)
RETURNS BOOLEAN AS $$
DECLARE
    v_role VARCHAR(50);
    v_permissions JSONB;
BEGIN
    -- Get user role and permissions
    SELECT role, permissions_granular INTO v_role, v_permissions
    FROM users WHERE id = p_user_id;
    
    -- Admin has all permissions
    IF v_role = 'admin' THEN
        RETURN TRUE;
    END IF;
    
    -- Check if permissions_granular is null (legacy user)
    IF v_permissions IS NULL THEN
        RETURN FALSE;
    END IF;
    
    -- Check the specific permission
    RETURN COALESCE((v_permissions->>p_permission)::boolean, FALSE);
END;
$$ LANGUAGE plpgsql;

-- =============================================
-- STEP 4: User Creation with Template Function
-- =============================================

CREATE OR REPLACE FUNCTION create_user_with_template(
    p_name VARCHAR(255),
    p_pin_hash VARCHAR(64),
    p_email VARCHAR(255),
    p_role_template VARCHAR(50),
    p_branch_id INTEGER DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_user_id INTEGER;
    v_template_permissions JSONB;
    v_role VARCHAR(50);
BEGIN
    -- Determine role based on template
    v_role := CASE 
        WHEN p_role_template IN ('admin', 'manager', 'supervisor', 'cashier', 'cashier_senior', 
                                  'cook', 'chef', 'stock_manager', 'stock_assistant', 
                                  'waiter', 'bartender', 'accountant', 'auditor') 
        THEN p_role_template
        ELSE 'staff'
    END;
    
    -- Define permission templates based on role
    v_template_permissions := CASE p_role_template
        -- Admin: Full access
        WHEN 'admin' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', true, 'pos.apply_discount', true, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', true, 'kitchen.update_status', true, 'kitchen.print_tickets', true,
            'kitchen.add_notes', true,
            'inventory.view', true, 'inventory.add', true, 'inventory.edit', true, 'inventory.delete', true,
            'inventory.receive', true, 'inventory.adjust', true, 'inventory.view_transactions', true,
            'inventory.export', true, 'inventory.set_reorder', true,
            'reports.view_sales', true, 'reports.view_inventory', true, 'reports.view_customers', true,
            'reports.view_staff', true, 'reports.view_financial', true, 'reports.export', true,
            'reports.print', true, 'reports.view_clv', true,
            'settings.restaurant', true, 'settings.tax', true, 'settings.currency', true,
            'settings.hardware', true, 'settings.language', true, 'settings.security', true,
            'settings.backup', true,
            'users.view', true, 'users.create', true, 'users.edit', true, 'users.delete', true,
            'users.reset_pin', true, 'users.assign_permissions', true, 'users.manage_branch_access', true,
            'menu.view', true, 'menu.create', true, 'menu.edit', true, 'menu.delete', true,
            'menu.manage_recipes', true,
            'customers.view', true, 'customers.create', true, 'customers.edit', true, 'customers.delete', true,
            'customers.manage_points', true, 'customers.view_clv', true, 'customers.export', true,
            'branches.view', true, 'branches.create', true, 'branches.edit', true, 'branches.delete', true,
            'branches.switch', true, 'branches.view_all', true,
            'tables.view', true, 'tables.create', true, 'tables.edit', true, 'tables.delete', true,
            'tables.manage_status', true
        )
        
        -- Manager: Full operational access
        WHEN 'manager' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', true, 'pos.apply_discount', true, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', true, 'kitchen.update_status', true, 'kitchen.print_tickets', true,
            'kitchen.add_notes', true,
            'inventory.view', true, 'inventory.add', true, 'inventory.edit', true, 'inventory.delete', false,
            'inventory.receive', true, 'inventory.adjust', true, 'inventory.view_transactions', true,
            'inventory.export', true, 'inventory.set_reorder', true,
            'reports.view_sales', true, 'reports.view_inventory', true, 'reports.view_customers', true,
            'reports.view_staff', true, 'reports.view_financial', true, 'reports.export', true,
            'reports.print', true, 'reports.view_clv', true,
            'settings.restaurant', true, 'settings.tax', true, 'settings.currency', true,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', true, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', true, 'menu.edit', true, 'menu.delete', false,
            'menu.manage_recipes', true,
            'customers.view', true, 'customers.create', true, 'customers.edit', true, 'customers.delete', false,
            'customers.manage_points', true, 'customers.view_clv', true, 'customers.export', true,
            'branches.view', true, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', true, 'branches.view_all', true,
            'tables.view', true, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', true
        )
        
        -- Supervisor: Oversee operations
        WHEN 'supervisor' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', true, 'pos.apply_discount', true, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', true, 'kitchen.update_status', true, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', true, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', true,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', true, 'reports.view_inventory', false, 'reports.view_customers', true,
            'reports.view_staff', true, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', true, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', true, 'customers.edit', true, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', true, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', true, 'branches.view_all', false,
            'tables.view', true, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', true
        )
        
        -- Cashier: POS operations only
        WHEN 'cashier' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', true, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', true, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', true
        )
        
        -- Senior Cashier: Can void and discount
        WHEN 'cashier_senior' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', true, 'pos.apply_discount', true, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', true, 'customers.edit', true, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', true, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', true
        )
        
        -- Cook: Kitchen only
        WHEN 'cook' THEN jsonb_build_object(
            'pos.view_menu', false, 'pos.add_to_cart', false, 'pos.process_payment', false,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', false,
            'pos.view_orders', false, 'pos.print_receipt', false,
            'kitchen.view_orders', true, 'kitchen.update_status', true, 'kitchen.print_tickets', true,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', false, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', false, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', false, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
        
        -- Chef: Kitchen with inventory viewing
        WHEN 'chef' THEN jsonb_build_object(
            'pos.view_menu', false, 'pos.add_to_cart', false, 'pos.process_payment', false,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', false,
            'pos.view_orders', false, 'pos.print_receipt', false,
            'kitchen.view_orders', true, 'kitchen.update_status', true, 'kitchen.print_tickets', true,
            'kitchen.add_notes', true,
            'inventory.view', true, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', true,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', true, 'menu.edit', true, 'menu.delete', false,
            'menu.manage_recipes', true,
            'customers.view', false, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', false, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
        
        -- Stock Manager: Full inventory control
        WHEN 'stock_manager' THEN jsonb_build_object(
            'pos.view_menu', false, 'pos.add_to_cart', false, 'pos.process_payment', false,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', false,
            'pos.view_orders', false, 'pos.print_receipt', false,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', true, 'inventory.add', true, 'inventory.edit', true, 'inventory.delete', false,
            'inventory.receive', true, 'inventory.adjust', true, 'inventory.view_transactions', true,
            'inventory.export', true, 'inventory.set_reorder', true,
            'reports.view_inventory', true, 'reports.view_sales', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', true,
            'customers.view', false, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', false, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
        
        -- Stock Assistant: Basic inventory operations
        WHEN 'stock_assistant' THEN jsonb_build_object(
            'pos.view_menu', false, 'pos.add_to_cart', false, 'pos.process_payment', false,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', false,
            'pos.view_orders', false, 'pos.print_receipt', false,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', true, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', true, 'inventory.adjust', false, 'inventory.view_transactions', true,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_inventory', true, 'reports.view_sales', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', false, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', false, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', false, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
        
        -- Waiter: POS and table management
        WHEN 'waiter' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', true, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', true, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', true
        )
        
        -- Bartender: Drinks menu only
        WHEN 'bartender' THEN jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', true, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', false, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
        
        -- Accountant: Financial reports only
        WHEN 'accountant' THEN jsonb_build_object(
            'pos.view_menu', false, 'pos.add_to_cart', false, 'pos.process_payment', false,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', false,
            'pos.view_orders', true, 'pos.print_receipt', false,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', true, 'reports.view_inventory', false, 'reports.view_customers', true,
            'reports.view_staff', false, 'reports.view_financial', true, 'reports.export', true,
            'reports.print', true, 'reports.view_clv', true,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', false, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', true, 'customers.export', true,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', false, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
        
        -- Auditor: View-only access
        WHEN 'auditor' THEN jsonb_build_object(
            'pos.view_orders', true,
            'inventory.view', true, 'inventory.view_transactions', true,
            'reports.view_sales', true, 'reports.view_inventory', true, 'reports.view_customers', true,
            'reports.view_staff', true, 'reports.view_financial', true,
            'customers.view', true,
            'branches.view', true
        )
        
        -- Default: Staff with basic POS
        ELSE jsonb_build_object(
            'pos.view_menu', true, 'pos.add_to_cart', true, 'pos.process_payment', true,
            'pos.void_transaction', false, 'pos.apply_discount', false, 'pos.manage_customers', true,
            'pos.view_orders', true, 'pos.print_receipt', true,
            'kitchen.view_orders', false, 'kitchen.update_status', false, 'kitchen.print_tickets', false,
            'kitchen.add_notes', false,
            'inventory.view', false, 'inventory.add', false, 'inventory.edit', false, 'inventory.delete', false,
            'inventory.receive', false, 'inventory.adjust', false, 'inventory.view_transactions', false,
            'inventory.export', false, 'inventory.set_reorder', false,
            'reports.view_sales', false, 'reports.view_inventory', false, 'reports.view_customers', false,
            'reports.view_staff', false, 'reports.view_financial', false, 'reports.export', false,
            'reports.print', false, 'reports.view_clv', false,
            'settings.restaurant', false, 'settings.tax', false, 'settings.currency', false,
            'settings.hardware', false, 'settings.language', true, 'settings.security', false,
            'settings.backup', false,
            'users.view', false, 'users.create', false, 'users.edit', false, 'users.delete', false,
            'users.reset_pin', false, 'users.assign_permissions', false, 'users.manage_branch_access', false,
            'menu.view', true, 'menu.create', false, 'menu.edit', false, 'menu.delete', false,
            'menu.manage_recipes', false,
            'customers.view', true, 'customers.create', true, 'customers.edit', false, 'customers.delete', false,
            'customers.manage_points', false, 'customers.view_clv', false, 'customers.export', false,
            'branches.view', false, 'branches.create', false, 'branches.edit', false, 'branches.delete', false,
            'branches.switch', false, 'branches.view_all', false,
            'tables.view', true, 'tables.create', false, 'tables.edit', false, 'tables.delete', false,
            'tables.manage_status', false
        )
    END CASE;
    
    -- Insert the new user
    INSERT INTO users (name, pin_hash, email, role, permissions_granular, role_template, branch_id, permission_version)
    VALUES (p_name, p_pin_hash, p_email, v_role, v_template_permissions, p_role_template, p_branch_id, 2)
    RETURNING id INTO v_user_id;
    
    RETURN v_user_id;
END;
$$ LANGUAGE plpgsql;

-- =============================================
-- STEP 5: View for Permission Summary
-- =============================================

CREATE OR REPLACE VIEW user_permissions_summary AS
SELECT 
    u.id,
    u.name,
    u.email,
    u.role,
    u.role_template,
    u.permission_version,
    jsonb_object_keys(u.permissions_granular) as permission_key,
    (u.permissions_granular->>jsonb_object_keys(u.permissions_granular))::boolean as permission_value
FROM users u
WHERE u.permissions_granular IS NOT NULL AND u.permissions_granular != '{}'::jsonb;

-- =============================================
-- STEP 6: Run Migration (Uncomment to run)
-- =============================================

-- This will migrate all existing users to use granular permissions
DO $$
DECLARE
    result text;
BEGIN
    SELECT migrate_to_granular_permissions() INTO result;
    RAISE NOTICE '%', result;
END $$;

-- =============================================
-- COMMIT TRANSACTION
-- =============================================

COMMIT;

-- =============================================
-- MIGRATION COMPLETE
-- =============================================
DO $$
BEGIN
    RAISE NOTICE '==========================================';
    RAISE NOTICE '✅ Migration 002 completed successfully!';
    RAISE NOTICE '✅ Added: permission_version, permissions_granular, role_template';
    RAISE NOTICE '✅ Added: migrate_to_granular_permissions() function';
    RAISE NOTICE '✅ Added: user_has_permission() helper function';
    RAISE NOTICE '✅ Added: create_user_with_template() function';
    RAISE NOTICE '✅ Added: user_permissions_summary view';
    RAISE NOTICE '✅ Migrated existing users to granular permissions';
    RAISE NOTICE '==========================================';
END $$;