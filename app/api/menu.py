"""Menu items and recipe ingredients."""
from app.core import *  # noqa: F401,F403 - shared Flask/db/security helpers
from app.kitchen_routing import load_category_rules, station_for_item

bp = Blueprint('menu', __name__)

# The join table allows many stations per item, but the first version routes each
# item to one station. Both the POST and the PUT endpoint enforce that limit.
V1_SINGLE_STATION_ERROR = 'The first version routes each menu item to one station'

# The categories the menu actually uses. A category rule must name one of these,
# so a typo cannot create a rule that never matches.
MENU_CATEGORIES = ['Mains', 'Sides', 'Drinks', 'Appetizers', 'Desserts']


def _stations_by_item(cur, item_ids):
    """Map item id -> [{id, name, code}] in one query (no query per item)."""
    if not item_ids:
        return {}
    cur.execute("""
        SELECT mis.menu_item_id, s.id, s.name, s.code
        FROM menu_item_stations mis
        JOIN kitchen_stations s ON s.id = mis.station_id
        WHERE mis.menu_item_id = ANY(%s)
        ORDER BY s.sort_order, s.name
    """, (list(item_ids),))
    mapped = {}
    for row in cur.fetchall():
        mapped.setdefault(row['menu_item_id'], []).append({
            'id': row['id'],
            'name': row['name'],
            'code': row['code'],
        })
    return mapped


def _variants_by_item(cur, item_ids):
    """Map item id -> [variant] in one query (no query per item).

    Every variant is returned, active and inactive, because Menu Management has
    to show a switched-off size. The POS filters on is_active.
    """
    if not item_ids:
        return {}
    cur.execute("""
        SELECT id, menu_item_id, name, price, recipe_multiplier, sort_order, is_active
        FROM menu_item_variants
        WHERE menu_item_id = ANY(%s)
        ORDER BY menu_item_id, sort_order, id
    """, (list(item_ids),))
    mapped = {}
    for row in cur.fetchall():
        mapped.setdefault(row['menu_item_id'], []).append({
            'id': row['id'],
            'name': row['name'],
            'price': float(row['price']) if row['price'] is not None else 0.0,
            'recipe_multiplier': (
                float(row['recipe_multiplier'])
                if row['recipe_multiplier'] is not None else 1.0
            ),
            'sort_order': row['sort_order'],
            'is_active': row['is_active'],
        })
    return mapped


# The menu item carries at most this many sizes. The API refuses more.
MAX_VARIANTS = 20
VARIANT_NAME_MAX = 80

# A combo carries at most this many parts, and each part quantity has a ceiling
# so a typing slip cannot turn into a huge stock deduction.
MAX_COMPONENTS = 20
COMPONENT_QUANTITY_MAX = 99

COMBO_RECIPE_ERROR = "A combo uses its components' recipes."
COMBO_MULTIPLIER_ERROR = (
    'A combo size changes the price only. Set the recipe multiplier to 1.'
)
# A bundle of one item at one price is not a combo: it hides the bundle on the
# till and makes the parts list pointless. The manager must name two parts.
COMBO_MIN_PARTS_ERROR = 'A combo needs at least 2 parts.'
# A priced item with active sizes takes its price from the lowest size, so the
# parent price is not editable on its own.
SIZE_PRICE_ERROR = 'This item has sizes. Edit the price in the Sizes dialog.'


def _components_by_item(cur, item_ids):
    """Map item id -> [component] in one query (no query per item).

    A combo is a normal menu item that owns component rows, so an item with no
    rows is a plain item and the list is empty.
    """
    if not item_ids:
        return {}
    cur.execute("""
        SELECT c.id, c.combo_item_id, c.component_item_id, c.quantity,
               c.sort_order, m.name
        FROM menu_item_components c
        JOIN menu_items m ON m.id = c.component_item_id
        WHERE c.combo_item_id = ANY(%s)
        ORDER BY c.combo_item_id, c.sort_order, c.id
    """, (list(item_ids),))
    mapped = {}
    for row in cur.fetchall():
        mapped.setdefault(row['combo_item_id'], []).append({
            'id': row['id'],
            'component_item_id': row['component_item_id'],
            'name': row['name'],
            'quantity': float(row['quantity']) if row['quantity'] is not None else 1.0,
            'sort_order': row['sort_order'],
        })
    return mapped


def _is_combo(cur, item_id, branch_id):
    """True when this item is a combo, that is, it owns component rows."""
    cur.execute(
        'SELECT 1 FROM menu_item_components '
        'WHERE combo_item_id = %s AND branch_id = %s LIMIT 1',
        (item_id, branch_id),
    )
    return cur.fetchone() is not None


def _clean_components(raw_components, branch_id, cur, combo_item_id=None):
    """Validate a whole parts list for one combo before anything is written.

    Returns (rows, error) where error is (message, status) or None. Each row is
    {component_item_id, quantity, sort_order}; the list position becomes the
    sort order, so moving a row in the request reorders it. The caller owns the
    transaction, and a refused list writes nothing.
    """
    if raw_components is None:
        raw_components = []
    if not isinstance(raw_components, list):
        return None, ('components must be a list', 400)
    if len(raw_components) > MAX_COMPONENTS:
        return None, (f'Too many components (maximum {MAX_COMPONENTS})', 400)

    rows = []
    seen = set()
    for index, raw in enumerate(raw_components):
        if not isinstance(raw, dict):
            return None, ('Each component must be an object', 400)

        raw_id = raw.get('component_item_id')
        if isinstance(raw_id, bool):
            return None, ('Component item id must be a whole number', 400)
        try:
            component_item_id_value = int(raw_id)
        except (TypeError, ValueError):
            return None, ('Component item id must be a whole number', 400)
        if combo_item_id is not None and component_item_id_value == combo_item_id:
            return None, ('A combo cannot contain itself', 400)
        if component_item_id_value in seen:
            return None, ('A component can appear only once', 400)
        seen.add(component_item_id_value)

        raw_quantity = raw.get('quantity', 1)
        if isinstance(raw_quantity, bool):
            return None, ('Component quantity must be a number', 400)
        try:
            quantity = round(float(raw_quantity), 3)
        except (TypeError, ValueError):
            return None, ('Component quantity must be a number', 400)
        if quantity != quantity or quantity in (float('inf'), float('-inf')):
            return None, ('Component quantity must be a number', 400)
        if quantity <= 0:
            return None, ('Component quantity must be greater than zero', 400)
        if quantity > COMPONENT_QUANTITY_MAX:
            return None, (
                f'Component quantity must be {COMPONENT_QUANTITY_MAX} or less',
                400,
            )

        rows.append({
            'component_item_id': component_item_id_value,
            'quantity': quantity,
            'sort_order': index,
        })

    # Every part must be a plain item of this branch. One query, so a 20-row
    # list costs one read, and the check still runs before any write.
    if rows:
        cur.execute("""
            SELECT m.id, m.name,
                   EXISTS (
                       SELECT 1 FROM menu_item_components c
                       WHERE c.combo_item_id = m.id
                   ) AS is_combo
            FROM menu_items m
            WHERE m.id = ANY(%s) AND m.branch_id = %s
        """, ([row['component_item_id'] for row in rows], branch_id))
        found = {row['id']: row for row in cur.fetchall()}
        for row in rows:
            item = found.get(row['component_item_id'])
            if not item:
                return None, (
                    f'Component item {row["component_item_id"]} not found in this branch',
                    400,
                )
            if item['is_combo']:
                return None, (
                    f'{item["name"]} is a combo. A combo cannot contain another combo.',
                    400,
                )

    # Checked last, so a bad part still gets its own message. An empty list is
    # allowed: it turns the item back into a plain item.
    if len(rows) == 1:
        return None, (COMBO_MIN_PARTS_ERROR, 400)
    return rows, None


def _insert_components(cur, combo_item_id, branch_id, rows):
    """Insert a validated parts list for a new or existing combo."""
    for row in rows:
        cur.execute("""
            INSERT INTO menu_item_components
                (combo_item_id, component_item_id, branch_id, quantity,
                 sort_order)
            VALUES (%s, %s, %s, %s, %s)
        """, (
            combo_item_id, row['component_item_id'], branch_id,
            row['quantity'], row['sort_order'],
        ))


def _replace_components(cur, combo_item_id, branch_id, rows):
    """Replace the whole parts list of one combo.

    The list is deleted and written again, so a reorder or a quantity change
    needs no per-row bookkeeping and the saved ids in the response are final.
    The caller owns the transaction and commit.
    """
    cur.execute(
        'DELETE FROM menu_item_components '
        'WHERE combo_item_id = %s AND branch_id = %s',
        (combo_item_id, branch_id),
    )
    _insert_components(cur, combo_item_id, branch_id, rows)
    return None


def _clean_variants(raw_variants):
    """Validate a whole size list for one item.

    Returns (rows, error) where error is (message, status) or None. The list
    position becomes the sort order, so moving a row in the request reorders
    it. A row keeps its id when the manager edits a saved size.
    """
    if raw_variants is None:
        raw_variants = []
    if not isinstance(raw_variants, list):
        return None, ('variants must be a list', 400)
    if len(raw_variants) > MAX_VARIANTS:
        return None, ('Too many sizes (maximum 20)', 400)

    rows = []
    seen_names = set()
    seen_ids = set()
    for index, raw in enumerate(raw_variants):
        if not isinstance(raw, dict):
            return None, ('Each size must be an object', 400)

        name = raw.get('name') or ''
        if not isinstance(name, str):
            return None, ('Size name is required', 400)
        name = sanitize_string(name).strip()
        if not name:
            return None, ('Size name is required', 400)
        if len(name) > VARIANT_NAME_MAX:
            return None, (f'Size name is too long (maximum {VARIANT_NAME_MAX} characters)', 400)
        key = name.lower()
        if key in seen_names:
            return None, ('A size with this name already exists', 400)
        seen_names.add(key)

        is_valid, price_error = Validator.validate_price(raw.get('price'))
        if not is_valid:
            return None, (f'Size price: {price_error}', 400)

        raw_multiplier = raw.get('recipe_multiplier', 1)
        if isinstance(raw_multiplier, bool):
            return None, ('Size multiplier must be a number', 400)
        try:
            multiplier = round(float(raw_multiplier), 3)
        except (TypeError, ValueError):
            return None, ('Size multiplier must be a number', 400)
        if multiplier != multiplier or multiplier in (float('inf'), float('-inf')):
            return None, ('Size multiplier must be a number', 400)
        if multiplier <= 0:
            return None, ('Size multiplier must be greater than zero', 400)

        variant_id = raw.get('id')
        if variant_id is not None:
            try:
                variant_id = int(variant_id)
            except (TypeError, ValueError):
                return None, ('Size id must be a whole number', 400)
            if variant_id in seen_ids:
                return None, ('Each size can appear only once', 400)
            seen_ids.add(variant_id)

        rows.append({
            'id': variant_id,
            'name': name,
            'price': float(raw['price']),
            'recipe_multiplier': multiplier,
            'sort_order': index,
            'is_active': bool(raw.get('is_active', True)),
        })

    return rows, None


def _variant_ids_for_item(cur, item_id, branch_id):
    """The saved size ids of one item in this branch."""
    cur.execute(
        'SELECT id FROM menu_item_variants WHERE menu_item_id = %s AND branch_id = %s',
        (item_id, branch_id),
    )
    return {row['id'] for row in cur.fetchall()}


def _insert_variants(cur, item_id, branch_id, rows):
    """Insert a validated size list for a new or existing item."""
    for row in rows:
        cur.execute("""
            INSERT INTO menu_item_variants
                (menu_item_id, branch_id, name, price, recipe_multiplier,
                 sort_order, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            item_id, branch_id, row['name'], row['price'],
            row['recipe_multiplier'], row['sort_order'], row['is_active'],
        ))


def _replace_variants(cur, item_id, branch_id, rows):
    """Replace the whole size list: rows with an id update, the rest are new.

    Saved rows that are not in the list are deleted. Returns an error tuple or
    None. The caller owns the transaction and commit.
    """
    existing = _variant_ids_for_item(cur, item_id, branch_id)
    for row in rows:
        if row['id'] is not None and row['id'] not in existing:
            return ('Size not found for this item', 400)

    kept = {row['id'] for row in rows if row['id'] is not None}
    removed = existing - kept
    if removed:
        cur.execute(
            'DELETE FROM menu_item_variants '
            'WHERE menu_item_id = %s AND branch_id = %s AND id = ANY(%s)',
            (item_id, branch_id, list(removed)),
        )

    # Park the saved names first. A rename such as Small -> Large next to
    # Large -> Small would clash with the unique name index on the first row.
    if kept:
        cur.execute(
            "UPDATE menu_item_variants SET name = '~' || id "
            'WHERE menu_item_id = %s AND branch_id = %s AND id = ANY(%s)',
            (item_id, branch_id, list(kept)),
        )

    for row in rows:
        if row['id'] is None:
            _insert_variants(cur, item_id, branch_id, [row])
            continue
        cur.execute("""
            UPDATE menu_item_variants
            SET name = %s, price = %s, recipe_multiplier = %s,
                sort_order = %s, is_active = %s, updated_at = CURRENT_TIMESTAMP
            WHERE id = %s AND menu_item_id = %s AND branch_id = %s
        """, (
            row['name'], row['price'], row['recipe_multiplier'],
            row['sort_order'], row['is_active'], row['id'], item_id, branch_id,
        ))
    return None


def _sync_parent_price(cur, item_id, branch_id):
    """Set the item price to the lowest positive active size price.

    The item price stays as it was when no size has a positive price, or when
    every size is switched off. Returns the price now on the item.
    """
    cur.execute("""
        SELECT MIN(price) AS low
        FROM menu_item_variants
        WHERE menu_item_id = %s AND branch_id = %s AND is_active AND price > 0
    """, (item_id, branch_id))
    row = cur.fetchone()
    lowest = row['low'] if row else None
    if lowest is not None:
        cur.execute(
            'UPDATE menu_items SET price = %s WHERE id = %s AND branch_id = %s',
            (lowest, item_id, branch_id),
        )
        return float(lowest)

    cur.execute(
        'SELECT price FROM menu_items WHERE id = %s AND branch_id = %s',
        (item_id, branch_id),
    )
    current = cur.fetchone()
    return float(current['price']) if current and current['price'] is not None else None


def _check_item_price(cur, item_id, branch_id, raw_price):
    """Validate one item price and read whether it may be written.

    Returns (price, error) where error is (message, status) or None. Nothing is
    written here, because the pool hands out autocommit connections: every
    check must pass before the first row changes. An item with an active paid
    size takes its price from the lowest size, so the write is refused and the
    manager is sent to the Sizes dialog.
    """
    is_valid, price_error = Validator.validate_price(raw_price)
    if not is_valid:
        return None, (price_error, 400)
    price = float(raw_price)
    if price <= 0:
        return None, ('Price must be greater than zero', 400)

    cur.execute("""
        SELECT 1 FROM menu_item_variants
        WHERE menu_item_id = %s AND branch_id = %s AND is_active AND price > 0
        LIMIT 1
    """, (item_id, branch_id))
    if cur.fetchone() is not None:
        return None, (SIZE_PRICE_ERROR, 400)
    return price, None


def _write_item_price(cur, item_id, branch_id, price):
    """Write a price that _check_item_price already accepted."""
    cur.execute(
        'UPDATE menu_items SET price = %s WHERE id = %s AND branch_id = %s',
        (price, item_id, branch_id),
    )


def _item_price(cur, item_id, branch_id):
    """The price now stored on one item, or None."""
    cur.execute(
        'SELECT price FROM menu_items WHERE id = %s AND branch_id = %s',
        (item_id, branch_id),
    )
    row = cur.fetchone()
    return float(row['price']) if row and row['price'] is not None else None


def _resolve_station_ids(raw_station_ids, branch_id, cur, category=None):
    """Validate station routing for one menu item.

    A chosen station wins. Empty or missing input follows the routing order:
    the category rule for this item's category, then the branch default
    station. Returns (station_ids, error) where error is (message, status) or
    None.
    """
    if raw_station_ids is None:
        raw_station_ids = []
    if not isinstance(raw_station_ids, list):
        return None, ('station_ids must be a list', 400)

    station_ids = []
    for raw_id in raw_station_ids:
        try:
            station_id = int(raw_id)
        except (TypeError, ValueError):
            return None, ('station_ids must contain station ids', 400)
        if station_id not in station_ids:
            station_ids.append(station_id)

    if len(station_ids) > 1:
        return None, (V1_SINGLE_STATION_ERROR, 400)

    if station_ids:
        cur.execute(
            "SELECT id FROM kitchen_stations WHERE id = %s AND branch_id = %s AND is_active",
            (station_ids[0], branch_id),
        )
        if not cur.fetchone():
            return None, ('Station not found in this branch', 400)
        return station_ids, None

    cur.execute(
        "SELECT id FROM kitchen_stations WHERE branch_id = %s AND is_default ORDER BY id LIMIT 1",
        (branch_id,),
    )
    default_station = cur.fetchone()
    # No explicit row: the category rule is the next choice, then the default.
    if category:
        rule_station = load_category_rules(cur, branch_id).get(
            (category or '').strip().lower()
        )
        if rule_station:
            return [rule_station['id']], None
    return ([default_station['id']] if default_station else []), None

@bp.route('/api/menu-items', methods=['GET'])
@login_required
@granular_permission_required('menu.view')
def get_menu_items():
    """Get all menu items for current branch with recipe status"""
    conn = None
    try:
        logger.info("GET /api/menu-items called")
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed', 'items': []}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        if branch_id:
            cur.execute("""
                SELECT 
                    m.id, 
                    m.name, 
                    m.price, 
                    m.category, 
                    m.branch_id,
                    COUNT(ri.id) as ingredient_count
                FROM menu_items m
                LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
                WHERE m.branch_id = %s
                GROUP BY m.id, m.name, m.price, m.category, m.branch_id
                ORDER BY m.category, m.name
            """, (branch_id,))
        else:
            cur.execute("""
                SELECT 
                    m.id, 
                    m.name, 
                    m.price, 
                    m.category, 
                    m.branch_id,
                    COUNT(ri.id) as ingredient_count
                FROM menu_items m
                LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
                GROUP BY m.id, m.name, m.price, m.category, m.branch_id
                ORDER BY m.category, m.name
            """)
        
        items = cur.fetchall()
        item_ids = [item['id'] for item in items]
        stations_by_item = _stations_by_item(cur, item_ids)
        variants_by_item = _variants_by_item(cur, item_ids)
        components_by_item = _components_by_item(cur, item_ids)
        # Category rules let the item form say "Station: from category (Bar)"
        # instead of pretending every mapping is an explicit choice.
        category_rules = load_category_rules(cur, branch_id) if branch_id else {}
        cur.close()
        
        # Convert Decimal to float for JSON serialization
        items_list = []
        for item in items:
            item_dict = dict(item)
            if 'price' in item_dict and item_dict['price'] is not None:
                item_dict['price'] = float(item_dict['price'])
            item_dict['stations'] = stations_by_item.get(item['id'], [])
            item_dict['variants'] = variants_by_item.get(item['id'], [])
            item_dict['components'] = components_by_item.get(item['id'], [])
            item_dict['has_components'] = bool(item_dict['components'])
            rule = category_rules.get((item['category'] or '').strip().lower())
            item_dict['station_category_rule'] = rule
            current = (item_dict['stations'] or [None])[0]
            if rule and current and int(current['id']) == int(rule['id']):
                item_dict['station_source'] = 'category'
            elif current:
                item_dict['station_source'] = 'explicit'
            else:
                item_dict['station_source'] = 'default'
            items_list.append(item_dict)
        
        logger.info(f"Found {len(items_list)} menu items for branch {branch_id}")
        return jsonify({
            'success': True,
            'items': items_list,
            'category_rules': category_rules,
            'categories': MENU_CATEGORIES,
        })
        
    except Exception as e:
        logger.error(f"Error getting menu items: {e}")
        return jsonify({'success': False, 'error': str(e), 'items': []}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items', methods=['POST'])
@login_required
@granular_permission_required('menu.create')
def add_menu_item():
    """Add a new menu item - Improved with validation and sanitization"""
    validation_error = validate_json_request()
    if validation_error:
        return validation_error
    conn = None
    try:
        data = request.json
        
        # Sanitize input data
        name = sanitize_string(data.get('name', ''))
        
        # Validate name
        is_valid, error = Validator.validate_name(name)
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        # Validate price
        is_valid, error = Validator.validate_price(data.get('price'))
        if not is_valid:
            return jsonify({'success': False, 'error': error}), 400
        
        # Validate category
        category = data.get('category')
        valid_categories = MENU_CATEGORIES
        if not category or category not in valid_categories:
            return jsonify({'success': False, 'error': f'Category must be one of: {", ".join(valid_categories)}'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected. Please select a branch first.'}), 400
        
        # Check if item already exists in this branch (case insensitive)
        cur.execute("SELECT id FROM menu_items WHERE LOWER(name) = LOWER(%s) AND branch_id = %s", (name, branch_id))
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Menu item already exists in this branch'}), 400
        
        # Validate the sizes before any row is written.
        variants, variant_error = _clean_variants(data.get('variants'))
        if variant_error:
            conn.rollback()
            return jsonify({'success': False, 'error': variant_error[0]}), variant_error[1]

        # Validate the parts before any row is written: a refused list leaves
        # no menu item behind.
        components, component_error = _clean_components(
            data.get('components'), branch_id, cur
        )
        if component_error:
            conn.rollback()
            return jsonify({'success': False, 'error': component_error[0]}), component_error[1]

        station_ids, station_error = _resolve_station_ids(
            data.get('station_ids'), branch_id, cur, category
        )
        if station_error:
            conn.rollback()
            return jsonify({'success': False, 'error': station_error[0]}), station_error[1]

        # Insert with sanitized name and branch_id
        cur.execute("""
            INSERT INTO menu_items (name, price, category, branch_id)
            VALUES (%s, %s, %s, %s)
            RETURNING id
        """, (name.strip(), float(data['price']), category, branch_id))
        
        item_id = cur.fetchone()['id']

        if variants:
            _insert_variants(cur, item_id, branch_id, variants)
            _sync_parent_price(cur, item_id, branch_id)

        if components:
            _insert_components(cur, item_id, branch_id, components)

        for station_id in station_ids:
            cur.execute("""
                INSERT INTO menu_item_stations (menu_item_id, station_id)
                VALUES (%s, %s)
                ON CONFLICT DO NOTHING
            """, (item_id, station_id))

        conn.commit()
        cur.close()
        
        # Emit menu update via WebSocket
        if branch_id:
            emit_menu_update(branch_id)
        
        logger.info(f"Menu item created: {name} (ID: {item_id}) for branch {branch_id}")
        return jsonify({'success': True, 'id': item_id})
        
    except Exception as e:
        logger.error(f"Error adding menu item: {e}")
        if conn:
            try:
                conn.rollback()
            except Exception:
                pass
        if 'idx_menu_item_variants_item_name' in str(e):
            return jsonify(
                {'success': False, 'error': 'A size with this name already exists'}
            ), 400
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:item_id>', methods=['DELETE'])
@login_required
@granular_permission_required('menu.delete')
def delete_menu_item(item_id):
    """Delete a menu item from current branch"""
    conn = None
    try:
        logger.info(f"DELETE /api/menu-items/{item_id} called")
        logger.info(f"Session user_id: {session.get('user_id')}")
        logger.info(f"Session permissions: {session.get('permissions')}")
        
        conn = get_db_connection()
        if not conn:
            logger.error("Database connection failed")
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Check if item exists and belongs to current branch
        cur.execute("SELECT id, name FROM menu_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
        item = cur.fetchone()
        
        if not item:
            cur.close()
            logger.warning(f"Menu item {item_id} not found in branch {branch_id}")
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404

        # A combo that names this item as a part would silently lose it, so the
        # delete is refused and the combos are named, like the station guard.
        cur.execute("""
            SELECT DISTINCT c.name
            FROM menu_item_components mic
            JOIN menu_items c ON c.id = mic.combo_item_id
            WHERE mic.component_item_id = %s AND mic.branch_id = %s
            ORDER BY c.name
        """, (item_id, branch_id))
        combo_names = [row['name'] for row in cur.fetchall()]
        if combo_names:
            cur.close()
            combo_word = 'combo' if len(combo_names) == 1 else 'combos'
            return jsonify({
                'success': False,
                'error': (
                    f'Item is used by {len(combo_names)} {combo_word}: '
                    + ', '.join(combo_names)
                    + '. Remove it from the combo first.'
                ),
                'combos': combo_names,
            }), 400

        # Delete the menu item (with branch check for security)
        cur.execute("DELETE FROM menu_items WHERE id = %s AND branch_id = %s", (item_id, branch_id))
        conn.commit()
        
        rows_affected = cur.rowcount
        cur.close()
        
        if rows_affected > 0:
            logger.info(f"Menu item {item_id} ({item['name']}) deleted successfully from branch {branch_id}")
            return jsonify({
                'success': True, 
                'message': f'Item "{item["name"]}" deleted successfully'
            })
        else:
            logger.warning(f"Menu item {item_id} not found during delete")
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404
        
    except Exception as e:
        logger.error(f"Error deleting menu item: {e}")
        import traceback
        traceback.print_exc()
        if conn:
            try:
                conn.rollback()
            except:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:item_id>', methods=['PUT'])
@login_required
@granular_permission_required('menu.edit')
def update_menu_item(item_id):
    """Change one menu item's price.

    This route only writes the price. The name, the category and the size list
    keep their own routes. An item with an active paid size is refused, because
    its price follows the lowest size (see _check_item_price).
    """
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        data = request.json or {}
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        branch_id = session.get('branch_id')
        if not branch_id:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        cur.execute(
            'SELECT id, name FROM menu_items WHERE id = %s AND branch_id = %s',
            (item_id, branch_id),
        )
        item = cur.fetchone()
        if not item:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404

        price, error = _check_item_price(cur, item_id, branch_id, data.get('price'))
        if error:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': error[0]}), error[1]
        _write_item_price(cur, item_id, branch_id, price)

        conn.commit()
        cur.close()

        emit_menu_update(branch_id)
        logger.info(f"Menu item {item_id} ({item['name']}) price set to {price}")
        return jsonify({'success': True, 'price': price})

    except Exception as e:
        logger.error(f"Error updating menu item price: {e}")
        if conn:
            try:
                conn.rollback()
            except Exception:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:item_id>/stations', methods=['PUT'])
@login_required
@granular_permission_required('menu.edit')
def replace_menu_item_stations(item_id):
    """Replace the kitchen stations that prepare one menu item.

    An empty station_ids list falls back to the branch default station, so a
    routed item is never left without a station. The first version accepts one
    station per item; more than one is rejected.
    """
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        data = request.json or {}
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        cur.execute(
            "SELECT id, name, category FROM menu_items WHERE id = %s AND branch_id = %s",
            (item_id, branch_id),
        )
        item = cur.fetchone()
        if not item:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404

        station_ids, station_error = _resolve_station_ids(
            data.get('station_ids'), branch_id, cur, item['category']
        )
        if station_error:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': station_error[0]}), station_error[1]

        cur.execute("DELETE FROM menu_item_stations WHERE menu_item_id = %s", (item_id,))
        for station_id in station_ids:
            cur.execute("""
                INSERT INTO menu_item_stations (menu_item_id, station_id)
                VALUES (%s, %s)
                ON CONFLICT DO NOTHING
            """, (item_id, station_id))

        conn.commit()
        stations = _stations_by_item(cur, [item_id]).get(item_id, [])
        cur.close()

        emit_menu_update(branch_id)
        logger.info(f"Menu item {item_id} routed to stations: {station_ids}")
        return jsonify({'success': True, 'stations': stations})

    except Exception as e:
        logger.error(f"Error updating menu item stations: {e}")
        if conn:
            try:
                conn.rollback()
            except Exception:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:item_id>/variants', methods=['PUT'])
@login_required
@granular_permission_required('menu.edit')
def replace_menu_item_variants(item_id):
    """Replace the whole size list of one menu item.

    A row with an id is updated, a row without an id is inserted, and a saved
    row missing from the list is deleted. The item price follows the lowest
    positive active size price in the same transaction.
    """
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        data = request.json or {}
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        branch_id = session.get('branch_id')
        if not branch_id:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        cur.execute(
            'SELECT id, name FROM menu_items WHERE id = %s AND branch_id = %s',
            (item_id, branch_id),
        )
        item = cur.fetchone()
        if not item:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404

        # A combo has no recipe of its own, so its sizes may only move the
        # price. A multiplier other than 1 would make the field lie.
        combo = _is_combo(cur, item_id, branch_id)

        rows, error = _clean_variants(data.get('variants'))
        if not error and combo and any(
            row['recipe_multiplier'] != 1 for row in rows
        ):
            error = (COMBO_MULTIPLIER_ERROR, 400)
        if not error:
            error = _replace_variants(cur, item_id, branch_id, rows)
        if error:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': error[0]}), error[1]

        price = _sync_parent_price(cur, item_id, branch_id)
        conn.commit()
        variants = _variants_by_item(cur, [item_id]).get(item_id, [])
        cur.close()

        emit_menu_update(branch_id)
        logger.info(f"Menu item {item_id} now has {len(variants)} sizes")
        return jsonify({'success': True, 'variants': variants, 'price': price})

    except Exception as e:
        logger.error(f"Error updating menu item variants: {e}")
        if conn:
            try:
                conn.rollback()
            except Exception:
                pass
        if 'idx_menu_item_variants_item_name' in str(e):
            return jsonify(
                {'success': False, 'error': 'A size with this name already exists'}
            ), 400
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:item_id>/components', methods=['PUT'])
@login_required
@granular_permission_required('menu.edit')
def replace_menu_item_components(item_id):
    """Replace the whole parts list of one combo menu item.

    An empty list turns the item back into a plain item. The list is validated
    in full before anything is written, so a refused request changes nothing.
    """
    validation_error = validate_json_request()
    if validation_error:
        return validation_error

    conn = None
    try:
        data = request.json or {}
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()
        branch_id = session.get('branch_id')
        if not branch_id:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        cur.execute(
            'SELECT id, name FROM menu_items WHERE id = %s AND branch_id = %s',
            (item_id, branch_id),
        )
        item = cur.fetchone()
        if not item:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': 'Menu item not found'}), 404

        rows, error = _clean_components(
            data.get('components'), branch_id, cur, combo_item_id=item_id
        )
        # The dialog saves the price with the parts in one request. The price is
        # checked before the first write, so a refused price leaves the saved
        # parts untouched (the pool is autocommit, there is no rollback).
        price = None
        if not error and 'price' in data:
            price, error = _check_item_price(
                cur, item_id, branch_id, data.get('price')
            )
        if not error:
            error = _replace_components(cur, item_id, branch_id, rows)
        if not error and price is not None:
            _write_item_price(cur, item_id, branch_id, price)
        if error:
            conn.rollback()
            cur.close()
            return jsonify({'success': False, 'error': error[0]}), error[1]

        if price is None:
            price = _item_price(cur, item_id, branch_id)

        conn.commit()
        components = _components_by_item(cur, [item_id]).get(item_id, [])
        cur.close()

        emit_menu_update(branch_id)
        logger.info(f"Menu item {item_id} now has {len(components)} components")
        return jsonify({
            'success': True,
            'components': components,
            'has_components': bool(components),
            'price': price,
        })

    except Exception as e:
        logger.error(f"Error updating menu item components: {e}")
        if conn:
            try:
                conn.rollback()
            except Exception:
                pass
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:menu_item_id>/ingredients', methods=['GET'])
@login_required
@granular_permission_required('menu.view')
def get_menu_item_ingredients(menu_item_id):
    """Get all ingredients for a menu item"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        cur.execute("""
            SELECT 
                ri.id,
                ri.menu_item_id,
                ri.inventory_item_id,
                ri.quantity,
                ri.unit,
                ri.notes,
                ii.name as inventory_name,
                ii.stock as current_stock,
                ii.unit as inventory_unit,
                ii.cost
            FROM recipe_ingredients ri
            JOIN inventory_items ii ON ri.inventory_item_id = ii.id
            WHERE ri.menu_item_id = %s AND ri.branch_id = %s
            ORDER BY ii.name
        """, (menu_item_id, branch_id))
        
        ingredients = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        ingredients_list = []
        for ing in ingredients:
            ing_dict = dict(ing)
            if 'quantity' in ing_dict:
                ing_dict['quantity'] = float(ing_dict['quantity'])
            if 'current_stock' in ing_dict:
                ing_dict['current_stock'] = float(ing_dict['current_stock'])
            if 'cost' in ing_dict and ing_dict['cost']:
                ing_dict['cost'] = float(ing_dict['cost'])
            ingredients_list.append(ing_dict)
        
        return jsonify({'success': True, 'ingredients': ingredients_list})
        
    except Exception as e:
        logger.error(f"Error getting menu item ingredients: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/<int:menu_item_id>/ingredients', methods=['POST'])
@login_required
@granular_permission_required('menu.create')
def add_menu_item_ingredient(menu_item_id):
    """Add an ingredient to a menu item"""
    conn = None
    try:
        data = request.json
        inventory_item_id = data.get('inventory_item_id')
        quantity = data.get('quantity')
        unit = data.get('unit')
        notes = data.get('notes', '')
        
        if not inventory_item_id or not quantity:
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400
        
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')

        # A combo takes its stock from its parts, so it must own no recipe.
        if _is_combo(cur, menu_item_id, branch_id):
            cur.close()
            return jsonify({'success': False, 'error': COMBO_RECIPE_ERROR}), 400

        # Check if ingredient already exists
        cur.execute("""
            SELECT id FROM recipe_ingredients 
            WHERE menu_item_id = %s AND inventory_item_id = %s AND branch_id = %s
        """, (menu_item_id, inventory_item_id, branch_id))
        
        if cur.fetchone():
            return jsonify({'success': False, 'error': 'Ingredient already added'}), 400
        
        # Add the ingredient
        cur.execute("""
            INSERT INTO recipe_ingredients (menu_item_id, inventory_item_id, quantity, unit, notes, branch_id)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (menu_item_id, inventory_item_id, quantity, unit, notes, branch_id))
        
        ingredient_id = cur.fetchone()['id']
        conn.commit()
        cur.close()
        
        logger.info(f"Added ingredient to menu item {menu_item_id}")
        return jsonify({'success': True, 'id': ingredient_id})
        
    except Exception as e:
        logger.error(f"Error adding ingredient: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/recipe-ingredients/<int:ingredient_id>', methods=['PUT'])
@login_required
@granular_permission_required('menu.manage_recipes')
def update_recipe_ingredient(ingredient_id):
    """Update the quantity of an existing recipe ingredient"""
    conn = None
    try:
        data = request.get_json(silent=True) or {}
        raw_quantity = data.get('quantity')
        if isinstance(raw_quantity, bool):
            raw_quantity = None
        try:
            quantity = float(raw_quantity)
        except (TypeError, ValueError):
            return jsonify({'success': False, 'error': 'Quantity must be a positive number'}), 400
        if not (quantity > 0) or quantity == float('inf'):
            return jsonify({'success': False, 'error': 'Quantity must be a positive number'}), 400

        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500

        cur = conn.cursor()

        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            cur.close()
            return jsonify({'success': False, 'error': 'No branch selected'}), 400

        # Update only if the ingredient belongs to current branch
        cur.execute(
            "UPDATE recipe_ingredients SET quantity = %s WHERE id = %s AND branch_id = %s",
            (quantity, ingredient_id, branch_id),
        )
        conn.commit()

        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Recipe ingredient not found'}), 404

        cur.close()
        logger.info(f"Updated recipe ingredient {ingredient_id} quantity to {quantity}")
        return jsonify({'success': True, 'id': ingredient_id, 'quantity': quantity})

    except Exception as e:
        logger.error(f"Error updating ingredient: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/recipe-ingredients/<int:ingredient_id>', methods=['DELETE'])
@login_required
@granular_permission_required('menu.manage_recipes')
def delete_recipe_ingredient(ingredient_id):
    """Remove an ingredient from a menu item"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        
        # Get current branch ID from session
        branch_id = session.get('branch_id')
        if not branch_id:
            return jsonify({'success': False, 'error': 'No branch selected'}), 400
        
        # Delete ingredient only if it belongs to current branch
        cur.execute("DELETE FROM recipe_ingredients WHERE id = %s AND branch_id = %s", (ingredient_id, branch_id))
        conn.commit()
        
        if cur.rowcount == 0:
            cur.close()
            return jsonify({'success': False, 'error': 'Recipe ingredient not found'}), 404
        
        cur.close()
        
        return jsonify({'success': True})
        
    except Exception as e:
        logger.error(f"Error deleting ingredient: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)


@bp.route('/api/menu-items/suggested-inventory', methods=['GET'])
@login_required
@granular_permission_required('menu.view')
def get_suggested_inventory_items():
    """Get menu items that need inventory/recipe setup"""
    conn = None
    try:
        conn = get_db_connection()
        if not conn:
            return jsonify({'success': False, 'error': 'Database connection failed'}), 500
        
        cur = conn.cursor()
        branch_id = session.get('branch_id')
        
        # Get menu items with no recipe ingredients
        cur.execute("""
            SELECT 
                m.id,
                m.name,
                m.price,
                m.category,
                COUNT(ri.id) as ingredient_count
            FROM menu_items m
            LEFT JOIN recipe_ingredients ri ON m.id = ri.menu_item_id
            WHERE m.branch_id = %s
            GROUP BY m.id, m.name, m.price, m.category
            HAVING COUNT(ri.id) = 0
            ORDER BY m.category, m.name
        """, (branch_id,))
        
        items = cur.fetchall()
        cur.close()
        
        # Convert Decimal to float
        items_list = []
        for item in items:
            item_dict = dict(item)
            if 'price' in item_dict:
                item_dict['price'] = float(item_dict['price'])
            items_list.append(item_dict)
        
        return jsonify({'success': True, 'items': items_list})
        
    except Exception as e:
        logger.error(f"Error getting suggested inventory: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        if conn:
            release_db_connection(conn)
