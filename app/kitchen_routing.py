"""Kitchen station routing helpers shared by orders and the kitchen display.

An order line carries the station that prepares it:

    {"id": 12, "name": "Nyama Choma", "quantity": 1,
     "station_code": "GRILL", "station_name": "Grill"}

The ticket adds a per-station status map keyed by station code, not by station
serial id:

    station_status = {"MAIN": "new", "GRILL": "preparing"}

The key is the code because the delete guard in app/api/kitchen_stations.py
matches ``items[].station_code`` and this map by the same code. Writing ids
would silently break that guard.
"""

DONE_STATUSES = {'completed', 'done'}
READY_STATUSES = {'ready', 'completed', 'done'}


def derive_order_status(station_status):
    """Order status from the station groups.

    All groups done -> completed; all groups ready (or done) -> ready; any
    group started -> preparing; otherwise new. An empty map keeps the current
    behaviour of a new ticket.
    """
    values = list((station_status or {}).values())
    if not values:
        return 'new'
    if all(value in DONE_STATUSES for value in values):
        return 'completed'
    if all(value in READY_STATUSES for value in values):
        return 'ready'
    if any(value != 'new' for value in values):
        return 'preparing'
    return 'new'


def normalise_station_status(raw_status, order_status, default_code):
    """Return the station status map for a ticket.

    Old tickets have an empty map. They are shown under the branch default
    station with the ticket's own status, so they are never hidden.
    """
    mapping = dict(raw_status or {})
    if not mapping and default_code:
        mapping[default_code] = order_status or 'new'
    return mapping


def load_category_rules(cur, branch_id):
    """Map lower(category) -> station for one branch, in one query.

    A rule is a default for new items, not a lock: an explicit
    menu_item_stations row still wins. Inactive stations are skipped, so an
    inactive station never receives a line.
    """
    cur.execute("""
        SELECT LOWER(r.category) AS category, s.id, s.code, s.name
        FROM kitchen_station_category_rules r
        JOIN kitchen_stations s ON s.id = r.station_id
        WHERE r.branch_id = %s AND s.branch_id = %s AND s.is_active
    """, (branch_id, branch_id))
    return {
        row['category']: {'id': row['id'], 'code': row['code'], 'name': row['name']}
        for row in cur.fetchall()
    }


def station_for_item(menu_item_id, category, stations_by_item, category_rules,
                     default_station):
    """The station that makes one menu item.

    Precedence, the same in the order API and the menu API: an explicit row,
    then the category rule, then the branch default. One station per item still
    holds; the rule only decides which station that is.
    """
    station = (stations_by_item or {}).get(menu_item_id)
    if station:
        return station
    key = (category or '').strip().lower()
    if key:
        rule = (category_rules or {}).get(key)
        if rule:
            return rule
    return default_station


def attach_stations(lines, stations_by_menu_item, default_station,
                    category_rules=None):
    """Return order lines with station_code/station_name filled in.

    New lines already carry the station. A line without one follows the same
    precedence as the rest of routing: explicit row, category rule, branch
    default. Old tickets therefore still land on the default station.
    """
    result = []
    for line in lines or []:
        item = dict(line)
        if not item.get('station_code'):
            station = None
            if item.get('id'):
                station = station_for_item(
                    item.get('id'), item.get('category'), stations_by_menu_item,
                    category_rules, default_station,
                )
            elif default_station:
                station = default_station
            if station:
                item['station_code'] = station['code']
                item['station_name'] = station.get('name') or station['code']
        result.append(item)
    return result
