
-- =============================================
-- Add missing columns to users table
-- =============================================

-- Add permissions_granular column (JSONB for granular permissions)
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS permissions_granular JSONB DEFAULT '{}'::jsonb;

-- Add role_template column (stores the original role template name)
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS role_template VARCHAR(50) DEFAULT NULL;

-- Add permission_version column (for tracking permission schema updates)
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS permission_version INTEGER DEFAULT 1;

-- Add branch_permissions column (for branch access control)
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS branch_permissions JSONB DEFAULT '{
    "viewAllBranches": false, 
    "canSwitchBranch": false, 
    "canManageBranches": false, 
    "assignedBranches": []
}'::jsonb;

-- Add last_branch_id column (remember last selected branch)
ALTER TABLE users 
ADD COLUMN IF NOT EXISTS last_branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;

-- Add index for faster permission lookups
CREATE INDEX IF NOT EXISTS idx_users_permissions_granular ON users USING gin(permissions_granular);
CREATE INDEX IF NOT EXISTS idx_users_branch_permissions ON users USING gin(branch_permissions);
CREATE INDEX IF NOT EXISTS idx_users_role_template ON users(role_template);
CREATE INDEX IF NOT EXISTS idx_users_last_branch ON users(last_branch_id);

-- =============================================
-- Update existing admin users with default granular permissions
-- =============================================

-- Set permission_version to 2 for all users
UPDATE users SET permission_version = 2 WHERE permission_version IS NULL;

-- For admin users, set all granular permissions to true
UPDATE users 
SET permissions_granular = (
    SELECT jsonb_object_agg(perm_key, true)
    FROM (
        SELECT DISTINCT perm_key
        FROM (
            VALUES 
                ('pos.view_menu'), ('pos.add_to_cart'), ('pos.process_payment'), ('pos.void_transaction'),
                ('pos.apply_discount'), ('pos.manage_customers'), ('pos.view_orders'), ('pos.print_receipt'),
                ('kitchen.view_orders'), ('kitchen.update_status'), ('kitchen.print_tickets'), ('kitchen.add_notes'),
                ('inventory.view'), ('inventory.add'), ('inventory.edit'), ('inventory.delete'),
                ('inventory.receive'), ('inventory.adjust'), ('inventory.view_transactions'), ('inventory.export'),
                ('inventory.set_reorder'), ('reports.view_sales'), ('reports.view_inventory'), ('reports.view_customers'),
                ('reports.view_staff'), ('reports.view_financial'), ('reports.export'), ('reports.print'),
                ('reports.view_clv'), ('settings.restaurant'), ('settings.tax'), ('settings.currency'),
                ('settings.hardware'), ('settings.language'), ('settings.security'), ('settings.backup'),
                ('users.view'), ('users.create'), ('users.edit'), ('users.delete'), ('users.reset_pin'),
                ('users.assign_permissions'), ('users.manage_branch_access'), ('menu.view'), ('menu.create'),
                ('menu.edit'), ('menu.delete'), ('menu.manage_recipes'), ('customers.view'), ('customers.create'),
                ('customers.edit'), ('customers.delete'), ('customers.manage_points'), ('customers.view_clv'),
                ('customers.export'), ('branches.view'), ('branches.create'), ('branches.edit'), ('branches.delete'),
                ('branches.switch'), ('branches.view_all'), ('tables.view'), ('tables.create'), ('tables.edit'),
                ('tables.delete'), ('tables.delete_cascade'), ('tables.manage_status')
        ) AS perms(perm_key)
    ) AS all_perms
)
WHERE role = 'admin' AND (permissions_granular IS NULL OR permissions_granular = '{}'::jsonb);

-- For manager users, set appropriate granular permissions
UPDATE users 
SET permissions_granular = '{
    "pos.view_menu": true, "pos.add_to_cart": true, "pos.process_payment": true, "pos.void_transaction": true,
    "pos.apply_discount": true, "pos.manage_customers": true, "pos.view_orders": true, "pos.print_receipt": true,
    "kitchen.view_orders": true, "kitchen.update_status": true, "kitchen.print_tickets": true, "kitchen.add_notes": true,
    "inventory.view": true, "inventory.add": true, "inventory.edit": true, "inventory.delete": true,
    "inventory.receive": true, "inventory.adjust": true, "inventory.view_transactions": true, "inventory.export": true,
    "inventory.set_reorder": true, "reports.view_sales": true, "reports.view_inventory": true, "reports.view_customers": true,
    "reports.view_staff": true, "reports.view_financial": true, "reports.export": true, "reports.print": true,
    "reports.view_clv": true, "settings.restaurant": true, "settings.tax": true, "settings.currency": true,
    "settings.hardware": true, "settings.language": true, "settings.security": true, "settings.backup": true,
    "users.view": true, "users.create": true, "users.edit": true, "users.delete": true, "users.reset_pin": true,
    "users.assign_permissions": true, "users.manage_branch_access": true, "menu.view": true, "menu.create": true,
    "menu.edit": true, "menu.delete": true, "menu.manage_recipes": true, "customers.view": true, "customers.create": true,
    "customers.edit": true, "customers.delete": true, "customers.manage_points": true, "customers.view_clv": true,
    "customers.export": true, "branches.view": true, "branches.create": true, "branches.edit": true, "branches.delete": true,
    "branches.switch": true, "branches.view_all": true, "tables.view": true, "tables.create": true, "tables.edit": true,
    "tables.delete": true, "tables.manage_status": true
}'::jsonb
WHERE role = 'manager' AND (permissions_granular IS NULL OR permissions_granular = '{}'::jsonb);

-- For staff/cashier users, set basic POS permissions
UPDATE users 
SET permissions_granular = '{
    "pos.view_menu": true, "pos.add_to_cart": true, "pos.process_payment": true, "pos.manage_customers": true,
    "pos.view_orders": true, "pos.print_receipt": true, "tables.view": true, "customers.view": true, "customers.create": true
}'::jsonb
WHERE role IN ('staff', 'cashier') AND (permissions_granular IS NULL OR permissions_granular = '{}'::jsonb);

-- For cook users, set kitchen permissions
UPDATE users 
SET permissions_granular = '{
    "kitchen.view_orders": true, "kitchen.update_status": true, "kitchen.print_tickets": true, "kitchen.add_notes": true
}'::jsonb
WHERE role = 'cook' AND (permissions_granular IS NULL OR permissions_granular = '{}'::jsonb);

-- =============================================
-- Add missing columns to daily_sales for M-Pesa integration
-- =============================================

ALTER TABLE daily_sales 
ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) DEFAULT 'pending',
ADD COLUMN IF NOT EXISTS mpesa_receipt VARCHAR(50),
ADD COLUMN IF NOT EXISTS mpesa_paid_at TIMESTAMP;

-- =============================================
-- Completion message
-- =============================================
DO $$
BEGIN
    RAISE NOTICE '========================================';
    RAISE NOTICE '✅ Migration completed successfully!';
    RAISE NOTICE '✅ Added granular permissions columns';
    RAISE NOTICE '✅ Updated existing users with default permissions';
    RAISE NOTICE '========================================';
END $$;