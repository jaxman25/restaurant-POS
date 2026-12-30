# Kitchen Stations v2 — deferred features plan

Status: **shipped, except Phase D.** Phases A, B1, B2, C1 and C2 are built and
committed (migrations **015**, **016**, **017**, **018**). Phase D (quantity
split across stations) is **parked** and not built. The rest of this document
records the original design for reference.

- Shipped migrations: A2 category routing (**015**), B1 station printer fields
  (**016**), B2 user default station (**017**), C1 station timer events
  (**018**). C2 added no migration (no 019).
- B1 note: **print preview only** — physical printer output is not verified.
- Current schema is at **migration 018**. Phase D would use **019** if built.
- These features are **optional**. A restaurant with one station never sees any
  of them. v1 stays the default and the only behaviour a fresh install needs.
- Each feature gets its own cycle: **plan first, build, verify, commit**. Do not
  merge two features into one step.
- Read "Rules that must not be broken" before any design work.

---

## 1. Current v1 state (what shipped in steps 1–7)

| Area | What exists now |
| --- | --- |
| Schema | Migration **011** adds `kitchen_stations` (one default per branch, unique name and code per branch) and `menu_item_stations` (menu item → station join). Migration **012** adds `kitchen_orders.station_status JSONB`, default `{}`. |
| Station CRUD | `app/api/kitchen_stations.py`: `GET/POST /api/kitchen-stations`, `PUT/DELETE /api/kitchen-stations/<id>`. Managing needs `settings.kitchen_stations`. Delete is guarded by menu items and open tickets, matched **by station code**. |
| Settings UI | `static/js/features/19-kitchen-stations-ui.js` — add, rename, reorder, set default, delete. Uses the shared card/header/modal conventions. |
| Menu mapping | One station per menu item, edited from Menu Management (per-item "Stations" dialog). New items default to the branch default station. |
| Order lines | `app/kitchen_routing.py:attach_stations` adds `station_code` and `station_name` to each order line. `app/api/orders.py` groups kitchen lines by `(name, station_code)`. |
| Station status | `station_status` is a map keyed by **station code** (never id). `derive_order_status` turns the map into the ticket status: all done → `completed`, all ready/done → `ready`, any started → `preparing`, else `new`. |
| Status API | `PUT /api/kitchen-orders/<id>/status` accepts a station code, writes that key, then stores the derived status. Needs `kitchen.update_status`. |
| KDS | Station tabs above the grid (`static/js/features/20-kds-station-tabs.js`). Neutral pills, blue active pill, hidden with one active station. Per-branch `sessionStorage` key. "All" view shows station chips and "Ready 1/2 stations"; a station view shows only that station's lines and scopes the buttons. |
| Timer guard | The 5-minute auto-complete PUT completes only when every station group is ready. Dev override: `KDS_AUTO_COMPLETE_MS` (default 300000) and `?kds_auto_complete_ms=`, localhost only. |
| Legacy fallback | Old tickets have no station on their lines and an empty map. At read time they get the branch default station and their own status, so they are never hidden. |
| Tests | Unit: `tests/test_kitchen_stations_phase12.py`, `tests/test_menu_item_stations_phase4.py`, `tests/test_order_station_routing_phase5.py`, plus `tests/test_permissions.py` and `tests/test_url_map.py` (route count pinned at **104** after v2). Browser: `kitchen_stations.js`, `menu_station_mapping.js`, `kds_station_tabs.js`, `kds_timer.js`, `kitchen_print.js`, `receipt_totals.js`. |

Known v1 limitations (already in `README.md`): one station per menu item, no
per-station printer routing, no per-station logins, test runs leave orders in the
dev database.

---

## 2. Rules that must not be broken

These are v1 invariants. Any v2 feature that violates one needs an explicit
decision and an entry in `docs/BUG_FIXES.md`.

1. **One station per menu item.** `menu_item_stations` may hold many rows per
   item, but v1 code reads one. Any feature that needs more must say so and
   update every reader.
2. **`station_status` is keyed by station code, not id.** The delete guard in
   `app/api/kitchen_stations.py` matches `items[].station_code` and the map key
   by code. Ids would silently break the guard.
3. **Old tickets always show.** Empty map → branch default station and the
   ticket's own status, filled at read time (`normalise_station_status`). Never
   filter a ticket out because it has no station key.
4. **Derived order status stays authoritative.** `derive_order_status` computes
   the ticket status from the map. Do not write a ticket status that contradicts
   the map.
5. **The auto-complete timer completes only when all station groups are ready.**
   The client timer may persist the completion, but the all-ready test stays in
   one place (`allStationGroupsReady` / the shared PUT).
6. **Single-station restaurants see no change.** With one active station the KDS
   hides the tabs, the receipt adds nothing, and the order flow is identical.
7. **Branch scoping everywhere.** Every new table and route carries
   `branch_id` and filters on the session branch.
8. **Permission checks use the existing model.** Reuse
   `settings.kitchen_stations`, `menu.edit`, `kitchen.view_orders`,
   `kitchen.update_status`, `kitchen.print_tickets`, `pos.print_receipt`. Add a
   new permission only if no existing one fits.

---

## 3. Phase A — small, zero-risk

Order: **A1 receipt station names**, then **A2 auto-routing by category**.

### A1. Station names on the customer receipt

**Goal / user story.** "As a manager with a Bar and a Grill, the customer
receipt shows which station prepared each item, so a wrong item can be traced to
a station." Small kitchens that never use it see the receipt exactly as today.

**Data model.** None. `station_code`/`station_name` already live on each order
line. This is **config/API-only** — no migration.

**API.**
- `GET /api/orders` and `GET /api/orders/<id>`: include `station_name` on each
  line when the order has one (the field exists in the stored JSON; make sure
  it is returned, not dropped by a field whitelist).
- New setting, config-only: `restaurant_info.show_station_on_receipt`
  (boolean, default **false**) per branch. Read in the existing
  `GET /api/restaurant-info` payload. No new route.
- Permissions: reading needs `pos.view_orders`; printing needs
  `pos.print_receipt`. No change.

**Frontend.**
- `printReceipt()` in `static/js/features/11-customers-payments.js`: when the
  setting is on and the item has a station, add a small station label under the
  item name (muted text, same row). Do not add columns — the 58 mm layout has no
  room.
- Restaurant Settings modal: one checkbox ("Show kitchen station on receipt"),
  saved with the existing settings form.
- i18n: add the label key next to the existing receipt keys.

**Interaction with v1 rules.** Uses `station_name` as stored; no change to
`station_status`, derived status, timer or tabs. Old tickets have no station on
the line and print as today. Single-station restaurants: hide the setting, or
show it and let the manager decide; the safer v1 rule is to hide it when only one
active station exists.

**Tests likely affected.** `tests/browser/receipt_totals.js` (receipt markup),
`tests/browser/dining_options.js` (receipt path), `tests/test_permissions.py`
(restaurant-info payload), `tests/test_url_map.py` if a route is added (it can
be avoided). Add a browser case in `receipt_totals.js`: multi-station order with
the setting on shows the station name; setting off shows none.

**Risks and open questions.**
- Station name in the customer view may confuse guests. Default off.
- Receipts already fit tightly; long station names must wrap or truncate.
- Should the label show the code (`GRILL`) or the name (`Grill`)? Recommend the
  name, truncated to 12 characters.
- Reprints of old orders must not gain a station label retroactively.

### A2. Auto-routing rules by category

**Goal / user story.** "As a manager, I set Drinks → Bar once, and every new
drink item is routed to the Bar without editing each item." Saves setup time as
the menu grows.

**Data model.** One table, shipped as **migration 015** (013 and 014 were used by
menu variants and combo components):

```
kitchen_station_category_rules
  id            SERIAL PRIMARY KEY
  branch_id     INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE
  category      VARCHAR(60) NOT NULL
  station_id    INTEGER NOT NULL REFERENCES kitchen_stations(id) ON DELETE CASCADE
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  UNIQUE (branch_id, LOWER(category))
```

Category is a string because menu categories are strings, not a lookup table.
The rule is a **default**, not a lock: an explicit `menu_item_stations` row still
wins.

**API.**
- `GET/PUT /api/kitchen-stations/category-rules` (list and replace all) or
  `POST/DELETE /api/kitchen-stations/<id>/categories/<category>`. Prefer the
  simple list + replace, one round trip per save.
- Permission: `settings.kitchen_stations` for write; read joins the existing
  stations GET permission list.
- `app/api/orders.py`: when routing a line whose item has no explicit mapping,
  look up the category rule before falling back to the branch default. Do the
  lookup in `app/kitchen_routing.py` so orders and the menu UI agree.
- `app/api/menu.py`: `POST` (create) and `PUT` (category change) fill the join
  row from the rule when the item has no explicit station. Creating an item
  should also insert its `menu_item_stations` row, as it does today.
- Route count in `tests/test_url_map.py` changes (98 → 99 or more). Update the
  snapshot file `tests/url_map_snapshot.txt`.

**Frontend.**
- Kitchen Stations modal: a "Category routing" section — a row per category with
  a station select and an "unrouted" option.
- Menu Management: item form shows "Station: from category (Bar)" vs an explicit
  choice, so the manager can see where the item will go.

**Interaction with v1 rules.** Rule 1 stays: one station per item. The rule only
decides which station that is. Explicit mappings win; a disappearing rule must
not orphan items — deleting a station already removes its rules by
`ON DELETE CASCADE`, and items keep their explicit rows. Old tickets are
untouched. Single-station restaurants: the section is hidden.

**Tests likely affected.** `tests/test_menu_item_stations_phase4.py`,
`tests/test_order_station_routing_phase5.py`, `tests/test_url_map.py`,
`tests/browser/menu_station_mapping.js`, `tests/browser/kitchen_stations.js`.
New unit test: category rule routes a new item; explicit mapping still wins;
deleting a rule falls back to the default station.

**Risks and open questions.**
- Category strings are free text today. Typo'd categories would silently miss a
  rule; validate against the categories the menu actually uses.
- Changing an item's category later: should the station move? Recommend **no** —
  it would silently reroute live items. Show a hint in the item form instead.
- Do we want more than category (supplier, order type)? Keep v2 to category.

---

## 4. Phase B — medium

Order: **B1 per-station printer routing**, then **B2 per-station KDS device
binding**.

### B1. Per-station printer routing

**Status: built.** Print preview only — physical printer output not verified.
Shipped as migration **016** (the numbers below shifted because 013-015 were used
by menu variants, combos and category routing). `settings.fallback_printer` in
`branches.settings` did not collide with anything: hardware settings live in the
browser's localStorage and `settings.hardware` is only a permission name. The
fallback printer is saved on the existing `PUT /api/kitchen-stations/<id>` route
as `fallback_printer`, so the route count stays 103. Printing splits the preview
per station when a ticket has two or more stations and at least one printer
(station printer or fallback) is set; a station with no printer name uses the
fallback; with no printer at all the ticket prints once as before.

**Goal / user story.** "As a kitchen manager, the Grill ticket prints on the
grill printer and the Bar ticket on the bar printer, so each station gets only
its own paper." Until hardware is wired, the print preview splits the ticket per
station; a station with no printer uses the fallback printer.

**Data model.** Shipped as **migration 016**. Two columns on `kitchen_stations`:

```
printer_name    VARCHAR(120)          -- null = use fallback
printer_type    VARCHAR(20) DEFAULT 'default'  -- e.g. browser print, network
```

and one branch setting `settings.fallback_printer` (config-only, existing
restaurant settings row). A separate table is not needed for one printer per
station; revisit if a station ever needs several.

**API.**
- `GET /api/kitchen-stations` returns the printer fields.
- `PUT /api/kitchen-stations/<id>` accepts them (validate length, trim).
- Permission: `settings.kitchen_stations` to set; `kitchen.print_tickets` to
  print. No new permission.
- Printing itself stays client-side: no new route. `printKitchenTicket` in
  `static/js/features/11-customers-payments.js` takes an optional station filter.

**Frontend.**
- Kitchen Stations modal: printer name field per station and a fallback printer
  field.
- KDS and POS kitchen print: when printing, split lines by station and open one
  preview per station that has lines. Station without a printer → fallback. No
  printer at all → today's single ticket.
- Show the printer name on the print button tooltip so the cook knows where the
  paper goes.

**Interaction with v1 rules.** The print preview is a **view** of the same
ticket; `station_status` does not change. Station-scoped buttons keep working.
Old tickets route by their resolved station at read time. Single-station
restaurants get one printer and no split.

**Tests likely affected.** `tests/browser/kitchen_print.js` (biggest change:
station header and split), `tests/browser/kds_station_tabs.js` (print from a
station view), `tests/browser/kitchen_stations.js` (new fields and validation),
`tests/test_order_station_routing_phase5.py` if printer fields join the payload,
`tests/test_url_map.py` (no new route if PUT is reused).

**Risks and open questions.**
- **Physical printing is untested.** There is no printer in the test
  environment. The doc and the UI must say "print preview only, printer output
  not verified".
- Browser print dialogs cannot pick a printer from JS. Real routing needs a
  local print agent or QZ Tray. Decide before promising anything.
- Fallback printer field name may collide with existing hardware settings; check
  `settings.hardware` first.
- Do receipts and kitchen tickets share hardware config? Keep them separate.

### B2. Per-station KDS device binding / logins

**Goal / user story.** "As a cook, the tablet at the grill opens on the Grill
station, so I do not tap the tab each shift." The default is a convenience; the
cook can still switch.

**Status: built.** Shipped as migration **017** (the numbers below shifted
because 013-016 were used by menu variants, combos, category routing and the
B1 printer columns). `PUT /api/users/<id>` validates `default_station_id`
against the session branch's active stations: a station from another branch or
an inactive station is rejected with a clear message. `GET /api/users`, the
login response and `GET /api/auth/me` return it. The KDS tab precedence is
device choice (sessionStorage `kdsStation:<branchId>`) → user default → first
active station → All; with fewer than two active stations the old screen stays
(no tabs, All lines). A user default only seeds the device key when the device
has no choice; switching tabs is still allowed. Deleting a station clears any
user binding through `ON DELETE SET NULL`, so the display falls back to the
first station or All, never a dangling id.

**Data model.** **Migration 017**. `users.default_station_id INTEGER NULL
REFERENCES kitchen_stations(id) ON DELETE SET NULL`, plus a client-side device
override in `sessionStorage` (already used for the tab choice). No separate
device table in v2.

**API.**
- `PUT /api/users/<id>` accepts `default_station_id`, validated against the
  branch's active stations (permission `users.edit`).
- `GET /api/auth/me` and the login response return it.
- No new route for the device part; the client stores the last choice per branch
  as it does today.

**Frontend.**
- `20-kds-station-tabs.js`: order of precedence **device choice → user default →
  first station → All**. A station is picked, never restricted.
- Settings → Users: a "Default station" select.
- KDS tab bar gains nothing new; the right tab is simply active.

**Interaction with v1 rules.** `kdsStation:<branchId>` storage key stays; the
user default only seeds it. Switching is still allowed, so no permission
redesign. A binding to a deleted station falls back to All. Single-station
restaurants never see tabs, so binding does nothing.

**Tests likely affected.** `tests/browser/kds_station_tabs.js` (precedence and
reload), `tests/browser/kds_timer.js` (station view still scoped),
`tests/browser/kitchen_stations.js` (delete a bound station),
`tests/test_permissions.py`, `tests/test_url_map.py` (no new route).

**Risks and open questions.**
- "Default + can switch" (recommended) vs "restrict to station": restriction
  needs a permission story and would hide tickets, so avoid it in v2.
- A shared tablet plus per-user bindings fight each other. Device choice wins,
  which is predictable.
- What happens when two users share a device? Last device choice wins; the user
  default is a seed only.

---

## 5. Phase C — medium, in two steps

Order: **C1 prep timers**, then **C2 per-station analytics**. C2 comes second
because it reads the timestamps C1 writes.

### C1. Prep timers per station

**Status: built.** Shipped as migration **018** (016 and 017 were used by B1
and B2). `kitchen_station_events` stores `order_id`, `branch_id`,
`station_code`, `event` (`started | ready | completed | reopened`) and
`created_at`, with indexes on `(order_id, station_code)` and
`(branch_id, created_at)`. The status PUT writes one event row in the same
transaction as the `station_status` map update, only when a status really
changes: `new` writes none, `preparing` writes `started` (or `reopened` from a
ready/done group), `ready` writes `ready`, and `completed`/`done` write
`completed`. A repeated ready writes nothing. `GET /api/kitchen-orders`
returns `station_events` per station code only with `?with_timers=1`, plus
`server_time`; old tickets get an empty map, not an error. The KDS shows a
timer line per station group: "waiting mm:ss" while new (from
`kitchen_orders.created_at`), "prep mm:ss" while preparing (from the latest
started/reopened event), and a frozen "prep mm:ss" once ready (ready event
minus start). The 30 s tick pauses when the tab is hidden. Timers are display
only: the 5-minute auto-complete guard still reads the map and is unchanged.
`station_status` keeps only status strings. Single-station restaurants keep the
timer off by default as well: with fewer than two active stations the KDS
shows no timer line, so the old screen is unchanged.

**Goal / user story.** "As a cook, each station group shows how long it has been
waiting and how long it took to become ready, so slow tickets are visible."
Managers later use the same data for analytics.

**Data model.** Do **not** stuff timestamps into `station_status`; the map holds
status strings and would become unreadable. Add **migration 018** (016 and 017
were used by B1 and B2):

```
kitchen_station_events
  id             SERIAL PRIMARY KEY
  order_id       INTEGER NOT NULL REFERENCES kitchen_orders(id) ON DELETE CASCADE
  branch_id      INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE
  station_code   VARCHAR(20) NOT NULL
  event          VARCHAR(20) NOT NULL   -- started | ready | completed | reopened
  created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  INDEX (order_id, station_code), INDEX (branch_id, created_at)
```

Timers themselves need no column: the KDS uses `kitchen_orders.created_at` for
"waiting" and the `started` event for "prep time". Keep the map as the current
state; the event table is history.

**API.**
- `PUT /api/kitchen-orders/<id>/status` writes one event row in the same
  transaction as the map update. Permission unchanged (`kitchen.update_status`).
- `GET /api/kitchen-orders` returns `station_events` per code only if asked
  (`?with_timers=1`) to keep the poll payload small.
- No new route needed; bump `tests/test_url_map.py` only if that changes.

**Frontend.**
- `renderKitchenOrders`: a timer line per station group — "waiting 12:41" while
  `new`, "prep 6:12" once started, frozen when `ready`.
- Client tick every 30 s, paused when the tab is hidden (the app already pauses
  polling that way).
- Do not use the timer for auto-complete; the 5-minute guard stays authoritative.

**Interaction with v1 rules.** `station_status` keeps the state; events are
append-only history. Derived status untouched. Late writes and double taps must
not duplicate events — the API writes an event only when the status actually
changes. Old tickets have no events and show no timer, not an error. Single
station: timer can show, but keep it off by default to protect v1.

**Tests likely affected.** `tests/browser/kds_timer.js`,
`tests/browser/kds_station_tabs.js`, `tests/test_order_station_routing_phase5.py`
(status PUT now writes events), `tests/test_url_map.py` if the route changes.
New unit test: started → ready writes two events, a repeated ready writes none.

**Risks and open questions.**
- Clock source: server time or device time? Use server time to keep analytics
  honest; the client only displays.
- `station_status` values already include `done` and `completed`; map them to one
  event name.
- Event table growth: a busy branch writes a handful of rows per ticket. Plan a
  retention or archive decision before Phase C2 reports on years of data.
- Reopen (ready → preparing) must be an event, or prep times lie.

### C2. Per-station analytics

**Status: built.** No new table and **no migration 019**: the report reads the
C1 `kitchen_station_events` table, whose `(branch_id, created_at)` index and
`(order_id, station_code)` index cover the query, so no extra index was added.
`GET /api/reports/kitchen-stations?start_date=&end_date=` returns, per station:
`tickets` (distinct orders with an event for that station in the range),
`items` (line quantities routed to that station in those orders), `avg wait`
(order created to the first `started`/`reopened` event), `avg prep` (latest
`started`/`reopened` to latest `ready`, when ready is after start; a reopen
restarts prep), and `percent ready under 5 minutes` (finished preps under
300 s). Orders are filtered by `created_at` date inside the range. Old tickets
without events are excluded, not an error. The response carries
`history_since`: the earliest station event date for the branch, or today when
the branch has no events yet; the Reports tab shows "No station history before
<date>" with that date. The report reuses `reports.view_sales` (no new
permission; admins and managers keep the same access as the other sales
reports). Route count is 104. Reports tab: new "Kitchen Stations" report type
with the existing filter bar, stats cards, the existing paginated Detailed
Data table (20 rows per page) and two bar charts in the existing palette
(prep time and tickets).

**Goal / user story.** "As a manager, I see average prep time and ticket count
per station, so I can staff the grill on Friday night." Built on the C1 events.

**Data model.** No new table if C1 ships. Built with **no new migration** and no
extra index: the C1 indexes on `(branch_id, created_at)` and
`(order_id, station_code)` cover the query (`migration 019` was not needed).
This is otherwise a read-only step.

**API.**
- `GET /api/reports/kitchen-stations?start_date=&end_date=` (or extend the
  existing reports module). Returns per station: tickets, items, average wait,
  average prep, percent ready under 5 minutes.
- Permissions: `reports.view_sales` for the numbers, or a new
  `reports.view_kitchen` if managers and admins must differ. Default: reuse
  `reports.view_sales`.
- `tests/test_url_map.py` count moves; update `tests/url_map_snapshot.txt`.

**Frontend.**
- Reports tab: a new report type "Kitchen Stations" using the existing filter
  bar, stats cards and Detailed Data table (now paginated, 20 rows per page).
- Charts: a bar per station. No new colours — use the existing palette.

**Interaction with v1 rules.** Read-only. Station code is the grouping key, so a
re-created station with the same code keeps its history. Old tickets without
station data are excluded and the report says so ("no station history before
<date>").

**Tests likely affected.** `tests/test_reports_phase7.py`,
`tests/browser/reports_pagination.js` (new report type must paginate and export
whole), `tests/test_permissions.py`, `tests/test_url_map.py`.

**Risks and open questions.**
- Reports built on events will disagree with `station_status` for tickets that
  predate C1. State the start date in the UI.
- Average prep time is misleading for tickets that were never started. Count
  them separately.
- Branch time zone matters for "Friday night".

---

## 6. Phase D — last, maybe never

### D1. Split a quantity across stations

**Goal / user story.** "As a waiter, 4 beers go 2 to the Bar and 2 to the patio
bar." Needed only by restaurants with two bars or two grills.

**This feature breaks the v1 core assumption** and must say so out loud:

- `derive_order_status` assumes **all-or-nothing per station group**: a code is
  either ready or not. A split line would need two groups with the same code, or
  a new key shape (for example `BAR#2`).
- The "Ready x/y stations" logic counts **codes**, not quantities. Two codes
  named `BAR` would double-count the bar.
- `attach_stations` returns **one station per line**. It would need a split
  representation (`station_splits: [{code, quantity}]`).
- The delete guard and the receipt both key on `station_code`.
- The auto-complete guard asks "are all groups ready", which becomes ambiguous
  when one item sits in two groups.

**Data model.** **Migration 018** (only if built). Add `station_splits JSONB` to
order lines, or a `kitchen_order_line_stations` table
(`order_id, line_index, station_code, quantity`). `menu_item_stations` keeps
meaning "default route"; the split lives on the order, not the menu.

**API.** `POST /api/orders` accepts per-line splits; validation must sum to the
line quantity. `PUT /api/kitchen-orders/<id>/status` gains a split key, or
station groups gain an index. Permissions unchanged (`pos.add_to_cart`,
`kitchen.update_status`).

**Frontend.** POS cart: a "Split by station" dialog per line. KDS: the same
quantity appears under two tabs, each with its own counter. Receipt: split lines
must stay readable.

**Interaction with v1 rules.** Every rule in section 2 is touched except branch
scoping. If this is built, `derive_order_status`, `allStationGroupsReady` and
the "Ready x/y" label must be redesigned together, with new unit tests before
any UI work.

**Tests likely affected.** `tests/test_order_station_routing_phase5.py`,
`tests/browser/kds_station_tabs.js`, `tests/browser/kds_timer.js`,
`tests/browser/receipt_totals.js`, `tests/browser/kitchen_print.js`.

**Risks and open questions.**
- Real demand is low. Most restaurants create a second station and route whole
  items instead.
- The redesign cost is high and touches the timer guard, the one thing v1 got
  right after a bug.
- Recommendation: park this until a real customer asks, and then ship it as a
  separate project with its own invariant list.

---

## 7. Ordered step list

Each step is shippable and testable on its own.

**Phase A**

1. A1a — API returns `station_name` on order lines and a
   `show_station_on_receipt` setting (default off). Unit test only.
2. A1b — Receipt template prints the station label; settings checkbox; browser
   case in `receipt_totals.js`. Commit.
3. A2a — Migration 015 `kitchen_station_category_rules` and the routing helper in
   `app/kitchen_routing.py`. Unit tests for rule and precedence.
4. A2b — Category rules API plus `tests/url_map_snapshot.txt` update. Unit test
   for permissions.
5. A2c — Settings UI section and Menu Management hint. Extend
   `kitchen_stations.js`. Commit.

**Phase B**

6. B1a — Migration 016 printer columns and PUT validation. Unit test only.
7. B1b — Split print preview per station and fallback printer. Extend
   `kitchen_print.js`. State "physical printing untested" in the doc. Commit.
8. B2a — Migration 017 `users.default_station_id` and PUT validation. Unit test.
9. B2b — KDS precedence (device → user → station → All) and Users select. Extend
   `kds_station_tabs.js`. Commit.

**Phase C**

10. C1a — Migration 018 `kitchen_station_events` written by the status PUT, only
    on a real change. Unit tests.
11. C1b — KDS timers and the 30 s tick, paused when hidden. Extend
    `kds_timer.js`, `kds_station_tabs.js`. Commit.
12. C2a — Station report endpoint and unit tests (no migration); update the
    route snapshot.
13. C2b — Report type in the Reports tab using the paginated table. Extend
    `reports_pagination.js`. Commit.

**Phase D** (parked, not built)

14. D1 — Only on a confirmed customer request: write a separate plan first, then
    redesign `derive_order_status` and the ready-count before any UI. If built,
    it would use migration 019.

---

## 8. Sequencing recommendation

**A → B → C → D.** Phase A is small, needs one migration and one setting, and
gives value at once. Phase B follows because it is config-heavy but isolated.
Phase C needs new history data, so it must come after the routing is stable.
Phase D stays parked.

For every feature:

1. Plan — read section 2, list the invariant that could break.
2. Build — one migration number at a time, check `tests/test_url_map.py` when a
   route is added.
3. Verify — unit suite with `POS_SMOKE_PIN`, full `node tests/browser/run_all.js`,
   screenshots at 1440 and 360 for any UI change.
4. Commit — one feature, one commit, with the affected tests named in the
   message.

---

## 9. Deferred beyond this document

- Per-station printer routing to real hardware (needs a local print agent).
- Restricting a KDS login to one station (v2 defaults, never restricts).
- Multi-station menu items (one item on two stations by design).
- Cross-branch station sharing or templates.
- Stock or ingredient deduction per station.
- Station-level labour or cost reporting.
- Offline KDS with station state sync.
- Any change to the 5-minute auto-complete guard itself.

---

*Reference document only. No code, tests or database changes belong in this
file's commit.*
