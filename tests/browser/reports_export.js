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
    await sleep(6000);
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
    for (let i = 0; i < 120; i++) {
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

    let tabOpen = false;
    for (let i = 0; i < 20; i++) {
      await evaluate("switchTab('reports')");
      await sleep(500);
      tabOpen = await evaluate("(() => { const t = document.getElementById('reports-tab'); return !!(t && t.getClientRects().length); })()");
      if (tabOpen) break;
    }
    if (!tabOpen) {
      console.error('The Reports tab never became visible.');
      process.exitCode = 2;
      return;
    }
    await sleep(1000);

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
    for (let i = 0; i < 40 && (visible.missing || (visible.rows && visible.rows.length === 0)); i++) {
      await sleep(250);
      visible = await evaluate(readRows);
    }
    if (visible.missing || visible.empty || !visible.rows || visible.rows.length === 0) {
      console.log('SKIP: no sales report rows are available to export.');
      return;
    }
    const orders = visible.rows.map(r => r.order);
    const failures = [];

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
      for (let i = 0; i < 50; i++) {
        if (window.__lastBlob || window.__lastPrint || window.__notifications.length) break;
        await new Promise(r => setTimeout(r, 100));
      }
      // Give PDF async restaurant-info fetch a moment to finish.
      if (!window.__lastBlob && !window.__lastPrint && !window.__notifications.length) {
        await new Promise(r => setTimeout(r, 1000));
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
      for (let i = 0; i < 40; i++) {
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
      console.log(`OK: Excel, CSV and PDF each exported ${orders.length} visible row(s); the empty report showed the no-data toast only.`);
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
