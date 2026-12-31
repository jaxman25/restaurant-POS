#!/usr/bin/env node
/**
 * Runs every headless-Chrome check in tests/browser/ in one pass.
 *
 * The checks launch their own Chrome on their own debug port, so running them
 * one at a time is all that is needed; this just gives a single command and a
 * single exit status. Pass a substring to run only the matching files:
 *
 *     python run.py                     # in another terminal
 *     node tests/browser/run_all.js
 *     node tests/browser/run_all.js topbar
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHECKS = [
  'login_lockout.js',
  'topbar_layout.js',
  'modal_stack.js',
  'a11y_audit.js',
  'sidebar_empty_state.js',
  'menu_manager_empty.js',
  'reports_empty_row.js',
  'reports_export.js',
  'reports_pagination.js',
  'receipt_totals.js',
  'receipt_station_setting.js',
  'dining_options.js',
  'dashboard_metrics.js',
  'kitchen_print.js',
  'kitchen_stations.js',
  'category_routing.js',
  'menu_station_mapping.js',
  'kds_station_tabs.js',
  'kds_timer.js',
  'combos_kitchen.js',
  'combos_manager.js',
  'combos_pos.js',
  'sidebar_collapsed.js',
  'pos_cart_layout.js',
  'menu_variants_pos.js',
  'menu_variants_manager.js',
  'reports_item_sales.js',
  'reports_combo_components.js',
  'reports_kitchen_stations.js',
  'reports_loyalty.js',
];

const filter = process.argv[2];
const files = filter ? CHECKS.filter(f => f.includes(filter)) : CHECKS;
if (files.length === 0) {
  console.error(`No check matches "${filter}". Known: ${CHECKS.join(', ')}`);
  process.exit(2);
}

// A small pause between checks so the single worker (Chrome and the app) has
// time to settle before the next check starts. The checks themselves wait on
// conditions; this is only breathing room.
const GAP_MS = 1000;
const pause = ms => {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until) { /* fallback busy wait */ }
  }
};

const here = __dirname;
const results = [];
for (const [index, file] of files.entries()) {
  if (index > 0) pause(GAP_MS);
  const started = Date.now();
  console.log(`\n=== ${file} ===`);
  const run = spawnSync(process.execPath, [path.join(here, file)], {
    stdio: 'inherit',
    env: process.env,
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ file, status: run.status, seconds });
}
pause(GAP_MS);

console.log('\n=== summary ===');
let failed = 0;
for (const r of results) {
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.file}  (${r.seconds}s)`);
}

if (failed) {
  console.error(`\n${failed} of ${results.length} browser checks failed.`);
  process.exit(1);
}
console.log(`\n${results.length} browser checks passed.`);
