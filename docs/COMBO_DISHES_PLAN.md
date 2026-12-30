# Combo dishes (bundles) — design and implementation plan

Status: **shipped** (migration **014**). The combo parts table, manager API,
combo builder in Menu Management, combo tile and cart line in the till, kitchen
ticket parts, price edit and the Combo Components report are built and tested.
The text below is the original design record. Deferred: build-your-own combos,
combo discounts, per-size components, nested combos.

Goal: sell "Coke + French Fries" as one menu tile at one price. The till shows
one item. The kitchen makes the parts at their own stations. Stock comes off the
components' recipes. The customer pays one combo price. Reports count one sale of
the combo, with a component breakdown.

Read first:

- `docs/KITCHEN_STATIONS_V2_PLAN.md` — the v1 station invariants and the
  deferred "multi-station menu items".
- `docs/MENU_VARIANTS_PLAN.md` — the sizes model that just shipped.
- `migrations/013_add_menu_item_variants.sql` — the pattern the new table copies.
- `app/api/orders.py` — the order transaction and the station routing.

Current schema at plan time: migration 013. This plan shipped as migration **014**
(`014_add_menu_item_components`).

---

## 1. Decisions at a glance

| # | Question | Decision for v1 |
| --- | --- | --- |
| 1 | Components table, JSON on the item, or child items? | **Table `menu_item_components`.** |
| 2 | Fixed combo or build-your-own? | **Fixed.** Build-your-own is deferred. |
| 3 | One combo price or summed with a discount? | **One price**, stored in `menu_items.price`. |
| 4 | Combo with sizes? | **Allowed**, but components stay fixed and `recipe_multiplier` must be **1**. Per-size components are deferred. |
| 5 | Multi-station? | **Yes.** Components expand into flat kitchen lines, one station group per component station. |
| 6 | Inventory? | **Per-component recipe**, deducted by the existing code path, no change to the deduction block. |
| 7 | Receipt shows components? | **No.** The combo prints as one line. The kitchen ticket shows the parts. |
| 8 | Reports? | **Extend Item Sales** (the combo is one row) and add a small **Combo Components** table below it. |

Every decision has a section with the reason below.

---

## 2. What exists today (facts the plan builds on)

| Fact | Where |
| --- | --- |
| A menu item is `menu_items(id, name, price, category, branch_id)`. No type or flag column. | installed schema, used in `app/api/menu.py:200-206` |
| Sizes live in `menu_item_variants` with `recipe_multiplier`, one row per size. The parent price is kept at the lowest active positive size price. | `migrations/013_add_menu_item_variants.sql`, `_sync_parent_price` in `app/api/menu.py:207` |
| One station per menu item: `menu_item_stations`, and the API rejects more than one. | `_resolve_station_ids`, `app/api/menu.py:235-256`, message at `app/api/menu.py:8` |
| The order transaction validates every line against the menu, prices it, and builds `item_units[menu_item_id] += quantity × recipe_multiplier`. | `app/api/orders.py:225-320` |
| Kitchen routing adds `station_code` / `station_name` per line, then groups kitchen lines by `(name, variant_name, station_code, station_name)`. | `app/api/orders.py:466-497` |
| `station_status` is a map keyed by **station code**, built from the routed lines. | `app/api/orders.py:508-512` |
| `daily_sales.items` holds `{id, name, price, quantity, category, variant_id?, variant_name?}`. | `app/api/orders.py:305-315` |
| Stock comes off `recipe_ingredients` for every id in `item_units`, in one query. | `app/api/orders.py:643-680` |
| The station delete guard counts open tickets by `items[].station_code` and by the `station_status` key. | `app/api/kitchen_stations.py:82-95` |
| The KDS station view filters lines by `line.station_code`, and the group status comes from the map. | `static/js/features/20-kds-station-tabs.js:78-101` |
| The station print and the station view use the same per-line filter. | `static/js/features/10-pos-inventory.js:2189-2210` |
| The payment summary and the kitchen summary group cart lines by item id + size. | `static/js/features/11-customers-payments.js:1301`, `:2480` |
| There are 99 routes, pinned in a test. | `tests/test_url_map.py:47` |

Two facts matter most:

1. The station layer is **already multi-group**. `station_status` holds a key per
   station code, `derive_order_status` reads all values, and the KDS tabs and
   the delete guard read the map. Nothing there assumes one station per ticket.
2. The one-station rule is enforced in **one place only**: `_resolve_station_ids`
   for `menu_item_stations`. A combo does not go through that rule, because a
   combo's stations come from its components, not from `menu_item_stations`.

---

## 3. Data model

### 3.1 Options

| Option | Strengths | Problems |
| --- | --- | --- |
| **JSONB `menu_items.components`** | No migration for the table, one write. | No foreign key, so a deleted component leaves a ghost. No cheap "which combos use Fries?". Two writers (item save, components save) can overwrite each other. Validation lives only in Python. |
| **Child `menu_items` rows** (each part is a real item, the combo points at them) | Reuses pricing and recipes. | The child rows appear in the POS grid, Menu Management and reports unless every reader filters them. Names get duplicated ("Fries (Combo)"). Deleting the parent is ambiguous. |
| **Table `menu_item_components`** | Foreign keys both ways, `ON DELETE CASCADE`, branch scoping, one query per list, and the same shape as `menu_item_variants`. | One more table and one more route. |

### 3.2 Recommendation: table

```sql
-- Migration 014_add_menu_item_components.sql
CREATE TABLE IF NOT EXISTS menu_item_components (
    id SERIAL PRIMARY KEY,
    combo_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    component_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    quantity DECIMAL(8,3) NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT menu_item_components_not_self CHECK (combo_item_id <> component_item_id),
    CONSTRAINT menu_item_components_quantity CHECK (quantity > 0),
    CONSTRAINT uq_menu_item_components UNIQUE (combo_item_id, component_item_id)
);

CREATE INDEX IF NOT EXISTS idx_menu_item_components_combo
    ON menu_item_components (combo_item_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_menu_item_components_component
    ON menu_item_components (component_item_id);
```

Rules the API enforces on top of the constraints:

- A component must exist in the same branch.
- A component must not be a combo itself (no nesting in v1). One level only.
- A component row with `ON DELETE CASCADE` means deleting Fries removes it from
  every combo. The combo then has fewer parts. **Recommendation:** block the
  delete of a menu item that is used as a component, with a message that names
  the combos. Same shape as the station delete guard. This is safer than
  silently changing a combo.
- Maximum 20 components per combo (same limit idea as `MAX_VARIANTS`).
- `sort_order` is the list position, exactly like sizes.

### 3.3 Is a combo a new type or a flag?

**Neither.** A menu item **is** a combo when `menu_item_components` has rows for
it. The API adds a derived `has_components: true` and a `components` array to
`GET /api/menu-items`.

Why no `type` column: a flag and the rows can disagree. Rows are the single
source of truth, and the UI, the order code and the reports all read rows. A
combos category was also considered and rejected: categories are a fixed list
(`app/api/menu.py:373`) used by the category chart, and a combo that is a drink
plus a side has no honest category. A combo keeps a normal category.

### 3.4 Component quantity

Fixed at `1` per component when created, editable in the dialog, `DECIMAL(8,3)`
so "1.5 portions of rice" is possible later without a migration. The API accepts
`0 < quantity <= 99`.

---

## 4. Fixed vs build-your-own

**v1 is fixed.** "Coke + Fries" always contains 1 Coke and 1 Fries.

Build-your-own ("pick any drink + any side") needs a choice group model
(`combo_groups`, `combo_group_options`, a POS picker, per-choice pricing, per
choice stock). That is a second project. Note it in §17 and stop.

A fixed combo already covers most real menus: lunch deals, kids' meals, beer +
nyama platters.

---

## 5. Pricing

**One combo price**, stored in `menu_items.price`. The manager types it in the
add form and in the Components dialog preview. The component prices are **not**
summed and **not** stored on the order line.

Why: the customer pays one price. Summing means the price changes when a
component's price changes, which surprises the manager and breaks old receipts.
A "combo discount %" is a pricing engine; defer it (§17).

Display rule: the manager dialog shows the component list with the a-la-carte
sum in muted text ("Parts cost KSh 400, combo KSh 350, you save KSh 50"). This is
a hint only, never used in a calculation.

### 5.1 A combo with sizes

Allowed. The existing rule applies unchanged: `menu_items.price` equals the
lowest active positive size price (`_sync_parent_price`, `app/api/menu.py:207`).
The manager sets one combo price per size in the sizes dialog.

---

## 6. Sizes on a combo — how the two features compose

**Components are fixed per combo, not per size. `recipe_multiplier` must be 1 on
a combo's sizes.**

Reasons:

- The multiplier means "how much of the parent recipe this size uses"
  (`migrations/013_add_menu_item_variants.sql`, header comment). A combo has no
  own recipe. Its stock comes from the components.
- If the multiplier were applied to every component, "Small Combo" at 0.5 would
  deduct half a Coke. If it were ignored, the field would lie.
- So the API rejects a non-1 multiplier on a combo size with a clear message:
  "A combo size changes the price only. Set the recipe multiplier to 1."
  The variants dialog shows the multiplier as read-only 1 for a combo, with this
  copy under the list: **"Sizes change the price only; the parts stay the same."**
  The column stays, so the table does not change shape.

Consequence to state plainly: **"Large Combo" cannot mean "large fries" in v1.**
It means the same parts at a higher price. Per-size components are deferred
(§17), and that is the honest limit of this step.

---

## 7. Order line expansion

### 7.1 Who expands

**The server.** The client sends the combo `id` and, if it has sizes,
`variant_id`. It never sends components. A client that sends components is
ignored (the fields are dropped), for the same reason the server ignores the
client's price: the server owns pricing and stock.

### 7.2 The exact shapes

`daily_sales.items` — one line per combo, with the parts inside:

```json
{
  "id": 42,
  "name": "Coke + Fries",
  "price": 350.0,
  "quantity": 1,
  "category": "Mains",
  "combo_components": [
    { "id": 7, "name": "Coke",  "quantity": 1, "station_code": "BAR",   "station_name": "Bar" },
    { "id": 9, "name": "Fries", "quantity": 1, "station_code": "GRILL", "station_name": "Grill" }
  ]
}
```

- `price` is the combo price. `quantity` is how many combos.
- A component carries **no price**. There is nothing to add up by mistake.
- A combo with sizes also carries `variant_id` and `variant_name`, exactly like a
  plain size line.
- The combo line does **not** carry `station_code`; a combo has no single
  station. Readers that expect one must handle the absent field (see §8).

`kitchen_orders.items` — **flat, expanded lines**, one per component per station:

```json
[
  { "name": "Coke",  "quantity": 1, "station_code": "BAR",   "station_name": "Bar",   "combo_name": "Coke + Fries", "combo_quantity": 1 },
  { "name": "Fries", "quantity": 1, "station_code": "GRILL", "station_name": "Grill", "combo_name": "Coke + Fries", "combo_quantity": 1 }
]
```

- The combo name is **not** a kitchen line of its own. Each station makes only
  its part. A "Coke + Fries" line on the pass would be noise.
- `combo_quantity` is how many combos, so a station can read "2 × Fries (in 1
  Coke + Fries Combo)".
- A plain item asked for twice, plus the same item inside a combo, stays two
  lines: the grouping key gains `combo_name`.
- `combo_name` and `combo_quantity` are **omitted** on a plain line, exactly as
  `variant_name` is omitted today (`app/api/orders.py:499-505`). A plain order
  therefore keeps byte-identical `kitchen_orders.items`. No empty
  `combo_name: ""` key is written.

Why flat lines, and not nested components inside a kitchen line: every existing
reader of `kitchen_orders.items` reads `line.station_code` at the top level —
the station delete guard (`app/api/kitchen_stations.py:88-94`), the KDS filter
(`20-kds-station-tabs.js:85`), the station print
(`10-pos-inventory.js:2189`). Flat lines keep all three working with **no code
change**.

### 7.3 The code path in `POST /api/orders`

1. Load components for the ordered items in one query (join `menu_items` for the
   component name and, through `menu_item_stations`, its station).
2. In the validation loop (`app/api/orders.py:229-318`), when the item has
   component rows:
   - price it from `menu_items.price` (or the size price),
   - append the combo line with `combo_components`,
   - **also** add each component to `item_units`:
     `item_units[component_id] += quantity × component.quantity`. This is the
     whole stock change for a combo (§9).
   - apply the component's recipe multiplier? No — components are sold at their
     natural recipe quantity, and a combo size has multiplier 1.
3. `attach_stations` (`app/kitchen_routing.py:53`) runs on the **flat expanded
   list**: real items plus component lines. A component line gets the station of
   the component menu item. The combo parent never reaches it.
4. Group kitchen lines by `(name, variant_name, station_code, station_name,
   combo_name)` and build `station_status` from the resulting codes, as today
   (`app/api/orders.py:490-512`).
5. `daily_sales.items` stores `validated_items` (the combo lines), unchanged
   (`app/api/orders.py:548`).

---

## 8. Kitchen stations — the main decision

**A combo creates one station group per component station.** This is the
"multi-station menu item" case that `docs/KITCHEN_STATIONS_V2_PLAN.md` §9
deferred. We take it, but in the narrowest form: the many stations come from the
parts of one combo, not from one menu item being placed on several stations by
hand.

### 8.1 What changes and what does not

| v1 invariant | Effect of this plan |
| --- | --- |
| 1. One station per menu item | **Kept for menu items.** `menu_item_stations` is untouched and `_resolve_station_ids` keeps rejecting two rows. A combo's station rows are ignored for routing; it routes through its components. |
| 2. `station_status` keyed by code | **Kept.** The map is built from the expanded lines, so a combo adds one key per component station. |
| 3. Old tickets always show | **Kept.** `normalise_station_status` is unchanged. Tickets made before this feature have no component lines and read as today. |
| 4. Derived status is authoritative | **Kept.** `derive_order_status` is unchanged. With two groups, "ready" needs both. |
| 5. Auto-complete only when all groups are ready | **Kept, and it is the right behaviour:** the bar and the fryer must both press ready before the ticket closes. |
| 6. Single-station restaurants see no change | **Kept.** A combo whose parts all route to the one station produces one group. |
| 7. Branch scoping | New table has `branch_id`; every query filters on it. |
| 8. Existing permissions | `menu.edit` for the components dialog; `pos.process_payment` for the order. No new permission. |

No change is needed in `derive_order_status`, `normalise_station_status`,
`PUT /api/kitchen-orders/<id>/status`, the delete guard, the KDS tabs, the timer,
or the station print. That is the strongest argument for flat expansion.

### 8.2 Two things that must be written down

1. **`station_status` can now hold two keys for a one-tile sale.** The KDS "Ready
   x/y" label counts codes (`20-kds-station-tabs.js:104`), so a combo shows
   "Ready 0/2" on the All view. That is correct and needs no change.
2. **The station delete guard keeps working, and gains meaning.** Deleting GRILL
   is refused while an open ticket contains a Fries component routed there,
   because the expanded line carries `station_code: "GRILL"`. Nothing to change,
   but a test must prove it.

### 8.3 A combo with no station on a component

A component with no `menu_item_stations` row falls back to the branch default
station, through the existing `attach_stations` default. No special case.

---

## 9. Inventory deduction

**Deduct each component's own recipe.** A combo has no recipe of its own.

How, with almost no new code: the deduction block (`app/api/orders.py:643-740`)
already loops over `item_units`, fetches `recipe_ingredients` for those ids in
one query, and deducts. If the combo line adds its components to `item_units`
(§7.3 step 2), the existing block does the rest:

- `1 × Coke + 1 × Fries` → `item_units = {coke_id: 1, fries_id: 1}` → the Coke
  recipe and the Fries recipe come off once each.
- Two combos → 2 of each, because `quantity × component.quantity`.
- A combo whose parts share an ingredient (both use cooking oil) adds up in
  `ingredient_requirements`, as it already does for two lines of the same item.

Rules:

- A combo must **not** have its own `recipe_ingredients` rows. The ingredient
  add route (`POST /api/menu-items/<id>/ingredients`, `app/api/menu.py:719`)
  returns 400 for a combo: "A combo uses its components' recipes."
  Menu Management hides the Recipe button on a combo row.
- The **combo's own stock is irrelevant**: a combo is not an inventory item.
- A component that is itself a combo is rejected at save time (§3.2), so stock
  never has to recurse.
- Size multiplier: 1 on combos (§6), so it does not enter this path. If per-size
  components ever ship, the component quantity gains the multiplier there, in
  one place.

---

## 10. POS flow

- **Tile.** Name, combo price (or "From KSh 350" when it has sizes, as sizes
  already do), plus a small neutral **"Combo"** chip. No new tile style.
  A combo whose components are all inactive or out of stock is shown as
  unavailable, using the same rule as a fully switched-off size. **Recommendation
  for v1: skip the availability scan** — it needs a stock read per component per
  tile. Note it in §17 instead, and keep the tile rule simple: the combo is
  available when it is on the menu.
- **Tap.** No sizes → one cart line, done. Sizes → the existing size chooser
  (`10-pos-inventory.js:215`), then one cart line with both `variant_id` and the
  combo.
- **Cart.** One line: "Coke + Fries Combo — KSh 350". The cart does **not** list
  the parts. The parts are a kitchen concern. A muted hint "2 items" is optional
  and can be left out for v1.
- **Remove.** Removing the line removes the whole combo. There is nothing extra
  to undo, because the parts only exist on the order line, not in the cart.
- **Totals.** The line price counts once, so cart totals, VAT and the payment
  summary need no change (`11-customers-payments.js:1301` keys on item id and
  size; a combo behaves like a plain item there).
- **Search and category filters.** No change: a combo is a normal menu row.

The client sends `{id, name, price, quantity, variant_id?}` exactly as today.
`name` is not trusted, and `price` is ignored by the server.

---

## 11. Kitchen ticket and receipts

| Output | What it shows |
| --- | --- |
| **Customer receipt** | One line: "Coke + Fries Combo — KSh 350". **No component list.** At 58 mm there is no room, and the customer bought one thing. If a manager asks later, add a muted parts line behind a setting (deferred). |
| **Kitchen ticket, All view** | One line per component, with the station chip and the combo tag: "1 × Fries `Grill` — in Coke + Fries Combo". |
| **Kitchen ticket, one station** | Only that station's lines. The Bar ticket shows Coke; the Grill ticket shows Fries. The existing filter gives this for free. |
| **Station view print** | Same lines as that station's view (`10-pos-inventory.js:2200-2214`). The printed ticket gets a station header, as today. |
| **KDS card** | Component lines. The card status comes from the station group, so the Bar can close its part while the Grill still cooks. |

The KDS label function `orderLineLabel` (`10-pos-inventory.js:203`) gains a
`combo_name` suffix, so a line reads "Fries — in Coke + Fries Combo". This is a
label change only.

---

## 12. Reports

- **Totals, top products, category revenue: unchanged.** The combo is one line
  with one price, so "Coke + Fries" is one row, one sale, one revenue. The
  components are not counted as sold items. This is the same rule that keeps
  sizes from crowding out dishes (`docs/MENU_VARIANTS_PLAN.md` §10.1).
- **Item Sales table: extend, do not duplicate.** The combo appears as one row
  with Variant `—` (or its size) and the combo revenue. `buildItemSalesRows`
  (`static/js/features/05-hardware-reports.js`) reads `sale.items`, so it needs
  no change: the combo line already carries name, price and quantity.
- **New "Combo Components" table**, below Item Sales, built on the client from
  `sale.items[].combo_components`:

  | Combo | Component | Units | Combos sold |
  | --- | --- | --- | --- |
  | Coke + Fries | Fries | 12 | 12 |
  | Coke + Fries | Coke | 11 | 11 |

  `Units` = `combo quantity × component quantity`. `Combos sold` = the times the
  combo sold with that part. Sorted by `Combos sold`, then units, top 20.
  **No revenue column**, because splitting the combo price across parts invents
  numbers. A muted note under the table says so.

  Why a second table, not more rows in Item Sales: Item Sales ranks products by
  revenue. Component rows have no revenue, so folding them in would break the
  sort and the "Share of sales" column.
- **Exports.** The export store already carries a second block
  (`setReportItemSalesData` / `reportData.itemSales`). Add a third in the same
  shape: `reportData.comboComponents`, written by the new table's renderer, and
  appended by CSV, Excel and PDF after the Item Sales block. One helper, three
  call sites, same as today.

---

## 13. Manager UI (Menu Management)

Small, and modelled on the sizes dialog that just shipped:

- **Add New Menu Item** form: a "Combo parts" block under the sizes block.
  Rows: component select (menu items without components), quantity, remove.
  A hint: "A combo is sold at one price. Its parts come off their own recipes."
  `POST /api/menu-items` accepts `components: [{component_item_id, quantity}]`.
- **Row on the item list:** neutral badge "Combo · 2 parts" next to the sizes
  badge, and a **Parts** button next to Variants. The Recipe button is hidden on
  a combo.
- **`#menu-item-components-modal`** (child of Menu Management, opened through
  `ModalManager`, same stack pair as Variants): the item name, the part rows,
  an a-la-carte total hint, the combo price field, Cancel and Save. Save replaces
  the whole list through `PUT /api/menu-items/<id>/components`.
- **Sizes dialog:** for a combo, the multiplier input is fixed at 1 and read-only,
  with the message from §6.
- i18n keys in en/sw/fr (`combo`, `comboParts`, `addPart`, `partItem`,
  `partQuantity`, `comboPrice`, `comboPartsHint`, `comboUsesComponentRecipes`).
  A parity test already guards the three blocks.

The station dialog stays as it is. A combo has no station of its own; the dialog
shows a hint ("Stations come from the parts") when the item is a combo.

---

## 14. API

| Route | Change |
| --- | --- |
| `GET /api/menu-items` | Each item gains `components: [{id, component_item_id, name, quantity, sort_order}]` and `has_components`. One extra query per branch for the whole list, not per item (same pattern as `_variants_by_item`, `app/api/menu.py:32`). |
| `POST /api/menu-items` | Accepts `components: [{component_item_id, quantity}]`. Validated before any write, inside the same transaction. |
| `PUT /api/menu-items/<id>/components` | **New.** Replaces the whole list, like `PUT .../variants`. Needs `menu.edit`. |
| `POST /api/orders` | Expands a combo (§7). Ignores any client-sent components. |
| `POST /api/menu-items/<id>/ingredients` | Returns 400 for a combo. |
| `DELETE /api/menu-items/<id>` | Returns 400 when the item is used by a combo, naming the combos. |
| `PUT /api/menu-items/<id>/variants` | Returns 400 for a combo size with `recipe_multiplier != 1`. |

**Route count: 99 → 100.** That is deliberate: the components dialog needs its
own write, and folding it into `POST /api/menu-items` (create only) or into the
stations route would make both worse. `tests/test_url_map.py:47` and the
`tests/url_map_snapshot.txt` must be updated in the same commit as the route.

Permissions: `menu.view` to read, `menu.create` / `menu.edit` to write. No new
permission. Anyone who may edit a menu may edit a combo's parts.

---

## 15. Compatibility

- **Old orders** have no `combo_components`. Every reader treats a missing key as
  "no parts": the Combo Components table shows nothing, Item Sales is unchanged,
  the KDS and the receipt read the line as today.
- **Old menu items** have no component rows, so they are not combos and every
  code path is identical.
- **Old size rows** on a normal item keep their multiplier; only combo sizes are
  forced to 1, checked at write time.
- **Existing tickets** keep their `station_status` and their flat lines. The
  routing change only affects new orders.
- **Renaming or deleting a component** does not rewrite history: the order line
  stores the component name at sale time, the same rule sizes already use.
- **A combo price change** does not touch old sales.

---

## 16. Tests

### 16.1 Existing checks that need care

| Test / check | Risk |
| --- | --- |
| `tests/test_sales_phase3.py` | Order totals and `daily_sales.items` shape. A combo adds a key; the shape must stay valid JSON and totals must not change. |
| `tests/test_inventory_phase4.py` | Deduction counts. A combo must deduct both recipes exactly once. New case here. |
| `tests/test_order_station_routing_phase5.py` | The grouping key changes (`combo_name`). Plain orders must produce byte-identical kitchen lines. |
| `tests/test_url_map.py:47` | Route count 99 → 100, plus `tests/url_map_snapshot.txt`. |
| `tests/test_menu_variants_*` | The variants route gains a combo check; plain items unchanged. |
| `tests/browser/kds_station_tabs.js` | Must stay green. Add a combo case: two groups, two tabs, Ready 0/2. |
| `tests/browser/kitchen_print.js` | Station print of a combo shows only that station's part. |
| `tests/browser/receipt_totals.js` | The receipt prints the combo once, with no parts. |
| `tests/browser/reports_item_sales.js` | Combo rows appear once, with `—` or the size. |
| `tests/browser/menu_manager_empty.js` | Row markup gains a Parts button; the check already tolerates extra buttons but must be run. |
| `tests/browser/modal_stack.js` | Add the pair `menu-management-modal -> menu-item-components-modal`. |
| `tests/browser/a11y_audit.js` | New inputs and the new modal need labels; the modal must fit 360–1920. |

### 16.2 New checks

| File | What it proves |
| --- | --- |
| `tests/test_combo_components_phase1.py` (unit) | Migration 014 applies; the table constraints hold (no self-reference, quantity > 0, unique pair). |
| `tests/test_combo_api_phase2.py` (unit) | `POST` / `PUT` components: validation messages, branch scoping, replace semantics, 20-part limit, no nesting, delete guard for a used component, recipe rejected on a combo. |
| `tests/test_combo_order_phase3.py` (unit) | `POST /api/orders` with a combo: one sale line, combo price, components inside, two kitchen lines with two stations, `station_status` with two keys, both recipes deducted, insufficient stock on a part fails the whole order. |
| `tests/browser/combos_manager.js` | Add form parts block, the Parts dialog, badges and the price hint, at 1440 and 360. |
| `tests/browser/combos_pos.js` | Tile with the Combo chip, one cart line, a size chooser when the combo has sizes, one order posted with no components in the payload. |
| `tests/browser/combos_kitchen.js` | Two station tickets for one combo; All view shows both with the combo tag; station view shows one; timer needs both ready. |
| `tests/browser/reports_combo_components.js` | The Combo Components table, its export block, and Item Sales counting the combo once. |

---

## 17. Ordered, shippable steps

Each step ends with the unit suite, the browser suite, a screenshot where it has
UI, and its own commit.

**Step 1 — Schema.** Migration 014, the table, indexes, constraints, the
`schema.sql` twin for fresh installs, and a unit test that applies it.
No behaviour change. *(small)*

**Step 2 — Manager API.** `components` on `GET`, `POST` accepts parts,
`PUT /api/menu-items/<id>/components`, all the validation from §3.2, the recipe
and delete guards. Route count 99 → 100 with the snapshot update. *(medium)*

**Step 3 — Order expansion and stock.** `POST /api/orders` expands a combo into
the sale line plus flat kitchen lines plus the components in `item_units`.
Unit tests for totals, stations and deduction. No UI yet, so a combo can only be
built through the API. *(medium — the core step)*

**Step 4 — Kitchen.** `combo_name` in the grouping key, the label suffix, the
station print and the KDS tag. Browser checks for two-station tickets and the
timer. *(medium)*

**Step 5 — Manager UI.** The add-form parts block, the Parts dialog, the badge,
the hidden Recipe button, the read-only multiplier on a combo size, i18n,
`modal_stack.js` pair, a11y labels. *(medium)*

**Step 6 — POS.** The Combo chip, the tap path, the cart line, the size chooser
for a combo. Browser check. *(small)*

**Step 7 — Reports.** The Combo Components table, its export block, the receipt
test, the Item Sales check. *(small)*

Rough size: steps 1–3 are the real work. Steps 4–7 are each a day of careful
edits with tests.

### Deferred beyond this plan

- Build-your-own combos (choice groups).
- Combo discount % or "sum of parts" pricing.
- Per-size components ("Large Combo = large fries").
- Combo-specific station override (send every part to one pass).
- Availability scan of parts on the POS tile.
- Combo image, barcode or kitchen prep timer.
- Nested combos (a combo inside a combo).
- Splitting a combo quantity across stations.

---

## 18. Where the current code contradicts or constrains this plan

Call these out in review; each one is a decision to accept, not an accident.

1. **Kitchen grouping key has no combo slot.**
   `app/api/orders.py:490-497` keys on
   `(name, variant_name, station_code, station_name)`. Adding `combo_name` is a
   change to a line other tests assert on. Accept: the key gains one field, and
   plain items keep an empty one.
2. **The combo parent would otherwise get a kitchen line.**
   `attach_stations` (`app/kitchen_routing.py:53-70`) runs over all validated
   lines. If the combo line is passed through it, the pass gets a "Coke + Fries"
   line with no station (or the default station) that nobody should cook.
   The plan therefore passes **only the expanded component lines** to
   `attach_stations`, not the sale lines.
3. **`item_units` is keyed by menu item and is the whole stock story.**
   `app/api/orders.py:225`, `:302`, `:643`. A combo must add its components
   there. If a later change ever routes stock by order line instead, the combo
   expansion has to move with it.
4. **The one-station rule lives in the menu API, not in the order API.**
   `_resolve_station_ids`, `app/api/menu.py:235-256`, message at
   `app/api/menu.py:8`. A combo is unaffected only because routing reads the
   components' `menu_item_stations` rows directly. Do not "fix" a combo by giving
   it two stations through that route — the route must keep rejecting it.
5. **`station_status` gains keys per component station.**
   `app/api/orders.py:508-512` already supports this. The consequence is new, not
   the mechanism: one till tap can now produce two station groups.    The KDS
   "Ready x/y" count (`20-kds-station-tabs.js:104`) and the timer guard read the
   map, so both are correct without change — but they must be tested with a combo.
6. **The delete guard reads `items[].station_code` at the top level.**
   `app/api/kitchen_stations.py:88-94`. Nested components would be invisible to
   it, and a station could be deleted while an open combo ticket still needs it.
   Flat expansion is what keeps the guard honest.
7. **The sale line's `price` is the only revenue source.**
   `app/api/orders.py:305-315`, `static/js/features/05-hardware-reports.js`
   (`buildItemSalesRows`). Components carrying no price is the rule that keeps
   totals and reports correct. Do not add component prices later without a
   matching aggregation change.
8. **`recipe_ingredients` is keyed by `menu_item_id`.**
   `app/api/orders.py:653-666`. A combo with its own recipe rows would deduct
   twice (parent + components). Hence the 400 on the ingredient route for a combo.
9. **The receipt prints `daily_sales.items` lines.**
   `static/js/features/11-customers-payments.js:1301`, `:2478`. `combo_components`
   would print if a template started rendering it; keep the receipt template to
   name + size.
10. **Route count is pinned at 99, and the snapshot file is committed.**
    `tests/test_url_map.py:47`, `tests/url_map_snapshot.txt`. One new route means
    a deliberate snapshot update in the same commit.

---

## 19. Open questions for review

1. **Menu category for combos.** This plan keeps the normal category list. Do you
   want a "Combos" category instead? It needs a change to
   `app/api/menu.py:373`, i18n, and the category chart, and a combo that is a
   drink plus a side does not fit it.
2. **Delete guard or cascade for a used component.** This plan blocks the delete
   of a menu item that is used by a combo, and names the combos. The alternative
   is `ON DELETE CASCADE`, which silently shrinks the combo.
3. **Receipt parts line.** Not in v1. Confirm that the customer receipt shows the
   combo only.
4. **Availability of a combo whose part is out of stock.** v1 does not check. Do
   you want the till to refuse the combo, or let it sell and let the stock check
   fail at payment? (Today an out-of-stock item fails at payment with
   "Insufficient stock".)
5. **Component quantity above 1** ("2 × Coke in one combo"). The schema allows
   it and the dialog offers it. Keep, or fix every part at 1 for v1?
