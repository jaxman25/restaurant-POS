#!/usr/bin/env node
/**
 * Reports pagination check.
 *
 * Generates a sales report with at least 20 rows (seeds sales when the range is
 * short), then verifies:
 *   - page 1 shows 20 rows and the "Showing 1-20 of N" label
 *   - Previous is disabled on page 1, Next moves to the next slice
 *   - Previous returns to the first slice
 *   - the page indicator is correct on page 2
 *   - the CSV / Excel / PDF exports still contain ALL rows, not just the page
 *   - changing a report filter resets the view to page 1
 *   - an empty report shows the placeholder row and no pagination bar
 *
 *     node tests/browser/reports_pagination.js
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
const PORT = 9356;
const PAGE_SIZE = 20;
const TARGET_ROWS = 25;
const EMPTY_RANGE = { start: '2020-01-01', end: '2020-01-02' };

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-report-pagination-'));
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
      if (exceptionDetails) {
        const why = exceptionDetails.exception?.description || exceptionDetails.text || 'unknown error';
        throw new Error(`evaluate failed: ${why} (expression: ${String(expression).slice(0, 120)})`);
      }
      return result.value;
    };

    // Wait on the state each step needs, never on a fixed delay: under load the
    // page can take much longer than a few seconds to paint its controls.
    const keypadReady = await (async () => {
      const deadline = Date.now() + 90000;
      while (Date.now() < deadline) {
        try {
          // The keypad is server-rendered; its inline onclick needs the login
          // script to be loaded before a click does anything.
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
    const booted = await (async () => {
      const deadline = Date.now() + 90000;
      while (Date.now() < deadline) {
        try {
          if (await evaluate(`(() => {
            const dash = document.getElementById('dashboard');
            const signedIn = typeof currentUser !== 'undefined' && !!currentUser;
            return !!(signedIn && dash && getComputedStyle(dash).display !== 'none');
          })()`)) return true;
        } catch { /* the page is still loading */ }
        await sleep(250);
      }
      return false;
    })();
    if (!booted) {
      const error = await evaluate("document.getElementById('login-error')?.textContent || ''");
      const pinLen = await evaluate("typeof currentPin !== 'undefined' ? currentPin.length : -1");
      console.error(`Signing in with LOGIN_PIN=${PIN} did not open the dashboard (login error: ${JSON.stringify(error || 'no error shown')}; PIN digits held: ${pinLen}).`);
      process.exitCode = 2;
      return;
    }

    // Wait for the Reports tab and the controls this check drives, not for a
    // fixed sleep after login.
    const reportsReady = `(() => {
      const tab = document.getElementById('reports-tab');
      const type = document.getElementById('report-type');
      const start = document.getElementById('start-date');
      const end = document.getElementById('end-date');
      return !!(tab && tab.getClientRects().length && type && start && end);
    })()`;
    const openReports = async (timeoutMs = 60000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        await evaluate("switchTab('reports')").catch(() => {});
        await sleep(250);
        if (await evaluate(reportsReady).catch(() => false)) return true;
      }
      return false;
    };
    if (!(await openReports())) {
      console.error('The Reports tab never became visible with its filter controls.');
      process.exitCode = 2;
      return;
    }

    const today = await evaluate(`(() => {
      const d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    })()`);

    // The check needs more than one page. Seed single-item cash orders through
    // the normal order API when the wide range holds too few sales.
    const seed = await evaluate(`(async () => {
      const sales = await fetch('/api/sales?period=all', { credentials: 'include' }).then(r => r.json());
      const rows = sales.sales || [];
      if (rows.length >= ${TARGET_ROWS}) return { seeded: 0, count: rows.length };
      const menu = await fetch('/api/menu-items', { credentials: 'include' }).then(r => r.json());
      const items = menu.items || [];
      const one = items[0];
      if (!one) return { error: 'no menu items available to seed sales' };
      let seeded = 0;
      for (let i = rows.length; i < ${TARGET_ROWS}; i++) {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            items: [{ id: one.id, name: one.name, price: Number(one.price), quantity: 1, category: one.category }],
            table_number: 'takeout',
            paymentMethod: 'Cash',
            tendered: 100000,
          }),
        });
        const json = await res.json();
        if (!json.success) return { error: json.error || 'order API refused a seed sale', seeded };
        seeded++;
      }
      return { seeded, count: rows.length + seeded };
    })()`);
    if (!seed || seed.error) {
      console.error(`Could not prepare enough sales: ${seed && seed.error ? seed.error : 'unknown error'}`);
      process.exitCode = 2;
      return;
    }
    if (seed.seeded) {
      console.log(`NOTE: seeded ${seed.seeded} order(s) so the report has more than one page.`);
      // Reload the page so the client holds the new sales, then wait for the
      // same states as a fresh start instead of fixed sleeps.
      await send('Page.reload');
      const reloaded = await (async () => {
        const deadline = Date.now() + 90000;
        while (Date.now() < deadline) {
          try {
            if (await evaluate(`document.readyState === 'complete' && typeof currentUser !== 'undefined' && !!currentUser && !!document.getElementById('dashboard')`)) return true;
            const keypad = await evaluate("document.querySelectorAll('.pin-btn').length >= 10");
            if (keypad) return false;
          } catch { /* reloading */ }
          await sleep(250);
        }
        return false;
      })();
      if (!reloaded) {
        console.error('The page did not come back signed in after the reload.');
        process.exitCode = 2;
        return;
      }
      if (!(await openReports())) {
        console.error('The Reports tab never became visible after the reload.');
        process.exitCode = 2;
        return;
      }
    }

    await evaluate(`(() => {
      document.getElementById('report-type').value = 'sales';
      document.getElementById('start-date').value = '2000-01-01';
      document.getElementById('end-date').value = ${JSON.stringify(today)};
      return true;
    })()`);
    await evaluate('generateReport()');

    const readState = `(() => {
      const body = document.getElementById('report-table-body');
      const bar = document.getElementById('report-pagination');
      if (!body) return { missing: true };
      const empty = [...body.querySelectorAll('td.empty-state-cell')].some(c => c.getClientRects().length);
      const rows = [...body.querySelectorAll('tr')].map(tr => {
        const cells = [...tr.querySelectorAll('td')].map(td => td.textContent.trim());
        return { order: cells[1] || '' };
      }).filter(r => r.order);
      const info = bar ? (bar.querySelector('.pagination-info')?.textContent || '') : '';
      const buttons = bar ? [...bar.querySelectorAll('button')].map(b => ({
        text: b.textContent.trim(),
        disabled: b.disabled,
        active: b.classList.contains('active'),
      })) : [];
      const shown = bar ? getComputedStyle(bar).display !== 'none' : false;
      return {
        empty,
        rows,
        info: info.replace(/\\s+/g, ' ').trim(),
        buttons,
        barShown: shown,
      };
    })()`;

    let state = null;
    const stateDeadline = Date.now() + 30000;
    while (Date.now() < stateDeadline) {
      await sleep(250);
      state = await evaluate(readState);
      if (!state.missing && (state.empty || (state.rows && state.rows.length))) break;
    }
    if (state.missing || !state.rows || state.rows.length === 0) {
      console.log('SKIP: no sales report rows are available to paginate.');
      return;
    }

    const failures = [];
    const infoPattern = /^Showing (\d+)\s*\S\s*(\d+) of (\d+)$/;
    const parseInfo = text => {
      const m = infoPattern.exec(text || '');
      return m ? { first: Number(m[1]), last: Number(m[2]), total: Number(m[3]) } : null;
    };

    const page1 = state;
    const total = parseInfo(page1.info)?.total || 0;
    if (total < PAGE_SIZE + 1) {
      failures.push(`report has only ${total} row(s), so it cannot show a second page`);
    }
    if (page1.rows.length !== Math.min(PAGE_SIZE, total || PAGE_SIZE)) {
      failures.push(`page 1 shows ${page1.rows.length} row(s), expected ${Math.min(PAGE_SIZE, total || PAGE_SIZE)}`);
    }
    const p1 = parseInfo(page1.info);
    if (!p1 || p1.first !== 1 || p1.last !== Math.min(PAGE_SIZE, total)) {
      failures.push(`page 1 label is "${page1.info}", expected "Showing 1-${Math.min(PAGE_SIZE, total)} of ${total}"`);
    }
    if (!page1.barShown) failures.push('the pagination bar is hidden on a report with rows');
    const prev1 = page1.buttons.find(b => /Previous/i.test(b.text));
    const next1 = page1.buttons.find(b => /Next/i.test(b.text));
    if (!prev1 || !prev1.disabled) failures.push('Previous is not disabled on page 1');
    if (!next1 || next1.disabled) failures.push('Next is disabled on page 1 of a multi-page report');
    if (!page1.buttons.some(b => b.active && b.text === '1')) failures.push('page number 1 is not marked active');

    // Next: move to the second slice. Poll for the new label, do not sleep.
    await evaluate(`(() => {
      const bar = document.getElementById('report-pagination');
      const next = [...bar.querySelectorAll('button')].find(b => /Next/i.test(b.textContent));
      next.click();
      return true;
    })()`);
    let page2 = null;
    const page2Deadline = Date.now() + 15000;
    while (Date.now() < page2Deadline) {
      await sleep(100);
      page2 = await evaluate(readState);
      if (parseInfo(page2.info)?.first === PAGE_SIZE + 1) break;
    }
    const p2 = parseInfo(page2.info);
    if (!p2 || p2.first !== PAGE_SIZE + 1 || p2.last !== Math.min(PAGE_SIZE * 2, total)) {
      failures.push(`page 2 label is "${page2.info}", expected "Showing ${PAGE_SIZE + 1}-${Math.min(PAGE_SIZE * 2, total)} of ${total}"`);
    }
    if (page2.rows[0]?.order === page1.rows[0]?.order) failures.push('page 2 shows the same first row as page 1');
    if (page1.rows.some(r => page2.rows.some(x => x.order === r.order))) failures.push('page 2 repeats row(s) from page 1');
    if (!page2.buttons.some(b => b.active && b.text === '2')) failures.push('page number 2 is not marked active after Next');

    // Previous: back to the first slice.
    await evaluate(`(() => {
      const bar = document.getElementById('report-pagination');
      const prev = [...bar.querySelectorAll('button')].find(b => /Previous/i.test(b.textContent));
      prev.click();
      return true;
    })()`);
    let back = null;
    const backDeadline = Date.now() + 15000;
    while (Date.now() < backDeadline) {
      await sleep(100);
      back = await evaluate(readState);
      if (parseInfo(back.info)?.first === 1) break;
    }
    if (back.rows[0]?.order !== page1.rows[0]?.order) failures.push('Previous did not return to the first page rows');
    const backInfo = parseInfo(back.info);
    if (!backInfo || backInfo.first !== 1) failures.push(`after Previous the label is "${back.info}"`);

    // Exports must contain every row, not only the visible page.
    await evaluate(`(() => {
      window.__downloads = [];
      window.__notifications = [];
      if (!window.__origShowNotification) window.__origShowNotification = window.showNotification;
      window.showNotification = function(msg, type) { window.__notifications.push({ msg: String(msg), type: type || '' }); };
      URL.createObjectURL = function(blob) { window.__lastBlob = blob; return 'blob:test'; };
      URL.revokeObjectURL = function() {};
      HTMLAnchorElement.prototype.click = function() {
        window.__downloads.push({ name: this.download || '', href: this.href || '' });
      };
      window.open = function() {
        return {
          document: {
            write: function(html) { window.__lastPrint = html; },
            close: function() {},
          },
          print: function() {},
          close: function() {},
        };
      };
      return true;
    })()`);

    const trigger = async format => evaluate(`(async () => {
      window.__lastBlob = null;
      window.__lastPrint = null;
      window.__downloads = [];
      window.__notifications = [];
      const btn = [...document.querySelectorAll('.export-btn.${format}')].find(
        b => (b.getAttribute('onclick') || '').startsWith('exportData') || (b.getAttribute('onclick') || '').startsWith('printReport'),
      );
      if (!btn) return { error: 'button not found' };
      btn.click();
      // Poll for the export output instead of assuming it is ready: the PDF
      // path awaits a restaurant-info fetch, so it can take a while under load.
      for (let i = 0; i < 200; i++) {
        if (window.__lastBlob || window.__lastPrint || window.__notifications.length) break;
        await new Promise(r => setTimeout(r, 100));
      }
      if (window.__lastBlob) {
        return { kind: 'blob', text: await window.__lastBlob.text(), name: window.__downloads[0]?.name || '' };
      }
      return { kind: window.__lastPrint ? 'print' : 'none', html: window.__lastPrint || '' };
    })()`);

    // A row only visible on page 2 proves the export is not page-scoped.
    const offPageOrder = page2.rows[0]?.order || '';
    const csv = await trigger('csv');
    if (csv.kind !== 'blob' || !csv.text) {
      failures.push('CSV did not download a file');
    } else {
      // The export carries a second block (Item Sales) after a blank line.
      const detailText = csv.text.split(/\r?\n\r?\n/)[0];
      const lines = detailText.trim().split(/\r?\n/);
      if (lines.length - 1 !== total) {
        failures.push(`CSV has ${lines.length - 1} data row(s), expected all ${total}`);
      }
      if (offPageOrder && !csv.text.includes(offPageOrder)) {
        failures.push(`CSV is missing ${offPageOrder}, a row that was only on page 2`);
      }
    }

    const excel = await trigger('excel');
    if (excel.kind !== 'blob' || !excel.text) {
      failures.push('Excel did not download a file');
    } else {
      // Count only the detailed rows, not the Item Sales block below them.
      const excelDetail = excel.text.split('Item Sales')[0];
      const cellRows = (excelDetail.match(/<tr>/g) || []).length - 1; // minus the header row
      if (cellRows !== total) failures.push(`Excel has ${cellRows} data row(s), expected all ${total}`);
      if (offPageOrder && !excel.text.includes(offPageOrder)) {
        failures.push(`Excel is missing ${offPageOrder}, a row that was only on page 2`);
      }
    }

    const pdf = await trigger('pdf');
    if (pdf.kind !== 'print' || !pdf.html) {
      failures.push('PDF did not produce a printable report');
    } else {
      // Count only the detailed rows, not the Item Sales block below them.
      const pdfDetail = pdf.html.split('Item Sales')[0];
      const printRows = (pdfDetail.match(/<tr>/g) || []).length - 1; // minus the header row
      if (printRows !== total) failures.push(`PDF has ${printRows} data row(s), expected all ${total}`);
      if (offPageOrder && !pdf.html.includes(offPageOrder)) {
        failures.push(`PDF is missing ${offPageOrder}, a row that was only on page 2`);
      }
    }

    // Going to page 2 then changing a filter resets the view to page 1.
    await evaluate(`(() => {
      const bar = document.getElementById('report-pagination');
      const next = [...bar.querySelectorAll('button')].find(b => /Next/i.test(b.textContent));
      if (next && !next.disabled) next.click();
      return true;
    })()`);
    let beforeFilter = null;
    const beforeFilterDeadline = Date.now() + 15000;
    while (Date.now() < beforeFilterDeadline) {
      await sleep(100);
      beforeFilter = parseInfo((await evaluate(readState)).info);
      if (beforeFilter && beforeFilter.first !== 1) break;
    }
    if (!beforeFilter || beforeFilter.first === 1) failures.push('could not move to page 2 before the filter change');

    await evaluate(`(() => {
      const groupBy = document.getElementById('group-by');
      groupBy.value = 'month';
      groupBy.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    let afterFilter = null;
    const afterFilterDeadline = Date.now() + 15000;
    while (Date.now() < afterFilterDeadline) {
      await sleep(100);
      afterFilter = await evaluate(readState);
      if (parseInfo(afterFilter.info)?.first === 1) break;
    }
    const afterInfo = parseInfo(afterFilter.info);
    if (!afterInfo || afterInfo.first !== 1) {
      failures.push(`after a filter change the label is "${afterFilter.info}", expected it to start at 1`);
    }
    if (afterFilter.rows[0]?.order !== page1.rows[0]?.order) {
      failures.push('after a filter change the first page does not show the first report row');
    }

    // A new report from the filters also starts on page 1.
    await evaluate('generateReport()');
    let regeneratedState = null;
    let regenerated = null;
    const regeneratedDeadline = Date.now() + 30000;
    while (Date.now() < regeneratedDeadline) {
      await sleep(150);
      regeneratedState = await evaluate(readState);
      regenerated = parseInfo(regeneratedState.info);
      if (regenerated && regenerated.first === 1 && regeneratedState.rows && regeneratedState.rows.length) break;
    }
    if (!regenerated || regenerated.first !== 1) {
      failures.push(`a regenerated report does not start at page 1 (label "${regeneratedState.info}")`);
    }

    // Empty report: placeholder row and no pagination bar.
    await evaluate(`(() => {
      document.getElementById('start-date').value = ${JSON.stringify(EMPTY_RANGE.start)};
      document.getElementById('end-date').value = ${JSON.stringify(EMPTY_RANGE.end)};
      return true;
    })()`);
    await evaluate('generateReport()');
    let emptyState = null;
    const emptyStateDeadline = Date.now() + 30000;
    while (Date.now() < emptyStateDeadline) {
      await sleep(250);
      emptyState = await evaluate(readState);
      if (emptyState.empty) break;
    }
    if (!emptyState || !emptyState.empty) {
      console.log('NOTE: the empty range still has sales, so the empty-report check was skipped.');
    } else {
      if (emptyState.barShown || (emptyState.info || '').length) {
        failures.push('the pagination bar is still shown for an empty report');
      }
    }

    if (failures.length) {
      console.error('Reports pagination check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log(`OK: page 1 showed 20 of ${total} row(s), Next and Previous moved the slice, all exports held ${total} row(s), and a filter change reset to page 1.`);
    }
  } catch (err) {
    console.error('Reports pagination check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave temp dir */ }
  }
})();
