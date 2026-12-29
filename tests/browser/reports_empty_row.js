#!/usr/bin/env node
/**
 * Reports no-data row check.
 *
 * Generating a report for a range with no sales has to leave a visible
 * placeholder in the Detailed Data table, not an empty table body. This logs in,
 * picks a range that holds no sales, generates the report and measures the row.
 *
 * Needs the app running; it launches its own headless Chrome, so there is
 * nothing to install:
 *
 *     python run.py            # in another terminal
 *     node tests/browser/reports_empty_row.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH,
 * LOGIN_PIN (default 11111111, the development admin PIN).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9347;
// Far enough back that a live database is unlikely to hold a sale in it; the
// check skips itself if one turns up.
const RANGE = { start: '2020-01-01', end: '2020-01-02' };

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-reports-'));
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
      if (exceptionDetails) throw new Error(exceptionDetails.text);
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

    // Log in the way a cashier would: tap the PIN on the keypad, then Login. The
    // tabs only lay out once the dashboard is really up.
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

    // The report filters the sales list in the page, so ask the same endpoint
    // whether the chosen range is really empty.
    const salesInRange = await evaluate(`(async () => {
      const res = await fetch('/api/sales?period=all', { credentials: 'include' });
      if (!res.ok) return -1;
      const data = await res.json();
      const start = new Date(${JSON.stringify(RANGE.start)});
      const end = new Date(${JSON.stringify(RANGE.end)});
      end.setHours(23, 59, 59, 999);
      return (data.sales || []).filter(sale => {
        const when = new Date(sale.timestamp);
        return when >= start && when <= end;
      }).length;
    })()`);
    if (salesInRange !== 0) {
      console.log(`SKIP: ${salesInRange} sale(s) already fall in ${RANGE.start}..${RANGE.end}, so the range is not empty.`);
      return;
    }

    // The tab has to be laid out before its cells can have a box; the first
    // switch in a slow boot can land while the dashboard is still settling.
    let tabOpen = false;
    for (let i = 0; i < 20; i++) {
      await evaluate("switchTab('reports')");
      await sleep(500);
      tabOpen = await evaluate("(() => { const t = document.getElementById('reports-tab'); return !!(t && t.getClientRects().length); })()");
      if (tabOpen) break;
    }
    if (!tabOpen) {
      console.error('The Reports tab never became visible, so the table could not be measured.');
      process.exitCode = 2;
      return;
    }
    await sleep(1000);
    await evaluate(`(() => {
      document.getElementById('start-date').value = ${JSON.stringify(RANGE.start)};
      document.getElementById('end-date').value = ${JSON.stringify(RANGE.end)};
      return true;
    })()`);
    await evaluate('generateReport()');

    const read = `(() => {
      const body = document.getElementById('report-table-body');
      if (!body) return { missing: true };
      const cell = [...body.querySelectorAll('td.empty-state-cell')].find(c => c.getClientRects().length);
      if (!cell) return { rows: body.querySelectorAll('tr').length, html: body.innerHTML.slice(0, 120) };
      const cs = getComputedStyle(cell);
      const box = cell.getBoundingClientRect();
      return {
        rows: body.querySelectorAll('tr').length,
        text: cell.textContent.trim(),
        padding: cs.padding,
        color: cs.color,
        background: cs.backgroundColor,
        align: cs.textAlign,
        width: Math.round(box.width),
        height: Math.round(box.height),
        visible: !!cell.offsetParent,
      };
    })()`;

    let state = await evaluate(read);
    for (let i = 0; i < 40 && (state.missing || !state.text); i++) {
      await sleep(250);
      state = await evaluate(read);
    }

    const failures = [];
    if (state.missing) {
      failures.push('the report table body never appeared');
    } else if (!state.text) {
      failures.push(`the table has ${state.rows} row(s) and no visible placeholder (${state.html || 'empty'})`);
    } else {
      if (state.text !== 'No data to display') failures.push(`placeholder reads "${state.text}"`);
      if (state.rows !== 1) failures.push(`the table kept ${state.rows} rows, expected only the placeholder`);
      if (!state.visible) failures.push('the placeholder row is not visible');
      if (state.padding !== '30px') failures.push(`padding is ${state.padding}, expected 30px`);
      if (state.background !== 'rgb(250, 251, 252)') failures.push(`background is ${state.background}, expected rgb(250, 251, 252)`);
      if (state.align !== 'center') failures.push(`text-align is ${state.align}, expected center`);
      if (state.width < 300) failures.push(`the row is only ${state.width}px wide, so it does not span the table`);
    }

    if (failures.length) {
      console.error('Reports no-data row check failed:');
      failures.forEach(f => console.error(f));
      process.exitCode = 1;
    } else {
      console.log(`OK: the reports table shows its placeholder for ${RANGE.start}..${RANGE.end} (${state.width}x${state.height}).`);
    }
  } catch (err) {
    console.error('Reports check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    // Windows keeps the profile's lock files open briefly after the kill.
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
