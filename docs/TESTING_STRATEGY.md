# Testing Strategy

How the POS is tested, feature by feature, and in which order. The phases are
risk-ordered: a phase only starts once the one before it is green, because every
later phase logs in, charges money or moves stock through the machinery the
earlier phases prove.

Route counts and module names below are the real ones (`app/api/`, `static/js/`).

## Test tiers

| Tier | What it is | Where | Needs DB | Runs in CI |
|---|---|---|---|---|
| T1 — Structural | Route map, asset load order, template split, permission map | `tests/test_*.py` | No | Yes |
| T2 — API integration | Flask test client against PostgreSQL | `tests/test_pos_flow.py` | Yes | Skipped |
| T3 — Browser | Headless Chrome over DevTools protocol | `tests/browser/` | No (shell only) | No |
| T4 — Manual | Console harness, device checks | `tests/manual/`, checklist below | Sometimes | No |
| T5 — Soak | Repetition, concurrency, long sessions | Scripted, opt-in | Yes | No |

T1 is cheap and runs on every push. T2–T5 are opt-in; they are the ones that
catch money bugs, so they belong in the release checklist, not in the hot loop.

## Phase 0 — Structural gate (T1)

**Covers:** the refactor itself — 95 routes and methods, the 8-file CSS chain,
the 18-module JS chain, the `dashboard.html` + 14-partial split, the derived
permission→category map.

**Cases:** route added/removed without a snapshot update; asset renamed or
reordered; a partial orphaned or included twice; an inline `<style>`/`<script>`
reappearing; `@import` sneaking into a stylesheet.

**Tooling:** `python -m unittest discover` (34 tests, 3 skipped).

**Exit criteria:** all green. Regenerate the URL map only with
`UPDATE_URL_MAP=1`, in the same commit as the intentional route change.

## Phase 1 — Authentication and session

**Features:** `/api/auth/login`, logout, change PIN, session timeout, lockout.
`app/api/auth.py`, `app/api/setup.py`, `static/js/features/07-setup-auth.js`,
`static/js/core/06-security-system.js`.

**Cases:** 6–8 digit PIN accepted, 5 digits and 9 digits rejected (400); unknown
PIN rejects (401) without revealing whether the PIN exists; 6th attempt in 60s
hits the limiter (429); `LOGIN_RATE_LIMIT` raises it for scripted runs; failed
attempts lock the UI at `maxLoginAttempts` and clear on reload; idle session
expires and returns to the login screen; change PIN requires the old PIN and
invalidates the old one.

**Tooling:** `tests/test_auth_phase1.py` (T2, read-only; gated cases need
``POS_SMOKE_PIN``) and `tests/browser/login_lockout.js` (T3, keypad and lockout).

**Exit criteria:** no way to reach a `/api/*` route without a session; lockout
recovers without a restart.

## Phase 2 — Authorization matrix

**Features:** the 13 role templates, `permission_required(category)`, the
settings UI for granular permissions. `app/api/users.py`,
`app/permissions.py`, `static/js/features/14-analytics-permissions.js`.

**Cases:** every role × every guarded endpoint — staff gets 403 where admin gets
200; a self-edited permission set cannot lock the last admin out; a role's
template maps to the same permissions the UI preview claims
(`getPermissionsForRole`); the new-user form's `role_template` value is one of
the 13 backend names (this was a real 400 bug).

**Tooling:** `tests/test_authz_matrix.py` (T1/T2) generates the matrix from the
decorators themselves: 13 templates × 71 guarded endpoints, plus reviewed
allowlists for the 8 public and 11 login-only routes so a route cannot ship
unguarded unnoticed.

**Exit criteria:** no endpoint reachable by a role the UI says cannot see it.

## Phase 3 — The money path

**Features:** menu browse, cart, order create, cash/split payment, sale persist,
kitchen ticket, idempotency. `app/api/orders.py`, `app/api/menu.py`,
`app/api/kitchen.py`, `static/js/features/12-sales.js`,
`static/js/features/11-customers-payments.js`.

**Cases:** order totals equal the sum of line items including tax and discount;
paying less than the total is rejected; change is computed correctly; the same
idempotency key replayed does not double-charge; a sale appears in the kitchen
feed once; voiding an order reverses stock and totals; two cashiers selling the
last unit — one succeeds, one is rejected.

**Tooling:** `tests/test_sales_phase3.py` (T2, opt-in, writes one sale per case)
and the existing smoke. There is no void endpoint, so that case has nothing to
call; split payment and concurrency remain open.

**Exit criteria:** no path adjusts a total without a persisted line-item trail.

## Phase 4 — Inventory integrity

**Features:** stock levels, receive stock, unit conversion, low-stock alerts,
stock movements. `app/api/inventory.py`,
`static/js/features/10-pos-inventory.js`.

**Cases:** a sale decrements exactly the recipe quantities; receiving stock
writes a movement row; negative stock is either blocked or explicitly allowed
and flagged; low-stock threshold boundaries (`<` vs `<=`); concurrent decrements
never produce a lost update.

**Tooling:** `tests/test_inventory_phase4.py` (T2/T5, opt-in, builds its own
inventory item + menu item + recipe per case): row-level assertions before and
after, plus a two-thread race for the last unit.

**Exit criteria:** ledger sum equals current stock for every item.

## Phase 5 — Catalog and configuration

**Features:** restaurant settings, menu CRUD, categories, modifiers, tax rates,
currency, branches, user administration. `app/api/restaurant.py`,
`app/api/menu.py`, `app/api/branches.py`, `app/api/users.py`,
`static/js/features/09-settings.js`, `08-users.js`.

**Cases:** required fields and length limits; duplicate names; deleting a
category with items; changing currency relabels every formatted amount; branch
scoping (an order belongs to exactly one branch); every settings modal opens and
saves without a page reload; the `role_template` mapping from the dropdown.

**Tooling:** `tests/test_config_phase5.py` (T2, opt-in: it edits settings and
creates/removes menu items, users and branches) plus the T1 template guards.
Each settings modal is still only proven to open (T3 overflow probe), not to save.

**Exit criteria:** every settings screen round-trips its values through the API.

## Phase 6 — Customers and CRM

**Features:** create/search customers, phone validation, order history, notes,
feedback, Customer 360. `app/api/customers.py`,
`static/js/features/15-customer360-ui.js`, `11-customers-payments.js`.

**Cases:** duplicate phone rejected or merged by policy; a customer with no
orders renders an empty 360 without console errors; notes and feedback are
scoped to the customer; deleting a customer with history is blocked.

**Tooling:** `tests/test_customers_phase6.py` (T2, opt-in, creates and removes
real customers plus one synthetic sales row). T3 empty-state rendering is still
manual: the API proves the lists are empty, not that the 360 shows a blank state
without console errors.

## Phase 7 — Reporting and analytics

**Features:** sales by hour/category, top items, KPIs, reports tab.
`app/api/reports.py`, `static/js/features/05-hardware-reports.js`.

**Cases:** each KPI equals the same figure computed directly in SQL for a known
fixture; date-range boundaries are inclusive/exclusive consistently; timezone
handling around midnight; empty data renders "No Data" rather than NaN;
exports match the on-screen table.

**Tooling:** `tests/test_reports_phase7.py` (T2, opt-in) inserts dated sales
under a reserved `order_number` range and compares every figure against the same
query run directly in SQL.

**Tooling (original note):** T2 fixture-driven comparison against raw SQL. This is the tier with
the largest current gap.

## Phase 8 — Integrations

**Features:** M-Pesa STK push, callback, status, reversal; SMTP receipts.
`app/api/mpesa.py`, `static/js/features/17-mpesa.js`, `email_service` helpers.

**Cases:** callback idempotency (a retried callback must not double-credit);
signature/secret validation; timeout and `pending` states surfaced in the UI;
reversal of an already-reversed transaction refused; credentials never logged;
the sandbox never reaches production endpoints.

**Tooling:** `tests/test_mpesa_phase8.py` (T2, opt-in) inserts pending
transactions and drives the real callback locally — no network, no credentials.
The service helpers (URL selection, credential encryption) are pure and always
run. STK push itself is still untested because it needs a stubbed HTTP layer.

Any key that appears in a log or commit gets rotated — this has already happened
once in this repo's history.

## Phase 9 — Resilience and offline

**Features:** offline queue, reconnect sync, tables state, idempotent replay.
`static/js/features/13-offline-tables.js`, `16-tax-offline.js`,
`app/idempotency.py`.

**Cases:** sell offline, reload, reconnect — each queued order is posted exactly
once; a duplicate submit from a double-click is collapsed; hardware absent
(no printer/drawer/scanner) degrades without blocking a sale; clock skew does
not corrupt timestamps.

**Tooling:** `tests/test_idempotency_phase9.py` (T2, opt-in) covers the replay
contract the queue depends on: the same key posted twice, from several threads,
from another branch, after expiry, and first-write-wins in the store. The
browser half (DevTools offline mode, T4) is not available here: `addToQueue` on
`OfflineSyncManager` still has no callers, so an order is never actually queued
when a sale fails offline — the cashier retries by hand.

## Phase 10 — Interface and accessibility

**Features:** the shell and partials, the 8-file CSS chain, i18n (EN/SW/FR),
keyboard shortcuts, responsive layout. `static/js/core/04-i18n.js`,
`shortcuts.js`, `tests/browser/topbar_layout.js`.

**Cases:** nine widths from 1920 to 360 with no overflow, clipped labels or
title collision (automated); every modal opens and fits the viewport; language
switch re-renders labels without a reload; currency change relabels every
amount; PIN pad usable by keyboard only; focus visible on the primary buttons.

**Tooling:** `tests/browser/topbar_layout.js` (T3, top bar),
`tests/browser/a11y_audit.js` (T3/T4, everything in the row above) and
`tests/browser/modal_stack.js` (a modal opened from another must sit in front of
it). All three drive their own headless Chrome and need the app running.

Two measuring traps the audit now handles: programmatic `focus()` does not match
`:focus-visible`, so the focus ring is read after real `Tab` presses; and modals
animate in, so they are measured once their animations are finished or the
slide-in translation reads as overflow. The audit also plants a nameless button,
an unlabelled input and a duplicate id on each run and fails if it cannot find
them.

## Phase 11 — Performance and soak

**Features:** the whole sale path under repetition.

**Cases:** 100 sequential sales keep latency flat and connections pooled; 10
concurrent cashiers on the last item (one winner); a session left open for 8
hours still times out cleanly; dashboard boot stays under a couple of seconds
with a realistic menu size; no memory growth across a shift.

**Tooling:** `tests/test_perf_phase11.py` (opt-in). Round trips are counted
from `pg_stat_user_tables` after `pg_stat_force_next_flush()` (PostgreSQL 15+),
because wall-clock on a busy laptop swings far more than the thing being
measured; timings are asserted only as order-of-magnitude bounds.

## Coverage today

| Phase | Automated | Gap |
|---|---|---|
| 0 Structural | Complete (29 tests) | — |
| 1 Auth | Login, formats, limits, lockout, expiry, change PIN | Session re-auth after PIN change |
| 2 Authorization | Role × endpoint matrix, review allowlists, preview parity | Endpoint-level write paths |
| 3 Money path | Totals, quantity, tender, replay, discounts | Split payment, void (no endpoint) |
| 4 Inventory | Recipe decrement, receive movements, oversell, boundary, last-unit race | Adjustments and waste (no endpoint) |
| 5 Config | Settings validation and round-trip, menu rules, branch scoping, role templates | Currency relabel (browser), per-branch settings (migration 010) |
| 6 Customers | Phone/name rules, duplicates, empty 360, note and feedback scoping, delete with history, branch scoping | 360 rendering in the browser |
| 7 Reports | Summary vs SQL, inclusive ranges, midnight, empty ranges, branch scoping | Staff/customer reports, exports (no endpoint) |
| 8 Integrations | Callback idempotency, secret, underpayment, crash ordering, sandbox URLs, credential encryption | STK push against stubbed HTTP, SMTP receipts, reversals (no endpoint) |
| 9 Resilience | Replay: booked once, double-click threads, branch scoping, expiry, first-write-wins | Offline queue has no producer; skew simulated only by reading; hardware absence |
| 10 Interface | Top bar at 9 widths; accessible names, labels, duplicate ids, alt text, `<html lang>`; focus ring over 12 tab stops; every modal at 9 widths; PIN pad keyboard reach; EN/SW/FR key parity and live language switch | Contrast, screen-reader output, reading order, currency relabel |
| 11 Performance | Recipe reads constant per order, 100 sales flat with connections returned, 10-cashier last-unit race, 9-hour-old session refused, list endpoints under 2s, 50-sale memory growth | Long-shift soak (hours), real-network latency, dashboard paint (browser) |

## Conventions

- One assertion per risk, named for the user-visible behaviour, not the function.
- Regression tests cite the bug they lock: `test_partials.py` exists because the
  split fails silently; `topbar_layout.js` exists because the bar overflowed.
- Tests that write data are opt-in and say so in the docstring; read-only tests
  run by default.
- Never weaken an assertion to make a suite pass. A failing check is a finding.
- Database-dependent tests skip rather than fail when PostgreSQL is absent, so
  CI stays honest about what it did not run.
- Suites that write talk to the database and put it back: `tests/support.py`
  removes the sales a suite created and any idempotency key left pointing at no
  sale. A full run is expected to leave every table unchanged, which is checked
  by comparing row counts before and after.

## Status

All eleven phases have been worked through; there is no Phase 12 in this
document. Where each phase stands is the table above; what was found and fixed
along the way is recorded in the commits, one phase per commit.

### Running

```bash
python -m unittest discover                    # read-only checks, CI's run
POS_SMOKE_PIN=123456 python -m unittest discover   # plus everything that writes
node tests/browser/topbar_layout.js            # needs the app running
node tests/browser/a11y_audit.js               # needs the app running
```

Without `POS_SMOKE_PIN` the count is 63 running and 77 skipped: most of the value
in phases 3-11 only exists against a real database, so a green CI run means "the
read-only checks pass", not "the money path is verified".

### Open items, by weight

1. The offline queue has no producer: `OfflineSyncManager.addToQueue` is never
   called, so a sale that fails offline is retried by the cashier, not queued.
2. `MPESA_CALLBACK_SECRET` is optional, so a callback is only authenticated once
   a deployment sets it.
3. Migration `010_fix_restaurant_info_per_branch.sql` is written but unapplied,
   because `schema_migrations` is empty and the runner would replay 001-009.
4. No endpoint exists for voids, reversals, waste or stock adjustments, so those
   cases in phases 3, 4 and 8 are unwritable rather than untested.
5. Nothing verifies contrast, screen-reader output or reading order.
6. STK push and SMTP receipts are untested: both need a stubbed HTTP/SMTP layer.
