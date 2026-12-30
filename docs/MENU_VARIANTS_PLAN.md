# Menu item variants (sizes and portions) — design and implementation plan

Status: **shipped** (migration **013**). The `menu_item_variants` table, the
variant chooser in the till, the variant editor in Menu Management, the recipe
multiplier and the grouped Item Sales report are built and tested. The text
below is the agreed reference and design record.

- Migration **013** (`013_add_menu_item_variants`). Deferred: per-variant recipes.
- The Kitchen Stations v2 plan (`docs/KITCHEN_STATIONS_V2_PLAN.md`) is paused.
  None of its six features starts here.
- Variants are the first change to the shape of an order line since kitchen
  stations v1. Read "Rules that must not be broken" before design work.

---

## 1. Decisions at a glance

| Question | Recommendation | Why |
| --- | --- | --- |
| Variants table, JSON column, or child items? | **A new `menu_item_variants` table** (option a) | Prices need a decimal type and a check. Recipes and reports need to join. JSON and child rows both make this harder. |
| Is the chooser required? | **Yes.** An item with active variants cannot be sold without a variant | One rule, one price path. A silent base price would sell the wrong portion. |
| Station routing | **Variant inherits the parent item's station** | Station routing stays per menu item. `station_status` keys stay per station code. |
| Inventory mapping | **A per-variant quantity multiplier on the parent recipe** in v1 | One number, no recipe-table migration, exact for portions. Per-variant recipe rows are deferred. |
| Reports | **Grouped under the item, with a variant breakdown** | Managers want "how much Nyama Choma", then "which size". The line still keeps the variant, so a split view is a later switch. |

Estimated shape: one migration (**013**), one new route, five code steps. The
first four steps are small. Inventory and reports are the risky parts.

---

## 2. Current state (facts this plan relies on)

| Area | What exists now |
| --- | --- |
| Menu table | `menu_items` in `schema.sql`: `id, name, price DECIMAL(10,2), category, description, image_url, branch_id`, unique `(name, branch_id)`. Category is a CHECK list of five values. |
| Menu API | `app/api/menu.py`: `GET /api/menu-items` (needs `menu.view`), `POST /api/menu-items` (needs `menu.create`), `DELETE /api/menu-items/<id>` (needs `menu.delete`), `PUT /api/menu-items/<id>/stations` (needs `menu.edit`). There is **no** route that edits an item's name or price. |
| Menu payload | `GET /api/menu-items` returns each item with `ingredient_count` and `stations: [{id,name,code}]`. The station list is loaded in one query, not one query per item. |
| Stations | One station per item (`menu_item_stations`). New items fall back to the branch default station. Order lines get `station_code` and `station_name` from `app/kitchen_routing.py:attach_stations`. |
| Order request | The POS sends `items: [{id, name, price, category}]`. The server ignores the client price and reloads `id, name, price, category` from `menu_items` (`app/api/orders.py`, `_process_order_transaction`). |
| Order storage | `daily_sales.items` JSONB stores the validated lines: `{id, name, price, quantity, category}`. `kitchen_orders.items` JSONB stores kitchen lines grouped by `(name, station_code, station_name)` as `{name, quantity, station_code, station_name}`. `kitchen_orders.station_status` is a map keyed by station code. |
| Cart | Flat `cart` array of `{id, name, price, category}`. `renderCart` groups by `` `${item.id}-${item.name}` ``. `removeFromCartByItemId` removes the first line with that item id. |
| Receipt | `printReceipt` groups lines by `item.name` and shows name, quantity and line total. `order.items` is the local cart mapping, so it carries whatever fields the cart has. |
| Kitchen ticket | `printKitchenTicketWithNotes` groups by `item.name` and sums quantities. The local kitchen fallback (`addOrderToKitchen`) also builds `{name, quantity}` lines. |
| Reports | `GET /api/sales` returns raw `daily_sales` rows, including the `items` JSON. Charts and category totals are computed on the client from `item.name` and the cached menu. The sales table shows only the number of items per sale. Exports read the same columns and rows (`setReportExportData`). |
| Two checkout builders | `window.completePayment` is defined in `static/js/features/16-tax-offline.js` and overrides an older copy in `static/js/features/11-customers-payments.js`. Both build the `/api/orders` body from `cart`. Both must change together. |
| Recipe and deduction | `recipe_ingredients(menu_item_id, inventory_item_id, quantity, unit, notes, branch_id)` with unique `(menu_item_id, inventory_item_id)`. The order transaction sums line quantities per item, multiplies by each recipe quantity, then checks and deducts stock. |
| Tests | Unit route count is pinned at **98** in `tests/test_url_map.py`, with the snapshot in `tests/url_map_snapshot.txt`. Browser suites include `receipt_totals.js`, `dining_options.js`, `menu_station_mapping.js`, `menu_manager_empty.js`, `kitchen_print.js`, `pos_cart_layout.js`, `reports_export.js`, `reports_pagination.js`, `a11y_audit.js` and `modal_stack.js`. |

---

## 3. Rules that must not be broken

These are invariants from earlier work. A variant change that breaks one needs
an explicit decision and an entry in `docs/BUG_FIXES.md`.

1. **The server owns the price.** The client price is never adopted. A variant
   price must be read from the database by `variant_id`, not from the request.
2. **One station per menu item.** Variants do not add stations. Routing looks up
   the parent item id, exactly as today.
3. **`station_status` stays keyed by station code, never id.** Variants must not
   add keys to this map.
4. **Old tickets always show.** A line with no variant keeps today's grouping
   and label. No line is hidden or rejected because a variant field is missing.
5. **An item without variants behaves exactly as today.** Same price, same cart,
   same receipt, same stock deduction, same reports.
6. **Branch scoping everywhere.** Every variant row carries `branch_id`, and
   every read and write filters on the session branch.
7. **One label function.** The cart, kitchen ticket, receipt, KDS and exports
   must show the same text for a line. Build it in one place
   (`orderLineLabel(line)`): `name` when there is no variant, else
   `name — variant`. Do not repeat the concatenation.
8. **Existing permission names.** Use `menu.view`, `menu.create`, `menu.edit`,
   `menu.delete`, `menu.manage_recipes`, `pos.process_payment`. Add none unless
   no existing name fits.

---

## 4. Data model

### 4.1 Options evaluated

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **(a) `menu_item_variants` table** | Typed price, check constraints, unique name per item, sort order, active flag. Easy to join for recipes, reports and duplicate checks. One row edit updates one variant. | One migration and one new read query. | **Recommended.** |
| **(b) JSON `variants` column on `menu_items`** | No new table. Read is one row. | Price and name checks live only in Python. No foreign key from recipe rows. Updating one variant rewrites the whole array, which is race-prone. Reports must parse JSON per row on the server. | No. |
| **(c) Each variant as its own `menu_items` row with a parent link** | Reuses the existing item, station and recipe code. | The menu grid shows "Nyama Choma 1/2 kg" as a separate tile unless every reader filters children. The unique `(name, branch_id)` rule pushes names like "Nyama Choma 1/2 kg" into the item name. Recipes would be duplicated or need a copy step. Reports would count items, not parents, so top products change out of the box. Deleting a parent is ambiguous. | No. |

### 4.2 Migration 013

```sql
-- UP Migration

CREATE TABLE menu_item_variants (
    id SERIAL PRIMARY KEY,
    menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    recipe_multiplier DECIMAL(10,3) NOT NULL DEFAULT 1.000,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT menu_item_variants_price_positive CHECK (price >= 0),
    CONSTRAINT menu_item_variants_multiplier_positive CHECK (recipe_multiplier > 0)
);

CREATE UNIQUE INDEX idx_menu_item_variants_item_name
    ON menu_item_variants (menu_item_id, LOWER(name));
CREATE INDEX idx_menu_item_variants_item_order
    ON menu_item_variants (menu_item_id, sort_order, id);
CREATE INDEX idx_menu_item_variants_branch
    ON menu_item_variants (branch_id);
```

No `has_variants` flag on `menu_items`. A flag drifts. "Has variants" is
`COUNT(active variants) > 0`, loaded with the item.

Also update `schema.sql` in the same step. It is the bootstrap for a fresh
volume; the migration covers existing databases. Both must agree.

**Order-line history needs no migration.** `daily_sales.items` and
`kitchen_orders.items` are JSONB, so new fields fit without a schema change.

### 4.3 The parent price

`menu_items.price` stays. It is the price shown on the menu tile before the
chooser opens. When an item has variants, the variant API keeps this price equal
to the **lowest active variant price greater than zero**. Rules:

- The chooser shows each variant price. The parent price is never charged for a
  variant item.
- If a manager edits only the variants, the API updates the parent price in the
  same transaction. The manager does not type the price twice.
- A zero-price variant is allowed, but it does not pull the parent price down to
  zero. If every active variant is zero, the parent price stays as it was.
- If all variants are inactive, the item is not sellable. The order API returns
  `400` and the POS shows "Unavailable". It never falls back to the parent price.
- `menu_items.price` must stay greater than zero for the existing report filter
  and menu grid.

### 4.4 Constraints and limits

- Maximum **20 variants** per item. The API rejects more. **Approved.**
- Variant name: 1 to 80 characters, no only-space name, unique per item
  ignoring case (the index above). **Approved:** the same name may repeat on
  different items.
- Price: finite, `>= 0`. Zero is allowed (free side upgrade) but the POS still
  shows it. The item parent price stays above zero as long as one variant has a
  positive price.
- `recipe_multiplier`: finite, `> 0`, stored to 3 decimals. Default `1.000`
  means "same recipe as the parent".
- Deleting an item cascades its variants (existing item delete route). Deleting
  one variant is allowed. Historic orders keep the name and price they stored.

---

## 5. Menu Management UI

### 5.1 How an item with variants looks

In the current list (`displayMenuItems` in `static/js/features/09-settings.js`),
a row gains:

- A neutral badge: `3 variants`.
- The price area shows a range, `KSh 500 – 1,800`, not one price.
- A new secondary button, `Variants`, next to `Stations` and `Recipe`.

An item with no variants shows no badge, one price, and a `Variants` button that
opens an empty dialog. The row is otherwise unchanged.

### 5.2 Add New Menu Item form

Add an optional "Sizes / portions" block below the price row:

- A short line: "Leave empty for a simple item. With variants, the price above
  is replaced by the lowest variant price."
- Repeated rows: `Name`, `Price`, `Recipe multiplier` (default 1), and a remove
  button. An "Add variant" button adds a row.
- The price input stays required when there are no variants. When there is at
  least one variant, the server uses the lowest variant price and the form may
  leave the price field empty (the UI sends the lowest price to keep the payload
  explicit).

`POST /api/menu-items` accepts an optional `variants` array. It validates all
variants before it inserts the item, and inserts item, variants and station in
one transaction.

### 5.3 Per-item Variants dialog

Model it on the existing Stations dialog in
`templates/partials/modals/menu-catalog.html` and its handler pair in
`09-settings.js`.

- A child modal `#menu-item-variants-modal`, opened through `ModalManager` so it
  stacks above Menu Management and takes focus. The Stations and Recipe dialogs
  already do this. `tests/browser/modal_stack.js` checks both pairs; add the
  third pair.
- Body: item name, then rows. Each row has name, price, multiplier, active
  checkbox, up/down order buttons and a delete button. A row that has been
  saved keeps its `id`; new rows have no id.
- Footer: Cancel and Save. Save sends the whole list to one route (replace, like
  Stations). One call, one transaction, simple ordering.
- Empty state: "No variants. This item sells as one item."
- Validation is shown inline before the request: empty name, duplicate name
  (ignoring case), bad price, bad multiplier, more than 20 rows.

Why replace the whole list instead of per-variant routes:

- It matches the existing Stations dialog, so the code and the test style are
  familiar.
- One transaction keeps the parent price and sort order consistent.
- The list is small (at most 20 rows).

The cost is that two managers editing the same item at the same time can
overwrite each other. This is acceptable for v1 and is recorded as a risk.

### 5.4 Permissions and refresh

- Replace variants: `menu.edit`.
- Create an item with variants: `menu.create` (same route as today).
- Delete an item and its variants: `menu.delete` (unchanged).
- After any change, call `emit_menu_update(branch_id)` (`app/websockets.py`) so
  open tills reload the menu. The POS already caches `menuItems` in
  `localStorage`, so a stale cache is a real risk.

### 5.5 i18n

Add keys next to the existing menu keys: `variants`, `addVariant`,
`variantName`, `variantPrice`, `variantMultiplier`, `noVariants`,
`chooseSize`. Add them to every language block in `static/js/core/04-i18n.js`,
same as the kitchen-station labels.

---

## 6. POS flow

### 6.1 Menu tile

`renderMenu` in `static/js/features/10-pos-inventory.js` keeps the same tile. A
variant item shows:

- The item name.
- `From KSh 500` in place of a single price (lowest active variant price).
- A small neutral text or icon that marks it as a choice, for example
  "2 sizes". No new colour.

The click target changes from `addToCart(item.id)` to
`chooseMenuItem(item.id)`.

- Item with no active variants: `chooseMenuItem` calls `addToCart(item.id)`
  directly. Nothing changes for simple items.
- Item with active variants: open the chooser.

### 6.2 Chooser

Recommend a **modal**, not an inline drawer.

- Reasons: the cart is a fixed column on desktop and a sheet on mobile; an
  inline panel would shift the grid. The project already has one modal system,
  focus handling and tests for it.
- Layout: item name, a list of full-width option buttons, each with the variant
  name on the left and the price on the right, in `sort_order`. One click adds
  that variant and closes the modal. An X and the backdrop close it.
- Keyboard: each option is a real `<button>`, so Enter and Space work. Focus
  starts on the first option and returns to the menu tile on close.
- Empty or all-inactive: show "This item is unavailable" with no options, and a
  Close button.
- No quantity field. A cashier taps again for a second portion, same as today.
- No "add without variant" path exists in this modal.
- The chooser always needs a tap. It never remembers or pre-fills the last size
  chosen for that item. **Approved.**

### 6.3 Cart line

The cart keeps one array, but the line gains `variant_id` and `variant_name`:

```js
{ id: 12, name: "Nyama Choma", price: 900,
  category: "Mains", variant_id: 4, variant_name: "1/2 kg" }
```

- `price` is the variant price, so every total calculation stays unchanged.
- `renderCart` groups by `` `${item.id}-${item.variant_id || 0}` ``. Two
  variants of one item are two lines: "Nyama Choma — 1/4 kg" and "Nyama Choma —
  1 kg". Two taps of the same variant still group as `(x2)`.
- `removeFromCartByItemId` becomes variant-aware: remove by `(id, variant_id)`.
  Keep the old signature for simple items.
- The cart line shows the label from `orderLineLabel`, plus a muted size line if
  the name would overflow on a 360 px screen. Do not concatenate in more than
  one place.
- `checkCartAgainstInventory` matches a cart name to an inventory item name.
  Variant lines must skip that heuristic, because the server does the real check
  with the recipe. Otherwise a variant named like an ingredient would raise a
  false warning.

### 6.4 Checkout payload

Both builders send `variant_id` and let the server price the line:

```js
items: cart.map((item) => ({
  id: item.id,
  quantity: 1,
  variant_id: item.variant_id || null,
}))
```

- `name`, `price` and `category` may stay in the body for backward
  compatibility, but the server ignores them. The plan recommends dropping
  `price` from the client payload in a later cleanup, not in this change.
- Both `completePayment` functions
  (`static/js/features/16-tax-offline.js` and the older copy in
  `11-customers-payments.js`) need the same mapping. A mismatch here is the
  most likely place for a bug.
- The local order object that feeds `printReceipt` and `addOrderToKitchen` must
  carry `variant_name` too, because the receipt is printed before the server
  response in some paths.

### 6.5 When a variant becomes inactive while it is in a cart

The order API returns `400` with a clear message ("1/2 kg of Nyama Choma is no
longer available"). The POS shows it as a notification and keeps the cart. The
cashier removes that line. Do not silently change the price or the size.

---

## 7. Order, kitchen and receipt shape

### 7.1 Server line shape

`validated_items` in `app/api/orders.py` gains two fields:

```js
{ id: 12, name: "Nyama Choma", price: 900, quantity: 1,
  category: "Mains", variant_id: 4, variant_name: "1/2 kg" }
```

- `name` stays the **parent item name**. This matters: station lookup, kitchen
  grouping, report grouping and the menu cache all key on it.
- `variant_name` is **stored on the line**, next to `variant_id`. Receipts,
  tickets, previous sales and exports read the stored name. They never join
  `variant_id` to get it. An old order still shows the size after the variant
  row is renamed or deleted. **Approved — build this in Step 3.**
- `price` is the variant price. Subtotal, VAT, discount, tip, points and
  `daily_sales.total` keep their current formulas.
- `daily_sales.items` stores this line as JSON. No migration.
- A simple item line has no `variant_id` and no `variant_name`, exactly as
  today.

### 7.2 Kitchen lines

`kitchen_orders.items` changes its grouping key from
`(name, station_code, station_name)` to
`(name, variant_name, station_code, station_name)`:

```js
{ name: "Nyama Choma", variant_name: "1/2 kg", quantity: 2,
  station_code: "GRILL", station_name: "Grill" }
```

- Two variants of one item are two kitchen lines, so the cook sees "1/4 kg" and
  "1 kg" separately.
- Lines with no variant keep the old key and the old shape.
- `station_status` is unchanged: one key per station code, still built from
  `station_code` values. Variants add no station groups.
- `attach_stations` needs no change. It looks up the parent `id`, so the variant
  inherits the item's station.

### 7.3 Kitchen ticket

`printKitchenTicketWithNotes` groups by `name` today. Change the key to
`name + variant_name + station_code` and print the label as
`Nyama Choma — 1/2 kg`. Keep the station chip behaviour.

The KDS grid uses the same label. Ticket lines get longer; two portions on a
58 mm ticket must wrap, not truncate the variant. Test with a long variant name
(for example "Extra large family portion").

The local fallback `addOrderToKitchen` must build the same label from the cart
line, because it writes a local ticket when the API fails.

### 7.4 Customer receipt

`printReceipt` groups by `item.name` today. Change it to the same key and print
the label. Nothing else changes: VAT lines, totals, loyalty rows and the 58 mm
layout stay as they are. If the receipt later shows station names (Kitchen
Stations v2 A1), the label helper must still produce one consistent string.

### 7.5 Old orders and reprints

Old lines have no `variant_name`. `orderLineLabel` returns `name`. A reprint of
an old sale shows exactly what it showed before. This must be a test.

---

## 8. Kitchen-stations interaction

Answer: **a variant does not need its own station. It inherits the parent
item's station. Variants do not change routing.**

Why this is safe with the v1 invariants:

1. Routing is read from `menu_item_stations` by `menu_item_id`. Variants have no
   station column and no join row.
2. `station_status` is built from the set of `station_code` values on the ticket
   lines. Variants only split lines inside an existing station group, so the map
   is unchanged.
3. `derive_order_status` reads the map. No change.
4. The station delete guard counts open tickets by station code. No change.
5. The KDS station views filter lines by `station_code`. A variant line still has
   its station code.

Rejected alternative: a `station_id` on each variant. It would let "1 kg" go to
the grill and "1/4 kg" to the cold section, but it breaks the "one station per
item" rule, the delete guard and the KDS assumptions, for a case no user asked
for. Record it as a deferred idea, not a v1 option.

One visible effect: a station group can now hold several lines for the same
item. The KDS already groups by name, so it must include `variant_name` in its
group key, or two sizes would collapse into one line.

---

## 9. Inventory deduction

This is the trickiest part. Two options, with an explicit v1 choice.

### 9.1 Option A — per-variant recipe rows

Add `variant_id` to `recipe_ingredients` and let a variant have its own
ingredient list.

- Pros: full freedom. A "chicken pizza" and a "beef pizza" can use different
  ingredients, not just different amounts.
- Cons: `recipe_ingredients_unique (menu_item_id, inventory_item_id)` must be
  replaced. In PostgreSQL a unique index over a nullable `variant_id` does not
  stop duplicate base rows, because `NULL` is not equal to `NULL`. Two partial
  unique indexes are needed:
  - `(menu_item_id, inventory_item_id) WHERE variant_id IS NULL`
  - `(variant_id, inventory_item_id) WHERE variant_id IS NOT NULL`
- Cons: the Manage Recipe dialog needs a variant selector, the recipe API needs
  a variant filter, and every read of `recipe_ingredients` must decide which
  rows apply. That is a second feature, not a small step.

### 9.2 Option B — per-variant multiplier (recommended for v1)

`menu_item_variants.recipe_multiplier` (already in migration 013).

- The item keeps one recipe, as today.
- A variant declares how much of that recipe it uses:
  - Nyama Choma recipe = 1 kg meat. 1/4 kg → `0.25`, 1/2 kg → `0.5`, 1 kg →
    `1.0`.
  - Pizza recipe = medium. Small → `0.7`, medium → `1.0`, large → `1.4`.
- The order transaction changes in one place. Today it builds
  `menu_item_quantities[item_id] += quantity` and multiplies by the recipe
  quantity. It becomes the number of **parent recipe units**:

  ```python
  units = quantity * (variant_multiplier or 1.0)
  menu_item_units[item_id] += units
  ```

  This is exact when one order holds two variants of the same item: 1/4 kg plus
  1 kg gives `0.25 + 1.0 = 1.25` recipe units, which is 1.25 kg of meat.
- The stock check, the deduction, the low-stock warning and the
  `inventory_transactions` row keep their current shape. Cost per unit and COGS
  stay correct because the quantity is the real amount used.
- Round the final required quantity to 3 decimals, as the code already does.
- A variant with `1.000` is identical to today's behaviour. An item with no
  variants is untouched.

Why v1 uses B:

- It covers both examples in the request (portions and pizza sizes).
- It needs no change to `recipe_ingredients` and no change to Manage Recipe.
- The risk is one multiplication, not a new resolution order.

What B cannot do, and is deferred:

- Different ingredients per variant.
- A variant that consumes an extra item (for example "large" adds a side).
- Per-variant yield or waste.

### 9.3 Deferred migration 014 (only if needed)

If per-variant recipes are needed later:

1. Add `variant_id INTEGER REFERENCES menu_item_variants(id) ON DELETE CASCADE`
   to `recipe_ingredients`.
2. Drop the current unique constraint and add the two partial indexes above.
3. Resolution rule: if the variant has recipe rows, use only those; otherwise
   use the parent rows times `recipe_multiplier`.
4. `GET /api/menu-items/<id>/ingredients` gains an optional `variant_id` filter.
5. Manage Recipe gains a "base recipe / variant" switch.
6. Tests: exact deduction per variant, no double deduction, deletion of a
   variant removes its rows, old parent-only recipes still work.

Do not start 014 until 013 is shipped and a real user asks for it.

### 9.4 Manager view

The Variants dialog shows the multiplier field with the hint: "How much of the
item's recipe this size uses. 1 = same as the recipe." Under the field it shows
the **effective quantity hint** in real units, for example "Uses 0.5 × the 1 kg
recipe (0.5 kg beef)". **Approved — build it in Step 5, not deferred.**

Why: setting 0.5 is easy. Setting 5.0 by accident empties stock at the next
sale. The hint turns a typed factor into the amount the manager expects.

How the hint is built:

- For each parent recipe row, multiply `quantity × multiplier`.
- Show the first row as the example in the hint, and add "+ N more" when the
  recipe has more rows. Do not print a long list inside one line.
- Keep the normal unit and its name from `inventory_name`, so the text reads in
  the units the manager typed.
- Round to 3 decimals and drop trailing zeros: `0.5`, not `0.500`.
- An item with no recipe shows "No recipe yet. The size changes the price only."
- A very large or very small result gets a warning tone: above 10 × the recipe
  quantity, show "Check this. This size uses 10 times the recipe."

---

## 10. Reports and exports

Facts to respect:

- `/api/sales` returns raw sale rows with an `items` JSON array.
- The product and category charts compute totals on the client from
  `item.name` and the cached menu.
- The sales detail table shows the item count only, not item lines.
- Exports use the same columns and rows as the visible table.

### 10.1 Recommended shape

**Grouped under the item, with a variant breakdown.**

- Totals, top products and category revenue keep one row per **parent item**.
  "Nyama Choma" shows the sum of all sizes. This is what a manager compares
  against the menu.
- A breakdown view shows one row per item and variant:
  `Nyama Choma — 1/2 kg, 12 sold, KSh 10,800`.
- Simple items appear once with the variant column as `—`.

Why not separate rows everywhere: a top-products list with five sizes of one
dish crowds out every other dish. Why not hide the variant: the request needs
per-size sales, and the line data already carries it.

### 10.2 Implementation for v1

- Keep report aggregation by parent `name`. Because each line's `price` is the
  variant price, the existing totals are already correct. No server change.
- Add a small **Item Sales** table to the Reports page, built on the client:
  - Source: the same `/api/sales` rows already loaded.
  - Columns: Item, Variant, Units, Revenue, Share of sales.
  - Sort by revenue. Show the top 20.
  - It feeds `setReportExportData`, so Excel, CSV and PDF get the same rows.
- Add a `Variant` column only to this new table. Do not add a column to the
  sales table, which lists sales, not items.
- The detailed sales table keeps `items: count`. The exports keep their current
  shape plus the new report type if the export dialog lists report types.
- Old sales have no `variant_name` → `—`.
- A renamed or deleted variant still reports correctly, because the line stores
  the name at sale time.

Known limitation, unchanged by this work: reports key on the item **name**, so
renaming an item splits its history. Variants do not make this worse. Record it
and do not fix it here.

### 10.3 No new API route for reports

A new `/api/reports/products` route would push the pinned route count up and
duplicate what the client already computes. Use the existing `/api/sales`
payload for v1. If the item table later needs server-side aggregation over large
periods, that is a separate plan.

---

## 11. API changes

| Route | Change | Permission |
| --- | --- | --- |
| `GET /api/menu-items` | Each item gains `variants: [{id, name, price, recipe_multiplier, sort_order, is_active}]`, sorted by `sort_order, id`, loaded in one query for all items. All variants are returned, active and inactive; the POS filters on `is_active`. | `menu.view` |
| `POST /api/menu-items` | Accepts optional `variants` (max 20). Validates names, prices and multipliers before insert. Inserts item and variants in one transaction. Parent price is set to the lowest variant price when variants are present. | `menu.create` |
| `PUT /api/menu-items/<int:item_id>/variants` | **New.** Replaces the whole list with `{variants: [...]}`. Rows with an `id` are updated, rows without are inserted, missing rows are deleted. Recomputes the parent price. Returns the saved list and the new parent price. | `menu.edit` |
| `POST /api/orders` | Each item may carry `variant_id`. The server loads the variant, checks it belongs to the item and the branch and is active, uses its price, and stores `variant_id` and `variant_name`. | `pos.process_payment` (unchanged) |

Route count: **98 → 99**. Update `tests/test_url_map.py` and
`tests/url_map_snapshot.txt` in the same commit. Do not also add a separate
`GET .../variants` route; the item list already carries the data.

### 11.1 Validation and error messages

| Case | Status | Message |
| --- | --- | --- |
| Item has active variants, request has no `variant_id` | 400 | `Choose a size for <item>` |
| Item has no variants, request has `variant_id` | 400 | `<item> has no sizes` |
| Variant id does not exist in this branch | 400 | `Size not found for <item>` |
| Variant belongs to another item | 400 | `Size not found for <item>` |
| Variant is inactive | 400 | `<variant> of <item> is no longer available` |
| Variant price is zero | allowed | The line is free; totals stay correct |
| More than 20 variants | 400 | `Too many sizes (maximum 20)` |
| Duplicate variant name | 400 | `A size with this name already exists` |
| Bad price or multiplier | 400 | The existing validated message style |

The server never reads the client `price`. A tampered payload cannot change what
is charged or what stock is deducted.

### 11.2 Menu payload size

At most 20 variants per item. A branch with 200 items stays well under a small
JSON response. The current station list already added a per-item array; variants
follow the same pattern and one query.

---

## 12. Compatibility

| Case | Behaviour |
| --- | --- |
| Old menu item, no variant rows | `variants: []`. The POS adds it directly. Price, cart, receipt, kitchen ticket, stock and reports are byte-for-byte the same as today. This is the main regression risk and gets a test. |
| Old order line, no variant fields | Label is `name`. Kitchen group key falls back to the old key. Receipt and reprint show no size. Reports show `—`. |
| Old `daily_sales.items` JSON | No variant keys. No migration, no backfill. |
| Old kitchen tickets in the KDS | Same as today; the KDS group key tolerates a missing `variant_name`. |
| Old open cart during a deploy | A cart line without `variant_id` still posts. The server accepts it only if the item has no active variants. If variants were added while the cart was open, the cashier gets the clear "Choose a size" error and re-adds the item. |
| Idempotent replay | Returns the stored order id as today. No variant logic on replay. |
| M-Pesa and offline paths | Both use the same order body. The variant fields must be added to both builders. |
| Cached menu in `localStorage` | A stale cache can show old variants. `emit_menu_update` already triggers a reload; the POS reloads on the event. The order API is the final guard. |

---

## 13. Tests

### 13.1 Existing tests likely affected

| Test | Expected effect | Action |
| --- | --- | --- |
| `tests/test_sales_phase3.py` | Order payload and stored `items` shape. New keys appear only for variant lines. | Confirm the assertions do not compare exact dicts; add one case with a variant. |
| `tests/test_inventory_phase4.py` | Deduction query changes to use recipe units. | Must still pass with no variants (multiplier 1). Add a multiplier case. |
| `tests/test_reports_phase7.py` | Sale `items` JSON and totals. | Add a sale with two variants; totals must equal the variant prices. |
| `tests/test_perf_phase11.py` | Query count around the order transaction and menu read. | Variants must load in one query, like stations. Update the expected count only if the new query is unavoidable. |
| `tests/test_url_map.py` | Route count 98. | Change to 99 and update the snapshot. |
| `tests/test_permissions.py` | Permission catalog and menu routes. | Add `menu.edit` coverage for the variants route. |
| `tests/test_menu_item_stations_phase4.py` | Station routing per item. | Unchanged. Add a case that a variant line routes to the parent's station. |
| `tests/test_order_station_routing_phase5.py` | Kitchen grouping by `(name, station)`. | Group key now includes the variant. Update and add a two-variant case. |
| `tests/browser/receipt_totals.js` | Receipt HTML for one simple item. | Must stay green. Add a variant receipt case. |
| `tests/browser/dining_options.js` | Four simple items through every dining option. | Must stay green; the payload builder changes. |
| `tests/browser/menu_station_mapping.js` | Stations dialog and menu rows. | The row markup changes (new badge/button). Update selectors if needed. |
| `tests/browser/menu_manager_empty.js` | Empty and non-empty menu list. | Must stay green; add a row with a variants badge. |
| `tests/browser/kitchen_print.js` | Kitchen ticket markup and grouping. | Add a two-variant ticket. |
| `tests/browser/pos_cart_layout.js` | Cart layout at 360 and 1440. | Add a variant line; check the label wraps and the cart does not overflow. |
| `tests/browser/reports_export.js` | Export columns and rows. | Add the Item Sales table and its export. |
| `tests/browser/reports_pagination.js` | 20-row page, label, filter reset. | The new table is separate. Existing checks must stay green. |
| `tests/browser/modal_stack.js` | Stations and Recipe child modals. | Add the Variants child modal pair. |
| `tests/browser/a11y_audit.js` | Labels on controls. | New inputs, checkboxes and order buttons need labels. |

### 13.2 New tests

Unit, `tests/test_menu_variants_phase13.py`:

1. Migration tables exist and the unique name index works.
2. Replace route: insert, update, remove, reorder, and the parent price becomes
   the lowest active variant price.
3. Validation: duplicate name, bad price, bad multiplier, 21 variants.
4. Branch scoping: a variant from another branch is not readable or writable.
5. Order with a variant uses the variant price, not the client price.
6. Order without a variant for a variant item returns 400.
7. Order with an inactive variant returns 400.
8. Two variants of one item in one order deduct `0.25 + 1.0` recipe units.
9. An item with no variants deducts exactly as today.
10. Kitchen line carries `variant_name` and the parent station.

Browser, `tests/browser/menu_variants_pos.js`:

- Login, seed a variant item through the API, reload the menu.
- Tap the tile: the chooser opens with the right names and prices.
- Add 1/4 kg and 1 kg; the cart shows two lines with the right labels and
  prices.
- Mock `/api/orders`, complete a sale, and check the posted body carries two
  distinct `variant_id` values and no stale price.
- Check the receipt and the kitchen ticket HTML contain both size labels.

Browser, `tests/browser/menu_variants_manager.js`:

- Open Menu Management, open the Variants dialog on an item, add two rows, save,
  reopen and confirm they persist.
- Confirm the row badge and the price range.
- Confirm a simple item still opens the empty state and adds directly from the
  POS.

All new browser checks go into `tests/browser/run_all.js`.

---

## 14. Implementation steps (ordered, each testable)

Each step is its own commit: plan, build, verify, commit. Do not merge steps.

**Step 1 — Schema and read path.**

- Add `migrations/013_add_menu_item_variants.sql` and the same table in
  `schema.sql`.
- Load variants in one query in `GET /api/menu-items`; return `variants: []`
  for every item with none.
- Add the unit test for the payload and the table.
- No UI, no order change. Safe to ship.

**Step 2 — Manager API.**

- Add `PUT /api/menu-items/<id>/variants` and the optional `variants` array on
  `POST /api/menu-items`.
- Add validation, the parent price sync, `emit_menu_update` and the branch
  scoping.
- Update the route count to 99 and the snapshot.
- Tests: replace, validation, price sync, branch scoping.
- No UI yet. Variants can only be seeded by an API call or a fixture.

**Step 3 — Order API and inventory.**

- Accept `variant_id` in `/api/orders`: price, validation, `variant_name` on the
  line, kitchen group key, station inheritance.
- Store `variant_name` on the order line beside `variant_id`. Readers use the
  stored name, never a join on `variant_id`.
- Change deduction to recipe units (`quantity × multiplier`) and keep the stock
  message readable with the size.
- Tests: pricing, all rejection cases, deduction for one and two variants,
  unchanged behaviour without variants.
- POS still sells no variant items, so this is safe before the UI.

**Step 4 — POS flow.**

- Add the chooser modal (markup, styles with existing tokens, focus handling).
- Update the tile, cart grouping and removal.
- Update both checkout builders, the receipt and the kitchen ticket label, and
  the local kitchen fallback.
- Add `tests/browser/menu_variants_pos.js`, update `pos_cart_layout.js`,
  `receipt_totals.js`, `dining_options.js`, `kitchen_print.js`.
- This is the step a cashier sees.

**Step 5 — Menu Management UI.**

- Add the variants block to Add New Menu Item, the per-item Variants dialog, the
  badge and the price range.
- Add the multiplier preview (`Uses 0.5 × the 1 kg recipe (0.5 kg beef)`) to the
  dialog.
- Add i18n keys, the modal stack pair and labels for accessibility.
- Add `tests/browser/menu_variants_manager.js`; update
  `menu_manager_empty.js`, `menu_station_mapping.js`, `modal_stack.js`,
  `a11y_audit.js`.

**Step 6 — Reports.**

- Add the Item Sales table with the variant breakdown and the shared export
  data.
- Update `reports_export.js`; keep `reports_pagination.js` green.
- No server change.

---

## 15. Deferred beyond this plan

- Per-variant recipe rows (migration 014) and the variant selector in Manage
  Recipe.
- Variant-level inventory items or separate stock pools.
- Modifiers and add-ons ("extra cheese") that are not sizes.
- Combos and meal deals.
- Per-variant tax classes.
- Per-variant barcode or image.
- Per-variant kitchen station (breaks the one-station rule; needs a new
  decision).
- Per-variant prep time or station analytics.
- Online or QR ordering with variant choice.
- Bulk variant price update, import and export.
- Variant change history and audit log.
- Splitting quantity across stations (already deferred in the kitchen plan).

---

## 16. Risks and open questions

1. **Parent price drift.** If `menu_items.price` is not kept in sync, the menu
   tile and the chooser disagree. The API must write both in one transaction and
   a test must prove it.
2. **Two checkout builders.** The M-Pesa/offline `completePayment` overrides the
   older one. A variant field added to only one causes a silent wrong price or a
   400 at the till. Treat them as one change and test both.
3. **Report grouping by name.** A rename splits history. Existing issue, not
   made worse here. Do not fix it in this change.
4. **Label duplication.** The cart, receipt, kitchen ticket, KDS and export must
   call one helper. Two concatenations will drift.
5. **Receipt width.** A long item plus a long size can overflow a 58 mm line.
   The label must wrap; check a real print preview.
6. **Multiplier mistakes.** A wrong multiplier silently over- or under-deducts.
   Show the effective quantity in the dialog hint and keep the multiplier to
   three decimals.
7. **Inactive variant in an open cart.** The 400 is correct, but the cashier
   needs a clear message and the line must stay removable.
8. **Manager overwrite.** Replace-the-list means two managers can overwrite each
   other. Accept for v1; note it in the UI copy only if it becomes a real issue.
9. **Stale menu cache.** The POS reads `menuItems` from `localStorage`. Variant
   edits must emit the menu update event, and the order API stays the final
   check.
10. **Route count.** The pinned 98 is easy to forget. Update the test and the
    snapshot in the same commit as the new route.
11. **schema.sql drift.** A fresh volume uses `schema.sql`; an existing database
    uses the migration. Both must add the table, or installs differ.
12. **Zero-price variant.** Allowed. The parent price uses the lowest **positive**
    active variant price, so a free size never makes the menu tile show zero.
    If every active variant is zero, the parent price stays as it was.

Open questions for review — **all answered and approved**:

- Is 20 variants a good limit? **Yes, keep 20.**
- Should the chooser remember the last size chosen for that item during a
  shift? **No. Every sale needs a tap.**
- Should a variant name be allowed to repeat across different items? **Yes.
  Uniqueness is per item.**

---

## 17. Summary answers

1. **Variants table vs JSON vs child items:** a new `menu_item_variants` table.
2. **Required chooser vs optional:** required for every item with active
   variants. No base-price sale.
3. **Station:** the variant inherits the parent item's station. No per-variant
   station in v1.
4. **Inventory:** a per-variant multiplier on the parent recipe in v1.
   Per-variant recipe rows are deferred to migration 014.
5. **Reports:** grouped under the item, with a variant breakdown in the new Item
   Sales table and its exports.

Next migration: **013**. Next route count: **99**.
