# test_mpesa_direct.py
import requests
import base64
from datetime import datetime

print("="*60)
print("🔧 M-PESA DIRECT TEST")
print("="*60)

# =============================================
# REPLACE THESE WITH YOUR ACTUAL CREDENTIALS
# =============================================
CONSUMER_KEY = "PIdItkQtgG73aV1NxQv2PAUX2AhZnzsGiTleY6p8HtgUdsPk"
CONSUMER_SECRET = "Ck6EHXLr18sDOcoFhofXbTZjwPaoas2Z1o0oiEQ4VbJCAD5dkn79JSiGAEgrWqPL"
PASSKEY = "bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919"
SHORTCODE = "174379"
TEST_PHONE = "254746712306"
TEST_AMOUNT = 10

print(f"📋 Configuration:")
print(f"   Consumer Key: {CONSUMER_KEY[:20]}...")
print(f"   Shortcode: {SHORTCODE}")
print(f"   Test Phone: {TEST_PHONE}")
print(f"   Test Amount: {TEST_AMOUNT}")
print()

# Step 1: Get Access Token
print("1️⃣ Getting access token...")
auth_url = "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials"

try:
    auth_response = requests.get(auth_url, auth=(CONSUMER_KEY, CONSUMER_SECRET), timeout=30)
    print(f"   Status Code: {auth_response.status_code}")
    
    if auth_response.status_code == 200:
        access_token = auth_response.json().get('access_token')
        print(f"   ✅ Access token obtained: {access_token[:30]}...")
    else:
        print(f"   ❌ Auth failed: {auth_response.text}")
        exit()
except Exception as e:
    print(f"   ❌ Error: {e}")
    exit()

# Step 2: Generate Password
print("\n2️⃣ Generating password...")
timestamp = datetime.now().strftime('%Y%m%d%H%M%S')
password_str = SHORTCODE + PASSKEY + timestamp
password = base64.b64encode(password_str.encode()).decode('utf-8')
print(f"   ✅ Password generated")

# Step 3: Send STK Push
print("\n3️⃣ Sending STK push...")
stk_url = "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest"
headers = {
    'Authorization': f'Bearer {access_token}',
    'Content-Type': 'application/json'
}

payload = {
    'BusinessShortCode': SHORTCODE,
    'Password': password,
    'Timestamp': timestamp,
    'TransactionType': 'CustomerPayBillOnline',
    'Amount': TEST_AMOUNT,
    'PartyA': TEST_PHONE,
    'PartyB': SHORTCODE,
    'PhoneNumber': TEST_PHONE,
    'CallBackURL': 'https://webhook.site/your-test-url',  # Can use a test webhook
    'AccountReference': 'TEST001',
    'TransactionDesc': 'Test Payment'
}

print(f"   Payload: {payload}")

try:
    response = requests.post(stk_url, json=payload, headers=headers, timeout=30)
    print(f"   Status Code: {response.status_code}")
    result = response.json()
    print(f"   Response: {result}")
    
    if response.status_code == 200 and result.get('ResponseCode') == '0':
        print("\n" + "="*60)
        print("✅ SUCCESS! STK Push sent successfully!")
        print(f"   CheckoutRequestID: {result.get('CheckoutRequestID')}")
        print("="*60)
    else:
        print("\n" + "="*60)
        print("❌ FAILED!")
        print(f"   ResponseCode: {result.get('ResponseCode')}")
        print(f"   ResponseDescription: {result.get('ResponseDescription')}")
        print(f"   ErrorMessage: {result.get('errorMessage')}")
        print("="*60)
except Exception as e:
    print(f"   ❌ Request error: {e}")