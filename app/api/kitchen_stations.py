"""Kitchen stations per branch.

Stations route menu items to the place that prepares them. The Kitchen Display
filters by station, so a cook at the Grill sees only Grill items. With one
station ("Kitchen", code MAIN) the display behaves exactly as before.

Permissions:
  - reading is allowed to anyone who can see the kitchen, the menu or settings
  - managing stations needs settings.kitchen_stations (admin and manager)
"""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers
from app.api.menu import MENU_CATEGORIES

bp = Blueprint('kitchen_stations', __name__)

CODE_PATTERN = re.compile(r'^[A-Z0-9-]{2,20}$')
PRINTER_TYPE_PATTERN = re.compile(r'^[a-z0-9_-]{1,20}$')
PRINTER_NAME_MAX = 120


def _branch_id():
    return session.get('branch_id')


def _branch_fallback_printer(cur, branch_id):
    """The branch fallback printer from branches.settings, or None."""
    cur.execute(
        "SELECT settings->>'fallback_printer' AS fallback_printer FROM branches WHERE id = %s",
        (branch_id,),
    )
    row = cur.fetchone()
    value = (row or {}).get('fallback_printer') or ''
    return value.strip() or None


def _clean_printer_name(raw):
    """Trim and check a printer name. Empty means no printer (use fallback)."""
    if raw is None:
        return None, None
    if not isinstance(raw, str):
        return None, 'printer_name must be text'
    name = sanitize_string(raw).strip()
    if not name:
        return None, None
    if len(name) > PRINTER_NAME_MAX:
        return None, f'Printer name must be {PRINTER_NAME_MAX} characters or fewer'
    return name, None


def _station_json(row):
    station = dict(row)
    station['item_count'] = int(station.get('item_count') or 0)
    return station


def _clean_station_fields(data, partial=False):
    """Validate name, code, sort_order and flags. Returns (fields, error)."""
    fields = {}

    if not partial or 'name' in data:
        name = sanitize_string(str(data.get('name') or '')).strip()
        if not name:
            return None, 'Station name is required'
        if len(name) > 80:
            return None, 'Station name must be 80 characters or fewer'
        fields['name'] = name

    if not partial or 'code' in data:
        code = sanitize_string(str(data.get('code') or '')).strip().upper()
        if not code:
            return None, 'Station code is required'
        if not CODE_PATTERN.match(code):
            return None, 'Station code must be 2-20 letters, digits or dashes'
        fields['code'] = code

    if 'sort_order' in data:
        try:
            fields['sort_order'] = int(data.get('sort_order') or 0)
        except (TypeError, ValueError):
            return None, 'sort_order must be a whole number'

    for flag in ('is_active', 'is_default'):
        if flag in data:
            if not isinstance(data[flag], bool):
                return None, f'{flag} must be true or false'
            fields[flag] = data[flag]

    if 'printer_name' in data:
        printer_name, error = _clean_printer_name(data.get('printer_name'))
        if error:
            return None, error
        fields['printer_name'] = printer_name

    if 'printer_type' in data:
        raw_type = data.get('printer_type')
        if raw_type is None:
            fields['printer_type'] = 'default'
        elif not isinstance(raw_type, str):
            return None, 'printer_type must be text'
        else:
            printer_type = raw_type.strip().lower() or 'default'
            if not PRINTER_TYPE_PATTERN.match(printer_type):
                return None, 'printer_type must be 1-20 letters, digits, dashes or underscores'
            fields['printer_type'] = printer_type

    return fields, None


def _find_station(cur, station_id, branch_id):
    cur.execute(
        "SELECT * FROM kitchen_stations WHERE id = %s AND branch_id = %s",
        (station_id, branch_id),
    )
    return cur.fetchone()


def _station_usage(cur, branch_id, station_id, code):
    """Count menu items and open tickets that point at this station."""
    cur.execute(
        "SELECT COUNT(*) AS n FROM menu_item_stations WHERE station_id = %s",
        (station_id,),
    )
    menu_items = int(cur.fetchone()['n'] or 0)

    # Older tickets have no station key at all, so they never block a delete.
    # The key is the station code, not the id, so a recreated station with the
    # same code still matches its history.
    cur.execute("""
        SELECT COUNT(*) AS n
        FROM kitchen_orders ko
        WHERE ko.branch_id = %s
          AND ko.status IN ('new', 'preparing', 'ready')
          AND (
              (jsonb_typeof(ko.items) = 'array' AND EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(ko.items) AS line
                  WHERE line->>'station_code' = %s
              ))
              OR (ko.station_status ? %s)
          )
    """, (branch_id, code, code))
    open_tickets = int(cur.fetchone()['n'] or 0)

    return menu_items, open_tickets


@bp.route('/api/kitchen-stations', methods=['GET'])
@login_required
@any_granular_permission_required(
    'kitchen.view_orders', 'menu.view', 'settings.restaurant', 'settings.kitchen_stations',
)
def get_kitchen_stations():
    """List the branch's stations, default first, then by sort order and name."""
    conn = None
    try:
        branch_id = _branch_id()
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected', 'stations': []}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'stations': []}), 500

        cur = conn.cursor()
        cur.execute("""
            SELECT s.*, COUNT(mis.menu_item_id) AS item_count
            FROM kitchen_stations s
            LEFT JOIN menu_item_stations mis ON mis.station_id = s.id
            WHERE s.branch_id = %s
            GROUP BY s.id
            ORDER BY s.is_default DESC, s.sort_order, LOWER(s.name)
        """, (branch_id,))
        stations = [_station_json(row) for row in cur.fetchall()]
        fallback_printer = _branch_fallback_printer(cur, branch_id)
        cur.close()

        return jsonify({
            'success': True,
            'stations': stations,
            'fallback_printer': fallback_printer,
        })

    except Exception as e:
        logger.error(f"Error listing kitchen stations: {e}")
        return jsonify({'success': False, 'error': str(e), 'stations': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/kitchen-stations', methods=['POST'])
@login_required
@granular_permission_required('settings.kitchen_stations')
def create_kitchen_station():
    """Create a station. The first station in a branch becomes the default."""
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        branch_id = _branch_id()
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        data = request.get_json(silent=True) or {}
        fields, error = _clean_station_fields(data)
        if error:
            return jsonify({'success': False, 'error': error}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        conn.autocommit = False
        cur = conn.cursor()

        cur.execute(
            "SELECT id, name, code FROM kitchen_stations WHERE branch_id = %s AND "
            "(LOWER(name) = LOWER(%s) OR UPPER(code) = UPPER(%s))",
            (branch_id, fields['name'], fields['code']),
        )
        existing = cur.fetchone()
        if existing:
            conn.rollback()
            return jsonify({'success': False, 'error': 'A station with this name or code already exists'}), 400

        cur.execute("SELECT COUNT(*) AS n FROM kitchen_stations WHERE branch_id = %s", (branch_id,))
        is_first = int(cur.fetchone()['n'] or 0) == 0
        make_default = fields.get('is_default', False) or is_first

        if make_default and not fields.get('is_active', True):
            conn.rollback()
            return jsonify({'success': False, 'error': 'Activate the station before making it default'}), 400

        if make_default:
            cur.execute(
                "UPDATE kitchen_stations SET is_default = FALSE WHERE branch_id = %s AND is_default",
                (branch_id,),
            )

        cur.execute("""
            INSERT INTO kitchen_stations
                (branch_id, name, code, sort_order, is_default, is_active,
                 printer_name, printer_type)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            branch_id,
            fields['name'],
            fields['code'],
            fields.get('sort_order', 0),
            make_default,
            fields.get('is_active', True),
            fields.get('printer_name'),
            fields.get('printer_type', 'default'),
        ))
        station_id = cur.fetchone()['id']

        conn.commit()
        cur.close()

        logger.info(f"Kitchen station created: {fields['code']} (ID: {station_id}) for branch {branch_id}")
        return jsonify({'success': True, 'id': station_id, 'is_default': make_default})

    except Exception as e:
        if conn:
            conn.rollback()
        logger.error(f"Error creating kitchen station: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)


def _category_rules_payload(cur, branch_id):
    """The branch's category rules, one row per routed category."""
    cur.execute("""
        SELECT r.id, r.category, r.station_id, s.name AS station_name,
               s.code AS station_code, s.is_active AS station_is_active
        FROM kitchen_station_category_rules r
        JOIN kitchen_stations s ON s.id = r.station_id
        WHERE r.branch_id = %s AND s.branch_id = %s
        ORDER BY LOWER(r.category)
    """, (branch_id, branch_id))
    return [dict(row) for row in cur.fetchall()]


@bp.route('/api/kitchen-stations/category-rules', methods=['GET'])
@login_required
@any_granular_permission_required(
    'kitchen.view_orders', 'menu.view', 'settings.restaurant', 'settings.kitchen_stations',
)
def get_category_rules():
    """List the category rules and the categories a rule may name."""
    conn = None
    try:
        branch_id = _branch_id()
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected', 'rules': []}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'rules': []}), 500

        cur = conn.cursor()
        rules = _category_rules_payload(cur, branch_id)
        cur.close()
        return jsonify({
            'success': True,
            'rules': rules,
            'categories': MENU_CATEGORIES,
        })

    except Exception as e:
        logger.error(f"Error listing category rules: {e}")
        return jsonify({'success': False, 'error': str(e), 'rules': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/kitchen-stations/category-rules', methods=['PUT'])
@login_required
@granular_permission_required('settings.kitchen_stations')
def replace_category_rules():
    """Replace the whole list of category rules for the branch.

    One round trip per save, like the other replace routes. A category with no
    station (or station_id null) is unrouted and stores no row. The category
    must be one the menu uses, so a typo cannot create a rule that never
    matches.
    """
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        branch_id = _branch_id()
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        data = request.get_json(silent=True) or {}
        raw_rules = data.get('rules')
        if not isinstance(raw_rules, list):
            return jsonify({'success': False, 'error': 'rules must be a list'}), 400

        by_lower = {name.lower(): name for name in MENU_CATEGORIES}
        seen = set()
        cleaned = []
        for raw in raw_rules:
            if not isinstance(raw, dict):
                return jsonify({'success': False, 'error': 'Each rule must be an object'}), 400
            category = by_lower.get(str(raw.get('category') or '').strip().lower())
            if not category:
                return jsonify({
                    'success': False,
                    'error': (
                        f'Unknown category "{raw.get("category")}". '
                        f'Use one of: {", ".join(MENU_CATEGORIES)}'
                    ),
                }), 400
            if category in seen:
                return jsonify({
                    'success': False,
                    'error': f'Category "{category}" appears more than once',
                }), 400
            seen.add(category)

            station_id = raw.get('station_id')
            if station_id in (None, ''):
                continue
            try:
                station_id = int(station_id)
            except (TypeError, ValueError):
                return jsonify({'success': False, 'error': 'station_id must be a station id'}), 400
            cleaned.append((category, station_id))

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        conn.autocommit = False
        cur = conn.cursor()

        # Every station must belong to this branch and be active, or the rule
        # would send lines to a station that cannot cook them.
        for category, station_id in cleaned:
            cur.execute(
                "SELECT id FROM kitchen_stations WHERE id = %s AND branch_id = %s AND is_active",
                (station_id, branch_id),
            )
            if not cur.fetchone():
                conn.rollback()
                return jsonify({
                    'success': False,
                    'error': f'Station not found in this branch for category "{category}"',
                }), 400

        cur.execute(
            "DELETE FROM kitchen_station_category_rules WHERE branch_id = %s",
            (branch_id,),
        )
        for category, station_id in cleaned:
            cur.execute("""
                INSERT INTO kitchen_station_category_rules (branch_id, category, station_id)
                VALUES (%s, %s, %s)
            """, (branch_id, category, station_id))

        rules = _category_rules_payload(cur, branch_id)
        conn.commit()
        cur.close()

        logger.info(f"Category routing saved for branch {branch_id}: {len(rules)} rules")
        return jsonify({'success': True, 'rules': rules})

    except Exception as e:
        if conn:
            conn.rollback()
        logger.error(f"Error saving category rules: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)


@bp.route('/api/kitchen-stations/<int:station_id>', methods=['PUT'])
@login_required
@granular_permission_required('settings.kitchen_stations')
def update_kitchen_station(station_id):
    """Rename, reorder, activate or deactivate a station, and set the default.

    Also accepts the station's printer_name and printer_type. The branch
    fallback printer (settings.fallback_printer) travels on this same PUT as
    `fallback_printer`, so the fallback field needs no new route; it is stored
    on the branch, not on the station.
    """
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        branch_id = _branch_id()
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        data = request.get_json(silent=True) or {}
        fields, error = _clean_station_fields(data, partial=True)
        if error:
            return jsonify({'success': False, 'error': error}), 400

        has_fallback = 'fallback_printer' in data
        fallback_printer = None
        if has_fallback:
            fallback_printer, error = _clean_printer_name(data.get('fallback_printer'))
            if error:
                return jsonify({
                    'success': False,
                    'error': error.replace('printer_name', 'fallback_printer'),
                }), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        conn.autocommit = False
        cur = conn.cursor()

        station = _find_station(cur, station_id, branch_id)
        if not station:
            conn.rollback()
            return jsonify({'success': False, 'error': 'Station not found'}), 404

        if 'is_default' in fields and not fields['is_default'] and station['is_default']:
            conn.rollback()
            return jsonify({'success': False, 'error': 'Set another station as default instead of clearing this one'}), 400

        if fields.get('is_default') and not fields.get('is_active', station['is_active']):
            conn.rollback()
            return jsonify({'success': False, 'error': 'Activate the station before making it default'}), 400

        if 'is_active' in fields and not fields['is_active'] and station['is_default']:
            conn.rollback()
            return jsonify({'success': False, 'error': 'The default station must stay active'}), 400

        if fields.get('is_default'):
            cur.execute(
                "UPDATE kitchen_stations SET is_default = FALSE WHERE branch_id = %s AND id <> %s AND is_default",
                (branch_id, station_id),
            )

        if 'name' in fields or 'code' in fields:
            cur.execute(
                "SELECT id FROM kitchen_stations WHERE branch_id = %s AND id <> %s AND "
                "(LOWER(name) = LOWER(%s) OR UPPER(code) = UPPER(%s))",
                (branch_id, station_id,
                 fields.get('name', station['name']), fields.get('code', station['code'])),
            )
            if cur.fetchone():
                conn.rollback()
                return jsonify({'success': False, 'error': 'A station with this name or code already exists'}), 400

        if fields:
            assignments = ', '.join(f"{column} = %s" for column in fields)
            cur.execute(
                f"UPDATE kitchen_stations SET {assignments}, updated_at = CURRENT_TIMESTAMP "
                "WHERE id = %s AND branch_id = %s",
                (*fields.values(), station_id, branch_id),
            )

        if has_fallback:
            if fallback_printer:
                cur.execute("""
                    UPDATE branches
                    SET settings = COALESCE(settings, '{}'::jsonb)
                                   || jsonb_build_object('fallback_printer', %s::text)
                    WHERE id = %s
                """, (fallback_printer, branch_id))
            else:
                cur.execute("""
                    UPDATE branches
                    SET settings = COALESCE(settings, '{}'::jsonb) - 'fallback_printer'
                    WHERE id = %s
                """, (branch_id,))

        conn.commit()
        cur.close()

        return jsonify({'success': True, 'id': station_id})

    except Exception as e:
        if conn:
            conn.rollback()
        logger.error(f"Error updating kitchen station {station_id}: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)


@bp.route('/api/kitchen-stations/<int:station_id>', methods=['DELETE'])
@login_required
@granular_permission_required('settings.kitchen_stations')
def delete_kitchen_station(station_id):
    """Delete an unused station.

    A station is in use while a menu item is routed to it or an open kitchen
    ticket names its code. Closed history does not block the delete.
    """
    conn = None
    try:
        branch_id = _branch_id()
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        conn.autocommit = False
        cur = conn.cursor()

        station = _find_station(cur, station_id, branch_id)
        if not station:
            conn.rollback()
            return jsonify({'success': False, 'error': 'Station not found'}), 404

        if station['is_default']:
            conn.rollback()
            return jsonify({
                'success': False,
                'error': 'Set another station as default before deleting this one',
            }), 409

        menu_items, open_tickets = _station_usage(cur, branch_id, station_id, station['code'])
        if menu_items or open_tickets:
            conn.rollback()
            item_word = 'menu item' if menu_items == 1 else 'menu items'
            ticket_word = 'open ticket' if open_tickets == 1 else 'open tickets'
            return jsonify({
                'success': False,
                'error': f'Station is used by {menu_items} {item_word} and {open_tickets} {ticket_word}. Move them first.',
                'menu_items': menu_items,
                'open_tickets': open_tickets,
            }), 409

        cur.execute(
            "DELETE FROM kitchen_stations WHERE id = %s AND branch_id = %s",
            (station_id, branch_id),
        )
        conn.commit()
        cur.close()

        logger.info(f"Kitchen station deleted: {station['code']} (ID: {station_id})")
        return jsonify({'success': True})

    except Exception as e:
        if conn:
            conn.rollback()
        logger.error(f"Error deleting kitchen station {station_id}: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            conn.autocommit = True
            release_db_connection(conn)
