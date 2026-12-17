# =============================================
# M-PESA HELPER MODULE
# =============================================

import os
import json
import base64
import requests
import logging
from datetime import datetime, timedelta, timezone
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from cryptography.fernet import Fernet
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)


def create_requests_session(retries=3, backoff_factor=0.5, status_forcelist=(429, 500, 502, 503, 504)):
    """Create a requests session with retry support for network flakiness."""
    session = requests.Session()
    retry = Retry(
        total=retries,
        connect=retries,
        read=retries,
        backoff_factor=backoff_factor,
        status_forcelist=status_forcelist,
        allowed_methods=["GET", "POST"],
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session

# =============================================
# ENCRYPTION SETUP
# =============================================

# Get or generate encryption key
ENCRYPTION_KEY = os.getenv('MPESA_ENCRYPTION_KEY')
if not ENCRYPTION_KEY:
    ENCRYPTION_KEY = Fernet.generate_key().decode()
    # Never log the key itself: anything written to a log is a leaked secret.
    # This ephemeral key is lost on restart, which makes previously stored
    # credentials undecryptable, so say what to set rather than what it is.
    logger.warning(
        "MPESA_ENCRYPTION_KEY is not set; using a temporary key. Set it in .env "
        "or stored M-Pesa credentials will not decrypt after a restart."
    )

cipher = Fernet(ENCRYPTION_KEY.encode() if isinstance(ENCRYPTION_KEY, str) else ENCRYPTION_KEY)


def encrypt_value(value):
    """Encrypt sensitive data before storing in database"""
    if not value:
        return None
    if isinstance(value, str):
        value = value.encode()
    return cipher.encrypt(value).decode()


def decrypt_value(encrypted_value):
    """Decrypt sensitive data from database or return plaintext when provided."""
    if not encrypted_value:
        return None
    if isinstance(encrypted_value, str):
        try:
            return cipher.decrypt(encrypted_value.encode()).decode()
        except Exception:
            return encrypted_value
    if isinstance(encrypted_value, bytes):
        try:
            return cipher.decrypt(encrypted_value).decode()
        except Exception:
            try:
                return encrypted_value.decode()
            except Exception:
                return None
    return encrypted_value


# =============================================
# M-PESA API HELPERS
# =============================================

def get_api_base_url(environment='sandbox'):
    """Get M-Pesa API base URL based on environment"""
    if environment == 'production':
        return "https://api.safaricom.co.ke"
    return "https://sandbox.safaricom.co.ke"


def get_access_token(consumer_key, consumer_secret, environment='sandbox'):
    """Get OAuth access token from Safaricom"""
    try:
        base_url = get_api_base_url(environment)
        auth_url = f"{base_url}/oauth/v1/generate?grant_type=client_credentials"
        
        session = create_requests_session()
        response = session.get(auth_url, auth=(consumer_key, consumer_secret), timeout=(10, 30))
        
        if response.status_code == 200:
            token = response.json().get('access_token')
            logger.info("✅ M-Pesa access token obtained successfully")
            return token, None
        else:
            error_msg = f"Auth failed: {response.status_code} - {response.text}"
            logger.error(error_msg)
            return None, error_msg
            
    except requests.exceptions.Timeout:
        return None, "Connection timeout. Please check your internet and retry."
    except requests.exceptions.ConnectionError as e:
        logger.error(f"Connection error while obtaining M-Pesa token: {e}")
        return None, "Failed to connect to Safaricom. Check your network/DNS and confirm sandbox or production settings."
    except Exception as e:
        logger.error(f"Unexpected auth error: {e}")
        return None, str(e)


def generate_password(shortcode, passkey, timestamp):
    """Generate base64 encoded password for STK push"""
    data_to_encode = shortcode + passkey + timestamp
    return base64.b64encode(data_to_encode.encode()).decode('utf-8')


# Safaricom expects the STK Timestamp in East Africa Time (UTC+3), even when
# the server runs in UTC.
EAT = timezone(timedelta(hours=3))


def mpesa_timestamp(now=None):
    """Return the 14-digit STK Timestamp in East Africa Time."""
    now = now or datetime.now(EAT)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return now.astimezone(EAT).strftime('%Y%m%d%H%M%S')


def transaction_description(business_name):
    """Build TransactionDesc, falling back when the business name is empty."""
    name = (business_name or '').strip() or 'Restaurant POS'
    return f'Payment for {name[:13]}'


def initiate_stk_push(amount, phone_number, account_reference, config, callback_url=None):
    """
    Initiate STK push using configuration from database
    
    Args:
        amount: Amount to charge
        phone_number: Customer phone number
        account_reference: Reference for the transaction
        config: Database config dict containing credentials
        callback_url: Optional override for callback URL
    
    Returns:
        (success, result, error_message)
    """
    try:
        # Decrypt credentials
        consumer_key = decrypt_value(config.get('consumer_key'))
        consumer_secret = decrypt_value(config.get('consumer_secret'))
        passkey = decrypt_value(config.get('passkey'))
        shortcode = config.get('shortcode')
        environment = config.get('environment', 'sandbox')
        payment_method = config.get('payment_method', 'paybill')
        business_name = (config.get('business_name') or '').strip() or 'Restaurant POS'
        
        if not all([consumer_key, consumer_secret, passkey, shortcode]):
            return False, None, "Missing M-Pesa configuration. Please complete setup."
        
        # Format phone number
        phone = phone_number.strip()
        if phone.startswith('0'):
            phone = '254' + phone[1:]
        elif phone.startswith('+'):
            phone = phone[1:]
        
        # Validate phone number
        if not phone.startswith('254') or len(phone) != 12:
            return False, None, "Invalid phone number format. Use 0712345678 or 254712345678"
        
        # Get access token
        access_token, error = get_access_token(consumer_key, consumer_secret, environment)
        if not access_token:
            return False, None, error
        
        # Generate timestamp (East Africa Time) and password
        timestamp = mpesa_timestamp()
        password = generate_password(shortcode, passkey, timestamp)
        
        # Set API URL
        base_url = get_api_base_url(environment)
        stk_push_url = f"{base_url}/mpesa/stkpush/v1/processrequest"
        
        # Determine transaction type
        if payment_method == 'till':
            transaction_type = 'CustomerBuyGoodsOnline'
            party_b = config.get('till_number') or shortcode
        else:
            transaction_type = 'CustomerPayBillOnline'
            party_b = shortcode
        
        # Prepare headers
        headers = {
            'Authorization': f'Bearer {access_token}',
            'Content-Type': 'application/json'
        }
        
        # Prepare payload
        payload = {
            'BusinessShortCode': shortcode,
            'Password': password,
            'Timestamp': timestamp,
            'TransactionType': transaction_type,
            'Amount': int(round(float(amount))),
            'PartyA': phone,
            'PartyB': party_b,
            'PhoneNumber': phone,
            'CallBackURL': callback_url or config.get('callback_url'),
            'AccountReference': account_reference[:12],
            'TransactionDesc': transaction_description(business_name)
        }
        
        logger.info(f"STK Push initiated: Amount={amount}, Phone={phone}, Method={payment_method}")
        
        # Send request
        session = create_requests_session()
        response = session.post(stk_push_url, json=payload, headers=headers, timeout=(10, 30))
        result = response.json()
        
        if response.status_code == 200 and result.get('ResponseCode') == '0':
            logger.info(f"✅ STK Push successful. CheckoutRequestID: {result.get('CheckoutRequestID')}")
            return True, result, None
        else:
            error_msg = result.get('errorMessage', 'STK push failed')
            logger.error(f"❌ STK Push failed: {error_msg}")
            return False, result, error_msg
            
    except requests.exceptions.Timeout:
        return False, None, "Request timeout. Please try again."
    except Exception as e:
        logger.error(f"STK Push error: {e}")
        return False, None, str(e)


def query_transaction_status(checkout_request_id, config):
    """
    Query the status of an STK push transaction
    
    Args:
        checkout_request_id: The CheckoutRequestID from initiate_stk_push
        config: Database config dict containing credentials
    
    Returns:
        (success, result, error_message)
    """
    try:
        # Decrypt credentials
        consumer_key = decrypt_value(config.get('consumer_key'))
        consumer_secret = decrypt_value(config.get('consumer_secret'))
        passkey = decrypt_value(config.get('passkey'))
        shortcode = config.get('shortcode')
        environment = config.get('environment', 'sandbox')
        
        # Get access token
        access_token, error = get_access_token(consumer_key, consumer_secret, environment)
        if not access_token:
            return False, None, error
        
        # Generate timestamp and password
        timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
        password = generate_password(shortcode, passkey, timestamp)
        
        # Prepare request
        base_url = get_api_base_url(environment)
        query_url = f"{base_url}/mpesa/stkpushquery/v1/query"
        headers = {'Authorization': f'Bearer {access_token}', 'Content-Type': 'application/json'}
        
        payload = {
            'BusinessShortCode': shortcode,
            'Password': password,
            'Timestamp': timestamp,
            'CheckoutRequestID': checkout_request_id
        }
        
        session = create_requests_session()
        response = session.post(query_url, json=payload, headers=headers, timeout=(10, 30))
        result = response.json()
        
        return True, result, None
        
    except Exception as e:
        logger.error(f"Query error: {e}")
        return False, None, str(e)