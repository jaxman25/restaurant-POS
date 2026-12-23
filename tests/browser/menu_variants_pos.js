#!/usr/bin/env node
/**
 * POS menu item sizes check (Step 4).
 *
 * Seeds one menu item with two sizes through the API, reloads the menu and
 * drives the real till flow:
 *   - the tile shows "From" and "2 sizes"
 *   - a tap opens the chooser, focus starts on the first size
 *   - one tap adds that size and closes the chooser
 *   - 1/4 kg and 1 kg become two cart lines with their own labels and prices
 *   - the posted order body carries two distinct variant_id values
 *   - the receipt and the kitchen ticket show both labels
 *   - the chooser and the two-line cart are captured at 1440 and 360 px
 *
 * Needs the app running:
 *     LOGIN_PIN=12345678 node tests/browser/menu_variants_pos.js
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
const PORT = 9381;
const SIZES = [1440, 360];
const SHOT_DIR = path.join(__dirname, '..', '..', 'screenshots');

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'menu-variants-pos-'));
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

    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };

    const waitFor = async (expression, timeoutMs = 45000, intervalMs = 250) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          if (await evaluate(expression)) return true;
        } catch { /* the page may still be navigating */ }
        await sleep(intervalMs);
      }
      return false;
    };

    const booted = await waitFor(
      "document.readyState === 'complete' && typeof renderMenu === 'function' && typeof cart !== 'undefined'",
      45000,
    );
    if (!booted) throw new Error('the app never finished loading');

    // Sign in with the keypad so the API calls carry a real session.
    const tapped = await evaluate(`(() => {
      const digits = ${JSON.stringify(String(PIN))}.split('');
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
    const signedIn = await waitFor(`(() => {
      const dash = document.getElementById('dashboard');
      return typeof currentUser !== 'undefined' && !!currentUser && dash && getComputedStyle(dash).display !== 'none';
    })()`, 30000);
    if (!signedIn) {
      console.error(`Signing in with LOGIN_PIN=${PIN} did not open the dashboard.`);
      process.exitCode = 2;
      return;
    }

    const failures = [];
    const itemName = 'Variant POS ' + Date.now().toString(36);

    // Seed one item with two sizes through the real API.
    const seeded = await evaluate(`(async () => {
      const response = await fetch('/api/menu-items', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ${JSON.stringify(itemName)},
          price: 1800,
          category: 'Mains',
          variants: [
            { name: '1/4 kg', price: 500, recipe_multiplier: 0.25 },
            { name: '1 kg', price: 1800, recipe_multiplier: 1 },
          ],
        }),
      });
      const body = await response.json();
      return { status: response.status, body };
    })()`);
    if (!seeded.body || !seeded.body.success) {
      throw new Error('could not seed the variant item: ' + JSON.stringify(seeded));
    }

    // Reload the menu from the API, as the till does after a menu update.
    await evaluate("(async () => { await loadMenuItems(); filterMenu('all'); return true; })()");
    await sleep(300);

    const tile = await evaluate(`(() => {
      const tiles = Array.from(document.querySelectorAll('#menu-grid .menu-item'));
      const el = tiles.find(t => t.textContent.includes(${JSON.stringify(itemName)}));
      if (!el) return null;
      return { text: el.textContent, onclick: el.getAttribute('onclick') };
    })()`);
    if (!tile) {
      failures.push('the seeded item is not on the menu grid');
    } else {
      if (!/From/.test(tile.text)) failures.push('the tile does not show "From": ' + tile.text);
      if (!/2 sizes/.test(tile.text)) failures.push('the tile does not show "2 sizes": ' + tile.text);
      if (!/chooseMenuItem\(/.test(tile.onclick || '')) failures.push('the tile does not call chooseMenuItem: ' + tile.onclick);
    }

    // Show the POS tab, so the shots capture the real till, not the overview.
    const revealPos = () => evaluate(`(() => {
      const login = document.querySelector('#login-screen');
      if (login) login.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      document.querySelectorAll('#dashboard .tab-content').forEach(t => t.classList.remove('active'));
      const pos = document.getElementById('pos-tab');
      if (pos) pos.classList.add('active');
      return true;
    })()`);
    await revealPos();

    // Clear the cart, then open the chooser from the tile.
    await evaluate("(() => { cart = []; renderCart(); return true; })()");
    await evaluate(`(() => {
      const tiles = Array.from(document.querySelectorAll('#menu-grid .menu-item'));
      const el = tiles.find(t => t.textContent.includes(${JSON.stringify(itemName)}));
      if (el) el.click();
      return true;
    })()`);
    await sleep(300);

    const chooser = await evaluate(`(() => {
      const modal = document.getElementById('menu-variant-modal');
      const options = Array.from(document.querySelectorAll('#variant-options .variant-option'));
      return {
        open: !!modal && getComputedStyle(modal).display !== 'none',
        title: document.getElementById('menu-variant-title')?.textContent.trim() || '',
        itemName: document.getElementById('menu-variant-item-name')?.textContent || '',
        options: options.map(o => ({
          name: o.querySelector('.variant-option-name')?.textContent || '',
          price: o.querySelector('.variant-option-price')?.textContent || '',
          width: o.getBoundingClientRect().width,
          height: o.getBoundingClientRect().height,
        })),
        focused: document.activeElement ? document.activeElement.className : '',
      };
    })()`);
    if (!chooser.open) failures.push('the chooser did not open');
    if (chooser.options.length !== 2) {
      failures.push('the chooser shows ' + chooser.options.length + ' options, expected 2');
    } else {
      if (chooser.options[0].name !== '1/4 kg' || chooser.options[1].name !== '1 kg') {
        failures.push('the chooser order is wrong: ' + chooser.options.map(o => o.name).join(', '));
      }
      if (!/500/.test(chooser.options[0].price) || !/1,?800/.test(chooser.options[1].price)) {
        failures.push('the chooser prices are wrong: ' + chooser.options.map(o => o.price).join(', '));
      }
      if (!/variant-option/.test(chooser.focused)) {
        failures.push('focus did not start on the first option (active: ' + chooser.focused + ')');
      }
    }

    // Screenshot the chooser at both widths.
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    for (const width of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await revealPos();
      await evaluate("window.scrollTo(0, 0); true");
      await sleep(200);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, `menu-variants-chooser-${width}.png`), Buffer.from(shot.data, 'base64'));
    }

    // Tap 1/4 kg: one cart line, chooser closed.
    await evaluate("document.querySelectorAll('#variant-options .variant-option')[0].click(); true");
    await sleep(250);
    const afterFirst = await evaluate(`(() => ({
      modalOpen: getComputedStyle(document.getElementById('menu-variant-modal')).display !== 'none',
      lines: Array.from(document.querySelectorAll('#cart-items .cart-item')).map(el => ({
        name: el.querySelector('.cart-item-name')?.textContent || '',
        price: el.querySelector('.cart-item-price')?.textContent || '',
      })),
      cart: cart.map(i => ({ id: i.id, variant_id: i.variant_id || null, variant_name: i.variant_name || null, price: i.price })),
    }))()`);
    if (afterFirst.modalOpen) failures.push('the chooser stayed open after a size was tapped');
    if (afterFirst.lines.length !== 1) {
      failures.push('after one size the cart has ' + afterFirst.lines.length + ' lines, expected 1');
    } else if (!/1\/4 kg/.test(afterFirst.lines[0].name) || !/500/.test(afterFirst.lines[0].price)) {
      failures.push('the first cart line is wrong: ' + JSON.stringify(afterFirst.lines[0]));
    }

    // Tap the tile again and add 1 kg: two lines.
    await evaluate(`(() => {
      const tiles = Array.from(document.querySelectorAll('#menu-grid .menu-item'));
      const el = tiles.find(t => t.textContent.includes(${JSON.stringify(itemName)}));
      if (el) el.click();
      return true;
    })()`);
    await sleep(250);
    await evaluate("document.querySelectorAll('#variant-options .variant-option')[1].click(); true");
    await sleep(250);

    const afterSecond = await evaluate(`(() => ({
      lines: Array.from(document.querySelectorAll('#cart-items .cart-item')).map(el => ({
        name: el.querySelector('.cart-item-name')?.textContent || '',
        price: el.querySelector('.cart-item-price')?.textContent || '',
      })),
      cart: cart.map(i => ({ id: i.id, variant_id: i.variant_id || null, variant_name: i.variant_name || null, price: i.price })),
    }))()`);
    if (afterSecond.lines.length !== 2) {
      failures.push('two sizes of one item gave ' + afterSecond.lines.length + ' cart lines, expected 2');
    } else {
      const labels = afterSecond.lines.map(l => l.name).join(' | ');
      if (!/1\/4 kg/.test(labels) || !/1 kg/.test(labels)) {
        failures.push('the two cart labels are wrong: ' + labels);
      }
      if (!/500/.test(afterSecond.lines[0].price) || !/1,?800/.test(afterSecond.lines[1].price)) {
        failures.push('the two cart prices are wrong: ' + afterSecond.lines.map(l => l.price).join(' | '));
      }
    }
    if (afterSecond.cart.length !== 2 || afterSecond.cart[0].variant_id === afterSecond.cart[1].variant_id) {
      failures.push('the cart lines do not carry two distinct variant_id values: ' + JSON.stringify(afterSecond.cart));
    }

    // Screenshot the two-line cart at both widths.
    for (const width of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await revealPos();
      await evaluate("(() => { const panel = document.querySelector('#pos-tab .pos-cart'); if (panel) panel.scrollIntoView({ block: 'start' }); return true; })()");
      await sleep(250);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, `menu-variants-cart-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // Check out with a mocked /api/orders and capture the receipt and ticket.
    const checkout = await evaluate(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const notifications = [];
      const opened = [];
      const posted = [];
      const origFetch = window.fetch;
      const origOpen = window.open;
      const origNotify = window.showNotification;
      const origRefresh = window.refreshData;
      const origKitchen = kitchenOrders;

      window.showNotification = (msg, type) => { notifications.push({ msg, type }); };
      window.open = () => {
        const doc = { html: '', write(part) { this.html += part; }, close() {} };
        opened.push(doc);
        return { document: doc };
      };
      window.refreshData = async () => {};
      window.fetch = async (url, options) => {
        const target = typeof url === 'string' ? url : url.url;
        if (target.includes('/api/orders') && options && options.method === 'POST') {
          posted.push(JSON.parse(options.body));
          return new Response(JSON.stringify({ success: true, order_id: 7777 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(url, options);
      };

      try {
        const select = document.getElementById('table-select');
        if (select) {
          const option = document.createElement('option');
          option.value = 'takeout';
          option.textContent = 'Takeout';
          select.appendChild(option);
          select.value = 'takeout';
        }
        await completePayment();
        await sleep(900);

        const receipt = opened[0] ? opened[0].html : '';
        const localOrder = (kitchenOrders || []).find(o => String(o.id) === '7777');
        renderKitchenOrders();
        const card = Array.from(document.querySelectorAll('.kitchen-order-card'))
          .find(el => el.textContent.includes(${JSON.stringify(itemName)}));
        const printBtn = card ? card.querySelector('.kitchen-order-actions .btn-info') : null;
        const before = opened.length;
        if (printBtn) printBtn.click();
        await sleep(700);
        const ticket = opened[before] ? opened[before].html : '';
        return {
          notifications,
          posted,
          receipt,
          ticket,
          localItems: localOrder ? localOrder.items : null,
          cardText: card ? card.textContent : '',
        };
      } finally {
        window.fetch = origFetch;
        window.open = origOpen;
        window.showNotification = origNotify;
        window.refreshData = origRefresh;
        kitchenOrders = origKitchen;
      }
    })()`);

    const errorToasts = (checkout.notifications || []).filter(n => n.type === 'error');
    if (errorToasts.length) {
      failures.push('error toast shown: ' + errorToasts.map(n => n.msg).join(' | '));
    }
    const postedOrder = (checkout.posted || [])[0];
    if (!postedOrder) {
      failures.push('no order was posted to /api/orders');
    } else {
      const lines = postedOrder.items || [];
      if (lines.length !== 2) {
        failures.push('the posted order has ' + lines.length + ' lines, expected 2');
      } else {
        if (!lines[0].variant_id || !lines[1].variant_id || lines[0].variant_id === lines[1].variant_id) {
          failures.push('the posted lines do not carry two distinct variant_id values: ' + JSON.stringify(lines));
        }
        if (lines[0].variant_name !== '1/4 kg' || lines[1].variant_name !== '1 kg') {
          failures.push('the posted lines are missing variant_name: ' + JSON.stringify(lines));
        }
        if (Number(lines[0].price) !== 500 || Number(lines[1].price) !== 1800) {
          failures.push('the posted prices are wrong: ' + JSON.stringify(lines.map(l => l.price)));
        }
      }
    }
    // Printed HTML escapes the slash in "1/4", so compare on plain text.
    const plain = html => String(html || '').replace(/&#x2F;/g, '/').replace(/&amp;/g, '&');
    if (!/1\/4 kg/.test(plain(checkout.receipt)) || !/1 kg/.test(plain(checkout.receipt))) {
      failures.push('the receipt is missing one of the two size labels');
    }
    if (!/1\/4 kg/.test(plain(checkout.cardText)) || !/1 kg/.test(plain(checkout.cardText))) {
      failures.push('the kitchen card is missing one of the two size labels');
    }
    if (!/1\/4 kg/.test(plain(checkout.ticket)) || !/1 kg/.test(plain(checkout.ticket))) {
      failures.push('the kitchen ticket is missing one of the two size labels');
    }

    // Remove the seeded item (and any left by an earlier run) from the live menu.
    await evaluate(`(async () => {
      const res = await fetch('/api/menu-items', { credentials: 'include' });
      const data = await res.json();
      const leftovers = (data.items || []).filter(i => String(i.name || '').startsWith('Variant POS '));
      for (const item of leftovers) {
        await fetch('/api/menu-items/' + item.id, { method: 'DELETE', credentials: 'include' });
      }
      await loadMenuItems();
      return leftovers.length;
    })()`);

    if (failures.length) {
      console.error('POS menu variants check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log('OK: tile shows From + 2 sizes, the chooser lists both sizes with focus on the first, two cart lines post two variant_id values, and the receipt and kitchen ticket show both labels.');
    }
  } catch (err) {
    console.error('POS menu variants check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
