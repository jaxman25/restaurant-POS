#!/usr/bin/env node
/**
 * Screenshots for B2 (per-user default KDS station):
 *
 *   - the Edit User form with the Default station select populated from the
 *     branch's active stations, 1440 and 360
 *
 * A temporary default station is set for the shot and the admin's own binding
 * is put back afterwards.
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_b2_user_default_station.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9397;
const OUT = 'C:/tmp';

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
    console.error('Could not find Chrome. Set CHROME_PATH.');
    process.exit(2);
  }
  return found;
}

const PREPARE = `(async () => {
  const json = async (r) => r.json();
  const me = await json(await fetch('/api/auth/me', { credentials: 'include' }));
  const userId = me.user.id;
  const original = me.user.default_station_id || null;
  const listed = await json(await fetch('/api/kitchen-stations', { credentials: 'include' }));
  const stations = (listed.stations || []).filter(s => s.is_active);
  const grill = stations.find(s => /grill/i.test(s.name)) || stations[0];
  const saved = await json(await fetch('/api/users/' + userId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ default_station_id: grill.id }),
  }));
  return { userId, original, grill: { id: grill.id, name: grill.name }, saved };
})()`;

const RESTORE = prepared => `(async () => {
  const userId = ${JSON.stringify(prepared.userId)};
  await fetch('/api/users/' + userId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ default_station_id: ${JSON.stringify(prepared.original)} }),
  });
  return true;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-b2-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  let evaluateRef = null;
  let prepared = null;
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
    await waitFor("typeof switchTab === 'function' && typeof openUserManagement === 'function'");
    await sleep(700);

    prepared = await evaluate(PREPARE);
    console.log('temporary default station for the admin: ' + prepared.grill.name);

    await evaluate(`(async () => { await openUserManagement(); return true; })()`);
    await sleep(1200);
    await waitFor("document.getElementById('edit-user-default-station') && document.getElementById('edit-user-default-station').options.length > 1");
    await evaluate(`(async () => { editUser(${prepared.userId}); return true; })()`);
    await sleep(600);
    const shown = await evaluate(`(() => {
      const sel = document.getElementById('edit-user-default-station');
      return sel ? { value: sel.value, options: [...sel.options].map(o => o.textContent.trim()) } : null;
    })()`);
    console.log('Default station select:', JSON.stringify(shown));

    await shot(`${OUT}/b2_user_default_station_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await evaluate(`(() => {
      const sel = document.getElementById('edit-user-default-station');
      if (sel) sel.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/b2_user_default_station_360.png`);

    await evaluate(RESTORE(prepared));
    console.log('default station restored');
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
    if (evaluateRef && prepared) {
      try {
        await evaluateRef(RESTORE(prepared));
        console.log('default station restored after the failure');
      } catch (e) {
        console.error('could not restore the default station:', e.message);
      }
    }
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
