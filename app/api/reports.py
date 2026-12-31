"""Sales, inventory, customer, staff and financial reports."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers
from app.loyalty import KSH_PER_POINT, tier_for

bp = Blueprint('reports', __name__)

@bp.route('/api/sales', methods=['GET'])
@login_required
@granular_permission_required('reports.view_sales')
def get_sales():
    """Get sales data"""
    conn = None
    try:
        period = request.args.get('period', 'today')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'sales': []}), 500
        
        cur = conn.cursor()
        
        now = datetime.now()
        
        # Dates are stored zero padded (%m/%d/%Y). They used to be built here
        # unpadded and compared as text, so "today" matched nothing on days 1-9
        # and the week window lost rows across a month boundary. Compare as
        # dates instead of strings.
        def day(days_ago=0):
            return (now - timedelta(days=days_ago)).date()
        
        # Sales belong to a branch; without this every till saw every branch.
        branch_id = session.get('branch_id')
        scope = " AND branch_id = %s" if branch_id else ""
        scope_params = (branch_id,) if branch_id else ()
        
        if period == 'today':
            cur.execute(
                "SELECT * FROM daily_sales WHERE TO_DATE(date, 'MM/DD/YYYY') = %s" + scope
                + " ORDER BY timestamp DESC",
                (day(),) + scope_params
            )
            
        elif period == 'yesterday':
            cur.execute(
                "SELECT * FROM daily_sales WHERE TO_DATE(date, 'MM/DD/YYYY') = %s" + scope
                + " ORDER BY timestamp DESC",
                (day(1),) + scope_params
            )
            
        elif period == 'week':
            cur.execute(
                "SELECT * FROM daily_sales WHERE TO_DATE(date, 'MM/DD/YYYY') >= %s" + scope
                + " ORDER BY date DESC, timestamp DESC",
                (day(7),) + scope_params
            )
            
        elif period == 'month':
            cur.execute(
                "SELECT * FROM daily_sales WHERE TO_DATE(date, 'MM/DD/YYYY') >= %s" + scope
                + " ORDER BY date DESC, timestamp DESC",
                (day(30),) + scope_params
            )
            
        else:
            cur.execute("SELECT * FROM daily_sales WHERE TRUE" + scope
                        + " ORDER BY timestamp DESC LIMIT 100", scope_params)
        
        sales = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float for JSON serialization
        sales_list = []
        for sale in sales:
            sale_dict = dict(sale)
            if 'total' in sale_dict and sale_dict['total'] is not None:
                sale_dict['total'] = float(sale_dict['total'])
            if 'tip' in sale_dict and sale_dict['tip'] is not None:
                sale_dict['tip'] = float(sale_dict['tip'])
            if 'tendered' in sale_dict and sale_dict['tendered'] is not None:
                sale_dict['tendered'] = float(sale_dict['tendered'])
            if 'change' in sale_dict and sale_dict['change'] is not None:
                sale_dict['change'] = float(sale_dict['change'])
            sales_list.append(sale_dict)
        
        return jsonify({'success': True, 'sales': sales_list})
        
    except Exception as e:
        logger.error(f"Error getting sales: {e}")
        return jsonify({'success': False, 'error': str(e), 'sales': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/reports/inventory', methods=['GET'])
@login_required
@granular_permission_required('reports.view_inventory')
def get_inventory_report():
    """Get inventory report with stock levels, value, and movement"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current inventory levels
        cur.execute("""
            SELECT 
                i.id, i.name, i.stock, i.unit, i.reorder, i.cost,
                (i.stock * i.cost) as total_value,
                CASE 
                    WHEN i.stock <= 0 THEN 'out_of_stock'
                    WHEN i.stock <= i.reorder THEN 'low_stock'
                    ELSE 'in_stock'
                END as stock_status
            FROM inventory_items i
            WHERE i.branch_id = %s
            ORDER BY i.name
        """, (branch_id,))
        
        current_inventory = cur.fetchall()
        
        # Get inventory transactions for the period
        cur.execute("""
            SELECT 
                it.*,
                DATE(it.created_at) as transaction_date
            FROM inventory_transactions it
            WHERE it.branch_id = %s
                AND DATE(it.created_at) BETWEEN %s AND %s
            ORDER BY it.created_at DESC
        """, (branch_id, start_date, end_date))
        
        transactions = cur.fetchall()
        
        # Calculate summary statistics
        total_value = sum((item['total_value'] or 0) for item in current_inventory)
        low_stock_count = sum(1 for item in current_inventory if item['stock_status'] == 'low_stock')
        out_of_stock_count = sum(1 for item in current_inventory if item['stock_status'] == 'out_of_stock')
        
        # Calculate total received and sold in period
        total_received = sum(t['quantity'] for t in transactions if t['type'] == 'received')
        total_sold = sum(t['quantity'] for t in transactions if t['type'] == 'sold')
        
        cur.close()
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_value': float(total_value),
                    'total_items': len(current_inventory),
                    'low_stock_count': low_stock_count,
                    'out_of_stock_count': out_of_stock_count,
                    'total_received': float(total_received),
                    'total_sold': float(total_sold)
                },
                'current_inventory': current_inventory,
                'transactions': transactions
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating inventory report: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/reports/customers', methods=['GET'])
@login_required
@granular_permission_required('reports.view_customers')
def get_customer_report():
    """Get customer report with loyalty tiers and purchase history"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get all customers with their stats - FIXED
        cur.execute("""
            SELECT 
                c.id, c.name, c.phone, c.email,
                COALESCE(c.loyalty_points, 0) as loyalty_points,
                COALESCE(c.lifetime_points, 0) as lifetime_points,
                COALESCE(c.total_spent, 0) as total_spent,
                COALESCE(c.visit_count, 0) as visit_count,
                c.created_at,
                CASE 
                    WHEN COALESCE(c.lifetime_points, 0) >= 1000 THEN 'Gold'
                    WHEN COALESCE(c.lifetime_points, 0) >= 500 THEN 'Silver'
                    ELSE 'Bronze'
                END as tier
            FROM customers c
            WHERE c.branch_id = %s
            ORDER BY c.total_spent DESC
        """, (branch_id,))
        
        customers = cur.fetchall()
        
        # Convert Decimal to float
        customers_list = []
        for c in customers:
            customers_list.append({
                'id': c['id'],
                'name': c['name'],
                'phone': c['phone'],
                'email': c['email'],
                'loyalty_points': float(c['loyalty_points'] or 0),
                'lifetime_points': c['lifetime_points'] or 0,
                'total_spent': float(c['total_spent'] or 0),
                'visit_count': c['visit_count'] or 0,
                'created_at': c['created_at'],
                'tier': c['tier']
            })
        
        cur.close()
        
        # Calculate summary
        total_customers = len(customers_list)
        gold_count = sum(1 for c in customers_list if c['tier'] == 'Gold')
        silver_count = sum(1 for c in customers_list if c['tier'] == 'Silver')
        bronze_count = sum(1 for c in customers_list if c['tier'] == 'Bronze')
        total_loyalty_points = sum(c['loyalty_points'] for c in customers_list)
        total_customer_spent = sum(c['total_spent'] for c in customers_list)
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_customers': total_customers,
                    'gold_count': gold_count,
                    'silver_count': silver_count,
                    'bronze_count': bronze_count,
                    'total_loyalty_points': total_loyalty_points,
                    'total_customer_spent': total_customer_spent,
                    'avg_spent_per_customer': total_customer_spent / total_customers if total_customers > 0 else 0
                },
                'customers': customers_list,
                'period_purchases': []
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating customer report: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/reports/staff', methods=['GET'])
@login_required
@granular_permission_required('reports.view_staff')
def get_staff_report():
    """Get staff performance report"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get staff performance metrics - FIXED SQL
        cur.execute("""
            SELECT 
                ds.staff,
                COUNT(ds.id) as order_count,
                COALESCE(SUM(ds.total), 0) as total_sales,
                COALESCE(AVG(ds.total), 0) as avg_order_value,
                COUNT(DISTINCT ds.customer_name) as unique_customers,
                COALESCE(SUM(ds.tip), 0) as total_tips
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND ds.staff IS NOT NULL
                AND ds.staff != ''
                AND DATE(ds.created_at) BETWEEN %s AND %s
            GROUP BY ds.staff
            ORDER BY total_sales DESC
        """, (branch_id, start_date, end_date))
        
        staff_performance = cur.fetchall()
        
        # Convert to list of dicts with proper float conversion
        performance_list = []
        for row in staff_performance:
            performance_list.append({
                'staff': row['staff'],
                'order_count': row['order_count'] or 0,
                'total_sales': float(row['total_sales'] or 0),
                'avg_order_value': float(row['avg_order_value'] or 0),
                'unique_customers': row['unique_customers'] or 0,
                'total_tips': float(row['total_tips'] or 0)
            })
        
        cur.close()
        
        # Calculate summary
        total_orders = sum(p['order_count'] for p in performance_list)
        total_sales = sum(p['total_sales'] for p in performance_list)
        total_tips = sum(p['total_tips'] for p in performance_list)
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_staff': len(performance_list),
                    'total_orders': total_orders,
                    'total_sales': total_sales,
                    'total_tips': total_tips,
                    'avg_sales_per_staff': total_sales / len(performance_list) if performance_list else 0
                },
                'staff_performance': performance_list,
                'hourly_breakdown': []
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating staff report: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/reports/financial', methods=['GET'])
@login_required
@granular_permission_required('reports.view_financial')
def get_financial_report():
    """Get financial summary with profit/loss"""
    conn = None
    try:
        start_date = request.args.get('start_date')
        end_date = request.args.get('end_date')
        branch_id = session.get('branch_id')
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get sales data
        cur.execute("""
            SELECT 
                DATE(ds.timestamp) as sale_date,
                COUNT(ds.id) as order_count,
                SUM(ds.total) as total_revenue,
                SUM(ds.tip) as total_tips,
                SUM(ds.total - COALESCE(ds.tip, 0)) as food_revenue
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND DATE(ds.timestamp) BETWEEN %s AND %s
            GROUP BY DATE(ds.timestamp)
            ORDER BY sale_date
        """, (branch_id, start_date, end_date))
        
        daily_revenue = cur.fetchall()
        
        # Get cost of goods sold from inventory transactions
        cur.execute("""
            SELECT 
                SUM(it.quantity * it.cost_per_unit) as total_cogs
            FROM inventory_transactions it
            WHERE it.branch_id = %s
                AND it.type = 'sold'
                AND DATE(it.created_at) BETWEEN %s AND %s
        """, (branch_id, start_date, end_date))
        
        cogs_result = cur.fetchone()
        total_cogs = cogs_result['total_cogs'] if cogs_result and cogs_result['total_cogs'] else 0
        
        # Get payment method breakdown
        cur.execute("""
            SELECT 
                ds.payment_method,
                COUNT(ds.id) as order_count,
                SUM(ds.total) as total_amount
            FROM daily_sales ds
            WHERE ds.branch_id = %s
                AND DATE(ds.timestamp) BETWEEN %s AND %s
            GROUP BY ds.payment_method
        """, (branch_id, start_date, end_date))
        
        payment_breakdown = cur.fetchall()
        
        # Calculate totals
        total_revenue = sum(d['total_revenue'] or 0 for d in daily_revenue)
        total_tips = sum(d['total_tips'] or 0 for d in daily_revenue)
        
        # Calculate profit (simple: revenue - COGS)
        gross_profit = total_revenue - (total_cogs or 0)
        profit_margin = (gross_profit / total_revenue * 100) if total_revenue > 0 else 0
        
        cur.close()
        
        return jsonify({
            'success': True,
            'report': {
                'summary': {
                    'total_revenue': float(total_revenue),
                    'total_tips': float(total_tips),
                    'total_cogs': float(total_cogs or 0),
                    'gross_profit': float(gross_profit),
                    'profit_margin': round(profit_margin, 2),
                    'total_orders': sum(d['order_count'] or 0 for d in daily_revenue),
                    'avg_daily_revenue': float(total_revenue / len(daily_revenue)) if daily_revenue else 0
                },
                'daily_breakdown': daily_revenue,
                'payment_breakdown': payment_breakdown
            }
        })
        
    except Exception as e:
        logger.error(f"Error generating financial report: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/reports/kitchen-stations', methods=['GET'])
@login_required
@granular_permission_required('reports.view_sales')
def get_kitchen_stations_report():
    """Per-station prep analytics from the C1 station events.

    Read-only. Built on kitchen_station_events: old tickets without events are
    excluded. Per station: tickets, items, average wait (order created -> first
    started/reopened event), average prep (latest started/reopened -> latest
    ready when ready is after start), and the share of finished preps under
    five minutes. A group is one (order, station code); a reopen restarts prep.
    """
    conn = None
    try:
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        start_date = (request.args.get('start_date') or '').strip()
        end_date = (request.args.get('end_date') or '').strip()
        try:
            start = datetime.strptime(start_date, '%Y-%m-%d').date()
            end = datetime.strptime(end_date, '%Y-%m-%d').date()
        except ValueError:
            return jsonify({
                'success': False,
                'error': 'start_date and end_date must be YYYY-MM-DD',
            }), 400
        if start > end:
            return jsonify({
                'success': False,
                'error': 'start_date must be on or before end_date',
            }), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        cur = conn.cursor()

        # Both the event and its order must belong to the session branch, and
        # only orders created inside the date range are counted.
        cur.execute("""
            SELECT e.order_id, e.station_code, e.event, e.created_at,
                   o.created_at AS order_created_at, o.items
            FROM kitchen_station_events e
            JOIN kitchen_orders o ON o.id = e.order_id
            WHERE e.branch_id = %s AND o.branch_id = %s
              AND o.created_at::date BETWEEN %s AND %s
            ORDER BY e.order_id, e.station_code, e.created_at, e.id
        """, (branch_id, branch_id, start, end))
        rows = cur.fetchall()

        # The date station history begins for this branch: the first event, or
        # today when the branch has no station events yet.
        cur.execute("""
            SELECT MIN(created_at)::date AS first_event
            FROM kitchen_station_events WHERE branch_id = %s
        """, (branch_id,))
        since_row = cur.fetchone()
        first_event = since_row['first_event'] if since_row else None
        history_since = first_event or datetime.now().date()

        cur.execute(
            "SELECT code, name FROM kitchen_stations WHERE branch_id = %s",
            (branch_id,),
        )
        station_names = {row['code']: row['name'] for row in cur.fetchall()}
        cur.close()

        # Group events per (order, station code) and parse each order's lines
        # once. Later events are history; the map is not read here.
        groups = {}
        order_items = {}
        for row in rows:
            key = (row['order_id'], row['station_code'])
            group = groups.setdefault(key, {
                'station_code': row['station_code'],
                'order_created_at': row['order_created_at'],
                'events': [],
            })
            group['events'].append({
                'event': row['event'],
                'created_at': row['created_at'],
            })
            if row['order_id'] not in order_items:
                lines = row['items']
                if isinstance(lines, str):
                    try:
                        lines = json.loads(lines)
                    except ValueError:
                        lines = []
                order_items[row['order_id']] = lines if isinstance(lines, list) else []

        per_station = {}
        ticket_ids = set()
        all_waits = []
        all_preps = []

        for (order_id, code), group in groups.items():
            ticket_ids.add(order_id)
            starts = [
                e['created_at'] for e in group['events']
                if e['event'] in ('started', 'reopened')
            ]
            readies = [
                e['created_at'] for e in group['events']
                if e['event'] == 'ready'
            ]

            wait_seconds = None
            first_start = min(starts) if starts else None
            if first_start and group['order_created_at']:
                wait_seconds = max(
                    0.0, (first_start - group['order_created_at']).total_seconds()
                )

            prep_seconds = None
            if starts and readies:
                last_start = max(starts)
                last_ready = max(readies)
                # A reopen restarts prep; an earlier ready does not finish it.
                if last_ready >= last_start:
                    prep_seconds = (last_ready - last_start).total_seconds()

            items_count = 0
            for line in order_items.get(order_id, []):
                if isinstance(line, dict) and line.get('station_code') == code:
                    try:
                        items_count += float(line.get('quantity') or 0)
                    except (TypeError, ValueError):
                        pass

            stat = per_station.setdefault(code, {
                'station_code': code,
                'station_name': station_names.get(code) or code,
                'tickets': 0,
                'items': 0,
                'waits': [],
                'preps': [],
            })
            stat['tickets'] += 1
            stat['items'] += items_count
            if wait_seconds is not None:
                stat['waits'].append(wait_seconds)
                all_waits.append(wait_seconds)
            if prep_seconds is not None:
                stat['preps'].append(prep_seconds)
                all_preps.append(prep_seconds)

        def round_items(value):
            return int(value) if float(value).is_integer() else round(value, 3)

        def avg(values):
            return round(sum(values) / len(values), 1) if values else None

        stations_out = []
        for code, stat in per_station.items():
            preps = stat['preps']
            stations_out.append({
                'station_code': code,
                'station_name': stat['station_name'],
                'tickets': stat['tickets'],
                'items': round_items(stat['items']),
                'avg_wait_seconds': avg(stat['waits']),
                'avg_prep_seconds': avg(preps),
                'percent_under_5_min': (
                    round(len([p for p in preps if p < 300]) / len(preps) * 100, 1)
                    if preps else None
                ),
            })
        stations_out.sort(
            key=lambda s: (-s['tickets'], s['station_name'].lower(), s['station_code'])
        )

        summary = {
            'total_tickets': len(ticket_ids),
            'total_items': round_items(sum(s['items'] for s in per_station.values())),
            'avg_wait_seconds': avg(all_waits),
            'avg_prep_seconds': avg(all_preps),
            'percent_under_5_min': (
                round(len([p for p in all_preps if p < 300]) / len(all_preps) * 100, 1)
                if all_preps else None
            ),
        }

        return jsonify({
            'success': True,
            'report': {
                'summary': summary,
                'stations': stations_out,
                'history_since': history_since.isoformat(),
                'start_date': start_date,
                'end_date': end_date,
            },
        })

    except Exception as e:
        logger.error(f"Error generating kitchen stations report: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/reports/loyalty', methods=['GET'])
@login_required
@granular_permission_required('reports.view_customers')
def get_loyalty_report():
    """Loyalty ledger report for a date range, scoped to the session branch."""
    conn = None
    try:
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        start_date = (request.args.get('start_date') or '').strip()
        end_date = (request.args.get('end_date') or '').strip()
        try:
            start = datetime.strptime(start_date, '%Y-%m-%d').date()
            end = datetime.strptime(end_date, '%Y-%m-%d').date()
        except ValueError:
            return jsonify({
                'success': False,
                'error': 'start_date and end_date must be YYYY-MM-DD',
            }), 400
        if start > end:
            return jsonify({
                'success': False,
                'error': 'start_date must be on or before end_date',
            }), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        cur = conn.cursor()

        cur.execute(
            """
            SELECT lt.created_at, lt.customer_id, c.name AS customer_name,
                   lt.points_delta, lt.reason, lt.order_id, lt.staff, lt.notes
            FROM loyalty_transactions lt
            LEFT JOIN customers c
              ON c.id = lt.customer_id AND c.branch_id = lt.branch_id
            WHERE lt.branch_id = %s
              AND lt.created_at::date BETWEEN %s AND %s
            ORDER BY lt.created_at DESC, lt.id DESC
            """,
            (branch_id, start, end),
        )
        rows = cur.fetchall()

        cur.execute(
            """
            SELECT TO_CHAR(created_at, 'YYYY-MM') AS month,
                   COALESCE(SUM(CASE WHEN reason = 'earned'
                                     THEN points_delta ELSE 0 END), 0) AS issued,
                   COALESCE(ABS(SUM(CASE WHEN reason = 'redeemed'
                                         THEN points_delta ELSE 0 END)), 0) AS redeemed,
                   COALESCE(SUM(CASE WHEN reason = 'adjustment'
                                     THEN points_delta ELSE 0 END), 0) AS adjusted
            FROM loyalty_transactions
            WHERE branch_id = %s AND created_at::date BETWEEN %s AND %s
            GROUP BY month
            ORDER BY month ASC
            """,
            (branch_id, start, end),
        )
        by_month = [
            {
                'month': row['month'],
                'issued': int(row['issued'] or 0),
                'redeemed': int(row['redeemed'] or 0),
                'adjusted': int(row['adjusted'] or 0),
            }
            for row in cur.fetchall()
        ]

        cur.execute(
            "SELECT COALESCE(SUM(loyalty_points), 0) AS outstanding "
            "FROM customers WHERE branch_id = %s",
            (branch_id,),
        )
        outstanding_points = int(cur.fetchone()['outstanding'] or 0)

        ledger = []
        earned_by_customer = {}
        redeemed_by_customer = {}
        earning_customers = set()
        points_issued = 0
        points_redeemed = 0
        points_adjusted = 0
        for row in rows:
            delta = int(row['points_delta'] or 0)
            reason = row['reason']
            if reason == 'earned' and delta > 0:
                points_issued += delta
                earned_by_customer[row['customer_id']] = (
                    earned_by_customer.get(row['customer_id'], 0) + delta
                )
                earning_customers.add(row['customer_id'])
            elif reason == 'redeemed' and delta < 0:
                points_redeemed += -delta
                redeemed_by_customer[row['customer_id']] = (
                    redeemed_by_customer.get(row['customer_id'], 0) + (-delta)
                )
            elif reason == 'adjustment':
                points_adjusted += delta
            ledger.append({
                'date': row['created_at'].isoformat() if row['created_at'] else None,
                'customer_id': row['customer_id'],
                'customer': row['customer_name'] or '',
                'reason': reason,
                'points': delta,
                'sale': row['order_id'],
                'staff': row['staff'],
                'notes': row['notes'],
            })

        top_customers = []
        if earned_by_customer or redeemed_by_customer:
            active_ids = sorted(set(earned_by_customer) | set(redeemed_by_customer))
            cur.execute(
                """
                SELECT id, name, lifetime_points FROM customers
                WHERE branch_id = %s AND id = ANY(%s)
                """,
                (branch_id, active_ids),
            )
            customer_info = {row['id']: row for row in cur.fetchall()}
            cur.execute(
                """
                SELECT customer_id, COALESCE(SUM(total), 0) AS spend
                FROM daily_sales
                WHERE branch_id = %s AND customer_id = ANY(%s)
                  AND created_at::date BETWEEN %s AND %s
                GROUP BY customer_id
                """,
                (branch_id, active_ids, start, end),
            )
            spend_by_customer = {
                row['customer_id']: float(row['spend'] or 0)
                for row in cur.fetchall()
            }
            for customer_id in active_ids:
                info = customer_info.get(customer_id)
                if not info:
                    continue
                lifetime = int(info['lifetime_points'] or 0)
                top_customers.append({
                    'customer_id': customer_id,
                    'customer': info['name'] or '',
                    'tier': tier_for(lifetime),
                    'lifetime_points': lifetime,
                    'points_earned': earned_by_customer.get(customer_id, 0),
                    'points_redeemed': redeemed_by_customer.get(customer_id, 0),
                    'spend': spend_by_customer.get(customer_id, 0.0),
                })
            top_customers.sort(
                key=lambda c: (
                    -c['points_earned'],
                    -c['points_redeemed'],
                    -c['spend'],
                    c['customer'].lower(),
                )
            )
            top_customers = top_customers[:10]

        cur.close()

        summary = {
            'points_issued': points_issued,
            'points_redeemed': points_redeemed,
            'points_adjusted': points_adjusted,
            'net_change': points_issued - points_redeemed + points_adjusted,
            'outstanding_points': outstanding_points,
            'outstanding_liability': float(
                (Decimal(outstanding_points) * KSH_PER_POINT).quantize(Decimal('0.01'))
            ),
            'customers_earning': len(earning_customers),
        }

        return jsonify({
            'success': True,
            'report': {
                'summary': summary,
                'by_month': by_month,
                'top_customers': top_customers,
                'ledger': ledger,
                'start_date': start_date,
                'end_date': end_date,
            },
        })

    except Exception as e:
        logger.error(f"Error generating loyalty report: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
