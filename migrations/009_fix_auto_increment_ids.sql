-- Migration 009: Fix auto-increment sequences
-- Fixes BUG #13 (branch creation PK conflict) and BUG #15 (user creation PK conflict)

-- Fix users table: ensure sequence exists and is owned by id column
DO $$
BEGIN
    -- Create sequence if it doesn't exist
    IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = 'users_id_seq') THEN
        CREATE SEQUENCE users_id_seq;
    END IF;
    
    -- Set column default to use sequence
    ALTER TABLE users ALTER COLUMN id SET DEFAULT nextval('users_id_seq');
    
    -- Set sequence ownership
    ALTER SEQUENCE users_id_seq OWNED BY users.id;
    
    -- Restart sequence from max(id) + 1
    PERFORM setval('users_id_seq', COALESCE((SELECT MAX(id) FROM users), 0) + 1);
END $$;

-- Fix restaurant_info table: use branch_id as id for new branches
-- The original schema has id INTEGER PRIMARY KEY DEFAULT 1 (not auto-increment)
-- We change it to SERIAL for proper auto-increment
DO $$
BEGIN
    -- Create sequence if it doesn't exist
    IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = 'restaurant_info_id_seq') THEN
        CREATE SEQUENCE restaurant_info_id_seq;
    END IF;
    
    -- Set column default to use sequence
    ALTER TABLE restaurant_info ALTER COLUMN id SET DEFAULT nextval('restaurant_info_id_seq');
    
    -- Set sequence ownership
    ALTER SEQUENCE restaurant_info_id_seq OWNED BY restaurant_info.id;
    
    -- Restart sequence from max(id) + 1
    PERFORM setval('restaurant_info_id_seq', COALESCE((SELECT MAX(id) FROM restaurant_info), 0) + 1);
END $$;
