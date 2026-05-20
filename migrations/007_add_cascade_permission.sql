-- =============================================
-- MIGRATION: Add cascade delete permission
-- Date: 2026-05-11
-- Description: Add tables.delete_cascade permission to admin users
-- =============================================

-- Add cascade delete permission to admin users
UPDATE users 
SET permissions_granular = permissions_granular || '{"tables.delete_cascade": true}'::jsonb
WHERE role = 'admin';

-- Ensure manager and other roles do NOT have cascade permission
UPDATE users 
SET permissions_granular = permissions_granular || '{"tables.delete_cascade": false}'::jsonb
WHERE role NOT IN ('admin');

-- Log the migration
INSERT INTO audit_logs (id, timestamp, username, action, details, ip, branch_id)
SELECT 
    EXTRACT(EPOCH FROM NOW()) * 1000,
    NOW()::text,
    'system',
    'MIGRATION',
    'Added tables.delete_cascade permission to admin users',
    '127.0.0.1',
    NULL
WHERE NOT EXISTS (
    SELECT 1 FROM audit_logs WHERE action = 'MIGRATION' AND details LIKE '%tables.delete_cascade%'
);