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


def attach_stations(lines, stations_by_menu_item, default_station):
    """Return order lines with station_code/station_name filled in.

    New lines already carry the station. Lines from old tickets get the branch
    default station at read time.
    """
    result = []
    for line in lines or []:
        item = dict(line)
        station = stations_by_menu_item.get(item.get('id')) if item.get('id') else None
        if not item.get('station_code'):
            if not station and default_station:
                station = default_station
            if station:
                item['station_code'] = station['code']
                item['station_name'] = station.get('name') or station['code']
        result.append(item)
    return result
