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
                'receipt_footer': 'Thank you for dining with us! Please come again.'
            })
        
        cur = conn.cursor()
        
        # Get restaurant info for current branch
        branch_id = session.get('branch_id')
        if branch_id:
            cur.execute("""
                SELECT ri.*, b.receipt_footer as branch_receipt_footer 
                FROM restaurant_info ri
                LEFT JOIN branches b ON b.id = ri.branch_id
                WHERE ri.branch_id = %s
            """, (branch_id,))
            info = cur.fetchone()
            if info:
                # Use branch-specific footer if available, otherwise use restaurant_info footer
                if info.get('branch_receipt_footer'):
                    info['receipt_footer'] = info['branch_receipt_footer']
                cur.close()
                return jsonify(info)
        
        # Fallback: get default restaurant info (id=1)
        cur.execute("SELECT * FROM restaurant_info WHERE id = 1")
        info = cur.fetchone()
        cur.close()
        
        if info:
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
                'receipt_footer': 'Thank you for dining with us! Please come again.'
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
        data = request.json
        
        # Sanitize all string fields
        name = sanitize_string(data.get('name', ''))
        if not name:
            return jsonify({'success': False, 'error': 'Restaurant name is required'}), 400
        address = sanitize_string(data.get('address', ''))
        city = sanitize_string(data.get('city', ''))
        state = sanitize_string(data.get('state', ''))
        zip_code = sanitize_string(data.get('zip', ''))
        phone = sanitize_string(data.get('phone', ''))
        receipt_footer = sanitize_string(data.get('receipt_footer', 'Thank you for dining with us! Please come again.'))
        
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
                data.get('tax_rate', 16.0), logo, receipt_footer, branch_id
            ))
        else:
            # Insert new record
            cur.execute("""
                INSERT INTO restaurant_info (branch_id, name, address, city, state, zip, phone, tax_rate, logo, receipt_footer)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (
                branch_id, name, address, city, state, zip_code, phone,
                data.get('tax_rate', 16.0), logo, receipt_footer
            ))
        
        conn.commit()
        cur.close()
        
        logger.info(f"✅ Restaurant info updated for branch {branch_id}")
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error updating restaurant info: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
