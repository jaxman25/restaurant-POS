#!/usr/bin/env node
/**
 * KDS station filter tabs check.
 *
 * Builds a mixed two-station ticket on the kitchen display and checks:
 *   - the station tabs show All Stations plus each active station
 *   - the All view lists every line with a station chip and "Ready 1/2 stations"
 *   - a station view lists only that station's lines and scopes the buttons
 *   - the chosen station is kept in sessionStorage under the branch key
 *   - the status buttons send station_id only from a station view
 *   - a single-station branch hides the tabs
 *   - the 360px layout fits
 *
 * Creates a temp station, then removes it.
 *
 *     node tests/browser/kds_station_tabs.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9362;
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
  const stationName = 'Tabs Station ' + suffix;
  const stationCode = ('TB' + suffix).slice(0, 12);
  const json = async (response) => response.json();

  window.__kdsCheck = {
    origKitchen: kitchenOrders,
    origCache: kdsStationsCache.slice(),
    stationId: null,
    origDefaultStationId: currentUser ? currentUser.default_station_id : null,
  };

  try {
    const created = await json(await fetch('/api/kitchen-stations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: stationName, code: stationCode }),
    }));
    if (!created.success) {
      issues.push('could not create the temp station: ' + created.error);
      return { issues };
    }
    window.__kdsCheck.stationId = created.id;

    await loadKdsStations();
    window.__kdsCheck.cacheWithTemp = kdsStationsCache.slice();
    const stations = activeKdsStations();
    const temp = stations.find(s => s.code === stationCode);
    const def = stations.find(s => s.is_default);
    if (!temp || !def) {
      issues.push('the branch does not have two active stations for the check');
      return { issues };
    }

    const ticket = {
      id: 900001,
      order_number: 9001,
      table_number: 'Table 5',
      status: 'preparing',
      station_status: {},
      items: [
        { name: 'Grill Line', quantity: 1, station_code: temp.code, station_name: temp.name },
        { name: 'Main Line', quantity: 2, station_code: def.code, station_name: def.name },
      ],
      created_by: 'Tabs Check',
      time: '10:00 AM',
    };
    ticket.station_status[def.code] = 'ready';
    ticket.station_status[temp.code] = 'preparing';

    kitchenOrders = [ticket];
    setKdsStation('all');
    await sleep(200);

    const tabsEl = document.getElementById('kds-station-tabs');
    if (!tabsEl) return { issues: [...issues, 'the station tab row is missing'] };
    if (tabsEl.hidden) issues.push('the tab row is hidden with two active stations');
    const expectedTabs = 1 + stations.length;
    const tabButtons = [...tabsEl.querySelectorAll('.kds-station-tab')];
    if (tabButtons.length !== expectedTabs) {
      issues.push('the tab row shows ' + tabButtons.length + ' tabs for ' + stations.length + ' active stations');
    }
    if (!tabButtons.some(b => b.classList.contains('active') && /All Stations/.test(b.textContent))) {
      issues.push('the All Stations tab is not active by default');
    }

    const allCard = () => document.querySelector('.kitchen-order-card');
    let card = allCard();
    if (!card) return { issues: [...issues, 'the synthetic ticket did not render'] };
    const allLines = card.querySelectorAll('.kitchen-order-item');
    const allChips = card.querySelectorAll('.kds-station-chip');
    if (allLines.length !== 2) issues.push('the All view shows ' + allLines.length + ' lines for a 2-line ticket');
    if (allChips.length !== 2) issues.push('the All view shows ' + allChips.length + ' station chips for 2 lines');
    if (!/Ready 1\\/2 stations/.test(card.textContent)) {
      issues.push('the All view does not show the Ready 1/2 stations indicator');
    }
    if (document.getElementById('preparing-count').textContent !== '1') {
      issues.push('the badges do not follow the All view');
    }

    // Station view: only that station's line, scoped buttons.
    const stationTab = tabButtons.find(b => b.dataset.kdsStation === temp.code);
    if (!stationTab) {
      issues.push('the temp station has no tab');
      return { issues };
    }
    stationTab.click();
    await sleep(250);

    card = allCard();
    if (!card) return { issues: [...issues, 'the station view rendered no ticket'] };
    const stationLines = card.querySelectorAll('.kitchen-order-item');
    if (stationLines.length !== 1 || !/Grill Line/.test(stationLines[0].textContent)) {
      issues.push('the station view does not show only that station\\'s lines');
    }
    if (card.querySelector('.kds-station-chip')) {
      issues.push('the station view still shows station chips');
    }
    const freshStationTab = tabsEl.querySelector('[data-kds-station="' + temp.code + '"]');
    if (!freshStationTab || !freshStationTab.classList.contains('active')) {
      issues.push('the chosen station tab is not active');
    }
    if (sessionStorage.getItem(kdsStorageKey()) !== temp.code) {
      issues.push('the chosen station is not stored in sessionStorage');
    }

    // C1: the station view shows one timer line, for its own group only.
    ticket.created_at = new Date().toISOString();
    ticket.station_events = { [temp.code]: [{ event: 'started', created_at: new Date(Date.now() - 61000).toISOString() }] };
    renderKitchenOrders();
    await sleep(120);
    card = allCard();
    const stationTimers = [...document.querySelectorAll('.kds-station-timer')];
    if (stationTimers.length !== 1) {
      issues.push('the station view shows ' + stationTimers.length + ' timer lines instead of 1');
    } else {
      if (stationTimers[0].dataset.kdsTimer !== temp.code) {
        issues.push('the station view timer line is not for the chosen station');
      }
      if (!/prep 01:0\\d/.test(stationTimers[0].textContent)) {
        issues.push('the station view timer is not near prep 01:00 (got "' + stationTimers[0].textContent + '")');
      }
      if (stationTimers[0].textContent.indexOf('\u00b7') !== -1) {
        issues.push('the station view timer repeats the station name');
      }
    }

    const markReady = card.querySelector('.kitchen-order-actions .btn-primary');
    if (!markReady || !/Mark Ready/.test(markReady.textContent)) {
      issues.push('the station view does not offer Mark Ready for a preparing group');
    } else if (String(markReady.getAttribute('onclick')).indexOf(String(temp.id)) === -1) {
      issues.push('the station view button is not scoped to the station');
    }

    // A print from the station view carries the station header and only its lines.
    const opened = [];
    const origOpen = window.open;
    window.open = () => {
      const doc = { html: '', write(part) { this.html += part; }, close() {} };
      opened.push(doc);
      return { document: doc };
    };
    const printBtn = card.querySelector('.kitchen-order-actions .btn-info');
    if (!printBtn) {
      issues.push('the station view has no Print button');
    } else {
      printBtn.click();
      await sleep(1500);
    }
    window.open = origOpen;
    const stationTicket = opened[0] ? opened[0].html : '';
    if (!stationTicket) {
      issues.push('the station view Print button opened no ticket');
    } else {
      if (stationTicket.indexOf('Station:') === -1) {
        issues.push('the station ticket has no station header');
      }
      if (stationTicket.indexOf('Main Line') !== -1) {
        issues.push('the station ticket includes a line from another station');
      }
    }

    // Clicking it must send station_id; stub the answer so nothing changes here.
    const origFetch = window.fetch;
    const calls = [];
    window.fetch = async (url, options) => {
      calls.push({ url: String(url), body: options && options.body });
      const map = {};
      map[def.code] = 'ready';
      map[temp.code] = 'ready';
      return new Response(JSON.stringify({ success: true, status: 'ready', station_status: map }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    if (markReady) markReady.click();
    await sleep(400);
    window.fetch = origFetch;
    if (!calls.some(c => c.url.indexOf('station_id=' + temp.id) !== -1)) {
      issues.push('the station view button did not send station_id');
    }

    // Back to the All view: whole-ticket buttons, no station_id.
    document.querySelector('[data-kds-station="all"]').click();
    await sleep(250);
    card = allCard();
    const allButton = card ? card.querySelector('.kitchen-order-actions .btn-primary') : null;
    if (allButton && String(allButton.getAttribute('onclick')).indexOf(String(temp.id)) !== -1) {
      issues.push('the All view button is scoped to a station');
    }

    // The All view prints the whole ticket, with no station header.
    const allOpened = [];
    const allOrigOpen = window.open;
    window.open = () => {
      const doc = { html: '', write(part) { this.html += part; }, close() {} };
      allOpened.push(doc);
      return { document: doc };
    };
    const allPrint = card ? card.querySelector('.kitchen-order-actions .btn-info') : null;
    if (allPrint) {
      allPrint.click();
      await sleep(1500);
    }
    window.open = allOrigOpen;
    const allTicket = allOpened[0] ? allOpened[0].html : '';
    if (allTicket && allTicket.indexOf('Station:') !== -1) {
      issues.push('the All view ticket has a station header');
    }
    if (allTicket && (allTicket.indexOf('Main Line') === -1 || allTicket.indexOf('Grill Line') === -1)) {
        issues.push('the All view ticket does not list the lines of both stations');
    }

    // A single active station hides the tabs.
    kdsStationsCache = window.__kdsCheck.origCache.filter(s => s.id === def.id);
    renderKitchenOrders();
    await sleep(150);
    if (!tabsEl.hidden) issues.push('the tabs are shown for a single-station branch');
    kdsStationsCache = window.__kdsCheck.cacheWithTemp || window.__kdsCheck.origCache;
    setKdsStation('all');
    await sleep(150);

    // B2: default station precedence (device choice -> user default -> first -> All).
    const activeTabCode = () => {
      const el = tabsEl.querySelector('.kds-station-tab.active');
      return el ? el.dataset.kdsStation : null;
    };
    try {
      // No device choice + user default: the default station tab is active.
      sessionStorage.removeItem(kdsStorageKey());
      currentUser.default_station_id = def.id;
      await loadKdsStations();
      renderKitchenOrders();
      await sleep(250);
      if (activeTabCode() !== def.code) {
        issues.push('the user default station tab is not active with no device choice (got ' + activeTabCode() + ')');
      }
      // Switching is still allowed; the binding is a default, not a restriction.
      const otherTab = tabsEl.querySelector('[data-kds-station="' + temp.code + '"]');
      if (otherTab) otherTab.click();
      await sleep(250);
      if (activeTabCode() !== temp.code) {
        issues.push('a user with a default station cannot switch to another tab');
      }
      if (sessionStorage.getItem(kdsStorageKey()) !== temp.code) {
        issues.push('the switch away from the default was not stored as a device choice');
      }
      // The device choice survives a reload and overrides the user default.
      currentUser.default_station_id = def.id;
      await loadKdsStations();
      renderKitchenOrders();
      await sleep(250);
      if (activeTabCode() !== temp.code) {
        issues.push('the device choice did not override the user default after reload (got ' + activeTabCode() + ')');
      }
    } finally {
      currentUser.default_station_id = window.__kdsCheck.origDefaultStationId;
      sessionStorage.setItem(kdsStorageKey(), 'all');
      setKdsStation('all');
      await sleep(150);
    }

    return { issues, stationCode };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message] };
  }
})()`;

const LAYOUT_PROBE = `(async () => {
  const issues = [];
  const width = document.documentElement.clientWidth;
  const tabsEl = document.getElementById('kds-station-tabs');
  if (!tabsEl || tabsEl.hidden) return ['the tab row is not visible at ' + width + 'px'];
  const row = tabsEl.getBoundingClientRect();
  if (row.right > window.innerWidth + 1) issues.push('the tab row is wider than the viewport at ' + width + 'px');
  for (const tab of tabsEl.querySelectorAll('.kds-station-tab')) {
    const box = tab.getBoundingClientRect();
    if (box.right > window.innerWidth + 1) issues.push('a tab overflows the viewport at ' + width + 'px');
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    issues.push('the kitchen page scrolls sideways at ' + width + 'px');
  }
  const card = document.querySelector('.kitchen-order-card');
  if (card) {
    const box = card.getBoundingClientRect();
    if (box.right > window.innerWidth + 1) issues.push('a kitchen card overflows the viewport at ' + width + 'px');
  }
  return issues;
})()`;

const CLEANUP_PROBE = `(async () => {
  const saved = window.__kdsCheck || {};
  kitchenOrders = saved.origKitchen || [];
  kdsStationsCache = saved.origCache || [];
  if (currentUser && 'origDefaultStationId' in saved) {
    currentUser.default_station_id = saved.origDefaultStationId;
  }
  setKdsStation('all');
  renderKitchenOrders();
  if (saved.stationId) {
    await fetch('/api/kitchen-stations/' + saved.stationId, { method: 'DELETE', credentials: 'include' });
  }
  return true;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-kds-tabs-'));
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

    await send('Page.navigate', { url: APP_URL + '/' });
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
      const kitchenTab = document.getElementById('kitchen-tab');
      if (kitchenTab) kitchenTab.classList.add('active');
      return true;
    })()`);
    await sleep(800);

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    for (const width of [1440, 768, 360]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      const issues = await evaluate(LAYOUT_PROBE);
      for (const issue of issues || []) failures.push(issue);
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    await evaluate(CLEANUP_PROBE);

    if (failures.length) {
      console.error('KDS station tabs check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: station tabs split the lines per station, the All view shows chips and Ready x/y, buttons stay scoped, the choice survives a reload, and the layout fits 1440/768/360px.');
    }
  } catch (err) {
    console.error('KDS station tabs check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
