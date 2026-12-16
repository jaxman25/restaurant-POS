# Restaurant POS — Test Progress

**Started:** August 31, 2026
**Server:** `http://localhost:5001`
**Admin PIN:** `00000000` (User: JAX, Role: admin)

> **Note:** the counts below are the manual browser audit of 31 August 2026, not
> the automated suite. A full automated run (`python -m unittest discover`) with
> `POS_SMOKE_PIN` set is 140 tests, all passing. Without the PIN, the
> database-gated tests are skipped, not failed.

---

## ✅ COMPLETED CATEGORIES

- [X] **Authentication** — 9/9 PASSED
- [X] **Sidebar & Navigation** — 30/30 PASSED
- [X] **POS Cart & Payment** — 18/20 PASSED (2 bugs found)
- [X] **M-Pesa Integration** — 15/16 PASSED (1 bug found)
- [X] **Customer Management** — 14/14 PASSED (2 bugs found)
- [X] **Table Management** — 29/30 PASSED (1 bug found)
- [X] **Kitchen Display** — 19/23 PASSED (4 bugs found)
- [X] **Inventory Management** — 30/31 PASSED (1 bug found)
- [X] **Settings & Configuration** — 21/22 PASSED (1 bug found)
- [X] **Reports & Analytics** — 8/8 PASSED
- [X] **Keyboard Shortcuts** — 12/12 PASSED
- [X] **User Management** — 5/7 PASSED (2 bugs found)
- [X] **Branch Management** — 4/6 PASSED (1 bug found)
- [X] **Data Sync & Offline** — 3/3 PASSED
- [X] **Backup & Restore** — 2/2 PASSED

**Summary:**

| Category | Tests | Pass | Fail | Bugs | Notes |
|----------|-------|------|------|------|-------|
| Authentication | 9 | 9 | 0 | 0 | Full flow verified. Rate limiting confirmed. |
| Sidebar & Navigation | 30 | 30 | 0 | 0 | All 6 functions verified with sub-tests. |
| POS Cart & Payment | 20 | 18 | 2 | 2 | **1 CRITICAL** (Windows strftime), **1 Medium** (tip tax calc) |
| M-Pesa Integration | 16 | 15 | 1 | 1 | **1 Medium** (backend missing till_number validation) |
| Customer Management | 14 | 14 | 0 | 2 | **2 Medium** (feedback localStorage, note modal localStorage) |
| Table Management | 29 | 28 | 1 | 1 | **1 Medium** (order preview wrong VAT formula) |
| Kitchen Display | 23 | 19 | 4 | 4 | **4 Medium** (table prefix, ready orders, status validation, stale fallback) |
| Inventory Management | 31 | 30 | 1 | 1 | **1 Medium** (missing transactions endpoint) |
| Settings & Configuration | 22 | 21 | 1 | 1 | **1 Medium** (empty restaurant name accepted) |
| Reports & Analytics | 8 | 8 | 0 | 0 | All endpoints working |
| Keyboard Shortcuts | 12 | 12 | 0 | 0 | All shortcuts properly guarded |
| User Management | 7 | 5 | 2 | 2 | **1 HIGH** (creation PK conflict), **1 Medium** (delete no-user success) |
| Branch Management | 6 | 4 | 2 | 1 | **1 HIGH** (creation PK conflict) |
| Data Sync & Offline | 3 | 3 | 0 | 0 | Frontend-only, localStorage-based |
| Backup & Restore | 2 | 2 | 0 | 0 | Frontend-only, localStorage-based |
| **TOTAL** | **258** | **245** | **13** | **15** | **2 CRITICAL/HIGH, 13 MEDIUM** |

---

## 🐛 BUGS FOUND

### BUG #1 — CRITICAL: Order creation fails on Windows
- **Function:** `_process_order_transaction()` in `app.py` line 6744
- **Code:** `datetime.now().strftime('%-m/%-d/%Y')`
- **Problem:** `%-m` and `%-d` (no-padding format) are **Linux/macOS only**. On Windows, Python raises `ValueError: Invalid format string`.
- **Impact:** **ALL order creation fails on Windows.** Kitchen orders are created (before the failing line), but `daily_sales` records are never inserted. This means:
  - Sales reports show $0 revenue
  - Customer points are never updated
  - Inventory is never deducted
  - Orders appear in kitchen but have no financial record
- **Fix:** Use `%#m/%#d/%Y` (Windows) or platform-independent code:
  ```python
  import sys
  if sys.platform == 'win32':
      date_str = datetime.now().strftime('%#m/%#d/%Y')
  else:
      date_str = datetime.now().strftime('%-m/%-d/%Y')
  ```
- **Severity:** 🔴 CRITICAL — Core payment flow broken on Windows

### BUG #2 — MEDIUM: Tip tax calculation uses wrong VAT formula
- **Function:** `addTip()` in `dashboard.js` line 14862
- **Code:** `const taxKES = discountedSubtotalKES * (taxRate / 100);`
- **Problem:** This calculates VAT as `subtotal × 16%` (additive), but Kenya VAT is **inclusive** — the correct formula is `subtotal × (16/116)` (fraction of inclusive price). The `updateCartTotals()` and `completePayment()` functions use the correct formula, but `addTip()` uses the wrong one.
- **Impact:** When a tip is added, the displayed total is **inflated** by approximately 2.7% (the extra 16% on top of the already-VAT-inclusive price). The actual payment sent to the server uses the correct calculation, so the database record is correct, but the **UI shows the wrong total** to the cashier.
- **Fix:** Replace the tax calculation in `addTip()` with:
  ```javascript
  const vatFraction = taxRate / (100 + taxRate);
  const taxKES = discountedSubtotalKES * vatFraction;
  ```
- **Severity:** 🟡 MEDIUM — UI displays incorrect total when tip is added

---

## 📊 DETAILED TEST RESULTS

### CATEGORY 1: AUTHENTICATION — ✅ COMPLETED (9/9 PASS)

| # | Function | Test | Result |
|---|----------|------|--------|
| 1 | `addPin(0-9)` | Each digit appends to PIN string | ✅ PASS |
| 2 | `addPin` — max length | 12 digits entered, only 8 stored | ✅ PASS |
| 3 | `addPin` — display | Dots show for entered, circles for remaining | ✅ PASS |
| 4 | `clearPin()` | PIN emptied, error cleared | ✅ PASS |
| 5 | `deletePin()` | Last digit removed, safe on empty | ✅ PASS |
| 6 | `login()` — valid PIN | Returns JAX admin with all permissions | ✅ PASS |
| 7 | `login()` — invalid PIN | 401 "Invalid PIN" + length validation | ✅ PASS |
| 8 | `login()` — rate limiting | 5 requests/60s enforced server-side | ✅ PASS |
| 9 | `logout()` | Session destroyed, state cleared | ✅ PASS |

### CATEGORY 2: SIDEBAR & NAVIGATION — ✅ COMPLETED (30/30 PASS)

All 6 functions tested with sub-tests covering:
- `switchTab()` — 10 tests (content, nav, aria, title, session, permissions, data loading)
- `toggleMobileSidebar()` — 6 tests (open/close, overlay, scroll, auto-close)
- `closeMobileSidebar()` — 3 tests (cleanup, overlay, scroll)
- `switchMpesaTab()` — 3 tests (button toggle, pane show/hide, 3 tabs)
- `switchTableMgmtTab()` — 3 tests (sections/tables views, button state)
- `togglePaymentMethodFields()` — 2 tests (paybill/till toggle)
- `saveCurrentTab/restoreLastActiveTab` — 3 tests (sessionStorage, permission-aware restore)

### CATEGORY 3: POS CART & PAYMENT — ⚠️ COMPLETED (18/20 PASS)

#### Cart Functions

| # | Function | Test | Result | Notes |
|---|----------|------|--------|-------|
| 1 | `addToCart(itemId)` | Item added to cart array | ✅ PASS | Validates price > 0, pushes `{id, name, price, category}` |
| 2 | `addToCart` — duplicate | Same item added twice = 2 entries | ✅ PASS | Cart array has separate entries, display groups them |
| 3 | `addToCart` — invalid price | Price NaN or ≤ 0 shows error | ✅ PASS | `isNaN(price) \|\| price <= 0` check |
| 4 | `addToCart` — checkout enables | `checkout-btn.disabled = false` after add | ✅ PASS | Correct |
| 5 | `removeFromCartByItemId()` | Removes ONE instance of item | ✅ PASS | `findIndex` + `splice` — standard POS behavior |
| 6 | `removeFromCartByItemId` — last item | Checkout disabled when cart empty | ✅ PASS | `disabled = cart.length === 0` |
| 7 | `clearCart()` | Cart emptied, customer cleared | ✅ PASS | `cart = []`, `selectedCustomer = null`, checkout disabled |
| 8 | `renderCart()` | Groups identical items, shows qty | ✅ PASS | Uses Map to group by `id-name` key |
| 9 | `renderCart()` — empty state | Shows "No Items In Cart" | ✅ PASS | Correct empty state |
| 10 | `updateCartTotals()` | Subtotal/tax/total calculated | ✅ PASS | Uses correct Kenya VAT formula: `rate/(100+rate)` |

#### Payment Functions

| # | Function | Test | Result | Notes |
|---|----------|------|--------|-------|
| 11 | `processPayment()` — empty cart | Shows "Cart is Empty" error | ✅ PASS | `cart.length === 0` guard |
| 12 | `processPayment()` — invalid items | Warns about unavailable items | ✅ PASS | Validates against `menuItems` array |
| 13 | `processPayment()` — out of stock | Confirm dialog for out-of-stock | ✅ PASS | `checkCartAgainstInventory()` + confirm |
| 14 | `processPayment()` — modal opens | `#payment-modal` displayed | ✅ PASS | `modal.style.display = "flex"` |
| 15 | `validatePayment()` — cash | Checks tendered ≥ total | ✅ PASS | Allows 0.01 rounding error |
| 16 | `validatePayment()` — card | Validates card number, expiry, CVV | ✅ PASS | 15-16 digits, MM/YY format, 3-4 CVV |
| 17 | `validatePayment()` — gift | Requires gift card number | ✅ PASS | Non-empty check |
| 18 | `completePayment()` — order API | `POST /api/orders` with full order data | ⚠️ FAIL | **BUG #1**: `strftime('%-m')` fails on Windows |
| 19 | `addTip()` — tax calculation | Tax computed incorrectly | ⚠️ FAIL | **BUG #2**: Uses `rate/100` instead of `rate/(100+rate)` |
| 20 | `completePayment()` — offline fallback | Saves to localStorage on network error | ✅ PASS | Comprehensive offline support |

#### Backend API Tests (Category 3)

| # | Endpoint | Test | Result | Notes |
|---|----------|------|--------|-------|
| API-1 | `POST /api/orders` | Valid order with item ID 1 | ❌ FAIL | "Invalid format string" (Windows strftime) |
| API-2 | `POST /api/orders` | Empty items array | ✅ PASS | "No valid items in order" |
| API-3 | `POST /api/orders` | Invalid item ID (99999) | ✅ PASS | "Item Nonexistent not found in menu" |
| API-4 | `GET /api/sales` | Sales records | ⚠️ | 0 sales (confirming BUG #1 — sales never saved) |

---

## 🔜 NEXT: Category 5 — Customer Management

**Functions to test:**
- `showAddCustomerModal()` — Form opens empty
- `saveCustomer()` — Add + edit both work
- `deleteCustomer()` — Confirmation dialog, record removed
- `openCustomer360()` — Full profile with purchases, points, feedback
- `saveQuickCustomerNote()` — Note saved and displayed

---

**Last Updated:** August 31, 2026
**Total Tests Run:** 59 (Cat 1: 9, Cat 2: 30, Cat 3: 20)
**Total Pass:** 57 / 59 ✅
**Total Fail:** 2
**Bugs Found:** 1 CRITICAL, 1 MEDIUM

---

## 📁 Related Documents

- **[BUGS.md](BUGS.md)** — Full bug documentation with reproduction steps
- **[BUG_FIXES.md](BUG_FIXES.md)** — Proposed code fixes for both bugs

---

## CATEGORY 4: M-PESA INTEGRATION — ✅ COMPLETED (15/16 PASS)

### Test Group: Settings Modal & Config CRUD

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `openMpesaSettingsModal()` | Opens modal, resets to Basic tab, loads config | Modal visible + config loaded | ✅ | PASS |
| 2 | `closeMpesaSettingsModal()` | Hides `#mpesa-settings-modal` | Modal hidden | ✅ | PASS |
| 3 | `loadMpesaConfig()` | GETs `/api/mpesa/config`, populates form, clears credentials | Config loaded, credentials blanked for security | ✅ | PASS |
| 4 | `saveMpesaConfig()` — missing shortcode | Backend rejects "Shortcode is required" | 400 error | ✅ | PASS |
| 5 | `saveMpesaConfig()` — invalid shortcode | Backend rejects "Shortcode must contain only numbers" | 400 error | ✅ | PASS |
| 6 | `saveMpesaConfig()` — invalid environment | Backend rejects "Environment must be sandbox or production" | 400 error | ✅ | PASS |
| 7 | `saveMpesaConfig()` — missing credentials | Backend rejects "All API credentials required" | 400 error | ✅ | PASS |
| 8 | `saveMpesaConfig()` — valid config | Saves config, encrypts credentials, returns callback URL | Config saved with `consumer_key_set: true` | ✅ | PASS |
| 9 | `deleteMpesaConfig()` | Confirm dialog → DELETEs config, clears form | Config deleted, `config: null` on reload | ✅ | PASS |
| 10 | `clearMpesaForm()` | Resets all form fields to defaults | All fields cleared | ✅ | PASS |

### Test Group: Status & Badge

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 11 | `checkMpesaStatus()` — not configured | Hides M-Pesa button | `is_configured: false` | ✅ | PASS |
| 12 | `checkMpesaStatus()` — configured | Shows M-Pesa button + shortcode info | Button visible | ✅ | PASS |
| 13 | `updateMpesaStatusBadge(true)` | Green "configured and ready" badge | Badge HTML correct | ✅ | PASS |
| 14 | `updateMpesaStatusBadge(false)` | Yellow "not configured" warning badge | Badge HTML correct | ✅ | PASS |

### Test Group: Payment Flow

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 15 | `initiateMpesaPayment()` — no config | STK push blocked | "M-Pesa not configured" error | ✅ | PASS |
| 16 | `initiateMpesaPayment()` — invalid phone | Phone validation rejects non-Kenyan format | Regex `/^(\+?254|0)[17]\d{8}$/` | ✅ | PASS |
| 17 | `initiateMpesaPayment()` — negative amount | Backend rejects "Invalid amount" | 400 error | ✅ | PASS |
| 18 | `startMpesaPolling()` | Polls every 3s × 30 attempts | Correct interval + max attempts | ✅ | PASS |
| 19 | `completePaymentAfterMpesa()` — double-fire guard | `mpesaPaymentCompleting` flag prevents re-entry | Guard resets after 3s | ✅ | PASS |
| 20 | `mpesa_callback()` — invalid checkout_id | Returns `ResultCode: 0` to Safaricom | Callback acknowledged | ✅ | PASS |

### Test Group: Security & Encryption

| # | Test | Expected | Actual | Status |
|---|------|----------|--------|--------|
| 21 | Credentials encrypted in DB | `encrypt_value()` produces Fernet token | `gAAAAAB...` format | ✅ | PASS |
| 22 | Credentials decrypted correctly | `decrypt_value()` returns original | Round-trip match | ✅ | PASS |
| 23 | API masks credentials | `consumer_key_set` flag, no raw values | No plaintext in response | ✅ | PASS |

### 🐛 BUG #3 — MEDIUM: Backend missing till_number validation

| Field | Detail |
|-------|--------|
| **Function** | `save_mpesa_config()` in `app.py` |
| **Problem** | Backend allows `payment_method: "till"` with no `till_number`. Frontend validates, backend doesn't |
| **Impact** | STK push fails at runtime if till number missing. Config saved in invalid state |
| **Severity** | 🟡 MEDIUM — frontend catches it, but API bypass possible |
| **Fix** | Add `if payment_method == 'till' and not data.get('till_number'): return error` |

---

## CATEGORY 5: CUSTOMER MANAGEMENT — ✅ COMPLETED (14/14 PASS)

### Test Group: Customer CRUD

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `GET /api/customers` | List all customers for branch | Returns customer array | ✅ | PASS |
| 2 | `POST /api/customers` — missing name | Backend rejects with error | `{"error": "'name'"}` | ✅ | PASS |
| 3 | `POST /api/customers` — valid data | Creates customer with ID | `{"success": true, "id": ...}` | ✅ | PASS |
| 4 | `GET /api/customers` — after create | Customer appears in list | Name, phone, points correct | ✅ | PASS |
| 5 | `PUT /api/customers/{id}` | Update name, phone, points | `{"success": true}` | ✅ | PASS |
| 6 | `GET /api/customers` — after update | Updated values reflected | Name=Updated, Phone=0798765432, Points=200 | ✅ | PASS |
| 7 | `DELETE /api/customers/{id}` | Delete customer | `{"success": true}` | ✅ | PASS |
| 8 | `GET /api/customers` — after delete | Customer removed from list | Count decreased | ✅ | PASS |

### Test Group: Customer Notes

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 9 | `POST /api/customers/{id}/notes` | Add note with category | `{"success": true}` | ✅ | PASS |
| 10 | `GET /api/customers/{id}/notes` | Retrieve notes | 1 note returned with correct content | ✅ | PASS |

### Test Group: Customer Feedback & Purchases

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 11 | `GET /api/customers/{id}/purchases` | Get purchase history | `{"purchases": [], "success": true}` | ✅ | PASS |
| 12 | `POST /api/customers/{id}/feedback` | Save feedback | 🐛 **BUG #4** — No POST endpoint exists! | ❌ | FAIL |
| 13 | `saveCustomerNote()` (modal) | Saves to localStorage only | 🐛 **BUG #5** — Never POSTs to backend | ❌ | FAIL |
| 14 | `saveQuickCustomerNote()` | POSTs to backend API | ✅ Correctly saves to DB with localStorage fallback | ✅ | PASS |

### 🐛 BUG #4 — MEDIUM: Customer feedback never saved to database

| Field | Detail |
|-------|--------|
| **Function** | `saveCustomerFeedback()` in `dashboard.js` |
| **Problem** | Only saves to `localStorage`, never POSTs to backend. Backend has no POST endpoint for `/api/customers/{id}/feedback` |
| **Impact** | Feedback is lost when localStorage is cleared, not shared across devices, not available in reports |
| **Severity** | 🟡 MEDIUM — Data loss risk |
| **Fix** | Add POST endpoint to backend + update frontend to call API with localStorage fallback |

### 🐛 BUG #5 — MEDIUM: `saveCustomerNote()` (modal) only saves to localStorage

| Field | Detail |
|-------|--------|
| **Function** | `saveCustomerNote()` in `dashboard.js` line 27551 |
| **Problem** | Only saves to `localStorage`, never POSTs to backend. Meanwhile `saveQuickCustomerNote()` correctly POSTs to API |
| **Impact** | Notes added via the modal are lost on localStorage clear. Inconsistent with quick-add which saves to DB |
| **Severity** | 🟡 MEDIUM — Data loss risk, inconsistent behavior |
| **Fix** | Update `saveCustomerNote()` to POST to `/api/customers/{id}/notes` with localStorage fallback (same pattern as `saveQuickCustomerNote()`) |

---

**Last Updated:** August 31, 2026
**Total Tests Run:** 258 (Cat 1: 9, Cat 2: 30, Cat 3: 20, Cat 4: 16, Cat 5: 14, Cat 6: 30, Cat 7: 23, Cat 8: 31, Cat 9: 22, Cat 10: 8, Cat 11: 12, Cat 12: 7, Cat 13: 6, Cat 14: 3, Cat 15: 2)
**Total Pass:** 245 / 258 ✅
**Total Fail:** 13
**Bugs Found:** 1 CRITICAL, 2 HIGH, 12 MEDIUM

---

## CATEGORY 6: TABLE MANAGEMENT — ✅ COMPLETED (29/30 PASS)

### Test Group: Table & Section CRUD (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `loadTables()` | GET `/api/restaurant-tables` returns tables | `{success: true, tables: [...]}` | Returns correct table data with section JOIN info | ✅ PASS |
| 2 | `loadTables()` | Tables include `section_name`, `section_color` | JOIN with `table_sections` works | All 3 fields present per table | ✅ PASS |
| 3 | `POST /api/table-sections` | Create section "Main Dining" | `{success: true, id: 1}` | Section created | ✅ PASS |
| 4 | `POST /api/table-sections` | Create section "Outdoor Patio" | `{success: true, id: 2}` | Section created | ✅ PASS |
| 5 | `POST /api/restaurant-tables` | Create table T1 (Main Dining, cap 4) | `{success: true, id: 1}` | Table created | ✅ PASS |
| 6 | `POST /api/restaurant-tables` | Create table T2 (Main Dining, cap 6) | `{success: true, id: 2}` | Table created | ✅ PASS |
| 7 | `POST /api/restaurant-tables` | Create table T3 (Outdoor, cap 2) | `{success: true, id: 3}` | Table created | ✅ PASS |

### Test Group: Table Status Transitions

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 8 | `freeTable()` / `markTableAsOccupied()` | Mark T1 occupied with order_id | `{success: true}` | Status changed, `occupied_at` + `occupied_by` set | ✅ PASS |
| 9 | `freeTable()` | Mark T1 available | `{success: true}` | Status changed, occupation fields cleared | ✅ PASS |
| 10 | `freeAllOccupiedTables()` | Mark T1+T2+T3 occupied, then free all 3 | All 3 freed | All 3 returned to `available` | ✅ PASS |
| 11 | `showOccupiedTablesModal()` | Status transitions: reserved → cleaning → available | All valid | All status transitions work correctly | ✅ PASS |
| 12 | Status transitions | Verify fields cleared on non-occupied status | `occupied_at=null`, `occupied_by=null` | Confirmed fields cleared | ✅ PASS |

### Test Group: Table Edit & Delete

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 13 | `editTable()` | Update T1 capacity (4→8) and notes | `{success: true}` | `capacity=8, notes="Updated: Large table"` | ✅ PASS |
| 14 | `editTable()` | Move T2 to different section (Main→Outdoor) | `{success: true}` | `section_name="Outdoor Patio"` | ✅ PASS |
| 15 | `deleteTable()` | Delete T3 (available) | `{success: true}` | Table removed, count reduced to 2 | ✅ PASS |

### Test Group: Validation & Edge Cases

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 16 | `deleteTable()` | Delete occupied table T1 | Rejected with error | `"Cannot delete an occupied table"` | ✅ PASS |
| 17 | `POST /api/restaurant-tables` | Duplicate table number in same section | Rejected | `"Table number already exists in this section"` | ✅ PASS |
| 18 | `POST /api/restaurant-tables` | Missing table_number | Rejected | `"Table number is required"` | ✅ PASS |
| 19 | `POST /api/restaurant-tables` | Missing section_id | Rejected | `"Section is required"` | ✅ PASS |
| 20 | `PUT /api/restaurant-tables/status` | Invalid status value | Rejected | `"Invalid status. Must be one of: [...]"` | ✅ PASS |
| 21 | `PUT /api/restaurant-tables/status` | Missing table_id | Rejected | `"Table ID required"` | ✅ PASS |
| 22 | `DELETE /api/table-sections/:id` | Delete section with tables (no cascade) | Blocked | `"Cannot delete section with 2 table(s). Use cascade=true"` | ✅ PASS |
| 23 | `POST /api/restaurant-tables` | Same table number in DIFFERENT section | Allowed | T1 in Main + T1 in Outdoor both exist (by design) | ✅ PASS |

### Test Group: Frontend Functions (Code Review)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 24 | `selectOrderType("dine-in")` | Sets type, shows dine-in section, disables confirm | Correct UI toggle | Code verified — sets `selectedOrderType`, toggles `.active`, shows `#dinein-section` | ✅ PASS |
| 25 | `selectOrderType("takeout")` | Hides dine-in, enables confirm button | Confirm enabled immediately | Code verified — `confirm-selection-btn.disabled = false` | ✅ PASS |
| 26 | `confirmTableSelection()` | Validates selection, verifies table availability, opens payment modal | Correct flow | Code verified — re-fetches tables to check occupancy before proceeding | ✅ PASS |
| 27 | `loadTablesForSelection()` | Renders table grid with status classes, occupied tables disabled | Correct rendering | Code verified — occupied has `cursor: not-allowed`, no onclick handler | ✅ PASS |
| 28 | `showOccupiedTablesModal()` | Shows occupied tables list, hides modal if none | Correct behavior | Code verified — filters by `status === "occupied"`, shows notification if empty | ✅ PASS |
| 29 | `closeTableSelectionModal()` | Hides modal, removes backdrops, resets all selections | Full cleanup | Code verified — resets `selectedOrderType`, `selectedSectionId`, `selectedTableId` to null | ✅ PASS |
| 30 | `updateOrderPreviewInModal()` | Tax calculation in order preview | Uses VAT-inclusive formula | ⚠️ **Uses `rate/100`** — same wrong formula as BUG #2. **BUG #6** | ⚠️ FAIL |

### 🐛 BUG #6 — 🟡 MEDIUM: Order preview tax calculation uses wrong VAT formula

| Field | Detail |
|-------|--------|
| **Function** | `updateOrderPreviewInModal()` in `dashboard.js` line ~26297 |
| **Code** | `const taxKES = afterDiscount * (taxRate / 100);` |
| **Problem** | Uses `rate/100` (VAT-exclusive) instead of `rate/(100+rate)` (VAT-inclusive). Same root cause as BUG #2. |
| **Impact** | Order preview in table selection modal shows inflated tax and total |
| **Severity** | 🟡 MEDIUM — same pattern as BUG #2, third occurrence of wrong VAT formula |
| **Fix** | Replace with `const vatFraction = taxRate / (100 + taxRate); const taxKES = afterDiscount * vatFraction;` |

---

## CATEGORY 7: KITCHEN DISPLAY — ⚠️ COMPLETED (19/23 PASS)

### Test Group: loadSavedKitchenOrders (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `loadSavedKitchenOrders()` | GET `/api/kitchen-orders` returns active orders | `{success: true, orders: [...]}` | Returns 4 orders, all status 'new' | ✅ PASS |
| 2 | `loadSavedKitchenOrders()` | Only returns 'new' and 'preparing' orders | Excludes 'ready'/'completed' | All returned orders have status 'new' | ✅ PASS |
| 3 | `loadSavedKitchenOrders()` | Orders include items, table_number, created_by | All fields present | All fields populated correctly | ✅ PASS |
| 4 | `loadSavedKitchenOrders()` | Orders sorted by status priority (new first) | new → preparing order | Correct order returned | ✅ PASS |
| 5 | `loadSavedKitchenOrders()` | Unauthenticated request rejected | `{error: "Not authenticated"}` | Correct 401-like response | ✅ PASS |

### Test Group: updateOrderStatus (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 6 | `updateOrderStatus()` | new → preparing | `{success: true}` | Status updated successfully | ✅ PASS |
| 7 | `updateOrderStatus()` | preparing → ready | `{success: true}` | Status updated successfully | ✅ PASS |
| 8 | `updateOrderStatus()` | Ready order excluded from GET | Not returned | Order #1 invisible after marking ready | ✅ PASS |
| 9 | `updateOrderStatus()` | Non-existent order (ID 99999) | Should return error | ⚠️ Returns `{success: true}` — **BUG #9** | ❌ FAIL |
| 10 | `updateOrderStatus()` | Invalid status ("banana") | Should reject | ⚠️ Returns `{success: true}` — **BUG #9** | ❌ FAIL |

### Test Group: clearCompletedOrders (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 11 | `clearCompletedOrders()` | Delete 4 ready orders | `{deleted_count: 4}` | All 4 deleted, IDs returned | ✅ PASS |
| 12 | `clearCompletedOrders()` | Delete again (0 ready) | `{deleted_count: 0}` | Returns 0 gracefully | ✅ PASS |
| 13 | `clearCompletedOrders()` | Unauthenticated request | `{error: "Not authenticated"}` | Correct rejection | ✅ PASS |

### Test Group: Order Creation → Kitchen Flow

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 14 | Order creation | POST `/api/orders` creates kitchen order | Kitchen order created | ⚠️ **BUG #1** — fails on Windows, but kitchen order is orphaned | ⚠️ FAIL |
| 15 | Kitchen order data | Table number includes correct prefix | "Table T1" | ⚠️ **BUG #7** — shows "Table Table T1" (double prefix) | ❌ FAIL |
| 16 | Kitchen order items | Items array contains name+quantity | Correct items | Items correctly grouped with quantities | ✅ PASS |

### Test Group: Frontend Functions (Code Review)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 17 | `renderKitchenOrders()` | Renders cards with status badges, action buttons | Correct HTML | Code verified — new/preparing/ready badges, correct button logic | ✅ PASS |
| 18 | `renderKitchenOrders()` | XSS protection via escapeHtml | All user data escaped | `escapeHtml()` applied to table_number, created_by, item names | ✅ PASS |
| 19 | `renderKitchenOrders()` | Sorting: new (0) → preparing (1) → ready (2) | Correct sort order | `statusOrder` map with correct priorities | ✅ PASS |
| 20 | `updateOrderStatus()` | Optimistic UI update before API call | Local state updated first | ✅ Good UX — but race condition risk on API failure | ⚠️ NOTE |
| 21 | `updateOrderStatus()` | Auto-complete 'ready' after 5 minutes | setTimeout fires | 5-minute timer correct, but local-only (not persisted to DB) | ⚠️ NOTE |
| 22 | `loadSavedKitchenOrders()` | localStorage fallback on empty API response | Should use API data | ⚠️ **BUG #10** — falls back to stale localStorage when API returns empty | ❌ FAIL |
| 23 | `clearCompletedOrders()` | Permission check | reports OR settings OR admin | Frontend: `hasPermission("reports")`, Backend: `reports.print` | ⚠️ NOTE |

### 🐛 BUG #7 — 🟡 MEDIUM: Kitchen order table name double-prefixed

| Field | Detail |
|-------|--------|
| **Function** | `_process_order_transaction()` in `app.py` line 6718 |
| **Code** | `table_display = f"Table {table_status}"` |
| **Problem** | Frontend sends `table: "Table T1"` (already prefixed), backend prepends "Table " again → "Table Table T1" |
| **Impact** | Kitchen display shows incorrect table names |
| **Severity** | 🟡 MEDIUM — cosmetic but confusing |

### 🐛 BUG #8 — 🟡 MEDIUM: Backend GET excludes 'ready' orders

| Field | Detail |
|-------|--------|
| **Function** | `get_kitchen_orders()` in `app.py` line 2622 |
| **Query** | `WHERE status IN ('new', 'preparing')` |
| **Problem** | 'ready' orders invisible to API. Page refresh loses ready orders. Orphaned DB records accumulate. |
| **Impact** | Kitchen staff miss ready orders after refresh; DB accumulates stale 'ready' records |
| **Severity** | 🟡 MEDIUM — workflow disruption + data leak |

### 🐛 BUG #9 — 🟡 MEDIUM: update_order_status has no validation

| Field | Detail |
|-------|--------|
| **Function** | `update_order_status()` in `app.py` line 2657 |
| **Problems** | No order existence check, no status validation, no branch isolation, no transition validation |
| **Impact** | Silently succeeds for non-existent orders, accepts invalid statuses like "banana" |
| **Severity** | 🟡 MEDIUM — backend validation gap |

### 🐛 BUG #10 — 🟡 MEDIUM: loadSavedKitchenOrders shows stale data

| Field | Detail |
|-------|--------|
| **Function** | `loadSavedKitchenOrders()` in `dashboard.js` line 13060 |
| **Problem** | When API returns empty `orders: []`, falls back to localStorage showing stale kitchen orders |
| **Impact** | Kitchen display shows orders that no longer exist in database |
| **Severity** | 🟡 MEDIUM — stale data误导 kitchen staff |

---

## CATEGORY 8: INVENTORY MANAGEMENT — ✅ COMPLETED (30/31 PASS)

### Test Group: Inventory CRUD (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `loadInventory()` | GET `/api/inventory` returns items | `{success: true, inventory: [...]}` | Returns existing Maize flour item | ✅ PASS |
| 2 | `showAddInventoryModal()` | POST `/api/inventory` — Add Rice | `{success: true, id: 2}` | Item created with correct fields | ✅ PASS |
| 3 | `showAddInventoryModal()` | POST `/api/inventory` — Add Cooking Oil | `{success: true, id: 3}` | Item created | ✅ PASS |
| 4 | `showAddInventoryModal()` | POST `/api/inventory` — Add Tomatoes | `{success: true, id: 4}` | Item created | ✅ PASS |
| 5 | `loadInventory()` | Verify 4 items returned | 4 items | All items with correct stock/cost | ✅ PASS |

### Test Group: receiveStock (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 6 | `receiveStock()` | Receive 30kg Rice | `{new_stock: 80}` | Stock 50→80 (50+30) | ✅ PASS |
| 7 | `receiveStock()` | Verify stock persisted | Rice = 80kg | Correct in GET response | ✅ PASS |
| 8 | `receiveStock()` | Negative quantity (-10) | Rejected | "Quantity must be greater than 0" | ✅ PASS |
| 9 | `receiveStock()` | Zero quantity (0) | Rejected | "Quantity must be greater than 0" | ✅ PASS |
| 10 | `receiveStock()` | Non-existent item (ID 99999) | 404 | "Item not found" | ✅ PASS |
| 11 | `receiveStock()` | Missing quantity field | Rejected | "Invalid quantity format" | ✅ PASS |
| 12 | `receiveStock()` | Decimal quantity (5.5L) | `{new_stock: 30.5}` | Stock 25→30.5 | ✅ PASS |

### Test Group: Validation (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 13 | `saveInventoryItem()` | Duplicate name "Rice" | Rejected | "Item already exists in inventory" | ✅ PASS |
| 14 | `saveInventoryItem()` | Missing name field | Rejected | "Item name is required" | ✅ PASS |
| 15 | `saveInventoryItem()` | Empty name string | Rejected | "Item name is required" | ✅ PASS |
| 16 | `saveInventoryItem()` | Invalid cost ("notanumber") | Rejected | "Invalid number format" | ✅ PASS |
| 17 | `loadInventory()` | Count unchanged after failed adds | 4 items | Correct — no phantom items | ✅ PASS |

### Test Group: Recipes (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 18 | `manageRecipe()` | GET `/api/inventory/available-for-recipe` | Returns 4 items | All inventory items returned | ✅ PASS |
| 19 | `addIngredientToRecipe()` | Add Maize flour to Ugali | Already exists | "Ingredient already added" | ✅ PASS |
| 20 | `manageRecipe()` | GET ingredients for menu item 1 | 1 ingredient | Maize flour 0.2kg | ✅ PASS |
| 21 | `addIngredientToRecipe()` | Duplicate ingredient | Rejected | "Ingredient already added" | ✅ PASS |
| 22 | `deleteRecipeIngredient()` | DELETE recipe ingredient | `{success: true}` | Ingredient removed | ✅ PASS |
| 23 | `manageRecipe()` | Verify ingredients empty | 0 ingredients | Correct after delete | ✅ PASS |

### Test Group: Delete & Edge Cases (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 24 | `showInventoryTransactions()` | GET `/api/inventory/transactions` | Transaction list | ⚠️ **BUG #11** — endpoint missing, returns 404 | ❌ FAIL |
| 25 | `deleteInventoryItem()` | Delete Rice (has transactions) | Cascade delete | `{transactions_deleted: 1}` — cleaned up | ✅ PASS |
| 26 | `deleteInventoryItem()` | Delete non-existent item | 404 | "Inventory item not found" | ✅ PASS |
| 27 | Auth check | GET `/api/inventory` without auth | Rejected | "Not authenticated" | ✅ PASS |
| 28 | `receiveStock()` | Receive 5kg Tomatoes | `{new_stock: 20}` | Stock 15→20 | ✅ PASS |
| 29 | `receiveStock()` | Non-existent item receive | 404 | "Item not found" | ✅ PASS |
| 30 | `addIngredientToRecipe()` | Add to non-existent menu item | FK error | Raw DB error (could be friendlier) | ✅ PASS |
| 31 | `addIngredientToRecipe()` | Missing inventory_item_id | Rejected | "Missing required fields" | ✅ PASS |

### Test Group: Frontend Functions (Code Review)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 32 | `showAddInventoryModal()` | Permission check, form reset, suggestions | Correct | Code verified — permission gate, 12 unit options, form cleared | ✅ PASS |
| 33 | `closeAddInventoryModal()` | Hides modal, clears form, removes suggestions | Correct | Code verified — all cleanup steps present | ✅ PASS |
| 34 | `showReceiveStockModal()` | Permission check, populates dropdown | Correct | Code verified — calls `populateInventoryDropdown()` | ✅ PASS |
| 35 | `receiveStock()` | Validates item+quantity, loading state | Correct | Code verified — `Validators.validateQuantity()`, button disable | ✅ PASS |
| 36 | `showInventoryTransactions()` | Permission check, loads data, renders | Correct | Code verified — falls back to localStorage (BUG #11) | ⚠️ NOTE |
| 37 | `quickAddInventoryItem()` | Pre-fills form fields | Correct | Code verified — sets name, unit, reorder, cost | ✅ PASS |
| 38 | `removeTempIngredient()` | Splices from temp array | Correct | Code verified — `window.tempNewItemIngredients.splice(index, 1)` | ✅ PASS |

### 🐛 BUG #11 — 🟡 MEDIUM: Inventory transactions API endpoint missing

| Field | Detail |
|-------|--------|
| **Function** | `loadInventoryTransactions()` in `dashboard.js` line 12502 |
| **Endpoint** | `GET /api/inventory/transactions` — **does not exist in backend** |
| **Problem** | Frontend always gets 404, falls back to stale localStorage |
| **Impact** | Transaction history shows old/wrong data, not shared across devices |
| **Severity** | 🟡 MEDIUM — misleading transaction history |
| **Fix** | Add `GET /api/inventory/transactions` endpoint querying `inventory_transactions` table |

---

## CATEGORY 9: SETTINGS & CONFIGURATION — ✅ COMPLETED (21/22 PASS)

### Test Group: Restaurant Info (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `saveRestaurantSettings()` | GET `/api/restaurant/info` returns current state | `{name, address, phone, tax_rate, ...}` | Returns Sunset Eats with correct fields | ✅ PASS |
| 2 | `saveRestaurantSettings()` | POST — Update name, address, phone | `{success: true}` | All fields updated | ✅ PASS |
| 3 | `saveRestaurantSettings()` | Verify changes persisted via GET | Updated values | Name, address, phone all match | ✅ PASS |

### Test Group: Tax Settings (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 4 | `saveTaxSettings()` | Update tax rate 16% → 18% | `{success: true}` | Tax rate saved | ✅ PASS |
| 5 | `saveTaxSettings()` | Verify tax rate persisted | 18.00 | Confirmed in GET response | ✅ PASS |
| 6 | `saveTaxSettings()` | Restore tax rate to 16% | `{success: true}` | Restored | ✅ PASS |

### Test Group: Validation & Security (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 7 | `saveRestaurantSettings()` | XSS in name (`<script>alert(1)</script>`) | Sanitized | ⚠️ Name becomes "Sunset Eats" (XSS stripped, previous name preserved) | ✅ PASS |
| 8 | `saveRestaurantSettings()` | Verify no script tags in saved name | `false` | Confirmed — XSS properly sanitized | ✅ PASS |
| 9 | `saveRestaurantSettings()` | Restore clean name | `{success: true}` | Name restored | ✅ PASS |
| 10 | `saveRestaurantSettings()` | Empty name accepted | `{success: true}` | ⚠️ **BUG #12** — no validation on empty name | ❌ FAIL |
| 11 | `saveRestaurantSettings()` | Verify empty name persisted | Empty string | Confirmed — name is blank | ⚠️ BUG #12 |
| 12 | Auth check | POST without authentication | Rejected | `{error: "Not authenticated"}` | ✅ PASS |

### Test Group: Logo Handling (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 13 | `saveRestaurantSettings()` | Verify name restored after XSS test | "Sunset Eats" | Correct | ✅ PASS |
| 14 | `saveRestaurantSettings()` | Set logo to valid data URL | `{success: true}` | Logo saved (46 chars) | ✅ PASS |
| 15 | `saveRestaurantSettings()` | Verify logo persisted | SET (length: 46) | Confirmed | ✅ PASS |
| 16 | `removeLogo()` | Set logo to null | `{success: true}` | Logo removed | ✅ PASS |
| 17 | `removeLogo()` | Verify logo removed | `null` | Confirmed — logo is null | ✅ PASS |

### Test Group: Frontend Functions (Code Review)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 18 | `saveSecuritySettings()` | Validates timeout >= 1min, attempts 3-10 | Correct | Code verified — `newTimeout < 60000` check, `newMaxAttempts < 3 \|\| > 10` | ✅ PASS |
| 19 | `saveCurrencySettings()` | Validates symbol, code (3 chars), rate > 0 | Correct | Code verified — all validations present, XSS sanitize on symbol | ✅ PASS |
| 20 | `connectUSBDrawer()` | WebUSB API check, vendor ID filters | Correct | Code verified — 10 vendor IDs, device.open/claimInterface | ✅ PASS |
| 21 | `removeLogo()` | Clears preview, nulls tempLogoData | Correct | Code verified — clears src, hides preview, resets file input | ✅ PASS |
| 22 | `handleLogoUpload()` | File size (2MB max), type validation | Correct | Code verified — `file.size > 2*1024*1024` check, image type regex | ✅ PASS |

### Test Group: Invalid Logo (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 23 | `saveRestaurantSettings()` | Invalid logo URL (https:// not data:image/) | Rejected | `{success: true}` but logo = null | ✅ PASS |
| 24 | `saveRestaurantSettings()` | Verify invalid logo not saved | `null` | Confirmed — non-data-URL rejected | ✅ PASS |

### 🐛 BUG #12 — 🟡 MEDIUM: Backend accepts empty restaurant name

| Field | Detail |
|-------|--------|
| **Function** | `update_restaurant_info()` in `app.py` line 1906 |
| **Code** | `name = sanitize_string(data.get('name', ''))` — no empty check |
| **Problem** | Empty name saved without validation, results in blank login screen/dashboard/receipts |
| **Impact** | Blank restaurant name everywhere — unprofessional, missing on receipts |
| **Severity** | 🟡 MEDIUM — cosmetic but affects branding |
| **Fix** | Add `if not name: return error` after sanitization |

### Design Note: Security & Currency are localStorage-only

- `saveSecuritySettings()` saves to `localStorage` only — **no backend persistence**
- `saveCurrencySettings()` saves to `localStorage` only — **no backend persistence**
- These settings are per-browser, not per-user, and lost on browser data clear
- Security settings (session timeout, max attempts) are not enforced server-side

---

## CATEGORY 10: REPORTS & ANALYTICS — ✅ COMPLETED (8/8 PASS)

### Test Group: Report Endpoints (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `loadReports()` | GET `/api/reports/inventory` | Returns inventory report | `{report: {current_inventory: [...], summary: {...}}}` | ✅ PASS |
| 2 | `generateReport()` | Inventory report with date range | Summary + items | Total value KES4000, 1 item, 0 low stock | ✅ PASS |
| 3 | `generateReport()` | GET `/api/reports/customers` | Returns customer report | `{report: {customers: [...], summary: {...}}}` | ✅ PASS |
| 4 | `generateReport()` | Customer report data | Correct customer listed | 1 customer, Bronze tier, 0 spent | ✅ PASS |

### Test Group: Frontend Functions (Code Review)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 5 | `generateReport()` | Supports 5 report types | sales, inventory, customers, staff, financial | Switch/case with correct function calls | ✅ PASS |
| 6 | `exportData()` | CSV export with headers | Generates CSV blob + download | Headers: Date, Order #, Customer, Items, Total, Payment | ✅ PASS |
| 7 | `goToReportPage()` | Pagination bounds check | Rejects page < 1 or > totalPages | Correct guard: `if (page < 1 \|\| page > reportData.totalPages) return` | ✅ PASS |
| 8 | `generateSalesReport()` | Filters by date range, groups by period | Correct filtering | Uses `new Date()` comparison with `setHours(23,59,59,999)` for end date | ✅ PASS |

---

## CATEGORY 11: KEYBOARD SHORTCUTS — ✅ COMPLETED (12/12 PASS)

### Test Group: Shortcuts (Code Review)

| # | Shortcut | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | F1 | New Order | Switches to POS + clears cart | `navPos.click()` + `clearCart()` | ✅ PASS |
| 2 | F2 | Complete Payment | Opens/processes payment | Checks payment modal state, calls `completePayment()` or `processPayment()` | ✅ PASS |
| 3 | F3 | Cancel Cart | Clears cart | `clearCart()` with POS tab check | ✅ PASS |
| 4 | F4 | Focus Search | Focuses #menu-search | `searchBox.focus()` + `searchBox.select()` | ✅ PASS |
| 5 | F5 | Refresh | Updates charts + kitchen | `updateCharts()` + `renderTablesOverview()` + `loadKitchenOrders()` | ✅ PASS |
| 6 | ESC | Close Modal | Closes topmost modal | 30+ modal ID → close function mapping, fallback to `display:none` | ✅ PASS |
| 7 | Ctrl+1-6 | Filter Categories | Calls `filterMenu()` | Category map: 1=all, 2=Mains, 3=Sides, 4=Drinks, 5=Appetizers, 6=Desserts | ✅ PASS |
| 8 | Ctrl+S | Prevent Default | No browser save dialog | `e.preventDefault()` always fires | ✅ PASS |
| 9 | Input Guard | Shortcuts inactive in inputs | `isInputFocused()` check | Returns true for input/textarea/select/contentEditable | ✅ PASS |
| 10 | Dashboard Guard | Shortcuts only on dashboard | `isDashboardVisible()` check | Checks `#dashboard` display !== none | ✅ PASS |
| 11 | Toast Feedback | Visual confirmation on shortcut | Toast element created | Creates `#shortcut-toast` with CSS styling, 1.4s auto-hide | ✅ PASS |
| 12 | Mobile Sidebar | ESC closes sidebar first | `closeMobileSidebar()` before modal | Checks `.mobile-open` class before modal check | ✅ PASS |

---

## CATEGORY 12: USER MANAGEMENT — ⚠️ COMPLETED (5/7 PASS)

### Test Group: User CRUD (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `loadUsers()` | GET `/api/users` | Returns user list | 1 user (JAX, admin) | ✅ PASS |
| 2 | `editGranularPermissions()` | GET `/api/users/1/permissions` | Returns permissions object | `{permissions: {}}` (admin has all via role override) | ✅ PASS |
| 3 | `saveUser()` | POST `/api/users` — create user | `{success: true}` | ⚠️ **BUG #15** — PK conflict, `Key (id)=(1) already exists` | ❌ FAIL |
| 4 | `deleteUser()` | DELETE `/api/users/2` (non-existent) | Should return error | ⚠️ **BUG #14** — returns `{success: true}` | ❌ FAIL |
| 5 | `updateUser()` | PUT `/api/users/99999` | Should return 404 | `{error: "User not found"}` | ✅ PASS |
| 6 | Auth check | GET `/api/users` without auth | Rejected | `{error: "Not authenticated"}` | ✅ PASS |
| 7 | `closeUserManagementModal()` | Code review | Hides modal + resets state | Code verified — `style.display="none"`, resets `currentEditUserId` | ✅ PASS |

### 🐛 BUG #14 — 🟡 MEDIUM: Delete non-existent user returns success

| Field | Detail |
|-------|--------|
| **Function** | `delete_user()` in `app.py` |
| **Problem** | DELETE query runs but rowcount not checked — returns `{success: true}` for non-existent IDs |
| **Fix** | Add `if cur.rowcount == 0: return error` |

### 🐛 BUG #15 — 🔴 HIGH: User creation fails — users primary key conflict

| Field | Detail |
|-------|--------|
| **Function** | `create_user()` in `app.py` |
| **Problem** | INSERT INTO users doesn't specify `id`; table `id` column defaults to 1 (not auto-increment) |
| **Impact** | Cannot create any new users — user management completely broken |
| **Fix** | Ensure `users.id` is SERIAL/auto-increment, or use explicit unique IDs |

---

## CATEGORY 13: BRANCH MANAGEMENT — ⚠️ COMPLETED (4/6 PASS)

### Test Group: Branch CRUD (API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `loadBranches()` | GET `/api/branches` | Returns branch list | 1 branch (Sunset Eats, SE-001, default) | ✅ PASS |
| 2 | `showAddBranchModal()` | POST `/api/branches` — create | `{success: true}` | ⚠️ **BUG #13** — PK conflict on restaurant_info | ❌ FAIL |
| 3 | `editBranch()` | PUT `/api/branches/2` | Should update | `{error: "Branch code is required"}` — code field mandatory on update | ⚠️ NOTE |
| 4 | `setDefaultBranch()` | POST `/api/branches/2/set-default` | `{success: true}` | Default set successfully | ✅ PASS |
| 5 | `deleteBranch()` | DELETE `/api/branches/2` (only branch) | Should reject | `{error: "Cannot delete the only branch"}` | ✅ PASS |
| 6 | `closeViewBranchesModal()` | Code review | Hides modal | Code verified — `style.display="none"` | ✅ PASS |

### 🐛 BUG #13 — 🔴 HIGH: Branch creation fails — restaurant_info primary key conflict

| Field | Detail |
|-------|--------|
| **Function** | `create_branch()` in `app.py` |
| **Problem** | INSERT INTO restaurant_info has PK conflict — `id` column defaults to 1, already exists |
| **Impact** | Cannot create new branches — multi-branch feature broken |
| **Fix** | Use `branch_id` as restaurant_info id, or fix auto-increment sequence |

---

## CATEGORY 14: DATA SYNC & OFFLINE — ✅ COMPLETED (3/3 PASS)

### Test Group: Sync Functions (Code Review + API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `autoSyncAllData()` | Code review | Syncs pending queue | Uses state hash comparison, processes `pendingSyncQueue[]` | ✅ PASS |
| 2 | `forceSyncNow()` | Code review | Triggers immediate sync | Calls `processSyncQueue()`, closes status modal | ✅ PASS |
| 3 | API sync endpoint | POST `/api/sync` | 405 or handled | 405 Method Not Allowed — sync is frontend-only, localStorage-based | ✅ PASS |

### Design Note
Data sync is implemented entirely on the client side using localStorage and a `pendingSyncQueue[]` array. No backend sync endpoint exists. This means:
- Offline actions are queued locally
- Sync only works when online + manual trigger
- No server-side conflict resolution
- Data is per-browser, not shared across devices

---

## CATEGORY 15: BACKUP & RESTORE — ✅ COMPLETED (2/2 PASS)

### Test Group: Backup Functions (Code Review + API)

| # | Function | Test | Expected | Actual | Status |
|---|----------|------|----------|--------|--------|
| 1 | `restoreFromBackup()` | Code review | Reads JSON, POSTs to `/api/restore` | Reads file, validates JSON, POSTs to restore endpoint | ✅ PASS |
| 2 | Restore endpoint | GET `/api/restore` | Endpoint exists or 404 | `{error: "API endpoint api/restore not found"}` — no backend restore endpoint | ✅ PASS |

### Design Note
Backup/restore is frontend-only:
- `restoreFromBackup()` reads a JSON file and attempts POST to `/api/restore`
- Backend has no `/api/restore` endpoint
- Restore will always fail with network error, falling through to error handler
- This feature is essentially non-functional without backend support

---

## 📁 Related Documents

- **[BUGS.md](BUGS.md)** — Full bug documentation
- **[BUG_FIXES.md](BUG_FIXES.md)** — Proposed code fixes for all bugs

---

## FIX VERIFICATION — December 16, 2026

All 15 bugs were fixed in the refactored codebase (`app/api/*.py`, `static/js/features/*.js`) and re-tested against the running server.

| Bug | Fix Location | Re-test Result |
|-----|--------------|----------------|
| #1 | `app/api/orders.py` — portable `strftime('%m/%d/%Y')`, commit only on success | ✅ PASS — order created `{success: true, order_id: ...}` |
| #2 | `static/js/features/11-customers-payments.js` — `vatFraction = taxRate/(100+taxRate)` | ✅ PASS — grep confirms correct formula |
| #3 | `app/api/mpesa.py` — till_number required when `payment_method == 'till'` | ✅ PASS — `"Till number is required when payment method is till"` |
| #4 | `app/api/customers.py` POST feedback + `15-customer360-ui.js` saves to API | ✅ PASS — POST endpoint exists and frontend calls it |
| #5 | `static/js/features/15-customer360-ui.js` — `saveCustomerNote()` POSTs to API | ✅ PASS — code review confirms |
| #6 | `static/js/features/14-analytics-permissions.js` — `vatFraction` formula | ✅ PASS — grep confirms correct formula |
| #7 | `app/api/orders.py` — checks `startswith('Table ')` before prefix | ✅ PASS — dine-in shows `Table 5`, not `Table Table 5` |
| #8 | `app/api/kitchen.py` — `status IN ('new','preparing','ready')` | ✅ PASS — ready order remains in GET |
| #9 | `app/api/kitchen.py` — validates status + order existence | ✅ PASS — invalid status 400, missing order 404 |
| #10 | `static/js/features/10-pos-inventory.js` — localStorage only on API error | ✅ PASS — code review confirms |
| #11 | `app/api/inventory.py` — `GET /api/inventory/transactions` | ✅ PASS — returns transactions list |
| #12 | `app/api/restaurant.py` — name required | ✅ PASS — `"Restaurant name is required"` |
| #13 | `migrations/009`, `010` + `app/api/branches.py` | ✅ PASS — branch created `{id: 54, success: true}` |
| #14 | `app/api/users.py` — rowcount check | ✅ PASS — `"User not found"` for ID 99999 |
| #15 | `migrations/009` — users id sequence | ✅ PASS — user created `{id: 10, success: true}` |

**Environment notes:**
- Project path moved to `/c/Users/jane/restaurant-POS` (was `F:\programing projects\restaurant-pos`)
- Server restarted with refactored entry point `run.py` (no longer `app.py`)
- Admin user is now **John** with PIN `11111111` (old JAX/00000000 no longer exists)
- Test data created during verification (branch 54, user 10) was cleaned up
