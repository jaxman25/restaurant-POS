"""POS orders, discounts and the order transaction."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers
from app.kitchen_routing import attach_stations, load_category_rules, station_for_item
from app.loyalty import (
    REASON_EARNED,
    REASON_REDEEMED,
    REDEEM_STEP,
    apply_points,
    points_for_amount,
    redemption_value,
    tier_discount_rate,
    tier_for,
)

bp = Blueprint('orders', __name__)

@bp.route('/api/pos/apply-discount', methods=['POST'])
@login_required
@any_granular_permission_required('pos.apply_discount', 'pos.void_transaction')
def apply_discount():
    """Apply discount to a POS order"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        order_id = data.get('order_id')
        try:
            discount_amount = float(data.get('discount_amount') or 0)
        except (TypeError, ValueError):
            return jsonify({'success': False, 'error': 'Invalid discount amount'}), 400

        if not order_id:
            return jsonify({'success': False, 'error': 'order_id is required'}), 400
        if discount_amount < 0:
            return jsonify({'success': False, 'error': 'Discount cannot be negative'}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        branch_id = session.get('branch_id')
        # order_id is the order_internal_id the sale endpoint hands out, which
        # is the kitchen order's id; the two sequences drift apart, so looking it
        # up in daily_sales directly only worked while they happened to line up.
        cur.execute("""
            SELECT ds.id, ds.total FROM daily_sales ds
            JOIN kitchen_orders ko ON ko.order_number = ds.order_number
            WHERE ko.id = %s AND ds.branch_id = %s
            FOR UPDATE OF ds
        """, (order_id, branch_id))
        sale = cur.fetchone()
        if not sale:
            cur.close()
            return jsonify({'success': False, 'error': 'Sale not found'}), 404

        # The amount used to be whatever the client sent, which could exceed the
        # sale and drive the total below zero.
        current_total = float(sale['total'] or 0)
        if discount_amount > current_total + 0.01:
            cur.close()
            return jsonify({
                'success': False,
                'error': f'Discount ({discount_amount:.2f}) exceeds the sale total ({current_total:.2f})'
            }), 400

        new_total = round(max(0, current_total - discount_amount), 2)
        cur.execute("""
            UPDATE daily_sales 
            SET loyalty_discount = %s,
                total = %s
            WHERE id = %s AND branch_id = %s
        """, (discount_amount, new_total, sale['id'], branch_id))
        conn.commit()
        cur.close()

        return jsonify({'success': True, 'total': new_total})

    except Exception as e:
        logger.error(f"Error applying discount: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/orders', methods=['POST'])
@login_required
@permission_required('pos.process_payment')
def create_order():
    """Create order with idempotency protection, table locking, and atomic transaction"""
    conn = None
    
    # Get idempotency key from request
    idempotency_key = generate_idempotency_key_from_request()
    
    # Check if already processed (database-backed)
    existing_order_id = idempotency_store.get(idempotency_key)
    if existing_order_id:
        logger.info(f"Idempotent request: {idempotency_key} already processed -> order {existing_order_id}")
        return jsonify({'success': True, 'order_id': existing_order_id, 'idempotent': True})
    
    # Generate a unique lock ID from the idempotency key
    lock_id = int(hashlib.md5(idempotency_key.encode()).hexdigest()[:8], 16)
    
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        conn.autocommit = False
        
        # Try to acquire advisory lock (PostgreSQL) - timeout after 5 seconds
        cur.execute("SELECT pg_try_advisory_lock(%s)", (lock_id,))
        locked = cur.fetchone()['pg_try_advisory_lock']
        
        if not locked:
            conn.rollback()
            return jsonify({
                'success': False, 
                'error': 'Order is being processed. Please try again.',
                'retry_after': 2
            }), 429
        
        try:
            # Process the order
            result = _process_order_transaction(request.get_json(silent=True) or {}, idempotency_key, conn)
            
            if result.get('success'):
                # Store in idempotency store with both IDs
                idempotency_store.set(
                    idempotency_key, 
                    result['order_internal_id'], 
                    result['order_id'],
                    session.get('user_id'),
                    session.get('branch_id')
                )
                conn.commit()
            else:
                conn.rollback()
            # A refused loyalty request answers 400; other failures keep 200.
            status_code = result.pop('status_code', 200)
            return jsonify(result), status_code
            
        except Exception as e:
            conn.rollback()
            logger.error(f"Order processing error: {e}")
            return jsonify({'success': False, 'error': str(e)}), 500
        finally:
            # Release the advisory lock
            try:
                cur.execute("SELECT pg_advisory_unlock(%s)", (lock_id,))
            except:
                pass
            
    except Exception as e:
        logger.error(f"Order creation error: {e}")
        import traceback
        traceback.print_exc()
        if conn:
            try:
                conn.rollback()
            except:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            try:
                conn.autocommit = True
            except:
                pass
            release_db_connection(conn)


def _process_order_transaction(data, idempotency_key, conn=None):
    """Process order with full transaction and server-side validation"""
    close_conn = False
    try:
        staff_name = session['user_name']
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return {'success': False, 'error': 'No branch selected'}
        
        if conn is None:
            conn = get_db_connection()
            close_conn = True
            if not conn:
                return {'success': False, 'error': 'Database connection failed'}
            conn.autocommit = False
        
        cur = conn.cursor()
        
        # =============================================
        # 1. SERVER-SIDE VALIDATION - RECALCULATE EVERYTHING
        # =============================================
        
        # Get current tax rate
        cur.execute("SELECT tax_rate FROM restaurant_info WHERE branch_id = %s", (branch_id,))
        restaurant = cur.fetchone()
        tax_rate = float(restaurant['tax_rate']) if restaurant else 16.0
        
        # Get all menu items in one query
        item_ids = [item.get('id') for item in data.get('items', []) if item.get('id')]
        if not item_ids:
            return {'success': False, 'error': 'No valid items in order'}
        
        placeholders = ','.join(['%s'] * len(item_ids))
        cur.execute(f"""
            SELECT id, name, price, category 
            FROM menu_items 
            WHERE id IN ({placeholders}) AND branch_id = %s
        """, item_ids + [branch_id])
        
        menu_items_map = {row['id']: row for row in cur.fetchall()}

        # Sizes for the items in this order, in one query. The line stores the
        # size name, so a later rename or delete still prints what was sold.
        cur.execute("""
            SELECT id, menu_item_id, name, price, recipe_multiplier, is_active
            FROM menu_item_variants
            WHERE menu_item_id = ANY(%s) AND branch_id = %s
        """, (list(menu_items_map.keys()), branch_id))

        variants_by_id = {}
        variants_by_item = {}
        for row in cur.fetchall():
            variants_by_id[row['id']] = row
            variants_by_item.setdefault(row['menu_item_id'], []).append(row)

        # Parts for the combos in this order, in one query. A combo is a normal
        # menu item that owns component rows: it is sold at its own price, its
        # parts go to the kitchen and each part's recipe comes off stock. The
        # line stores the part name and its station at sale time, the same rule
        # a size name follows.
        cur.execute("""
            SELECT
                c.combo_item_id,
                c.component_item_id,
                c.quantity,
                mi.name AS component_name,
                mi.category AS component_category
            FROM menu_item_components c
            JOIN menu_items mi ON mi.id = c.component_item_id
            WHERE c.combo_item_id = ANY(%s) AND c.branch_id = %s
                  AND mi.branch_id = c.branch_id
            ORDER BY c.combo_item_id, c.sort_order, c.id
        """, (list(menu_items_map.keys()), branch_id))

        components_by_item = {}
        for row in cur.fetchall():
            components_by_item.setdefault(row['combo_item_id'], []).append(row)

        # Route each line to its kitchen station. A combo has no station of its
        # own, so the map also carries every part, which is what the expanded
        # kitchen lines look up. The station code (not the serial id) keys the
        # station_status map: the station delete guard matches both by code.
        routed_item_ids = set(menu_items_map.keys())
        for parts in components_by_item.values():
            routed_item_ids.update(part['component_item_id'] for part in parts)
        cur.execute("""
            SELECT mis.menu_item_id, s.id, s.code, s.name
            FROM menu_item_stations mis
            JOIN kitchen_stations s ON s.id = mis.station_id
            WHERE mis.menu_item_id = ANY(%s) AND s.branch_id = %s AND s.is_active
        """, (list(routed_item_ids), branch_id))
        stations_by_item = {
            row['menu_item_id']: {'id': row['id'], 'code': row['code'], 'name': row['name']}
            for row in cur.fetchall()
        }

        cur.execute("""
            SELECT id, code, name FROM kitchen_stations
            WHERE branch_id = %s AND is_default
            ORDER BY id LIMIT 1
        """, (branch_id,))
        default_station = cur.fetchone()

        # Category rules: a default for items with no explicit station. An
        # explicit menu_item_stations row still wins (see station_for_item).
        category_rules = load_category_rules(cur, branch_id)

        def station_of(menu_item_id, category):
            """Explicit row, then the category rule, then the branch default."""
            return station_for_item(
                menu_item_id, category, stations_by_item, category_rules, default_station
            )

        # Validate all items exist and calculate subtotal
        subtotal_calc = 0
        validated_items = []
        # Recipe units per item, not item counts: a size uses part of the
        # recipe (1/4 kg uses 0.25 of the 1 kg recipe).
        item_units = {}
        # Flat kitchen lines: real items and the expanded parts of combos.
        kitchen_lines = []
        
        for item in data.get('items', []):
            menu_item_id = item.get('id')
            if not menu_item_id:
                continue
                
            db_item = menu_items_map.get(menu_item_id)
            if not db_item:
                return {'success': False, 'error': f'Item {item.get("name")} not found in menu'}
            
            # The POS sends one line per tap, but the API accepts a quantity, so
            # honour it: pricing, the kitchen ticket and stock all depend on it.
            raw_quantity = item.get('quantity', 1)
            try:
                quantity = int(raw_quantity)
            except (TypeError, ValueError):
                return {'success': False, 'error': f'Invalid quantity for {db_item["name"]}'}
            if quantity < 1 or quantity > 100:
                return {'success': False, 'error': f'Invalid quantity for {db_item["name"]}: {raw_quantity}'}
            
            price = float(db_item['price'])
            variant_id = None
            variant_name = None
            recipe_multiplier = 1.0

            raw_variant_id = item.get('variant_id')
            if raw_variant_id in (None, ''):
                raw_variant_id = None

            item_variants = variants_by_item.get(menu_item_id, [])
            if raw_variant_id is None:
                # An item with sizes is never sold at the parent price.
                if any(variant['is_active'] for variant in item_variants):
                    return {
                        'success': False,
                        'error': f'Choose a size for {db_item["name"]}'
                    }
                if item_variants:
                    return {
                        'success': False,
                        'error': f'{db_item["name"]} is not available'
                    }
            else:
                try:
                    raw_variant_id = int(raw_variant_id)
                except (TypeError, ValueError):
                    return {
                        'success': False,
                        'error': f'Size not found for {db_item["name"]}'
                    }
                if not item_variants:
                    return {
                        'success': False,
                        'error': f'{db_item["name"]} has no sizes'
                    }
                variant = variants_by_id.get(raw_variant_id)
                if not variant or variant['menu_item_id'] != menu_item_id:
                    return {
                        'success': False,
                        'error': f'Size not found for {db_item["name"]}'
                    }
                if not variant['is_active']:
                    return {
                        'success': False,
                        'error': (
                            f'{variant["name"]} of {db_item["name"]} '
                            'is no longer available'
                        )
                    }
                # The price comes from the size row, never from the request.
                variant_id = variant['id']
                variant_name = variant['name']
                recipe_multiplier = float(variant['recipe_multiplier'] or 1.0)
                price = float(variant['price'])

            subtotal_calc += price * quantity

            line = {
                'id': menu_item_id,
                'name': db_item['name'],
                'price': price,
                'quantity': quantity,
                'category': db_item['category']
            }

            parts = components_by_item.get(menu_item_id) or []
            if not parts:
                # The station is recorded on the sale line at sale time. The
                # receipt reads it from here, so a later routing change never
                # relabels an old sale, and a plain line keeps one station.
                line_station = station_of(menu_item_id, db_item['category'])
                if line_station:
                    line['station_code'] = line_station['code']
                    line['station_name'] = line_station.get('name') or line_station['code']
            if parts:
                # A combo is one sale line at one price. It has no station, no
                # recipe and no stock of its own: the parts carry all three.
                combo_components = []
                for part in parts:
                    part_station = station_of(
                        part['component_item_id'], part.get('component_category')
                    )
                    combo_components.append({
                        'id': part['component_item_id'],
                        'name': part['component_name'],
                        'quantity': float(part['quantity']),
                        'station_code': part_station['code'] if part_station else None,
                        'station_name': (
                            (part_station.get('name') or part_station['code'])
                            if part_station else None
                        ),
                    })
                    # Stock comes off each part's own recipe, once per part unit.
                    # A combo size changes the price only (multiplier 1), so the
                    # size multiplier never enters this sum.
                    part_id = part['component_item_id']
                    item_units[part_id] = round(
                        item_units.get(part_id, 0)
                        + quantity * float(part['quantity']),
                        3,
                    )
                line['combo_components'] = combo_components
            else:
                item_units[menu_item_id] = round(
                    item_units.get(menu_item_id, 0) + quantity * recipe_multiplier, 3
                )

            if variant_id is not None:
                line['variant_id'] = variant_id
                line['variant_name'] = variant_name
            validated_items.append(line)

            # The kitchen ticket is flat: one entry per dish a station makes.
            # The combo parent is never an entry, only its parts.
            if parts:
                for part in parts:
                    kitchen_lines.append({
                        'id': part['component_item_id'],
                        'name': part['component_name'],
                        'quantity': quantity * float(part['quantity']),
                        'category': part.get('component_category'),
                        'combo_name': db_item['name'],
                        'combo_quantity': quantity,
                    })
            else:
                plain_line = {
                    'id': menu_item_id,
                    'name': db_item['name'],
                    'quantity': quantity,
                    'category': db_item['category'],
                }
                if variant_name:
                    plain_line['variant_name'] = variant_name
                kitchen_lines.append(plain_line)
        
        if not validated_items:
            return {'success': False, 'error': 'No valid items in order'}
        
        # Calculate VAT (Kenya: VAT fraction = rate/(100+rate))
        vat_fraction = tax_rate / (100 + tax_rate)
        vat_amount = round(subtotal_calc * vat_fraction, 2)
        taxable_amount = round(subtotal_calc - vat_amount, 2)
        
        # Calculate loyalty discount. Tier comes from lifetime earned points,
        # so redeeming points never lowers the tier.
        loyalty_discount = 0
        discount_rate = 0
        customer_id = None
        customer_name = None
        customer_lifetime = 0
        points_earned = 0
        points_used = 0
        points_discount = 0
        points_balance = 0
        tip_amount = 0
        
        if data.get('customer') and data['customer'].get('id'):
            customer_id = data['customer']['id']
            cur.execute("""
                SELECT id, name, loyalty_points, lifetime_points, total_spent, visit_count 
                FROM customers 
                WHERE id = %s AND branch_id = %s 
                FOR UPDATE
            """, (customer_id, branch_id))
            
            customer = cur.fetchone()
            if customer:
                customer_id = customer['id']
                customer_name = customer['name']
                points_balance = int(customer['loyalty_points'] or 0)
                customer_lifetime = int(customer['lifetime_points'] or 0)
                discount_rate = float(tier_discount_rate(customer_lifetime))
                loyalty_discount = round(taxable_amount * discount_rate, 2)
                after_loyalty = round(taxable_amount - loyalty_discount, 2)
                
                # Validate points redemption. The server refuses a bad value; it
                # never clamps it and burns the customer's points for nothing.
                raw_points_used = data.get('customer', {}).get('pointsUsed', 0)
                if raw_points_used is None:
                    raw_points_used = 0
                if isinstance(raw_points_used, bool) or not isinstance(raw_points_used, int):
                    return {
                        'success': False,
                        'error': 'Points to redeem must be a whole number',
                        'status_code': 400,
                    }
                points_used = raw_points_used
                if points_used < 0:
                    return {
                        'success': False,
                        'error': 'Points to redeem cannot be negative',
                        'status_code': 400,
                    }
                if points_used > 0:
                    if points_used < REDEEM_STEP or points_used % REDEEM_STEP != 0:
                        return {
                            'success': False,
                            'error': f'Points to redeem must be a multiple of {REDEEM_STEP}, minimum {REDEEM_STEP}',
                            'status_code': 400,
                        }
                    if points_used > points_balance:
                        return {
                            'success': False,
                            'error': f'Insufficient points. You have {points_balance} points',
                            'status_code': 400,
                        }
                    points_discount = float(redemption_value(points_used))
                    if points_discount > after_loyalty + 0.001:
                        return {
                            'success': False,
                            'error': (
                                f'Points to redeem ({points_discount:.2f}) exceed the food '
                                f'amount after discount ({after_loyalty:.2f})'
                            ),
                            'status_code': 400,
                        }
                else:
                    points_discount = 0
                
                # Points are earned on what the customer actually pays for food:
                # the taxable amount after the tier discount and the points
                # discount (approved policy change).
                points_earned = points_for_amount(round(after_loyalty - points_discount, 2))
                
                # Validate tip amount
                tip_amount = float(data.get('tip', 0))
                if tip_amount > subtotal_calc * 0.5:  # Cap tip at 50% of subtotal
                    tip_amount = subtotal_calc * 0.5
            else:
                customer_id = None
                points_used = 0
                points_discount = 0
                points_earned = 0
                tip_amount = float(data.get('tip', 0))
        else:
            points_used = 0
            points_discount = 0
            points_earned = 0
            tip_amount = float(data.get('tip', 0))
        
        # Calculate final total. Validation above guarantees after_points >= 0.
        after_loyalty = round(taxable_amount - loyalty_discount, 2)
        after_points = round(after_loyalty - points_discount, 2)
        total_calc = round(after_points + vat_amount + tip_amount, 2)
        
        # Validate client total (allow 1 cent rounding difference). The client
        # total is never adopted: a difference under one currency unit used to
        # be trusted, which let a till underpay by 0.99 per sale.
        try:
            client_total = float(data.get('total') or 0)
        except (TypeError, ValueError):
            client_total = 0
        if abs(client_total - total_calc) > 0.01:
            logger.warning(f"Total mismatch: client={client_total}, server={total_calc} (keeping server)")
        
        # A cash sale must cover the total; the change is derived from this.
        if str(data.get('paymentMethod', '')).lower() == 'cash' and data.get('tendered') is not None:
            try:
                tendered = float(data['tendered'])
            except (TypeError, ValueError):
                return {'success': False, 'error': 'Invalid amount tendered'}
            if tendered + 0.01 < total_calc:
                return {
                    'success': False,
                    'error': f'Amount tendered ({tendered:.2f}) is less than the total ({total_calc:.2f})'
                }
        
        # =============================================
        # 2. CHECK AND RESERVE TABLE (if dine-in)
        # =============================================
        
        table_id = data.get('table_id')
        raw_table = data.get('table_number') or data.get('table') or 'takeout'
        table_value = str(raw_table).strip()
        table_lower = table_value.lower()
        is_takeaway = table_lower in ['takeout', 'delivery']
        if table_lower == 'takeout':
            table_status = 'takeout'
        elif table_lower == 'delivery':
            table_status = 'delivery'
        else:
            table_status = table_value or 'takeout'
        
        if table_id and not is_takeaway:
            reservation_id = data.get('reservation_id')
            
            cur.execute("""
                SELECT status, reservation_id, version FROM restaurant_tables 
                WHERE id = %s AND branch_id = %s 
                FOR UPDATE
            """, (table_id, branch_id))
            
            table = cur.fetchone()
            
            if not table:
                return {'success': False, 'error': 'Table not found'}
            
            if table['status'] != 'reserved':
                return {'success': False, 'error': f'Table is {table["status"]}. Please select another table.'}
            
            if reservation_id and table['reservation_id'] != reservation_id:
                return {'success': False, 'error': 'Your reservation has expired. Please select the table again.'}
        
        # =============================================
        # 3. CREATE ORDER RECORDS
        # =============================================
        
        # Generate order number from sequence
        try:
            cur.execute("SELECT nextval('order_number_seq') as order_number")
        except Exception:
            cur.execute("CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1000")
            cur.execute("SELECT nextval('order_number_seq') as order_number")
        
        order_display_id = cur.fetchone()['order_number']
        
        # Create kitchen order
        if table_lower == 'takeout':
            table_display = 'Takeout'
        elif table_lower == 'delivery':
            table_display = 'Delivery'
        elif table_status.startswith('Table '):
            table_display = table_status
        else:
            table_display = f"Table {table_status}"
        sale_table_number = table_display if is_takeaway else table_status
        
        # Only the flat lines reach the station router: the combo parent is not
        # a line anyone cooks, so it never gets a station or a ticket line.
        routed_items = attach_stations(
            kitchen_lines, stations_by_item, default_station, category_rules
        )

        # Group items for kitchen display: one line per item, size, station and
        # combo. combo_name is part of the key, so the same dish sold plainly
        # and inside a combo stays two lines.
        item_map = {}
        for item in routed_items:
            key = (
                item['name'], item.get('variant_name'),
                item.get('station_code'), item.get('station_name'),
                item.get('combo_name')
            )
            entry = item_map.setdefault(key, {'quantity': 0, 'combo_quantity': 0})
            entry['quantity'] += item['quantity']
            entry['combo_quantity'] += item.get('combo_quantity') or 0

        kitchen_items = []
        for (name, variant_name, station_code, station_name, combo_name), totals in item_map.items():
            line = {'name': name, 'quantity': totals['quantity']}
            if variant_name:
                line['variant_name'] = variant_name
            if station_code:
                line['station_code'] = station_code
                line['station_name'] = station_name or station_code
            # Omitted on a plain line, exactly like variant_name, so a plain
            # order keeps byte-identical kitchen lines.
            if combo_name:
                line['combo_name'] = combo_name
                line['combo_quantity'] = totals['combo_quantity']
            kitchen_items.append(line)

        station_status = {
            code: 'new'
            for code in sorted({line['station_code'] for line in kitchen_items if line.get('station_code')})
        }
        
        cur.execute("""
            INSERT INTO kitchen_orders
                (table_number, time, status, station_status, created_by, items, branch_id, order_number)
            VALUES (%s, %s, 'new', %s::jsonb, %s, %s::jsonb, %s, %s)
            RETURNING id
        """, (
            table_display,
            datetime.now().strftime('%I:%M %p'),
            json.dumps(station_status),
            staff_name,
            json.dumps(kitchen_items),
            branch_id,
            order_display_id
        ))
        
        order_internal_id = cur.fetchone()['id']
        
        # Create sales record
        date_str = datetime.now().strftime('%m/%d/%Y')
        timestamp_str = datetime.now().strftime('%m/%d/%Y, %I:%M:%S %p')
        
        cur.execute("""
            INSERT INTO daily_sales (
                date, hour, total, subtotal, items, table_number, 
                payment_method, staff, tip, timestamp, branch_id,
                customer_id, customer_name, loyalty_discount, 
                points_earned, points_redeemed, order_number
            )
            VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            date_str,
            datetime.now().hour,
            total_calc,
            subtotal_calc,
            json.dumps(validated_items),
            sale_table_number,
            data.get('paymentMethod', 'Cash'),
            staff_name,
            round(tip_amount, 2),
            timestamp_str,
            branch_id,
            customer_id,
            customer_name,
            round(loyalty_discount, 2),
            points_earned,
            points_used,
            order_display_id
        ))
        
        daily_sales_id = cur.fetchone()['id']
        
        # Link M-Pesa transaction to this sale via checkout_request_id
        # (fixes fake Date.now() order ids that could never match)
        checkout_request_id = data.get('checkout_request_id')
        if checkout_request_id:
            cur.execute("""
                SELECT status, receipt_number FROM mpesa_transactions
                WHERE checkout_request_id = %s AND branch_id = %s
                FOR UPDATE
            """, (checkout_request_id, branch_id))
            mpesa_txn = cur.fetchone()
            if mpesa_txn:
                cur.execute("""
                    UPDATE mpesa_transactions
                    SET sale_id = %s, order_id = %s
                    WHERE checkout_request_id = %s
                """, (daily_sales_id, order_display_id, checkout_request_id))
                # A callback may already have arrived (rare ordering). The
                # payment state lives in mpesa_transactions, linked by sale_id
                # above; daily_sales has no payment_status/receipt columns, and
                # this UPDATE used to raise inside the order transaction and
                # roll the whole sale back.
        
        # =============================================
        # 4. UPDATE CUSTOMER POINTS (through the ledger)
        # =============================================
        
        final_points_balance = None
        if customer_id:
            # Both the redemption and the earned points apply in the same sale:
            # the old redeem branch dropped the earned points.
            if points_used > 0:
                final_points_balance = apply_points(
                    cur, customer_id, branch_id, -points_used, REASON_REDEEMED,
                    order_id=daily_sales_id, staff=staff_name,
                )
            if points_earned > 0:
                final_points_balance = apply_points(
                    cur, customer_id, branch_id, points_earned, REASON_EARNED,
                    order_id=daily_sales_id, staff=staff_name,
                )
            cur.execute("""
                UPDATE customers 
                SET total_spent = total_spent + %s,
                    visit_count = visit_count + 1,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s AND branch_id = %s
            """, (total_calc, customer_id, branch_id))
        
        # =============================================
        # 5. MARK TABLE AS OCCUPIED (if dine-in and reserved)
        # =============================================
        
        if table_id and not is_takeaway:
            cur.execute("""
                UPDATE restaurant_tables 
                SET status = 'occupied',
                    occupied_at = CURRENT_TIMESTAMP,
                    occupied_by = %s,
                    current_order_id = %s,
                    reserved_until = NULL,
                    reserved_by = NULL,
                    reservation_id = NULL,
                    version = version + 1,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s AND branch_id = %s
            """, (staff_name, order_internal_id, table_id, branch_id))
            
            # Record occupancy history
            cur.execute("""
                INSERT INTO table_occupancy_history (table_id, order_id, status, started_at, staff_name, branch_id)
                VALUES (%s, %s, 'occupied', CURRENT_TIMESTAMP, %s, %s)
            """, (table_id, order_internal_id, staff_name, branch_id))
        
        # =============================================
        # 6. PROCESS INVENTORY DEDUCTION (if recipes exist)
        # =============================================
        
        low_stock_warnings = []
        
        # Get recipe ingredients for ordered items
        menu_item_quantities = item_units
        
        if menu_item_quantities:
            ingredient_requirements = {}
            menu_item_ids = list(menu_item_quantities.keys())
            
            # One query for the whole order: this used to run once per menu item,
            # so a 30-line order cost 30 extra round trips before any stock moved.
            cur.execute("""
                SELECT
                    ri.menu_item_id,
                    ri.inventory_item_id,
                    ri.quantity as recipe_quantity,
                    ri.unit,
                    ii.name as inventory_name,
                    ii.stock as current_stock,
                    ii.unit as inventory_unit,
                    ii.cost,
                    ii.reorder
                FROM recipe_ingredients ri
                JOIN inventory_items ii ON ri.inventory_item_id = ii.id
                WHERE ri.menu_item_id = ANY(%s) AND ri.branch_id = %s
            """, (menu_item_ids, branch_id))
            
            for ingredient in cur.fetchall():
                inv_id = ingredient['inventory_item_id']
                order_qty = menu_item_quantities.get(ingredient['menu_item_id'], 1)
                required_qty = round(float(ingredient['recipe_quantity']) * order_qty, 3)
                
                if inv_id not in ingredient_requirements:
                    ingredient_requirements[inv_id] = {
                        'name': ingredient['inventory_name'],
                        'required': 0.0,
                        'current_stock': float(ingredient['current_stock']) if ingredient['current_stock'] else 0,
                        'unit': ingredient['inventory_unit'],
                        'cost': float(ingredient['cost']) if ingredient['cost'] else 0,
                        'reorder': ingredient['reorder']
                    }
                ingredient_requirements[inv_id]['required'] = round(
                    ingredient_requirements[inv_id]['required'] + required_qty, 3
                )
            
            if ingredient_requirements:
                # Deduct inventory
                inv_ids = list(ingredient_requirements.keys())
                placeholders = ','.join(['%s'] * len(inv_ids))
                
                cur.execute(f"""
                    SELECT id, name, stock, unit, cost, reorder
                    FROM inventory_items 
                    WHERE id IN ({placeholders}) AND branch_id = %s
                    FOR UPDATE
                """, inv_ids + [branch_id])
                
                locked_items = cur.fetchall()
                locked_map = {item['id']: item for item in locked_items}
                
                for inv_id, req in ingredient_requirements.items():
                    item = locked_map.get(inv_id)
                    if not item:
                        continue
                    
                    current_stock = float(item['stock']) if item['stock'] else 0
                    required_qty = req['required']
                    
                    if current_stock < required_qty - 0.001:
                        return {
                            'success': False,
                            'error': f'Insufficient stock: {item["name"]}. Need {required_qty:.2f}, have {current_stock:.2f} {item["unit"]}'
                        }
                    
                    new_stock = round(current_stock - required_qty, 3)
                    
                    cur.execute("""
                        UPDATE inventory_items 
                        SET stock = %s, updated_at = CURRENT_TIMESTAMP
                        WHERE id = %s AND stock = %s
                    """, (new_stock, inv_id, current_stock))
                    
                    # Check for low stock warning
                    if new_stock <= item['reorder'] and new_stock > 0:
                        low_stock_warnings.append({
                            'name': item['name'],
                            'stock': new_stock,
                            'unit': item['unit'],
                            'reorder': item['reorder']
                        })
                    
                    # Record transaction
                    transaction_id = f"{int(datetime.now().timestamp() * 1000)}{inv_id}{order_internal_id}"
                    cur.execute("""
                        INSERT INTO inventory_transactions 
                        (id, item_id, item_name, quantity, type, staff, timestamp, unit, cost_per_unit, branch_id, order_id)
                        VALUES (%s, %s, %s, %s, 'sold', %s, %s, %s, %s, %s, %s)
                    """, (
                        transaction_id,
                        inv_id,
                        item['name'],
                        round(required_qty, 3),
                        staff_name,
                        timestamp_str,
                        req['unit'],
                        round(req['cost'], 2),
                        branch_id,
                        order_internal_id
                    ))
        
        # =============================================
        # 7. CLEAN UP SESSION RESERVATION
        # =============================================
        
        if data.get('order_session_id'):
            session.pop(f'table_reservation_{data["order_session_id"]}', None)
        
        # =============================================
        # 8. EMIT WEBSOCKET UPDATES
        # =============================================
        
        try:
            socketio.emit('order_status_changed', {
                'order_id': order_internal_id,
                'status': 'new',
                'station_status': station_status,
                'table': table_display
            }, room=f'kitchen_{branch_id}')
            
            socketio.emit('order_created', {
                'order_id': order_display_id,
                'order_internal_id': order_internal_id,
                'table': table_display,
                'total': total_calc
            }, room=f'pos_{branch_id}')
        except Exception as ws_error:
            logger.warning(f"WebSocket emit failed (non-critical): {ws_error}")
        
        # =============================================
        # 9. RETURN RESULT
        # =============================================
        
        result = {
            'success': True,
            'order_id': order_display_id,
            'order_internal_id': order_internal_id
        }
        
        # Additive: the server loyalty numbers for the receipt and the cashier.
        # Existing response keys are unchanged, and a replay keeps its own shape.
        if customer_id:
            result['loyalty'] = {
                'earned': points_earned,
                'redeemed': points_used,
                'balance': final_points_balance if final_points_balance is not None else points_balance,
                'tier': tier_for(customer_lifetime + points_earned),
            }
        
        if low_stock_warnings:
            result['warnings'] = {'low_stock': low_stock_warnings}
        
        logger.info(f"Order {order_display_id} (internal: {order_internal_id}) created successfully by {staff_name}")
        return result
        
    except Exception as e:
        logger.error(f"Error in _process_order_transaction: {e}")
        import traceback
        traceback.print_exc()
        if close_conn and conn:
            try:
                conn.rollback()
            except:
                pass
        return {'success': False, 'error': str(e)}
    finally:
        if close_conn and conn:
            release_db_connection(conn)
