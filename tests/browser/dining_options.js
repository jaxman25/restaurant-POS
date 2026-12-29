#!/usr/bin/env node
/**
 * Dining option checkout check.
 *
 * Drives the real Select Dining Option modal for Takeout, Delivery and Dine In
 * with a Cash sale of four Ugali (KSh 200.00 total, VAT-inclusive). The order
 * POST is mocked so the check does not write sales rows; Dine In still uses
 * the real table reserve API so the reservation flow is exercised and cleaned
 * up at the end.
 *
 * Checks:
 *   - the Select Dining Option summary shows Subtotal 200.00, Tax 27.59 and
 *     Total 200.00 (menu prices are VAT-inclusive)
 *   - Takeout and Delivery post without a table and send table_number
 *     "Takeout" / "Delivery"
 *   - Dine In reserves a table, blocks a second reservation of that table and
 *     posts the table_id and reservation_id
 *   - every receipt has the real order number, total 200, tendered 500 and
 *     change 300
 *
 * Run with the app running:
 *     node tests/browser/dining_options.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH,
 * LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9351;
const ITEM_PRICE = 50;
const ITEMS = 4;
const TOTAL = ITEM_PRICE * ITEMS;
const TENDERED = 500;
const CHANGE = TENDERED - TOTAL;
// A two-size cart: one item sold as 1/4 kg and 1 kg in the same sale.
const VARIANT_SMALL = 100;
const VARIANT_LARGE = 150;
const VARIANT_TOTAL = VARIANT_SMALL + VARIANT_LARGE;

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-dining-'));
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
      if (exceptionDetails) {
        const why = exceptionDetails.exception?.description || exceptionDetails.text || 'unknown error';
        throw new Error(`evaluate failed: ${why} (expression: ${String(expression).slice(0, 120)})`);
      }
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
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      // Wait for a condition rather than a fixed delay: under load the next
      // screen or the receipt can take longer than a few hundred ms.
      const waitFor = async (isReady, timeoutMs = 15000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          try { if (isReady()) return true; } catch { /* not ready yet */ }
          await sleep(100);
        }
        return false;
      };
      const out = { summary: {}, scenarios: [], cleanup: {} };
      const origFetch = window.fetch;
      const origOpen = window.open;
      const origNotify = window.showNotification;
      const origAddKitchen = window.addOrderToKitchen;
      const origRefresh = window.refreshData;
      let capture = null;
      let currentOrderNumber = 4301;

      window.showNotification = (msg, type) => {
        if (capture) capture.notifications.push({ msg, type });
      };
      window.addOrderToKitchen = () => {};
      window.refreshData = async () => {};
      window.open = () => {
        const doc = { html: '', write(part) { this.html += part; }, close() {} };
        if (capture) capture.receiptDoc = doc;
        return { document: doc };
      };
      window.fetch = (url, options) => {
        if (String(url).endsWith('/api/orders') && options && options.method === 'POST') {
          if (capture) capture.body = JSON.parse(options.body);
          return Promise.resolve(new Response(
            JSON.stringify({ success: true, order_id: currentOrderNumber }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ));
        }
        return origFetch(url, options);
      };

      const variantCart = () => [
        { id: 63, name: 'Nyama Choma', price: ${VARIANT_SMALL}, category: 'main', variant_id: 601, variant_name: '1/4 kg' },
        { id: 63, name: 'Nyama Choma', price: ${VARIANT_LARGE}, category: 'main', variant_id: 602, variant_name: '1 kg' },
      ];

      const resetSale = (lines) => {
        cart = lines
          ? lines()
          : Array.from({ length: ${ITEMS} }, () => ({ id: 62, name: 'Ugali', price: ${ITEM_PRICE}, category: 'main' }));
        currentPaymentMethod = 'cash';
        tipAmount = 0;
        selectedCustomer = null;
        pointsRedeemed = 0;
        pointsUsed = 0;
        window.pendingReservation = null;
        const tendered = document.getElementById('amount-tendered');
        if (tendered) tendered.value = '';
        const tax = document.getElementById('tax-rate-display');
        if (tax) tax.textContent = '16.0';
      };

      const runScenario = async (type, lines, label) => {
        currentOrderNumber += 1;
        const orderNumber = currentOrderNumber;
        capture = { notifications: [], receipt: '', receiptDoc: null, body: null };
        // A labelled scenario still drives a real dining option (Takeout here).
        const scenario = { type: label || type, flow: type, orderNumber };
        resetSale(lines);

        processPayment();
        await waitFor(() => {
          const total = document.getElementById('preview-total');
          return !!(total && String(total.textContent).trim());
        });
        if (type === 'dine-in') {
          selectOrderType('dine-in');
          const sec = document.getElementById('table-selection-section');
          const sectionOption = [...sec.options].find(o => o.value);
          if (sectionOption) {
            sec.value = sectionOption.value;
            await loadTablesForSelection();
            await waitFor(() => !!document.querySelector('.table-select-card[data-table-id="1"]'), 5000);
            const card = document.querySelector('.table-select-card[data-table-id="1"]');
            if (card) card.click();
            else { selectedTableId = 1; selectedTableNumber = '001'; }
          } else {
            selectedTableId = 1;
            selectedTableNumber = '001';
          }
        } else {
          selectOrderType(type);
        }

        await confirmTableSelection();
        await waitFor(() => {
          const modal = document.getElementById('payment-modal');
          return !!(modal && getComputedStyle(modal).display !== 'none');
        });
        scenario.paymentModalOpen = getComputedStyle(document.getElementById('payment-modal')).display;

        if (type === 'dine-in' && window.pendingReservation) {
          const reservationId = window.pendingReservation.reservation_id;
          const second = await origFetch('/api/restaurant-tables/1/reserve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ order_session_id: 'second-till-dining-options-test' }),
          });
          const secondData = await second.json();
          scenario.secondReserveSuccess = !!secondData.success;
          scenario.secondReserveError = secondData.error || '';
          scenario.reservationId = reservationId;
        }

        const tendered = document.getElementById('amount-tendered');
        if (!tendered) throw new Error('amount-tendered is missing');
        tendered.value = '${TENDERED}';
        const submitBtn = document.getElementById('submit-payment-btn');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = 'Complete Payment';
          submitBtn.click();
        }
        // Receipt printing is async (restaurant info lookup) and the print
        // window is filled in more than one step, so wait until the numbers
        // this check reads are actually on the receipt, not for a fixed delay.
        const receiptNumbersShown = () => {
          const html = capture.receiptDoc ? capture.receiptDoc.html : '';
          if (!html) return false;
          // Only the presence of the values matters here; the exact numbers are
          // asserted below, so a wrong value still fails the check.
          const valueShown = label => {
            const at = html.indexOf(label);
            if (at < 0) return false;
            return /[0-9]/.test(html.slice(at + label.length, at + label.length + 80));
          };
          return valueShown('Order Number:</strong>')
            && valueShown('Total:</span>')
            && valueShown('Amount Tendered:</strong>')
            && valueShown('Change Due:</strong>');
        };
        const receiptComplete = await waitFor(
          () => !!capture.body && receiptNumbersShown(),
          20000,
        );
        if (!receiptComplete) scenario.receiptWaitExpired = true;
        scenario.body = capture.body;
        scenario.receipt = capture.receiptDoc ? capture.receiptDoc.html : '';
        scenario.notifications = capture.notifications;
        out.scenarios.push(scenario);
      };

      try {
        resetSale();
        processPayment();
        await waitFor(() => {
          const total = document.getElementById('preview-total');
          return !!(total && String(total.textContent).trim());
        });
        const previewSub = document.getElementById('preview-subtotal');
        const previewTax = document.getElementById('preview-tax');
        const previewTotal = document.getElementById('preview-total');
        out.summary = {
          subtotal: previewSub ? previewSub.textContent : '',
          tax: previewTax ? previewTax.textContent : '',
          total: previewTotal ? previewTotal.textContent : '',
        };
        document.getElementById('table-selection-modal').style.display = 'none';
        if (typeof ModalManager !== 'undefined') ModalManager.close('table-selection-modal');

        // The same Takeout path, now with two sizes of one dish in the cart.
        await runScenario('takeout', variantCart, 'variants');
        await runScenario('takeout');
        await runScenario('delivery');
        await runScenario('dine-in');
        await sleep(200);
      } finally {
        // Release any reservation left behind because the order POST was mocked.
        const dine = out.scenarios.find(s => s.type === 'dine-in');
        if (dine && dine.reservationId) {
          try {
            await origFetch('/api/restaurant-tables/reservation/release', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ table_id: 1, reservation_id: dine.reservationId }),
            });
          } catch {}
        }
        try {
          const res = await origFetch('/api/restaurant-tables/status', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ table_id: 1, status: 'available' }),
          });
          out.cleanup.tableReset = res.ok;
        } catch {}
        window.fetch = origFetch;
        window.open = origOpen;
        window.showNotification = origNotify;
        if (origAddKitchen) window.addOrderToKitchen = origAddKitchen;
        if (origRefresh) window.refreshData = origRefresh;
      }

      return out;
    })()`);

    const failures = [];
    const { summary, scenarios } = result;

    if (numberFrom(summary.subtotal) !== TOTAL) {
      failures.push(`summary subtotal is "${summary.subtotal}", expected ${TOTAL.toFixed(2)}`);
    }
    if (Math.abs(numberFrom(summary.tax) - 27.59) > 0.001) {
      failures.push(`summary tax is "${summary.tax}", expected 27.59 (VAT inside the price)`);
    }
    if (numberFrom(summary.total) !== TOTAL) {
      failures.push(`summary total is "${summary.total}", expected ${TOTAL.toFixed(2)}`);
    }

    for (const type of ['takeout', 'delivery', 'dine-in', 'variants']) {
      const s = scenarios.find(x => x.type === type);
      if (!s) {
        failures.push(`${type}: scenario did not run`);
        continue;
      }
      const body = s.body;
      if (!body) {
        failures.push(`${type}: no order POST was sent`);
        continue;
      }
      const expectedTotal = type === 'variants' ? VARIANT_TOTAL : TOTAL;
      const expectedChange = TENDERED - expectedTotal;
      if (body.total !== expectedTotal) {
        failures.push(`${type}: sent total is ${body.total}, expected ${expectedTotal}`);
      }
      if (body.change !== expectedChange) {
        failures.push(`${type}: sent change is ${body.change}, expected ${expectedChange}`);
      }
      if (type === 'variants') {
        const lines = body.items || [];
        if (lines.length !== 2) {
          failures.push('variants: sent ' + lines.length + ' lines, expected 2');
        } else if (!lines[0].variant_id || !lines[1].variant_id || lines[0].variant_id === lines[1].variant_id) {
          failures.push('variants: the two lines do not carry two distinct variant_id values');
        } else if (lines[0].variant_name !== '1/4 kg' || lines[1].variant_name !== '1 kg') {
          failures.push('variants: the lines are missing variant_name');
        }
        if (body.table_number !== 'Takeout') {
          failures.push(`variants: table_number is "${body.table_number}", expected "Takeout"`);
        }
      }

      if (type === 'takeout' || type === 'delivery') {
        const label = type === 'takeout' ? 'Takeout' : 'Delivery';
        if (body.table_number !== label) {
          failures.push(`${type}: table_number is "${body.table_number}", expected "${label}"`);
        }
        if (body.table_id !== null && body.table_id !== undefined) {
          failures.push(`${type}: table_id is ${JSON.stringify(body.table_id)}, expected null`);
        }
        if (body.reservation_id) {
          failures.push(`${type}: reservation_id should be empty`);
        }
      } else if (type === 'dine-in') {
        if (body.table_id !== 1) {
          failures.push(`dine-in: table_id is ${JSON.stringify(body.table_id)}, expected 1`);
        }
        if (!body.reservation_id) {
          failures.push('dine-in: reservation_id is missing');
        }
        if (s.secondReserveSuccess !== false) {
          failures.push(`dine-in: a second reservation of the same table was not blocked (${s.secondReserveSuccess})`);
        }
      }

      if (s.receiptWaitExpired) {
        failures.push(`${type}: the receipt never showed an order number, total, tendered and change within 20s`);
      }
      const html = s.receipt || '';
      const orderMatch = html.match(/Order Number:<\/strong>\s*([^<]+)/);
      const totalMatch = html.match(/Total:<\/span>\s*<span>([^<]+)/);
      const tenderedMatch = html.match(/Amount Tendered:<\/strong>\s*([^<]+)/);
      const changeMatch = html.match(/Change Due:<\/strong>\s*([^<]+)/);
      const receiptOrder = orderMatch ? orderMatch[1].trim() : '';
      const receiptTotal = numberFrom(totalMatch && totalMatch[1]);
      const receiptTendered = numberFrom(tenderedMatch && tenderedMatch[1]);
      const receiptChange = numberFrom(changeMatch && changeMatch[1]);

      if (receiptOrder !== String(s.orderNumber)) {
        failures.push(`${type}: receipt order number is "${receiptOrder}", expected ${s.orderNumber}`);
      }
      if (receiptTotal !== expectedTotal) {
        failures.push(`${type}: receipt total is ${receiptTotal}, expected ${expectedTotal}`);
      }
      if (receiptTendered !== TENDERED) {
        failures.push(`${type}: receipt tendered is ${receiptTendered}, expected ${TENDERED}`);
      }
      if (receiptChange !== expectedChange) {
        failures.push(`${type}: receipt change is ${receiptChange}, expected ${expectedChange}`);
      }
      if (type === 'variants') {
        const receiptText = String(html).replace(/&#x2F;/g, '/');
        if (!/Nyama Choma \u2014 1\/4 kg/.test(receiptText) || !/Nyama Choma \u2014 1 kg/.test(receiptText)) {
          failures.push('variants: the receipt is missing a size label');
        }
      }
      if (receiptTendered - receiptChange !== receiptTotal) {
        failures.push(`${type}: tendered - change != total`);
      }
      if (type === 'takeout' && !/TAKEOUT|Takeout/.test(html)) {
        failures.push('takeout: receipt does not show Takeout');
      }
      if (type === 'delivery' && !/DELIVERY|Delivery/.test(html)) {
        failures.push('delivery: receipt does not show Delivery');
      }
      const toast = s.notifications.find(n => n.type === 'success' && /Payment successful/.test(n.msg));
      if (!toast || !toast.msg.includes(`Order #${s.orderNumber}`)) {
        failures.push(`${type}: success toast is missing the real order number`);
      }
    }

    if (failures.length) {
      console.error('Dining options checkout check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log(`OK: summary total ${summary.total}; Takeout, Delivery and Dine In cash sales completed with receipt total ${TOTAL}, tendered ${TENDERED}, change ${CHANGE}.`);
    }
  } catch (err) {
    console.error('Dining options checkout check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
