#!/usr/bin/env node
/**
 * Screenshots for A2 (auto-routing by category):
 *
 *   - the Kitchen Stations modal with the Category routing section, 1440 and 360
 *   - the Menu Management item form with "Station: from category (Bar)"
 *
 * A temporary Desserts rule is set for the shot and the branch's own rules are
 * put back afterwards.
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_a2_category_routing.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9399;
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

const PREPARE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const original = (await (await fetch('/api/kitchen-stations/category-rules', { credentials: 'include' })).json()).rules || [];
  const stations = (await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json()).stations || [];
  const bar = stations.find(s => /bar/i.test(s.name)) || stations.find(s => !s.is_default);
  const kept = original
    .filter(r => r.category.toLowerCase() !== 'desserts')
    .map(r => ({ category: r.category, station_id: r.station_id }));
  await fetch('/api/kitchen-stations/category-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ rules: kept.concat([{ category: 'Desserts', station_id: bar.id }]) }),
  });
  return { original, barName: bar.name };
})()`;

const RESTORE = original => `(async () => {
  await fetch('/api/kitchen-stations/category-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ rules: ${JSON.stringify(original)} }),
  });
  return true;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-a2-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  let original = [];
  let evaluateRef = null;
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
    evaluateRef = evaluate;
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

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) throw new Error('app did not load');
    if (!(await waitFor("document.getElementById('login-screen') && getComputedStyle(document.getElementById('login-screen')).display !== 'none'"))) {
      throw new Error('the login screen never appeared');
    }
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await waitFor("typeof switchTab === 'function' && typeof openKitchenStationsModal === 'function'");
    await sleep(700);

    const prepared = await evaluate(PREPARE);
    original = prepared.original;
    console.log('temporary rule: Desserts ->', prepared.barName);

    // Kitchen Stations modal with the Category routing section.
    await evaluate(`(async () => { await openKitchenStationsModal(); return true; })()`);
    await sleep(1200);
    await evaluate(`(() => {
      const section = document.getElementById('category-routing-section');
      if (section) section.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/a2_category_routing_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await evaluate(`(() => {
      const section = document.getElementById('category-routing-section');
      if (section) section.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/a2_category_routing_360.png`);
    await evaluate(`(() => { closeKitchenStationsModal(); return true; })()`);

    // Menu Management: the item form hint follows the Desserts rule.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await evaluate(`(async () => {
      if (typeof openMenuManagement === 'function') { await openMenuManagement(); }
      else if (typeof switchTab === 'function') { switchTab('menu'); }
      if (typeof loadStationsForMenuManagement === 'function') await loadStationsForMenuManagement();
      await new Promise(r => setTimeout(r, 500));
      const category = document.getElementById('new-menu-category');
      if (category) { category.value = 'Desserts'; category.dispatchEvent(new Event('change')); }
      await new Promise(r => setTimeout(r, 300));
      const select = document.getElementById('new-menu-station');
      if (select) select.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(700);
    await shot(`${OUT}/a2_item_form_hint_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(600);
    await shot(`${OUT}/a2_item_form_hint_360.png`);

    // Put the branch's own rules back while the page still has the session.
    await evaluate(RESTORE(original));
    console.log('rules restored');
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
    if (evaluateRef && original.length) {
      try {
        await evaluateRef(RESTORE(original));
        console.log('rules restored after the failure');
      } catch (e) {
        console.error('could not restore the rules:', e.message);
      }
    }
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
