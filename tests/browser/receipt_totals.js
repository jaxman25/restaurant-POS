#!/usr/bin/env node
/**
 * Receipt totals and order number check.
 *
 * Runs a Cash sale for one item priced KSh 50.00 (VAT-inclusive) through the
 * real completePayment path, with /api/orders mocked to return a known order
 * number. It captures the receipt HTML and checks that:
 *   - the receipt shows the real order number returned by the server
 *   - the printed receipt total, the amount sent to the order API, the toast
 *     amount and tendered - change all agree (KSh 50.00 here)
 *   - the station label under an item name: shown when the branch setting is
 *     on and the line has a station, absent when it is off or has no station
 *
 * Needs the app running; it launches its own headless Chrome:
 *
 *     python run.py
 *     node tests/browser/receipt_totals.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH,
 * LOGIN_PIN (default 11111111, the development admin PIN).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9348;
const ORDER_NUMBER = 4242;
const ITEM_PRICE = 50;
const TENDERED = 100;
const VARIANT_PRICES = [200, 700];
const VARIANT_TOTAL = VARIANT_PRICES[0] + VARIANT_PRICES[1];
const VARIANT_TENDERED = 1000;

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
    console.error('Could not find Chrome. Set CHROME_PATH to the browser binary.');
    process.exit(2);
  }
  return found;
}

async function waitForCdp() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('Chrome DevTools endpoint never came up');
}

const numberFrom = text => {
  const match = String(text || '').match(/([0-9]+(?:\.[0-9]+)?)/);
  return match ? Number(match[1]) : NaN;
};

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-receipt-'));
  const chrome = spawn(findChrome(), [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    await waitForCdp();
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(APP_URL + '/')}`, { method: 'PUT' })).json();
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
    await send('Page.navigate', { url: APP_URL + '/' });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value;
    };

    // Wait for the login keypad and the script that drives it, not for a fixed
    // delay: under load the page can take much longer than six seconds.
    const keypadReady = await (async () => {
      const deadline = Date.now() + 90000;
      while (Date.now() < deadline) {
        try {
          if (await evaluate("(() => { const keys = document.querySelectorAll('.pin-btn'); const screen = document.getElementById('login-screen'); return document.readyState === 'complete' && keys.length >= 10 && !!document.querySelector('.login-btn') && typeof addPin === 'function' && typeof login === 'function' && !!screen && getComputedStyle(screen).display !== 'none'; })()")) return true;
        } catch { /* the page is still loading */ }
        await sleep(250);
      }
      return false;
    })();
    if (!keypadReady) {
      console.error('The login keypad never appeared, so the check cannot sign in.');
      process.exitCode = 2;
      return;
    }

    // Wait for the app scripts and login screen before tapping the keypad.
    let ready = false;
    for (let i = 0; i < 180; i++) {
      try {
        ready = await evaluate("document.readyState === 'complete' && typeof login === 'function' && typeof currentUser !== 'undefined' && !!document.querySelector('.login-btn') && document.getElementById('login-screen')?.style.display === 'flex'");
        if (ready) break;
      } catch { /* page still navigating */ }
      await sleep(250);
    }
    if (!ready) {
      console.error('The login screen never became ready, so the check cannot sign in.');
      process.exitCode = 2;
      return;
    }

    // Log in through the PIN keypad.
    const tapped = await evaluate(`(() => {
      const digits = ${JSON.stringify(PIN)}.split('');
      const keys = digits.map(d => document.querySelector('.pin-btn[aria-label="' + d + '"]'));
      const loginBtn = document.querySelector('.login-btn');
      if (keys.some(k => !k) || !loginBtn) return false;
      keys.forEach(k => k.click());
      loginBtn.click();
      return true;
    })()`);
    if (!tapped) {
      console.error('The login keypad is not on the page, so the check cannot sign in.');
      process.exitCode = 2;
      return;
    }
    let booted = false;
    for (let i = 0; i < 360; i++) {
      await sleep(250);
      booted = await evaluate(`(() => {
        const dash = document.getElementById('dashboard');
        const signedIn = typeof currentUser !== 'undefined' && !!currentUser;
        return !!(signedIn && dash && getComputedStyle(dash).display !== 'none');
      })()`);
      if (booted) break;
    }
    if (!booted) {
      const error = await evaluate("document.getElementById('login-error')?.textContent || ''");
      console.error(`Signing in with LOGIN_PIN=${PIN} did not open the dashboard (${error || 'no error shown'}).`);
      process.exitCode = 2;
      return;
    }

    const result = await evaluate(`(async () => {
      const notifications = [];
      const opened = [];
      const origFetch = window.fetch;
      const origOpen = window.open;
      const origNotify = window.showNotification;
      const origAddKitchen = window.addOrderToKitchen;
      const origRefresh = window.refreshData;
      const requestBodies = [];

      window.showNotification = (msg, type) => { notifications.push({ msg, type }); };
      window.addOrderToKitchen = () => {};
      window.refreshData = async () => {};
      window.open = () => {
        const doc = {
          html: '',
          write(part) { this.html += part; },
          close() {},
        };
        opened.push(doc);
        return { document: doc };
      };
      // The receipt station case flips this branch setting on and off.
      let stationSettingOn = false;
      window.fetch = (url, options) => {
        if (String(url).endsWith('/api/orders') && options && options.method === 'POST') {
          requestBodies.push(JSON.parse(options.body));
          return Promise.resolve(new Response(
            JSON.stringify({ success: true, order_id: ${ORDER_NUMBER} }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ));
        }
        if (String(url).includes('/api/restaurant/info') &&
            (!options || !options.method || options.method === 'GET')) {
          return Promise.resolve(new Response(JSON.stringify({
            name: 'Sunset Eats',
            receipt_footer: 'Thank you for dining with us!',
            tax_rate: 16,
            show_station_on_receipt: stationSettingOn,
          }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
        return origFetch(url, options);
      };

      try {
        cart = [{ id: 62, name: 'Ugali', price: ${ITEM_PRICE}, category: 'main' }];
        currentPaymentMethod = 'cash';
        tipAmount = 0;
        selectedCustomer = null;
        pointsRedeemed = 0;
        pointsUsed = 0;

        const tableSelect = document.getElementById('table-select');
        if (!tableSelect) throw new Error('table-select is missing');
        tableSelect.innerHTML = '<option value="takeout">Takeout</option>';
        tableSelect.value = 'takeout';

        const tendered = document.getElementById('amount-tendered');
        if (!tendered) throw new Error('amount-tendered is missing');
        tendered.value = '${TENDERED}';

        const tax = document.getElementById('tax-rate-display');
        if (tax) tax.textContent = '16.0';

        const submitBtn = document.getElementById('submit-payment-btn');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = 'Complete Payment';
        }

        await completePayment();
        // The receipt opens from a short timeout; wait for it instead of a fixed sleep.
        const receiptDeadline = Date.now() + 3000;
        while (!opened.length && Date.now() < receiptDeadline) {
          await new Promise(r => setTimeout(r, 100));
        }
        await new Promise(r => setTimeout(r, 100));

        // Second sale: two sizes of one dish must print as two receipt lines.
        cart = [
          { id: 63, name: 'Nyama Choma', price: 200, category: 'main', variant_id: 601, variant_name: '1/4 kg' },
          { id: 63, name: 'Nyama Choma', price: 700, category: 'main', variant_id: 602, variant_name: '1 kg' },
        ];
        tendered.value = '${VARIANT_TENDERED}';
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = 'Complete Payment';
        }
        await completePayment();
        const secondDeadline = Date.now() + 3000;
        while (opened.length < 2 && Date.now() < secondDeadline) {
          await new Promise(r => setTimeout(r, 100));
        }
        await new Promise(r => setTimeout(r, 100));

        // Three more sales for the station label: setting on with a station,
        // setting off with a station, and an old-style line with no station.
        const saleWithStation = async (settingOn, stationName) => {
          stationSettingOn = settingOn;
          const before = opened.length;
          const line = { id: 64, name: 'Chicken', price: 100, category: 'Mains' };
          if (stationName) {
            line.station_code = 'GRILL';
            line.station_name = stationName;
          }
          cart = [line];
          tendered.value = '200';
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = 'Complete Payment';
          }
          await completePayment();
          const deadline = Date.now() + 3000;
          while (opened.length === before && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 100));
          }
          await new Promise(r => setTimeout(r, 100));
          return opened[before] ? opened[before].html : '';
        };

        const stationOnHtml = await saleWithStation(true, 'Grill');
        const stationOffHtml = await saleWithStation(false, 'Grill');
        const oldLineHtml = await saleWithStation(true, '');
        return {
          notifications,
          requestBodies,
          receiptHtml: opened[0] ? opened[0].html : '',
          variantReceiptHtml: opened[1] ? opened[1].html : '',
          stationOnHtml,
          stationOffHtml,
          oldLineHtml,
        };
      } finally {
        window.fetch = origFetch;
        window.open = origOpen;
        window.showNotification = origNotify;
        if (origAddKitchen) window.addOrderToKitchen = origAddKitchen;
        if (origRefresh) window.refreshData = origRefresh;
      }
    })()`);

    const html = result.receiptHtml;
    const requestBody = (result.requestBodies || [])[0];
    const variantHtml = result.variantReceiptHtml || '';
    const failures = [];

    if (!html) failures.push('no receipt HTML was written');
    if (!requestBody) failures.push('no order request was sent');

    const orderMatch = html.match(/Order Number:<\/strong>\s*([^<]+)/);
    const totalMatch = html.match(/Total:<\/span>\s*<span>([^<]+)/);
    const tenderedMatch = html.match(/Amount Tendered:<\/strong>\s*([^<]+)/);
    const changeMatch = html.match(/Change Due:<\/strong>\s*([^<]+)/);

    const receiptOrder = orderMatch ? orderMatch[1].trim() : '';
    const receiptTotal = numberFrom(totalMatch && totalMatch[1]);
    const receiptTendered = numberFrom(tenderedMatch && tenderedMatch[1]);
    const receiptChange = numberFrom(changeMatch && changeMatch[1]);

    if (receiptOrder !== String(ORDER_NUMBER)) {
      failures.push(`receipt order number is "${receiptOrder}", expected ${ORDER_NUMBER}`);
    }
    if (html.includes('Order Number undefined') || !html.includes(`Order Number ${ORDER_NUMBER}`)) {
      failures.push('print window title does not use the real order number');
    }
    if (!Number.isFinite(receiptTotal) || receiptTotal !== ITEM_PRICE) {
      failures.push(`receipt total is ${receiptTotal}, expected ${ITEM_PRICE}`);
    }
    if (!Number.isFinite(receiptTendered) || receiptTendered !== TENDERED) {
      failures.push(`receipt tendered is ${receiptTendered}, expected ${TENDERED}`);
    }
    if (!Number.isFinite(receiptChange) || receiptChange !== TENDERED - ITEM_PRICE) {
      failures.push(`receipt change is ${receiptChange}, expected ${TENDERED - ITEM_PRICE}`);
    }
    if (!requestBody || requestBody.total !== ITEM_PRICE) {
      failures.push(`charged total sent is ${requestBody && requestBody.total}, expected ${ITEM_PRICE}`);
    }
    if (!requestBody || requestBody.change !== TENDERED - ITEM_PRICE) {
      failures.push(`sent change is ${requestBody && requestBody.change}, expected ${TENDERED - ITEM_PRICE}`);
    }
    const toast = result.notifications.find(n => n.type === 'success' && /Payment successful/.test(n.msg));
    if (!toast) {
      failures.push('no success toast was shown');
    } else {
      if (!toast.msg.includes(`Order #${ORDER_NUMBER}`)) {
        failures.push(`toast does not show the real order number: ${toast.msg}`);
      }
      if (!toast.msg.includes(`${ITEM_PRICE}.00 paid`)) {
        failures.push(`toast amount does not match the receipt total: ${toast.msg}`);
      }
    }
    if (Number.isFinite(receiptTendered) && Number.isFinite(receiptChange) &&
        receiptTendered - receiptChange !== receiptTotal) {
      failures.push(`tendered (${receiptTendered}) - change (${receiptChange}) != total (${receiptTotal})`);
    }

    // Two sizes of one dish: two labelled lines, one total.
    const variantText = variantHtml.replace(/&#x2F;/g, '/');
    if (!variantHtml) {
      failures.push('the two-size sale printed no receipt');
    } else {
      if (!/Nyama Choma \u2014 1\/4 kg/.test(variantText)) failures.push('the two-size receipt is missing the 1/4 kg line');
      if (!/Nyama Choma \u2014 1 kg/.test(variantText)) failures.push('the two-size receipt is missing the 1 kg line');
      if ((variantText.match(/Nyama Choma/g) || []).length !== 2) {
        failures.push('the two sizes were merged into one receipt line');
      }
      const variantTotalMatch = variantHtml.match(/Total:<\/span>\s*<span>([^<]+)/);
      const variantTotal = numberFrom(variantTotalMatch && variantTotalMatch[1]);
      if (variantTotal !== VARIANT_TOTAL) {
        failures.push(`the two-size receipt total is ${variantTotal}, expected ${VARIANT_TOTAL}`);
      }
      const variantBody = (result.requestBodies || [])[1];
      if (!variantBody || variantBody.total !== VARIANT_TOTAL) {
        failures.push(`the two-size order sent total ${variantBody && variantBody.total}, expected ${VARIANT_TOTAL}`);
      }
      if (!variantBody || variantBody.change !== VARIANT_TENDERED - VARIANT_TOTAL) {
        failures.push(`the two-size order sent change ${variantBody && variantBody.change}, expected ${VARIANT_TENDERED - VARIANT_TOTAL}`);
      }
    }

    // Station on the receipt: the branch setting controls one muted label under
    // the item name. Off, or a line with no station, prints exactly as before.
    const stationOn = result.stationOnHtml || '';
    const stationOff = result.stationOffHtml || '';
    const oldLine = result.oldLineHtml || '';
    if (!stationOn) {
      failures.push('the station-on sale printed no receipt');
    } else if (!/Station: Grill/.test(stationOn)) {
      failures.push('the station-on receipt is missing the Grill label');
    }
    if (!stationOff) {
      failures.push('the station-off sale printed no receipt');
    } else if (/Station:/.test(stationOff)) {
      failures.push('the station-off receipt still shows a station label');
    }
    if (!oldLine) {
      failures.push('the no-station sale printed no receipt');
    } else if (/Station:/.test(oldLine)) {
      failures.push('a line with no station gained a station label');
    }

    if (failures.length) {
      console.error('Receipt totals check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log(`OK: receipt shows Order ${receiptOrder}, total ${receiptTotal}, tendered ${receiptTendered}, change ${receiptChange}.`);
    }
  } catch (err) {
    console.error('Receipt totals check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
