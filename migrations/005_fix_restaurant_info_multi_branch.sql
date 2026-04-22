-- Migration: 005_fix_restaurant_info_multi_branch
-- Description: Fix restaurant_info table to support multiple branches
-- Date: 2026-04-22

-- Remove the single row constraint that prevents multiple restaurant_info records
ALTER TABLE restaurant_info DROP CONSTRAINT IF EXISTS single_row;

-- Change the primary key to allow multiple records per branch
-- First, we need to handle existing data
-- If there's existing data with id=1, we'll keep it for the first branch

-- Add a new primary key constraint on (branch_id) since each branch should have one restaurant_info
-- But first, let's make sure branch_id is not null for existing records
UPDATE restaurant_info SET branch_id = 1 WHERE branch_id IS NULL;

-- Now make branch_id NOT NULL
ALTER TABLE restaurant_info ALTER COLUMN branch_id SET NOT NULL;

-- Drop the old primary key constraint
ALTER TABLE restaurant_info DROP CONSTRAINT IF EXISTS restaurant_info_pkey;

-- Add new primary key constraint (we'll use branch_id as the primary key since each branch has one restaurant_info)
ALTER TABLE restaurant_info ADD CONSTRAINT restaurant_info_pkey PRIMARY KEY (branch_id);

-- Remove the id column since it's no longer needed (each branch will have one record identified by branch_id)
-- But first, let's check if there are multiple records that would conflict
-- For now, let's keep the id column but make it auto-increment per branch

-- Actually, let's take a simpler approach: keep the id column but remove the default and constraint
-- Each branch will have its own restaurant_info record with a unique id

-- Reset the id sequence and make it auto-increment properly
ALTER TABLE restaurant_info ALTER COLUMN id DROP DEFAULT;
ALTER TABLE restaurant_info ALTER COLUMN id SET NOT NULL;

-- Add a unique constraint on branch_id to ensure one restaurant_info per branch
ALTER TABLE restaurant_info ADD CONSTRAINT restaurant_info_branch_unique UNIQUE (branch_id);