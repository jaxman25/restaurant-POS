#!/usr/bin/env node
/**
 * Screenshots for C1 (prep timers per station):
 *
 *   - the Kitchen Display with synthetic tickets showing a waiting timer, a
 *     prep timer and a frozen ready timer, 1440 and 360
 *
 * The tickets are browser-only fixtures; nothing is saved to the database.
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_c1_prep_timers.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9396;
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
  await loadKdsStations();
  const active = activeKdsStations();
  if (!active.length) return { error: 'no active stations' };
  const a = active.find(s => s.is_default) || active[0];
  const b = active.find(s => s.code !== a.code) || a;
  const codes = b.code === a.code ? [a] : [a, b];
  const isoAgo = sec => new Date(Date.now() - sec * 1000).toISOString();
  const ticket = (id, status, secondsAgo, eventsByCode, groupStatus) => {
    const row = {
      id: 900800 + id,
      order_number: 900800 + id,
      table_number: 'Table ' + (10 + id),
      status,
      created_at: isoAgo(secondsAgo),
      station_status: {},
      station_events: {},
      items: [],
      created_by: 'Timer Preview',
      time: '10:0' + id + ' AM',
    };
    codes.forEach((station, index) => {
      const name = station.name || station.code;
      row.items.push({
        name: index === 0 ? 'Nyama Choma' : 'Coke',
        quantity: 1,
        station_code: station.code,
        station_name: name,
      });
      row.station_status[station.code] = groupStatus(index);
      row.station_events[station.code] = eventsByCode(index) || [];
    });
    return row;
  };
  kitchenOrders = [
    ticket(1, 'new', 75, () => [], () => 'new'),
    ticket(2, 'preparing', 210, index => (
      index === 0 ? [{ event: 'started', created_at: isoAgo(192) }] : []
    ), index => (index === 0 ? 'preparing' : 'new')),
    ticket(3, 'ready', 320, index => (
      index === 0
        ? [{ event: 'started', created_at: isoAgo(310) }, { event: 'ready', created_at: isoAgo(55) }]
        : [{ event: 'started', created_at: isoAgo(190) }, { event: 'ready', created_at: isoAgo(40) }]
    ), () => 'ready'),
  ];
  setKdsStation('all');
  renderKitchenOrders();
  const timers = [...document.querySelectorAll('.kds-station-timer')].map(el => el.textContent);
  return { error: null, timers };
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-c1-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1000', 'about:blank',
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
    await waitFor("typeof switchTab === 'function' && typeof renderKitchenOrders === 'function'");
    await sleep(700);

    await evaluate(`(async () => { switchTab('kitchen'); return true; })()`);
    await sleep(500);
    let prepared = await evaluate(PREPARE);
    if (prepared.error) throw new Error(prepared.error);
    console.log('timers:', JSON.stringify(prepared.timers));

    // Re-render right before each shot: the app's 30 s auto-sync can replace
    // the synthetic tickets with the live feed.
    await evaluate(PREPARE);
    await sleep(200);
    await shot(`${OUT}/c1_prep_timers_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(500);
    await evaluate(PREPARE);
    await sleep(200);
    await shot(`${OUT}/c1_prep_timers_360.png`);
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
