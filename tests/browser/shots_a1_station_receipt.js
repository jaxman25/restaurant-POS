#!/usr/bin/env node
/**
 * Screenshots for A1 (station names on the customer receipt):
 *
 *   - Restaurant Settings with the "Show kitchen station on receipt" checkbox
 *     at 1440 and 360
 *   - a receipt printed with the setting on (station label under the item name)
 *   - a receipt printed with the setting off (no label)
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_a1_station_receipt.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9395;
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

// Run one sale through completePayment with the receipt window captured.
const RECEIPTS = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const opened = [];
  const origFetch = window.fetch;
  const origOpen = window.open;
  const origNotify = window.showNotification;
  const origAddKitchen = window.addOrderToKitchen;
  const origRefresh = window.refreshData;
  let stationOn = true;

  window.showNotification = () => {};
  window.addOrderToKitchen = () => {};
  window.refreshData = async () => {};
  window.open = () => {
    const doc = { html: '', write(part) { this.html += part; }, close() {} };
    opened.push(doc);
    return { document: doc };
  };
  window.fetch = (url, options) => {
    if (String(url).endsWith('/api/orders') && options && options.method === 'POST') {
      return Promise.resolve(new Response(JSON.stringify({ success: true, order_id: 4242 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    if (String(url).includes('/api/restaurant/info') &&
        (!options || !options.method || options.method === 'GET')) {
      return Promise.resolve(new Response(JSON.stringify({
        name: 'Sunset Eats',
        address: '23 Sagana Karatina Road',
        city: 'Sagana',
        phone: '0746712306',
        tax_rate: 16,
        receipt_footer: 'Thank you for dining with us! Please come again.',
        show_station_on_receipt: stationOn,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return origFetch(url, options);
  };

  const tableSelect = document.getElementById('table-select');
  if (tableSelect) {
    tableSelect.innerHTML = '<option value="takeout">Takeout</option>';
    tableSelect.value = 'takeout';
  }
  const tendered = document.getElementById('amount-tendered');
  const submitBtn = document.getElementById('submit-payment-btn');
  const tax = document.getElementById('tax-rate-display');
  if (tax) tax.textContent = '16.0';

  const sale = async (on) => {
    stationOn = on;
    const before = opened.length;
    cart = [
      { id: 62, name: 'Nyama Choma', price: 800, category: 'Mains', station_code: 'GRILL', station_name: 'Grill' },
      { id: 61, name: 'Coke', price: 100, category: 'Drinks', station_code: 'DRINKS', station_name: 'Bar' },
    ];
    currentPaymentMethod = 'cash';
    tipAmount = 0;
    selectedCustomer = null;
    pointsRedeemed = 0;
    pointsUsed = 0;
    if (tendered) tendered.value = '1000';
    if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = 'Complete Payment'; }
    await completePayment();
    const deadline = Date.now() + 3000;
    while (opened.length === before && Date.now() < deadline) await sleep(100);
    await sleep(150);
    return opened[before] ? opened[before].html : '';
  };

  let withStation = '';
  let withoutStation = '';
  try {
    withStation = await sale(true);
    withoutStation = await sale(false);
  } finally {
    window.fetch = origFetch;
    window.open = origOpen;
    window.showNotification = origNotify;
    if (origAddKitchen) window.addOrderToKitchen = origAddKitchen;
    if (origRefresh) window.refreshData = origRefresh;
  }
  return { withStation, withoutStation };
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-a1-'));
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

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) throw new Error('app did not load');
    if (!(await waitFor("document.getElementById('login-screen') && getComputedStyle(document.getElementById('login-screen')).display !== 'none'"))) {
      throw new Error('the login screen never appeared');
    }
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await waitFor("typeof switchTab === 'function' && typeof openRestaurantSettings === 'function'");
    await sleep(800);

    // The settings checkbox. No save, so the real setting is untouched.
    await evaluate(`(async () => { switchTab('settings'); await openRestaurantSettings(); return true; })()`);
    await sleep(900);
    await evaluate(`(() => {
      const group = document.getElementById('settings-station-receipt-group');
      if (group) group.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/a1_settings_station_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await evaluate(`(() => {
      const group = document.getElementById('settings-station-receipt-group');
      if (group) group.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(400);
    await shot(`${OUT}/a1_settings_station_360.png`);
    await evaluate(`(async () => { closeRestaurantSettingsModal(); return true; })()`);

    // Two receipts: setting on, then off.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    const receipts = await evaluate(RECEIPTS);
    console.log('receipt on has station label:', /Station: Grill/.test(receipts.withStation || ''));
    console.log('receipt off has station label:', /Station:/.test(receipts.withoutStation || ''));

    const renderReceipt = async (html, file) => {
      await send('Page.navigate', { url: 'about:blank' });
      await sleep(400);
      // Force the light paper background so the shot shows the print colours.
      await evaluate(`(() => {
        document.open();
        document.write('<style>html, body { background: #ffffff !important; color-scheme: light; }</style>');
        document.write(${JSON.stringify(html)});
        document.close();
        return true;
      })()`);
      await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 760, deviceScaleFactor: 1, mobile: false });
      await sleep(500);
      await shot(file);
    };
    await renderReceipt(receipts.withStation, `${OUT}/a1_receipt_station_on.png`);
    await renderReceipt(receipts.withoutStation, `${OUT}/a1_receipt_station_off.png`);
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
