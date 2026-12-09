"""Sales, inventory, customer, staff and financial reports."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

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
                COALESCE(c.total_spent, 0) as total_spent,
                COALESCE(c.visit_count, 0) as visit_count,
                c.created_at,
                CASE 
                    WHEN COALESCE(c.loyalty_points, 0) >= 1000 THEN 'Gold'
                    WHEN COALESCE(c.loyalty_points, 0) >= 500 THEN 'Silver'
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
