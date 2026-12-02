"""Locks the dashboard's stylesheet and script load order.

The frontend is split into numbered files that share one global scope, so the
order of the <link>/<script> tags is part of the contract: it must match the
numeric prefixes on disk.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML = ROOT / 'templates' / 'dashboard.html'
CSS_DIR = ROOT / 'static' / 'css'
JS_DIR = ROOT / 'static' / 'js'

PREFIX = re.compile(r'^(\d+)')


def numbered(files):
    """Sort numbered asset paths by their numeric prefix."""
    parsed = []
    for path in files:
        match = PREFIX.match(path.name)
        if not match:
            raise AssertionError(f"asset without numeric load-order prefix: {path.name}")
        parsed.append((int(match.group(1)), path))
    prefixes = [number for number, _ in parsed]
    if len(set(prefixes)) != len(prefixes):
        raise AssertionError(f"duplicate load-order prefixes: {prefixes}")
    return [path for _, path in sorted(parsed)]


def linked_stylesheets():
    html = HTML.read_text(encoding='utf-8')
    return re.findall(r'<link[^>]+href="(/static/css/[^"]+)"', html)


def local_scripts():
    html = HTML.read_text(encoding='utf-8')
    sources = re.findall(r'<script[^>]+src="(/static/js/[^"]+)"', html)
    return sources


class DashboardAssetOrderTest(unittest.TestCase):

    def test_stylesheets_are_all_present_and_ordered(self):
        on_disk = numbered(list(CSS_DIR.glob('*.css')))
        expected = [f"/static/css/{path.name}" for path in on_disk]
        self.assertEqual(linked_stylesheets(), expected)

    def test_scripts_are_all_present_and_ordered(self):
        # shortcuts.js is not numbered: it is a standalone add-on loaded last.
        modules = numbered([path for path in JS_DIR.rglob('*.js') if path.name != 'shortcuts.js'])
        expected = [f"/static/js/{path.relative_to(JS_DIR).as_posix()}" for path in modules]
        expected.append('/static/js/shortcuts.js')
        self.assertEqual(local_scripts(), expected)

    def test_every_referenced_asset_exists(self):
        referenced = linked_stylesheets() + local_scripts()
        self.assertTrue(referenced)
        for url in referenced:
            path = ROOT / url.lstrip('/')
            self.assertTrue(path.is_file(), f"referenced asset missing: {url}")

    def test_stylesheets_do_not_use_import(self):
        """@import serialises downloads; the split relies on plain <link> tags."""
        for path in CSS_DIR.glob('*.css'):
            text = path.read_text(encoding='utf-8')
            self.assertNotIn('@import', text, f"{path.name} must not use @import")

    def test_legacy_monoliths_are_gone(self):
        self.assertFalse((JS_DIR / 'dashboard.js').exists())
        self.assertFalse((CSS_DIR / 'dashboard.css').exists())


if __name__ == '__main__':
    unittest.main()
