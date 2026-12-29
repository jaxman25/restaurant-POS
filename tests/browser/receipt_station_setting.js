#!/usr/bin/env node
/**
 * The receipt station setting in Restaurant Settings.
 *
 * Checks that the checkbox is shown only when the branch has more than one
 * active station, and that it is saved with the existing settings form:
 *   - three (or more) active stations: the checkbox is visible
 *   - one active station (stubbed): the group is hidden
 *   - a save with the group visible sends show_station_on_receipt
 *   - a save with the group hidden leaves the key out
 *
 * The POST is intercepted, so the real settings are never changed.
 *
 *     LOGIN_PIN=12345678 node tests/browser/receipt_station_setting.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9393;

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

const PROBE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const group = document.getElementById('settings-station-receipt-group');
  const box = document.getElementById('settings-show-station-on-receipt');
  if (!group || !box) return { error: 'the settings checkbox is missing' };

  const stations = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
  const active = (stations.stations || []).filter(s => s.is_active).length;

  // The real branch: more than one active station shows the checkbox.
  await openRestaurantSettings();
  await sleep(600);
  const realShown = getComputedStyle(group).display !== 'none';

  const origFetch = window.fetch;
  const stubStations = n => {
    window.fetch = (url, options) => {
      if (String(url).includes('/api/kitchen-stations') &&
          (!options || !options.method || options.method === 'GET')) {
        return Promise.resolve(new Response(JSON.stringify({
          success: true,
          stations: Array.from({ length: n }, (_, i) => ({
            id: i + 1, name: 'S' + i, code: 'S' + i, is_active: true, is_default: i === 0,
          })),
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return origFetch(url, options);
    };
  };

  stubStations(1);
  await refreshStationReceiptSetting();
  const oneStationShown = getComputedStyle(group).display !== 'none';

  stubStations(2);
  await refreshStationReceiptSetting();
  const twoStationsShown = getComputedStyle(group).display !== 'none';

  // Save path: count the stations, capture the settings POST, never send it.
  let stubCount = 1;
  const bodies = [];
  window.fetch = (url, options) => {
    if (String(url).includes('/api/kitchen-stations') &&
        (!options || !options.method || options.method === 'GET')) {
      return Promise.resolve(new Response(JSON.stringify({
        success: true,
        stations: Array.from({ length: stubCount }, (_, i) => ({
          id: i + 1, name: 'S' + i, code: 'S' + i, is_active: true, is_default: i === 0,
        })),
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    if (String(url).includes('/api/restaurant/info') && options && options.method === 'POST') {
      bodies.push(JSON.parse(options.body));
      return Promise.resolve(new Response(JSON.stringify({ success: true }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return origFetch(url, options);
  };

  // One station: the group hides and the key is left out of the save.
  stubCount = 1;
  await refreshStationReceiptSetting();
  await saveRestaurantSettings();
  const hiddenBody = bodies[0] || null;

  // Two stations: the group shows and a ticked box sends the key.
  stubCount = 2;
  await refreshStationReceiptSetting();
  box.checked = true;
  await saveRestaurantSettings();
  const shownBody = bodies[1] || null;

  window.fetch = origFetch;
  return {
    stationCount: active,
    realShown,
    oneStationShown,
    twoStationsShown,
    hiddenKey: hiddenBody ? Object.prototype.hasOwnProperty.call(hiddenBody, 'show_station_on_receipt') : null,
    shownKey: shownBody ? shownBody.show_station_on_receipt : null,
  };
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-receipt-setting-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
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

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) {
      throw new Error('the app did not load');
    }
    if (!(await waitFor("document.getElementById('login-screen') && getComputedStyle(document.getElementById('login-screen')).display !== 'none'"))) {
      throw new Error('the login screen never appeared');
    }
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') {
      console.error(`Signing in with LOGIN_PIN=${PIN} failed.`);
      process.exitCode = 2;
      return;
    }
    await waitFor("typeof switchTab === 'function' && typeof refreshStationReceiptSetting === 'function'");
    await sleep(600);

    const result = await evaluate(PROBE);
    const failures = [];
    if (result.error) {
      failures.push(result.error);
    } else {
      const expectedReal = result.stationCount > 1;
      if (result.realShown !== expectedReal) {
        failures.push(`with ${result.stationCount} active stations the checkbox shown is ${result.realShown}, expected ${expectedReal}`);
      }
      if (result.oneStationShown !== false) {
        failures.push('one active station still shows the receipt station checkbox');
      }
      if (result.twoStationsShown !== true) {
        failures.push('two active stations did not show the receipt station checkbox');
      }
      if (result.hiddenKey !== false) {
        failures.push('a save with the group hidden still sent show_station_on_receipt');
      }
      if (result.shownKey !== true) {
        failures.push(`a ticked save sent show_station_on_receipt ${result.shownKey}, expected true`);
      }
    }

    if (failures.length) {
      console.error('Receipt station setting check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log(`OK: the receipt station checkbox follows the station count (${result.stationCount} active) and saves with the form.`);
    }
  } catch (err) {
    console.error('Receipt station setting check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* leave the temp dir */ }
  }
})();
