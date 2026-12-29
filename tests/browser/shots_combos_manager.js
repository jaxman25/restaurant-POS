#!/usr/bin/env node
/**
 * Screenshots for the combo manager: the Menu Management list (combo badge,
 * Parts button, no Recipe button) and the Parts dialog with the a-la-carte
 * hint, at 1440 and 360 wide.
 *
 *     node tests/browser/shots_combos_manager.js
 *
 * Creates three temporary items and deletes them at the end.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9368;
const OUT = 'C:/tmp';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const found = CANDIDATES.find(p => { try { return fs.existsSync(p); } catch { return false; } });
  if (!found) {
    console.error('Could not find Chrome. Set CHROME_PATH.');
    process.exit(2);
  }
  return found;
}

const SETUP = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  }).then(r => r.json());
  const coke = await post('/api/menu-items', { name: 'Shot Coke', price: 100, category: 'Drinks' });
  const fries = await post('/api/menu-items', { name: 'Shot Fries', price: 150, category: 'Sides' });
  const combo = await post('/api/menu-items', {
    name: 'Coke + Fries',
    price: 200,
    category: 'Mains',
    components: [
      { component_item_id: coke.id, quantity: 1 },
      { component_item_id: fries.id, quantity: 2 },
    ],
  });
  window.__shotIds = [combo.id, coke.id, fries.id];
  openMenuManagement();
  await loadMenuItems();
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (document.querySelector('#menu-items-list .menu-combo-badge')) break;
    await sleep(150);
  }
  const row = [...document.querySelectorAll('#menu-items-list [data-item-id]')]
    .find(el => el.textContent.includes('Coke + Fries'));
  if (row) row.scrollIntoView({ block: 'center' });
  await sleep(400);
  return !!(row && row.querySelector('.menu-combo-badge'));
})()`;

const OPEN_DIALOG = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const row = [...document.querySelectorAll('#menu-items-list [data-item-id]')]
    .find(el => el.textContent.includes('Coke + Fries'));
  if (!row) return 'no row';
  row.querySelector('.menu-components-btn').click();
  const dialog = document.getElementById('menu-item-components-modal');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (dialog && getComputedStyle(dialog).display !== 'none') break;
    await sleep(150);
  }
  await sleep(400);
  // Type a price, so the shot shows the field is editable and the hint moves.
  const price = document.getElementById('menu-item-combo-price');
  if (price) {
    price.value = '350';
    price.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(200);
  }
  return dialog ? dialog.querySelector('#menu-item-components-summary').textContent : 'no dialog';
})()`;

const CLEANUP = `(async () => {
  const ids = window.__shotIds || [];
  for (const id of ids) {
    try { await fetch('/api/menu-items/' + id, { method: 'DELETE', credentials: 'include' }); } catch (e) {}
  }
  try {
    document.getElementById('menu-management-modal').style.display = 'none';
    await loadMenuItems();
  } catch (e) {}
  return ids.length;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-combos-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break;
      } catch { /* not up yet */ }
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
    const waitFor = async (expression, timeoutMs = 60000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try { if (await evaluate(expression)) return true; } catch { /* still loading */ }
        await sleep(250);
      }
      return false;
    };
    const shot = async (file) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log('wrote', file);
    };

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) throw new Error('app did not load');
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await waitFor("typeof openMenuManagement === 'function' && typeof displayMenuItems === 'function'");

    const listed = await evaluate(SETUP);
    if (!listed) throw new Error('the combo row with a badge never appeared');
    await shot(`${OUT}/combo_manager_list_1440.png`);

    const hint = await evaluate(OPEN_DIALOG);
    console.log('hint:', hint);
    await shot(`${OUT}/combo_parts_dialog_1440.png`);

    // Narrow width, same two views.
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
    await sleep(500);
    await evaluate(`document.getElementById('menu-item-components-modal').style.display = 'none'`);
    await sleep(300);
    // Put the combo row in view at the narrow width too.
    await evaluate(`(() => {
      const row = [...document.querySelectorAll('#menu-items-list [data-item-id]')]
        .find(el => el.textContent.includes('Coke + Fries'));
      if (row) {
        const list = document.getElementById('menu-items-list');
        if (list) list.scrollTop = row.offsetTop - 40;
        row.scrollIntoView({ block: 'center' });
      }
    })()`);
    await sleep(400);
    await shot(`${OUT}/combo_manager_list_360.png`);
    await evaluate(`(async () => {
      const row = [...document.querySelectorAll('#menu-items-list [data-item-id]')]
        .find(el => el.textContent.includes('Coke + Fries'));
      if (row) row.querySelector('.menu-components-btn').click();
      await new Promise(r => setTimeout(r, 600));
      // The footer is sticky, so scroll the body to keep the hint in sight.
      const dialog = document.getElementById('menu-item-components-modal');
      const body = dialog && dialog.querySelector('.modal-body');
      if (body) body.scrollTop = body.scrollHeight;
      await new Promise(r => setTimeout(r, 300));
    })()`);
    await shot(`${OUT}/combo_parts_dialog_360.png`);

    const removed = await evaluate(CLEANUP);
    console.log('cleaned up', removed, 'items');
  } catch (err) {
    console.error('screenshots failed:', err.message);
    try { if (ws) await ws.close(); } catch { /* ignore */ }
    process.exitCode = 1;
  } finally {
    if (ws && ws.readyState === 1) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
