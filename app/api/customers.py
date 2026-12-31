"""Customer profiles, loyalty, notes, feedback and CLV."""
import math

from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers
from app.loyalty import (
    REASON_ADJUSTMENT,
    TIER_GOLD,
    TIER_SILVER,
    apply_points,
    tier_for,
)

bp = Blueprint('customers', __name__)

# Counters that only sales and the ledger may write. A profile edit that
# carries one of these is refused instead of silently ignoring it.
FORBIDDEN_COUNTER_FIELDS = {
    'loyaltyPoints', 'loyalty_points',
    'totalSpent', 'total_spent',
    'visitCount', 'visit_count',
}

PREFERENCE_FIELDS = (
    'favorite_items',
    'favorite_category',
    'dietary_restrictions',
    'seating_preference',
    'table_preference',
    'newsletter_opt_in',
    'sms_opt_in',
    'special_notes',
    'preferred_payment_method',
    'language',
)

PREFERENCE_BOOL_FIELDS = ('newsletter_opt_in', 'sms_opt_in')

PREFERENCE_MAX_LENGTHS = {
    'favorite_category': 50,
    'seating_preference': 100,
    'table_preference': 50,
    'preferred_payment_method': 50,
    'language': 10,
}


def _next_tier_info(lifetime_points):
    """Return (next_tier, points_to_next_tier) from lifetime points."""
    lifetime = int(lifetime_points or 0)
    if lifetime < TIER_SILVER:
        return 'silver', TIER_SILVER - lifetime
    if lifetime < TIER_GOLD:
        return 'gold', TIER_GOLD - lifetime
    return None, 0

@bp.route('/api/customers', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customers():
    """Get all customers for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'customers': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("SELECT * FROM customers WHERE branch_id = %s ORDER BY name", (branch_id,))
        else:
            cur.execute("SELECT * FROM customers ORDER BY name")
        
        rows = cur.fetchall()
        cur.close()

        # tier is derived from lifetime_points, never stored.
        customers = []
        for row in rows:
            item = dict(row)
            item['tier'] = tier_for(item.get('lifetime_points') or 0)
            customers.append(item)
        
        return jsonify({'success': True, 'customers': customers})
        
    except Exception as e:
        logger.error(f"Error getting customers: {e}")
        return jsonify({'success': False, 'error': str(e), 'customers': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers', methods=['POST'])
@login_required
@granular_permission_required('customers.create')
def create_customer():
    """Create a new customer"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        
        name = (data.get('name') or '').strip()
        if not name:
            return jsonify({'success': False, 'error': 'Customer name is required'}), 400
        if len(name) > 255:
            return jsonify({'success': False, 'error': 'Customer name must be 255 characters or fewer'}), 400
        
        phone = (data.get('phone') or '').strip() or None
        if phone:
            is_valid, error = Validator.validate_phone(phone)
            if not is_valid:
                return jsonify({'success': False, 'error': error}), 400
        
        email = (data.get('email') or '').strip() or None
        if email:
            is_valid, error = Validator.validate_email(email)
            if not is_valid:
                return jsonify({'success': False, 'error': error}), 400
        
        birthday = (data.get('birthday') or '').strip() or None
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get branch_id from session instead of request
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # One profile per phone per branch, otherwise the history splits in two.
        if phone:
            cur.execute(
                "SELECT id FROM customers WHERE phone = %s AND branch_id = %s",
                (phone, branch_id)
            )
            if cur.fetchone():
                cur.close()
                return jsonify({
                    'success': False,
                    'error': 'A customer with this phone already exists in this branch'
                }), 400
        
        # Points and totals are earned by sales, not typed in at creation, and a
        # millisecond id collides when two customers are added in the same tick.
        cur.execute("""
            INSERT INTO customers (id, name, phone, email, birthday, branch_id)
            VALUES (
                GREATEST(%s, COALESCE((SELECT MAX(id) FROM customers), 0) + 1),
                %s, %s, %s, %s, %s
            )
            RETURNING id
        """, (int(datetime.now().timestamp() * 1000), name, phone, email, birthday, branch_id))
        
        customer_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        return jsonify({'success': True, 'id': customer_id})
        
    except Exception as e:
        logger.error(f"Error creating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>', methods=['PUT'])
@login_required
@granular_permission_required('customers.edit')
def update_customer(customer_id):
    """Update a customer with SQL injection protection"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}

        # The server is the only writer of points and lifetime totals.
        attempted = sorted(FORBIDDEN_COUNTER_FIELDS & set(data.keys()))
        if attempted:
            return jsonify({
                'success': False,
                'error': (
                    'Loyalty points, total spent and visit count are set by '
                    'sales and cannot be edited on the customer profile'
                ),
            }), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        update_fields = []
        params = []
        
        # Map frontend field names to database columns. The three counters are
        # not here: see FORBIDDEN_COUNTER_FIELDS above.
        field_mapping = {
            'name': 'name',
            'phone': 'phone',
            'email': 'email',
            'birthday': 'birthday',
        }
        
        for frontend_field, db_field in field_mapping.items():
            if frontend_field in data:
                validate_column_name(db_field, 'customers')
                update_fields.append(f"{db_field} = %s")
                params.append(data[frontend_field])
        
        if not update_fields:
            return jsonify({'success': False, 'error': 'No fields to update'}), 400
        
        # Scoped to the caller's branch, like delete: without this a till in one
        # branch could rewrite another branch's customer.
        branch_id = session.get('branch_id')
        params.append(customer_id)
        query = f"UPDATE customers SET {', '.join(update_fields)} WHERE id = %s"
        if branch_id:
            query += " AND branch_id = %s"
            params.append(branch_id)
        
        cur.execute(query, params)
        conn.commit()
        
        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        cur.close()
        
        return jsonify({'success': True})
        
    except ValueError as e:
        logger.error(f"Validation error updating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 400
    except Exception as e:
        logger.error(f"Error updating customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>', methods=['DELETE'])
@login_required
@granular_permission_required('customers.delete')
def delete_customer(customer_id):
    """Delete a customer from current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # sales rows carry customer_id without a foreign key, so deleting the
        # profile would leave the money history pointing at nobody.
        cur.execute("SELECT COUNT(*) AS n FROM daily_sales WHERE customer_id = %s", (customer_id,))
        if (cur.fetchone() or {}).get('n'):
            cur.close()
            return jsonify({
                'success': False,
                'error': 'Customer has sales history and cannot be deleted'
            }), 409
        
        # Delete customer only if they belong to current branch
        cur.execute("DELETE FROM customers WHERE id = %s AND branch_id = %s", (customer_id, branch_id))
        conn.commit()
        
        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting customer: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/loyalty', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_loyalty(customer_id):
    """Points statement for one customer: balance, tier, gap and ledger."""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        branch_id = session.get('branch_id')

        cur.execute(
            """
            SELECT id, loyalty_points, lifetime_points
            FROM customers
            WHERE id = %s AND branch_id = %s
            """,
            (customer_id, branch_id),
        )
        customer = cur.fetchone()
        if not customer:
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404

        cur.execute(
            """
            SELECT created_at, points_delta, reason, order_id, staff, notes
            FROM loyalty_transactions
            WHERE customer_id = %s AND branch_id = %s
            ORDER BY created_at DESC, id DESC
            LIMIT 50
            """,
            (customer_id, branch_id),
        )
        rows = cur.fetchall()
        cur.close()

        balance = int(customer['loyalty_points'] or 0)
        lifetime = int(customer['lifetime_points'] or 0)
        next_tier, points_to_next = _next_tier_info(lifetime)
        transactions = [
            {
                'date': row['created_at'],
                'delta': row['points_delta'],
                'reason': row['reason'],
                'order_id': row['order_id'],
                'staff': row['staff'],
                'notes': row['notes'],
            }
            for row in rows
        ]

        return jsonify({
            'success': True,
            'customer_id': customer_id,
            'balance': balance,
            'lifetime_points': lifetime,
            'tier': tier_for(lifetime),
            'next_tier': next_tier,
            'points_to_next_tier': points_to_next,
            'transactions': transactions,
        })

    except Exception as e:
        logger.error(f"Error getting customer loyalty: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/points-adjust', methods=['POST'])
@login_required
@granular_permission_required('customers.manage_points')
def adjust_customer_points(customer_id):
    """Adjust a customer's points with a required note, through the ledger."""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        points = data.get('points')
        notes = data.get('notes')

        if isinstance(points, bool) or not isinstance(points, int):
            return jsonify({
                'success': False,
                'error': 'Points must be a whole number',
            }), 400
        if points == 0:
            return jsonify({
                'success': False,
                'error': 'Points cannot be zero',
            }), 400
        if not isinstance(notes, str) or not notes.strip():
            return jsonify({
                'success': False,
                'error': 'A note is required when adjusting points',
            }), 400
        notes = notes.strip()

        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        conn.autocommit = False
        cur = conn.cursor()
        try:
            apply_points(
                cur,
                customer_id,
                branch_id,
                points,
                REASON_ADJUSTMENT,
                staff=session.get('user_name', 'System'),
                notes=notes,
            )
            cur.execute(
                """
                SELECT loyalty_points, lifetime_points
                FROM customers
                WHERE id = %s AND branch_id = %s
                """,
                (customer_id, branch_id),
            )
            row = cur.fetchone()
            conn.commit()
        except ValueError as e:
            conn.rollback()
            cur.close()
            message = str(e)
            status = 404 if message == 'Customer not found' else 400
            return jsonify({'success': False, 'error': message}), status
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.autocommit = True

        cur.close()
        balance = int(row['loyalty_points'] or 0)
        lifetime = int(row['lifetime_points'] or 0)
        return jsonify({
            'success': True,
            'customer_id': customer_id,
            'balance': balance,
            'lifetime_points': lifetime,
            'tier': tier_for(lifetime),
        })

    except Exception as e:
        logger.error(f"Error adjusting customer points: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/analytics', methods=['GET'])
@login_required
@granular_permission_required('reports.view_clv')
def get_customer_analytics():
    """Get comprehensive customer analytics including CLV trends"""
    conn = None
    try:
        period = request.args.get('period', 'all')  # all, 30days, 90days, 365days
        branch_id = session.get('branch_id')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get date filter based on period
        date_filter = ""
        if period != 'all':
            days = int(period.replace('days', ''))
            date_filter = f"AND ds.created_at >= NOW() - INTERVAL '{days} days'"
        
        # Get all customers with their stats
        cur.execute("""
            SELECT 
                c.id, c.name, c.phone, c.email,
                c.loyalty_points, c.lifetime_points, c.total_spent, c.visit_count,
                c.created_at,
                CASE 
                    WHEN COALESCE(c.lifetime_points, 0) >= 1000 THEN 'Gold'
                    WHEN COALESCE(c.lifetime_points, 0) >= 500 THEN 'Silver'
                    ELSE 'Bronze'
                END as tier,
                c.total_spent / NULLIF(c.visit_count, 0) as avg_order_value
            FROM customers c
            WHERE c.branch_id = %s
            ORDER BY c.total_spent DESC
        """, (branch_id,))
        
        customers = cur.fetchall()
        
        # Calculate CLV metrics
        total_customers = len(customers)
        total_lifetime_value = sum(c['total_spent'] or 0 for c in customers)
        avg_clv = total_lifetime_value / total_customers if total_customers > 0 else 0
        
        # Calculate CLV by tier
        gold_customers = [c for c in customers if c['tier'] == 'Gold']
        silver_customers = [c for c in customers if c['tier'] == 'Silver']
        bronze_customers = [c for c in customers if c['tier'] == 'Bronze']
        
        gold_avg_clv = sum(c['total_spent'] or 0 for c in gold_customers) / len(gold_customers) if gold_customers else 0
        silver_avg_clv = sum(c['total_spent'] or 0 for c in silver_customers) / len(silver_customers) if silver_customers else 0
        bronze_avg_clv = sum(c['total_spent'] or 0 for c in bronze_customers) / len(bronze_customers) if bronze_customers else 0
        
        # Get CLV trends over time (monthly aggregates)
        cur.execute(f"""
            SELECT 
                DATE_TRUNC('month', ds.created_at) as month,
                COUNT(DISTINCT ds.customer_name) as unique_customers,
                SUM(ds.total) as monthly_revenue,
                AVG(ds.total) as avg_order_value,
                COUNT(ds.id) as order_count
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND ds.customer_name IS NOT NULL
                {date_filter}
            GROUP BY DATE_TRUNC('month', ds.created_at)
            ORDER BY month DESC
            LIMIT 12
        """, (branch_id,))
        
        monthly_trends = cur.fetchall()
        
        # Get customer segment analysis by order type
        cur.execute(f"""
            SELECT 
                COALESCE(ds.customer_name, 'Walk-in') as customer_segment,
                ds.table_number as order_type,
                COUNT(ds.id) as order_count,
                SUM(ds.total) as total_revenue,
                AVG(ds.total) as avg_order_value
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                {date_filter}
            GROUP BY COALESCE(ds.customer_name, 'Walk-in'), ds.table_number
            ORDER BY total_revenue DESC
            LIMIT 50
        """, (branch_id,))
        
        segment_analysis = cur.fetchall()
        
        # Calculate profit-based CLV (if cost data available)
        cur.execute("""
            SELECT 
                SUM(ds.total) as total_revenue,
                SUM(it.quantity * it.cost_per_unit) as total_cogs
            FROM daily_sales ds
            LEFT JOIN inventory_transactions it ON ds.id = it.order_id
            WHERE ds.branch_id = %s
                AND ds.customer_name IS NOT NULL
        """, (branch_id,))
        
        profit_data = cur.fetchone()
        total_revenue = profit_data['total_revenue'] or 0
        total_cogs = profit_data['total_cogs'] or 0
        gross_profit = total_revenue - total_cogs
        profit_margin = (gross_profit / total_revenue * 100) if total_revenue > 0 else 0
        
        # Calculate profit-based CLV
        profit_based_clv = gross_profit / total_customers if total_customers > 0 else 0
        
        # Simple CLV prediction (based on recent trends)
        predicted_clv = predict_clv(monthly_trends, avg_clv)
        
        cur.close()
        
        return jsonify({
            'success': True,
            'analytics': {
                'summary': {
                    'total_customers': total_customers,
                    'total_lifetime_value': float(total_lifetime_value),
                    'avg_clv': float(avg_clv),
                    'profit_based_clv': float(profit_based_clv),
                    'profit_margin': round(profit_margin, 2),
                    'gold_clv': float(gold_avg_clv),
                    'silver_clv': float(silver_avg_clv),
                    'bronze_clv': float(bronze_avg_clv),
                    'predicted_clv': float(predicted_clv)
                },
                'monthly_trends': monthly_trends,
                'customers': customers,
                'segment_analysis': segment_analysis
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating customer analytics: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


def predict_clv(monthly_trends, current_avg_clv):
    """Simple CLV prediction based on recent trends"""
    if not monthly_trends or len(monthly_trends) < 3:
        return current_avg_clv
    
    # Calculate growth rate from last 3 months
    recent_trends = monthly_trends[:3]
    growth_rates = []
    
    for i in range(len(recent_trends) - 1):
        if recent_trends[i+1]['monthly_revenue'] and recent_trends[i+1]['monthly_revenue'] > 0:
            growth = (recent_trends[i]['monthly_revenue'] - recent_trends[i+1]['monthly_revenue']) / recent_trends[i+1]['monthly_revenue']
            growth_rates.append(growth)
    
    avg_growth_rate = sum(growth_rates) / len(growth_rates) if growth_rates else 0
    
    # Predict next 12 months CLV with 10% growth assumption
    predicted = current_avg_clv * (1 + min(avg_growth_rate, 0.15))  # Cap at 15% growth
    
    return predicted


@bp.route('/api/customers/<int:customer_id>/clv-history', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_clv_history(customer_id):
    """Get CLV history for a specific customer"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Get customer basic info
        cur.execute("""
            SELECT name, total_spent, loyalty_points, visit_count, created_at
            FROM customers
            WHERE id = %s AND branch_id = %s
        """, (customer_id, branch_id))
        
        customer = cur.fetchone()
        if not customer:
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        # Get purchase history with running total
        cur.execute("""
            SELECT 
                DATE(ds.timestamp) as purchase_date,
                ds.total as amount,
                SUM(ds.total) OVER (ORDER BY ds.timestamp) as running_total
            FROM daily_sales ds
            WHERE ds.customer_name = %s AND ds.branch_id = %s
            ORDER BY ds.timestamp ASC
        """, (customer['name'], branch_id))
        
        purchase_history = cur.fetchall()
        
        # Calculate CLV progression
        clv_progression = []
        running_sum = 0
        
        for purchase in purchase_history:
            running_sum += purchase['amount']
            clv_progression.append({
                'date': purchase['purchase_date'],
                'clv': float(running_sum)
            })
        
        cur.close()
        
        return jsonify({
            'success': True,
            'customer': customer,
            'clv_history': clv_progression,
            'purchases': purchase_history
        })
        
    except Exception as e:
        logger.error(f"Error getting customer CLV history: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/preferences', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_preferences(customer_id):
    """Get customer preferences"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT * FROM customer_preferences 
            WHERE customer_id = %s
        """, (customer_id,))
        
        preferences = cur.fetchone()
        cur.close()
        
        if not preferences:
            return jsonify({'success': True, 'preferences': {}})
        
        return jsonify({'success': True, 'preferences': dict(preferences)})
        
    except Exception as e:
        logger.error(f"Error getting customer preferences: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/preferences', methods=['PUT'])
@login_required
@granular_permission_required('customers.edit')
def put_customer_preferences(customer_id):
    """Create or update the customer's 360 preferences row."""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        fields = [f for f in PREFERENCE_FIELDS if f in data]
        if not fields:
            return jsonify({
                'success': False,
                'error': 'No preference fields to update',
            }), 400

        values = []
        for field in fields:
            value = data[field]
            if field in PREFERENCE_BOOL_FIELDS:
                if not isinstance(value, bool):
                    return jsonify({
                        'success': False,
                        'error': f'{field} must be true or false',
                    }), 400
            elif field == 'favorite_items':
                if value is None:
                    value = []
                if not isinstance(value, list) or not all(
                    isinstance(item, str) for item in value
                ):
                    return jsonify({
                        'success': False,
                        'error': 'favorite_items must be a list of text',
                    }), 400
            else:
                if value is not None and not isinstance(value, str):
                    return jsonify({
                        'success': False,
                        'error': f'{field} must be text',
                    }), 400
                if value == '':
                    value = None
                limit = PREFERENCE_MAX_LENGTHS.get(field)
                if limit and value is not None and len(value) > limit:
                    return jsonify({
                        'success': False,
                        'error': f'{field} must be {limit} characters or fewer',
                    }), 400
            values.append(value)

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        cur = conn.cursor()

        cur.execute(
            "SELECT 1 FROM customers WHERE id = %s AND branch_id = %s",
            (customer_id, branch_id),
        )
        if not cur.fetchone():
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404

        columns = ', '.join(fields)
        placeholders = ', '.join(['%s'] * len(fields))
        updates = ', '.join(f'{f} = EXCLUDED.{f}' for f in fields)
        cur.execute(
            f"""
            INSERT INTO customer_preferences (customer_id, {columns})
            VALUES (%s, {placeholders})
            ON CONFLICT (customer_id) DO UPDATE SET
                {updates},
                updated_at = CURRENT_TIMESTAMP
            RETURNING *
            """,
            [customer_id, *values],
        )
        preferences = dict(cur.fetchone())
        conn.commit()
        cur.close()

        return jsonify({'success': True, 'preferences': preferences})

    except Exception as e:
        logger.error(f"Error saving customer preferences: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/notes', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_notes(customer_id):
    """Get customer visit notes"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({
                'success': False,
                'error': 'Database connection failed'
            }), 500

        cur = conn.cursor()

        cur.execute("""
            SELECT *
            FROM customer_visit_notes
            WHERE customer_id = %s
            ORDER BY visit_date DESC NULLS LAST, id DESC
            LIMIT 50
        """, (customer_id,))

        notes = cur.fetchall()

        cur.close()

        return jsonify({
            'success': True,
            'notes': notes
        })

    except Exception as e:
        logger.error(f"Error getting customer notes: {e}")
        return jsonify({
            'success': False,
            'error': 'Failed to retrieve customer notes'
        }), 500

    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/notes', methods=['POST'])
@login_required
@any_granular_permission_required('customers.edit', 'pos.manage_customers')
def add_customer_note(customer_id):
    """Add a customer note"""
    conn = None
    try:
        data = request.json
        note_text = data.get('note')
        category = data.get('category', 'general')
        staff_name = data.get('staff_name', session.get('user_name', 'System'))
        
        if not note_text:
            return jsonify({'success': False, 'error': 'Note text required'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        branch_id = session.get('branch_id')
        
        # Notes belong to a real customer of this branch; otherwise the write
        # lands on a row nobody can reach.
        cur.execute("SELECT 1 FROM customers WHERE id = %s AND branch_id = %s", (customer_id, branch_id))
        if not cur.fetchone():
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        cur.execute("""
            INSERT INTO customer_visit_notes (customer_id, staff_name, note, category, branch_id)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
        """, (customer_id, staff_name, note_text, category, branch_id))
        
        conn.commit()
        cur.close()
        
        logger.info(f"Note added for customer {customer_id} by {staff_name}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error adding customer note: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/feedback', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_feedback(customer_id):
    """Get customer feedback"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT * FROM customer_feedback 
            WHERE customer_id = %s 
            ORDER BY created_at DESC 
            LIMIT 30
        """, (customer_id,))
        
        feedback = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'feedback': feedback})
        
    except Exception as e:
        logger.error(f"Error getting customer feedback: {e}")
        return jsonify({'success': True, 'feedback': []}), 200
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/feedback', methods=['POST'])
@login_required
@any_granular_permission_required('customers.edit', 'pos.manage_customers')
def add_customer_feedback(customer_id):
    """Add customer feedback"""
    conn = None
    try:
        data = request.json
        rating = data.get('rating')
        comment = data.get('comment', '')
        category = data.get('category', 'general')
        order_id = data.get('order_id')
        
        if not rating or not isinstance(rating, int) or rating < 1 or rating > 5:
            return jsonify({'success': False, 'error': 'Rating must be an integer between 1 and 5'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        staff_name = session.get('user_name', 'System')
        
        cur.execute("SELECT 1 FROM customers WHERE id = %s AND branch_id = %s", (customer_id, branch_id))
        if not cur.fetchone():
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404
        
        cur.execute("""
            INSERT INTO customer_feedback 
            (customer_id, order_id, rating, comment, category, responded_by, branch_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (customer_id, order_id, rating, comment, category, staff_name, branch_id))
        
        feedback_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"Feedback added for customer {customer_id} by {staff_name}")
        return jsonify({'success': True, 'id': feedback_id})
        
    except Exception as e:
        logger.error(f"Error adding customer feedback: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/purchases', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_purchases(customer_id):
    """Get customer purchase history"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        cur.execute("""
            SELECT 
                id,
                date as purchase_date,
                total as amount,
                items,
                payment_method,
                staff,
                timestamp
            FROM daily_sales 
            WHERE customer_id = %s 
            ORDER BY timestamp DESC 
            LIMIT 20
        """, (customer_id,))
        
        purchases = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'purchases': purchases})
        
    except Exception as e:
        logger.error(f"Error getting customer purchases: {e}")
        return jsonify({'success': True, 'purchases': []}), 200
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/communications', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_communications(customer_id):
    """Get customer communications history"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': True, 'communications': []})
        
        cur = conn.cursor()
        cur.execute("""
            SELECT id, type, subject, content, status, sent_at, opened_at, clicked_at
            FROM customer_communications
            WHERE customer_id = %s
            ORDER BY sent_at DESC
            LIMIT 50
        """, (customer_id,))
        
        communications = cur.fetchall()
        cur.close()
        
        return jsonify({'success': True, 'communications': communications})
        
    except Exception as e:
        logger.error(f"Error getting customer communications: {e}")
        return jsonify({'success': True, 'communications': []}), 200
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/churn-risk', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_churn_risk(customer_id):
    """Compute churn risk on read from daily_sales and store the row.

    Returns null only when the customer has no sales in the session branch.
    """
    conn = None
    try:
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        cur.execute(
            "SELECT id, name FROM customers WHERE id = %s AND branch_id = %s",
            (customer_id, branch_id),
        )
        customer = cur.fetchone()
        if not customer:
            cur.close()
            return jsonify({'success': False, 'error': 'Customer not found'}), 404

        cur.execute(
            """
            SELECT created_at
            FROM daily_sales
            WHERE branch_id = %s
              AND (customer_id = %s
                   OR (customer_id IS NULL AND customer_name = %s))
              AND created_at IS NOT NULL
            ORDER BY created_at ASC
            """,
            (branch_id, customer_id, customer['name']),
        )
        visits = [row['created_at'] for row in cur.fetchall()]
        if not visits:
            cur.execute(
                "DELETE FROM customer_churn_risk WHERE customer_id = %s",
                (customer_id,),
            )
            conn.commit()
            cur.close()
            return jsonify({'success': True, 'churn_risk': None})

        today = datetime.now().date()
        visit_dates = sorted({visit.date() for visit in visits})
        last_visit = visit_dates[-1]
        days_since = max(0, (today - last_visit).days)
        cutoff = today - timedelta(days=90)
        visits_90 = sum(1 for day in visit_dates if day >= cutoff)

        if len(visit_dates) >= 2:
            gaps = [
                (visit_dates[i + 1] - visit_dates[i]).days
                for i in range(len(visit_dates) - 1)
            ]
            avg_gap = round(sum(gaps) / len(gaps), 2)
        else:
            avg_gap = 0

        # A customer with one visit has no gap yet: assume a 14-day cycle.
        expected = avg_gap if avg_gap >= 1 else 14
        risk_score = min(100.0, round(days_since / expected * 50, 2))
        if risk_score >= 70:
            risk_level = 'high'
            recommendations = 'Send re-engagement offer with discount'
        elif risk_score >= 40:
            risk_level = 'medium'
            recommendations = 'Send personalized email with new menu items'
        else:
            risk_level = 'low'
            recommendations = 'Customer is active - maintain good service'
        predicted = last_visit + timedelta(days=int(math.ceil(expected * 2)))

        cur.execute(
            """
            INSERT INTO customer_churn_risk
                (customer_id, risk_score, risk_level, days_since_last_visit,
                 avg_visit_frequency, predicted_churn_date, last_assessment,
                 recommendations)
            VALUES (%s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP, %s)
            ON CONFLICT (customer_id) DO UPDATE SET
                risk_score = EXCLUDED.risk_score,
                risk_level = EXCLUDED.risk_level,
                days_since_last_visit = EXCLUDED.days_since_last_visit,
                avg_visit_frequency = EXCLUDED.avg_visit_frequency,
                predicted_churn_date = EXCLUDED.predicted_churn_date,
                last_assessment = CURRENT_TIMESTAMP,
                recommendations = EXCLUDED.recommendations
            RETURNING risk_score, risk_level, days_since_last_visit,
                      avg_visit_frequency, predicted_churn_date,
                      last_assessment, recommendations
            """,
            (
                customer_id,
                risk_score,
                risk_level,
                days_since,
                avg_gap,
                predicted,
                recommendations,
            ),
        )
        row = cur.fetchone()
        conn.commit()
        cur.close()

        return jsonify({
            'success': True,
            'churn_risk': {
                'risk_score': float(row['risk_score']),
                'risk_level': row['risk_level'],
                'days_since_last_visit': row['days_since_last_visit'],
                'visits_last_90_days': visits_90,
                'avg_visit_frequency': float(row['avg_visit_frequency'] or 0),
                'predicted_churn_date': (
                    row['predicted_churn_date'].isoformat()
                    if row['predicted_churn_date'] else None
                ),
                'last_assessment': (
                    row['last_assessment'].isoformat()
                    if row['last_assessment'] else None
                ),
                'recommendations': row['recommendations'],
            },
        })

    except Exception as e:
        logger.error(f"Error getting churn risk: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/customers/<int:customer_id>/segment', methods=['GET'])
@login_required
@granular_permission_required('customers.view')
def get_customer_segment(customer_id):
    """Get customer segment information"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': True, 'segment': None})
        
        cur = conn.cursor()
        cur.execute("""
            SELECT cs.id, cs.name, cs.description, cs.color
            FROM customer_segments cs
            JOIN customer_segment_members csm ON cs.id = csm.segment_id
            WHERE csm.customer_id = %s
        """, (customer_id,))
        
        segment = cur.fetchone()
        cur.close()
        
        return jsonify({'success': True, 'segment': segment})
        
    except Exception as e:
        logger.error(f"Error getting customer segment: {e}")
        return jsonify({'success': True, 'segment': None}), 200
    finally:
        if conn:
            release_db_connection(conn)
