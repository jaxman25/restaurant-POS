#!/usr/bin/env node
/**
 * KDS auto-complete timer check.
 *
 * Places a real order with two station groups, then:
 *   - marks it ready while one station group is still preparing, waits for the
 *     timer, and checks the ticket is NOT completed
 *   - marks the remaining group ready, waits for the timer, and checks the
 *     ticket IS completed and the API answered "completed"
 *
 * The 5-minute delay is shortened with the dev-only query parameter
 * ?kds_auto_complete_ms=700; other hosts keep the 5-minute default.
 *
 * Creates a temp station and two temp items, then removes them. The order is
 * left completed on the kitchen feed.
 *
 *     node tests/browser/kds_timer.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9361;
const TIMER_MS = 700;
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
    console.error('Could not find Chrome. Set CHROME_PATH to the browser binary.');
    process.exit(2);
  }
  return found;
}

const PROBE = `(async () => {
  const issues = [];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const stationName = 'Timer Station ' + suffix;
  const stationCode = ('TM' + suffix).slice(0, 12);
  const itemName = 'Timer Grill ' + suffix;
  const otherItemName = 'Timer Main ' + suffix;
  let stationId = null;
  let itemIds = [];
  const statusCalls = [];
  const json = async (response) => response.json();
  const origKitchen = kitchenOrders;
  const origFetch = window.fetch;
  let stubStatus = true;
  let mixedMap = {};
  let stubMap = {};

  try {
    const delay = kdsAutoCompleteDelayMs();
    if (delay >= 300000) {
      issues.push('the dev timer override is not applied (delay ' + delay + 'ms)');
    }

    const created = await json(await origFetch('/api/kitchen-stations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: stationName, code: stationCode }),
    }));
    if (!created.success) {
      issues.push('could not create the temp station: ' + created.error);
      return { issues };
    }
    stationId = created.id;

    const grillItem = await json(await origFetch('/api/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: itemName, price: 1, category: 'Mains', station_ids: [stationId] }),
    }));
    if (!grillItem.success) issues.push('could not create the grill item: ' + grillItem.error);
    if (grillItem.id) itemIds.push(grillItem.id);

    const mainItem = await json(await origFetch('/api/menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: otherItemName, price: 1, category: 'Mains' }),
    }));
    if (!mainItem.success) issues.push('could not create the main item: ' + mainItem.error);
    if (mainItem.id) itemIds.push(mainItem.id);

    const stations = await json(await origFetch('/api/kitchen-stations', { credentials: 'include' }));
    const defaultStation = (stations.stations || []).find(s => s.is_default);
    if (!defaultStation) {
      issues.push('branch has no default station');
      return { issues };
    }

    const placed = await json(await origFetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': 'kds-timer-' + suffix + '-' + Date.now() },
      credentials: 'include',
      body: JSON.stringify({
        items: [
          { id: grillItem.id, name: itemName, price: 1, quantity: 1 },
          { id: mainItem.id, name: otherItemName, price: 1, quantity: 1 },
        ],
        total: 0,
        paymentMethod: 'Cash',
        table: 'takeout',
        tip: 0,
      }),
    }));
    if (!placed.success) {
      issues.push('could not place the test order: ' + placed.error);
      return { issues };
    }

    const feed = await json(await origFetch('/api/kitchen-orders', { credentials: 'include' }));
    const ticket = (feed.orders || []).find(o => String(o.order_number) === String(placed.order_id));
    if (!ticket) {
      issues.push('the test order is not on the kitchen feed');
      return { issues };
    }

    // Stub only the first status call: the browser copy says ready while the
    // grill group is still preparing, which is the stale case the guard covers.
    mixedMap = {};
    mixedMap[defaultStation.code] = 'ready';
    mixedMap[stationCode] = 'preparing';

    window.fetch = async (url, options) => {
      const target = String(url);
      const isStatus = target.indexOf('/api/kitchen-orders/') !== -1 && target.indexOf('/status') !== -1;
      const bodyText = options && options.body ? String(options.body) : '';
      const isReadyPut = bodyText.indexOf('"ready"') !== -1;
      if (isStatus && stubStatus && isReadyPut) {
        statusCalls.push({ url: target, body: options && options.body, stub: true });
        return new Response(JSON.stringify({ success: true, status: 'ready', station_status: stubMap }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const response = await origFetch(url, options);
      if (isStatus) {
        try {
          const copy = response.clone();
          const payload = await copy.json();
          statusCalls.push({ url: target, body: options && options.body, response: payload });
        } catch (error) { /* a non-JSON answer is not this check's subject */ }
      }
      return response;
    };

    stubMap = mixedMap;
    kitchenOrders = [ticket];
    ticket.status = 'ready';
    ticket.station_status = mixedMap;
    renderKitchenOrders();

    await updateOrderStatus(ticket.id, 'ready');
    await sleep(delay + 900);
    if (ticket.status === 'completed') {
      issues.push('the ticket completed while one station group was still preparing');
    }
    const early = statusCalls.filter(c => c.body && String(c.body).indexOf('completed') !== -1);
    if (early.length) {
      issues.push('a completed status was sent while a station group was still preparing');
    }

    // Second round: every group is ready, so the same timer must complete it.
    // The ready PUT stays stubbed with an all-ready map, so the result does not
    // depend on how fast the server answers under load. The timer's completion
    // PUT is not stubbed and reaches the real API.
    stubMap = {};
    Object.keys(mixedMap).forEach(code => { stubMap[code] = 'ready'; });
    await updateOrderStatus(ticket.id, 'ready');
    await sleep(delay + 2500);

    const completions = statusCalls.filter(c => c.body && String(c.body).indexOf('completed') !== -1);
    const last = completions[completions.length - 1];
    if (!last) {
      issues.push('the timer did not send a completed status');
    } else if (!last.response || last.response.success !== true || last.response.status !== 'completed') {
      issues.push('the API did not answer completed: ' + JSON.stringify(last.response));
    }
    if (ticket.status !== 'completed') {
      issues.push('the ticket is still ' + ticket.status + ' in the browser after the timer');
    }

    const after = await json(await origFetch('/api/kitchen-orders', { credentials: 'include' }));
    if ((after.orders || []).some(o => o.id === ticket.id)) {
      issues.push('the API kitchen feed still shows the completed ticket');
    }

    return { issues };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message] };
  } finally {
    window.fetch = origFetch;
    kitchenOrders = origKitchen;
    try { renderKitchenOrders(); } catch (error) { /* the grid is optional here */ }
    try {
      for (const id of itemIds) {
        await origFetch('/api/menu-items/' + id, { method: 'DELETE', credentials: 'include' });
      }
      if (stationId) {
        await origFetch('/api/kitchen-stations/' + stationId, { method: 'DELETE', credentials: 'include' });
      }
    } catch (error) { /* cleanup is best effort */ }
  }
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-kds-timer-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1440,900', 'about:blank',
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

    await send('Page.navigate', { url: APP_URL + '/?kds_auto_complete_ms=' + TIMER_MS });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      if (await evaluate("document.readyState === 'complete' && typeof login === 'function'")) { ready = true; break; }
    }
    if (!ready) throw new Error('the app never finished loading');

    const login = await evaluate(`(async () => {
      if (typeof login !== 'function') return 'no login';
      currentPin = '${PIN}';
      await login();
      return currentUser ? currentUser.role : 'none';
    })()`);
    if (login === 'none') throw new Error('login failed; set LOGIN_PIN');

    await sleep(1500);
    await evaluate(`(() => {
      const loginScreen = document.querySelector('#login-screen');
      if (loginScreen) loginScreen.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      return true;
    })()`);
    await sleep(800);

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    if (failures.length) {
      console.error('KDS timer check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: the timer keeps a ticket open while one station group prepares, then completes it and the API answers completed.');
    }
  } catch (err) {
    console.error('KDS timer check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
