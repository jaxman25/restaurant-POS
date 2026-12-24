#!/usr/bin/env node
/**
 * Item Sales table check.
 *
 * The Reports page builds one row per item and size from the /api/sales rows,
 * sorts by revenue, shows the top 20, and gives the same rows to the export
 * store. This feeds the real functions with made-up sales, so it needs no
 * seeded database rows and writes nothing:
 *
 *   - two sizes of one dish stay two rows, a simple item is one row with "—"
 *   - a sale whose items are a JSON string is read too (older rows)
 *   - a line without variant_name reads as "—"
 *   - units and revenue add up per item + size, and the share is a percentage
 *   - rows are sorted by revenue and cut at 20
 *   - the table draws those rows, and hides when there are none
 *   - the export store holds the same rows
 *
 *     node tests/browser/reports_item_sales.js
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
const PORT = 9383;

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

const PROBE = `(() => {
  const issues = [];
  if (typeof buildItemSalesRows !== 'function') return ['buildItemSalesRows is missing'];
  if (typeof renderItemSalesTable !== 'function') return ['renderItemSalesTable is missing'];

  // Two sizes of one dish, a plain item, an old JSON-string sale and a sale
  // whose line has no variant_name.
  const sales = [
    { items: [
      { name: 'Dish', price: 500, quantity: 2, variant_name: '1/4 kg' },
      { name: 'Dish', price: 1800, quantity: 1, variant_name: '1 kg' },
      { name: 'Soda', price: 100, quantity: 1 },
    ] },
    { items: '[{"name":"Dish","price":500,"quantity":1,"variant_name":"1/4 kg"}]' },
    { items: [{ name: 'Old Line', price: 200, quantity: 1 }] },
    { items: null },
  ];

  const built = buildItemSalesRows(sales);
  if (!built || !Array.isArray(built.rows)) return ['buildItemSalesRows returned nothing'];
  const find = (item, variant) => built.rows.find(r => r.item === item && r.variant === variant);

  const quarter = find('Dish', '1/4 kg');
  if (!quarter) issues.push('the 1/4 kg size is missing');
  else {
    if (quarter.units !== 3) issues.push('1/4 kg units are ' + quarter.units + ', expected 3 (2 + 1)');
    if (Math.abs(quarter.revenue - 1500) > 0.005) issues.push('1/4 kg revenue is ' + quarter.revenue + ', expected 1500');
  }
  const kilo = find('Dish', '1 kg');
  if (!kilo) issues.push('the 1 kg size is missing');
  else if (Math.abs(kilo.revenue - 1800) > 0.005) issues.push('1 kg revenue is ' + kilo.revenue + ', expected 1800');

  const soda = find('Soda', '—');
  if (!soda) issues.push('a simple item is not shown with a dash in the variant column');
  const legacy = find('Old Line', '—');
  if (!legacy) issues.push('a sale without variant_name does not read as a dash');
  if (find('Old Line', undefined)) issues.push('a sale without variant_name got an empty variant');

  // One row per item + size, never two.
  const keys = built.rows.map(r => r.item + '|' + r.variant);
  if (new Set(keys).size !== keys.length) issues.push('an item + size pair is repeated');
  if (built.rows.length !== 4) issues.push('built ' + built.rows.length + ' rows, expected 4');

  // Sorted by revenue, and every row carries a percentage.
  for (let i = 1; i < built.rows.length; i++) {
    if (built.rows[i].revenue > built.rows[i - 1].revenue + 0.001) {
      issues.push('rows are not sorted by revenue');
      break;
    }
  }
  if (built.rows.some(r => !/^\\d+(\\.\\d+)?%$/.test(r.share))) {
    issues.push('a row has no share value: ' + JSON.stringify(built.rows.map(r => r.share)));
  }
  // 1500 + 1800 + 100 + 200 = 3600, so the kilo row is half the sales.
  if (kilo && kilo.share !== '50.0%') issues.push('the 1 kg share is ' + kilo.share + ', expected 50.0%');

  // Top 20 only.
  const many = [];
  for (let i = 0; i < 25; i++) {
    many.push({ items: [{ name: 'Item ' + i, price: 100 + i, quantity: 1 }] });
  }
  const capped = buildItemSalesRows(many);
  if (capped.rows.length !== 20) issues.push('the table shows ' + capped.rows.length + ' rows, expected 20');
  if (capped.rows[0].item !== 'Item 24') issues.push('the top row is ' + capped.rows[0].item + ', expected Item 24');

  // The drawn table matches the rows, and the export store gets them too.
  renderItemSalesTable(sales);
  const card = document.getElementById('item-sales-card');
  const body = document.getElementById('item-sales-body');
  if (!card || !body) issues.push('the Item Sales table is not on the page');
  else {
    if (getComputedStyle(card).display === 'none') issues.push('the card stayed hidden with rows');
    const drawn = [...body.querySelectorAll('tr')].map(tr =>
      [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
    if (drawn.length !== 4) issues.push('the table drew ' + drawn.length + ' rows, expected 4');
    else if (drawn[0][1] !== '1 kg') issues.push('the first drawn row is ' + drawn[0][1] + ', expected the 1 kg size');
    if (!/KSh 1,?800/.test(drawn[0][3] || '')) issues.push('the first drawn revenue is ' + drawn[0][3]);
  }
  if (typeof reportData === 'undefined' || !reportData.itemSales) {
    issues.push('the export store did not receive the item rows');
  } else if (reportData.itemSales.rows.length !== 4) {
    issues.push('the export store holds ' + reportData.itemSales.rows.length + ' rows, expected 4');
  }

  // No rows: the card hides and the export block is cleared.
  renderItemSalesTable([]);
  if (card && getComputedStyle(card).display !== 'none') issues.push('the card stayed visible with no rows');
  if (typeof reportData !== 'undefined' && reportData.itemSales) {
    issues.push('the export store kept item rows after an empty report');
  }

  return issues;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-item-sales-'));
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
      console.error('Item Sales table check failed:');
      failures.forEach(f => console.error(' - ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: one row per item and size, JSON-string sales read, dash for simple and old lines, sorted, top 20, share shown, table drawn and exported.');
    }
  } catch (err) {
    console.error('Item Sales table check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* leave the temp dir */ }
  }
})();
