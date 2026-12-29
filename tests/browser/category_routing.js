#!/usr/bin/env node
/**
 * Kitchen Stations v2 A2: category routing in the UI.
 *
 *   - the Kitchen Stations modal shows the "Category routing" section with one
 *     row per menu category when the branch has more than one active station
 *   - saving a rule (Desserts -> a non-default station) stores it through the
 *     API, then the branch's original rules are put back
 *   - the Menu Management item form says "Station: from category (...)" when the
 *     chosen station matches the category rule, and "chosen for this item" when
 *     it does not
 *
 *     LOGIN_PIN=12345678 node tests/browser/category_routing.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9397;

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

const PROBE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};

  // The branch's rules, so the check can put them back.
  const original = await (await fetch('/api/kitchen-stations/category-rules', { credentials: 'include' })).json();
  out.originalRules = original.rules || [];
  const stations = (await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json()).stations || [];
  const active = stations.filter(s => s.is_active);
  out.activeCount = active.length;

  // Kitchen Stations modal: the section and its rows.
  await openKitchenStationsModal();
  await sleep(900);
  const section = document.getElementById('category-routing-section');
  const rows = document.querySelectorAll('#category-routing-rows .category-routing-row');
  out.sectionShown = !!section && getComputedStyle(section).display !== 'none';
  out.rowCount = rows.length;
  out.firstRowText = rows.length ? rows[0].textContent.replace(/\\s+/g, ' ').trim() : '';
  out.unroutedOption = (() => {
    const select = document.querySelector('#category-routing-rows .category-rule-select');
    return select ? select.options[0].textContent.trim() : null;
  })();

  // Pick the second active station for Desserts and save it.
  const target = active.find(s => !s.is_default) || active[0];
  const dessertRow = [...rows].find(r => (r.querySelector('.category-rule-select') || {}).getAttribute
    && r.querySelector('.category-rule-select').getAttribute('data-category') === 'Desserts');
  if (dessertRow) {
    const select = dessertRow.querySelector('.category-rule-select');
    select.value = String(target.id);
  }
  await saveCategoryRouting();
  await sleep(900);
  const saved = await (await fetch('/api/kitchen-stations/category-rules', { credentials: 'include' })).json();
  out.savedDesserts = (saved.rules || []).find(r => r.category === 'Desserts') || null;
  out.targetStation = { id: target.id, name: target.name };
  closeKitchenStationsModal();
  await sleep(300);

  // Menu Management: the item form hint follows the category rule.
  if (typeof openMenuManagement === 'function') {
    await openMenuManagement();
  } else if (typeof switchTab === 'function') {
    switchTab('menu');
    if (typeof loadStationsForMenuManagement === 'function') await loadStationsForMenuManagement();
  }
  await sleep(900);
  const categorySelect = document.getElementById('new-menu-category');
  const stationSelect = document.getElementById('new-menu-station');
  const hint = document.getElementById('new-menu-station-hint');
  out.hintPresent = !!hint;
  if (categorySelect && stationSelect && hint) {
    categorySelect.value = 'Desserts';
    categorySelect.dispatchEvent(new Event('change'));
    await sleep(300);
    out.afterCategoryHint = hint.textContent.trim();
    out.afterCategoryStation = stationSelect.value;
    // An explicit choice that differs from the rule.
    const other = [...stationSelect.options].find(o => o.value && o.value !== stationSelect.value);
    if (other) {
      stationSelect.value = other.value;
      stationSelect.dispatchEvent(new Event('change'));
      await sleep(300);
      out.afterExplicitHint = hint.textContent.trim();
    }
  }

  // Put the branch's own rules back.
  await fetch('/api/kitchen-stations/category-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      rules: out.originalRules.map(r => ({ category: r.category, station_id: r.station_id })),
    }),
  });
  return out;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-category-routing-'));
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

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) {
      throw new Error('the app did not load');
    }
    if (!(await waitFor("document.getElementById('login-screen') && getComputedStyle(document.getElementById('login-screen')).display !== 'none'"))) {
      throw new Error('the login screen never appeared');
    }
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') {
      console.error(`Signing in with LOGIN_PIN=${PIN} failed.`);
      process.exitCode = 2;
      return;
    }
    await waitFor("typeof switchTab === 'function' && typeof openKitchenStationsModal === 'function'");
    await sleep(800);

    const result = await evaluate(PROBE);
    const failures = [];
    if (result.activeCount > 1) {
      if (!result.sectionShown) failures.push('the Category routing section is hidden with more than one active station');
      if (result.rowCount < 2) failures.push(`only ${result.rowCount} category rows were rendered`);
      if (result.unroutedOption !== 'Unrouted') {
        failures.push(`the empty option reads "${result.unroutedOption}", expected "Unrouted"`);
      }
    } else {
      if (result.sectionShown) failures.push('the Category routing section is shown with one active station');
    }
    if (result.activeCount > 1) {
      if (!result.savedDesserts || Number(result.savedDesserts.station_id) !== Number(result.targetStation.id)) {
        failures.push(`saving Desserts -> ${result.targetStation.name} stored ${JSON.stringify(result.savedDesserts)}`);
      }
      if (!result.hintPresent) {
        failures.push('the item form has no station hint');
      } else {
        const expectedFrom = `from category (${result.targetStation.name})`;
        if (!String(result.afterCategoryHint || '').includes(expectedFrom)) {
          failures.push(`the item form hint reads "${result.afterCategoryHint}", expected "${expectedFrom}"`);
        }
        if (String(result.afterExplicitHint || '').includes('from category')) {
          failures.push(`an explicit station still says "from category": "${result.afterExplicitHint}"`);
        }
      }
    }

    if (failures.length) {
      console.error('Category routing check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log(`OK: category routing works (${result.activeCount} active stations, ${result.rowCount} category rows).`);
    }
  } catch (err) {
    console.error('Category routing check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* leave the temp dir */ }
  }
})();
