# Restaurant POS System

<p align="center">
  <img src="docs/assets/images/restaurant-pos-readme-intro.png"
       alt="Restaurant POS: the letter R as a cloche, with the word mark Restaurant POS"
       width="520">
</p>

A modern, feature-rich Point of Sale system designed specifically for restaurants, cafes, and food businesses. Built with Flask and PostgreSQL, this system offers a complete solution for managing orders, inventory, customers, sales, and multi-branch operations.

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Installation](#installation)
- [Configuration](#configuration)
- [Running the Application](#running-the-application)
- [Deployment (documented, not yet executed)](#deployment-documented-not-yet-executed)
- [Known Limitations](#known-limitations)
- [Database Setup](#database-setup)
- [Database Backup & Restore](#database-backup--restore)
- [Testing](#testing)
- [User Guide](#user-guide)
- [API Endpoints](#api-endpoints)
- [M-Pesa Integration](#m-pesa-integration)
- [Troubleshooting](#troubleshooting)
- [Security Best Practices](#security-best-practices)
- [Browser Support](#browser-support)
- [Contributing](#contributing)
- [License](#license)

## Features

### Core Features
- **Multi-User System** - Role-based access control (Admin, Manager, Cook, Staff) with granular permissions
- **Point of Sale** - Fast and intuitive order processing with cart management, discounts, and multiple payment methods
- **Kitchen Display System** - Real-time order tracking with status transitions (new → preparing → ready)
- **Kitchen Stations** - Route each menu item to the station that cooks it, filter the kitchen display by station, and track each station's part of a ticket on its own
- **Inventory Management** - Stock tracking, low stock alerts, stock receiving, and recipe ingredient linking
- **Customer Management** - Customer 360° profiles with loyalty points, purchase history, feedback, and notes
- **Sales Reports** - Comprehensive analytics with export options (CSV, Excel, PDF)
- **Multi-Branch Support** - Manage multiple restaurant locations with branch switching
- **Receipt Printing** - Thermal printer support for receipts and kitchen tickets
- **Table Management** - Table sections, reservation system with optimistic locking, and occupancy tracking

### Advanced Features
- **M-Pesa STK Push** - Safaricom M-Pesa STK Push initiation with encrypted credentials. STK Push initiation is implemented and verified against the Safaricom sandbox (token + push accepted, transaction recorded pending). Callback settlement requires a public HTTPS callback URL and has not been verified live; use a tunnel or deploy to a VPS to complete the flow. Callback handling, underpayment, and replay are covered by tests.
- **Offline Mode** - Orders saved locally when database is unavailable, auto-sync when connection returns
- **Auto-Sync** - Automatic data synchronization every 30 seconds and on tab visibility change
- **WebSocket Support** - Real-time updates via Flask-SocketIO for kitchen and order status
- **Barcode Scanner Support** - USB and Bluetooth scanner integration
- **Multi-Language Support** - English, Kiswahili, and French
- **Currency Exchange** - Support for multiple currencies with configurable exchange rates
- **Audit Logs** - Track all user actions for security and compliance
- **Rate Limiting** - Configurable rate limiting on API endpoints
- **Keyboard Shortcuts** - F1–F5 and Ctrl+1–6 for fast navigation

## Tech Stack

| Component | Technology |
|-----------|------------|
| Backend | Flask (Python 3.11+) with Flask-SocketIO |
| Database | PostgreSQL 14+ |
| Frontend | HTML5, CSS3, JavaScript (Vanilla) |
| Charts | Chart.js |
| Authentication | PIN-based with bcrypt hashing (cost 12) |
| Realtime | WebSocket (Flask-SocketIO + eventlet) |
| Payments | Safaricom M-Pesa STK Push (encrypted) |
| Rate Limiting | In-memory rate limiter (per process) |
| Security | Flask-Talisman, Flask-WTF, bleach, cryptography |
| Icons | Font Awesome 6 |
| PDF Reports | ReportLab |
| Barcodes | python-barcode |

## Project Structure

```
restaurant-pos/
├── run.py                  # Entry point (eventlet patch + socketio.run)
├── app/                    # Flask application package
│   ├── __init__.py         # Exposes create_app()
│   ├── factory.py          # Config, request hooks, error handlers, blueprint registration
│   ├── core.py             # Shared imports used by the blueprint modules
│   ├── extensions.py       # Socket.IO instance
│   ├── logging_config.py   # Logging setup
│   ├── permissions.py      # Permission categories, role templates, decorators
│   ├── security.py         # Validation, sanitisation, rate limiting, PIN hashing
│   ├── idempotency.py      # Order idempotency keys
│   ├── kitchen_routing.py  # Station routing, station status map, derived order status
│   ├── websockets.py       # Socket.IO handlers and emitters
│   ├── shutdown.py         # Graceful shutdown
│   ├── services/           # External integrations
│   │   └── mpesa.py        # M-Pesa client (STK push, status, crypto)
│   └── api/                # One blueprint per API area
│       ├── auth.py         # /api/auth/*
│       ├── setup.py        # /api/setup/*
│       ├── restaurant.py   # /api/restaurant/*
│       ├── menu.py         # /api/menu-items, /api/recipe-ingredients
│       ├── inventory.py    # /api/inventory*
│       ├── orders.py       # /api/orders, /api/pos/*
│       ├── kitchen.py      # /api/kitchen-orders*
│       ├── kitchen_stations.py # /api/kitchen-stations*
│       ├── customers.py    # /api/customers*
│       ├── users.py        # /api/users*, /api/permissions/*
│       ├── branches.py     # /api/branches*
│       ├── tables.py       # /api/table-sections*, /api/restaurant-tables*
│       ├── reports.py      # /api/sales, /api/reports/*
│       ├── mpesa.py        # /api/mpesa/*, /api/ngrok/detect
│       └── system.py       # Health, admin stats, static files, dashboard catch-all
├── db.py                   # Database connection pool (single DB module)
├── schema.sql              # Full database schema (bootstrap only)
├── requirements.txt        # Python dependencies
├── .env.example            # Environment variable template
├── migrations/             # SQL migration scripts (001–019; latest:
│                           #   015_add_kitchen_station_category_rules,
│                           #   016_add_kitchen_station_printers, 017_add_user_default_station,
│                           #   018_add_kitchen_station_events, 019_widen_pin_hash)
├── migrations.py           # Migration runner (version-tracked)
├── tools/                  # One-off admin scripts (run from repo root)
│   ├── check_pins.py       # PIN management utility
│   ├── reset_pin.py        # PIN reset utility
│   ├── check_users.py      # User inspection utility
│   ├── manage_db.py        # Database management CLI
│   ├── reset_db.py         # Database reset utility
│   └── generate_key.py     # Encryption key generator
├── tests/
│   ├── test_url_map.py     # Locks every route + method
│   ├── test_assets.py      # Locks dashboard CSS/JS load order
│   ├── test_partials.py    # Locks dashboard shell ↔ partials
│   ├── test_permissions.py # Locks permission categories + decorators
│   ├── test_authz_matrix.py # Role × endpoint authorization matrix
│   ├── test_auth_phase1.py # PIN formats, limits, session, change PIN
│   ├── test_sales_phase3.py # Money path: totals, quantity, tender, replay
│   ├── test_inventory_phase4.py # Recipe deduction, receiving, last-unit race
│   ├── test_config_phase5.py # Settings, menu rules, branches, role templates
│   ├── test_customers_phase6.py # Profiles, notes, feedback, deletion, scoping
│   ├── test_recipe_ingredients.py # Recipe ingredient edit route
│   ├── test_kitchen_stations_phase12.py # Station CRUD, default guard, delete guard
│   ├── test_menu_item_stations_phase4.py # One station per menu item
│   ├── test_order_station_routing_phase5.py # Station lines, derived status, legacy tickets
│   ├── test_reports_phase7.py # Period windows, totals vs SQL, midnight, scoping
│   ├── test_mpesa_phase8.py # Callbacks, secret, underpayment, encryption
│   ├── test_idempotency_phase9.py # Replay, double-click, branch scoping
│   ├── test_perf_phase11.py    # Order cost, latency, races, session age
│   ├── test_menu_variants_phase13.py # Menu item sizes, prices, chooser rules
│   ├── test_combo_components_phase14.py # Combo parts table and validation
│   ├── test_combo_components_api.py # Combo parts API and permissions
│   ├── test_combo_order_phase3.py # Combo expansion on order and kitchen lines
│   ├── test_category_routing_phase15.py # Category routing rules and precedence
│   ├── test_printer_routing_phase16.py # Per-station and fallback printer fields
│   ├── test_user_default_station_phase17.py # User default KDS station
│   ├── test_prep_timers_phase18.py # Station timer events and timer payload
│   ├── test_kitchen_stations_report_phase18.py # Per-station kitchen report
│   ├── test_menu_item_price_api.py # Menu item price edit route
│   ├── test_pos_flow.py    # Login + POS order smoke tests
│   ├── support.py          # Cleans up what the writing suites create
│   ├── url_map_snapshot.txt
│   ├── browser/
│   │   ├── run_all.js            # Runs all browser checks in order
│   │   ├── login_lockout.js      # Keypad validation and lockout check
│   │   ├── topbar_layout.js      # Headless top-bar overflow check
│   │   ├── modal_stack.js        # Every modal opens in front of its parent
│   │   ├── a11y_audit.js         # Accessible names, focus, modals, i18n
│   │   ├── sidebar_empty_state.js # Collapsed sidebar and empty order panel
│   │   ├── sidebar_collapsed.js  # Collapsed sidebar toggle
│   │   ├── menu_manager_empty.js # Menu list empty/loaded state
│   │   ├── reports_empty_row.js  # Empty report placeholder row
│   │   ├── reports_export.js     # Report export formats
│   │   ├── reports_pagination.js # Paginated report table
│   │   ├── reports_item_sales.js # Item Sales report
│   │   ├── reports_combo_components.js # Combo Components report
│   │   ├── reports_kitchen_stations.js # Kitchen Stations report
│   │   ├── receipt_totals.js     # Receipt totals and layout
│   │   ├── receipt_station_setting.js # Station name on receipt setting
│   │   ├── dining_options.js     # Dining options and receipt path
│   │   ├── dashboard_metrics.js  # Dashboard metrics cards
│   │   ├── pos_cart_layout.js    # POS cart layout
│   │   ├── kitchen_print.js      # Kitchen print preview and station split
│   │   ├── kitchen_stations.js   # Station dialog CRUD and guards
│   │   ├── category_routing.js   # Category routing UI
│   │   ├── menu_station_mapping.js # Menu item station chip and dialog
│   │   ├── kds_station_tabs.js   # KDS station tabs, scoped buttons, printing
│   │   ├── kds_timer.js          # Auto-complete waits for every station group
│   │   ├── combos_kitchen.js     # Combo parts on the kitchen display
│   │   ├── combos_manager.js     # Combo builder in Menu Management
│   │   ├── combos_pos.js         # Combo tile and cart line in the till
│   │   ├── menu_variants_manager.js # Variant editor in Menu Management
│   │   ├── menu_variants_pos.js  # Variant chooser in the till
│   │   └── shots_*.js            # Screenshot scripts (not run by run_all.js)
│   └── manual/
│       └── auth_console_tests.js # Paste into browser console to run
├── templates/
│   ├── dashboard.html      # SPA shell: head, include list, script tags
│   └── partials/           # Screens and modal groups included in order
│       ├── startup.html
│       ├── login.html
│       ├── dashboard-main.html
│       └── modals/         # users, settings, customers, tables, mpesa, ...
│           ├── kitchen-stations.html # Kitchen Stations modal
│           ├── menu-catalog.html # Menu Management, item stations, variants,
│           │                     #   components and the variant chooser modals
│           └── ...         # branches, customers, inventory, mpesa, pos-payment,
│                           #   preferences, restaurant-settings, security, tables, users
├── static/
│   ├── restaurant-pos-square-symbol.png  # System icon: rail brand, favicon, notifications
│   ├── css/                # 8 ordered stylesheets (01-base-pos … 08-polish-responsive)
│   │                       #   kebab names are load order; do not reorder
│   └── js/
│       ├── core/           # 6 ordered core scripts (base, events, api, i18n, security, boot)
│       ├── features/       # 14 ordered feature scripts (pos, customers, mpesa, stations, …)
│       └── shortcuts.js    # Keyboard shortcut handler
│                           # Classic scripts sharing one global scope: order matters
├── docs/
│   ├── BUGS.md             # Bug documentation
│   ├── BUG_FIXES.md        # Proposed bug fixes
│   ├── TESTING_STRATEGY.md # Phased plan per feature area
│   ├── TEST_PROGRESS.md    # Test results by phase
│   ├── FUNCTION_REFERENCE.md # Function reference
│   └── assets/images/      # Brand artwork: README intro and the square symbol
├── logs/                   # Application logs
└── venv/                   # Python virtual environment
```

The dashboard is a shell plus ordered partials. The last commit before that
split is tagged `pre-partials`, so `git checkout pre-partials` restores the
single-file version if the split ever needs to be backed out.

## Installation

### Prerequisites

- Python 3.11 or higher
- PostgreSQL 14 or higher
- Git (optional)

To deploy with Docker, the Python and PostgreSQL steps below are not needed:
Compose builds the app image and starts PostgreSQL and the app for you. Follow
[Production Mode](#production-mode) instead.

### Step 1: Clone the Repository

```bash
git clone https://github.com/jaxman25/restaurant-POS.git
cd restaurant-POS
```

### Step 2: Create Virtual Environment

```bash
# Windows
python -m venv venv
venv\Scripts\activate

# Mac/Linux
python3 -m venv venv
source venv/bin/activate
```

### Step 3: Install Dependencies

```bash
pip install -r requirements.txt
```

### Step 4: Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env` with your database credentials and settings:

```env
# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=restaurant_pos
DB_USER=postgres
DB_PASSWORD=your_secure_password

# Application
SECRET_KEY=your_secret_key_here
PRODUCTION=false

# M-Pesa (optional)
MPESA_DEFAULT_ENVIRONMENT=sandbox
MPESA_ENCRYPTION_KEY=your_encryption_key
```

### Step 5: Create PostgreSQL Database

```bash
psql -U postgres -c "CREATE DATABASE restaurant_pos;"
```

### Step 6: Run Database Schema

```bash
psql -U postgres -d restaurant_pos -f schema.sql
```

## Configuration

### First-Time Setup

1. Open `http://127.0.0.1:5001` in your browser
2. Complete the setup wizard:
   - Create admin account (4–8 digit PIN)
   - Enter restaurant information
   - Choose setup option (Start Fresh or Minimal Setup)
3. Login with your admin PIN

### Environment Variables Reference

| Variable | Required | Description |
|----------|----------|-------------|
| `DB_HOST` | Yes | PostgreSQL host |
| `DB_PORT` | Yes | PostgreSQL port (default: 5432) |
| `DB_NAME` | Yes | Database name |
| `DB_USER` | Yes | Database username |
| `DB_PASSWORD` | Yes | Database password |
| `SECRET_KEY` | Yes | Flask secret key for sessions |
| `PRODUCTION` | No | Set to `true` for production (enables HTTPS cookies) |
| `DB_MIN_CONNECTIONS` | No | Min connection pool size (default: 2) |
| `DB_MAX_CONNECTIONS` | No | Max connection pool size (default: 20) |
| `LOGIN_RATE_LIMIT` | No | Login attempts allowed per IP per window (default: 5) |
| `LOGIN_RATE_WINDOW` | No | Login rate limit window in seconds (default: 60) |
| `LOG_LEVEL` | No | Logging level (default: INFO) |
| `SMTP_SERVER` | No | Email SMTP server |
| `MPESA_DEFAULT_ENVIRONMENT` | No | M-Pesa sandbox or production |
| `MPESA_ENCRYPTION_KEY` | No | M-Pesa credential encryption key |

## Running the Application

### Development Mode

```bash
python run.py
```

The application will be available at `http://127.0.0.1:5001`.

### Dev Setup (Host Tools + Docker Database)

The dev database runs in Docker:

```bash
docker compose up -d db
```

Compose exposes it on host port `5433`. A host-installed PostgreSQL on `5432`
is not used. Host-run tests and tools read `.env` and connect to
`localhost:5433`. `DB_PASSWORD` in `.env` must match `POSTGRES_PASSWORD`.

Inside the app container the connection uses `DB_HOST=db` on port `5432`
internally. `DATABASE_URL` in `.env` is unused and can be deleted.

### Production Mode

Docker Compose is the deployment path. `docker-compose.yml` runs PostgreSQL 15
and the app on port 5000. The database schema is not part of the image,
so a new volume needs the bootstrap steps below one time.

```bash
cp .env.example .env                 # fill in the secrets, incl. POSTGRES_PASSWORD
docker compose up -d                 # db and app

# New volume only. schema.sql creates the database itself, so its CREATE
# DATABASE line reports "already exists" on the volume Compose made.
# ON_ERROR_STOP=0 skips that one message; the rest of the file loads cleanly.
docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=0 < schema.sql
docker compose run --rm app python tools/manage_db.py init   # tracking table
docker compose run --rm migrate      # applies migrations 001–019
```

The app answers on `http://127.0.0.1:5000`. It uses Gunicorn with the eventlet
worker. `gunicorn==23.0.0` is pinned in `requirements.txt` because Gunicorn 26
removed the eventlet worker, and `-k eventlet` fails on it.

Runs single-worker; to scale to multiple workers, add a Socket.IO message_queue backed by Redis.

On PowerShell, `<` does not feed a file into `docker compose exec`. Pipe the
file instead:

```powershell
Get-Content schema.sql | docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=0
```

Compose passes `DB_HOST=db` and `DB_PASSWORD=${POSTGRES_PASSWORD}` to the app
container, so the app and the database always use the same password. It also
blanks `REDIS_URL`, so a value in `.env` cannot enable a Redis queue. To
migrate inside an already running container instead, use
`docker compose exec app python tools/manage_db.py migrate`.

To run without Docker:

```bash
# Using Gunicorn + eventlet (Linux/Mac)
gunicorn -w 1 -k eventlet -b 0.0.0.0:5000 run:app

# Using Waitress (Windows)
waitress-serve --port=5000 run:app
```

## Deployment (documented, not yet executed)

> **Status: not yet executed.** This section describes the planned production
> path. It has not been run on a VPS yet.

The target is one VPS running Ubuntu 24.04 with about 2 GB RAM. The stack is
PostgreSQL, the app container on port 5000, and Caddy as the reverse proxy.
Caddy gets and renews a Let's Encrypt certificate automatically for the domain.

### 1. Point the domain at the VPS

- Create an A (and AAAA, if you use IPv6) record for your domain, for example
  `pos.example.com`, pointing at the VPS public IP.
- Open ports 80 and 443 in the VPS firewall. Caddy needs port 80 for the
  certificate check. Do not open port 5000 to the internet.

### 2. Get the code and configure `.env`

```bash
git clone https://github.com/jaxman25/restaurant-POS.git
cd restaurant-POS
cp .env.example .env
```

Edit `.env`:

- `POSTGRES_PASSWORD`: a strong database password.
- `SECRET_KEY`: generate a random value, for example
  `python -c "import secrets; print(secrets.token_hex(32))"`.
- `PRODUCTION=true`.
- `MPESA_ENCRYPTION_KEY`: generate with `python tools/generate_key.py` if you
  use M-Pesa.

### 3. Fresh-volume bootstrap

```bash
docker compose up -d                 # db and app
docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=0 < schema.sql
docker compose run --rm app python tools/manage_db.py init
docker compose run --rm migrate      # applies migrations 001–019
```

`schema.sql` creates the database itself, so its `CREATE DATABASE` line reports
"already exists" on the volume Compose made. `ON_ERROR_STOP=0` skips that one
message; the rest of the file loads cleanly. Run these commands only on a new
volume. On PowerShell, pipe `schema.sql` into `docker compose exec -T db psql`
instead of using `<`.

### 4. Reverse proxy with Caddy

Install Caddy from its official apt repository:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

Edit `/etc/caddy/Caddyfile` and replace the default site with:

```
pos.example.com {
    reverse_proxy 127.0.0.1:5000
}
```

Reload Caddy:

```bash
sudo systemctl reload caddy
```

Caddy answers HTTPS on port 443 and forwards traffic to the app on port 5000.
Open the site at `https://pos.example.com` and finish the setup wizard.

### 5. M-Pesa callback URL

In **Settings → M-Pesa Settings**, set the callback URL to the public host:

```
https://pos.example.com/api/mpesa/callback
```

The URL must use the public domain, not `localhost` or an ngrok tunnel.

## Known Limitations

- **Single Gunicorn worker.** The app runs one eventlet worker. The browser
  suite is slow under this ceiling and has load-timing flakes, because all
  requests share one process. The fix is the documented `message_queue` +
  Redis + more workers path (`REDIS_URL` is blank in Compose; reinstall the
  `redis` Python package, which was removed from `requirements.txt`).
- **M-Pesa: initiation verified live, callback settlement pending.** STK Push
  initiation is verified live against the Safaricom sandbox (token + STK push
  accepted, transaction recorded pending). Callback settlement is pending a
  public HTTPS callback URL (a tunnel or a deploy).
- **No live deploy; multi-branch not network-verified.** The deployment steps
  are documented but not yet executed. Multi-branch is tested in-process, not
  network-verified between physical tills.
- **Test-run stock depletion.** The browser suite places real orders and
  deducts stock (Soda / Maize Flour). If `test_sales_phase3` reports
  `Insufficient stock`, top up the item or reset the dev DB. Run the unit
  suite and the browser suite sequentially: concurrent runs share
  `restaurant_pos` and can see each other's temp rows.
- **Print preview only.** Physical printer output is not verified (needs a
  local print agent / QZ Tray; browser print dialogs cannot pick a printer
  from JavaScript). This covers per-station printer routing and the fallback
  printer.
- **Per-station KDS device binding untested on a real tablet.** The
  device → user → station → All precedence is simulated in headless Chrome.
- **Hidden-tab timer timing untested in a real browser session.** The 30 s KDS
  tick pauses when the tab is hidden; that pause is covered in code and
  headless checks, not in a real background tab.
- **One station per menu item.** The `menu_item_stations` join table can hold
  several rows, but v1 of kitchen stations allows one station per item.
  Multi-station items are deferred.
- **Kitchen stations v2 status.** Phase A (receipt station names, category
  routing), B1 (per-station printers), B2 (per-station KDS binding), C1 (prep
  timers) and C2 (per-station analytics) are shipped. Phase D (quantity split
  across stations) is parked.
- **Deferred items.** Build-your-own combos, combo discounts, per-size
  components, nested combos, multi-station per item by hand, per-variant
  recipes, per-station KDS restriction.
- **Test runs leave order rows.** The browser suite places real orders and
  leaves them in the database in use; there is no route to delete an order.

## Database Backup & Restore

### Backup

```bash
pg_dump -U postgres restaurant_pos > backup_$(date +%Y%m%d).sql
```

### Restore

```bash
psql -U postgres restaurant_pos < backup_YYYYMMDD.sql
```

### Export/Import via UI

1. Go to **Settings** → **Backup & Restore**
2. Click **Export Data** to download a JSON file
3. Click **Restore from Backup** to upload a JSON backup file

### Database Migrations

Apply every pending migration (tracked in `schema_migrations`):

```bash
python tools/manage_db.py migrate
```

Other commands:

```bash
python tools/manage_db.py init              # create the tracking table
python tools/manage_db.py status            # show applied migrations
python tools/manage_db.py create --name add_x  # scaffold the next migration
python tools/manage_db.py migrate --version 5  # migrate up to a version
```

Migrations are in the `migrations/` directory (001–019), covering user preferences, barcodes, suppliers, email notifications, multi-branch fixes, granular permissions, the per-branch restaurant info fix, kitchen stations (011), the per-ticket station status map (012), menu variants (013), combo components (014), category routing (015), station printer fields (016), the user default station (017), the station timer events table (018), and the widened `users.pin_hash` column for bcrypt (019).

## Testing

There are 321 unit/DB tests and 29 browser checks (plus the shared
`tests/browser/run_all.js` runner). The structural guardrails use the
standard-library runner, so nothing is added to `requirements.txt`:

The unit suite needs `POS_SMOKE_PIN` (the admin PIN) to run the DB-gated tests;
the browser suite needs `LOGIN_PIN` (the admin PIN). Run the unit suite and the
browser suite one after the other, never at the same time: both use
`restaurant_pos` and can see each other's temp rows.

```bash
POS_SMOKE_PIN=<admin pin> python -m unittest discover -v
```

On PowerShell, set the PIN with `$env:POS_SMOKE_PIN = "<pin>"`. The `set POS_SMOKE_PIN=<pin>` form is CMD syntax and silently does nothing in PowerShell.

```powershell
$env:POS_SMOKE_PIN = "<admin pin>"
python -m unittest discover -v
```

The pinned URL map holds **104 routes and methods** across migrations 001–019.
Five contracts are pinned:

- **`test_url_map.py`** — every route and method, compared against
  `tests/url_map_snapshot.txt`. If a route change is intentional, regenerate
  with `UPDATE_URL_MAP=1 python -m unittest tests.test_url_map`.
- **`test_assets.py`** — the dashboard's `<link>`/`<script>` order must match the
  numeric file prefixes, every referenced asset must exist, and stylesheets must
  not use `@import`.
- **`test_partials.py`** — `dashboard.html` stays a shell: every `{% include %}`
  resolves, every partial is included exactly once, and no inline
  `<style>`/`<script>` block creeps back in.
- **`test_permissions.py`** — the permission→category mapping and the
  consolidated `permission_required` behaviour (401 / 403 / 200).
- **`test_authz_matrix.py`** — every role template against every guarded
  endpoint (403 where the template lacks the permission, never 403 where it has
  it), plus reviewed allowlists for the routes that are public or login-only and
  a check that the new-user form's role preview matches the enforced template.

Two tiers need a database:

- `test_pos_flow.py` — **always on**, read-only: the login endpoint must reject
  malformed and unknown PINs. Skips when PostgreSQL is unreachable.
- `test_sales_phase3.py` — **opt-in**, writes real sales: totals equal the line
  items, quantities are charged and cooked, the client cannot shave a total, a
  cash tender below the total is refused, a replayed key charges once, and a
  discount cannot exceed the sale. Run with `POS_SMOKE_PIN=<pin>`.
- `test_inventory_phase4.py` — **opt-in**, creates and removes its own stock:
  a sale removes exactly the recipe quantity, receiving leaves a visible
  movement, an oversell is refused, the low-stock boundary is inclusive, and two
  tills selling the last unit cannot both succeed.
- `test_config_phase5.py` — **opt-in**, edits real settings: the settings
  round-trip, tax-rate and field-length validation, duplicate/category rules on
  menu items, branch scoping, the `role_template` contract, and that creating a
  second branch still works.
- `test_customers_phase6.py` — **opt-in**, writes real customers: name and phone
  rules, one profile per phone per branch, empty counters and an empty 360 for a
  new customer, notes and feedback staying with their customer, deletion blocked
  once there is sales history, and no cross-branch editing.
- `test_reports_phase7.py` — **opt-in**, inserts dated sales and compares the
  reports with the same figures computed in SQL: today/yesterday/week/month
  windows, inclusive ranges, the midnight boundary, empty ranges reporting zero,
  and no sales leaking across branches.
- Every suite that writes cleans up after itself through `tests/support.py`, and
a full run leaves every table unchanged (checked by comparing row counts before
and after). The full run is 321 tests. Without `POS_SMOKE_PIN` the database-gated
tests are skipped, so a green build without the PIN means only the read-only
checks passed, not that the sale path ran.
- `test_prep_timers_phase18.py` and `test_kitchen_stations_report_phase18.py` —
  **opt-in**: the station timer events (`started`/`ready`/`completed`/`reopened`,
  written only on a real change) and the per-station kitchen report (tickets,
  items, wait, prep, percent under 5 minutes, branch scoping, old tickets
  excluded).
- `test_perf_phase11.py` — **opt-in**, asserts that the cost of an order does
not grow with its line count (measured as table reads, not wall clock), that a
hundred sequential sales stay flat and give their connections back, that ten
cashiers racing for the last unit produce one winner, that a nine-hour-old
session cookie is refused while a fresh one works, that the list endpoints answer
under two seconds with forty extra menu items, and that fifty sales do not grow
the process by more than 10MB.
- `test_idempotency_phase9.py` — **opt-in**, sells real menu items and replays
the same idempotency key: twice in sequence, from three threads at once, from
another branch (which must not receive this branch's order), after the key has
expired, and with no key at all; plus the store's first-write-wins rule and the
24-hour expiry measured against the database clock.
- `test_mpesa_phase8.py` — **opt-in**, inserts pending M-Pesa transactions and
  drives the callback locally: paid/failed/replayed callbacks, an underpayment
  that must not settle the sale, the shared secret when configured, the
  callback-before-sale ordering, and credential encryption plus sandbox vs
  production URLs (those two always run, no database needed).
- `test_auth_phase1.py` — **always on**, read-only: PIN formats, unknown PINs,
  the rate limiter, and (with a PIN) session expiry, logout and change-PIN
  validation. Run it with `POS_SMOKE_PIN=<pin>` to exercise the gated half.
- `test_pos_flow.py` — **opt-in**, writes one real sale: logs in with a real PIN,
  lists the menu, places an order, replays it to check idempotency, and confirms
  it reaches the kitchen feed. Runs only when a PIN is supplied:

  ```bash
  POS_SMOKE_PIN=123456 python -m unittest tests.test_pos_flow -v
  ```

`.github/workflows/tests.yml` runs the byte-compile check and the whole suite on
every push and pull request. No PostgreSQL is provisioned there, so the
database-gated tests report as skipped rather than failing.

`tests/manual/auth_console_tests.js` is separate: paste it into the browser
console while the app is running.

### Layout check (browser)

`tests/browser/topbar_layout.js` drives headless Chrome over the DevTools
protocol (no npm install, no test framework) and fails if the dashboard top bar
overflows its card, pushes a chip outside it, clips a label, or overlaps the
page title at any of nine widths from 1920px down to 360px. Whole chips that
do not fit move into the overflow menu behind a three-dot button (Refresh,
the session timer and the branch stay on the bar), with a red badge on the dot
when a hidden chip is in an error state; the check also opens the menu, hits
the dot, and confirms Escape closes it. Point it at a running app:

```bash
node tests/browser/topbar_layout.js                 # APP_URL defaults to :5000
APP_URL=http://127.0.0.1:5000 node tests/browser/topbar_layout.js
```

It exits 0 when clean, 1 with the offending widths, and 2 when it cannot run.
`CHROME_PATH` overrides the browser binary if the default locations miss it.

### Accessibility audit (browser)

`tests/browser/a11y_audit.js` uses the same harness to check what a machine can
judge on the real page: every control has an accessible name, every field has a
label, ids are unique, images have `alt`, `<html lang>` is set, the focus ring is
visible on the twelve stops `Tab` reaches, every modal fits the viewport at the
same nine widths, the PIN pad is built from real buttons, and EN/SW/FR carry the
same keys — switching language re-renders labels (`Login` → `Ingia` →
`Connexion`) without a reload. It plants a nameless button, an unlabelled input
and a duplicate id on every run and fails if it cannot detect them, so a clean
report means something.

```bash
node tests/browser/a11y_audit.js                    # APP_URL defaults to :5000
```

It does not judge contrast, screen-reader output or reading order; those still
need a person.

### Modal stacking (browser)

`tests/browser/modal_stack.js` opens each dialog on top of the one it is opened
from and asks the browser which element is actually at the centre of the second
dialog, so a modal that renders behind its parent is caught rather than assumed.
It covers ten real parent/child flows, the open-open-close-open case, raising a
lower modal, dialogs shown by direct DOM (the inline handlers), and a modal
nested in another modal's markup. It also fails if any script outside the modal
manager assigns `style.zIndex` itself, which is how the 360 profile came to be
pinned to the bottom of the stack.

```bash
node tests/browser/modal_stack.js                    # APP_URL defaults to :5000
```

`tests/browser/login_lockout.js` uses the same approach for the login screen:
a five-digit PIN is refused before any request, five wrong PINs lock the till,
a locked screen sends nothing, and a reload clears the lock. It only submits
wrong PINs, so it is safe to point at a live account.

### All browser checks

`tests/browser/run_all.js` runs all 29 browser checks in `tests/browser/` one
after another and gives one exit status, so a release pass is a single command:

```bash
LOGIN_PIN=<admin pin> node tests/browser/run_all.js  # APP_URL defaults to http://127.0.0.1:5000
node tests/browser/run_all.js sidebar                # only matching files
```

On PowerShell:

```powershell
$env:LOGIN_PIN = "<admin pin>"
node tests/browser/run_all.js
```

It prints PASS/FAIL per file and exits 1 if any of them failed.
`tests/browser/sidebar_empty_state.js` is the sidebar and order-panel check: it
pins the collapsed sidebar's 44px icon-only nav button and the "No items in
order" placeholder (centered, dashed, 120px of reserved height).

`tests/browser/kitchen_stations.js` opens Settings, Manage Stations: the dialog
uses the shared header and card, the default station cannot be deleted, a
station can be added and deleted through the UI, and the dialog fits
1440/1024/768/360px. `tests/browser/menu_station_mapping.js` checks the menu
item station chip and the Stations dialog. `tests/browser/kds_station_tabs.js`
builds a two-station ticket and checks the station tabs, the All view chips and
`Ready 1/2 stations`, the scoped status buttons, the print header and the
1440/768/360px layout. `tests/browser/kds_timer.js` places a real two-station
order and proves the auto-complete timer waits while one station group is still
preparing, then completes it and the API answers `completed`. It also checks the
per-station prep timers (`waiting mm:ss` / `prep mm:ss`).

Further checks: `category_routing.js`, `receipt_station_setting.js`,
`combos_kitchen.js`, `combos_manager.js`, `combos_pos.js`,
`menu_variants_manager.js`, `menu_variants_pos.js`, `reports_item_sales.js`,
`reports_combo_components.js`, `reports_kitchen_stations.js`, `sidebar_collapsed.js`
and `pos_cart_layout.js`. The full list is in `tests/browser/run_all.js`.

`tests/browser/menu_manager_empty.js` logs in, opens Menu Management and
requires the list to settle on either its rows or the shared `.empty-state`
placeholder — it fails if the panel is left on "Loading menu items...". Set
`LOGIN_PIN` if the admin PIN is not the development default.

`tests/browser/reports_empty_row.js` generates a report for a range with no
sales and requires the Detailed Data table to show its placeholder row, with the
reserved padding and background. It skips itself if that range holds a sale.

### Release checklist

Run through this before tagging a release:

1. `POS_SMOKE_PIN=<admin pin> python -m unittest discover` — green (database-gated tests may be skipped).
2. `LOGIN_PIN=<admin pin> node tests/browser/run_all.js` — all 29 browser checks pass, including the
   menu manager's empty state (`menu_manager_empty.js`).
3. `POS_SMOKE_PIN=<pin> python -m unittest tests.test_pos_flow -v` — the full
   sale path runs against a real database.
4. URL map unchanged, or the snapshot regenerated deliberately.
5. No new file in `static/` without a load-order prefix, and the guardrails
   prove the order still matches `dashboard.html`.
6. Tag the last commit before the change for rollback — `pre-partials` and
   `pre-topbar-fix` follow that naming.
7. Any credential that touched a log, script or commit is rotated.

## User Guide

### Menu Management / Recipes

In **Settings** → **Menu Management**, open the recipe for a menu item.
Recipe ingredients can be added, removed, and their quantity edited in place:
change the quantity in the row and click Save. Changes affect inventory
deduction on sale.

### Kitchen Stations

A kitchen station is a place that prepares food, for example Kitchen, Grill or
Bar. Stations belong to a branch. Every branch starts with one default station
(Kitchen, code MAIN), and the default station cannot be deleted.

1. Go to **Settings** → **Manage Stations**
2. Enter a name and a code (2–20 letters, digits or dashes), then click **Add Station**
3. Use **Edit** to rename a station, change its code or sort order, or make it inactive
4. Use **Make default** to pick the station that receives old tickets and unmapped items
5. A station in use by menu items or open tickets cannot be deleted; the message gives the counts

To route a menu item to a station, go to **Settings** → **Menu Management**.
The add form has a station selector, and every item row has a **Stations**
button and a station chip. Version 1 allows one station per menu item.

On the **Kitchen Display**, when the branch has more than one active station, a
row of tabs shows **All Stations** plus each station. The All view lists every
line with a station chip and a `Ready 1/2 stations` count. A station view shows
only that station's lines, and its Start Preparing / Mark Ready buttons move
only that station's part of the ticket. The chosen station is kept in the
browser for that branch until the tab is closed. Printing from a station view
adds a station header to the ticket. A branch with one active station sees no
tabs and the same screen as before.

The 5-minute auto-complete timer closes a ticket only when every station
group is ready.

### Adding Menu Items

1. Navigate to **Settings** → **Menu Management**
2. Click **Add New Menu Item**
3. Enter item details (name, price, category, optional recipe ingredients)
4. Click **Add to Menu**

### Managing Inventory

1. Go to **Settings** → **Inventory Management**
2. Add inventory items with name, unit of measurement, reorder level, and cost per unit
3. Receive stock by clicking **Receive Stock** and entering quantity
4. Link ingredients to menu items via the recipe system

### Adding Users

1. Go to **Settings** → **User Management**
2. Click **Add New User**
3. Enter full name, 6–8 digit PIN, role, and branch permissions
4. Click **Add User**

### Managing Branches

1. Go to **Settings** → **Branch Management**
2. Click **View Branches** to add, edit, or switch between branches
3. Set a default branch for new users

### Table Management

1. Go to **Tables** tab in the sidebar
2. Create table sections (e.g., Main Dining, Outdoor Patio)
3. Add tables to sections with capacity and notes
4. Track table status: available → occupied → reserved → cleaning

### Customer 360° Profile

1. Go to **Customers** tab
2. View full customer profiles with purchase history, loyalty points, preferences
3. Add notes, feedback, and track churn risk
4. Redeem loyalty points for discounts

### Loyalty points rules

- **Earn:** 1 point per KSh 100 of food actually paid, after the tier discount and the points discount (before VAT and tip). This is a policy change: points used to be earned on the food amount before discounts.
- **Value:** 100 points = KSh 50.
- **Tier:** Bronze 0–499 (no discount), Silver 500–999 (5% off food), Gold 1000+ (10% off food). Tier is based on lifetime earned points, so redeeming points does not lower it.
- **Lifetime points:** they start at the balance at migration time plus points earned afterwards. Points earned before the loyalty ledger existed are not counted toward lifetime.
- **Redeem:** in steps of 100 points, not more than the balance and not worth more than the food amount after the tier discount. A sale that redeems points also earns points on the same sale. The server refuses a bad value and the sale does not happen.

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/auth/login` | POST | User login with PIN |
| `/api/auth/logout` | POST | User logout |
| `/api/auth/me` | GET | Get current user info |
| `/api/auth/permissions` | GET | Get user permissions |
| `/api/auth/change-pin` | POST | Change user PIN |
| `/api/setup/status` | GET | Check setup status |
| `/api/setup/init` | POST | Initialize system |
| `/api/menu-items` | GET/POST | List or create menu items |
| `/api/menu-items/<id>` | DELETE | Delete a menu item |
| `/api/menu-items/<id>/ingredients` | GET/POST | Manage recipe ingredients |
| `/api/recipe-ingredients/<id>` | PUT | Update a recipe ingredient quantity |
| `/api/inventory` | GET/POST | List or create inventory items |
| `/api/inventory/<id>/receive` | POST | Receive stock |
| `/api/inventory/<id>` | DELETE | Delete inventory item |
| `/api/inventory/transactions` | GET | List inventory transactions |
| `/api/inventory/available-for-recipe` | GET | Available items for recipes |
| `/api/orders` | POST | Create new order (with idempotency) |
| `/api/kitchen-orders` | GET | Get active kitchen orders |
| `/api/kitchen-orders/<id>/status` | PUT | Update order status |
| `/api/kitchen-orders/completed` | DELETE | Clear completed orders |
| `/api/customers` | GET/POST | List or create customers |
| `/api/customers/<id>` | PUT/DELETE | Update or delete customer |
| `/api/customers/<id>/loyalty` | GET | Loyalty statement: balance, lifetime points, tier, ledger |
| `/api/customers/<id>/points-adjust` | POST | Adjust loyalty points with a note |
| `/api/customers/<id>/notes` | GET/POST | Customer visit notes |
| `/api/customers/<id>/feedback` | GET/POST | Customer feedback |
| `/api/customers/<id>/purchases` | GET | Purchase history |
| `/api/customers/<id>/clv-history` | GET | Customer lifetime value |
| `/api/customers/<id>/preferences` | GET/PUT | Customer preferences |
| `/api/customers/<id>/communications` | GET | Communication history |
| `/api/customers/<id>/churn-risk` | GET | Churn risk analysis |
| `/api/customers/analytics` | GET | Customer analytics |
| `/api/sales` | GET | Get sales data |
| `/api/pos/apply-discount` | POST | Apply discount to order |
| `/api/users` | GET/POST | List or create users |
| `/api/users/<id>` | PUT/DELETE | Update or delete user |
| `/api/users/<id>/permissions` | GET/PUT | Granular permissions |
| `/api/users/<id>/reset-pin` | POST | Reset user PIN |
| `/api/branches` | GET/POST | List or create branches |
| `/api/branches/<id>` | PUT/DELETE | Update or delete branch |
| `/api/branches/<id>/switch` | POST | Switch active branch |
| `/api/branches/<id>/set-default` | POST | Set default branch |
| `/api/restaurant/info` | GET/POST | Restaurant settings |
| `/api/table-sections` | GET/POST | Table sections |
| `/api/restaurant-tables` | GET/POST | Restaurant tables |
| `/api/restaurant-tables/<id>` | PUT/DELETE | Update or delete table |
| `/api/restaurant-tables/status` | PUT | Update table status |
| `/api/restaurant-tables/<id>/reserve` | POST | Reserve a table |
| `/api/restaurant-tables/reservation/release` | POST | Release reservation |
| `/api/restaurant-tables/<id>/confirm-occupancy` | POST | Confirm occupancy |
| `/api/reports/inventory` | GET | Inventory report |
| `/api/reports/customers` | GET | Customer report |
| `/api/reports/loyalty` | GET | Loyalty ledger report (issued, redeemed, outstanding, top customers) |
| `/api/reports/staff` | GET | Staff report |
| `/api/reports/financial` | GET | Financial report |
| `/api/permissions/categories` | GET | Permission categories |
| `/api/health` | GET | Health check |
| `/api/health/detailed` | GET | Detailed health check |
| `/api/health/db` | GET | Database health check |

## M-Pesa Integration

The system supports Safaricom M-Pesa STK Push for mobile payments.

**Status:** STK Push initiation is implemented and verified against the
Safaricom sandbox (token + push accepted, transaction recorded pending).
Callback settlement requires a public HTTPS callback URL and has not been
verified live; use a tunnel or deploy to a VPS to complete the flow. Callback
handling, underpayment, and replay are covered by tests.

To complete a live flow, the callback URL in **Settings → M-Pesa Settings** must
be a public HTTPS URL that Safaricom can reach, for example
`https://pos.example.com/api/mpesa/callback`.

### Setup

1. Go to **Settings** → **M-Pesa Settings**
2. Enter your M-Pesa API credentials:
   - Consumer Key & Secret
   - Passkey
   - Shortcode (Paybill or Till Number)
   - Callback URL
3. Credentials are encrypted before storage using Fernet encryption
4. Test in sandbox mode before going to production

The sandbox Lipa na M-Pesa shortcode is `174379`. Use the matching sandbox
passkey and a real public HTTPS callback URL. Do not leave the placeholder
`https://example.com/mpesa/callback` if you want callbacks to settle payments.

### Configuration

| Variable | Description |
|----------|-------------|
| `MPESA_DEFAULT_ENVIRONMENT` | `sandbox` or `production` |
| `MPESA_DEFAULT_CALLBACK_URL` | Your callback URL |
| `MPESA_ENCRYPTION_KEY` | Fernet key for encrypting credentials |

### Testing M-Pesa locally with a tunnel

Safaricom can only send callbacks to a public HTTPS URL. To test the full flow
from your machine, open a tunnel to the app:

```bash
ngrok http 5000
# or
cloudflared tunnel --url http://localhost:5000
```

1. Copy the public HTTPS URL the tunnel prints.
2. In **Settings → M-Pesa Settings**, set **Callback URL** to
   `https://<public-url>/api/mpesa/callback` and save.
3. Initiate an STK push from the Process Payment modal.
4. Watch the app log:

   ```bash
   docker compose logs app --tail 40
   ```

   Look for `M-Pesa callback received`.
5. Check the transaction in **M-Pesa Transactions**. It should move from
   `pending` to `paid`.

The tunnel URL is temporary and changes when you restart the tunnel. Production
needs a permanent public HTTPS URL, such as your domain behind a reverse proxy.

## Troubleshooting

### Database Connection Failed

```bash
# Check if PostgreSQL is running
# Windows
net start postgresql-14

# Linux
sudo systemctl start postgresql

# Verify connection
psql -U postgres -d restaurant_pos -c "SELECT 1"
```

### 500 Internal Server Error

- Check Flask terminal for detailed error messages
- Verify database schema is up to date (`python tools/manage_db.py status`)
- Ensure all dependencies are installed (`pip install -r requirements.txt`)

### Charts Not Displaying

- Clear browser cache (Ctrl+F5)
- Check browser console for errors
- Verify sales data exists in database

### Menu Items Not Showing

- Run auto-sync from the refresh button
- Check if items exist in database: `SELECT * FROM menu_items;`
- Clear localStorage: `localStorage.removeItem('menuItems')`

## Security Best Practices

**PIN storage:** PINs are stored as salted bcrypt hashes (cost 12), not SHA-256.
Each hash has its own random salt, and the stored value carries the algorithm
and cost (`$2b$12$...`), so a future change can detect old rows. Existing rows
that still hold the legacy SHA-256 hex are verified with SHA-256 on login and
then re-hashed with bcrypt on success (transparent upgrade) — users keep their
PIN and no reset is needed. Migration 019 widens `users.pin_hash` to
`VARCHAR(255)`. The PIN and its hash are never written to logs.

1. **Change Default Passwords** - Always change the default database password
2. **Use HTTPS** - Set `PRODUCTION=true` and configure SSL in production
3. **Secure Secret Key** - Generate a strong `SECRET_KEY` (use `python tools/generate_key.py`)
4. **Regular Backups** - Schedule daily database backups
5. **Audit Logs** - Regularly review audit logs for suspicious activity
6. **Update Dependencies** - Regularly run `pip install --upgrade -r requirements.txt`
7. **Encrypt M-Pesa Credentials** - Use a strong encryption key for API credentials
8. **Rate Limiting** - Keep rate limiting enabled in production

## Browser Support

| Browser | Version | Support |
|---------|---------|---------|
| Google Chrome | 90+ | Full |
| Mozilla Firefox | 88+ | Full |
| Microsoft Edge | 90+ | Full |
| Safari | 14+ | Full |

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Flask community for the excellent framework
- Chart.js for beautiful charts
- Font Awesome for amazing icons
- Safaricom for M-Pesa API
- All contributors and testers

---

**Made with ❤️ for restaurant owners and staff**
