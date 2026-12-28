#!/usr/bin/env node
/**
 * Menu item -> kitchen station mapping check.
 *
 * Opens Menu Management and checks:
 *   - the add form has a station selector that defaults to the branch default
 *   - every item row has a Stations button and a neutral station chip
 *   - the Stations dialog changes the assigned station and the chip follows
 *   - the API stores the new station
 *   - the dialog fits the viewport at 1440, 1024, 768 and 360px
 *
 * Creates its own station and menu item, then removes them.
 *
 *     node tests/browser/menu_station_mapping.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9358;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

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
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const stationName = 'Map Check ' + suffix;
  const itemName = 'Map Item ' + suffix;
  let stationId = null;
  let itemId = null;

  const json = async (response) => response.json();

  try {
    const before = await json(await fetch('/api/kitchen-stations', { credentials: 'include' }));
    const defaultStation = (before.stations || []).find(s => s.is_default);
    if (!defaultStation) issues.push('branch has no default station');

    const created = await json(await fetch('/api/kitchen-stations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: stationName, code: ('MC' + suffix).slice(0, 12) }),
    }));
    if (!created.success) issues.push('could not create the temp station: ' + created.error);
    stationId = created.id;

    const newItem = await json(await fetch('/api/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: itemName, price: 123, category: 'Mains' }),
    }));
    if (!newItem.success) issues.push('could not create the temp item: ' + newItem.error);
    itemId = newItem.id;

    if (typeof openMenuManagement !== 'function') {
      issues.push('openMenuManagement is missing');
      return { issues };
    }
    openMenuManagement();
    await sleep(1200);

    const menuModal = document.getElementById('menu-management-modal');
    if (!menuModal) return { issues: [...issues, 'menu-management-modal is missing'] };

    const addSelect = document.getElementById('new-menu-station');
    if (!addSelect) {
      issues.push('the add form has no station selector');
    } else if (defaultStation && Number(addSelect.value) !== Number(defaultStation.id)) {
      issues.push('the add form station does not default to the branch default');
    }

    const row = [...menuModal.querySelectorAll('[data-item-id]')]
      .find(r => r.textContent.includes(itemName));
    if (!row) {
      issues.push('the new item is not listed in Menu Management');
      return { issues };
    }
    if (!row.querySelector('.menu-stations-btn')) issues.push('the item row has no Stations button');
    if (!row.querySelector('.menu-variants-btn')) issues.push('the item row has no Variants button');
    if (!row.querySelector('.menu-components-btn')) issues.push('the item row has no Parts button');
    if (!row.querySelector('.recipe-menu-item-btn')) issues.push('a plain item row lost its Recipe button');
    if (row.querySelector('.menu-combo-badge')) issues.push('a plain item row shows a combo badge');
    if (!row.querySelector('.menu-station-chip')) issues.push('the item row has no station chip');

    row.querySelector('.menu-stations-btn').click();
    await sleep(700);

    const dialog = document.getElementById('menu-item-stations-modal');
    if (!dialog || getComputedStyle(dialog).display !== 'flex') {
      issues.push('the Stations dialog did not open');
      return { issues };
    }
    const select = document.getElementById('menu-item-station-select');
    if (!select) {
      issues.push('the Stations dialog has no selector');
    } else {
      const option = [...select.options].find(o => o.textContent.includes(stationName));
      if (!option) {
        issues.push('the temp station is not offered in the dialog');
      } else {
        select.value = option.value;
        document.getElementById('save-menu-item-stations-btn').click();
        let chip = null;
        for (let i = 0; i < 30; i++) {
          await sleep(150);
          const freshRow = [...menuModal.querySelectorAll('[data-item-id]')]
            .find(r => r.textContent.includes(itemName));
          chip = freshRow ? freshRow.querySelector('.menu-station-chip') : null;
          if (chip && chip.textContent.includes(stationName)) break;
        }
        if (!chip || !chip.textContent.includes(stationName)) {
          issues.push('the item chip did not change to the chosen station');
        }
      }
    }

    // The API must hold the same mapping.
    const listed = await json(await fetch('/api/menu-items', { credentials: 'include' }));
    const stored = (listed.items || []).find(i => i.id === itemId);
    if (!stored) {
      issues.push('the temp item vanished from GET /api/menu-items');
    } else if (!stored.stations || stored.stations.length !== 1 || stored.stations[0].id !== stationId) {
      issues.push('the API stored a different station mapping');
    }

    return { issues, stationId, itemId };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message], stationId, itemId };
  } finally {
    // Clean up: restore the default mapping, delete item and station.
    try {
      if (itemId && stationId) {
        await fetch('/api/menu-items/' + itemId + '/stations', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ station_ids: [] }),
        });
      }
      if (itemId) {
        await fetch('/api/menu-items/' + itemId, { method: 'DELETE', credentials: 'include' });
      }
      if (stationId) {
        const listed = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
        const leftover = (listed.stations || []).find(s => s.id === stationId);
        if (leftover) {
          await fetch('/api/kitchen-stations/' + stationId, { method: 'DELETE', credentials: 'include' });
        }
      }
    } catch (e) { /* cleanup is best effort */ }
  }
})()`;

const FIT_PROBE = `(() => {
  const modal = document.getElementById('menu-item-stations-modal');
  if (!modal) return ['modal is missing'];
  if (typeof ModalManager !== 'undefined' && !ModalManager.isOpen('menu-item-stations-modal')) {
    ModalManager.open('menu-item-stations-modal');
  }
  const content = modal.querySelector('.modal-content');
  const box = content.getBoundingClientRect();
  const issues = [];
  if (box.top < -1 || box.left < -1 || box.bottom > window.innerHeight + 1 || box.right > window.innerWidth + 1) {
    issues.push('dialog does not fit the viewport at ' + window.innerWidth + 'px');
  }
  return issues;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-map-'));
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

    const login = await evaluate(`(async () => {
      if (typeof login !== 'function') return 'no login';
      currentPin = '${PIN}';
      await login();
      return currentUser ? currentUser.role : 'none';
    })()`);
    if (login === 'none') throw new Error('login failed; set LOGIN_PIN');

    await sleep(1500);
    await evaluate(`(() => {
      const loginScreen = document.querySelector('#login-screen');
      if (loginScreen) loginScreen.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      if (typeof loadMenuItems === 'function') loadMenuItems();
      return true;
    })()`);
    await sleep(1000);

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    for (const width of [1440, 1024, 768, 360]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(250);
      const fit = await evaluate(FIT_PROBE);
      for (const issue of fit || []) failures.push(issue);
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(150);

    if (failures.length) {
      console.error('Menu station mapping check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: add form defaults to the branch station, each row shows its station chip, the Stations dialog saves a new station, and it fits 1440/1024/768/360px.');
    }
  } catch (err) {
    console.error('Menu station mapping check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
