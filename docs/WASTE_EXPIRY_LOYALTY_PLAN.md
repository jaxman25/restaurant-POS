# Waste management, expiry management and loyalty completion — design and implementation plan

Status: **approved** — the ten open questions are answered in §9. Loyalty
step 1 (migration 020, `app/loyalty.py`, helper and migration tests) and step 2
(the order transaction uses the helper, validates redemption, earns after
discounts, fixes the redeem+earn bug; unit tests and the client preview
mirror) shipped. The other steps are not built yet. No schema, routes, UI or
tests exist for waste and expiry.

Facts at plan time:

- Migrations run `001`–`019`; the next migration is **020**
  (`migrations/019_widen_pin_hash.sql` is the last one).
- The route count is pinned at **104** in `tests/test_url_map.py:47`, with the
  snapshot in `tests/url_map_snapshot.txt`.
- The patterns to copy are `docs/MENU_VARIANTS_PLAN.md` and
  `docs/COMBO_DISHES_PLAN.md`: one new table, a replace-style route, a manager
  dialog, a browser check, and a "where the code contradicts the plan" section.

---

## 1. Priority and sequencing (recommendation)

| Order | Feature | Migration | New routes | Why this position |
| --- | --- | --- | --- | --- |
| 1 | **Loyalty completion** | 020 | +4, −1 removed = **+3** | It is half-built, it is wrong in the money path today (a customer loses earned points on a redeem sale), and it affects customers directly. Small schema. |
| 2 | **Waste management** | 021 | **+2** | Small and self-contained. It reuses `inventory_transactions`, whose type check already allows `waste`. Expiry (feature 3) reuses the waste route for "Record Expired". |
| 3 | **Expiry management** | 022 | **+1** | Biggest and riskiest. Batch tracking touches receiving, the order deduction (the money path) and availability. Build it after waste exists. |

Route count over the three features: **104 → 110** (details in §7).

Every feature follows the same rules already used by this project:

- One writer path per piece of state. The server owns money and stock.
- Branch scoping on every read and write (`branch_id` from the session).
- A migration file **and** the same change in `schema.sql` (fresh installs), and
  a down section in the migration.
- `tests/test_url_map.py:47` and `tests/url_map_snapshot.txt` change in the same
  commit as a route.
- Shared modal system, existing CSS tokens, **no new colours**.
- New text keys in `static/js/core/04-i18n.js` for **en, sw and fr**
  (`tests/browser/a11y_audit.js` fails on a missing key).
- No new permission name unless no existing one fits. One is not needed here
  (§7).

---

## 2. What exists today (facts this plan builds on)

### 2.1 Inventory and waste

| Fact | Where |
| --- | --- |
| `inventory_items(id, name, stock DECIMAL(10,2), unit, reorder, cost DECIMAL(10,2), status, category, branch_id)`. `stock` is one number per item. | `schema.sql:234-249` |
| A trigger sets `status` to `out` / `low` / `ok` from `stock` and `reorder` on every insert or update of `stock`. | `schema.sql:859-877` |
| `inventory_transactions(id VARCHAR(50), item_id, item_name, quantity DECIMAL(10,2), type, order_id, timestamp VARCHAR(50), staff, unit, cost_per_unit DECIMAL(10,2), notes TEXT, branch_id, created_at)`. | `schema.sql:268-282` |
| The type check **already allows `waste`**: `CHECK (type IN ('received', 'sold', 'adjusted', 'waste'))`. | `schema.sql:273` |
| There is **no** `waste_reason` column and no reason anywhere. `notes` is free text. | `schema.sql:268-282` |
| Only two code paths write movements: receive (`type='received'`, positive quantity) and order deduction (`type='sold'`, positive quantity, `order_id` = the `kitchen_orders.id` internal id). | `app/api/inventory.py:222`; `app/api/orders.py:849-867` |
| The `adjusted` type is allowed by the schema but **no code writes it**. | grep: no `type='adjusted'` insert |
| Receive (`POST /api/inventory/<id>/receive`, `inventory.receive`) locks the item, adds the quantity with an optimistic `WHERE id=%s AND stock=%s`, and writes the movement with the session branch. It does **not** filter the item select on the session branch. | `app/api/inventory.py:154-260`, select at `:183-184` |
| There is no waste route and no stock adjustment route. | `tests/url_map_snapshot.txt` (`inventory` routes) |
| The item delete route deletes the item's `inventory_transactions` rows first, then the item. | `app/api/inventory.py:371` |
| Permissions: `inventory.adjust` exists ("Adjust stock levels") and **no route uses it**. `inventory.receive`, `inventory.delete`, `inventory.view_transactions`, `inventory.view` exist and are used. | `app/permissions.py:41`; grep |
| Inventory report totals only `received` and `sold` transactions and returns the raw transactions. | `app/api/reports.py:84-170` |
| Financial report COGS = `SUM(quantity * cost_per_unit)` where `type='sold'` only. | `app/api/reports.py:386-397` |
| Inventory table rows have two actions: Receive and Delete. | `static/js/features/10-pos-inventory.js:775-787` |
| Receive modal has item select and quantity only. | `templates/partials/modals/inventory.html:53-84` |
| The transactions table shows `trans.type` as text with a generic badge for unknown types. | `static/js/features/10-pos-inventory.js:1645-1665` |

### 2.2 Expiry

- Nothing exists: no `expiry`, no `batch` column or table anywhere in `app/` or
  the schema.
- Receive accepts `quantity` only (`app/api/inventory.py:158`).
- Stock availability for a sale is `inventory_items.stock`
  (`app/api/orders.py:805-830`). The sale refuses when stock is too low
  (`app/api/orders.py:824-828`).
- The POS menu tile has **no stock check**. Two name-matching helpers only raise
  a warning toast. Availability is enforced at payment. | 
  `static/js/features/10-pos-inventory.js:1549-1578`, `:2092-2120`
- `GET /api/inventory/available-for-recipe` returns every inventory item of the
  branch with its stock, no filter. | `app/api/inventory.py:421-447`
- Dashboard low-stock alerts use `inventoryItems` where `stock <= 0` or
  `stock <= reorder`. | `static/js/features/10-pos-inventory.js:1962-2085`
- Branch settings live in `branches.settings` JSONB and already hold
  `fallback_printer` and `show_station_on_receipt`. The restaurant route reads
  and writes `show_station_on_receipt` (`app/api/restaurant.py:33`, `:129`,
  `:195-201`). That is the pattern for a branch-level expiry warning setting.

### 2.3 Loyalty and customers

| Fact | Where |
| --- | --- |
| `daily_sales` already stores `loyalty_discount`, `points_earned`, `points_redeemed`, `customer_id`, `customer_name`. No new column is needed for order history. | `schema.sql:345-368` |
| `customers(id, name, phone, email, birthday, loyalty_points INTEGER, total_spent DECIMAL(10,2), visit_count INTEGER, branch_id, ...)`. | `schema.sql:287-300` |
| 360 tables exist: `customer_preferences`, `customer_communications`, `customer_feedback`, `customer_visit_notes`, `customer_segments`, `customer_segment_members`, `customer_churn_risk`. | `schema.sql:442-533` |
| There is **no loyalty ledger table**. The balance is the single `customers.loyalty_points` counter. | `schema.sql:293` |
| Earning rule: `points_earned = max(0, int(taxable_amount // 100))`, where `taxable_amount = subtotal - VAT`. That is 1 point per KSh 100 of food value before any discount, for every payment method (cash, M-Pesa, card). | `app/api/orders.py:445-447`, `:476` |
| Combos earn as one line at the combo price; components are not counted. Variants earn on the variant price. | `app/api/orders.py:476` (uses `taxable_amount` from the validated lines only) |
| Tier discount: 5% at `points >= 500`, 10% at `points >= 1000`, applied to `taxable_amount`. Computed from the **current points balance**. | Server `app/api/orders.py:472-473`; client `static/js/features/10-pos-inventory.js:496-508` |
| The "Loyalty Benefits" panel shows Bronze 0–499 (no discount), Silver 500–999 (5%), Gold 1000+ (10%). It matches the code, so the discount is **implemented, not display-only**. It is the threshold basis that is wrong (see 2.4). | `templates/partials/modals/customers.html:314-327`; `static/js/core/04-i18n.js:80-82` |
| Points redemption inside a sale: server reads `customer.pointsUsed` from the request, discount = `points_used * 0.5`, checks only `points_used <= points`, then computes `max(0, after_loyalty - points_discount)`. | `app/api/orders.py:479-484`, `:503` |
| Client sends the raw value of `#points-to-redeem-input`; no rounding to 100 and no cap to the bill. The helper that does round and cap is not used by the order builder. | `static/js/features/16-tax-offline.js:476-486`; helper at `static/js/features/14-analytics-permissions.js:34-77` |
| **Bug:** after a sale, if `points_used > 0` the server update subtracts `points_used` **and does not add `points_earned`**. | `app/api/orders.py:707-727` (redeem branch `:707-715`) |
| The active checkout builder is `window.completePayment` in `static/js/features/16-tax-offline.js:413-414`, which overrides the older one in `11-customers-payments.js:1519`. It does **not** write the customer after the sale. The older (overridden) builder still PUTs absolute `loyaltyPoints`, `totalSpent`, `visitCount`. | `static/js/features/11-customers-payments.js:1670-1690` |
| `PUT /api/customers/<id>` accepts `loyalty_points`, `total_spent`, `visit_count` from the request under `customers.edit`. The customer form also sends `loyaltyPoints`. | `app/api/customers.py:135-144`; `static/js/features/11-customers-payments.js:436` |
| `POST /api/customers/<id>/redeem-points`: minimum 100 points, rounds down to a multiple of 100, 100 points = KSh 50, requires `customers.edit`, does **not** scope the customer to the session branch, writes no record, is **not tied to a sale**, and **no JavaScript calls it**. | `app/api/customers.py:233-300`, select at `:261` |
| Tier is also computed in SQL from `loyalty_points` in two more places: analytics and the customer report. | `app/api/customers.py:332-335`; `app/api/reports.py:203-208` |
| `customer_preferences` has a GET route only, so the 360 Preferences tab is always read-only and empty. | `app/api/customers.py:536-566` |
| `customer_communications` has a GET route only and no writer anywhere, so it is always empty. | `app/api/customers.py:792-813` |
| `customer_churn_risk` has a GET route only and no writer; it returns `None` for every customer. | `app/api/customers.py:828-850` |
| Customer 360 has six read-only tabs (Overview, Purchase History, Preferences, Feedback, Staff Notes, CLV Analytics). Notes and feedback have separate add dialogs. | `static/js/features/15-customer360-ui.js:669-688` |
| Customer report returns `period_purchases: []` always (a stub). | `app/api/reports.py:254` |
| `customers.manage_points` exists ("Adjust loyalty points") and **no route uses it**. | `app/permissions.py:102`; grep |
| Revenue, CLV and churn use `total_spent` / `visit_count`, which the order route updates in the same transaction. | `app/api/orders.py:706-727`; `app/api/customers.py:327-360` |
| Reports page has six report types (sales, inventory, customers, staff, financial, kitchen_stations) with a filter bar, summary cards, charts, a paginated table and exports. | `templates/partials/dashboard-main.html:447-455`; `static/js/features/05-hardware-reports.js` |

### 2.4 Where the current code contradicts or constrains this plan

Call these out in review. Each is a decision, not an accident.

1. **The loyalty discount already works, but it drops when points are spent.**
   Tier is read from the current balance (`app/api/orders.py:472`,
   `app/api/customers.py:332`, `app/api/reports.py:205`,
   `static/js/features/10-pos-inventory.js:496-508`). A Gold customer who
   redeems 1000 points becomes Bronze at the next sale. The plan bases tier on
   lifetime earned points (§3.2).
2. **Redeeming points makes the customer lose earned points.**
   `app/api/orders.py:707-715` subtracts `points_used` and ignores
   `points_earned`. The active checkout does not correct it afterwards
   (`static/js/features/16-tax-offline.js:570-640`). This is a real money bug
   today, independent of this plan.
3. **Two redemption paths.** The till redeems inside `POST /api/orders`
   (`app/api/orders.py:479-484`). `POST /api/customers/<id>/redeem-points`
   (`app/api/customers.py:233-300`) deducts points with no sale and no branch
   scope, and no client calls it. Two paths can double-spend points. The plan
   removes the second route (§3.5).
4. **The browser can write points directly.** `PUT /api/customers/<id>` accepts
   `loyalty_points`, `total_spent`, `visit_count` (`app/api/customers.py:135-144`)
   and the customer form sends `loyaltyPoints`
   (`static/js/features/11-customers-payments.js:436`). The server is not the
   only writer. The plan removes these fields from the PUT.
5. **Over-redemption burns points for nothing.** The server clamps the discount
   with `max(0, after_loyalty - points_discount)`
   (`app/api/orders.py:503`) after it has already accepted the points. The plan
   refuses the order with a clear message instead.
6. **`inventory_transactions.type` allows `waste`, and `adjusted` is unused.**
   The constraint at `schema.sql:273` already has `waste`. Nothing writes it, so
   the waste feature is mostly new code, not new schema.
7. **Waste is not a separate loss today.** Financial COGS sums only
   `type='sold'` (`app/api/reports.py:392`). If waste is added, the current
   COGS number will not include it. The plan keeps COGS unchanged and shows
   waste as a separate loss line (§4.5) so existing report tests keep their
   numbers.
8. **Deleting an inventory item deletes its history.** `app/api/inventory.py:371`
   removes all `inventory_transactions` for the item, so waste and receive rows
   vanish with the item. Accepted limitation; noted in §4.9.
9. **Receive is not branch-scoped.** `app/api/inventory.py:183-184` selects the
   item by id only. The new waste route and the extended receive route must
   scope by the session branch (like delete at `:339`).
10. **Decimal scale mismatch.** `inventory_items.stock` and
    `inventory_transactions.quantity` are `DECIMAL(10,2)` (`schema.sql:237`,
    `:272`), while the code rounds to 3 decimals. New batch quantities must use
    the same `DECIMAL(10,2)` so `stock = SUM(batch quantity)` is exact.
11. **The receipt shows loyalty lines from the client order object.**
    `static/js/features/11-customers-payments.js:2122-2125`, `:2329-2330` read
    `order.discount`, `order.pointsUsed`, `order.customer.pointsEarned`. The
    client computes these for display; the server recomputes the money. Keep
    that rule: the client preview is not the source of truth.
12. **No void or refund path exists in the app.** `pos.void_transaction` is in
    the permission list (`app/permissions.py:17`) but no route voids a sale
    (`tests/url_map_snapshot.txt`). "Redeem survives refunds/voids" is a design
    requirement for a future void route; the ledger in §3.2 is what will make
    it possible. There is nothing to change today.
13. **No environment for expiry.** No batch or expiry data exists. Every unit
    of current stock must get an opening batch in migration 022, or the
    "stock equals sum of batches" rule fails from day one.

---

## 3. Feature 3 — Complete the loyalty program

Goal: one correct points system. Points are earned, spent and adjusted through
one ledger. Tier is stable. Reports reconcile with the points data.

### 3.1 Decisions at a glance

| # | Question | Decision |
| --- | --- | --- |
| 1 | Ledger table or only the `customers.loyalty_points` counter? | **Ledger table `loyalty_transactions`.** It is the audit-safe option. |
| 2 | How is tier decided? | **Lifetime earned points**, a new `customers.lifetime_points` column. Thresholds stay 500 Silver / 1000 Gold. Redeeming does not lower the tier. |
| 3 | Current earn and redeem rates? | Stay: **1 point per KSh 100**, **100 points = KSh 50**. Decide whether to make them configurable later (deferred). |
| 4 | What amount earns points? | Taxable food amount **after** the tier discount and **after** the points discount (what the customer actually pays for food, before VAT and tip). One formula in one module. |
| 5 | What does redemption do? | A discount on the food amount, never a free item. Minimum 100 points, multiples of 100, capped by the balance and by the discounted food amount. Server refuses bad values; it does not clamp silently. |
| 6 | The two redemption paths? | Keep the one inside `POST /api/orders`. **Remove** `POST /api/customers/<id>/redeem-points`. |
| 7 | Manual corrections? | New `POST /api/customers/<id>/points-adjust` under `customers.manage_points`, with a required note, written to the ledger. |
| 8 | Customer 360 gaps? | Add a points statement; make Preferences editable; compute churn risk on read. Communications stay deferred. |
| 9 | Reports? | New **Loyalty** report type and route. Fix the customer report tier to use lifetime points. |
| 10 | Birthday, near-tier and win-back messages? | **Deferred.** No channel exists and `customer_communications` has no writer. |

### 3.2 Data model — migration 020

Options for the ledger:

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **(a) `loyalty_transactions` ledger table** | Every point change has a reason, order, staff and time. Can prove the balance. Reports read issued and redeemed from it. A future void can write a reversal row. | One more table and one extra insert per sale. | **Recommended.** |
| (b) Only the `customers.loyalty_points` counter | Nothing new. | No history, no audit, no reconciliation, `total_spent` writes from the browser cannot be separated from earned points. The bug in §2.4 item 2 already shows why this is not enough. | No. |

Illustrative shape:

```sql
-- migrations/020_add_loyalty_ledger.sql
ALTER TABLE customers ADD COLUMN IF NOT EXISTS lifetime_points INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    points_delta INTEGER NOT NULL,
    reason VARCHAR(20) NOT NULL CHECK (reason IN ('earned', 'redeemed', 'adjustment')),
    order_id BIGINT,                         -- daily_sales.id when the row comes from a sale
    staff VARCHAR(255),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT loyalty_transactions_delta_nonzero CHECK (points_delta <> 0)
);  -- indexes: (customer_id, created_at DESC, id DESC), (branch_id, created_at), (order_id) WHERE order_id IS NOT NULL
```

- `points_delta` is signed: `+` earned or positive adjustment, `−` redeemed.
- `order_id` is a plain `BIGINT`, like `table_occupancy_history.order_id`; it
  stores `daily_sales.id`, which is the sale id the order transaction creates.
- Backfill in the same migration:
  1. `lifetime_points = GREATEST(COALESCE(loyalty_points, 0), 0)` for every
     existing customer.
  2. One `adjustment` row per customer with a non-zero balance, note
     "Opening balance", so `SUM(points_delta)` equals `loyalty_points` from the
     first day.
- **Backfill limitation, stated plainly in the docs and the migration header:**
  historical earned points before this change are not counted toward lifetime;
  tier is based on the balance at migration plus future earned points. A
  customer who redeemed a lot stays at their current tier, not a higher one.
  Example: a customer with 200 points today may have earned 2,000 in the past;
  after migration their lifetime points are 200 (Bronze), not 2,000 (Gold).
- Invariants, checked by tests:
  - `customers.loyalty_points = SUM(loyalty_transactions.points_delta)` for the
    customer.
  - `lifetime_points` only goes up, by `earned` and positive `adjustment` rows.
  - Every write goes through one helper, `apply_points(cur, ...)`, in a new
    module `app/loyalty.py`. That module also holds the constants and the tier
    function. No route writes `loyalty_points` directly after this feature.
- No new column is needed on `daily_sales`: `loyalty_discount`,
  `points_earned`, `points_redeemed` already exist (`schema.sql:363-365`).
- `customer_communications`, `customer_feedback`, `customer_visit_notes` and
  `customer_preferences` do not change.

### 3.3 Earning and tier rules

| Rule | Value |
| --- | --- |
| Earn rate | 1 point per KSh 100. `floor(payable_food / 100)` where `payable_food = taxable_amount − tier_discount − points_discount`, not below 0. |
| Point value | 1 point = KSh 0.50 (100 points = KSh 50). |
| Tier thresholds | Bronze 0–499, Silver 500–999, Gold 1000+, on `lifetime_points`. |
| Tier discount | Bronze 0%, Silver 5%, Gold 10% of `taxable_amount`. Unchanged percentages, unchanged base. |
| Payment method | No difference: cash, M-Pesa, card and split all earn the same. |
| Combos | One line at the combo price. Components do not earn. **Unchanged.** |
| Variants | Earn on the variant price. **Unchanged.** |
| Discounted and discounted-by-points sales | Earn on the food amount actually paid after both discounts. **Policy change** (approved). Today it is before discounts. Document it in the release note and in the README. |
| Void or refund | No void route exists today. The ledger is the place a reversal row will go. |
| Rounding | Whole points, rounded down. Money rounded to 2 decimals before the points formula. |

One function per rule, in `app/loyalty.py`:

- `tier_for(lifetime_points) -> ('bronze'|'silver'|'gold')`
- `tier_discount_rate(lifetime_points) -> Decimal`
- `points_for_amount(payable_food) -> int`
- `redemption_value(points) -> Decimal`
- `max_redeemable_points(balance, after_tier_discount) -> int`

The client mirrors these numbers for the preview only. The server value is the
one written to `daily_sales` and the ledger.

### 3.4 Order transaction changes (the money path)

In `app/api/orders.py` inside the existing order transaction, keeping the rest
of the price rule (the server owns the total):

1. Lock the customer row (already done at `:460-467`) and read
   `loyalty_points`, `lifetime_points`.
2. `tier_rate = tier_discount_rate(lifetime_points)`;
   `loyalty_discount = round(taxable_amount * tier_rate, 2)`.
3. Validate redemption from `customer.pointsUsed`:
   - must be an integer `>= 0`;
   - `0` means no redemption;
   - otherwise it must be a multiple of 100 and at least 100;
   - must be `<= balance`;
   - `points_used * 0.5` must be `<= after_loyalty` (the food amount after the
     tier discount).
   A failure returns `400` with a clear message and the sale does not happen.
   Never clamp.
4. `points_earned = points_for_amount(after_loyalty − points_discount)`.
5. Keep the existing total formula (`after_points + VAT + tip`) and the
   tendered check.
6. Replace the current customer update (`:707-727`) with two calls in the same
   transaction:
   - one `apply_points` for `-points_used` with reason `redeemed`,
   - one `apply_points` for `+points_earned` with reason `earned`.
   Both carry `order_id = daily_sales_id` and the staff name. One UPDATE of
   `total_spent` and `visit_count` stays as it is today.
7. Store the same numbers in `daily_sales` as today (`loyalty_discount`,
   `points_earned`, `points_redeemed`).
8. Optional, additive: include a `loyalty` object in the order response
   (`earned`, `redeemed`, `balance`, `tier`). The cashier's message and the
   receipt can then show the server numbers. This must not change the existing
   response keys or the idempotent replay.

Redeem and earn in one sale now both apply. The bug in §2.4 item 2 is fixed by
construction.

Shipped in step 2: the refusal answers HTTP `400` with `success: false` (the
order is rolled back and no rows are written); the success response carries an
additive `loyalty` object (`earned`, `redeemed`, `balance`, `tier`) only when
the sale has a customer, and an idempotent replay keeps its existing shape.
The policy change (earn after discounts) and the lifetime backfill limitation
are documented in the README section "Loyalty points rules".

### 3.5 Customer routes and permissions

| Route | Change | Permission | Route count |
| --- | --- | --- | --- |
| `GET /api/customers` | Each customer also carries `lifetime_points` and `tier` (derived). | `customers.view` | no change |
| `PUT /api/customers/<id>` | **Stop accepting** `loyalty_points`, `total_spent`, `visit_count`. Keep name, phone, email, birthday. A request that tries to change those three is refused with `400`. | `customers.edit` | no change |
| `POST /api/customers/<id>/redeem-points` | **Remove** (unused by the UI, not tied to a sale, no branch scope). Its only legitimate use is covered by the order path and by the adjust route. | — | **−1** |
| `GET /api/customers/<id>/loyalty` | **New.** Balance, lifetime points, tier, next tier and points needed, and the last 50 ledger rows (date, delta, reason, sale id, staff, notes). | `customers.view` | **+1** |
| `POST /api/customers/<id>/points-adjust` | **New.** Body `{points, notes}`. `points` is a non-zero integer. Resulting balance must not go below zero. Note required. Branch-scoped. Writes an `adjustment` row; a positive value also raises `lifetime_points`. | `customers.manage_points` | **+1** |
| `PUT /api/customers/<id>/preferences` | **New.** Upsert the 360 preferences row (`favorite_items`, `favorite_category`, `dietary_restrictions`, `seating_preference`, `table_preference`, `newsletter_opt_in`, `sms_opt_in`, `special_notes`, `preferred_payment_method`, `language`). Customer must be in the session branch. | `customers.edit` | **+1** |
| `GET /api/customers/<id>/churn-risk` | **Change.** Compute on read from `daily_sales` (last visit, visits in the last 90 days, average gap) and store the result in the existing `customer_churn_risk` row. No new route. Returns `null` only when the customer has no sales. | `customers.view` | no change |
| `GET /api/reports/loyalty` | **New.** See §3.7. | `reports.view_customers` | **+1** |

Loyalty route total: **+4, −1 = net +3**. 104 → 107.

Permissions: no new name. `customers.manage_points` finally gets a route.
`tests/test_permissions.py` `EXPECTED_CATEGORY_KEYS` does not change.

### 3.6 UI

Everything uses the existing modal system, existing buttons and the existing
palette.

**POS payment panel**
- Tier badge and "% off" line come from `lifetimePoints`, so the badge does not
  drop when points are spent (`10-pos-inventory.js:496-521`,
  `11-customers-payments.js:1235-1240`).
- Redemption input keeps the 100-step, minimum 100 and "max" cap. The active
  builder sends the rounded value (`16-tax-offline.js:476-486`). On a `400`,
  show the server message and keep the payment modal open.
- Both checkout builders (`16-tax-offline.js` and the older
  `11-customers-payments.js`) send the same `customer` object. The dead PUT in
  the older builder is removed with the PUT fields.
- Customer form: points become read-only text, not an editable field
  (`customers.html:26-30`).

**Customer 360** (`templates/partials/modals/customers.html`,
`static/js/features/15-customer360-ui.js`)
- Overview tab: a **Points statement** block (balance, lifetime points, tier,
  next tier gap) and the last 10 ledger rows. Full history comes from
  `GET /api/customers/<id>/loyalty`.
- A "Points" action in Customer Management opens a small **Adjust points**
  dialog (`#customer-points-adjust-modal`) when the user holds
  `customers.manage_points`. Fields: delta (+/−), note, current balance. Inline
  validation.
- Preferences tab gains an **Edit** button that opens
  `#customer-preferences-modal` with the fields listed in §3.5 and a Save that
  calls the new PUT.
- Churn block shows the computed risk level, days since last visit and
  recommendations when the route returns a row.

**Customer Management list** shows tier from lifetime points (same pill
classes). Quick stats keep working.

**Reports**
- New option `loyalty` ("Loyalty") in `#report-type`
  (`templates/partials/dashboard-main.html:447-455`).
- Summary cards: points issued, points redeemed, net change, outstanding points
  and their KSh value at risk. Chart: issued vs redeemed per month. Table:
  ledger rows (date, customer, reason, points, sale, staff, notes) and a top
  customers table. Exports use the existing export store so CSV, Excel and PDF
  get the same rows.

### 3.7 Loyalty report and reconciliation

`GET /api/reports/loyalty?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`
(`reports.view_customers`). Date validation copies the kitchen stations report
(`app/api/reports.py:466-486`).

- `summary`: `points_issued` (sum of positive `earned`), `points_redeemed`
  (absolute sum of `redeemed`), `points_adjusted`, `net_change`,
  `outstanding_points` (sum of `customers.loyalty_points` for the branch),
  `outstanding_liability` (`outstanding_points × 0.5` KSh),
  `customers_earning` (distinct customers with an `earned` row in range).
- `by_month`: issued and redeemed per month for the chart.
- `top_customers`: customer, tier, lifetime points, points earned and redeemed
  in range, spend in range.
- `ledger`: the rows in range, newest first.
- Reconciliation rule: for any customer,
  `loyalty_points = SUM(points_delta)`; the report's outstanding points equals
  the sum of balances. The customer report uses `lifetime_points` for tier and
  keeps `total_spent` for CLV. A test compares report totals with SQL sums.
- Fix `GET /api/reports/customers`: tier from `lifetime_points`; include
  `lifetime_points` in each row. `period_purchases: []` stays as is (it is a
  documented stub, not a number that can be wrong).

CLV and churn: CLV reads `total_spent` and `visit_count`, which the order
route maintains in the same transaction. With the browser PUT removed they can
no longer be overwritten by a stale client. This closes the gap between the CLV
numbers and the points data.

### 3.8 Existing tests and checks likely affected

| Test / check | Effect | Action |
| --- | --- | --- |
| `tests/test_customers_phase6.py` | Customer PUT field rules; a test sends `loyaltyPoints` on create (create already ignores it, `:132-143`). | Keep green; add a case that PUT refuses the three counters. |
| `tests/test_sales_phase3.py` | Order totals, discounts, replay. | Keep green; add redeem + earn and bad-redemption cases. |
| `tests/test_pos_flow.py` | Checkout totals. | Keep green. |
| `tests/test_reports_phase7.py` | Financial and customer reports. | Customer report tier source changes; add a loyalty report test. |
| `tests/test_url_map.py:47` + snapshot | Route count and map. | `104 → 107`, snapshot regenerated in the same commit. |
| `tests/test_permissions.py` | Permission snapshot. | Unchanged (no new permission). |
| `tests/browser/receipt_totals.js` | Receipt loyalty lines. | Keep green; add a redeem sale case. |
| `tests/browser/dining_options.js` | Sends `pointsUsed = 0` in a stub. | Keep green. |
| `tests/browser/pos_cart_layout.js` | No loyalty chip above the cart. | Keep green. |
| `tests/browser/modal_stack.js` | Tier pills and stacked modals. | Add the adjust-points and preferences modal pairs. |
| `tests/browser/a11y_audit.js` | Labels and i18n parity. | New inputs and keys must have labels in en/sw/fr. |
| `tests/browser/reports_export.js`, `reports_pagination.js` | Report table and export shape. | Keep green; add the loyalty type. |

New unit tests, `tests/test_loyalty_phase20.py`: migration 020 and backfill;
ledger equals balance; redeem sale applies both earn and redeem; wrong multiple
of 100, over balance, over food amount all refused with 400; tier by lifetime
points survives redemption; order with no customer writes no ledger row; adjust
route needs `customers.manage_points` and a note; branch scoping on every new
route; report totals match SQL.

New browser checks: `loyalty_pos.js` (tier, redeem, payload, server message on
400), `loyalty_statement.js` (statement, adjust dialog, preferences edit),
`reports_loyalty.js`.

### 3.9 Ordered, shippable steps

1. **Ledger and helper.** Migration 020, `schema.sql` twin, backfill,
   `app/loyalty.py`, unit tests for the helper and migration. No behavior change.
2. **Fix the sale path.** Order transaction uses the helper, validates
   redemption, earns after discounts, fixes the redeem+earn bug. Unit tests.
   No UI change needed to ship this.
3. **Close the side doors.** Remove the three counters from the customer PUT,
   remove `/redeem-points`, add `/loyalty` and `/points-adjust`. Route count and
   snapshot. Unit tests.
4. **Tier from lifetime points everywhere.** Server, SQL cases, customer list
   and POS badge. Existing tests stay green.
5. **Customer 360 and dialogs.** Statement block, adjust dialog, preferences
   PUT and dialog, churn computed on read, i18n, modal pairs. Browser checks.
6. **Loyalty report.** Route, report type, table, chart, export block. Browser
   check. Route count to 107.

---

## 4. Feature 1 — Waste management

Goal: a manager records stock that was wasted with a reason and a quantity. The
waste lowers stock, appears as an inventory movement, shows as a cost in
reports, and has its own waste report.

### 4.1 Decisions at a glance

| # | Question | Decision |
| --- | --- | --- |
| 1 | Reuse `inventory_transactions` or a new `waste_records` table? | **Reuse `inventory_transactions`** and add one `waste_reason` column. |
| 2 | Reason list: table or fixed list? | **Fixed list in a CHECK constraint.** Seven values, no manager screen for reasons. |
| 3 | Is a reason required? | **Yes**, for `type='waste'`. Enforced in the schema and the API. |
| 4 | Does "Other" allow free text? | **Yes, in `notes`, and `notes` is then required.** Other reasons may also carry notes. |
| 5 | Can stock go negative? | **No.** A waste quantity greater than stock is refused, same rule as a sale. |
| 6 | Permission? | Reuse **`inventory.adjust`** (exists, unused, "Adjust stock levels"). |
| 7 | Does waste count in COGS? | **No.** It is a separate loss line. COGS stays `type='sold'`, so the existing profit number does not change. |

### 4.2 Data model — migration 021

Options:

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **(a) `inventory_transactions` with `type='waste'` + `waste_reason` column** | One table for all stock movements. History, inventory report and the transactions view already read it. The type check already allows `waste` (`schema.sql:273`). One row per waste event. | `reason` must be added as a column; a waste row and a receive row share columns (`order_id` is null for waste). | **Recommended.** |
| (b) Separate `waste_records` table | Clean columns for reason, batch and cost. | Stock movements then live in two tables; every movement view must union them; the `waste` type in the check stays unused; two rows must be written and kept in sync for one event. | No. |
| (c) Separate `waste_reasons` lookup table | Reasons editable by a manager. | Needs its own CRUD screen, route and permission for a list of seven fixed words. Deferred if a manager ever asks. | No. |

Illustrative shape:

```sql
-- migrations/021_add_waste_reason.sql
ALTER TABLE inventory_transactions
    ADD COLUMN IF NOT EXISTS waste_reason VARCHAR(20);

ALTER TABLE inventory_transactions
    ADD CONSTRAINT inventory_transactions_waste_reason_check
    CHECK (
        (type = 'waste' AND waste_reason IN
            ('spoiled', 'expired', 'dropped', 'burnt', 'staff_meal', 'theft', 'other'))
        OR (type <> 'waste' AND waste_reason IS NULL)
    );

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_waste
    ON inventory_transactions (branch_id, created_at)
    WHERE type = 'waste';
```

- Stored codes are lower case; the labels come from i18n:
  Spoiled, Expired, Dropped, Burnt, Staff meal, Theft, Other.
- No existing row is `type='waste'` (grep: only `received` and `sold` inserts
  exist), so the constraint can be added without cleaning data.
- `quantity` stays positive, like `received` and `sold`. The type says the
  direction. `order_id` is `NULL`. `cost_per_unit` is the item's `cost` at the
  time of the waste (same rule as `received`, `app/api/inventory.py:234`).
  `staff` is the session user, `branch_id` is the session branch, `timestamp`
  uses the existing display format, and `id` uses the existing
  millisecond+item+uuid pattern (`app/api/inventory.py:218`).
- `notes` holds free text. Required when the reason is `other` (API rule).

### 4.3 Deduction rule

`POST /api/inventory/<item_id>/waste` in one transaction:

1. Validate the body: `quantity` finite and `> 0` (rounded to 3 decimals);
   `reason` in the seven codes; `notes` a string (required for `other`);
   `batch_id` optional (expiry, §5).
2. Lock the item row with `SELECT ... FOR UPDATE` **scoped to the session
   branch**. Missing or another branch → `404`.
3. If `quantity > stock`: `400`, "Cannot waste 5 kg of Beef. Only 2 kg in
   stock." No negative stock, no partial waste.
4. `UPDATE inventory_items SET stock = stock - quantity` with the same
   optimistic `WHERE stock = <value read>` guard used by receive. If the row
   was changed in between, return a conflict error; nothing is written.
5. Insert one `inventory_transactions` row: `type='waste'`, positive quantity,
   `waste_reason`, `notes`, `cost_per_unit`, `staff`, `branch_id`, `order_id`
   null (and `batch_id` from §5 when present).
6. Commit. Return `{success, new_stock, waste_cost}` where
   `waste_cost = round(quantity * cost_per_unit, 2)`.

The status trigger recalculates `out` / `low` / `ok` on the stock update, so
the item's status is correct with no extra code.

### 4.4 API and permissions

| Route | Change | Permission | Route count |
| --- | --- | --- | --- |
| `POST /api/inventory/<int:item_id>/waste` | **New.** Body `{quantity, reason, notes?, batch_id?}`. | `inventory.adjust` | **+1** |
| `GET /api/inventory/transactions` | Rows already include all columns (`SELECT *`), so `waste_reason` comes along with no code change. Optional `?type=waste` filter. | `inventory.view_transactions` | no change |
| `GET /api/reports/waste` | **New.** See §4.5. | `reports.view_inventory` | **+1** |
| `POST /api/inventory/<id>/receive` | Add the branch scope to the item select (fix §2.4 item 9) and the optional expiry fields (§5.3). | `inventory.receive` | no change |
| `GET /api/reports/financial` | Add `total_waste_cost` and `operating_profit` to `summary`. Existing keys unchanged. | `reports.view_financial` | no change |
| `GET /api/reports/inventory` | Add `total_waste_cost` to `summary`. | `reports.view_inventory` | no change |

Waste adds **+2** routes. 107 → 109. No new permission name.

### 4.5 Reports and cost basis

Waste cost = `quantity × cost_per_unit` for `type='waste'` rows in the period.
`cost_per_unit` is a snapshot taken at waste time, like the sale cost. A later
price change does not rewrite old waste.

`GET /api/reports/waste?start_date&end_date` (`reports.view_inventory`) returns:

- `summary`: `total_cost`, `total_events`, `items_wasted`,
  `top_reason`, `waste_percent_of_cogs` (waste cost ÷ sold COGS in the same
  range, or 0 when COGS is 0).
- `by_reason`: reason, events, quantity, cost. Sorted by cost.
- `by_item`: item, unit, events, quantity, cost. Sorted by cost.
- `records`: date, item, reason, quantity, unit, cost, staff, notes, batch
  (when expiry exists). Newest first.

Counts of units are mixed units (kg, litres, pieces), so **cost is the number
to compare**; the UI shows a muted note saying so. The report table is
paginated and exported like the others.

COGS and profit:

- `total_cogs` stays `SUM(quantity × cost_per_unit)` for `type='sold'`
  (`app/api/reports.py:392`). No existing number changes.
- `summary.total_waste_cost` is added.
- `summary.operating_profit = gross_profit − total_waste_cost`.
- Inventory report adds waste cost to its summary. The inventory report's
  existing `total_received` and `total_sold` stay as they are.

### 4.6 UI

- **Inventory table** (`10-pos-inventory.js:775-787`): add a `Waste` button next
  to Receive and Delete, shown only with the waste permission (server checks
  `inventory.adjust`; the client hides it when the granular permission is
  absent). It opens `#record-waste-modal`.
- **`#record-waste-modal`** (new, in `templates/partials/modals/inventory.html`,
  same header/body/footer markup as the receive modal):
  - item name and current stock (read-only);
  - reason select with the seven labels;
  - quantity input (`min=0.001`, step matching the unit);
  - notes textarea (required when reason is Other, optional otherwise);
  - a muted live line "Cost of waste: KSh …" from quantity × cost;
  - inline validation before the request; server errors shown in the modal.
  - Footer: Cancel, Record Waste.
- After success: reload inventory, transactions and low-stock alerts
  (`loadInventory`, `renderInventoryTransactions`, `updateLowStockAlerts`),
  notification with the new stock.
- **Transactions table**: waste rows get a danger-toned badge (existing badge
  class) and show the reason label and notes in the existing columns. No new
  colour.
- **Reports**: new report type `waste` in `#report-type`. Summary cards, a
  doughnut/bar chart by reason using the existing palette, and the paginated
  table. Exports reuse the export store.
- i18n keys: `recordWaste`, `wasteReason`, `wasteQuantity`, `wasteNotes`,
  `wasteCost`, `wasteReport`, and one key per reason, in en, sw and fr.

### 4.7 Interaction with existing invariants

- Order lines, variants, combos, `station_status`, kitchen tickets, the 5-minute
  guard and receipts are untouched. Waste writes no kitchen or sale row.
- Stock never goes negative; the existing sale rule stays the same. Two tills
  wasting at once use the same `FOR UPDATE` + optimistic guard as receive.
- The item status trigger runs on the stock update.
- Branch scoping is on the item read and on every report query.
- Deleting an inventory item still deletes its movements, including waste
  (§2.4 item 8). Accepted for now.

### 4.8 Existing tests and checks likely affected

| Test / check | Effect | Action |
| --- | --- | --- |
| `tests/test_inventory_phase4.py` | Stock deduction and receive. | Keep green. Add waste cases: exact decrement, movement row, oversell refused, two writers. |
| `tests/test_reports_phase7.py` | Financial and inventory report sums. | Existing keys must keep the same values; assert the new keys. |
| `tests/test_url_map.py:47` + snapshot | Route count. | `107 → 109` in the waste commit. |
| `tests/test_permissions.py` | No new permission. | Unchanged. |
| `tests/browser/dashboard_metrics.js` | Low-stock counts after a sale. | Keep green; waste must refresh the counts. |
| `tests/browser/a11y_audit.js` | New select, inputs and buttons need labels and en/sw/fr keys. | Add labels and keys. |
| `tests/browser/modal_stack.js` | New modal opens and closes cleanly. | Add the record-waste modal check. |
| `tests/browser/reports_export.js` | Export columns. | Add the waste report type. |

New unit tests, `tests/test_waste_phase21.py`: constraints (reason required on
`waste`, forbidden on other types); route permission matrix
(`inventory.adjust` only); branch scoping; quantity and reason validation;
oversell refused; stock and movement written once; waste report totals match
SQL; financial `operating_profit`.

New browser checks: `waste_record.js` (record a waste from the inventory row,
see the movement and the new stock), `reports_waste.js`.

### 4.9 Ordered, shippable steps

1. **Schema.** Migration 021, `schema.sql` twin, constraint, index. Unit test.
2. **Waste route.** `POST /api/inventory/<id>/waste`, branch-scoped receive fix,
   helper in `app/api/inventory.py`. Route count and snapshot. Unit tests.
3. **Reports.** `GET /api/reports/waste`, waste cost in the financial and
   inventory reports. Unit tests. Route count 109.
4. **UI.** Inventory button and modal, transaction badge, i18n, a11y labels.
   Browser check.
5. **Waste report UI.** Report type, chart, table, export. Browser check.

Deferred: editing or deleting a waste record (v1 has no undo; a correction is
an adjustment, which is itself not built), waste approval workflow, stock
adjustment route for `adjusted` type, waste as a percentage target per branch,
item delete preserving movement history.

---

## 5. Feature 2 — Expiry management

Goal: each unit of stock can carry an expiry date. The system warns before
expiry, expired stock is not sold, and expired stock is removed through the
waste route with reason `expired`.

### 5.1 Decisions at a glance

| # | Question | Decision |
| --- | --- | --- |
| 1 | Data model? | **`inventory_batches` table**, one row per delivery (batch) with its own quantity and expiry date. |
| 2 | Is expiry optional? | **Yes.** A batch with no expiry date behaves like today. |
| 3 | Which batch does a sale take? | **FEFO** (first expired, first out): earliest expiry first; batches with no expiry last; ties by oldest receipt. |
| 4 | Can expired stock be sold? | **No.** Expired units are not sellable. The order API refuses when usable stock is short. |
| 5 | What happens to expired stock? | It stays in stock until a manager records waste with reason `expired`. The waste modal is prefilled with the expired batch and quantity. |
| 6 | Warning window? | Branch setting `expiry_warning_days`, default **3**, range 1–30, in `branches.settings` (same pattern as `show_station_on_receipt`). |
| 7 | Does the POS tile show availability? | **No in v1.** Same as today: the sale is refused at payment with a clear message. |
| 8 | Batch CRUD? | Receive creates batches. There is no separate edit or delete route in v1. A wrong batch is written off through waste. |

### 5.2 Data model — migration 022

Options:

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **(a) `inventory_batches` table** | Mixed deliveries with different dates are normal and handled. Expired and fresh units are separable. FEFO is deterministic. Partial use across batches is exact. | Touches receiving, the order deduction and availability. | **Recommended.** |
| (b) One `expiry_date` on `inventory_items` | Smallest change. | Wrong as soon as a second delivery arrives with another date: the old and new units share one date. Extending a date loses when the old stock expires. | No. |
| (c) `expiry_date` on the `received` transaction row | Uses the existing movements table. | Quantity is not tracked per delivery after sales: you cannot tell how much of the 20 January delivery is left without replaying every sale in order. FEFO becomes a running-total calculation over the whole history. | No. |

Illustrative shape:

```sql
-- migrations/022_add_inventory_batches.sql
CREATE TABLE IF NOT EXISTS inventory_batches (
    id SERIAL PRIMARY KEY,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    batch_no VARCHAR(50),
    quantity DECIMAL(10,2) NOT NULL DEFAULT 0,
    expiry_date DATE,
    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT inventory_batches_quantity_nonnegative CHECK (quantity >= 0)
);  -- unique (inventory_item_id, LOWER(batch_no)) WHERE batch_no IS NOT NULL;
   -- indexes: (inventory_item_id, expiry_date), (branch_id, expiry_date)

ALTER TABLE inventory_transactions
    ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES inventory_batches(id) ON DELETE SET NULL;
```

- Backfill: for each item with `stock > 0`, insert one batch with
  `batch_no = NULL`, `expiry_date = NULL`, `quantity = stock`. Items with zero
  stock get no row. After the migration, `inventory_items.stock = SUM(quantity)`
  for every item.
- `DECIMAL(10,2)` matches `inventory_items.stock` (see §2.4 item 10), so the
  sum is exact.
- `inventory_transactions.batch_id` is filled on `received` and on `waste` rows
  when the event belongs to one batch. A sale keeps one `sold` row per
  ingredient, exactly as today; the batch split is not written per sale row
  (the batch quantities show the movement). If per-batch COGS is needed later,
  that is a separate plan.
- Invariants, checked by tests and a reconciliation query:
  - `inventory_items.stock = SUM(inventory_batches.quantity)` per item.
  - A batch quantity never goes below 0; a batch at 0 stays as history.
  - Every stock writer touches both tables in one transaction: receive, order
    deduction, waste, item create with initial stock, item delete (cascade).
  - `POST /api/inventory` with an initial stock creates an opening batch.

### 5.3 Receiving

`POST /api/inventory/<id>/receive` accepts two new optional fields:

- `batch_no`: 1–50 characters, trimmed, unique per item ignoring case
  (a duplicate returns `400`, "Batch number already exists for this item").
- `expiry_date`: `YYYY-MM-DD`. Any valid date is accepted; a date before today
  is accepted but the new batch is immediately in the expired state (useful
  when the delivery arrived already expired). The modal warns before saving.

In the same transaction:

1. Add the quantity to `inventory_items.stock` as today.
2. Insert one `inventory_batches` row with the quantity, `batch_no`,
   `expiry_date`, `branch_id`, `received_at`.
3. Write the `received` movement with `batch_id` pointing at the new row.

A request without the two fields still works and creates a batch with no expiry,
so old callers and tests see no change.

The **receive modal** (`templates/partials/modals/inventory.html:53-84`) gains
two optional fields: Batch number and Expiry date. The item select stays the
same. The modal shows the item's current batches in a small muted list (batch,
quantity, expiry) when an item is chosen, from the new batches route.

### 5.4 Deduction rule (FEFO)

**Sellable** batches of an item: `quantity > 0` and
(`expiry_date IS NULL` or `expiry_date >= CURRENT_DATE` on the database clock).
**Expired** batches: `quantity > 0` and `expiry_date < CURRENT_DATE`.

Order deduction in `app/api/orders.py` (inside the existing single query and
lock at `:760-780`, before the stock lock and check at `:805-830`):

1. For each required inventory item, lock its batch rows:
   `ORDER BY expiry_date ASC NULLS LAST, received_at ASC, id ASC FOR UPDATE`.
2. `usable = SUM(quantity)` of sellable batches. `expired = SUM(quantity)` of
   expired batches.
3. If `usable < required`: refuse the whole order. The message names the item
   and the usable amount: "Insufficient usable stock: Beef. Need 2 kg, have
   1 kg (3 kg expired)". When all stock is expired, the message says so.
4. Take `required` from sellable batches in FEFO order, reducing each
   `inventory_batches.quantity` until the requirement is met. One sale can span
   several batches; that is expected.
5. Reduce `inventory_items.stock` by the same total and write the `sold`
   movement as today. `stock` still means total on-hand, including expired
   units; it is the batches that decide what can be sold.

The deduction block already works with `ingredient_requirements` built per
inventory item. Variant multipliers and combo components are folded into that
quantity before it reaches this step (`app/api/orders.py:225-320`, `:766-780`),
so FEFO needs **no** change to variants, combos or recipe rows. It goes in the
one place where stock leaves.

Waste (§4.3) obeys the same batch rules:

- `POST /api/inventory/<id>/waste` accepts an optional `batch_id`.
- With `batch_id`: the batch must belong to the item and the branch. Waste may
  take expired units. Quantity must not exceed the batch quantity, or the item
  stock.
- Without `batch_id`: take FEFO, expired batches first (earliest expiry first),
  then the rest. For a waste the expired units are the natural first choice.
- "Record Expired" sends the first expired batch and its full quantity.

**Concurrency and the batch-level lock.** Today the order deduction locks the
item row (`SELECT ... FROM inventory_items WHERE id IN (...) FOR UPDATE`,
`app/api/orders.py:805-810`). After FEFO the lock moves to the batch rows:
the batch `SELECT` locks every batch of each required item in FEFO order
(`FOR UPDATE`), and the item row is still updated for the total stock. Two tills
selling the last unit of an item now serialise on the same batch rows. A sale
that spans two batches locks both. Lock order is fixed (item ids in a stable
order, then each item's batches by expiry, received_at, id) so two sales cannot
deadlock on each other.

`tests/test_inventory_phase4.py::test_two_tills_cannot_sell_the_last_unit` must
still exercise this lock after FEFO lands. Check whether the current test only
proves the final stock is not negative. Extend it so that both tills race for
an item whose last unit sits in one batch with an expiry date, and prove: one
sale succeeds, one is refused, the batch quantity is 0, the item stock is 0,
and no extra `sold` movement exists. Do this in the expiry step 3 commit, not
later.

### 5.5 States and warnings

Per item, derived and returned by the API:

- `soonest_expiry`: the earliest `expiry_date` among batches with
  `quantity > 0`, or `null`.
- `expired_quantity`: sum of expired batch quantities.
- `expiring_quantity`: sum of batch quantities expiring within
  `expiry_warning_days` days, today included.
- `usable_quantity`: `stock − expired_quantity`.

Warning window: `branches.settings.expiry_warning_days`, default 3. Add it to
`GET/PUT /api/restaurant` with the same read/write pattern as
`show_station_on_receipt` (`app/api/restaurant.py:33`, `:129`, `:195-201`), and
a number field in Restaurant Settings. Validate as an integer 1–30.

UI:

- **Inventory list** (`10-pos-inventory.js:690-790`): a new **Expiry** column
  showing the soonest expiry date and a badge: `Expired` (danger) when
  `expired_quantity > 0`, `Expires in N days` (warning) when
  `expiring_quantity > 0`, otherwise the date or `—`. Row actions gain a
  **Batches** button that opens `#item-batches-modal` (list from the batches
  route) and a **Record Expired** menu item when the item has expired stock.
- **Expiring Soon section** in the inventory view and **dashboard low-stock
  alerts** (`updateLowStockAlerts`, `10-pos-inventory.js:1962-2085`): one more
  alert block listing expiring items with quantity and date, and a block for
  already-expired items with a "Record Expired" button. No new colour; use the
  existing warning and danger alerts.
- **Record waste modal**: when opened from an expired item it is prefilled with
  reason `expired`, the batch (shown as `Batch … · expires dd/mm/yyyy`) and the
  quantity. The reason select is still editable.
- **POS tile**: unchanged. The POS shows the same refusal message from the
  server at payment that it shows for out-of-stock items today.
- **Available for recipe** (`GET /api/inventory/available-for-recipe`): each
  row also carries `usable_quantity` and `expired_quantity`; a recipe picker
  shows usable stock. The recipe list still lists the item (recipes are not
  stock).
- i18n keys: `expiry`, `expiryDate`, `batchNumber`, `batches`, `expired`,
  `expiresSoon`, `expiringSoon`, `recordExpired`, `expiryWarningDays`, in en,
  sw and fr.

### 5.6 API and permissions

| Route | Change | Permission | Route count |
| --- | --- | --- | --- |
| `GET /api/inventory` | Each item gains `soonest_expiry`, `expired_quantity`, `expiring_quantity`, `usable_quantity`, loaded with one grouped query for the branch (no query per item). | `inventory.view` | no change |
| `POST /api/inventory` | An initial stock above 0 creates an opening batch. | `inventory.add` | no change |
| `POST /api/inventory/<id>/receive` | Accepts `batch_no` and `expiry_date`; creates a batch; stores `batch_id` on the movement. | `inventory.receive` | no change |
| `GET /api/inventory/<id>/batches` | **New.** Batch list for one item of the session branch: `id, batch_no, quantity, expiry_date, received_at, state (expired/expiring/ok)`. Active batches first, by expiry. | `inventory.view` | **+1** |
| `GET /api/inventory/available-for-recipe` | Adds `usable_quantity`, `expired_quantity`. | `inventory.view` | no change |
| `POST /api/inventory/<id>/waste` | Accepts optional `batch_id`; deducts from that batch. | `inventory.adjust` | no change |
| `GET /api/restaurant`, `PUT /api/restaurant` | Read and write `expiry_warning_days` in branch settings. | existing `settings.*` gate | no change |
| `POST /api/orders` | FEFO deduction; refuses when usable stock is short. | `pos.process_payment` | no change |

Expiry adds **+1** route. 109 → 110. No new permission name.

### 5.7 Interaction with existing invariants

- **Money path.** The server still owns the price and the stock check. The
  only change is that the check reads usable batches, and the deduction spans
  batches. Variants (`item_units = quantity × multiplier`) and combos
  (`component in item_units`) reach the same ingredient loop unchanged.
- **Stock check message** is the only user-visible change at the till; tests
  that match the old "Insufficient stock" text must be updated to the new text.
- **Kitchen, stations, `station_status`, 5-minute guard, receipts.** Not
  touched by expiry.
- **Inventory report** stays the same shape; `current_inventory` keeps total
  stock and value. A note: expired stock is still stock on hand and still
  counted in `total_value`; the waste report is where the loss appears.
- **Item delete**: batches cascade with the item (`ON DELETE CASCADE`).
- **Running totals**: no new column on `inventory_items`; totals stay in the
  one `stock` field, batches in the table. The invariant between them is
  checked by tests and by a one-off SQL check in the migration test.

### 5.8 Existing tests and checks likely affected

| Test / check | Effect | Action |
| --- | --- | --- |
| `tests/test_inventory_phase4.py` | Exact deduction, oversell refused, low-stock boundary, two tills. | Must stay green: every item now has batches and the same quantities must leave. Add FEFO cases. **Extend the two-tills test** to race on a single batch with an expiry date and prove the batch-level lock (§5.4). |
| `tests/test_sales_phase3.py` | Totals, tendered check, replay. | No total change; replay must not deduct batches twice. Add an expiry case. |
| `tests/test_combo_order_phase3.py` | Combo deducts each component recipe. | Must stay green; batches per ingredient. |
| `tests/test_combo_components_api.py`, `tests/test_menu_variants_phase13.py` | Not touched. | No change expected. |
| `tests/test_reports_phase7.py` | Financial and inventory reports. | Unchanged; `total_value` still uses total stock. |
| `tests/test_url_map.py:47` + snapshot | Route count. | `109 → 110` in the expiry commit. |
| `tests/browser/dashboard_metrics.js` | Low-stock counts. | Now also shows expired/expiring alerts; keep existing assertions. |
| `tests/browser/kitchen_stations.js`, `combos_*`, `kitchen_print.js`, `pos_cart_layout.js` | Money path and kitchen flows. | Keep green. |
| `tests/browser/a11y_audit.js` | New receive fields, batch modal, labels, en/sw/fr keys. | Add labels and keys. |
| `tests/browser/modal_stack.js` | New modals. | Add receive fields and the batch modal checks. |

New unit tests, `tests/test_inventory_expiry_phase22.py`: migration table and
backfill (opening batch equals stock); receive with and without expiry;
duplicate batch number refused; FEFO order across three batches; no-expiry
batches come last; all-expired stock refused with the message; partly expired
stock allowed for the usable part; batch quantities equal item stock after a
mixed sequence of receive, sale and waste; waste from a chosen batch; waste
without a batch takes expired first; report unaffected.

New browser check: `expiry_receive.js` (receive two batches with different
dates, see the expiry column and the soonest date), `expiry_waste.js` (Record
Expired prefilled, waste lowers stock and appears in the waste report).

### 5.9 Ordered, shippable steps

1. **Schema.** Migration 022, `schema.sql` twin, backfill opening batches,
   `batch_id` on movements. Unit test for the backfill invariant.
2. **Receive and batches read.** Receive accepts `batch_no` and `expiry_date`;
   `GET /api/inventory/<id>/batches`; `GET /api/inventory` gains the four
   derived fields. Item create makes an opening batch. Route count and
   snapshot. Unit tests. No UI yet.
3. **Sale deduction.** FEFO in the order transaction and the usable-stock
   refusal. Extend `test_two_tills_cannot_sell_the_last_unit` for the
   batch-level lock (§5.4). Unit tests for the money path. This is the risky
   step; ship it alone.
4. **Waste update.** Waste accepts `batch_id` and takes expired first without
   one. Unit tests.
5. **Warnings and UI.** Inventory Expiry column, Expiring Soon section,
   dashboard alerts, receive modal fields, batch dialog, i18n, a11y labels.
   Browser checks.
6. **Record Expired.** Prefill path from the inventory row and the alerts into
   the waste modal; waste report gains a batch column when present. Browser
   check. Route count 110.

Deferred: per-batch cost (batch-level COGS), batch editing and deletion,
expiry by recipe ingredient (current batches are at inventory item level),
blocking POS tiles when the only stock is expired, automatic write-off of
expired batches, supplier returns, purchase orders and deliveries, batch-level
print labels, expiry on the recipe picker as a hard block.

---

## 6. Shared rules and records

- **`schema.sql` twins.** Every migration gets the same tables and columns in
  `schema.sql`, in the same place as the other tables of that feature.
- **README** gains: the three new migration numbers (001–022), the new tables
  in the tree, the new routes in the API table, and a short note that waste is
  recorded as a stock movement with a reason and batches are deducted FEFO.
- **`docs/FUNCTION_REFERENCE.md`** gets the new functions (waste route, batches,
  loyalty helper, report generators) in the same style as the existing rows.
- **`docs/BUG_FIXES.md`** records the loyalty bugs found in §2.4 items 1–5 when
  they are fixed, with the file and line.
- **No new permission name.** The catalog snapshot in
  `tests/test_permissions.py:21-68` stays as it is.

---

## 7. Route count summary

| Stage | Added | Removed | Total |
| --- | --- | --- | --- |
| Now | — | — | 104 |
| After loyalty (020) | 4 (`GET .../loyalty`, `POST .../points-adjust`, `PUT .../preferences`, `GET /api/reports/loyalty`) | 1 (`POST /api/customers/<id>/redeem-points`) | 107 |
| After waste (021) | 2 (`POST /api/inventory/<id>/waste`, `GET /api/reports/waste`) | — | 109 |
| After expiry (022) | 1 (`GET /api/inventory/<id>/batches`) | — | 110 |

`tests/test_url_map.py:47` and `tests/url_map_snapshot.txt` are updated in the
same commit as each route change.

---

## 8. Risks

1. **Tier basis change.** Existing customers move to lifetime points for tier.
   Historical earned points before this change are not counted toward lifetime
   (see the backfill limitation in §3.2): tier is the balance at migration plus
   future earned points. A customer who redeemed a lot stays at their current
   tier, not a higher one. State this in the README and the release note.
2. **Earn rule change.** Points after discounts gives fewer points on discounted
   sales. Approved as a policy change; document it in the README and release
   note.
3. **Removing `/redeem-points`.** No client in the repository calls it. Confirm
   no external caller exists before removal; the route removal is its own step.
4. **The redeem+earn bug fix changes money.** A customer who redeems now also
   keeps earned points on that sale. Correct, but the total points issued will
   rise. No price changes.
5. **The browser can still send points in older client builds.** The server
   refuses those fields after step 3, so an old cached tab gets a clear `400`,
   not silent corruption.
6. **Batch drift.** If any stock writer misses batches, the invariant breaks.
   Mitigation: one helper for stock changes, tests for every writer, and the
   four derived fields computed from batches, never from `stock` alone.
7. **FEFO inside the order transaction.** It moves the lock from the item row
   to the batch rows. The two-tills test must prove the batch-level lock
   (§5.4). Lock order stays fixed so two sales cannot deadlock.
8. **Decimal scale.** All quantities stay at the schema's 2 decimals; do not
   introduce 3-decimal rounding differences between stock and batches.
9. **Waste history lost on item delete.** Accepted now; noted.
10. **Report checks.** New report types add table columns and export blocks;
    keep `reports_pagination.js` and `reports_export.js` green.
11. **Expired stock still counts in inventory value.** The inventory value
    report shows total stock value. Say so in the UI note so the waste report
    explains the loss.

---

## 9. Answers to the open questions (approved)

All ten are answered. The plan above uses these values.

Loyalty:

1. **Tier on lifetime earned points:** yes. Backfill limitation applies (see
   §3.2): tier is the balance at migration plus future earned points.
2. **Earn on what the customer pays after discounts:** yes. This is a policy
   change; document it in the README and the release note.
3. **Remove `POST /api/customers/<id>/redeem-points`:** yes. No caller in the
   repository; confirm no external caller before removal.
4. **Rates fixed:** 1 point per KSh 100, 100 points = KSh 50.

Waste:

5. **Reasons:** the seven-reason list stays, including "Staff meal".
6. **Waste above stock:** refused.

Expiry:

7. **FEFO:** yes. The batch-level lock must be proven by the extended
   two-tills test (§5.4).
8. **Past receive date:** accepted and flagged as expired.
9. **Batch number:** optional.
10. **Warning window:** default 3 days, range 1–30.

---

## 10. Deferred beyond this plan

- Birthday, anniversary, near-tier and win-back messages or offers (no channel;
  `customer_communications` has no writer).
- Points configuration per branch or per category (bonus points on a category,
  double points days).
- Free-item rewards (only discounts are planned).
- Void and refund routes and their points reversal rows (the ledger is ready
  for them).
- Loyalty statement export from Customer 360 (the report export covers the
  branch).
- Customer segments management screen (tables exist, no writer).
- Waste approval workflow, waste undo, waste targets.
- Per-batch cost, supplier returns, purchase orders, batch labels.
- Blocking POS tiles when stock is out or expired.
- Automatic write-off of expired batches on a scheduler.
