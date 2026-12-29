#!/usr/bin/env node
/**
 * Combo Components table check (Step 7).
 *
 * The Reports page builds one row per combo part from
 * sale.items[].combo_components. This feeds the real functions with made-up
 * sales, so it needs no seeded database rows and writes nothing:
 *
 *   - units = combo quantity x part quantity, combos sold = times the combo
 *     sold with that part, and a JSON-string sale is read too
 *   - plain lines and plain sales add no rows
 *   - rows sort by combos sold, then units, and stop at 20
 *   - Item Sales counts the combo once, with no row for a part
 *   - the drawn table has the 4 columns, the rows and the muted note
 *   - the export store holds the block, reportExportBlocks() lists it after
 *     Item Sales, and the CSV export writes both blocks in that order
 *   - no combo rows: the card hides and the export block is cleared
 *
 *     node tests/browser/reports_combo_components.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH,
 * LOGIN_PIN (default 11111111, the development admin PIN).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9385;

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const found = CANDIDATES.find(p => { try { return fs.existsSync(p); } catch { return false; } });
  if (!found) {
    console.error('Could not find Chrome. Set CHROME_PATH to the browser binary.');
    process.exit(2);
  }
  return found;
}

const PROBE = `(async () => {
  const issues = [];
  if (typeof buildComboComponentRows !== 'function') return ['buildComboComponentRows is missing'];
  if (typeof renderComboComponentsTable !== 'function') return ['renderComboComponentsTable is missing'];
  if (typeof reportExportBlocks !== 'function') return ['reportExportBlocks is missing'];

  // 2 combos + 1 combo in an old JSON-string sale + a plain item and a plain
  // sale, which must add nothing here.
  const sales = [
    { items: [
      { name: 'Coke + Fries', price: 350, quantity: 2, combo_components: [
        { id: 7, name: 'Coke', quantity: 1 },
        { id: 9, name: 'Fries', quantity: 2 },
      ] },
      { name: 'Soda', price: 100, quantity: 1 },
    ] },
    { items: '[{"name":"Coke + Fries","price":350,"quantity":1,"combo_components":[{"name":"Coke","quantity":1},{"name":"Fries","quantity":2}]}]' },
    { items: [{ name: 'Plain', price: 50, quantity: 3 }] },
    { items: null },
  ];

  const built = buildComboComponentRows(sales);
  if (!built || !Array.isArray(built.rows)) return ['buildComboComponentRows returned nothing'];
  const find = (combo, component) => built.rows.find(r => r.combo === combo && r.component === component);

  if (built.rows.length !== 2) issues.push('built ' + built.rows.length + ' rows, expected 2');
  const fries = find('Coke + Fries', 'Fries');
  const coke = find('Coke + Fries', 'Coke');
  if (!fries) issues.push('the Fries part is missing');
  else {
    if (fries.units !== 6) issues.push('Fries units are ' + fries.units + ', expected 6 (2x2 + 1x2)');
    if (fries.combos !== 3) issues.push('Fries combos sold are ' + fries.combos + ', expected 3');
  }
  if (!coke) issues.push('the Coke part is missing');
  else {
    if (coke.units !== 3) issues.push('Coke units are ' + coke.units + ', expected 3 (2x1 + 1x1)');
    if (coke.combos !== 3) issues.push('Coke combos sold are ' + coke.combos + ', expected 3');
  }
  if (built.rows.some(r => r.component === 'Soda' || r.component === 'Plain' || r.combo === 'Plain')) {
    issues.push('a plain item became a combo component row');
  }
  if ('revenue' in (built.rows[0] || {})) issues.push('a combo component row carries revenue');
  if (built.columns.some(c => c.key === 'revenue' || c.type === 'price')) {
    issues.push('the Combo Components table has a revenue column');
  }
  if (built.columns.map(c => c.key).join('|') !== 'combo|component|units|combos') {
    issues.push('the Combo Components columns are ' + JSON.stringify(built.columns.map(c => c.key)));
  }

  // Same combos sold: the higher units row comes first.
  if (built.rows.length === 2 && built.rows[0].component !== 'Fries') {
    issues.push('the first row is ' + built.rows[0].component + ', expected Fries (higher units)');
  }

  // Top 20 only, and more combos sold ranks higher.
  const many = [];
  for (let i = 0; i < 25; i++) {
    many.push({ items: [{
      name: 'Combo ' + i, price: 300, quantity: 1,
      combo_components: [{ name: 'Part A', quantity: 1 }, { name: 'Part B', quantity: 1 }],
    }] });
  }
  many.push({ items: [{
    name: 'Best Combo', price: 300, quantity: 5,
    combo_components: [{ name: 'Part A', quantity: 1 }],
  }] });
  const capped = buildComboComponentRows(many);
  if (capped.rows.length !== 20) issues.push('the table shows ' + capped.rows.length + ' rows, expected 20');
  if (capped.rows[0].combo !== 'Best Combo') issues.push('the top row is ' + capped.rows[0].combo + ', expected Best Combo');

  // Item Sales counts the combo once and never a part.
  const itemRows = buildItemSalesRows(sales).rows;
  const comboRow = itemRows.find(r => r.item === 'Coke + Fries');
  if (!comboRow) issues.push('Item Sales has no row for the combo');
  else {
    if (comboRow.units !== 3) issues.push('Item Sales counts the combo ' + comboRow.units + ' times, expected 3');
    if (Math.abs(comboRow.revenue - 1050) > 0.005) issues.push('the combo revenue is ' + comboRow.revenue + ', expected 1050');
    if (comboRow.variant !== '\\u2014') issues.push('a size-less combo row shows the variant as ' + comboRow.variant);
  }
  if (itemRows.some(r => r.item === 'Coke' || r.item === 'Fries')) {
    issues.push('Item Sales counts a combo part as a sold item');
  }

  // The drawn table matches the rows, and the export store gets them too.
  renderItemSalesTable(sales);
  renderComboComponentsTable(sales);
  const card = document.getElementById('combo-components-card');
  const body = document.getElementById('combo-components-body');
  if (!card || !body) issues.push('the Combo Components table is not on the page');
  else {
    if (getComputedStyle(card).display === 'none') issues.push('the card stayed hidden with rows');
    const heads = [...card.querySelectorAll('thead th')].map(th => th.textContent.trim());
    if (heads.join('|') !== 'Combo|Component|Units|Combos sold') {
      issues.push('the Combo Components headers are ' + JSON.stringify(heads));
    }
    const drawn = [...body.querySelectorAll('tr')].map(tr =>
      [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
    if (drawn.length !== 2) issues.push('the table drew ' + drawn.length + ' rows, expected 2');
    else {
      if (drawn[0][0] !== 'Coke + Fries' || drawn[0][1] !== 'Fries') {
        issues.push('the first drawn row is ' + JSON.stringify(drawn[0]));
      }
      if (drawn[0][2] !== '6' || drawn[0][3] !== '3') {
        issues.push('the first drawn row shows ' + drawn[0][2] + ' units and ' + drawn[0][3] + ' combos, expected 6 and 3');
      }
    }
    const note = [...card.querySelectorAll('.report-card-hint')]
      .map(el => el.textContent.replace(/\\s+/g, ' ').trim())
      .find(text => /revenue/i.test(text));
    if (!note) issues.push('the card has no muted note about revenue');
    else if (note.indexOf('invent') === -1) issues.push('the muted note reads "' + note + '"');
  }
  if (typeof reportData === 'undefined' || !reportData.comboComponents) {
    issues.push('the export store did not receive the combo component rows');
  } else if (reportData.comboComponents.rows.length !== 2) {
    issues.push('the export store holds ' + reportData.comboComponents.rows.length + ' combo rows, expected 2');
  }

  // The export list: Item Sales first, then Combo Components.
  const blocks = reportExportBlocks();
  if (blocks.length !== 2) {
    issues.push('the export list holds ' + blocks.length + ' block(s), expected 2');
  } else if (blocks[0].title !== 'Item Sales' || blocks[1].title !== 'Combo Components') {
    issues.push('the export block order is ' + blocks.map(b => b.title).join(' | '));
  }

  // A real CSV export writes both blocks in that order.
  setReportExportData('sales', [
    { key: 'order', label: 'Order' },
    { key: 'total', label: 'Total', type: 'price' },
  ], [{ order: 'A1', total: 350 }], 'No data');
  renderItemSalesTable(sales);
  renderComboComponentsTable(sales);
  const blobs = [];
  const origCreate = URL.createObjectURL;
  const origClick = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = (blob) => { blobs.push(blob); return 'blob:test'; };
  HTMLAnchorElement.prototype.click = function () {};
  try {
    exportData('csv');
  } finally {
    URL.createObjectURL = origCreate;
    HTMLAnchorElement.prototype.click = origClick;
  }
  if (!blobs.length) {
    issues.push('the CSV export produced no file');
  } else {
    const csv = await blobs[0].text();
    const itemAt = csv.indexOf('Item Sales');
    const comboAt = csv.indexOf('Combo Components');
    if (itemAt === -1) issues.push('the CSV has no Item Sales block');
    if (comboAt === -1) issues.push('the CSV has no Combo Components block');
    if (itemAt !== -1 && comboAt !== -1 && comboAt < itemAt) {
      issues.push('the CSV writes Combo Components before Item Sales');
    }
    if (csv.indexOf('Coke + Fries') === -1) issues.push('the CSV Combo Components block has no combo row');
    if (csv.indexOf('Fries') === -1) issues.push('the CSV Combo Components block has no part row');
    if (csv.indexOf('Combos sold') === -1) issues.push('the CSV has no Combos sold heading');
  }

  // No combo sale: the card hides and both stores are cleared.
  renderItemSalesTable([{ items: [{ name: 'Plain', price: 50, quantity: 1 }] }]);
  renderComboComponentsTable([{ items: [{ name: 'Plain', price: 50, quantity: 1 }] }]);
  if (card && getComputedStyle(card).display !== 'none') issues.push('the card stayed visible with no combo rows');
  if (typeof reportData !== 'undefined' && reportData.comboComponents) {
    issues.push('the export store kept combo rows after a report with no combo sale');
  }
  if (reportExportBlocks().length !== 1) {
    issues.push('the export list kept an empty Combo Components block');
  }

  return issues;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-combo-report-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch { /* not up yet */ }
      await sleep(250);
    }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    const pending = new Map();
    let nextId = 1;
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { resolve, reject } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    };
    await new Promise(r => { ws.onopen = r; });
    await send('Page.enable');
    await send('Runtime.enable');
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };

    await send('Page.navigate', { url: APP_URL + '/' });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      if (await evaluate("document.readyState === 'complete' && typeof login === 'function'")) { ready = true; break; }
    }
    if (!ready) throw new Error('the app never finished loading');

    const role = await evaluate(`(async () => {
      if (typeof login !== 'function') return 'no login';
      currentPin = '${PIN}';
      await login();
      return currentUser ? currentUser.role : 'none';
    })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');

    await sleep(1200);
    await evaluate(`(() => {
      const loginScreen = document.querySelector('#login-screen');
      if (loginScreen) loginScreen.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      return true;
    })()`);
    await sleep(500);

    const result = await evaluate(PROBE);
    const failures = Array.isArray(result) ? result : ['the probe returned nothing'];
    if (failures.length) {
      console.error('Combo Components table check failed:');
      failures.forEach(f => console.error(' - ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: the Combo Components table counts units and combos sold per part, has no revenue column, keeps Item Sales at one combo row, hides when empty, and CSV writes it after Item Sales.');
    }
  } catch (err) {
    console.error('Combo Components table check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* leave the temp dir */ }
  }
})();
