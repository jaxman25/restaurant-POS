#!/usr/bin/env node
/**
 * Kitchen Stations settings check.
 *
 * Opens Settings -> Manage Stations and checks:
 *   - the modal uses the shared orange header band and card
 *   - the default station shows a Default badge and cannot be deleted
 *   - Add Station is the single blue primary; Close is a neutral secondary
 *   - a station can be added and deleted through the UI (delete asks first)
 *   - the printer name/type fields save a trimmed printer name; a long name
 *     and a bad type are rejected; the fallback printer field saves and the
 *     modal says physical printer output is not verified
 *   - the dialog fits the viewport at 1440, 1024, 768 and 360px
 *   - no error toast appears
 *
 * Needs the app running and a logged-in admin PIN that can manage settings:
 *     node tests/browser/kitchen_stations.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9357;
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
  const notifications = [];
  const originalNotify = window.showNotification;
  window.showNotification = (message, type) => { notifications.push({ message, type }); };

  const initial = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
  const defaultStation = (initial.stations || []).find(s => s.is_default) || (initial.stations || [])[0];
  const defaultStationId = defaultStation ? defaultStation.id : null;
  const originalFallback = initial.fallback_printer || null;
  const adminId = currentUser ? currentUser.id : null;
  const originalUserDefault = currentUser ? (currentUser.default_station_id || null) : null;
  let boundStationId = null;

  try {
    if (typeof openKitchenStationsModal !== 'function') {
      return { issues: ['openKitchenStationsModal is missing'] };
    }

    const menuHeader = document.querySelector('#menu-management-modal .modal-header');
    const sharedHeaderBg = menuHeader ? getComputedStyle(menuHeader).backgroundColor : null;

    openKitchenStationsModal();
    await sleep(900);

    const modal = document.getElementById('kitchen-stations-modal');
    if (!modal) return { issues: ['kitchen-stations-modal is missing'] };
    const content = modal.querySelector('.modal-content');
    const header = modal.querySelector('.modal-header');
    if (!header) {
      issues.push('header is missing');
    } else {
      if (!header.classList.contains('modal-header')) issues.push('header does not use .modal-header');
      if (getComputedStyle(header).backgroundColor !== sharedHeaderBg) {
        issues.push('header background differs from the other modal headers');
      }
    }

    const addBtn = document.getElementById('add-kitchen-station-btn');
    if (!addBtn || !addBtn.classList.contains('btn-primary')) {
      issues.push('Add Station is not the blue primary action');
    }
    const closeBtn = modal.querySelector('.modal-footer .btn');
    if (!closeBtn || !closeBtn.classList.contains('btn-secondary')) {
      issues.push('Close is not a neutral secondary button');
    }

    // The fallback printer field and the "preview only" note are in the modal.
    const fallbackInput = document.getElementById('fallback-printer-input');
    const fallbackBtn = document.getElementById('save-fallback-printer-btn');
    if (!fallbackInput || !fallbackBtn) {
      issues.push('the modal has no fallback printer field');
    } else {
      const modalText = (modal.textContent || '').toLowerCase();
      if (!/print preview only/.test(modalText) || !/not verified/.test(modalText)) {
        issues.push('the modal does not say that physical printer output is not verified');
      }
    }

    let rows = [...modal.querySelectorAll('.kitchen-station-row')];
    if (!rows.length) issues.push('no station rows rendered');
    const defaultRow = rows.find(r => /Default/.test(r.textContent));
    if (!defaultRow) {
      issues.push('the default station has no Default badge');
    } else {
      const del = [...defaultRow.querySelectorAll('button')].find(b => /Delete/.test(b.textContent));
      if (!del) issues.push('the default station has no Delete button');
      else if (!del.disabled) issues.push('the default station Delete button is not disabled');
    }
    if (rows.length && !rows.every(r => /Printer name:/.test(r.textContent))) {
      issues.push('a station row does not show its printer');
    }

    // Add a station through the form, set its printer, then delete it.
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const code = ('UI' + suffix).slice(0, 12);
    const name = 'UI Check ' + suffix;
    document.getElementById('new-kitchen-station-name').value = name;
    document.getElementById('new-kitchen-station-code').value = code;
    addBtn.click();

    const findRow = () => [...document.querySelectorAll('.kitchen-station-row')]
      .find(r => r.textContent.includes(code));
    let newRow = null;
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      newRow = findRow();
      if (newRow) break;
    }
    if (!newRow) {
      issues.push('the new station did not appear in the list');
    } else {
      // Printer name and type fields in the edit dialog, trimmed on save.
      const editBtn = [...newRow.querySelectorAll('button')].find(b => /Edit/.test(b.textContent));
      if (!editBtn) {
        issues.push('the new station has no Edit button');
      } else {
        editBtn.click();
        await sleep(300);
        const printerInput = document.getElementById('edit-kitchen-station-printer');
        const typeSelect = document.getElementById('edit-kitchen-station-printer-type');
        if (!printerInput) {
          issues.push('the edit dialog has no printer name field');
        } else if (!typeSelect) {
          issues.push('the edit dialog has no printer type field');
        } else {
          printerInput.value = '  Bar Test Printer  ';
          typeSelect.value = 'network';
          document.getElementById('save-kitchen-station-btn').click();
          // Wait for the save to land instead of a fixed delay.
          let saved = null;
          for (let i = 0; i < 40; i++) {
            await sleep(150);
            const after = (await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json()).stations || [];
            saved = after.find(s => s.code === code);
            if (saved && saved.printer_name === 'Bar Test Printer' && saved.printer_type === 'network') break;
          }
          if (!saved) {
            issues.push('the station disappeared after saving its printer');
          } else {
            if (saved.printer_name !== 'Bar Test Printer') {
              issues.push('the printer name was not trimmed and stored (got ' + saved.printer_name + ')');
            }
            if (saved.printer_type !== 'network') {
              issues.push('the printer type was not stored (got ' + saved.printer_type + ')');
            }
            // Wait for the list to redraw with the saved printer.
            let savedRow = null;
            for (let i = 0; i < 40; i++) {
              await sleep(150);
              savedRow = findRow();
              if (savedRow && /Bar Test Printer/.test(savedRow.textContent)) break;
            }
            if (!savedRow || !/Bar Test Printer/.test(savedRow.textContent)) {
              issues.push('the station row does not show its saved printer name');
            }
            // Validation: an over-long printer name and a bad printer type are rejected.
            const longPut = await fetch('/api/kitchen-stations/' + saved.id, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ printer_name: 'P'.repeat(121) }),
            });
            if (longPut.status !== 400) issues.push('an over-long printer name was accepted');
            const badType = await fetch('/api/kitchen-stations/' + saved.id, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ printer_type: 'not a type' }),
            });
            if (badType.status !== 400) issues.push('a bad printer type was accepted');
          }
        }
      }

      // Fallback printer: saved through the modal field, stored on the branch.
      if (fallbackInput && fallbackBtn) {
        fallbackInput.value = '  Front Fallback  ';
        fallbackBtn.click();
        let storedFallback = null;
        for (let i = 0; i < 20; i++) {
          await sleep(150);
          const payload = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
          storedFallback = payload.fallback_printer || null;
          if (storedFallback === 'Front Fallback') break;
        }
        if (storedFallback !== 'Front Fallback') {
          issues.push('the fallback printer was not saved and trimmed (got ' + storedFallback + ')');
        }
      }

      // B2: bind the temp station as the admin's default, then delete it.
      // ON DELETE SET NULL must clear the binding (All stations), not dangle.
      const listedNow = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
      const tempStation = (listedNow.stations || []).find(s => s.code === code);
      if (tempStation && adminId) {
        boundStationId = tempStation.id;
        const bind = await fetch('/api/users/' + adminId, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ default_station_id: boundStationId }),
        });
        const bindData = await bind.json();
        if (!bindData.success) {
          issues.push('could not bind the default station before delete: ' + bindData.error);
          boundStationId = null;
        }
      }

      const currentRow = findRow() || newRow;
      const del = [...currentRow.querySelectorAll('button')].find(b => /Delete/.test(b.textContent));
      if (!del) {
        issues.push('the new station has no Delete button');
      } else {
        del.click();
        await sleep(300);
        const confirm = document.getElementById('delete-confirm-modal');
        if (!confirm || getComputedStyle(confirm).display !== 'flex') {
          issues.push('delete did not ask for confirmation');
        }
        if (confirm && confirm.style.display === 'flex' && typeof confirmDelete === 'function') {
          confirmDelete();
        }
        // Wait for the row to go instead of a fixed delay.
        let stillThere = true;
        for (let i = 0; i < 40; i++) {
          await sleep(150);
          stillThere = !!findRow();
          if (!stillThere) break;
        }
        if (stillThere) issues.push('the deleted station is still listed');
        if (boundStationId) {
          // The user default is back to All (null), not a dangling station id.
          let meDefault = 'missing';
          for (let i = 0; i < 20; i++) {
            await sleep(150);
            const listedUsers = await (await fetch('/api/users', { credentials: 'include' })).json();
            const adminRow = (listedUsers.users || []).find(u => u.id === adminId);
            meDefault = adminRow ? adminRow.default_station_id : 'missing';
            if (meDefault === null) break;
          }
          if (meDefault !== null) {
            issues.push('deleting a bound station did not clear the user default (got ' + meDefault + ')');
          }
          // The KDS still loads and is never stuck on the deleted station code.
          await loadKdsStations();
          renderKitchenOrders();
          await sleep(200);
          const tabsEl = document.getElementById('kds-station-tabs');
          const activeEl = tabsEl ? tabsEl.querySelector('.kds-station-tab.active') : null;
          if (tabsEl && !tabsEl.hidden) {
            const activeCode = activeEl ? activeEl.dataset.kdsStation : null;
            const stationsAfter = (await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json()).stations || [];
            if (activeCode !== 'all' && !stationsAfter.some(s => s.code === activeCode)) {
              issues.push('the KDS is on the deleted station after the delete');
            }
          }
          setKdsStation('all');
        }
      }
    }

    // Clean up anything left behind so a failed run does not leak a station.
    const listed = await (await fetch('/api/kitchen-stations', { credentials: 'include' })).json();
    const leftover = (listed.stations || []).find(s => s.code === code);
    if (leftover) {
      await fetch('/api/kitchen-stations/' + leftover.id, { method: 'DELETE', credentials: 'include' });
    }

    const errors = notifications.filter(n => n.type === 'error');
    if (errors.length) issues.push('error toast: ' + errors.map(n => n.message).join(' | '));

    return {
      issues,
      contentWidth: content ? Math.round(content.getBoundingClientRect().width) : 0,
    };
  } finally {
    // Put the admin's default station back exactly as it was.
    if (adminId && boundStationId) {
      try {
        await fetch('/api/users/' + adminId, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ default_station_id: originalUserDefault }),
        });
      } catch (e) { /* best effort */ }
    }
    // Put the branch fallback printer back exactly as it was.
    if (defaultStationId) {
      try {
        await fetch('/api/kitchen-stations/' + defaultStationId, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ fallback_printer: originalFallback }),
        });
      } catch (e) { /* best effort */ }
    }
    window.showNotification = originalNotify;
  }
})()`;

const FIT_PROBE = `(() => {
  const issues = [];
  const modal = document.getElementById('kitchen-stations-modal');
  if (!modal) return ['modal is missing'];
  if (typeof ModalManager !== 'undefined' && !ModalManager.isOpen('kitchen-stations-modal')) {
    ModalManager.open('kitchen-stations-modal');
  }
  const content = modal.querySelector('.modal-content');
  const box = content.getBoundingClientRect();
  if (box.top < -1 || box.left < -1 || box.bottom > window.innerHeight + 1 || box.right > window.innerWidth + 1) {
    issues.push('dialog does not fit the viewport at ' + window.innerWidth + 'px');
  }
  if (box.width > window.innerWidth) issues.push('dialog is wider than the viewport at ' + window.innerWidth + 'px');
  return issues;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-stations-'));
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
      return true;
    })()`);
    await sleep(800);

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    for (const width of [1440, 1024, 768, 360]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(250);
      const fit = await evaluate(FIT_PROBE);
      for (const issue of fit || []) failures.push(issue);
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(150);

    if (failures.length) {
      console.error('Kitchen Stations check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: Manage Stations uses the shared card/header, guards the default station, adds and deletes a station, and fits 1440/1024/768/360px.');
    }
  } catch (err) {
    console.error('Kitchen Stations check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
