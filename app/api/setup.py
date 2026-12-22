"""First-run setup wizard endpoints."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('setup', __name__)

@bp.route('/api/setup/status', methods=['GET'])
def get_setup_status():
    """Check if system has been set up"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'has_users': False}), 200
        
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) as count FROM users")
        result = cur.fetchone()
        count = result['count'] if result else 0
        cur.close()
        
        return jsonify({'has_users': count > 0})
        
    except Exception as e:
        logger.error(f"Error checking setup status: {e}")
        return jsonify({'has_users': False}), 200
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/setup/init', methods=['POST'])
def initialize_system():
    """Initialize system with admin user and restaurant info"""
    conn = None
    try:
        data = request.json
        
        # GET THE SETUP OPTION FROM FRONTEND
        setup_option = data.get('setupOption', 'empty')
        
        # Validate admin data
        admin_data = data.get('admin', {})
        pin = admin_data.get('pin')
        name = admin_data.get('name', '').strip()
        
        # Validate required fields
        if not name:
            return jsonify({'success': False, 'error': 'Admin name is required'}), 400
        
        # Validate PIN
        is_valid, error = Validator.validate_pin(pin)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Start transaction
        conn.autocommit = False
        
        try:
            pin_hash = hash_pin(pin)
            
            # Get restaurant info from request
            restaurant = data.get('restaurant', {})
            restaurant_name = restaurant.get('name', '').strip()
            if not restaurant_name:
                restaurant_name = "My Restaurant"
            
            # =============================================
            # STEP 1: CREATE BRANCH
            # =============================================
            
            # Generate branch code
            words = restaurant_name.split()
            if len(words) >= 2:
                branch_code = (words[0][0] + words[1][0]).upper() + '-001'
            else:
                branch_code = 'MAIN-001'
            
            # Delete any existing default branch to ensure clean state
            cur.execute("DELETE FROM branches WHERE is_default = TRUE")
            
            # Create the branch
            cur.execute("""
                INSERT INTO branches (name, code, address, phone, email, manager, is_default, settings)
                VALUES (%s, %s, %s, %s, %s, %s, TRUE, %s::jsonb)
                RETURNING id
            """, (
                restaurant_name,
                branch_code,
                restaurant.get('address', ''),
                restaurant.get('phone', ''),
                admin_data.get('email', ''),
                name,
                json.dumps({})
            ))
            
            branch_id = cur.fetchone()['id']
            logger.info(f"✅ Created branch: {restaurant_name} (ID: {branch_id})")
            
            # Give the first branch a default kitchen station. Guarded in a
            # savepoint so setup still works before migration 011 runs.
            cur.execute("SAVEPOINT kitchen_station_seed")
            try:
                cur.execute("""
                    INSERT INTO kitchen_stations (branch_id, name, code, sort_order, is_default, is_active)
                    VALUES (%s, 'Kitchen', 'MAIN', 0, TRUE, TRUE)
                    ON CONFLICT DO NOTHING
                """, (branch_id,))
            except Exception as station_error:
                logger.warning(f"Could not create the default kitchen station for branch {branch_id}: {station_error}")
                cur.execute("ROLLBACK TO SAVEPOINT kitchen_station_seed")
            cur.execute("RELEASE SAVEPOINT kitchen_station_seed")
            
            # =============================================
            # STEP 2: CREATE RESTAURANT INFO
            # =============================================
            
            cur.execute("""
                INSERT INTO restaurant_info (name, address, city, state, zip, phone, tax_rate, branch_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (branch_id) DO UPDATE SET
                name = EXCLUDED.name,
                address = EXCLUDED.address,
                city = EXCLUDED.city,
                state = EXCLUDED.state,
                zip = EXCLUDED.zip,
                phone = EXCLUDED.phone,
                tax_rate = EXCLUDED.tax_rate
            """, (
                restaurant_name,
                restaurant.get('address', ''),
                restaurant.get('city', ''),
                restaurant.get('state', ''),
                restaurant.get('zip', ''),
                restaurant.get('phone', ''),
                float(restaurant.get('taxRate', 16.0)),
                branch_id
            ))
            
            # =============================================
            # STEP 3: CREATE ADMIN USER - CRITICAL FIX
            # =============================================
            
            # First, delete any existing user with id=1 to ensure clean state
            cur.execute("DELETE FROM users WHERE id = 1")
            
            # Create admin user with proper permissions
            cur.execute("""
                INSERT INTO users (id, name, pin_hash, email, role, permissions, permissions_granular, role_template, branch_id, is_active, created_at, updated_at)
                VALUES (1, %s, %s, %s, 'admin', %s::jsonb, %s::jsonb, 'admin', %s, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                RETURNING id
            """, (
                name,
                pin_hash,
                admin_data.get('email', ''),
                json.dumps({
                    'pos': True,
                    'kitchen': True,
                    'inventory': True,
                    'reports': True,
                    'settings': True,
                    'manageUsers': True
                }),
                json.dumps({}),  # Empty granular permissions for now
                branch_id
            ))
            
            user_id = cur.fetchone()['id']
            logger.info(f"✅ Created admin user: {name} (ID: {user_id})")
            
            # =============================================
            # STEP 4: ADD SAMPLE DATA BASED ON OPTION
            # =============================================
            
            if setup_option == 'demo':
                logger.info("📋 Adding DEMO menu items...")
                default_menu_items = [
                    ('Nyama Choma', 800.00, 'Mains'),
                    ('Ugali', 150.00, 'Sides'),
                    ('Sukuma Wiki', 120.00, 'Sides'),
                    ('Kachumbari', 100.00, 'Appetizers'),
                    ('Soda', 80.00, 'Drinks'),
                ]
                for item_name, item_price, item_category in default_menu_items:
                    cur.execute("""
                        INSERT INTO menu_items (name, price, category, branch_id)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT (name, branch_id) DO NOTHING
                    """, (item_name, item_price, item_category, branch_id))
                logger.info(f"✅ Added {len(default_menu_items)} demo menu items")
                
                logger.info("📦 Adding DEMO inventory items...")
                default_inventory = [
                    ('Beef', 50.0, 'kg', 10, 500.00),
                    ('Maize Flour', 100.0, 'kg', 20, 120.00),
                    ('Sukuma Wiki', 30.0, 'bunch', 5, 50.00),
                ]
                for inv_name, inv_stock, inv_unit, inv_reorder, inv_cost in default_inventory:
                    cur.execute("""
                        INSERT INTO inventory_items (name, stock, unit, reorder, cost, branch_id)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (name, branch_id) DO NOTHING
                    """, (inv_name, inv_stock, inv_unit, inv_reorder, inv_cost, branch_id))
                logger.info(f"✅ Added {len(default_inventory)} demo inventory items")
                
            elif setup_option == 'minimal':
                logger.info("📋 Adding MINIMAL menu items...")
                minimal_menu_items = [
                    ('Nyama Choma', 800.00, 'Mains'),
                    ('Ugali', 150.00, 'Sides'),
                ]
                for item_name, item_price, item_category in minimal_menu_items:
                    cur.execute("""
                        INSERT INTO menu_items (name, price, category, branch_id)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT DO NOTHING
                    """, (item_name, item_price, item_category, branch_id))
                logger.info(f"✅ Added {len(minimal_menu_items)} minimal menu items")
            
            # Commit everything
            conn.commit()
            
            logger.info(f"🎉 Setup completed successfully with option: {setup_option}")
            logger.info(f"   Admin user ID: {user_id}")
            logger.info(f"   Branch ID: {branch_id}")
            
            return jsonify({
                'success': True,
                'branch': {
                    'id': branch_id,
                    'name': restaurant_name,
                    'code': branch_code
                },
                'user': {
                    'id': user_id,
                    'name': name,
                    'role': 'admin'
                }
            })
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Setup transaction failed: {e}")
            import traceback
            traceback.print_exc()
            raise e
            
        finally:
            cur.close()
            
    except Exception as e:
        logger.error(f"Setup error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)
