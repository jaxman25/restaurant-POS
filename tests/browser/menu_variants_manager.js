#!/usr/bin/env node
/**
 * Menu Management sizes (variants) check.
 *
 * The Variants dialog is the only place a manager can create, reorder, switch
 * off or delete the sizes of a menu item. This drives the real dialog the way a
 * manager would:
 *
 *   - open it from the Variants button on a menu row
 *   - add two sizes, type a factor and read the hint in real units
 *   - save, then read the count badge and the price range on the row
 *   - reopen it and check the saved rows came back with their ids
 *   - refuse a duplicate size name with the same words the API uses, without
 *     touching the saved list
 *   - switch the last size off and read Unavailable on the row
 *   - delete every size and check the row falls back to one price
 *
 * It seeds one temporary menu item (with a recipe row when the branch has
 * stock) and deletes it at the end.
 *
 * Needs the app running; it launches its own headless Chrome:
 *
 *     python run.py
 *     node tests/browser/menu_variants_manager.js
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
const PORT = 9382;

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
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const json = async (res) => {
    try { return await res.json(); } catch (e) { return { success: false, error: 'bad JSON' }; }
  };
  const TEMP = 'Size Check ' + Date.now().toString().slice(-6);
  let itemId = null;

  const rowFor = (id) => document.querySelector('[data-item-id="' + id + '"]');
  const fields = (rowEl) => ({
    name: rowEl.querySelector('[data-variant-field="name"]'),
    price: rowEl.querySelector('[data-variant-field="price"]'),
    multiplier: rowEl.querySelector('[data-variant-field="multiplier"]'),
    active: rowEl.querySelector('[data-variant-field="active"]'),
    hint: rowEl.querySelector('[data-variant-hint]'),
  });
  const setValue = (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const dialogRows = () => [...document.querySelectorAll('#menu-item-variants-rows [data-variant-row]')];
  const notification = () => {
    const el = document.querySelector('.notification');
    return el ? { text: el.textContent.trim(), error: el.classList.contains('error') } : null;
  };
  const storedItem = async () => {
    const listed = await json(await fetch('/api/menu-items', { credentials: 'include' }));
    return (listed.items || []).find(i => i.id === itemId) || null;
  };

  try {
    // ---- Seed: one temporary item, plus a recipe row when stock exists ----
    const created = await json(await fetch('/api/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: TEMP, price: 900, category: 'Mains' }),
    }));
    if (!created.success) return { issues: ['could not create the temp item: ' + (created.error || 'unknown')] };
    itemId = created.id;

    let recipeName = null;
    try {
      const stock = await json(await fetch('/api/inventory', { credentials: 'include' }));
      const first = (stock.inventory || []).find(i => Number(i.quantity) > 0);
      if (first) {
        const added = await json(await fetch('/api/menu-items/' + itemId + '/ingredients', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ inventory_item_id: first.id, quantity: 1, unit: first.unit || 'kg' }),
        }));
        if (added.success) recipeName = first.name;
      }
    } catch (e) { /* no recipe row: the hint then says there is no recipe */ }

    // ---- Open Menu Management and its Variants dialog ----
    await loadMenuItems();
    if (typeof openMenuManagement === 'function') openMenuManagement();
    let row = null;
    for (let i = 0; i < 40; i++) {
      await wait(250);
      row = rowFor(itemId);
      if (row) break;
    }
    if (!row) return { issues: ['the temp item never appeared in Menu Management'] };
    if (!row.querySelector('.menu-variants-btn')) return { issues: ['the item row has no Variants button'] };
    if (row.querySelector('.menu-variant-badge')) issues.push('a plain item already shows a size badge');

    row.querySelector('.menu-variants-btn').click();
    await wait(700);
    const modal = document.getElementById('menu-item-variants-modal');
    if (!modal || getComputedStyle(modal).display !== 'flex') {
      return { issues: ['the Variants dialog did not open'] };
    }
    if (typeof ModalManager !== 'undefined' && !ModalManager.isOpen('menu-item-variants-modal')) {
      issues.push('the Variants dialog did not open through ModalManager');
    }
    const empty = document.getElementById('menu-item-variants-empty');
    if (dialogRows().length !== 0) issues.push('a new dialog should start with no rows');
    if (empty && getComputedStyle(empty).display === 'none') {
      issues.push('the empty state is hidden although the item has no sizes');
    }

    // ---- Add two sizes and read the multiplier hint ----
    document.getElementById('add-menu-item-variant-btn').click();
    document.getElementById('add-menu-item-variant-btn').click();
    await wait(150);
    let rows = dialogRows();
    if (rows.length !== 2) issues.push('Add size gave ' + rows.length + ' row(s), expected 2');

    let first = fields(rows[0]);
    setValue(first.name, 'Small');
    setValue(first.price, '500');
    setValue(first.multiplier, '0.5');
    let second = fields(rows[1]);
    setValue(second.name, 'Large');
    setValue(second.price, '1800');
    setValue(second.multiplier, '2');

    await wait(100);
    first = fields(dialogRows()[0]);
    const hint = (first.hint && first.hint.textContent || '').trim();
    if (recipeName) {
      if (!/^Uses 0\\.5 × the 1 \\S+ recipe \\(0\\.5 \\S+ /.test(hint)) {
        issues.push('the multiplier hint reads "' + hint + '", expected "Uses 0.5 × the 1 <unit> recipe (0.5 <unit> <ingredient>)"');
      }
      if (!hint.includes(recipeName)) issues.push('the hint does not name the ingredient (' + recipeName + ')');
      if (!first.hint.classList.contains('is-warning') === false) {
        issues.push('a normal factor is marked as a warning');
      }
    } else if (!/No recipe yet/i.test(hint)) {
      issues.push('an item without a recipe should say so in the hint, got "' + hint + '"');
    }

    // 12 × the recipe is easy to type by accident: the hint must warn. Without
    // a recipe there is no quantity to compare, so the plain hint stays.
    setValue(fields(dialogRows()[0]).multiplier, '12');
    await wait(100);
    const warningHint = fields(dialogRows()[0]).hint;
    if (recipeName) {
      if (!(warningHint.textContent || '').includes('12')) {
        issues.push('the warning hint does not repeat the typed factor: "' + warningHint.textContent.trim() + '"');
      }
      if (!warningHint.classList.contains('is-warning')) issues.push('12 × the recipe is not shown as a warning');
    } else if (warningHint.classList.contains('is-warning')) {
      issues.push('a factor is marked as a warning although the item has no recipe');
    }
    setValue(fields(dialogRows()[0]).multiplier, '0.5');

    // ---- Save and read the row ----
    document.getElementById('save-menu-item-variants-btn').click();
    for (let i = 0; i < 40; i++) {
      await wait(250);
      if (typeof ModalManager === 'undefined' || !ModalManager.isOpen('menu-item-variants-modal')) break;
    }
    if (typeof ModalManager !== 'undefined' && ModalManager.isOpen('menu-item-variants-modal')) {
      issues.push('the dialog stayed open after Save');
    }

    let stored = await storedItem();
    if (!stored) {
      issues.push('the temp item vanished from GET /api/menu-items');
    } else {
      const variants = stored.variants || [];
      if (variants.length !== 2) issues.push('the API holds ' + variants.length + ' size(s), expected 2');
      else {
        if (variants[0].name !== 'Small') issues.push('the first size came back as ' + variants[0].name);
        if (Math.abs(variants[0].recipe_multiplier - 0.5) > 0.0005) {
          issues.push('the multiplier came back as ' + variants[0].recipe_multiplier);
        }
        if (Math.abs(variants[1].price - 1800) > 0.005) issues.push('the second price came back as ' + variants[1].price);
      }
      // The parent price follows the lowest active size.
      if (Math.abs(Number(stored.price) - 500) > 0.005) {
        issues.push('the item price is ' + stored.price + ', expected the lowest size price 500');
      }
    }

    row = rowFor(itemId);
    if (!row) {
      issues.push('the row disappeared after saving sizes');
    } else {
      const badge = row.querySelector('.menu-variant-badge');
      if (!badge) issues.push('the saved sizes show no badge on the row');
      else if (!/2\\b/.test(badge.textContent)) issues.push('the badge reads "' + badge.textContent.trim() + '", expected 2');
      const rowText = row.textContent.replace(/\\s+/g, ' ');
      if (!/KSh 500\\b/.test(rowText)) issues.push('the row does not show the low price: ' + rowText);
      if (!/1,800|1800/.test(rowText)) issues.push('the row does not show the high price: ' + rowText);
      if (row.querySelector('.menu-variant-unavailable')) issues.push('an available item is shown as Unavailable');
    }

    // ---- Reopen: saved rows keep their ids ----
    rowFor(itemId).querySelector('.menu-variants-btn').click();
    for (let i = 0; i < 20; i++) {
      await wait(150);
      if (dialogRows().length === 2) break;
    }
    rows = dialogRows();
    if (rows.length !== 2) issues.push('reopening the dialog shows ' + rows.length + ' row(s), expected 2');
    else {
      if (!rows[0].getAttribute('data-variant-id')) issues.push('a saved size lost its id');
      if (fields(rows[0]).name.value !== 'Small') issues.push('the saved size name did not come back');
      if (fields(rows[1]).price.value !== '1800') issues.push('the saved price reads "' + fields(rows[1]).price.value + '"');
      if (!(fields(rows[0]).hint.textContent || '').trim()) issues.push('the hint is empty for a saved size');
    }

    // ---- Duplicate name is refused with the API wording, list untouched ----
    setValue(fields(dialogRows()[1]).name, 'small');
    document.getElementById('save-menu-item-variants-btn').click();
    await wait(800);
    const note = notification();
    if (!note || !note.error || !/already exists/i.test(note.text)) {
      issues.push('a duplicate size name was not refused (' + (note ? note.text : 'no notification') + ')');
    }
    if (!document.getElementById('menu-item-variants-modal') || getComputedStyle(document.getElementById('menu-item-variants-modal')).display !== 'flex') {
      issues.push('the dialog closed although the sizes were not saved');
    }
    stored = await storedItem();
    if (stored && (stored.variants || []).length !== 2) issues.push('a refused save changed the saved sizes');
    if (stored && (stored.variants || [])[1] && stored.variants[1].name !== 'Large') {
      issues.push('a refused save renamed the saved size');
    }

    // ---- Every size switched off reads as Unavailable ----
    const secondRow = dialogRows()[1];
    const removeButton = secondRow.querySelector('[data-variant-action="remove"]');
    if (removeButton) removeButton.click();
    await wait(150);
    if (dialogRows().length !== 1) issues.push('Remove size left ' + dialogRows().length + ' row(s)');
    const activeBox = fields(dialogRows()[0]).active;
    activeBox.checked = false;
    activeBox.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('save-menu-item-variants-btn').click();
    for (let i = 0; i < 40; i++) {
      await wait(250);
      if (typeof ModalManager === 'undefined' || !ModalManager.isOpen('menu-item-variants-modal')) break;
    }
    row = rowFor(itemId);
    if (!row) {
      issues.push('the row disappeared after switching the only size off');
    } else {
      if (!row.querySelector('.menu-variant-unavailable')) issues.push('a fully switched-off item is not shown as Unavailable');
      if (!row.querySelector('.menu-variant-badge')) issues.push('the switched-off size lost its badge');
    }

    // ---- Deleting every size falls back to one price ----
    rowFor(itemId).querySelector('.menu-variants-btn').click();
    for (let i = 0; i < 20; i++) {
      await wait(150);
      if (dialogRows().length === 1) break;
    }
    const only = dialogRows()[0];
    if (!only) issues.push('the switched-off size did not come back in the dialog');
    else {
      if (only.querySelector('[data-variant-field="active"]').checked) issues.push('the switched-off size came back as active');
      only.querySelector('[data-variant-action="remove"]').click();
      await wait(150);
      document.getElementById('save-menu-item-variants-btn').click();
      for (let i = 0; i < 40; i++) {
        await wait(250);
        if (typeof ModalManager === 'undefined' || !ModalManager.isOpen('menu-item-variants-modal')) break;
      }
      row = rowFor(itemId);
      if (row) {
        if (row.querySelector('.menu-variant-badge')) issues.push('the badge stayed after every size was deleted');
        if (row.querySelector('.menu-variant-unavailable')) issues.push('the row still reads Unavailable with no sizes');
      }
      stored = await storedItem();
      if (stored && (stored.variants || []).length !== 0) {
        issues.push('the API still holds ' + (stored.variants || []).length + ' size(s) after deleting them all');
      }
    }

    // ---- The editor checks the same rules before the request ----
    if (typeof validateVariantRows === 'function') {
      const cases = [
        [[{ id: null, name: '', price: '5', multiplier: '1', is_active: true }], 'Size name is required'],
        [[{ id: null, name: 'Same', price: '5', multiplier: '1', is_active: true },
          { id: null, name: 'same', price: '6', multiplier: '1', is_active: true }], 'A size with this name already exists'],
        [[{ id: null, name: 'Bad', price: '-1', multiplier: '1', is_active: true }], 'price'],
        [[{ id: null, name: 'Zero', price: '5', multiplier: '0', is_active: true }], 'greater than zero'],
      ];
      for (const [rowsIn, expected] of cases) {
        const message = validateVariantRows(rowsIn);
        if (!message || !String(message).toLowerCase().includes(expected.toLowerCase())) {
          issues.push('the editor accepted a bad size list (' + expected + '), got ' + message);
        }
      }
    } else {
      issues.push('validateVariantRows is missing from the page');
    }

    return { issues, itemId, recipeName };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message], itemId };
  } finally {
    try {
      if (typeof ModalManager !== 'undefined' && ModalManager.isOpen('menu-item-variants-modal')) {
        ModalManager.close('menu-item-variants-modal');
      }
      if (itemId) {
        await fetch('/api/menu-items/' + itemId, { method: 'DELETE', credentials: 'include' });
      }
    } catch (e) { /* cleanup is best effort */ }
  }
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-sizes-'));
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

    await sleep(1500);
    await evaluate(`(() => {
      const loginScreen = document.querySelector('#login-screen');
      if (loginScreen) loginScreen.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      return true;
    })()`);
    await sleep(500);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    const outcome = await evaluate(PROBE);
    const failures = [...((outcome && outcome.issues) || ['the probe returned nothing'])];

    if (failures.length) {
      console.error('Menu sizes check failed:');
      failures.forEach(f => console.error(' - ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: sizes open from the row, warn on a large factor, save, reload by id, refuse a duplicate, show Unavailable and fall back to one price.');
    }
  } catch (err) {
    console.error('Menu sizes check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
