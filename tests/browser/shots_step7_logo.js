#!/usr/bin/env node
/**
 * Screenshots for Step 7 (the Combo Components report) and the logo wiring:
 *
 *   - Reports with Item Sales and Combo Components at 1440 and 360
 *   - the collapsed rail with the system square symbol at 1440 and 360
 *   - the expanded sidebar logo tile
 *   - the Settings logo path: an uploaded logo data URL replaces the symbol in
 *     the rail, then the symbol comes back (nothing is saved to the database)
 *   - the login screen logo
 *   - the favicon image the page links to
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_step7_logo.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9389;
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

const REPORTS = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  switchTab('reports');
  await sleep(600);
  const sales = [
    { items: [
      { name: 'Nyama Choma + Kachumbari', price: 1150, quantity: 3, combo_components: [
        { id: 1, name: 'Nyama Choma', quantity: 1 },
        { id: 2, name: 'Kachumbari', quantity: 1 },
      ] },
      { name: 'Coke + Fries', price: 350, quantity: 5, variant_name: 'Large', combo_components: [
        { id: 3, name: 'Coke', quantity: 1 },
        { id: 4, name: 'Fries', quantity: 2 },
      ] },
      { name: 'Ugali', price: 50, quantity: 4 },
    ] },
    { items: [
      { name: 'Coke + Fries', price: 350, quantity: 2, variant_name: 'Large', combo_components: [
        { id: 3, name: 'Coke', quantity: 1 },
        { id: 4, name: 'Fries', quantity: 2 },
      ] },
      { name: 'Soda', price: 100, quantity: 6 },
    ] },
  ];
  renderItemSalesTable(sales);
  renderComboComponentsTable(sales);
  await sleep(300);
  const card = document.getElementById('combo-components-card');
  if (card) card.scrollIntoView({ block: 'start' });
  await sleep(300);
  return {
    comboRows: document.querySelectorAll('#combo-components-body tr').length,
    itemRows: document.querySelectorAll('#item-sales-body tr').length,
    visible: card ? getComputedStyle(card).display !== 'none' : false,
  };
})()`;

const RAIL = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const btn = document.getElementById('sidebar-toggle-btn');
  if (btn) btn.click();
  await sleep(500);
  return [...document.querySelectorAll('#sidebar-logo img')].map(img => img.getAttribute('src'));
})()`;

const LOGO_OVERRIDE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // A tiny red square as an "uploaded" logo, the same shape Settings saves.
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c0392b'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 36px sans-serif'; ctx.fillText('L', 18, 46);
  const dataUrl = canvas.toDataURL('image/png');
  updateLogoDisplay(dataUrl);
  await sleep(300);
  const withLogo = [...document.querySelectorAll('#sidebar-logo img')].map(img => img.getAttribute('src').slice(0, 30));
  return withLogo;
})()`;

const LOGO_RESTORE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  updateLogoDisplay(null);
  await sleep(300);
  return [...document.querySelectorAll('#sidebar-logo img')].map(img => img.getAttribute('src'));
})()`;

const LOGIN = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const dash = document.getElementById('dashboard');
  if (dash) dash.style.display = 'none';
  const login = document.getElementById('login-screen');
  if (login) login.style.display = 'flex';
  const btn = document.getElementById('sidebar-toggle-btn');
  await sleep(300);
  return true;
})()`;

const FAVICON = `(() => {
  const icon = document.querySelector('link[rel="icon"]');
  const touch = document.querySelector('link[rel="apple-touch-icon"]');
  return {
    icon: icon ? icon.getAttribute('href') : null,
    touch: touch ? touch.getAttribute('href') : null,
    loaded: [...document.querySelectorAll('#sidebar-logo img')].every(img => img.complete && img.naturalWidth > 0),
  };
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-step7-'));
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
    const shot = async (file) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log('wrote', file);
    };

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) throw new Error('app did not load');
    const favicon = await evaluate(FAVICON);
    console.log('favicon:', JSON.stringify(favicon));
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await waitFor("typeof switchTab === 'function' && typeof renderComboComponentsTable === 'function'");

    // Reports with both tables.
    const reports = await evaluate(REPORTS);
    console.log('reports:', JSON.stringify(reports));
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    await shot(`${OUT}/reports_combo_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(800);
    // Put the Combo Components card at the top of the narrow screen. A late
    // chart render can scroll the page back, so the check is repeated.
    for (let i = 0; i < 40; i++) {
      const inPlace = await evaluate(`(() => {
        const card = document.getElementById('combo-components-card');
        if (!card) return false;
        const r = card.getBoundingClientRect();
        if (r.top < 0 || r.top > 40) card.scrollIntoView({ block: 'start' });
        const after = card.getBoundingClientRect();
        return after.top >= 0 && after.top <= 40 && after.bottom > 200;
      })()`);
      if (inPlace) break;
      await sleep(300);
    }
    await sleep(1200);
    await shot(`${OUT}/reports_combo_360.png`);

    // The collapsed rail with the square symbol.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    console.log('rail:', JSON.stringify(await evaluate(RAIL)));
    await shot(`${OUT}/rail_logo_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
    await sleep(600);
    // On a phone the sidebar is a slide-in drawer, so open it to show the brand.
    await evaluate(`(() => {
      const s = document.getElementById('main-sidebar');
      if (s) s.classList.add('mobile-open');
      return true;
    })()`);
    await sleep(500);
    await shot(`${OUT}/rail_logo_360.png`);
    await evaluate(`(() => {
      const s = document.getElementById('main-sidebar');
      if (s) s.classList.remove('mobile-open');
      return true;
    })()`);
    await sleep(300);

    // Settings logo path: an upload replaces the symbol, removing it brings the
    // symbol back.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    console.log('uploaded:', JSON.stringify(await evaluate(LOGO_OVERRIDE)));
    await shot(`${OUT}/rail_logo_uploaded_1440.png`);
    console.log('restored:', JSON.stringify(await evaluate(LOGO_RESTORE)));

    // Login screen logo.
    await evaluate(LOGIN);
    await sleep(400);
    await shot(`${OUT}/login_logo_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
    await sleep(400);
    await shot(`${OUT}/login_logo_360.png`);

    // The favicon file the page links to.
    await send('Emulation.setDeviceMetricsOverride', { width: 512, height: 512, deviceScaleFactor: 1, mobile: false });
    const href = (favicon && favicon.icon) || '/static/restaurant-pos-square-symbol.png';
    await send('Page.navigate', { url: APP_URL + href });
    await sleep(1200);
    await shot(`${OUT}/favicon_512.png`);
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
