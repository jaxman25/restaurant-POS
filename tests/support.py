"""Helpers shared by the suites that write to the database.

Every opt-in suite is expected to leave the database as it found it: a suite that
leaves sales behind slowly poisons the ones that read today's figures, and the
next run of the same suite sees the leftovers as real trading.
"""
from db import get_db_connection, release_db_connection


def purge_test_sales(patterns):
    """Delete sales and kitchen tickets whose items match these SQL LIKE patterns.

    Patterns are matched against the stored items JSON, which is how the suites
    recognise their own rows without a schema change.
    """
    conn = get_db_connection()
    if not conn:
        return
    try:
        cur = conn.cursor()
        for pattern in patterns:
            like = f'%{pattern}%'
            cur.execute("DELETE FROM daily_sales WHERE items::text LIKE %s", (like,))
            cur.execute("DELETE FROM kitchen_orders WHERE items::text LIKE %s", (like,))
        # A key that points at no sale can never de-duplicate anything again.
        cur.execute(
            "DELETE FROM idempotency_keys WHERE order_number NOT IN "
            "(SELECT order_number FROM daily_sales)"
        )
        conn.commit()
        cur.close()
    finally:
        release_db_connection(conn)
