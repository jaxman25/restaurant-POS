# Restaurant POS — Proposed Bug Fixes

**Created:** August 31, 2026
**For:** BUG #1 (Critical) and BUG #2 (Medium)

---

## Fix #1A — Windows strftime (Critical)

**File:** `app.py`, line 6744

**Current code:**
```python
date_str = datetime.now().strftime('%-m/%-d/%Y')
```

**Fixed code:**
```python
date_str = datetime.now().strftime('%m/%d/%Y')
```

**Why:** `%m/%d/%Y` works on all platforms (Windows, Linux, macOS). The only difference is it zero-pads single-digit months/days (e.g., `08/31/2026` vs `8/31/2026`). Both formats are valid for date parsing.

---

## Fix #1B — Partial commit on order failure (Critical)

**File:** `app.py`, lines 6488-6500

**Current code:**
```python
try:
    result = _process_order_transaction(request.json, idempotency_key, conn)
    
    if result.get('success'):
        idempotency_store.set(
            idempotency_key,
            result['order_internal_id'],
            result['order_id'],
            session.get('user_id'),
            session.get('branch_id')
        )
    
    conn.commit()
    return jsonify(result)
    
except Exception as e:
    conn.rollback()
    logger.error(f"Order processing error: {e}")
    return jsonify({'success': False, 'error': str(e)}), 500
```

**Fixed code:**
```python
try:
    result = _process_order_transaction(request.json, idempotency_key, conn)
    
    if result.get('success'):
        idempotency_store.set(
            idempotency_key,
            result['order_internal_id'],
            result['order_id'],
            session.get('user_id'),
            session.get('branch_id')
        )
        conn.commit()
    else:
        conn.rollback()
    
    return jsonify(result)
    
except Exception as e:
    conn.rollback()
    logger.error(f"Order processing error: {e}")
    return jsonify({'success': False, 'error': str(e)}), 500
```

**Why:** The original code commits the transaction even when order processing fails. This creates orphaned kitchen orders with no corresponding sales record. The fix only commits on success and rolls back on failure.

---

## Fix #2 — Tip tax calculation (Medium)

**File:** `static/js/dashboard.js`, `addTip()` function, line ~14875

**Current code:**
```javascript
const taxKES = discountedSubtotalKES * (taxRate / 100);
```

**Fixed code:**
```javascript
const vatFraction = taxRate / (100 + taxRate);
const taxKES = discountedSubtotalKES * vatFraction;
```

**Also applies to `applyCustomTip()` function, line ~14893:**

**Current code:**
```javascript
const taxKES = discountedSubtotalKES * (taxRate / 100);
```

**Fixed code:**
```javascript
const vatFraction = taxRate / (100 + taxRate);
const taxKES = discountedSubtotalKES * vatFraction;
```

**Why:** Kenya prices are VAT-inclusive. To extract VAT from an inclusive price, use `rate / (100 + rate)`. The formula `rate / 100` treats the price as exclusive, adding VAT on top of an already-tax-inclusive amount.

---

## Testing After Fixes

### Fix #1A Verification
```bash
# After applying fix, repeat order creation test:
curl -s -b cookies.txt \
  -X POST http://localhost:5001/api/orders \
  -H "Content-Type: application/json" \
  -d '{"table":"takeout","items":[{"id":1,"name":"Ugali","price":100,"category":"Mains"}],"subtotal":100,"total":100,"paymentMethod":"cash"}'

# Expected: {"success": true, "order_id": ...}
# Verify: SELECT COUNT(*) FROM daily_sales; -- should increase
```

### Fix #1B Verification
```bash
# After applying fix, verify no orphaned kitchen orders:
# 1. Place an order (should succeed)
# 2. Check: kitchen_orders and daily_sales counts should both increase
# 3. Simulate a failure (e.g., invalid item) and verify rollback:
#    - kitchen_orders count should NOT increase
```

### Fix #2 Verification
```javascript
// After applying fix, in browser console:
// 1. Add items totaling 100 KES
// 2. Click 10% tip
// 3. Expected total: 110.00 (was 126.00 before fix)
```

---

## Bugs Found and Fixed During Verification (December 2026)

### 1. schema.sql trigger defined before its function

**File:** `schema.sql`

**Symptom:** a strict load of `schema.sql` aborted with
`function update_updated_at_column() does not exist`.

**Root cause:** `trigger_update_mpesa_config_updated_at` referred to
`update_updated_at_column()`, but the function was defined later in the file.

**Fix:** moved `CREATE OR REPLACE FUNCTION update_updated_at_column()` above the
first trigger that calls it, next to the M-Pesa tables.

**Verified:** `schema.sql` loads cleanly on a fresh volume.

---

### 2. schema.sql activation_codes table with MySQL syntax

**File:** `schema.sql`

**Symptom:** the PostgreSQL schema load aborted and `activation_codes` was
never created.

**Root cause:** `activation_codes` used MySQL-style inline `INDEX name (col)`
lines inside `CREATE TABLE`, which PostgreSQL does not accept. The table was not
used by the app.

**Fix:** removed the unreferenced `activation_codes` table from `schema.sql`.

**Verified:** the schema loads cleanly on a fresh volume.

---

### 3. Gunicorn 26 removed the eventlet worker

**File:** `Dockerfile`, `requirements.txt`

**Symptom:** the app container failed to boot after installing the latest
Gunicorn.

**Root cause:** Gunicorn 26 removed the eventlet worker, so `-k eventlet`
failed at startup.

**Fix:** pinned `gunicorn==23.0.0` in `requirements.txt`.

**Verified:** the image builds and the container starts and serves requests.

---

### 4. Socket.IO emits missed tills on other workers

**File:** `app/factory.py`

**Symptom:** with `-w 4`, Socket.IO emits from one worker never reached
browsers connected to another worker. Kitchen and order updates were missed on
some tills.

**Root cause:** `socketio.init_app` passed no `message_queue`, so each worker
kept its own client list and emits stayed inside the worker that sent them.

**Fix:** the app now runs `-w 1`. For multi-worker scaling, `message_queue` is
passed only when `REDIS_URL` is a non-empty string, and the README documents the
Redis path.

**Verified:** Docker container runs with one worker and real-time updates
reach the browser.

---

### 5. Menu Manager double-render

**Files:** `static/js/features/09-settings.js`,
`static/js/features/12-sales.js`

**Symptom:** `tests/browser/menu_manager_empty.js` reported 6 rows for 3 API
items in the Menu Management list.

**Root cause:** the row count did not match the API count because each row and
its delete button both carried `data-item-id`, and the check counts
`[data-item-id]` elements. The list was not rendered twice.

**Fix:** delete buttons now use `data-delete-item-id`; the row keeps
`data-item-id`. The click handler and delete lookup read the new attribute.

**Verified:** `menu_manager_empty.js` passes and the row count matches the API
count.

---

### 6. Setup `ON CONFLICT (id)` did not match the primary key

**File:** `app/api/setup.py`

**Symptom:** `POST /api/setup/init` returned 500 with
`there is no unique or exclusion constraint matching the ON CONFLICT specification`.

**Root cause:** migration 005 made `branch_id` the primary key of
`restaurant_info`, but setup used `ON CONFLICT (id)`. No unique constraint
exists on `id` after that migration.

**Fix:** the setup insert no longer sets `id` explicitly and uses
`ON CONFLICT (branch_id) DO UPDATE`.

**Verified:** checked against the live database in a rolled-back transaction,
and setup completes without a 500.

---

### 7. Recipe quantity could not be edited

**Files:** `app/api/menu.py`, `static/js/features/12-sales.js`

**Symptom:** Manage Recipe offered only Add and Remove. A wrong quantity meant
removing the ingredient and adding it again.

**Root cause:** no edit UI and no update route existed for an existing recipe
line.

**Fix:** added `PUT /api/recipe-ingredients/<int:ingredient_id>` with
permission check (`menu.manage_recipes`), branch scoping, and a positive finite
number check. The recipe modal now shows a per-row quantity input and Save
button. Added 4 tests in `tests/test_recipe_ingredients.py`.

**Verified:** the 4 new DB-gated tests pass, related unit tests pass, the URL map
snapshot includes the new route, and the edit was checked through the API on
the live database (0.15 kg Maize Flour persisted).

---

### 8. Manage Recipe modal rendered behind Menu Management

**Files:** `static/js/core/01-base.js`,
`static/js/features/12-sales.js`

**Symptom:** opening Manage Recipe from Menu Management showed the dialog
behind its parent modal, so the user could not see or use it.

**Root cause:** `manageRecipe` appended the dialog directly to the DOM without
goining the modal stack, so its z-index stayed below the parent. The modal
manager also did not move focus into newly opened or raised dialogs.

**Fix:** `manageRecipe` now opens through `ModalManager` (`open` /
`bringToFront` / focus). `ModalManager` now tracks dynamically added modals and
focuses `.modal-content` on open, raise and auto-track. No z-index is
hardcoded.

**Verified:** `tests/browser/modal_stack.js` covers the Menu Management →
Manage Recipe pair and focus, passes all 10 pairs, and a live headless Chrome
check confirmed the z-index order, focus, and save persistence.

---

### 9. Browser checks failed in the full run but passed alone

**Files:** `tests/browser/login_lockout.js`,
`tests/browser/a11y_audit.js`, `tests/browser/sidebar_empty_state.js`

**Symptom:** running `tests/browser/run_all.js` failed checks at
"login screen is shown at boot", "dashboard never laid out" and
"Uncaught" exceptions, while each check passed when run alone.

**Root cause:** fixed sleeps were too short for the single-worker app when a
boot request was still in flight. The next check started before the page was
ready.

**Fix:** replaced fixed sleeps with condition polling: the login screen and
`login()` function, dashboard layout, sidebar/nav and collapsed state, and
lockout notices are polled up to 45 s. The dashboard is re-shown during the
layout poll so a boot tick cannot hide it again. No assertion was weakened.

**Verified:** each of the three checks passed individually, and the full
`tests/browser/run_all.js` run passed all 7 browser checks (exit 0).

---

### 10. Config drift between `.env` and Compose

**File:** `.env`, `.env.example`, `docker-compose.yml`

**Symptom:** host-run tests and tools could not connect to the Docker
database.

**Root cause:** `.env` had `DB_PASSWORD=1234` while `POSTGRES_PASSWORD` held a
different value, and `.env` had a stale `DATABASE_URL` that nothing reads.

**Fix:** aligned `DB_PASSWORD` to `POSTGRES_PASSWORD`, deleted the dead
`DATABASE_URL` from `.env`, and documented that host tests connect to the
Docker database on port 5433.

**Verified:** host unit tests connect to the Docker database on port 5433 and
pass.

---

### 11. M-Pesa STK Push returned 500 on every request

**Files:** `app/services/mpesa.py`, `app/api/mpesa.py`

**Symptom:** every STK Push ended with a 500. The log showed
`POST /mpesa/stkpush/v1/processrequest` returning 500 several times, then
`Max retries exceeded ... ResponseError('too many 500 error responses')`.
The access token request (`GET /oauth/v1/generate`) returned 200 every time.

**Root cause:** three problems in the saved M-Pesa settings and the request:

1. The sandbox shortcode was `174679`. The documented sandbox Lipa na M-Pesa
   shortcode is `174379`, so the shortcode and passkey did not match.
2. The 14-digit STK timestamp used `datetime.now()` while the container runs
   in UTC. Safaricom expects East Africa Time (UTC+3).
3. The saved callback URL was a placeholder (`https://example.com/mpesa/callback`).

**Fix:**

- Added `mpesa_timestamp(now=None)` in `app/services/mpesa.py`. It builds the
  14-digit timestamp in East Africa Time (`UTC+3`). STK Push now uses it.
- Added `transaction_description(business_name)`. An empty `business_name`
  now falls back to `Restaurant POS` instead of producing
  `Payment for `.
- The sandbox shortcode was changed from `174679` to `174379` in the branch
  M-Pesa settings.
- STK errors are now sanitized in `app/api/mpesa.py`. The cashier sees
  `Payment request failed. Please check M-Pesa settings or try again.` while
  the technical detail goes to the server log.
- Added 2 tests in `tests/test_mpesa_phase8.py` for the EAT timestamp and the
  empty `business_name` fallback.

**Verified:** STK Push initiation now works end-to-end against the Safaricom
sandbox: token 200, `POST /mpesa/stkpush/v1/processrequest` 200, `ResponseCode`
0, phone prompt received, and the transaction recorded as pending
(e.g. `ws_CO_...`).

**Not verified live:** callback settlement. Safaricom can only call a public
HTTPS callback URL, and the active config still has the placeholder
`https://example.com/mpesa/callback`. Callback handling, underpayment and
replay are covered by unit tests in `tests/test_mpesa_phase8.py`. Use a tunnel
or deploy to a VPS with a real HTTPS callback URL to complete the flow live.

---

### 12. Auto-complete closed tickets that were still cooking

**Files:** `app/kitchen_routing.py`, `app/api/kitchen.py`, `app/api/orders.py`,
`static/js/features/10-pos-inventory.js`

**Symptom:** with more than one kitchen station, the 5-minute auto-complete
timer took the ticket's `ready` status as proof that every station had
finished, so a ticket could close while the grill was still cooking. The timer
also changed only the browser's copy and never told the API.

**Root cause:** the ticket carried a single status. There was no per-station
state to ask, and the timer never persisted its result.

**Fix:** each line carries `station_code`, and the ticket stores a
`station_status` map keyed by station code. The API derives the ticket status
from the groups (all done = `completed`, all ready = `ready`, any started =
`preparing`). The timer completes the ticket only when every group is ready,
and it now sends the completion to the API. The delay can be shortened on
localhost with `?kds_auto_complete_ms=` for the browser check; other hosts keep
5 minutes.

**Verified:** `tests/test_order_station_routing_phase5.py` and
`tests/browser/kds_timer.js` (open while one group prepares, completed when
every group is ready, API answers `completed`).

---

### 13. Duplicate load-order prefix 18

**Files:** `static/js/features/19-kitchen-stations-ui.js`,
`templates/dashboard.html`

**Symptom:** the new kitchen stations script first used the prefix `18` and
collided with the core boot script `core/18-boot.js`. The asset guard rejects
duplicate numeric prefixes, and the script order would have been ambiguous.

**Fix:** renamed the feature file to `19-kitchen-stations-ui.js` so it loads
after `core/18-boot.js`, and added it to the shell in that order.

**Verified:** `tests/test_assets.py` and
`tests/browser/kitchen_stations.js`.

---

### 14. Station delete guard keyed by id instead of code

**Files:** `app/api/kitchen_stations.py`

**Risk:** a guard that matched the station's serial id would miss the tickets
that name the station by code, and a station deleted and re-created with the
same code would no longer be blocked by its open tickets.

**Fix:** the guard matches `items[].station_code` and the `station_status` key
by the station code, never by id. Step 2 set this contract and Step 5 keeps it
on both sides.

**Verified:** `test_open_ticket_blocks_station_delete_until_it_is_closed` in
`tests/test_order_station_routing_phase5.py`.

---

### 15. Old tickets vanished from a station view

**Files:** `app/kitchen_routing.py`, `app/api/kitchen.py`

**Risk:** tickets created before kitchen stations stored an empty
`station_status` and no station on their lines, so a station filter would hide
them.

**Fix:** the kitchen feed fills the branch default station at read time for old
tickets. The stored value stays `{}`; the default station's status is the
ticket's own status. Old tickets are never hidden.

**Verified:** `test_old_ticket_without_station_falls_back_to_default` in
`tests/test_order_station_routing_phase5.py`.

---

### 16. Combo dishes (bundles) shipped in steps

**Files:** `migrations/014_add_menu_item_components.sql`, `schema.sql`,
`app/api/menu.py`, `app/api/orders.py`, `static/js/features/09-settings.js`,
`static/js/features/10-pos-inventory.js`,
`static/js/features/12-sales.js`,
`static/js/features/14-analytics-permissions.js`,
`static/js/features/19-kitchen-stations-ui.js`,
`templates/partials/modals/menu-catalog.html`,
`templates/partials/dashboard-main.html`

**Risk:** combos needed one menu tile and one sale at one price, but the kitchen
needs the parts cooked at their own stations, stock must come off the component
recipes, and reports need a breakdown without inventing per-part revenue.

**Fix:** shipped the `menu_item_components` table (migration 014), the manager
API for a combo's parts, the combo builder in Menu Management, the combo tile
and one cart line in the till, kitchen line expansion with station grouping,
an editable combo price and a Combos filter, and the Combo Components table in
Reports and every export. Deferred: build-your-own combos, combo discounts,
per-size components, nested combos.

**Verified:** `tests/test_combo_components_phase14.py`,
`tests/test_combo_components_api.py`, `tests/test_combo_order_phase3.py`, and
browser checks `combos_kitchen.js`, `combos_manager.js`, `combos_pos.js`,
`reports_combo_components.js`.

---

### 17. Brand logo wiring and stale logo files

**Files:** `README.md`, `docs/assets/images/`,
`static/restaurant-pos-square-symbol.png`, `static/css/01-base-pos.css`,
`static/css/03-feedback-responsive.css`, `static/css/05-breakpoints.css`,
`static/js/features/07-setup-auth.js`, `static/js/features/09-settings.js`,
`templates/dashboard.html`, `templates/partials/login.html`,
`templates/partials/startup.html`,
`templates/partials/modals/restaurant-settings.html`

**Symptom:** different surfaces showed different logos (old `logo.png` versus
the square symbol), and the README intro image was out of date.

**Fix:** one square symbol now drives the rail brand, favicon, notifications,
login, startup and restaurant-settings surfaces, and the README intro artwork.
The old `logo.png` files were removed.

**Verified:** `tests/browser/shots_brand_surfaces.js`,
`tests/browser/sidebar_collapsed.js`, and the README image path resolves.

---

### 18. New menu items were not routed by category

**Files:** `migrations/015_add_kitchen_station_category_rules.sql`,
`app/kitchen_routing.py`, `app/api/menu.py`, `app/api/orders.py`,
`app/api/kitchen_stations.py`,
`static/js/features/19-kitchen-stations-ui.js`,
`templates/partials/modals/kitchen-stations.html`,
`templates/partials/modals/menu-catalog.html`

**Symptom:** a manager had to route every new menu item to a station by hand,
so drinks and other category-wide routes were easy to miss.

**Fix:** added the `kitchen_station_category_rules` table (migration 015), the
list-and-replace rules API, and the routing helper. Precedence is explicit item
mapping → category rule → branch default. The Kitchen Stations modal has a
category routing section; Menu Management shows where an item's station comes
from. The URL map snapshot gained the new routes.

**Verified:** `tests/test_category_routing_phase15.py`,
`tests/browser/category_routing.js`, `tests/browser/menu_station_mapping.js`.

---

### 19. Print checks left the fallback and station printers changed

**Files:** `tests/browser/kitchen_print.js`,
`tests/browser/shots_b1_printer_routing.js`

**Symptom:** after the print browser checks ran, the branch `fallback_printer`
and station printer fields could stay changed in the dev database, which
affected later checks and screenshots.

**Fix:** both scripts now check every PUT response, restore all station printer
fields and the fallback printer in a `finally` block, read the values back to
verify the restore, retry once, and report any failure.

**Verified:** both scripts pass and the dev branch settings and station printer
fields are back to their original values after a run.

---

### 20. Browser checks failed under load because of fixed sleeps

**Files:** `tests/browser/dashboard_metrics.js`, `dining_options.js`,
`kitchen_print.js`, `menu_manager_empty.js`, `modal_stack.js`,
`pos_cart_layout.js`, `receipt_totals.js`, `reports_empty_row.js`,
`reports_export.js`, `reports_pagination.js`, `run_all.js`,
`sidebar_empty_state.js`

**Symptom:** checks passed alone but timed out during a full
`run_all.js` pass. The app runs one worker, so a slow request delayed the next
step past a fixed sleep.

**Root cause:** fixed `sleep()` calls assumed the page or request finished
within a set time.

**Fix:** replaced fixed delays with condition polling up to a timeout in the
affected checks. No assertion was weakened.

**Verified:** the full browser run passes all checks. The single-worker ceiling
still causes an occasional load-timing flake.

---

### 21. Customer receipt can show the kitchen station

**Files:** `app/api/orders.py`, `app/api/restaurant.py`,
`static/js/core/04-i18n.js`, `static/js/features/09-settings.js`,
`static/js/features/10-pos-inventory.js`,
`static/js/features/11-customers-payments.js`,
`static/js/features/16-tax-offline.js`,
`templates/partials/modals/restaurant-settings.html`

**Requirement:** a manager with several stations wants the customer receipt to
name the station that prepared each item, so a wrong item can be traced. A
single-station branch must keep the same receipt as before.

**Fix:** added the per-branch setting `show_station_on_receipt` (default off),
with a checkbox in Restaurant Settings. When it is on and a line has a
`station_name`, `printReceipt` adds a muted station label under the item name;
when it is off (or the order predates stations) the receipt is unchanged.

**Verified:** `tests/test_config_phase5.py`,
`tests/browser/receipt_station_setting.js`, and
`tests/browser/receipt_totals.js`.

---

### 22. PINs stored with fast SHA-256 instead of a slow salted hash

**Files:** `app/security.py`, `app/api/auth.py`, `app/api/users.py`,
`migrations/019_widen_pin_hash.sql`, `schema.sql`, `tools/check_pins.py`,
`tests/test_pin_hashing_phase19.py`, `tests/test_config_phase5.py`

**Symptom:** PINs were stored as a fixed-salt SHA-256 hex digest. SHA-256 is a
fast hash and the salt was the same for every user, so a stolen database made
6–8 digit PINs cheap to test offline.

**Fix:** `hash_pin()` now returns a per-hash salted bcrypt hash at cost 12
(`bcrypt==4.1.2` was already pinned). New helpers `verify_pin()`,
`pin_needs_rehash()` and `pin_hash_in_use()` live in `app/security.py` and are
the only PIN check/write path. Login verifies against every active user's
stored hash; a legacy SHA-256 hash still verifies and is replaced with bcrypt
on the next successful login (no forced reset). Change-pin, reset-pin, admin
user create/update and the setup wizard all write the bcrypt format. Duplicate
PIN checks now verify candidates through the helper because salted hashes
cannot be compared in SQL. The failed-login warning no longer logs the first
two PIN digits. Migration 019 widens `users.pin_hash` to `VARCHAR(255)` and
leaves existing rows unchanged. The rate limiter, lockout and login response
shape are unchanged; route count stays 104.

**Verified:** `tests/test_pin_hashing_phase19.py` (helpers, migration, login
upgrade, change-pin, reset-pin, admin create/update, setup wizard),
`tests/test_auth_phase1.py`, and the browser suite (29/29). After migration
019 the admin row changed from a 64-char SHA-256 hex to a 60-char `$2b$12$`
hash on the first real-PIN login.

---

**Document Version:** 1.6
**Last Updated:** December 31, 2026
