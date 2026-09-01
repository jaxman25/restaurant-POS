# Restaurant POS — Bug Report

**Found:** August 31, 2026
**During:** Categories 3 & 4 (POS Cart & M-Pesa Integration) testing
**Tester:** Buffy (Codebuff AI)

---

## BUG #1 — 🔴 CRITICAL: Order creation fails on Windows + Partial commit

### Summary
All order creation fails on Windows due to a platform-incompatible `strftime` format. Additionally, the transaction commits kitchen orders even when the overall order fails, creating orphaned records.

### Details

**Location:** `app.py`, line 6744
**Code:**
```python
date_str = datetime.now().strftime('%-m/%-d/%Y')
```

**Problem:**
- `%-m` and `%-d` (no-padding format specifiers) are **POSIX-only** (Linux/macOS)
- On Windows, Python raises `ValueError: Invalid format string`
- This prevents the `daily_sales` INSERT from executing

**Compounding issue — Partial commit (line 6498):**
```python
result = _process_order_transaction(request.json, idempotency_key, conn)
if result.get('success'):
    idempotency_store.set(...)
conn.commit()  # ← Runs UNCONDITIONALLY, even when result is failure!
```

The `conn.commit()` runs even when `_process_order_transaction` returns `{success: false}`. Since the kitchen order INSERT happens BEFORE the `strftime` call, the kitchen order is committed but the sales record is not.

### Reproduction Steps
1. Start the server on Windows
2. Log in as admin
3. Add an item to cart
4. Click Checkout → Complete Payment
5. Observe: Error message "Invalid format string"
6. Check kitchen display: Order appears (orphaned)
7. Check sales reports: $0 revenue (no sales record)

### Evidence
```
# Server logs:
2026-08-31 11:53:03 - ERROR - Error in _process_order_transaction: Invalid format string

# API response:
{"error": "Invalid format string", "success": false}

# Database state after failed order:
- kitchen_orders: count increased (orphaned order created)
- daily_sales: count unchanged (no sales record)
```

### Impact
- **ALL order creation fails on Windows** — no sales are recorded
- **Kitchen displays orphaned orders** — kitchen staff sees orders that have no financial record
- **Sales reports show $0** — no daily_sales records exist
- **Customer loyalty points never update** — points logic is after the failing line
- **Inventory never deducts** — stock levels are incorrect
- **Cash drawer doesn't open** — payment completion never reaches that code path

### Affected Environments
- Windows (all versions) — **100% reproducible**
- Linux/macOS — Not affected (`%-m` works on POSIX)

### Severity: 🔴 CRITICAL
This is a **show-stopper** for Windows deployments. The core payment flow is completely broken.

### Proposed Fix
```python
# Option 1: Platform-aware format
import sys
if sys.platform == 'win32':
    date_str = datetime.now().strftime('%#m/%#d/%Y')
else:
    date_str = datetime.now().strftime('%-m/%-d/%Y')

# Option 2: Universal format (recommended)
date_str = datetime.now().strftime('%m/%d/%Y')
# Note: This produces "08/31/2026" instead of "8/31/2026"
# Both formats work for date parsing
```

### Additional Fix — Partial Commit
```python
# Move conn.commit() inside the success check:
result = _process_order_transaction(request.json, idempotency_key, conn)
if result.get('success'):
    idempotency_store.set(...)
    conn.commit()  # Only commit on success
else:
    conn.rollback()  # Rollback on failure
return jsonify(result)
```

---

## BUG #2 — 🟡 MEDIUM: Tip tax calculation shows inflated total

### Summary
When a tip is added, the `addTip()` function calculates VAT using the wrong formula, causing the displayed total to be ~16% higher than the actual charge.

### Details

**Location:** `static/js/dashboard.js`, `addTip()` function, line ~14875
**Code:**
```javascript
const taxKES = discountedSubtotalKES * (taxRate / 100);  // WRONG
```

**Problem:**
- Kenya prices are **VAT-inclusive** (tax is included in the listed price)
- The correct formula to extract VAT from an inclusive price is: `vat = price × (rate / (100 + rate))`
- `addTip()` uses `price × (rate / 100)` which treats the price as VAT-exclusive
- This adds 16% tax ON TOP of the already-VAT-inclusive price

**Comparison:**

| Formula | Calculation | Result |
|---------|-------------|--------|
| ✅ Correct (`rate/(100+rate)`) | `100 × (16/116)` | VAT = 13.79 |
| ❌ Wrong (`rate/100`) | `100 × (16/100)` | VAT = 16.00 |

### Reproduction Steps
1. Add items totaling 100 KES to cart
2. Click Checkout
3. Click a tip button (e.g., 10%)
4. Observe: Total shows **126.00 KES** instead of **110.00 KES**

### Mathematical Proof
```
Subtotal (VAT-inclusive): 100.00 KES
Tip (10%):               10.00 KES

Correct total: 100.00 + 10.00 = 110.00 KES
Display total: 100.00 + 16.00 + 10.00 = 126.00 KES
Overcharge shown: +16.00 KES (16% inflation!)
```

### Impact
- **Cashier sees wrong total** — may collect too much from customer
- **Backend uses correct formula** — actual charge to customer is correct (110.00)
- **Discrepancy between display and charge** — could cause confusion at checkout
- **Same bug exists in `applyCustomTip()`** — line ~14893

### Note
The `updateCartTotals()` and `completePayment()` functions use the **correct** formula (`rate / (100 + rate)`). Only `addTip()` and `applyCustomTip()` have the wrong formula. This means:
- Cart sidebar shows correct totals (no tip scenario)
- Payment modal shows wrong total (when tip is added)
- Actual payment processed is correct (server recalculates)

### Severity: 🟡 MEDIUM
The backend corrects the calculation, so customers are charged correctly. But the **UI misleads the cashier** into thinking the total is higher than it actually is.

### Proposed Fix
```javascript
// In addTip() — replace:
const taxKES = discountedSubtotalKES * (taxRate / 100);

// With:
const vatFraction = taxRate / (100 + taxRate);
const taxKES = discountedSubtotalKES * vatFraction;

// Same fix needed in applyCustomTip()
```

---

## BUG #3 — 🟡 MEDIUM: Backend missing till_number validation

### Summary
The M-Pesa config save endpoint allows saving `payment_method: "till"` without a `till_number`. The frontend validates this, but the backend doesn't.

### Details

**Location:** `app.py`, `save_mpesa_config()` function

**Problem:**
- Frontend validates: `if (config.payment_method === "till" && !config.till_number) { return error }`
- Backend validates shortcode, environment, payment_method, but NOT till_number
- Config is saved with `payment_method: "till"` and `till_number: None`
- STK push will fail at runtime because Safaricom requires a till number for till payments

### Evidence
```bash
# This request succeeds on the backend:
curl -X POST /api/mpesa/config \
  -d '{"shortcode":"174379","payment_method":"till","consumer_key":"test",...}'
# Response: {"success": true}
# But till_number is None in the database!
```

### Impact
- Config saved in invalid state
- STK push fails at runtime when customer tries to pay
- User sees confusing error instead of clear validation message

### Severity: 🟡 MEDIUM
Frontend catches this, so normal users won't hit it. But API clients or future integrations could bypass the frontend validation.

### Proposed Fix
```python
# In save_mpesa_config(), add after payment_method validation:
if payment_method == 'till' and not data.get('till_number'):
    return jsonify({'success': False, 'error': 'Till number is required for till payments'}), 400
```

---

## BUG #4 — 🟡 MEDIUM: Customer feedback never saved to database

### Summary
`saveCustomerFeedback()` only saves to `localStorage`. The backend has no POST endpoint for `/api/customers/{id}/feedback`, so feedback never persists to the database.

### Details

**Location:** `static/js/dashboard.js`, `saveCustomerFeedback()` function, line 27646

**Problem:**
- Frontend constructs feedback object and saves to `localStorage.setItem('customer_feedback_' + customerId)`
- No `fetch()` call to the backend
- Backend only has GET endpoint for feedback, no POST
- Feedback is lost when localStorage is cleared, not shared across devices

**Evidence:**
```javascript
// saveCustomerFeedback() — only saves to localStorage:
const existingFeedback = JSON.parse(
  localStorage.getItem(`customer_feedback_${customerId}`) || "[]",
);
existingFeedback.unshift(newFeedback);
localStorage.setItem(`customer_feedback_${customerId}`, JSON.stringify(existingFeedback));
// No API call!
```

### Impact
- Customer feedback is lost on localStorage clear
- Not available in reports or analytics
- Not shared across devices/browsers

### Severity: 🟡 MEDIUM

### Proposed Fix
Add POST endpoint to backend + update frontend to call API with localStorage fallback.

---

## BUG #5 — 🟡 MEDIUM: `saveCustomerNote()` (modal) only saves to localStorage

### Summary
The modal version of `saveCustomerNote()` only saves to `localStorage`, while the POS panel version `saveQuickCustomerNote()` correctly POSTs to the backend.

### Details

**Location:** `static/js/dashboard.js`, `saveCustomerNote()` function, line 27551

**Problem:**
- `saveCustomerNote()` (modal) — saves to localStorage only, no API call
- `saveQuickCustomerNote()` (POS panel) — correctly POSTs to `/api/customers/{id}/notes` with localStorage fallback
- Inconsistent behavior: same data, different persistence

**Evidence:**
```javascript
// saveCustomerNote() — localStorage only:
existingNotes.unshift(newNote);
localStorage.setItem(`customer_notes_${customerId}`, JSON.stringify(existingNotes));
// No API call!

// saveQuickCustomerNote() — correctly POSTs to API:
const response = await fetch(`/api/customers/${selectedCustomer.id}/notes`, {
  method: "POST",
  body: JSON.stringify({ note: noteText, category: category }),
});
```

### Impact
- Notes from modal are lost on localStorage clear
- Inconsistent with quick-add which saves to DB
- User may think notes are saved when they're only local

### Severity: 🟡 MEDIUM

### Proposed Fix
Update `saveCustomerNote()` to POST to API with localStorage fallback (same pattern as `saveQuickCustomerNote()`).

---

## BUG #6 — 🟡 MEDIUM: Order preview tax calculation uses wrong VAT formula

### Summary
The `updateOrderPreviewInModal()` function in the table selection modal calculates VAT using `rate/100` instead of the correct `rate/(100+rate)` formula for VAT-inclusive pricing.

### Details

**Location:** `static/js/dashboard.js`, `updateOrderPreviewInModal()` function, line ~26297
**Code:**
```javascript
const taxKES = afterDiscount * (taxRate / 100);  // WRONG
```

**Problem:**
- Same root cause as BUG #2 — Kenya VAT is **inclusive**
- `updateOrderPreviewInModal()` is called when the table selection modal opens (before the payment modal)
- The order preview in the table selection modal shows inflated tax and total

### Impact
- **Order preview shows wrong totals** — cashier sees inflated numbers before even reaching the payment modal
- This is the **third location** with the wrong VAT formula (alongside `addTip()` and `applyCustomTip()` from BUG #2)
- Actual payment is still correct (server recalculates)

### Severity: 🟡 MEDIUM
Same category as BUG #2 — UI shows wrong totals, but backend processes correctly.

### Proposed Fix
```javascript
// In updateOrderPreviewInModal() — replace:
const taxKES = afterDiscount * (taxRate / 100);

// With:
const vatFraction = taxRate / (100 + taxRate);
const taxKES = afterDiscount * vatFraction;
```

---

## BUG #7 — 🟡 MEDIUM: Kitchen order table name double-prefixed

### Summary
Kitchen orders display "Table Table T1" instead of "Table T1" because the frontend sends `table: "Table T1"` (already prefixed) and the backend prepends "Table " again.

### Details

**Location:** `app.py`, line 6718
**Code:**
```python
table_display = f"Table {table_status}"
```

**Problem:**
- Frontend `completePayment()` sends `table: tableDisplay` where `tableDisplay = tableNumber || tableValue` (e.g., "Table T1")
- Backend does `f"Table {table_status}"` resulting in "Table Table T1"
- Only affects dine-in tables (takeout/delivery handled separately)

### Impact
- Kitchen display shows "Table Table T1" — looks unprofessional
- Staff may be confused by double prefix

### Severity: 🟡 MEDIUM
Cosmetic data issue in kitchen display.

### Proposed Fix
```python
# Option 1: Don't prepend if already starts with "Table"
if table_status.startswith('Table '):
    table_display = table_status
else:
    table_display = f"Table {table_status}"

# Option 2: Frontend sends just the table number, not "Table T1"
```

---

## BUG #8 — 🟡 MEDIUM: Backend GET excludes 'ready' orders, causing data loss on refresh

### Summary
The `GET /api/kitchen-orders` endpoint only returns orders with `status IN ('new', 'preparing')`. When an order is marked 'ready', it becomes invisible to the API. If the page refreshes before the frontend's 5-minute auto-complete timer fires, the 'ready' order is lost.

### Details

**Location:** `app.py`, line 2622-2636
**Code:**
```sql
SELECT * FROM kitchen_orders 
WHERE status IN ('new', 'preparing') AND branch_id = %s
```

**Problem:**
- Backend excludes 'ready' orders from GET response
- Frontend `updateOrderStatus()` sets status to 'ready' locally and via PUT
- Frontend auto-completes after 5 minutes (client-side timer only)
- If page refreshes between 'ready' and auto-complete:
  - GET returns empty (no new/preparing orders)
  - 'ready' order is in DB but invisible
  - `clearCompletedOrders()` can only delete it if frontend has it loaded
  - Orphaned 'ready' orders accumulate in DB

### Impact
- Kitchen orders in 'ready' state can become orphaned in the database
- Staff may miss ready orders after page refresh
- DB accumulates stale 'ready' records that are never cleaned up

### Severity: 🟡 MEDIUM
Data loss for kitchen staff workflow.

### Proposed Fix
```sql
-- Option 1: Include 'ready' in the GET query
WHERE status IN ('new', 'preparing', 'ready') AND branch_id = %s

-- Option 2: Auto-complete 'ready' orders server-side after timeout
```

---

## BUG #9 — 🟡 MEDIUM: update_order_status has no validation

### Summary
The `PUT /api/kitchen-orders/<id>/status` endpoint has no order existence check, no status value validation, and no branch isolation.

### Details

**Location:** `app.py`, line 2657-2696

**Problems:**
1. **No order existence check** — returns `{success: true}` even for non-existent order ID 99999
2. **No status validation** — accepts any string as status (e.g., "banana")
3. **No branch isolation** — could update orders from other branches
4. **No status transition validation** — allows jumping from 'ready' back to 'new'

### Reproduction
```bash
# Non-existent order returns success:true
curl -X PUT /api/kitchen-orders/99999/status -d '{"status":"preparing"}'
# Returns: {"success": true}

# Invalid status accepted
curl -X PUT /api/kitchen-orders/1/status -d '{"status":"banana"}'
# Returns: {"success": true}
```

### Impact
- Silently succeeds on invalid operations — false positive for clients
- Could corrupt kitchen order data with invalid statuses
- No multi-branch isolation

### Severity: 🟡 MEDIUM
Backend validation gap.

### Proposed Fix
```python
# Add existence check and status validation
cur.execute("SELECT id, status FROM kitchen_orders WHERE id = %s", (order_id,))
order = cur.fetchone()
if not order:
    return jsonify({'success': False, 'error': 'Order not found'}), 404

valid_statuses = ['new', 'preparing', 'ready', 'completed', 'done']
if new_status not in valid_statuses:
    return jsonify({'success': False, 'error': f'Invalid status. Must be one of: {valid_statuses}'}), 400
```

---

## BUG #10 — 🟡 MEDIUM: loadSavedKitchenOrders shows stale data when API returns empty

### Summary
When the API successfully returns an empty orders array (no active kitchen orders), `loadSavedKitchenOrders()` falls back to localStorage, showing stale kitchen orders.

### Details

**Location:** `static/js/dashboard.js`, `loadSavedKitchenOrders()`, line 13060
**Code:**
```javascript
if (data.orders && data.orders.length > 0) {
    kitchenOrders = data.orders;
} else {
    const saved = localStorage.getItem("kitchenOrders");
    kitchenOrders = saved ? JSON.parse(saved) : [];
}
```

**Problem:**
- When API returns `orders: []` (legitimate empty response), the `else` branch runs
- Falls back to localStorage which may have stale orders from previous sessions
- Shows phantom kitchen orders that don't exist in the database

### Impact
- Kitchen display shows orders that were already completed/cleared
- Staff may prepare food for orders that are already served
- Confusing and misleading kitchen workflow

### Severity: 🟡 MEDIUM
Stale data in kitchen display.

### Proposed Fix
```javascript
// Only fall back to localStorage on API errors
try {
    const response = await fetch(...);
    const data = await response.json();
    if (data.success && data.orders) {
        kitchenOrders = data.orders;
    }
} catch (error) {
    // Only fall back on network/parse errors
    const saved = localStorage.getItem("kitchenOrders");
    kitchenOrders = saved ? JSON.parse(saved) : [];
}
```

---

## Summary

| Bug | Severity | Platform | Reproducible | Fix Effort |
|-----|----------|----------|-------------|------------|
| #1 strftime + partial commit | 🔴 CRITICAL | Windows | 100% | Small (2 lines) |
| #2 Tip tax calculation | 🟡 MEDIUM | All | 100% | Small (2 lines) |
| #3 Missing till validation | 🟡 MEDIUM | All | 100% | Small (1 line) |
| #4 Feedback localStorage only | 🟡 MEDIUM | All | 100% | Medium (add endpoint + update JS) |
| #5 Note modal localStorage only | 🟡 MEDIUM | All | 100% | Small (copy pattern from quick-add) |
| #6 Order preview wrong VAT | 🟡 MEDIUM | All | 100% | Small (1 line) |
| #7 Kitchen table double prefix | 🟡 MEDIUM | All | 100% | Small (1 line) |
| #8 Ready orders excluded from GET | 🟡 MEDIUM | All | 100% | Small (1 line SQL) |
| #9 update_status no validation | 🟡 MEDIUM | All | 100% | Small (5 lines) |
| #10 Stale localStorage fallback | 🟡 MEDIUM | All | 100% | Small (3 lines) |
| #11 Missing transactions endpoint | 🟡 MEDIUM | All | 100% | Small (add GET endpoint) |
| #12 Empty restaurant name accepted | 🟡 MEDIUM | All | 100% | Small (1 line validation) |
| #13 Branch creation PK conflict | 🔴 HIGH | All | 100% | Medium (fix sequence/ID) |
| #14 Delete non-existent user success | 🟡 MEDIUM | All | 100% | Small (check rowcount) |
| #15 User creation PK conflict | 🔴 HIGH | All | 100% | Medium (fix sequence/ID) |

**Total impact:**
1. On Windows, no orders can be placed at all (BUG #1)
2. On all platforms, adding a tip shows an inflated total (BUG #2)
3. M-Pesa till payments can be configured without a till number (BUG #3)
4. Customer feedback never persists to database (BUG #4)
5. Notes from modal only saved locally, not to database (BUG #5)
6. Order preview in table selection modal shows inflated tax (BUG #6)
7. Kitchen orders display "Table Table T1" (BUG #7)
8. Ready orders invisible after page refresh, orphans DB records (BUG #8)
9. Status update endpoint accepts any value, no existence check (BUG #9)
10. Kitchen shows stale orders when API returns empty (BUG #10)
11. Inventory transactions endpoint missing, always uses localStorage (BUG #11)
12. Backend accepts empty restaurant name (BUG #12)
13. Branch creation fails — restaurant_info PK conflict (BUG #13)
14. Delete non-existent user returns success (BUG #14)
15. User creation fails — users PK conflict (BUG #15)
11. Inventory transactions endpoint missing — frontend always falls back to localStorage (BUG #11)

---

## BUG #11 — 🟡 MEDIUM: Inventory transactions API endpoint missing

### Summary
The frontend `loadInventoryTransactions()` calls `GET /api/inventory/transactions` but this endpoint does not exist in the backend. The function always falls back to localStorage.

### Details

**Frontend location:** `static/js/dashboard.js`, `loadInventoryTransactions()`, line 12502
**Backend:** No `/api/inventory/transactions` route defined in `app.py`

**Frontend code:**
```javascript
const response = await fetch("/api/inventory/transactions", { credentials: "include" });
if (response.ok) { ... } // Never true — 404 returned
throw new Error("API failed"); // Always falls through
catch (error) {
    const saved = localStorage.getItem("inventoryTransactions");
    inventoryTransactions = saved ? JSON.parse(saved) : [];
}
```

**Problem:**
- Backend has `inventory_transactions` table and inserts records on `receive_stock()`
- But no GET endpoint to retrieve those transactions
- Frontend always shows stale localStorage data
- Transaction history is never shared across devices/sessions

### Impact
- Transaction history shows stale localStorage data
- New staff see empty/wrong transaction history
- No server-side transaction audit trail visible in UI

### Severity: 🟡 MEDIUM
Transaction history is misleading.

### Proposed Fix
Add a `GET /api/inventory/transactions` endpoint:
```python
@app.route('/api/inventory/transactions', methods=['GET'])
@login_required
@granular_permission_required('inventory.view_transactions')
def get_inventory_transactions():
    conn = get_db_connection()
    cur = conn.cursor()
    branch_id = session.get('branch_id')
    cur.execute("""
        SELECT * FROM inventory_transactions 
        WHERE branch_id = %s 
        ORDER BY created_at DESC LIMIT 200
    """, (branch_id,))
    transactions = cur.fetchall()
    return jsonify({'success': True, 'transactions': transactions})
```

---

## BUG #12 — 🟡 MEDIUM: Backend accepts empty restaurant name

### Summary
The `POST /api/restaurant/info` endpoint accepts an empty string as the restaurant name, resulting in a blank name on the login screen and dashboard.

### Details

**Location:** `app.py`, `update_restaurant_info()`, line 1906
**Code:**
```python
name = sanitize_string(data.get('name', ''))
# No validation that name is non-empty
```

**Problem:**
- Backend sanitizes the name (removes XSS) but doesn't validate it's non-empty
- An empty name means:
  - Login screen shows blank restaurant name
  - Dashboard header shows blank
  - Receipts have no restaurant name
- Frontend `saveRestaurantSettings()` does `.trim()` but doesn't check for empty

### Reproduction
1. Open restaurant settings
2. Clear the name field
3. Save — no error shown
4. Refresh page — blank name everywhere

### Impact
- Blank restaurant name on login, dashboard, and receipts
- Unprofessional appearance
- Receipts without restaurant identification

### Severity: 🟡 MEDIUM
Cosmetic but affects branding and receipts.

### Proposed Fix
```python
# In update_restaurant_info():
name = sanitize_string(data.get('name', ''))
if not name:
    return jsonify({'success': False, 'error': 'Restaurant name is required'}), 400
```

---

## BUG #13 — 🔴 HIGH: Branch creation fails — restaurant_info primary key conflict

### Summary
Creating a new branch fails with `duplicate key value violates unique constraint "restaurant_info_pkey"` because the INSERT uses a hardcoded or default `id=1` which conflicts with the existing record.

### Details

**Location:** `app.py`, `create_branch()`, line ~3700
**Error:** `Key (id)=(1) already exists`

**Problem:**
- `create_branch()` INSERT INTO restaurant_info doesn't specify `id`
- The `restaurant_info` table likely has `id` with DEFAULT 1 (not auto-increment)
- Existing record already has `id=1`
- Transaction rolls back, branch is not created

### Impact
- Cannot create new branches at all — core multi-branch feature broken
- No error feedback beyond raw database error

### Severity: 🔴 HIGH
Multi-branch feature completely broken.

### Proposed Fix
Either auto-generate `id` (use SERIAL) or use `branch_id` as the `id`:
```python
# Option 1: Use branch_id as restaurant_info id
cur.execute("""
    INSERT INTO restaurant_info (id, branch_id, name, ...)
    VALUES (%s, %s, %s, ...)
""", (branch_id, branch_id, ...))

# Option 2: Remove hardcoded id, let database auto-generate
```

---

## BUG #14 — 🟡 MEDIUM: Delete non-existent user returns success

### Summary
`DELETE /api/users/99999` returns `{"success": true}` even though no user exists with that ID.

### Details

**Location:** `app.py`, `delete_user()`, line ~3524
**Code:** The DELETE query runs but `rowcount` is not checked — returns success regardless.

### Impact
- API returns false positive for deletion
- Client thinks user was deleted when nothing happened
- Could mask bugs in user management workflow

### Severity: 🟡 MEDIUM
Incorrect API response.

### Proposed Fix
```python
if cur.rowcount == 0:
    return jsonify({'success': False, 'error': 'User not found'}), 404
```

---

## BUG #15 — 🔴 HIGH: User creation fails — users primary key conflict

### Summary
Creating a new user fails with `duplicate key value violates unique constraint "users_pkey"` — same root cause as BUG #13.

### Details

**Location:** `app.py`, `create_user()`, line ~3304
**Error:** `Key (id)=(1) already exists`

**Problem:**
- INSERT INTO users doesn't specify `id`
- The `users` table likely has `id` with DEFAULT 1 (not auto-increment)
- Existing admin user already has `id=1`
- Transaction rolls back, user is not created

### Impact
- Cannot create new users at all — user management broken
- Only the initial admin user can exist

### Severity: 🔴 HIGH
User management completely broken.

### Proposed Fix
Same as BUG #13 — ensure `id` column is SERIAL/auto-increment, or use explicit unique IDs.

---

**Document Version:** 1.7
**Last Updated:** August 31, 2026
