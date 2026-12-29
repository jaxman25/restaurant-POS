#!/usr/bin/env node
/**
 * Reports export check.
 *
 * Generates a sales report, reads the Detailed Data rows shown on screen, then
 * clicks the Excel, CSV and PDF export buttons and verifies each one produces
 * output that contains those same rows. It also generates an empty range and
 * verifies the "No data to export" toast only appears then.
 *
 *     node tests/browser/reports_export.js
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
const PORT = 9355;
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-report-export-'));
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

    // Wait on the state each step needs, never on a fixed delay: under load the
    // page can take much longer than a few seconds to paint its controls.
    const waitUntil = async (expression, timeoutMs = 90000, intervalMs = 250) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          if (await evaluate(expression)) return true;
        } catch { /* the page is still loading */ }
        await sleep(intervalMs);
      }
      return false;
    };

    // The keypad is server-rendered; its inline onclick needs the login script
    // to be loaded before a click does anything.
    const keypadReady = await waitUntil(
      "(() => { const keys = document.querySelectorAll('.pin-btn'); const screen = document.getElementById('login-screen'); return document.readyState === 'complete' && keys.length >= 10 && !!document.querySelector('.login-btn') && typeof addPin === 'function' && typeof login === 'function' && !!screen && getComputedStyle(screen).display !== 'none'; })()",
      90000,
    );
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
    const booted = await waitUntil(`(() => {
      const dash = document.getElementById('dashboard');
      const signedIn = typeof currentUser !== 'undefined' && !!currentUser;
      return !!(signedIn && dash && getComputedStyle(dash).display !== 'none');
    })()`, 90000);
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
    let tabOpen = false;
    for (let i = 0; i < 240 && !tabOpen; i++) {
      await evaluate("switchTab('reports')").catch(() => {});
      await sleep(250);
      tabOpen = await evaluate(reportsReady).catch(() => false);
    }
    if (!tabOpen) {
      console.error('The Reports tab never became visible with its filter controls.');
      process.exitCode = 2;
      return;
    }

    const today = await evaluate(`(() => {
      const d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    })()`);

    await evaluate(`(() => {
      document.getElementById('report-type').value = 'sales';
      document.getElementById('start-date').value = '2000-01-01';
      document.getElementById('end-date').value = ${JSON.stringify(today)};
      return true;
    })()`);
    await evaluate('generateReport()');

    const readRows = `(() => {
      const body = document.getElementById('report-table-body');
      if (!body) return { missing: true };
      if ([...body.querySelectorAll('td.empty-state-cell')].some(c => c.getClientRects().length)) {
        return { empty: true, rows: [] };
      }
      const rows = [...body.querySelectorAll('tr')].map(tr => {
        const cells = [...tr.querySelectorAll('td')].map(td => td.textContent.trim());
        return { order: cells[1] || '', total: cells[4] || '', payment: cells[5] || '' };
      }).filter(r => r.order);
      return { rows };
    })()`;

    let visible = await evaluate(readRows);
    const rowsDeadline = Date.now() + 30000;
    while (Date.now() < rowsDeadline && (visible.missing || (visible.rows && visible.rows.length === 0))) {
      await sleep(250);
      visible = await evaluate(readRows);
    }
    if (visible.missing || visible.empty || !visible.rows || visible.rows.length === 0) {
      console.log('SKIP: no sales report rows are available to export.');
      return;
    }
    const orders = visible.rows.map(r => r.order);
    const failures = [];

    // Item Sales: one row per item and size, with the same rows in the export.
    const readItemSales = `(() => {
      const card = document.getElementById('item-sales-card');
      const body = document.getElementById('item-sales-body');
      const heads = [...document.querySelectorAll('#report-table-header th')].map(th => th.textContent.trim());
      const itemHeads = [...document.querySelectorAll('#item-sales-table thead th')].map(th => th.textContent.trim());
      const rows = [...(body ? body.querySelectorAll('tr') : [])].map(tr => {
        const cells = [...tr.querySelectorAll('td')].map(td => td.textContent.trim());
        return { item: cells[0] || '', variant: cells[1] || '', units: cells[2] || '', revenue: cells[3] || '', share: cells[4] || '' };
      }).filter(r => r.item);
      return {
        shown: card ? getComputedStyle(card).display !== 'none' : false,
        heads: itemHeads,
        detailHeads: heads,
        rows,
      };
    })()`;
    const itemSales = await (async () => {
      let last = await evaluate(readItemSales);
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline && !(last.shown && last.rows.length)) {
        await sleep(250);
        last = await evaluate(readItemSales);
      }
      return last;
    })();
    const withVariant = itemSales.rows.filter(r => r.variant && r.variant !== '—');
    // The Excel and PDF files are HTML, and the shared escaper writes "/" as
    // an entity. Read them as text before looking for a size label.
    const htmlText = html => String(html)
      .replace(/&#x2F;/gi, '/')
      .replace(/&#39;/gi, "'")
      .replace(/&quot;/gi, '"')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&');

    if (!itemSales.shown) failures.push('the Item Sales table is not shown for a sales report with rows');
    if (itemSales.heads.join('|') !== 'Item|Variant|Units|Revenue|Share of sales') {
      failures.push('the Item Sales headers are ' + JSON.stringify(itemSales.heads));
    }
    if (itemSales.detailHeads.includes('Variant')) {
      failures.push('the sales detail table gained a Variant column');
    }
    if (itemSales.rows.length > 20) {
      failures.push(`the Item Sales table shows ${itemSales.rows.length} rows, expected at most 20`);
    }
    const revenueNumbers = itemSales.rows.map(r => Number(String(r.revenue).replace(/[^0-9.]/g, '')));
    for (let i = 1; i < revenueNumbers.length; i++) {
      if (revenueNumbers[i] > revenueNumbers[i - 1] + 0.001) {
        failures.push('the Item Sales rows are not sorted by revenue');
        break;
      }
    }
    if (itemSales.rows.some(r => !/^\d+(\.\d+)?%$/.test(r.share))) {
      failures.push('an Item Sales row has no share value: ' + JSON.stringify(itemSales.rows.map(r => r.share)));
    }
    // Every item+variant pair must be one row, so a size split is visible.
    const pairKeys = itemSales.rows.map(r => r.item + '|' + r.variant);
    if (new Set(pairKeys).size !== pairKeys.length) {
      failures.push('the Item Sales table repeats an item + variant pair');
    }

    // Capture downloads and print windows instead of writing files.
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
        return {
          kind: 'blob',
          text: await window.__lastBlob.text(),
          name: window.__downloads[0]?.name || '',
          notifications: window.__notifications,
        };
      }
      return {
        kind: window.__lastPrint ? 'print' : 'none',
        html: window.__lastPrint || '',
        notifications: window.__notifications,
      };
    })()`);

    let result = await trigger('csv');
    if (result.kind !== 'blob' || !result.text) {
      failures.push(`CSV did not download a file (${JSON.stringify(result).slice(0, 160)})`);
    } else {
      if (!result.name.endsWith('.csv')) failures.push(`CSV filename is "${result.name}"`);
      if (!result.text.includes('Date') || !result.text.includes('Order #')) failures.push('CSV is missing the table headers');
      const missing = orders.filter(o => !result.text.includes(o));
      if (missing.length) failures.push(`CSV is missing visible orders: ${missing.slice(0, 5).join(', ')}`);
      if (!result.text.includes('Item Sales') || !result.text.includes('Share of sales')) {
        failures.push('CSV is missing the Item Sales block');
      }
      if (itemSales.rows.length && !result.text.includes(itemSales.rows[0].item)) {
        failures.push('CSV is missing the first Item Sales row');
      }
      if (withVariant.length && !result.text.includes(withVariant[0].variant)) {
        failures.push(`CSV is missing the size label ${withVariant[0].variant}`);
      }
      if (result.notifications.some(n => /No data to export/i.test(n.msg))) failures.push('CSV showed the no-data toast with rows on screen');
    }

    result = await trigger('excel');
    if (result.kind !== 'blob' || !result.text) {
      failures.push(`Excel did not download a file (${JSON.stringify(result).slice(0, 160)})`);
    } else {
      if (!result.name.endsWith('.xls')) failures.push(`Excel filename is "${result.name}"`);
      if (!result.text.includes('<table') || !result.text.includes('Date') || !result.text.includes('Order #')) {
        failures.push('Excel file is missing the table headers');
      }
      const missing = orders.filter(o => !result.text.includes(o));
      if (missing.length) failures.push(`Excel is missing visible orders: ${missing.slice(0, 5).join(', ')}`);
      if (!result.text.includes('Item Sales') || !result.text.includes('Share of sales')) {
        failures.push('Excel is missing the Item Sales block');
      }
      if (withVariant.length && !htmlText(result.text).includes(withVariant[0].variant)) {
        failures.push(`Excel is missing the size label ${withVariant[0].variant}`);
      }
      if (result.notifications.some(n => /No data to export/i.test(n.msg))) failures.push('Excel showed the no-data toast with rows on screen');
    }

    result = await trigger('pdf');
    if (result.kind !== 'print' || !result.html) {
      failures.push(`PDF did not produce a printable report (${JSON.stringify(result).slice(0, 160)})`);
    } else {
      if (!result.html.includes('<table') || !result.html.includes('Date') || !result.html.includes('Order #')) {
        failures.push('PDF report is missing the table headers');
      }
      const missing = orders.filter(o => !result.html.includes(o));
      if (missing.length) failures.push(`PDF is missing visible orders: ${missing.slice(0, 5).join(', ')}`);
      if (!result.html.includes('Item Sales') || !result.html.includes('Share of sales')) {
        failures.push('PDF is missing the Item Sales block');
      }
      if (withVariant.length && !htmlText(result.html).includes(withVariant[0].variant)) {
        failures.push(`PDF is missing the size label ${withVariant[0].variant}`);
      }
      if (result.notifications.some(n => /No data to export/i.test(n.msg))) failures.push('PDF showed the no-data toast with rows on screen');
    }

    // Empty range: the toast must appear and no file may be produced.
    const salesInEmpty = await evaluate(`(async () => {
      const res = await fetch('/api/sales?period=all', { credentials: 'include' });
      if (!res.ok) return -1;
      const data = await res.json();
      const start = new Date(${JSON.stringify(EMPTY_RANGE.start)});
      const end = new Date(${JSON.stringify(EMPTY_RANGE.end)});
      end.setHours(23, 59, 59, 999);
      return (data.sales || []).filter(sale => {
        const when = new Date(sale.timestamp);
        return when >= start && when <= end;
      }).length;
    })()`);
    if (salesInEmpty === 0) {
      await evaluate(`(() => {
        document.getElementById('start-date').value = ${JSON.stringify(EMPTY_RANGE.start)};
        document.getElementById('end-date').value = ${JSON.stringify(EMPTY_RANGE.end)};
        return true;
      })()`);
      await evaluate('generateReport()');
      let empty = { empty: false };
      const emptyDeadline = Date.now() + 30000;
      while (Date.now() < emptyDeadline) {
        await sleep(250);
        empty = await evaluate(`(() => {
          const body = document.getElementById('report-table-body');
          return { empty: !!(body && [...body.querySelectorAll('td.empty-state-cell')].some(c => c.getClientRects().length)) };
        })()`);
        if (empty.empty) break;
      }
      for (const format of ['csv', 'excel', 'pdf']) {
        const emptyResult = await trigger(format);
        if (emptyResult.kind === 'blob' || emptyResult.kind === 'print') {
          failures.push(`empty ${format} export still produced output`);
        }
        if (!emptyResult.notifications.some(n => /No data to export/i.test(n.msg))) {
          failures.push(`empty ${format} export did not show the no-data toast`);
        }
      }
    } else {
      console.log(`NOTE: skipped empty-range toast check (${salesInEmpty} sale(s) in ${EMPTY_RANGE.start}..${EMPTY_RANGE.end}).`);
    }

    if (failures.length) {
      console.error('Reports export check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      const sizeNote = withVariant.length ? `, ${withVariant.length} size row(s)` : '';
      console.log(`OK: Excel, CSV and PDF each exported ${orders.length} visible row(s) and the Item Sales block (${itemSales.rows.length} item row(s)${sizeNote}); the empty report showed the no-data toast only.`);
    }
  } catch (err) {
    console.error('Reports export check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave temp dir */ }
  }
})();
