#!/usr/bin/env node
/**
 * Kitchen Display print check.
 *
 * Renders a kitchen card with items stored as a JSON string, clicks its Print
 * button, and checks that a kitchen ticket preview is written with the order
 * number, items and quantity, Takeout label, server and time. No error toast
 * should appear. Also checks the direct call with stringified items.
 *
 * Needs the app running:
 *     node tests/browser/kitchen_print.js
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
const PORT = 9353;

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

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-kitchen-print-'));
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
    const exceptions = [];
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { resolve, reject } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        exceptions.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'exception');
      }
    };
    await new Promise(r => { ws.onopen = r; });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: APP_URL + '/' });
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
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
      console.error(`Signing in with LOGIN_PIN=${PIN} did not open the dashboard.`);
      process.exitCode = 2;
      return;
    }

    const result = await evaluate(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const notifications = [];
      const opened = [];
      const origOpen = window.open;
      const origNotify = window.showNotification;
      const origKitchen = kitchenOrders;

      window.showNotification = (msg, type) => { notifications.push({ msg, type }); };
      window.open = () => {
        const doc = { html: '', write(part) { this.html += part; }, close() {} };
        opened.push(doc);
        return { document: doc };
      };

      try {
        kitchenOrders = [{
          id: 1138,
          order_number: 2137,
          table_number: 'Takeout',
          status: 'ready',
          items: JSON.stringify([{ name: 'Soda', quantity: 1 }]),
          time: '08:16 AM',
          created_by: 'John Bundi',
        }];
        renderKitchenOrders();
        const card = document.querySelector('.kitchen-order-card');
        const printBtn = card ? card.querySelector('.kitchen-order-actions .btn-info') : null;
        if (!printBtn) throw new Error('kitchen print button not found');
        // Wait for the finished document, not a fixed delay: a slow run draws
        // the ticket after the sleep.
        const waitOpened = async (count) => {
          const deadline = Date.now() + 8000;
          while (Date.now() < deadline) {
            const doc = opened[count - 1];
            if (opened.length >= count && doc && doc.html && /<\\/html>/i.test(doc.html)) return;
            await sleep(50);
          }
        };
        printBtn.click();
        await waitOpened(1);
        const cardTicket = opened[0] ? opened[0].html : '';

        await printKitchenTicket({
          id: 999,
          table: 'takeout',
          items: JSON.stringify([{ name: 'Ugali', quantity: 2 }]),
          staff: 'Test Server',
          time: '09:30 AM',
        });
        await waitOpened(2);
        const directTicket = opened[1] ? opened[1].html : '';

        // Two sizes of one dish must be two ticket lines, not one 2x line.
        await printKitchenTicket({
          id: 998,
          table: 'Table 4',
          items: JSON.stringify([
            { name: 'Ugali', variant_name: '1/4 kg', quantity: 1 },
            { name: 'Ugali', variant_name: '1 kg', quantity: 1 },
          ]),
          staff: 'Test Server',
          time: '10:00 AM',
        });
        await waitOpened(3);
        const variantTicket = opened[2] ? opened[2].html : '';
        return { notifications, cardTicket, directTicket, variantTicket };
      } finally {
        kitchenOrders = origKitchen;
        window.open = origOpen;
        window.showNotification = origNotify;
      }
    })()`);

    const failures = [];
    const { cardTicket, directTicket, variantTicket, notifications } = result;
    const errorToasts = notifications.filter(n => n.type === 'error');
    if (errorToasts.length) {
      failures.push('error toast shown: ' + errorToasts.map(n => n.msg).join(' | '));
    }
    if (!cardTicket) {
      failures.push('clicking Print did not open a kitchen ticket preview');
    } else {
      if (!/KITCHEN TICKET/.test(cardTicket)) failures.push('card ticket is missing the KITCHEN TICKET heading');
      if (!/Order #:<\/strong>\s*2137/.test(cardTicket)) failures.push('card ticket is missing Order # 2137');
      if (!/TAKEOUT/.test(cardTicket)) failures.push('card ticket is missing TAKEOUT');
      if (!/1x Soda/.test(cardTicket)) failures.push('card ticket is missing 1x Soda');
      if (!/Server:<\/strong>\s*John Bundi/.test(cardTicket)) failures.push('card ticket is missing the server');
      if (!/Time:<\/strong>\s*08:16 AM/.test(cardTicket)) failures.push('card ticket is missing the order time');
    }
    if (!directTicket) {
      failures.push('direct printKitchenTicket call with stringified items did not open a preview');
    } else {
      if (!/2x Ugali/.test(directTicket)) failures.push('direct ticket kept the wrong quantity (expected 2x Ugali)');
      if (!/TAKEOUT/.test(directTicket)) failures.push('direct ticket is missing TAKEOUT');
      if (!/Test Server/.test(directTicket)) failures.push('direct ticket is missing the server');
    }
    const variantText = String(variantTicket || '').replace(/&#x2F;/g, '/');
    if (!variantTicket) {
      failures.push('the two-size ticket did not open a preview');
    } else {
      if (!/1x Ugali \u2014 1\/4 kg/.test(variantText)) failures.push('the two-size ticket is missing the 1/4 kg line');
      if (!/1x Ugali \u2014 1 kg/.test(variantText)) failures.push('the two-size ticket is missing the 1 kg line');
      if ((variantText.match(/1x Ugali/g) || []).length !== 2) {
        failures.push('the two-size ticket did not print two separate lines');
      }
    }
    if (exceptions.length) {
      failures.push('page exceptions: ' + exceptions.join(' | '));
    }

    if (failures.length) {
      console.error('Kitchen print check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log('OK: kitchen card Print opens the ticket preview with order number, items, quantity, Takeout, server and time.');
    }
  } catch (err) {
    console.error('Kitchen print check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
