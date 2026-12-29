#!/usr/bin/env node
/**
 * POS combo flow (Step 6).
 *
 * Seeds two combos through the API: one with no sizes and one with two sizes.
 * Then it drives the real till:
 *   - a combo tile shows a neutral Combo chip and one price, or "From" when it
 *     has sizes, like any other tile
 *   - a tap on a plain combo adds one cart line at the combo price, and the
 *     cart shows no part names
 *   - removing that line removes the whole combo
 *   - a combo with sizes opens the size chooser, then adds one line with the
 *     size and its price
 *   - the posted order carries the combo id and its price only, with no
 *     components field and nothing about the parts
 *   - the receipt shows the combo once and names no part
 *
 * Screenshots the till at 1440 and 360 with the chip and a combo in the cart.
 *
 *     LOGIN_PIN=12345678 node tests/browser/combos_pos.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9371;
const SIZES = [1440, 360];
const SHOT_DIR = 'C:/tmp';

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

const PROBE = `(async () => {
  const issues = [];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  const cokeName = 'POS Coke ' + suffix;
  const friesName = 'POS Fries ' + suffix;
  const plainCombo = 'POS Combo ' + suffix;
  const sizedCombo = 'POS Combo Sizes ' + suffix;
  const created = [];
  const json = async (response) => response.json();
  const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  }).then(json);
  const waitFor = async (check, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try { if (check()) return true; } catch (error) { /* not ready */ }
      await sleep(100);
    }
    return false;
  };
  const text = (el) => (el ? el.textContent.replace(/\\s+/g, ' ').trim() : '');
  const tileFor = (name) => [...document.querySelectorAll('#menu-grid .menu-item')]
    .find(el => el.textContent.includes(name)) || null;
  const cartLines = () => [...document.querySelectorAll('#cart-items .cart-item')].map(line => ({
    name: text(line.querySelector('.cart-item-name')),
    price: text(line.querySelector('.cart-item-price')),
    remove: !!line.querySelector('.cart-item-actions button'),
  }));

  try {
    // ---- fixtures -------------------------------------------------------
    const coke = await post('/api/menu-items', { name: cokeName, price: 100, category: 'Drinks' });
    if (!coke.success) { issues.push('could not create the first part: ' + coke.error); return { issues }; }
    created.push(coke.id);
    const fries = await post('/api/menu-items', { name: friesName, price: 150, category: 'Sides' });
    if (!fries.success) { issues.push('could not create the second part: ' + fries.error); return { issues }; }
    created.push(fries.id);

    const combo = await post('/api/menu-items', {
      name: plainCombo,
      price: 350,
      category: 'Mains',
      components: [
        { component_item_id: coke.id, quantity: 1 },
        { component_item_id: fries.id, quantity: 2 },
      ],
    });
    if (!combo.success) { issues.push('could not create the plain combo: ' + combo.error); return { issues }; }
    created.push(combo.id);

    const sized = await post('/api/menu-items', {
      name: sizedCombo,
      price: 300,
      category: 'Mains',
      components: [
        { component_item_id: coke.id, quantity: 1 },
        { component_item_id: fries.id, quantity: 1 },
      ],
      variants: [
        { name: 'Small', price: 300, recipe_multiplier: 1 },
        { name: 'Large', price: 400, recipe_multiplier: 1 },
      ],
    });
    if (!sized.success) { issues.push('could not create the sized combo: ' + sized.error); return { issues }; }
    created.push(sized.id);

    // ---- the till --------------------------------------------------------
    await loadMenuItems();
    filterMenu('all');
    if (!(await waitFor(() => tileFor(plainCombo) && tileFor(sizedCombo), 15000))) {
      issues.push('a seeded combo is not on the menu grid');
      return { issues };
    }

    const plainTile = tileFor(plainCombo);
    const chip = plainTile.querySelector('.menu-item-combo');
    if (!chip) {
      issues.push('the combo tile has no Combo chip');
    } else if (text(chip).indexOf('Combo') === -1) {
      issues.push('the combo chip reads "' + text(chip) + '"');
    }
    const plainText = text(plainTile);
    if (plainText.indexOf('350') === -1) issues.push('the combo tile does not show its price: ' + plainText);
    if (/From/.test(plainText)) issues.push('a combo with no sizes shows a From price: ' + plainText);
    if (/sizes/.test(plainText)) issues.push('a combo with no sizes claims sizes: ' + plainText);
    if (!/addToCart\\(/.test(plainTile.getAttribute('onclick') || '')) {
      issues.push('a combo with no sizes does not add straight to the cart: ' + plainTile.getAttribute('onclick'));
    }

    // ---- the Combos filter chip ------------------------------------------
    const combosBtn = document.querySelector('.category-btn[data-category="combos"]');
    if (!combosBtn) {
      issues.push('the POS filter row has no Combos chip');
    } else {
      if (text(combosBtn).indexOf('Combos') === -1) {
        issues.push('the Combos chip reads "' + text(combosBtn) + '"');
      }
      // A live menu reload (the socket echo of the new items) resets the chip
      // to All, so the click is repeated until the grid settles.
      let shown = null;
      for (let attempt = 0; attempt < 20 && shown === null; attempt += 1) {
        combosBtn.click();
        await sleep(200);
        const tiles = [...document.querySelectorAll('#menu-grid .menu-item')].map(el => text(el));
        const good = currentFilter === 'combos'
          && combosBtn.classList.contains('active')
          && tiles.some(t => t.indexOf(plainCombo) !== -1)
          && tiles.some(t => t.indexOf(sizedCombo) !== -1);
        if (good) shown = tiles;
      }
      if (shown === null) {
        issues.push('the Combos chip does not show every combo (filter ' + currentFilter + ')');
      } else {
        if (shown.some(t => t.indexOf(cokeName) !== -1) || shown.some(t => t.indexOf(friesName) !== -1)) {
          issues.push('the Combos chip shows a plain item: ' + shown.join(' | '));
        }
      }
      const allBtn = document.querySelector('.category-btn[data-category="all"]');
      if (allBtn) allBtn.click(); else filterMenu('all');
      if (!(await waitFor(() => currentFilter === 'all' && tileFor(plainCombo) && tileFor(cokeName), 8000))) {
        issues.push('All does not show the combos and the plain items after the Combos chip');
      }
    }

    const sizedTile = tileFor(sizedCombo);
    const sizedText = text(sizedTile);
    if (!sizedTile.querySelector('.menu-item-combo')) issues.push('the sized combo tile has no Combo chip');
    if (!/From/.test(sizedText)) issues.push('the sized combo tile shows no From price: ' + sizedText);
    if (!/2 sizes/.test(sizedText)) issues.push('the sized combo tile does not show 2 sizes: ' + sizedText);
    if (!/chooseMenuItem\\(/.test(sizedTile.getAttribute('onclick') || '')) {
      issues.push('the sized combo tile does not open the chooser');
    }

    // ---- one tap, one line -----------------------------------------------
    cart = [];
    renderCart();
    // The filter clicks rebuilt the grid, so the tile is read again.
    const tappedTile = tileFor(plainCombo);
    if (!tappedTile) {
      issues.push('the plain combo tile is gone before the tap');
      return { issues };
    }
    tappedTile.click();
    await sleep(300);
    let lines = cartLines();
    if (lines.length !== 1) {
      issues.push('a combo tap gave ' + lines.length + ' cart line(s), expected 1');
    } else {
      if (lines[0].name.indexOf(plainCombo) === -1) {
        issues.push('the cart line does not name the combo: ' + lines[0].name);
      }
      if (lines[0].price.indexOf('350') === -1) {
        issues.push('the cart line does not show the combo price: ' + lines[0].price);
      }
      const cartText = text(document.getElementById('cart-items'));
      if (cartText.indexOf(cokeName) !== -1 || cartText.indexOf(friesName) !== -1) {
        issues.push('the cart lists a part of the combo: ' + cartText);
      }
    }
    if (cart.length !== 1 || cart[0].id !== combo.id) {
      issues.push('the cart does not hold one line for the combo: ' + JSON.stringify(cart));
    }
    if (cart.length && 'components' in cart[0]) {
      issues.push('the cart line carries components');
    }

    // ---- removing the line removes the whole combo -----------------------
    const removeBtn = document.querySelector('#cart-items .cart-item .cart-item-actions button');
    if (!removeBtn) {
      issues.push('the cart line has no Remove button');
    } else {
      removeBtn.click();
      await sleep(250);
      if (cart.length !== 0) issues.push('removing the combo line left ' + cart.length + ' cart line(s)');
      if (cartLines().length !== 0) issues.push('the cart still shows a line after removing the combo');
    }

    // ---- a combo with sizes ---------------------------------------------
    tileFor(sizedCombo).click();
    const chooser = document.getElementById('menu-variant-modal');
    if (!(await waitFor(() => chooser && getComputedStyle(chooser).display !== 'none', 8000))) {
      issues.push('the size chooser did not open for the combo');
      return { issues };
    }
    const options = [...document.querySelectorAll('#variant-options .variant-option')];
    if (options.length !== 2) {
      issues.push('the chooser lists ' + options.length + ' size(s), expected 2');
    }
    const large = options.find(o => text(o).indexOf('Large') !== -1);
    if (!large) {
      issues.push('the chooser does not list the Large size');
      return { issues };
    }
    large.click();
    await sleep(300);
    lines = cartLines();
    if (lines.length !== 1) {
      issues.push('the sized combo gave ' + lines.length + ' cart line(s), expected 1');
    } else {
      if (lines[0].name.indexOf('Large') === -1) {
        issues.push('the sized combo cart line has no size: ' + lines[0].name);
      }
      if (lines[0].price.indexOf('400') === -1) {
        issues.push('the sized combo cart line shows the wrong price: ' + lines[0].price);
      }
    }

    // Add the plain combo too, so one order carries both.
    tileFor(plainCombo).click();
    await sleep(250);
    if (cartLines().length !== 2) {
      issues.push('the cart has ' + cartLines().length + ' line(s) before checkout, expected 2');
    }

    // ---- check out with a mocked order POST ------------------------------
    const checkout = await (async () => {
      const posted = [];
      const opened = [];
      const origFetch = window.fetch;
      const origOpen = window.open;
      const origNotify = window.showNotification;
      const origRefresh = window.refreshData;
      window.showNotification = () => {};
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
          return new Response(JSON.stringify({ success: true, order_id: 7788 }), {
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
        await sleep(800);
        return { posted, receipt: opened[0] ? opened[0].html : '' };
      } finally {
        window.fetch = origFetch;
        window.open = origOpen;
        window.showNotification = origNotify;
        window.refreshData = origRefresh;
      }
    })();

    const order = (checkout.posted || [])[0];
    if (!order) {
      issues.push('no order was posted to /api/orders');
    } else {
      const sent = order.items || [];
      if (sent.length !== 2) {
        issues.push('the order has ' + sent.length + ' line(s), expected 2');
      }
      sent.forEach((line, index) => {
        if ('components' in line) issues.push('line ' + (index + 1) + ' sends components');
        if (JSON.stringify(line).indexOf('component_item_id') !== -1) {
          issues.push('line ' + (index + 1) + ' mentions a component: ' + JSON.stringify(line));
        }
      });
      const plainLine = sent.find(line => line.id === combo.id);
      if (!plainLine) {
        issues.push('the order does not carry the plain combo id');
      } else {
        if (Number(plainLine.price) !== 350) issues.push('the plain combo price is ' + plainLine.price);
        if (plainLine.variant_id) issues.push('the plain combo line carries a variant_id');
        // One tap is one line, as for every plain item; there is no quantity
        // field in the till payload.
        if (!plainLine.name) issues.push('the plain combo line has no name');
        if (sent.filter(line => line.id === combo.id).length !== 1) {
          issues.push('the order carries the plain combo more than once');
        }
      }
      const sizedLine = sent.find(line => line.id === sized.id);
      if (!sizedLine) {
        issues.push('the order does not carry the sized combo id');
      } else {
        if (!sizedLine.variant_id) issues.push('the sized combo line has no variant_id');
        if (Number(sizedLine.price) !== 400) issues.push('the sized combo price is ' + sizedLine.price);
      }
    }

    // ---- the receipt -----------------------------------------------------
    const plainReceipt = String(checkout.receipt || '').replace(/&#x2F;/g, '/').replace(/&amp;/g, '&');
    const count = (haystack, needle) => haystack.split(needle).length - 1;
    if (count(plainReceipt, plainCombo) !== 1) {
      issues.push('the receipt names the combo ' + count(plainReceipt, plainCombo) + ' time(s), expected 1');
    }
    if (plainReceipt.indexOf(cokeName) !== -1 || plainReceipt.indexOf(friesName) !== -1) {
      issues.push('the receipt names a part of the combo');
    }
    if (plainReceipt.indexOf('Combo parts') !== -1) {
      issues.push('the receipt prints a parts block');
    }

    return { issues };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message] };
  } finally {
    // Combos first: a part cannot be deleted while a combo uses it.
    for (const id of created.slice().reverse()) {
      try { await fetch('/api/menu-items/' + id, { method: 'DELETE', credentials: 'include' }); } catch (error) { /* best effort */ }
    }
    try { cart = []; renderCart(); } catch (error) { /* ignore */ }
    try { await loadMenuItems(); } catch (error) { /* ignore */ }
  }
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-combos-pos-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break;
      } catch { /* not up yet */ }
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
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) {
      throw new Error('the app never finished loading');
    }
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    if (!(await waitFor("typeof currentUser !== 'undefined' && !!currentUser && typeof loadMenuItems === 'function' && typeof completePayment === 'function'", 60000))) {
      throw new Error('the till never became ready');
    }

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    // ---- screenshots: the chip and a combo in the cart --------------------
    const shoot = `(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const login = document.querySelector('#login-screen');
      if (login) login.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      document.querySelectorAll('#dashboard .tab-content').forEach(t => t.classList.remove('active'));
      const pos = document.getElementById('pos-tab');
      if (pos) pos.classList.add('active');
      const post = (url, body) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      }).then(r => r.json());
      const coke = await post('/api/menu-items', { name: 'Shot Pos Coke', price: 100, category: 'Drinks' });
      const fries = await post('/api/menu-items', { name: 'Shot Pos Fries', price: 150, category: 'Sides' });
      const combo = await post('/api/menu-items', {
        name: 'Shot Pos Combo',
        price: 350,
        category: 'Mains',
        components: [
          { component_item_id: coke.id, quantity: 1 },
          { component_item_id: fries.id, quantity: 2 },
        ],
      });
      window.__posShotIds = [combo.id, coke.id, fries.id];
      await loadMenuItems();
      filterMenu('all');
      cart = [];
      renderCart();
      let deadline = Date.now() + 10000;
      let tile = null;
      while (Date.now() < deadline) {
        tile = [...document.querySelectorAll('#menu-grid .menu-item')]
          .find(el => el.textContent.includes('Shot Pos Combo'));
        if (tile) break;
        await sleep(150);
      }
      if (tile) tile.click();
      await sleep(400);
      // Show the Combos chip active, so the shot has the chip and the combo
      // tile together.
      const search = document.getElementById('menu-search');
      if (search) { search.value = ''; }
      const combosBtn = document.querySelector('.category-btn[data-category="combos"]');
      if (combosBtn) combosBtn.click(); else filterMenu('combos');
      await sleep(300);
      return !!tile;
    })()`;
    const seededForShots = await evaluate(shoot);
    if (!seededForShots) console.log('note: could not seed the screenshot combo');

    for (const width of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(400);
      await shot(`${SHOT_DIR}/combo_pos_${width}.png`);
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate(`(async () => {
      const ids = window.__posShotIds || [];
      for (const id of ids) {
        try { await fetch('/api/menu-items/' + id, { method: 'DELETE', credentials: 'include' }); } catch (e) {}
      }
      cart = [];
      renderCart();
      await loadMenuItems();
      filterMenu('all');
      return ids.length;
    })()`);

    if (failures.length) {
      console.error('POS combo check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: the combo tile shows a Combo chip and one price, a tap adds one cart line with no parts, a sized combo opens the chooser and adds one line with variant_id, the order sends combo ids only, and the receipt shows the combo once.');
    }
  } catch (err) {
    console.error('POS combo check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
