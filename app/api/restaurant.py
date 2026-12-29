"""Restaurant profile and branding."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

bp = Blueprint('restaurant', __name__)

@bp.route('/api/restaurant/info', methods=['GET'])
def get_restaurant_info():
    """Get restaurant information for current branch"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({
                'name': '',
                'address': '',
                'city': '',
                'state': '',
                'zip': '',
                'phone': '',
                'tax_rate': 16.0,
                'logo': None,
                'receipt_footer': 'Thank you for dining with us! Please come again.',
                'show_station_on_receipt': False
            })
        
        cur = conn.cursor()
        
        # Get restaurant info for current branch
        branch_id = session.get('branch_id')
        if branch_id:
            cur.execute("""
                SELECT ri.*, b.receipt_footer as branch_receipt_footer,
                       b.settings->>'show_station_on_receipt' AS station_on_receipt_setting
                FROM restaurant_info ri
                LEFT JOIN branches b ON b.id = ri.branch_id
                WHERE ri.branch_id = %s
            """, (branch_id,))
            info = cur.fetchone()
            if info:
                # Use branch-specific footer if available, otherwise use restaurant_info footer
                if info.get('branch_receipt_footer'):
                    info['receipt_footer'] = info['branch_receipt_footer']
                # A branch setting, stored in the branch settings JSON: no new
                # column and no migration. Missing means off, as before.
                raw = info.pop('station_on_receipt_setting', None)
                info['show_station_on_receipt'] = str(raw).lower() in ('true', '1', 't')
                cur.close()
                return jsonify(info)
        
        # Fallback: get default restaurant info (id=1)
        cur.execute("SELECT * FROM restaurant_info WHERE id = 1")
        info = cur.fetchone()
        cur.close()
        
        if info:
            info['show_station_on_receipt'] = False
            return jsonify(info)
        else:
            return jsonify({
                'name': '',
                'address': '',
                'city': '',
                'state': '',
                'zip': '',
                'phone': '',
                'tax_rate': 16.0,
                'logo': None,
                'receipt_footer': 'Thank you for dining with us! Please come again.',
                'show_station_on_receipt': False
            })
            
    except Exception as e:
        logger.error(f"Error getting restaurant info: {e}")
        return jsonify({'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/restaurant/info', methods=['POST'])
@login_required
@granular_permission_required('settings.restaurant')
def update_restaurant_info():
    """Update restaurant information for current branch with sanitization"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        
        # Sanitize all string fields
        name = sanitize_string(data.get('name', ''))
        if not name:
            return jsonify({'success': False, 'error': 'Restaurant name is required'}), 400
        
        # Column limits, so an over-long value is a 400 instead of a database
        # error that leaks the constraint name back to the browser.
        limits = {'name': 255, 'address': 255, 'city': 100, 'state': 50, 'zip': 20, 'phone': 50}
        values = {
            'name': name,
            'address': data.get('address', ''),
            'city': data.get('city', ''),
            'state': data.get('state', ''),
            'zip': data.get('zip', ''),
            'phone': data.get('phone', ''),
        }
        for field, limit in limits.items():
            if len(values[field] or '') > limit:
                return jsonify({
                    'success': False,
                    'error': f'{field} must be {limit} characters or fewer'
                }), 400
        
        # Every subsequent sale computes its VAT from this number.
        tax_rate = data.get('tax_rate', 16.0)
        try:
            tax_rate = float(tax_rate)
        except (TypeError, ValueError):
            return jsonify({'success': False, 'error': 'Tax rate must be a number'}), 400
        if tax_rate < 0 or tax_rate > 100:
            return jsonify({'success': False, 'error': 'Tax rate must be between 0 and 100'}), 400
        address = sanitize_string(data.get('address', ''))
        city = sanitize_string(data.get('city', ''))
        state = sanitize_string(data.get('state', ''))
        zip_code = sanitize_string(data.get('zip', ''))
        phone = sanitize_string(data.get('phone', ''))
        receipt_footer = sanitize_string(data.get('receipt_footer', 'Thank you for dining with us! Please come again.'))

        # A branch setting, stored in branches.settings (JSON): the value is
        # only written when the form sends it, so an older client cannot reset it.
        show_station_on_receipt = data.get('show_station_on_receipt')
        if show_station_on_receipt is not None and not isinstance(show_station_on_receipt, bool):
            return jsonify({
                'success': False,
                'error': 'show_station_on_receipt must be true or false'
            }), 400
        
        # Validate logo data (base64 images)
        logo = data.get('logo')
        if logo and isinstance(logo, str):
            # Only allow data URLs with images
            if not logo.startswith('data:image/'):
                logo = None
                logger.warning("Invalid logo format rejected")
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Update restaurant info for current branch with receipt_footer
        # Check if restaurant_info already exists for this branch
        cur.execute("SELECT id FROM restaurant_info WHERE branch_id = %s", (branch_id,))
        existing = cur.fetchone()
        
        if not existing:
            # schema.sql still pins restaurant_info to a single row
            # (CHECK (id = 1)), so a second branch cannot store its own row yet.
            # migrations/010 lifts that; until it runs, say so plainly instead of
            # returning a primary-key traceback.
            cur.execute("SELECT COUNT(*) AS n FROM restaurant_info")
            if (cur.fetchone() or {}).get('n'):
                cur.close()
                return jsonify({
                    'success': False,
                    'error': 'Restaurant details are limited to one branch until migration 010 is applied'
                }), 409
        
        if existing:
            # Update existing record
            cur.execute("""
                UPDATE restaurant_info 
                SET name = %s, address = %s, city = %s, state = %s, zip = %s, 
                    phone = %s, tax_rate = %s, logo = %s, receipt_footer = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE branch_id = %s
            """, (
                name, address, city, state, zip_code, phone,
                tax_rate, logo, receipt_footer, branch_id
            ))
        else:
            # Insert new record
            cur.execute("""
                INSERT INTO restaurant_info (branch_id, name, address, city, state, zip, phone, tax_rate, logo, receipt_footer)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (
                branch_id, name, address, city, state, zip_code, phone,
                tax_rate, logo, receipt_footer
            ))

        if show_station_on_receipt is not None:
            cur.execute("""
                UPDATE branches
                SET settings = COALESCE(settings, '{}'::jsonb)
                               || jsonb_build_object('show_station_on_receipt', %s::boolean)
                WHERE id = %s
            """, (show_station_on_receipt, branch_id))
        
        conn.commit()
        cur.close()
        
        logger.info(f"Restaurant info updated for branch {branch_id}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating restaurant info: {e}")
        if conn:
            conn.rollback()
        # Not str(e): it carried SQL constraint text to the client.
        return jsonify({'success': False, 'error': 'Could not save restaurant details'}), 500
    finally:
        if conn:
            release_db_connection(conn)
