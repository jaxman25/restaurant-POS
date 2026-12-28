#!/usr/bin/env node
/**
 * Kitchen display and station ticket for a combo.
 *
 * Sells one combo through the real order API, then checks the kitchen side:
 *   - the ticket carries one flat line per part, each tagged with the combo
 *   - the All view shows both parts with the combo tag, a station chip each,
 *     and "Ready 0/2" while neither station has started
 *   - a station view shows only that station's part, still tagged
 *   - a ticket printed from a station view holds only that station's part, the
 *     combo tag and the station header
 *   - the timer keeps the ticket open while one group prepares and completes it
 *     only when both groups are ready
 *
 * Creates two temp stations, two part items and a combo, then removes them.
 * The order it places stays in the sales table, like the other KDS checks.
 *
 *     node tests/browser/combos_kitchen.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 * The page opens with ?kds_auto_complete_ms=700 so the timer can be checked.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9366;
const TIMER_MS = 700;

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
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const json = async (response) => response.json();
  const comboName = 'CKB Combo ' + suffix;
  const barName = 'CKB Coke ' + suffix;
  const grillName = 'CKB Fries ' + suffix;
  const barCode = ('CB' + suffix).slice(0, 12);
  const grillCode = ('CG' + suffix).slice(0, 12);
  const createdStations = [];
  const createdItems = [];
  let comboId = null;
  let ticketId = null;
  const origKitchen = kitchenOrders;
  const origFetch = window.fetch;
  const statusCalls = [];
  let stubStatus = true;
  let stubMap = {};

  const post = (url, body) => origFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  }).then(json);

  const cardNow = () => document.querySelector('.kitchen-order-card');
  const linesOf = (card) => [...card.querySelectorAll('.kitchen-order-item')]
    .map(el => el.textContent.replace(/\\s+/g, ' ').trim());
  const waitFor = async (check, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try { if (check()) return true; } catch (error) { /* not ready */ }
      await sleep(100);
    }
    return false;
  };

  try {
    const delay = kdsAutoCompleteDelayMs();
    if (delay >= 300000) {
      issues.push('the dev timer override is not applied (delay ' + delay + 'ms)');
    }

    // ---- fixtures: two stations, two parts, one combo --------------------
    const bar = await post('/api/kitchen-stations', { name: 'CKB Bar ' + suffix, code: barCode });
    if (!bar.success) { issues.push('could not create the bar station: ' + bar.error); return { issues }; }
    createdStations.push(bar.id);
    const grill = await post('/api/kitchen-stations', { name: 'CKB Grill ' + suffix, code: grillCode });
    if (!grill.success) { issues.push('could not create the grill station: ' + grill.error); return { issues }; }
    createdStations.push(grill.id);

    const barItem = await post('/api/menu-items', { name: barName, price: 100, category: 'Mains', station_ids: [bar.id] });
    if (!barItem.success) { issues.push('could not create the bar item: ' + barItem.error); return { issues }; }
    createdItems.push(barItem.id);
    const grillItem = await post('/api/menu-items', { name: grillName, price: 100, category: 'Mains', station_ids: [grill.id] });
    if (!grillItem.success) { issues.push('could not create the grill item: ' + grillItem.error); return { issues }; }
    createdItems.push(grillItem.id);

    const combo = await post('/api/menu-items', {
      name: comboName,
      price: 350,
      category: 'Mains',
      components: [
        { component_item_id: barItem.id, quantity: 1 },
        { component_item_id: grillItem.id, quantity: 1 },
      ],
    });
    if (!combo.success) { issues.push('could not create the combo: ' + combo.error); return { issues }; }
    comboId = combo.id;

    const placed = await origFetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': 'combos-kitchen-' + suffix + '-' + Date.now() },
      credentials: 'include',
      body: JSON.stringify({
        items: [{ id: combo.id, name: comboName, price: 1, quantity: 1 }],
        total: 0,
        paymentMethod: 'Cash',
        table: 'takeout',
        tip: 0,
      }),
    }).then(json);
    if (!placed.success) { issues.push('could not place the combo order: ' + placed.error); return { issues }; }

    const feed = await json(await origFetch('/api/kitchen-orders', { credentials: 'include' }));
    const ticket = (feed.orders || []).find(o => String(o.order_number) === String(placed.order_id));
    if (!ticket) { issues.push('the combo order is not on the kitchen feed'); return { issues }; }
    ticketId = ticket.id;

    // ---- the ticket payload: parts only, tagged -------------------------
    const ticketLines = ticket.items || [];
    if (ticketLines.length !== 2) {
      issues.push('the ticket has ' + ticketLines.length + ' line(s), expected one per part');
    }
    if (ticketLines.some(line => line.name === comboName)) {
      issues.push('the combo parent has a kitchen line of its own');
    }
    if (ticketLines.some(line => line.combo_name !== comboName)) {
      issues.push('a part line is missing the combo tag');
    }
    const codes = Object.keys(ticket.station_status || {});
    if (codes.length !== 2) {
      issues.push('the ticket has ' + codes.length + ' station group(s), expected 2');
    }

    // ---- All view --------------------------------------------------------
    // The station tabs come from a cache loaded at boot; pick up the two new
    // stations before the views are read.
    await loadKdsStations();
    kitchenOrders = [ticket];
    setKdsStation('all');
    await sleep(250);
    let card = cardNow();
    if (!card) { issues.push('the combo ticket did not render'); return { issues }; }

    let lines = linesOf(card);
    if (lines.length !== 2) issues.push('the All view shows ' + lines.length + ' line(s), expected 2');
    const tag = 'in ' + comboName + ' Combo';
    lines.forEach((text, index) => {
      if (text.indexOf(tag) === -1) {
        issues.push('All view line ' + (index + 1) + ' has no combo tag: ' + text);
      }
    });
    if (lines.join('|').indexOf(barName) === -1) issues.push('the All view does not show the bar part');
    if (lines.join('|').indexOf(grillName) === -1) issues.push('the All view does not show the grill part');
    if (card.querySelectorAll('.kds-station-chip').length !== 2) {
      issues.push('the All view shows ' + card.querySelectorAll('.kds-station-chip').length + ' station chip(s), expected 2');
    }
    if (card.textContent.indexOf('Ready 0/2') === -1) {
      issues.push('the All view does not show Ready 0/2 for two untouched groups');
    }

    // ---- station views ---------------------------------------------------
    const tabsEl = document.getElementById('kds-station-tabs');
    // Re-query the tab before each click: a render rebuilds the tab row, so an
    // element kept from before is no longer in the page.
    const tabFor = (code) => {
      const row = document.getElementById('kds-station-tabs');
      return row ? row.querySelector('[data-kds-station="' + code + '"]') : null;
    };
    if (!tabFor(barCode) || !tabFor(grillCode)) {
      const tabList = tabsEl
        ? [...tabsEl.querySelectorAll('[data-kds-station]')].map(b => b.dataset.kdsStation).join(',') || 'empty'
        : 'no tab row';
      issues.push('the two combo stations have no tabs (active stations: ' +
        activeKdsStations().length + '; tabs: ' + tabList +
        '; bar: ' + barCode + '; grill: ' + grillCode + ')');
      return { issues };
    }

    tabFor(barCode).click();
    await sleep(250);
    card = cardNow();
    if (!card) {
      issues.push('the bar view rendered no ticket');
    } else {
      lines = linesOf(card);
      if (lines.length !== 1) issues.push('the bar view shows ' + lines.length + ' line(s), expected 1');
      if (lines.join('|').indexOf(barName) === -1) issues.push('the bar view does not show its own part');
      if (lines.join('|').indexOf(grillName) !== -1) issues.push('the bar view shows the grill part');
      if (lines.join('|').indexOf(tag) === -1) issues.push('the bar view line has no combo tag');
      if (card.querySelector('.kds-station-chip')) issues.push('the bar view still shows station chips');
    }

    tabFor(grillCode).click();
    await sleep(250);
    card = cardNow();
    if (!card) {
      issues.push('the grill view rendered no ticket');
      return { issues };
    }
    lines = linesOf(card);
    if (lines.length !== 1 || lines[0].indexOf(grillName) === -1) {
      issues.push('the grill view shows: ' + lines.join(' | '));
    }
    if (lines.join('|').indexOf(barName) !== -1) issues.push('the grill view shows the bar part');

    // ---- station ticket print -------------------------------------------
    const opened = [];
    const origOpen = window.open;
    window.open = () => {
      const doc = { html: '', write(part) { this.html += part; }, close() {} };
      opened.push(doc);
      return { document: doc, print() {}, focus() {}, close() {} };
    };
    const printBtn = card.querySelector('.kitchen-order-actions .btn-info');
    if (!printBtn) {
      issues.push('the station view has no Print button');
    } else {
      printBtn.click();
      await waitFor(() => opened[0] && opened[0].html, 15000);
    }
    window.open = origOpen;
    const ticketHtml = opened[0] ? opened[0].html : '';
    if (!ticketHtml) {
      issues.push('the station view Print button opened no ticket');
    } else {
      if (ticketHtml.indexOf('Station:') === -1) issues.push('the station ticket has no station header');
      if (ticketHtml.indexOf(grillName) === -1) issues.push('the station ticket is missing its own part');
      if (ticketHtml.indexOf(barName) !== -1) issues.push('the station ticket includes another station part');
      if (ticketHtml.indexOf(tag) === -1) issues.push('the station ticket has no combo tag');
    }

    // ---- timer: one group is not enough ---------------------------------
    stubMap = {};
    stubMap[barCode] = 'ready';
    stubMap[grillCode] = 'preparing';
    window.fetch = async (url, options) => {
      const target = String(url);
      const isStatus = target.indexOf('/api/kitchen-orders/') !== -1 && target.indexOf('/status') !== -1;
      const bodyText = options && options.body ? String(options.body) : '';
      if (isStatus && stubStatus && bodyText.indexOf('ready') !== -1) {
        statusCalls.push({ body: bodyText, stub: true });
        return new Response(JSON.stringify({ success: true, status: 'ready', station_status: stubMap }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const response = await origFetch(url, options);
      if (isStatus) {
        try {
          const payload = await (response.clone()).json();
          statusCalls.push({ body: bodyText, response: payload });
        } catch (error) { /* not this check's subject */ }
      }
      return response;
    };

    setKdsStation('all');
    await sleep(200);
    ticket.status = 'ready';
    ticket.station_status = Object.assign({}, stubMap);
    renderKitchenOrders();

    await updateOrderStatus(ticket.id, 'ready');
    await sleep(delay + 1200);
    if (ticket.status === 'completed') {
      issues.push('the combo ticket completed while one station group was still preparing');
    }
    if (statusCalls.some(call => call.body && call.body.indexOf('completed') !== -1)) {
      issues.push('a completed status was sent while one combo part was still preparing');
    }

    // ---- timer: both groups ready completes the ticket -------------------
    stubMap = {};
    Object.keys(ticket.station_status || {}).forEach(code => { stubMap[code] = 'ready'; });
    await updateOrderStatus(ticket.id, 'ready');
    await sleep(delay + 2500);

    const completions = statusCalls.filter(call => call.body && call.body.indexOf('completed') !== -1);
    const last = completions[completions.length - 1];
    if (!last) {
      issues.push('the timer did not complete the combo ticket when both parts were ready');
    } else if (!last.response || last.response.success !== true || last.response.status !== 'completed') {
      issues.push('the API did not answer completed: ' + JSON.stringify(last.response));
    }
    if (ticket.status !== 'completed') {
      issues.push('the ticket is still ' + ticket.status + ' in the browser after the timer');
    }

    const after = await json(await origFetch('/api/kitchen-orders', { credentials: 'include' }));
    if ((after.orders || []).some(order => order.id === ticket.id)) {
      issues.push('the API kitchen feed still shows the completed combo ticket');
    }

    return { issues, comboName, barCode, grillCode };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message] };
  } finally {
    window.fetch = origFetch;
    kitchenOrders = origKitchen;
    try { renderKitchenOrders(); } catch (error) { /* the grid is optional here */ }
    try {
      // A run that stopped early leaves the ticket open, and an open ticket
      // blocks the station delete below. Close it first, best effort.
      if (ticketId) {
        await origFetch('/api/kitchen-orders/' + ticketId + '/status', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ status: 'completed' }),
        });
      }
      if (comboId) {
        await origFetch('/api/menu-items/' + comboId, { method: 'DELETE', credentials: 'include' });
      }
      for (const id of createdItems) {
        await origFetch('/api/menu-items/' + id, { method: 'DELETE', credentials: 'include' });
      }
      for (const id of createdStations) {
        await origFetch('/api/kitchen-stations/' + id, { method: 'DELETE', credentials: 'include' });
      }
    } catch (error) { /* cleanup is best effort */ }
  }
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-combos-kitchen-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        if (res.ok) break;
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

    await send('Page.navigate', { url: APP_URL + '/?kds_auto_complete_ms=' + TIMER_MS });

    const waitFor = async (expression, timeoutMs = 60000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try { if (await evaluate(expression)) return true; } catch { /* still loading */ }
        await sleep(250);
      }
      return false;
    };

    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function' && typeof addPin === 'function'"))) {
      throw new Error('the app never finished loading');
    }

    const role = await evaluate(`(async () => {
      currentPin = '${PIN}';
      await login();
      return currentUser ? currentUser.role : 'none';
    })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');

    if (!(await waitFor("typeof currentUser !== 'undefined' && !!currentUser && typeof renderKitchenOrders === 'function' && typeof kdsAutoCompleteDelayMs === 'function'", 60000))) {
      throw new Error('the kitchen display never became ready');
    }
    if (!(await waitFor("document.getElementById('kitchen-orders') && document.getElementById('kitchen-orders').getClientRects().length > 0", 60000))) {
      await evaluate(`(() => {
        switchTab('kitchen');
        return true;
      })()`);
      await waitFor("(() => { const el = document.getElementById('kitchen-orders'); return !!el && el.getClientRects().length > 0; })()", 60000);
    }

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    if (failures.length) {
      console.error('Combo kitchen check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: one combo made two tagged kitchen lines, the All view showed both with Ready 0/2, a station view and its ticket showed one part, and the timer needed both groups ready.');
    }
  } catch (err) {
    console.error('Combo kitchen check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
