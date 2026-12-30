#!/usr/bin/env node
/**
 * Kitchen Display print check.
 *
 * Renders a kitchen card with items stored as a JSON string, clicks its Print
 * button, and checks that a kitchen ticket preview is written with the order
 * number, items and quantity, Takeout label, server and time. No error toast
 * should appear. Also checks the direct call with stringified items.
 *
 * Per-station printer routing: a two-station order opens two previews, each
 * with its station header and only its lines; a station with no printer uses
 * the branch fallback printer; a single-station order prints one ticket as
 * today; the print button tooltip names the printer. The branch's printer
 * setup is saved and put back at the end.
 *
 * Printing is a browser preview only; physical printer output is not verified.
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
      const json = async (response) => response.json();

      // Save the branch's printer setup and put it back in finally, so this
      // check never leaves printers behind for the other checks.
      const listed = await json(await fetch('/api/kitchen-stations', { credentials: 'include' }));
      const stations = (listed.stations || []).filter(s => s.is_active);
      const originalFallback = listed.fallback_printer || null;
      const originalPrinters = {};
      for (const s of listed.stations || []) {
        originalPrinters[s.id] = {
          printer_name: s.printer_name || null,
          printer_type: s.printer_type || 'default',
        };
      }
      const defaultStation = stations.find(s => s.is_default) || stations[0];
      const stationA = stations.find(s => s.id !== defaultStation.id) || stations[0];
      const stationB = stations.find(s => s.id !== stationA.id) || defaultStation;
      const putStation = async (station, body) => {
        const res = await fetch('/api/kitchen-stations/' + station.id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(body),
        });
        const payload = await json(res);
        if (!res.ok || payload.success === false) {
          throw new Error('PUT station ' + station.id + ' failed: ' + (payload.error || res.status));
        }
        return payload;
      };
      // Put every station's printer fields and the branch fallback printer
      // back exactly as captured, then read them back to prove it. A failed
      // restore is reported as a check failure, never silently ignored.
      let restoreDone = false;
      let restoreErrors = [];
      const restorePrinters = async () => {
        if (restoreDone) return [];
        const errors = [];
        for (const s of listed.stations || []) {
          try {
            await putStation(s, originalPrinters[s.id]);
          } catch (e) {
            errors.push('station ' + s.id + ' printer: ' + e.message);
          }
        }
        try {
          const current = await json(await fetch('/api/kitchen-stations', { credentials: 'include' }));
          const live = current.stations || [];
          const anchor = live.find(s => s.is_default) || live[0] || defaultStation;
          if (anchor) await putStation(anchor, { fallback_printer: originalFallback });
        } catch (e) {
          errors.push('fallback printer: ' + e.message);
        }
        try {
          const after = await json(await fetch('/api/kitchen-stations', { credentials: 'include' }));
          const afterFallback = after.fallback_printer || null;
          if (afterFallback !== originalFallback) {
            errors.push('fallback printer is still ' + JSON.stringify(afterFallback));
          }
          for (const s of listed.stations || []) {
            const now = (after.stations || []).find(x => x.id === s.id);
            if (!now) continue;
            const want = originalPrinters[s.id];
            if ((now.printer_name || null) !== want.printer_name
              || (now.printer_type || 'default') !== want.printer_type) {
              errors.push('station ' + s.id + ' printer was not restored');
            }
          }
        } catch (e) {
          errors.push('could not verify the printer restore: ' + e.message);
        }
        restoreErrors = errors;
        if (!errors.length) restoreDone = true;
        return errors;
      };

      let outcome = null;
      try {
        setKdsStation('all');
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

        // Per-station printers: station A has its own printer, station B has
        // none and must use the branch fallback printer.
        await putStation(stationA, { printer_name: 'Grill Printer', printer_type: 'default' });
        await putStation(stationB, { printer_name: null });
        await putStation(defaultStation, { fallback_printer: 'Fallback Printer' });

        // A two-station order opens two previews, each with its station header
        // and only its own lines.
        const beforeSplit = opened.length;
        await printKitchenTicket({
          id: 997,
          table: 'Table 2',
          items: JSON.stringify([
            { name: 'Nyama Choma', quantity: 1, station_code: stationA.code, station_name: stationA.name },
            { name: 'Coke', quantity: 2, station_code: stationB.code, station_name: stationB.name },
          ]),
          staff: 'Test Server',
          time: '10:10 AM',
        });
        await waitOpened(beforeSplit + 2);
        const splitA = opened[beforeSplit] ? opened[beforeSplit].html : '';
        const splitB = opened[beforeSplit + 1] ? opened[beforeSplit + 1].html : '';

        // A single-station order prints one ticket as today.
        const beforeSingle = opened.length;
        await printKitchenTicket({
          id: 996,
          table: 'Table 3',
          items: JSON.stringify([
            { name: 'Ugali', quantity: 1, station_code: stationA.code, station_name: stationA.name },
            { name: 'Sukuma', quantity: 1, station_code: stationA.code, station_name: stationA.name },
          ]),
          staff: 'Test Server',
          time: '10:20 AM',
        });
        await waitOpened(beforeSingle + 1);
        const singleTicket = opened[beforeSingle] ? opened[beforeSingle].html : '';

        // The print button tooltip names the printer the paper goes to.
        await loadKdsStations();
        const mixedOrder = {
          id: 995,
          order_number: 995,
          table_number: 'Table 9',
          status: 'new',
          station_status: {},
          items: [
            { name: 'Nyama Choma', quantity: 1, station_code: stationA.code, station_name: stationA.name },
            { name: 'Coke', quantity: 1, station_code: stationB.code, station_name: stationB.name },
          ],
          time: '10:30 AM',
          created_by: 'Tooltip Check',
        };
        kitchenOrders = [mixedOrder];
        setKdsStation(stationA.code);
        await sleep(150);
        const stationCard = document.querySelector('.kitchen-order-card');
        const stationBtn = stationCard ? stationCard.querySelector('.kitchen-order-actions .btn-info') : null;
        const stationTitle = stationBtn ? (stationBtn.getAttribute('title') || '') : '';
        setKdsStation('all');
        await sleep(150);
        const allCard = document.querySelector('.kitchen-order-card');
        const allBtn = allCard ? allCard.querySelector('.kitchen-order-actions .btn-info') : null;
        const allTitle = allBtn ? (allBtn.getAttribute('title') || '') : '';

        outcome = {
          notifications,
          cardTicket,
          directTicket,
          variantTicket,
          splitA,
          splitB,
          singleTicket,
          stationTitle,
          allTitle,
          openedTotal: opened.length,
          stationNameA: stationA.name,
          stationNameB: stationB.name,
          restoreErrors: [],
        };
        await restorePrinters();
        return outcome;
      } finally {
        try { await restorePrinters(); } catch (e) { restoreErrors = restoreErrors.concat('restore threw: ' + e.message); }
        if (outcome) outcome.restoreErrors = restoreErrors;
        setKdsStation('all');
        await sleep(100);
        kitchenOrders = origKitchen;
        renderKitchenOrders();
        window.open = origOpen;
        window.showNotification = origNotify;
      }
    })()`);

    const failures = [];
    const {
      cardTicket, directTicket, variantTicket, splitA, splitB, singleTicket,
      stationTitle, allTitle, openedTotal, stationNameA, stationNameB, notifications,
      restoreErrors,
    } = result;
    (restoreErrors || []).forEach(e => failures.push('printer cleanup: ' + e));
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

    // Split print: one preview per station, station header and only its lines.
    if (!splitA || !splitB) {
      failures.push('a two-station order did not open two print previews');
    } else {
      if (!new RegExp('Station:<\\/strong>\\s*' + stationNameA).test(splitA)) {
        failures.push('the first split preview is missing its station header (' + stationNameA + ')');
      }
      if (!/1x Nyama Choma/.test(splitA)) failures.push('the first split preview is missing its station line');
      if (/Coke/.test(splitA)) failures.push('the first split preview includes a line from the other station');
      if (!/Printer:<\/strong>\s*Grill Printer/.test(splitA)) {
        failures.push('the first split preview does not name the station printer (Grill Printer)');
      }
      if (!new RegExp('Station:<\\/strong>\\s*' + stationNameB).test(splitB)) {
        failures.push('the second split preview is missing its station header (' + stationNameB + ')');
      }
      if (!/2x Coke/.test(splitB)) failures.push('the second split preview is missing its station line');
      if (/Nyama Choma/.test(splitB)) failures.push('the second split preview includes a line from the other station');
      if (!/Printer:<\/strong>\s*Fallback Printer/.test(splitB)) {
        failures.push('a station with no printer did not use the fallback printer');
      }
    }
    if (openedTotal !== 6) {
      failures.push('expected 6 print previews (3 plain, 2 split, 1 single-station), got ' + openedTotal);
    }
    if (!singleTicket) {
      failures.push('a single-station order did not open a preview');
    } else {
      if (!/1x Ugali/.test(singleTicket) || !/1x Sukuma/.test(singleTicket)) {
        failures.push('the single-station ticket is missing one of its lines');
      }
      if (/Station:/.test(singleTicket)) failures.push('the single-station ticket gained a station header');
      if (/Printer:/.test(singleTicket)) failures.push('the single-station ticket gained a printer line');
    }
    // Tooltip names the printer on the print button.
    if (!/Grill Printer/.test(stationTitle)) {
      failures.push('the station view print tooltip does not name the station printer (got "' + stationTitle + '")');
    }
    if (!/Grill Printer/.test(allTitle) || !/Fallback Printer/.test(allTitle)) {
      failures.push('the All view print tooltip does not name both printers (got "' + allTitle + '")');
    }
    if (exceptions.length) {
      failures.push('page exceptions: ' + exceptions.join(' | '));
    }

    if (failures.length) {
      console.error('Kitchen print check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log('OK: kitchen print opens the ticket preview, splits a two-station order per station with the station header, uses the fallback printer and names the printer in the tooltip.');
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
