"""Locks the dashboard template split.

``templates/dashboard.html`` is only a shell: each feature block lives in a
partial under ``templates/partials/`` and is pulled in by a single
``{% include %}``. The failure mode is silent -- an include that points nowhere,
or a partial nobody includes, just drops a chunk of the UI -- so both directions
are asserted here.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ROOT / 'templates'
SHELL = TEMPLATES / 'dashboard.html'
PARTIALS = TEMPLATES / 'partials'

INCLUDE = re.compile(r'{%\s*include\s+"([^"]+)"\s*%}')
INLINE_SCRIPT = re.compile(r'<script(?![^>]*\bsrc=)')


def included_targets():
    return INCLUDE.findall(SHELL.read_text(encoding='utf-8'))


def partials_on_disk():
    return sorted(path.relative_to(TEMPLATES).as_posix() for path in PARTIALS.rglob('*.html'))


class DashboardTemplateSplitTest(unittest.TestCase):

    def test_shell_holds_no_inline_code(self):
        """Inline <style>/<script> blocks bypass the numbered asset chain."""
        html = SHELL.read_text(encoding='utf-8')
        self.assertNotIn('<style', html)
        self.assertIsNone(INLINE_SCRIPT.search(html), 'shell must not contain an inline <script>')

    def test_includes_resolve(self):
        for target in included_targets():
            self.assertTrue((TEMPLATES / target).is_file(), f'included template missing: {target}')

    def test_every_partial_is_included(self):
        targets = included_targets()
        orphaned = [path for path in partials_on_disk() if path not in targets]
        self.assertEqual(orphaned, [], f'partials never included: {orphaned}')

    def test_includes_are_not_duplicated(self):
        targets = included_targets()
        self.assertEqual(len(set(targets)), len(targets), f'partial included twice: {targets}')


if __name__ == '__main__':
    unittest.main()
