#!/usr/bin/env node
/**
 * Screenshots for C2 (per-station analytics report):
 *
 *   - the Reports tab with the Kitchen Stations report type, stats cards,
 *     history note, charts and paginated table, 1440 and 360
 *
 * The report fetch is stubbed with five stations so the shot has a full,
 * deterministic report; the page itself is the real app.
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_c2_kitchen_report.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9395;
const OUT = 'C:/tmp';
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
    console.error('Could not find Chrome. Set CHROME_PATH.');
    process.exit(2);
  }
  return found;
}

const PREPARE = `(async () => {
  const today = (() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();
  if (typeof switchTab === 'function') switchTab('reports');
  await new Promise(r => setTimeout(r, 300));
  const typeSelect = document.getElementById('report-type');
  typeSelect.value = 'kitchen_stations';
  typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
  document.getElementById('start-date').value = '2026-12-01';
  document.getElementById('end-date').value = today;
  const stations = [
    { station_code: 'MAIN', station_name: 'Kitchen', tickets: 24, items: 51, avg_wait_seconds: 76, avg_prep_seconds: 214, percent_under_5_min: 91.7 },
    { station_code: 'GRILL', station_name: 'Grill', tickets: 18, items: 22, avg_wait_seconds: 118, avg_prep_seconds: 342, percent_under_5_min: 72.2 },
    { station_code: 'DRINKS', station_name: 'Bar', tickets: 15, items: 30, avg_wait_seconds: 42, avg_prep_seconds: 96, percent_under_5_min: 100 },
    { station_code: 'BAKERY', station_name: 'Bakery', tickets: 7, items: 9, avg_wait_seconds: 64, avg_prep_seconds: 268, percent_under_5_min: 85.7 },
    { station_code: 'EXPO', station_name: 'Expo', tickets: 4, items: 12, avg_wait_seconds: 35, avg_prep_seconds: 154, percent_under_5_min: 100 },
  ];
  const payload = {
    success: true,
    report: {
      summary: { total_tickets: 61, total_items: 124, avg_wait_seconds: 74, avg_prep_seconds: 227, percent_under_5_min: 88.9 },
      stations,
      history_since: '2026-12-30',
      start_date: '2026-12-01',
      end_date: today,
    },
  };
  const realFetch = window.fetch;
  window.fetch = (url, options) => String(url).indexOf('/api/reports/kitchen-stations') !== -1
    ? Promise.resolve(new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
    : realFetch(url, options);
  try {
    await generateReport();
  } finally {
    window.fetch = realFetch;
  }
  return true;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-c2-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,1200', 'about:blank',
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

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) throw new Error('app did not load');
    if (!(await waitFor("document.getElementById('login-screen') && getComputedStyle(document.getElementById('login-screen')).display !== 'none'"))) {
      throw new Error('the login screen never appeared');
    }
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await waitFor("typeof switchTab === 'function' && typeof generateReport === 'function'");
    await sleep(700);

    await evaluate(PREPARE);
    await sleep(500);
    await shot(`${OUT}/c2_kitchen_report_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 900, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await shot(`${OUT}/c2_kitchen_report_360.png`);
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
