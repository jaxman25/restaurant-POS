"""Locks the application's URL map.

Any change to routes must be deliberate: update the snapshot with

    UPDATE_URL_MAP=1 python -m unittest tests.test_url_map
"""
import os
import unittest

from app import create_app

SNAPSHOT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'url_map_snapshot.txt')


def current_rules(app):
    """Return {'METHOD /path'} entries for every rule, ignoring HEAD/OPTIONS."""
    entries = set()
    for rule in app.url_map.iter_rules():
        for method in rule.methods:
            if method in ('HEAD', 'OPTIONS'):
                continue
            entries.add(f"{method} {rule.rule}")
    return entries


def read_snapshot():
    with open(SNAPSHOT_PATH, encoding='utf-8') as handle:
        return {line.strip() for line in handle if line.strip() and not line.startswith('#')}


def write_snapshot(entries):
    with open(SNAPSHOT_PATH, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write("# Locked URL map. Regenerate with UPDATE_URL_MAP=1.\n")
        for entry in sorted(entries):
            handle.write(entry + "\n")


class UrlMapTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.entries = current_rules(cls.app)

    def test_rule_count(self):
        """The route count is pinned so accidental additions are visible."""
        self.assertEqual(len(list(self.app.url_map.iter_rules())), 106)

    def test_snapshot_matches(self):
        if os.environ.get('UPDATE_URL_MAP') == '1':
            write_snapshot(self.entries)
            self.skipTest('URL map snapshot regenerated')

        expected = read_snapshot()
        self.assertTrue(expected, 'snapshot file is empty')

        missing = sorted(expected - self.entries)
        added = sorted(self.entries - expected)
        self.assertEqual(
            (missing, added), ([], []),
            msg=(f"URL map changed. Missing (in snapshot, not in app): {missing}. "
                 f"Added (in app, not in snapshot): {added}. "
                 f"If intentional, rerun with UPDATE_URL_MAP=1.")
        )

    def test_no_duplicate_rule_and_method(self):
        """Catches a second registration that Flask would silently shadow."""
        seen = set()
        duplicates = set()
        for rule in self.app.url_map.iter_rules():
            for method in rule.methods:
                if method in ('HEAD', 'OPTIONS'):
                    continue
                key = (rule.rule, method)
                if key in seen:
                    duplicates.add(key)
                seen.add(key)
        self.assertEqual(duplicates, set(), f"duplicate route registrations: {duplicates}")

    def test_catch_all_is_registered(self):
        """The SPA catch-all must exist, otherwise non-API paths 404."""
        rules = {rule.rule for rule in self.app.url_map.iter_rules()}
        self.assertIn('/<path:path>', rules)


if __name__ == '__main__':
    unittest.main()
