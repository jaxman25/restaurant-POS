"""M-Pesa configuration, STK push and callbacks."""
import hmac
import os

from flask import current_app

from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers

from app.services.mpesa import (
    encrypt_value, decrypt_value, initiate_stk_push,
    query_transaction_status, get_api_base_url
)

bp = Blueprint('mpesa', __name__)

# Shown to the cashier in the Process Payment modal. Technical failures
# (connection errors, tracebacks, Safaricom internals) stay in the server log.
MPESA_PAYMENT_ERROR = 'Payment request failed. Please check M-Pesa settings or try again.'

_SAFE_STK_ERRORS = (
    'Missing M-Pesa configuration',
    'Invalid phone number',
    'Request timeout',
)


def _public_stk_error(error):
    """Return only messages that are safe and useful for a cashier to read."""
    message = str(error or '').strip()
    if message.startswith(_SAFE_STK_ERRORS):
        return message
    return MPESA_PAYMENT_ERROR

@bp.route('/api/mpesa/config', methods=['GET'])
@login_required
@permission_required('settings')
def get_mpesa_config():
    """Get M-Pesa configuration for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT id, business_name, business_short_name, payment_method, shortcode, 
                   till_number, environment, callback_url, is_active, is_default,
                   min_amount, max_amount, settings, last_tested_at, last_test_status,
                   CASE WHEN consumer_key IS NOT NULL THEN TRUE ELSE FALSE END as has_credentials
            FROM mpesa_config 
            WHERE branch_id = %s
        """, (branch_id,))
        
        config = cur.fetchone()
        cur.close()
        
        if config:
            # Mask sensitive info
            config_dict = dict(config)
            config_dict['consumer_key_set'] = config_dict.pop('has_credentials', False)
            
            # Add callback URL suggestion if not set
            if not config_dict.get('callback_url'):
                host = request.host_url.rstrip('/')
                if 'localhost' in host or '127.0.0.1' in host:
                    config_dict['suggested_callback_url'] = 'https://example.com/mpesa/callback'
                else:
                    config_dict['suggested_callback_url'] = f"{host}/api/mpesa/callback"
            
            return jsonify({'success': True, 'config': config_dict})
        else:
            # Return suggested defaults
            host = request.host_url.rstrip('/')
            if 'localhost' in host or '127.0.0.1' in host:
                suggested_url = 'https://example.com/mpesa/callback'
            else:
                suggested_url = f"{host}/api/mpesa/callback"
            return jsonify({
                'success': True, 
                'config': None,
                'suggested_callback_url': suggested_url
            })
        
    except Exception as e:
        logger.error(f"Error getting M-Pesa config: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/mpesa/config', methods=['POST', 'PUT'])
@login_required
@permission_required('settings')
def save_mpesa_config():
    """Save or update M-Pesa configuration"""
    conn = None
    try:
        data = request.json
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Validate required fields
        if not data.get('shortcode'):
            return jsonify({'success': False, 'error': 'Shortcode is required'}), 400
        
        # Validate shortcode format
        shortcode = str(data['shortcode']).strip()
        if not shortcode.isdigit():
            return jsonify({'success': False, 'error': 'Shortcode must contain only numbers'}), 400
        
        # Validate environment
        environment = data.get('environment', 'sandbox')
        if environment not in ['sandbox', 'production']:
            return jsonify({'success': False, 'error': 'Environment must be sandbox or production'}), 400
        
        # Validate payment method
        payment_method = data.get('payment_method', 'paybill')
        if payment_method not in ['paybill', 'till']:
            return jsonify({'success': False, 'error': 'Payment method must be paybill or till'}), 400
        
        # Validate till_number when payment method is till
        if payment_method == 'till' and not data.get('till_number'):
            return jsonify({'success': False, 'error': 'Till number is required when payment method is till'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Check if config already exists
        cur.execute("SELECT id, consumer_key, consumer_secret, passkey FROM mpesa_config WHERE branch_id = %s", (branch_id,))
        existing = cur.fetchone()
        
        # Handle credentials - preserve existing if not provided
        preserve_credentials = data.get('preserve_credentials', False)
        
        if existing and preserve_credentials:
            # Keep existing encrypted credentials
            encrypted_consumer_key = existing['consumer_key']
            encrypted_consumer_secret = existing['consumer_secret']
            encrypted_passkey = existing['passkey']
        else:
            # Encrypt new credentials
            encrypted_consumer_key = encrypt_value(data.get('consumer_key')) if data.get('consumer_key') else None
            encrypted_consumer_secret = encrypt_value(data.get('consumer_secret')) if data.get('consumer_secret') else None
            encrypted_passkey = encrypt_value(data.get('passkey')) if data.get('passkey') else None
            
            # For first-time setup, require all credentials
            if not existing and (not encrypted_consumer_key or not encrypted_consumer_secret or not encrypted_passkey):
                cur.close()
                return jsonify({'success': False, 'error': 'All API credentials are required for first-time setup'}), 400
        
        # Auto-generate callback URL if not provided
        callback_url = data.get('callback_url')
        ngrok_url = data.get('settings', {}).get('ngrok_url', '') if isinstance(data.get('settings'), dict) else ''
        if not callback_url:
            if ngrok_url:
                # Use ngrok tunnel URL for callback
                callback_url = f"{ngrok_url.rstrip('/')}/api/mpesa/callback"
            else:
                host = request.host_url.rstrip('/')
                if 'localhost' in host or '127.0.0.1' in host:
                    callback_url = 'https://example.com/mpesa/callback'
                else:
                    callback_url = f"{host}/api/mpesa/callback"
        
        # Prepare data
        business_name = data.get('business_name', '')
        business_short_name = data.get('business_short_name', business_name[:12] if business_name else 'Restaurant')
        till_number = data.get('till_number') if payment_method == 'till' else None
        min_amount = data.get('min_amount', 1)
        max_amount = data.get('max_amount', 150000)
        is_active = data.get('is_active', True)
        
        if existing:
            # Build update query dynamically
            update_fields = []
            params = []
            
            update_fields.append("business_name = %s")
            params.append(business_name)
            
            update_fields.append("business_short_name = %s")
            params.append(business_short_name)
            
            update_fields.append("payment_method = %s")
            params.append(payment_method)
            
            update_fields.append("shortcode = %s")
            params.append(shortcode)
            
            update_fields.append("till_number = %s")
            params.append(till_number)
            
            if encrypted_consumer_key:
                update_fields.append("consumer_key = %s")
                params.append(encrypted_consumer_key)
            
            if encrypted_consumer_secret:
                update_fields.append("consumer_secret = %s")
                params.append(encrypted_consumer_secret)
            
            if encrypted_passkey:
                update_fields.append("passkey = %s")
                params.append(encrypted_passkey)
            
            update_fields.append("environment = %s")
            params.append(environment)
            
            update_fields.append("callback_url = %s")
            params.append(callback_url)
            
            update_fields.append("is_active = %s")
            params.append(is_active)
            
            update_fields.append("min_amount = %s")
            params.append(min_amount)
            
            update_fields.append("max_amount = %s")
            params.append(max_amount)
            
            update_fields.append("settings = %s::jsonb")
            params.append(json.dumps(data.get('settings', {})))
            
            update_fields.append("updated_at = CURRENT_TIMESTAMP")
            
            # Add branch_id as the WHERE clause parameter (must be last)
            params.append(branch_id)
            
            query = f"""
                UPDATE mpesa_config 
                SET {', '.join(update_fields)}
                WHERE branch_id = %s
            """
            cur.execute(query, params)
            logger.info(f"Updated M-Pesa config for branch {branch_id}")
        else:
            # Insert new config
            cur.execute("""
                INSERT INTO mpesa_config (
                    branch_id, business_name, business_short_name, payment_method,
                    shortcode, till_number, consumer_key, consumer_secret, passkey,
                    environment, callback_url, is_active, min_amount, max_amount, settings
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            """, (
                branch_id, business_name, business_short_name, payment_method,
                shortcode, till_number, encrypted_consumer_key, encrypted_consumer_secret,
                encrypted_passkey, environment, callback_url, is_active,
                min_amount, max_amount, json.dumps(data.get('settings', {}))
            ))
            logger.info(f"Created M-Pesa config for branch {branch_id}")
        
        conn.commit()
        cur.close()
        
        return jsonify({
            'success': True, 
            'message': 'M-Pesa configuration saved successfully',
            'callback_url': callback_url
        })
        
    except Exception as e:
        logger.error(f"Error saving M-Pesa config: {e}")
        if conn:
            conn.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/ngrok/detect', methods=['GET'])
@login_required
def detect_ngrok():
    """Detect if ngrok is running and return the public URL"""
    try:
        import requests as ngrok_requests
        resp = ngrok_requests.get('http://127.0.0.1:4040/api/tunnels', timeout=3)
        tunnels = resp.json().get('tunnels', [])
        # Find the first HTTPS tunnel
        for tunnel in tunnels:
            public_url = tunnel.get('public_url', '')
            if public_url.startswith('https://'):
                return jsonify({
                    'success': True,
                    'ngrok_url': public_url,
                    'tunnels': len(tunnels)
                })
        return jsonify({'success': False, 'error': 'No HTTPS ngrok tunnel found'}), 200
    except Exception:
        return jsonify({'success': False, 'error': 'ngrok not running. Start it with: ngrok http 5001'}), 200


@bp.route('/api/mpesa/config/test', methods=['POST'])
@login_required
@permission_required('settings')
def test_mpesa_config():
    """Test M-Pesa configuration"""
    conn = None
    try:
        logger.info("M-PESA test configuration called")

        data = request.json
        # Log keys only: the payload can contain M-Pesa credentials
        logger.info(f"📥 Request keys: {sorted(data.keys()) if data else []}")

        branch_id = session.get('branch_id')
        logger.info(f"🏪 Branch ID: {branch_id}")
        
        if not branch_id:
            logger.warning("❌ No branch selected")
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        request_config = data.get('config') or {}
        config_dict = None

        if branch_id:
            conn = get_db_connection()
            if not conn:
                logger.error("❌ Database connection failed")
                return jsonify({'success': False, 'error': 'Database connection failed'}), 500
            cur = conn.cursor()
            # Check if config exists
            cur.execute("SELECT * FROM mpesa_config WHERE branch_id = %s AND is_active = TRUE", (branch_id,))
            stored_config = cur.fetchone()
            cur.close()

            if stored_config:
                logger.info("✅ Active config found in database")
                config_dict = dict(stored_config)
            else:
                logger.warning("❌ No active M-Pesa configuration found in database")
        else:
            logger.warning("⚠️ No branch selected, only request config can be used for test")

        if request_config:
            logger.info("📥 Using provided config values for test")
            if not config_dict:
                config_dict = {}
            # Only override stored values with non-empty request values
            for key, value in request_config.items():
                if value:  # Only use non-empty values from request
                    config_dict[key] = value

        if not config_dict:
            return jsonify({
                'success': False,
                'error': 'No M-Pesa configuration found. Please save settings first or provide config values to test.'
            }), 400

        logger.info(f"   - Shortcode: {config_dict.get('shortcode')}, Environment: {config_dict.get('environment')}, Payment Method: {config_dict.get('payment_method')}")
        logger.debug(f"   - Credentials present: key={bool(config_dict.get('consumer_key'))}, secret={bool(config_dict.get('consumer_secret'))}, passkey={bool(config_dict.get('passkey'))}")

        # Check if credentials exist
        if not config_dict.get('consumer_key') or not config_dict.get('consumer_secret') or not config_dict.get('passkey'):
            logger.warning("❌ Missing credentials for test config")
            return jsonify({
                'success': False,
                'error': 'Missing credentials. Please re-enter your Consumer Key, Consumer Secret, and Passkey.'
            }), 400

        # Use test phone number
        test_phone = data.get('test_phone', '254708374149')
        test_amount = data.get('test_amount', 10)
        
        masked_phone = f"{str(test_phone)[:6]}****{str(test_phone)[-2:]}"
        logger.info(f"📞 Test phone: {masked_phone}, Amount: {test_amount}")
        
        # Convert config to dict for helper
        config_dict = dict(config_dict)
        
        # Import and use helper
        try:
            from app.services.mpesa import decrypt_value, initiate_stk_push
            
            # Test decryption first
            logger.info("🔓 Testing credential decryption...")
            consumer_key_decrypted = decrypt_value(config_dict.get('consumer_key'))
            consumer_secret_decrypted = decrypt_value(config_dict.get('consumer_secret'))
            passkey_decrypted = decrypt_value(config_dict.get('passkey'))
            
            if not consumer_key_decrypted:
                logger.error("❌ Failed to decrypt Consumer Key")
                return jsonify({'success': False, 'error': 'Failed to decrypt Consumer Key. Please re-enter.'}), 400
            
            if not consumer_secret_decrypted:
                logger.error("❌ Failed to decrypt Consumer Secret")
                return jsonify({'success': False, 'error': 'Failed to decrypt Consumer Secret. Please re-enter.'}), 400
            
            if not passkey_decrypted:
                logger.error("❌ Failed to decrypt Passkey")
                return jsonify({'success': False, 'error': 'Failed to decrypt Passkey. Please re-enter.'}), 400
            
            logger.info("✅ Credentials decrypted successfully")
            
            # Initiate test STK push
            logger.info("📤 Sending STK push request...")
            success, result, error = initiate_stk_push(
                amount=test_amount,
                phone_number=test_phone,
                account_reference=f"TEST-{int(datetime.now().timestamp())}",
                config=config_dict
            )
            
            logger.info(f"📥 Result - Success: {success}, Error: {error}")
            logger.debug(f"📥 Result data: {result}")
            
            # Update last tested timestamp
            cur = conn.cursor()
            cur.execute("""
                UPDATE mpesa_config 
                SET last_tested_at = CURRENT_TIMESTAMP, last_test_status = %s
                WHERE branch_id = %s
            """, ('success' if success else 'failed', branch_id))
            conn.commit()
            cur.close()
            
            if success:
                return jsonify({
                    'success': True,
                    'message': f'Test STK push sent to {test_phone}!',
                    'checkout_request_id': result.get('CheckoutRequestID'),
                    'test_phone': test_phone,
                    'test_amount': test_amount
                })
            else:
                return jsonify({
                    'success': False,
                    'error': error or 'Test failed. Please check your credentials.'
                }), 400
                
        except ImportError as e:
            logger.error(f"❌ Import error: {e}")
            return jsonify({'success': False, 'error': f'Module import error: {str(e)}'}), 500
        
    except Exception as e:
        logger.error(f"❌ Unexpected error: {e}", exc_info=True)
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/mpesa/config/delete', methods=['DELETE'])
@login_required
@permission_required('settings')
def delete_mpesa_config():
    """Delete M-Pesa configuration for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("DELETE FROM mpesa_config WHERE branch_id = %s", (branch_id,))
        conn.commit()
        cur.close()
        
        logger.info(f"Deleted M-Pesa config for branch {branch_id}")
        return jsonify({'success': True, 'message': 'M-Pesa configuration deleted'})
        
    except Exception as e:
        logger.error(f"Error deleting M-Pesa config: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/mpesa/stk-push', methods=['POST'])
@login_required
@permission_required('pos.process_payment')
def initiate_mpesa_payment():
    """Initiate STK push payment using stored configuration"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        amount = data.get('amount')
        phone_number = data.get('phone_number')
        order_id = data.get('order_id')
        account_reference = data.get('account_reference', f'ORDER-{int(datetime.now().timestamp())}')
        
        # Validate amount
        if not amount or float(amount) <= 0:
            return jsonify({'success': False, 'error': 'Invalid amount'}), 400
        
        # Validate phone number
        if not phone_number:
            return jsonify({'success': False, 'error': 'Phone number is required'}), 400
        
        logger.info(f"M-Pesa request - Amount: {amount}, Phone: {phone_number}")
        
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Load M-Pesa configuration
        cur.execute("""
            SELECT * FROM mpesa_config 
            WHERE branch_id = %s AND is_active = TRUE
        """, (branch_id,))
        
        config = cur.fetchone()
        
        if not config:
            return jsonify({
                'success': False, 
                'error': 'M-Pesa not configured. Please contact administrator to set up M-Pesa payments.'
            }), 400
        
        # Validate amount against limits
        min_amount = float(config.get('min_amount', 1))
        max_amount = float(config.get('max_amount', 150000))
        
        if float(amount) < min_amount:
            return jsonify({'success': False, 'error': f'Minimum amount is {min_amount}'}), 400
        if float(amount) > max_amount:
            return jsonify({'success': False, 'error': f'Maximum amount is {max_amount}'}), 400
        
        # Format phone number
        phone = phone_number.strip()
        if phone.startswith('0'):
            phone = '254' + phone[1:]
        elif phone.startswith('+'):
            phone = phone[1:]
        
        # Initiate STK push
        config_dict = dict(config)
        success, result, error = initiate_stk_push(
            amount=amount,
            phone_number=phone,
            account_reference=account_reference,
            config=config_dict
        )
        
        if success:
            checkout_request_id = result.get('CheckoutRequestID')
            merchant_request_id = result.get('MerchantRequestID')
            
            # Save transaction to database
            cur.execute("""
                INSERT INTO mpesa_transactions (
                    checkout_request_id, merchant_request_id, branch_id, amount, 
                    phone_number, account_reference, status, order_id
                ) VALUES (%s, %s, %s, %s, %s, %s, 'pending', %s)
                ON CONFLICT (checkout_request_id) DO NOTHING
                RETURNING id
            """, (checkout_request_id, merchant_request_id, branch_id, amount, 
                  phone, account_reference, order_id))
            
            transaction_id = cur.fetchone()
            conn.commit()
            
            logger.info(f"✅ STK Push initiated: {checkout_request_id} for order {order_id}")
            
            # Emit WebSocket event for real-time updates
            socketio.emit('payment_pending', {
                'checkout_request_id': checkout_request_id,
                'amount': float(amount),
                'phone': phone,
                'branch_id': branch_id
            }, room=f'pos_{branch_id}')
            
            return jsonify({
                'success': True,
                'checkout_request_id': checkout_request_id,
                'merchant_request_id': merchant_request_id,
                'message': 'STK Push sent. Please check your phone and enter your PIN.',
                'transaction_id': transaction_id['id'] if transaction_id else None
            })
        else:
            logger.error(f"STK Push failed: {error}")
            return jsonify({'success': False, 'error': _public_stk_error(error)}), 400
        
    except Exception as e:
        logger.exception(f"STK Push error: {e}")
        return jsonify({'success': False, 'error': MPESA_PAYMENT_ERROR}), 500
    finally:
        if conn:
            release_db_connection(conn)


def _callback_token_state():
    """True/False when a callback secret is configured, None when it is not.

    Safaricom does not sign callbacks, so the only cheap protection is a secret
    in the callback URL. Without one anybody can POST a "paid" callback for any
    CheckoutRequestID they can guess or observe.
    """
    secret = os.environ.get('MPESA_CALLBACK_SECRET') or current_app.config.get('MPESA_CALLBACK_SECRET')
    if not secret:
        return None
    supplied = request.args.get('token') or request.headers.get('X-Mpesa-Callback-Token') or ''
    return hmac.compare_digest(str(supplied), str(secret))


@bp.route('/api/mpesa/callback', methods=['POST'])
def mpesa_callback():
    """Handle M-Pesa STK push callback"""
    conn = None
    try:
        token_state = _callback_token_state()
        if token_state is False:
            logger.warning("M-Pesa callback rejected: bad or missing token")
            return jsonify({'ResultCode': 1, 'ResultDesc': 'Unauthorized'}), 401
        if token_state is None:
            logger.warning(
                "M-Pesa callback accepted without MPESA_CALLBACK_SECRET; "
                "set it and append ?token=... to the callback URL"
            )
        
        callback_data = request.get_json(silent=True) or {}
        logger.info(f"📞 M-Pesa callback received: {callback_data}")
        
        # Extract callback data
        stk_callback = callback_data.get('Body', {}).get('stkCallback', {})
        result_code = stk_callback.get('ResultCode')
        result_desc = stk_callback.get('ResultDesc')
        checkout_request_id = stk_callback.get('CheckoutRequestID')
        merchant_request_id = stk_callback.get('MerchantRequestID')
        
        if not checkout_request_id:
            logger.warning("Callback received without CheckoutRequestID")
            return jsonify({'ResultCode': 0, 'ResultDesc': 'Success'}), 200
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed in callback")
            return jsonify({'ResultCode': 1, 'ResultDesc': 'Database error'}), 500
        
        cur = conn.cursor()
        
        # Get transaction and branch info
        cur.execute("""
            SELECT t.*, c.payment_method, c.business_name
            FROM mpesa_transactions t
            LEFT JOIN mpesa_config c ON t.branch_id = c.branch_id
            WHERE t.checkout_request_id = %s
        """, (checkout_request_id,))
        
        transaction = cur.fetchone()
        
        if not transaction:
            logger.warning(f"Transaction not found for: {checkout_request_id}")
            # Still record webhook for debugging
            cur.execute("""
                INSERT INTO mpesa_webhook_logs (request_id, request_type, request_payload, response_payload)
                VALUES (%s, 'callback', %s::jsonb, %s::jsonb)
            """, (checkout_request_id, json.dumps(callback_data), json.dumps({'status': 'transaction_not_found'})))
            conn.commit()
            cur.close()
            return jsonify({'ResultCode': 0, 'ResultDesc': 'Success'}), 200
        
        branch_id = transaction['branch_id']
        amount = transaction['amount']
        phone_number = transaction['phone_number']
        order_id = transaction.get('order_id')
        
        if str(result_code) == '0':  # Payment successful
            # NB: Safaricom sends ResultCode as JSON integer 0; comparing to
            # string '0' directly caused successes to be treated as failures.
            # Extract payment details
            callback_metadata = stk_callback.get('CallbackMetadata', {})
            items = callback_metadata.get('Item', [])
            
            payment_details = {}
            for item in items:
                payment_details[item.get('Name')] = item.get('Value')
            
            mpesa_receipt = payment_details.get('MpesaReceiptNumber')
            transaction_date = payment_details.get('TransactionDate')
            
            # The amount in the callback is the money that actually moved; the
            # stored amount is only what we asked for. A smaller payment must not
            # settle the sale, and a missing or unreadable amount is unverified.
            expected_amount = float(amount or 0)
            paid_amount = payment_details.get('Amount')
            mismatch_note = None
            try:
                if paid_amount is None or abs(float(paid_amount) - expected_amount) > 0.01:
                    mismatch_note = (
                        f"Amount mismatch: paid {paid_amount} of {expected_amount:.2f}"
                    )
            except (TypeError, ValueError):
                mismatch_note = f"Amount mismatch: unreadable amount {paid_amount!r}"
            
            logger.info(f"✅ Payment successful! Receipt: {mpesa_receipt}, Amount: {amount}")
            if mismatch_note:
                logger.warning(f"⚠️ {mismatch_note} for {checkout_request_id}")
            
            # Update transaction status
            cur.execute("""
                UPDATE mpesa_transactions 
                SET status = 'completed',
                    payment_status = %s,
                    receipt_number = %s,
                    transaction_date = %s,
                    result_code = %s,
                    result_desc = %s,
                    transaction_desc = COALESCE(%s, transaction_desc),
                    completed_at = CURRENT_TIMESTAMP,
                    callback_data = %s::jsonb
                WHERE checkout_request_id = %s
            """, ('unpaid' if mismatch_note else 'paid', mpesa_receipt, transaction_date,
                  result_code, result_desc, mismatch_note,
                  json.dumps(callback_data), checkout_request_id))
            conn.commit()
            
            # daily_sales has no payment columns; this transaction row is the
            # record of the payment, and it links to the sale through sale_id.
            if order_id and not mismatch_note:
                logger.info(f"✅ Order {order_id} settled by {checkout_request_id}")
            
            # Emit WebSocket event
            if mismatch_note:
                socketio.emit('payment_failed', {
                    'checkout_request_id': checkout_request_id,
                    'error': mismatch_note,
                    'branch_id': branch_id
                }, room=f'pos_{branch_id}')
            else:
                socketio.emit('payment_success', {
                    'checkout_request_id': checkout_request_id,
                    'receipt_number': mpesa_receipt,
                    'amount': float(amount),
                    'phone': phone_number,
                    'branch_id': branch_id,
                    'order_id': order_id
                }, room=f'pos_{branch_id}')
            
        else:  # Payment failed or cancelled
            logger.warning(f"❌ Payment failed: {result_desc}")
            
            cur.execute("""
                UPDATE mpesa_transactions 
                SET status = 'failed',
                    payment_status = 'unpaid',
                    result_code = %s,
                    result_desc = %s,
                    callback_data = %s::jsonb
                WHERE checkout_request_id = %s
            """, (result_code, result_desc, json.dumps(callback_data), checkout_request_id))
            conn.commit()
            
            # Emit WebSocket event
            socketio.emit('payment_failed', {
                'checkout_request_id': checkout_request_id,
                'error': result_desc,
                'branch_id': branch_id
            }, room=f'pos_{branch_id}')
        
        cur.close()
        
        # Always acknowledge callback to Safaricom
        return jsonify({'ResultCode': 0, 'ResultDesc': 'Success'}), 200
        
    except Exception as e:
        logger.error(f"Callback processing error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'ResultCode': 1, 'ResultDesc': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/mpesa/status', methods=['GET'])
@login_required
def get_mpesa_status():
    """Get M-Pesa availability status for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        
        if not branch_id:
            return jsonify({'success': True, 'is_configured': False}), 200
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        cur.execute("""
            SELECT is_active, environment, payment_method, shortcode, 
                   business_name, min_amount, max_amount, last_test_status
            FROM mpesa_config 
            WHERE branch_id = %s
        """, (branch_id,))
        
        config = cur.fetchone()
        cur.close()
        
        if config and config['is_active']:
            return jsonify({
                'success': True,
                'is_configured': True,
                'is_active': config['is_active'],
                'environment': config['environment'],
                'payment_method': config['payment_method'],
                'shortcode': config['shortcode'],
                'business_name': config.get('business_name'),
                'min_amount': float(config.get('min_amount', 1)),
                'max_amount': float(config.get('max_amount', 150000)),
                'last_test_status': config.get('last_test_status')
            })
        else:
            return jsonify({
                'success': True,
                'is_configured': False
            })
        
    except Exception as e:
        logger.error(f"Error getting M-Pesa status: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/mpesa/transactions', methods=['GET'])
@login_required
@permission_required('reports')
def get_mpesa_transactions():
    """Get M-Pesa transaction history for current branch"""
    conn = None
    try:
        branch_id = session.get('branch_id')
        limit = request.args.get('limit', 100, type=int)
        status = request.args.get('status')
        
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        query = """
            SELECT id, checkout_request_id, amount, phone_number, receipt_number,
                   status, result_code, result_desc, initiated_at, completed_at,
                   account_reference, order_id
            FROM mpesa_transactions 
            WHERE branch_id = %s
        """
        params = [branch_id]
        
        if status:
            query += " AND status = %s"
            params.append(status)
        
        query += " ORDER BY initiated_at DESC LIMIT %s"
        params.append(limit)
        
        cur.execute(query, params)
        transactions = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        for trans in transactions:
            if 'amount' in trans:
                trans['amount'] = float(trans['amount'])
        
        return jsonify({'success': True, 'transactions': transactions})
        
    except Exception as e:
        logger.error(f"Error getting transactions: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/mpesa/query-status', methods=['POST'])
@login_required
def query_mpesa_status():
    """Query transaction status from M-Pesa"""
    conn = None
    try:
        data = request.json
        checkout_request_id = data.get('checkout_request_id')
        
        if not checkout_request_id:
            return jsonify({'success': False, 'error': 'CheckoutRequestID required'}), 400
        
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get transaction from database
        cur.execute("""
            SELECT status, result_code, result_desc, receipt_number
            FROM mpesa_transactions 
            WHERE checkout_request_id = %s AND branch_id = %s
        """, (checkout_request_id, branch_id))
        
        transaction = cur.fetchone()
        cur.close()
        
        if transaction:
            return jsonify({
                'success': True,
                'status': transaction['status'],
                'result_code': transaction.get('result_code'),
                'result_desc': transaction.get('result_desc'),
                'receipt_number': transaction.get('receipt_number')
            })
        else:
            return jsonify({'success': False, 'error': 'Transaction not found'}), 404
        
    except Exception as e:
        logger.exception(f"Query status error: {e}")
        return jsonify({'success': False, 'error': MPESA_PAYMENT_ERROR}), 500
    finally:
        if conn:
            release_db_connection(conn)
