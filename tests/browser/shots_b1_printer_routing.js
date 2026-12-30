#!/usr/bin/env node
/**
 * Screenshots for B1 (per-station printer routing):
 *
 *   - the Kitchen Stations modal with the printer field on each station row and
 *     the fallback printer field, 1440 and 360
 *   - the Edit Station dialog with the printer name and printer type fields
 *   - a two-station split print preview (two tickets, one per station, each
 *     with its station header and printer), 1440 and 360
 *
 * Printing is a browser preview only; physical printer output is not verified.
 * Temporary printer names are set for the shots and the branch's own printer
 * setup is put back afterwards.
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_b1_printer_routing.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9398;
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
  const listed = await json(await fetch('/api/kitchen-stations', { credentials: 'include' }));
  const stations = (listed.stations || []).filter(s => s.is_active);
  const originalFallback = listed.fallback_printer || null;
  const originalPrinters = {};
  for (const s of listed.stations || []) {
    originalPrinters[s.id] = {
      printer_name: s.printer_name || null,
      printer_type: s.printer_type || 'default',
    };
  }
  const defaultStation = stations.find(s => s.is_default) || stations[0];
  const grill = stations.find(s => /grill/i.test(s.name)) || stations.find(s => s.id !== defaultStation.id) || stations[0];
  const bar = stations.find(s => /bar/i.test(s.name)) || stations.find(s => s.id !== grill.id && s.id !== defaultStation.id) || defaultStation;
  const put = async (station, body) => json(await fetch('/api/kitchen-stations/' + station.id, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  }));
  await put(grill, { printer_name: 'Grill Printer', printer_type: 'network' });
  await put(bar, { printer_name: null, printer_type: 'default' });
  await put(defaultStation, { fallback_printer: 'Front Printer' });
  return {
    originalFallback,
    originalPrinters,
    restoreStations: (listed.stations || []).map(s => ({ id: s.id })),
    grill: { id: grill.id, name: grill.name, code: grill.code },
    bar: { id: bar.id, name: bar.name, code: bar.code },
  };
})()`;

const RESTORE = prepared => `(async () => {
  const errors = [];
  const put = async (id, body) => {
    const res = await fetch('/api/kitchen-stations/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.success === false) {
      throw new Error('PUT station ' + id + ' failed: ' + (payload.error || res.status));
    }
  };
  const printers = ${JSON.stringify(prepared.originalPrinters)};
  for (const id of Object.keys(printers)) {
    try { await put(Number(id), printers[id]); } catch (e) { errors.push(e.message); }
  }
  // The fallback printer lives on the branch; put it back through the default station.
  try {
    const current = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
    const anchor = (current.stations || []).find(s => s.is_default) || (current.stations || [])[0];
    if (anchor) await put(anchor.id, { fallback_printer: ${JSON.stringify(prepared.originalFallback)} });
  } catch (e) {
    errors.push('fallback printer: ' + e.message);
  }
  // Read the printer setup back and report anything that did not return.
  try {
    const after = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
    const afterFallback = after.fallback_printer || null;
    if (afterFallback !== ${JSON.stringify(prepared.originalFallback)}) {
      errors.push('fallback printer is still ' + JSON.stringify(afterFallback));
    }
    for (const id of Object.keys(printers)) {
      const now = (after.stations || []).find(s => s.id === Number(id));
      if (!now) continue;
      const want = printers[id];
      if ((now.printer_name || null) !== want.printer_name
        || (now.printer_type || 'default') !== want.printer_type) {
        errors.push('station ' + id + ' printer was not restored');
      }
    }
  } catch (e) {
    errors.push('could not verify the printer restore: ' + e.message);
  }
  return errors;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-b1-'));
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
    await waitFor("typeof switchTab === 'function' && typeof openKitchenStationsModal === 'function'");
    await sleep(700);

    prepared = await evaluate(PREPARE);
    console.log('temporary printers: Grill -> Grill Printer, Bar -> fallback, fallback = Front Printer');

    // Kitchen Stations modal: station printer labels and the fallback field.
    await evaluate(`(async () => { await openKitchenStationsModal(); return true; })()`);
    await sleep(1200);
    await evaluate(`(() => {
      const section = document.getElementById('printer-routing-section');
      if (section) section.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/b1_printer_fields_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await evaluate(`(() => {
      const section = document.getElementById('printer-routing-section');
      if (section) section.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/b1_printer_fields_360.png`);

    // Edit Station dialog: printer name and printer type fields.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await evaluate(`(async () => {
      if (typeof openEditKitchenStation === 'function') openEditKitchenStation(${JSON.stringify(prepared.grill.id)});
      return true;
    })()`);
    await sleep(500);
    await shot(`${OUT}/b1_edit_station_printer_1440.png`);
    await evaluate(`(() => { if (typeof closeEditKitchenStationModal === 'function') closeEditKitchenStationModal(); return true; })()`);
    await sleep(300);

    // Two-station split print preview: open the two tickets the print path
    // writes, then draw both in an overlay for the screenshot.
    await evaluate(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const opened = [];
      const origOpen = window.open;
      window.open = () => {
        const doc = { html: '', write(part) { this.html += part; }, close() {} };
        opened.push(doc);
        return { document: doc };
      };
      try {
        await printKitchenTicket({
          id: 9401,
          order_number: 9401,
          table: 'Table 12',
          items: [
            { name: 'Nyama Choma', quantity: 1, station_code: ${JSON.stringify(prepared.grill.code)}, station_name: ${JSON.stringify(prepared.grill.name)} },
            { name: 'Coke', quantity: 2, station_code: ${JSON.stringify(prepared.bar.code)}, station_name: ${JSON.stringify(prepared.bar.name)} },
          ],
          staff: 'B1 Preview',
          time: '07:45 PM',
        });
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline && (opened.length < 2 || !/<!\\/html>|<\\/html>/i.test(opened[1].html || ''))) {
          await sleep(50);
        }
      } finally {
        window.open = origOpen;
      }
      const overlay = document.createElement('div');
      overlay.id = 'b1-print-preview-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;padding:16px;display:flex;flex-wrap:wrap;gap:16px;overflow:auto;align-items:flex-start;';
      opened.slice(0, 2).forEach(doc => {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'flex:1 1 300px;max-width:360px;min-width:280px;height:720px;border:1px solid #e2e8f0;';
        frame.srcdoc = doc.html.replace(/<script>[\\s\\S]*?<\\/script>/i, '');
        overlay.appendChild(frame);
      });
      document.body.appendChild(overlay);
      return { count: opened.length };
    })()`);
    await sleep(600);
    await shot(`${OUT}/b1_split_print_preview_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await shot(`${OUT}/b1_split_print_preview_360.png`);
    await evaluate(`(() => {
      const overlay = document.getElementById('b1-print-preview-overlay');
      if (overlay) overlay.remove();
      return true;
    })()`);

    // Put the branch's own printer setup back while the page still has the session.
    const restoreErrors = await evaluate(RESTORE(prepared));
    if (restoreErrors.length) {
      console.error('could not restore the printers:', restoreErrors.join(' | '));
      process.exitCode = 1;
    } else {
      console.log('printers restored');
    }
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
  } finally {
    // Always put the branch's printer setup back, even after a failure.
    if (evaluateRef && prepared) {
      try {
        const restoreErrors = await evaluateRef(RESTORE(prepared));
        if (restoreErrors.length) {
          console.error('could not restore the printers:', restoreErrors.join(' | '));
          process.exitCode = 1;
        } else {
          console.log('printers restored in cleanup');
        }
      } catch (e) {
        console.error('could not restore the printers:', e.message);
        process.exitCode = 1;
      }
    }
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
