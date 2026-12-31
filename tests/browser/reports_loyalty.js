#!/usr/bin/env node
/**
 * Loyalty report check (Step 6).
 *
 * Verifies the new Reports tab report type:
 *   - the real endpoint answers with a summary, by_month, top_customers and ledger
 *   - the filter bar shows the Loyalty type and the date range
 *   - generating the report draws the stats cards, the ledger table with
 *     20-row pagination, both charts and the Top Loyalty Customers table
 *   - the Top Loyalty Customers rows are in the shared export block store
 *   - Next moves to page 2 (5 remaining rows) and Previous is disabled on 1
 *
 * The report fetch is stubbed with deterministic rows; the endpoint itself is
 * checked with a real request first.
 *
 *     node tests/browser/reports_loyalty.js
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
const PORT = 9391;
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
  const today = (() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();

  // The real endpoint: summary, monthly rows, top customers and ledger.
  const real = await fetch('/api/reports/loyalty?start_date=2000-01-01&end_date=' + today, {
    credentials: 'include',
  }).then(r => r.json());
  if (!real.success) {
    issues.push('the loyalty report endpoint failed: ' + (real.error || 'unknown'));
  } else {
    const rep = real.report || {};
    if (!rep.summary) issues.push('the endpoint did not return a summary');
    else if (typeof rep.summary.outstanding_points !== 'number') {
      issues.push('the summary has no outstanding_points number');
    }
    if (!Array.isArray(rep.by_month)) issues.push('the endpoint did not return a by_month list');
    if (!Array.isArray(rep.top_customers)) issues.push('the endpoint did not return a top_customers list');
    if (!Array.isArray(rep.ledger)) issues.push('the endpoint did not return a ledger list');
  }

  if (typeof switchTab === 'function') switchTab('reports');
  await sleep(400);

  const filters = document.querySelector('.report-filters');
  if (!filters || getComputedStyle(filters).display === 'none') {
    issues.push('the report filter bar is not visible');
  }
  const typeSelect = document.getElementById('report-type');
  const startInput = document.getElementById('start-date');
  const endInput = document.getElementById('end-date');
  if (!typeSelect || !startInput || !endInput) {
    return issues.concat('a report filter control is missing');
  }
  if (![...typeSelect.options].some(o => o.value === 'loyalty')) {
    issues.push('the Loyalty report type option is missing');
  }

  typeSelect.value = 'loyalty';
  typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
  startInput.value = '2026-10-01';
  endInput.value = today;

  // 25 ledger rows: page 1 holds 20, page 2 holds 5.
  const ledger = [];
  for (let i = 1; i <= 25; i++) {
    ledger.push({
      date: new Date(Date.UTC(2026, 11, 1, 10, 0, i)).toISOString(),
      customer: 'Ledger ' + String(i).padStart(2, '0'),
      reason: i % 5 === 0 ? 'redeemed' : 'earned',
      points: i % 5 === 0 ? -20 : 10,
      sale: 1000 + i,
      staff: 'Admin',
      notes: 'Note ' + i,
    });
  }
  const topCustomers = [
    { customer: 'Alice', tier: 'gold', lifetime_points: 1200, points_earned: 200, points_redeemed: 50, spend: 5000 },
    { customer: 'Bob', tier: 'silver', lifetime_points: 600, points_earned: 100, points_redeemed: 0, spend: 2000 },
  ];
  const payload = {
    success: true,
    report: {
      summary: {
        points_issued: 2500,
        points_redeemed: 400,
        points_adjusted: 50,
        net_change: 2150,
        outstanding_points: 1200,
        outstanding_liability: 600,
        customers_earning: 8,
      },
      by_month: [
        { month: '2026-10', issued: 500, redeemed: 100, adjusted: 0 },
        { month: '2026-11', issued: 1000, redeemed: 200, adjusted: 0 },
        { month: '2026-12', issued: 1000, redeemed: 100, adjusted: 50 },
      ],
      top_customers: topCustomers,
      ledger,
      start_date: '2026-10-01',
      end_date: today,
    },
  };
  const realFetch = window.fetch;
  window.fetch = (url, options) => String(url).indexOf('/api/reports/loyalty') !== -1
    ? Promise.resolve(new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
    : realFetch(url, options);
  await generateReport();
  window.fetch = realFetch;

  const body = document.getElementById('report-table-body');
  const header = document.getElementById('report-table-header');
  const bar = document.getElementById('report-pagination');
  for (let i = 0; i < 100; i++) {
    if (body && body.querySelectorAll('tr').length) break;
    await sleep(100);
  }

  const stats = document.getElementById('report-stats');
  const statsText = stats ? stats.textContent : '';
  if (!stats || stats.querySelectorAll('.stat-card-detailed').length < 4) {
    issues.push('the Loyalty stats cards did not render');
  } else {
    for (const label of ['Points Issued', 'Points Redeemed', 'Net Change', 'Outstanding Points']) {
      if (statsText.indexOf(label) === -1) issues.push('a stats card is missing: ' + label);
    }
  }

  const heads = header ? [...header.querySelectorAll('th')].map(th => th.textContent.trim()) : [];
  if (heads.join('|') !== 'Date|Customer|Reason|Points|Sale|Staff|Notes') {
    issues.push('the loyalty table headers are ' + JSON.stringify(heads));
  }

  const rowsOf = () => [...body.querySelectorAll('tr')].map(tr =>
    [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
  let rows = rowsOf();
  const infoOf = () => (bar ? (bar.querySelector('.pagination-info')?.textContent || '') : '')
    .replace(/\\s+/g, ' ').trim();
  if (rows.length !== 20) issues.push('page 1 shows ' + rows.length + ' row(s), expected 20');
  if (rows[0] && rows[0][1] !== 'Ledger 01') issues.push('the first row is ' + JSON.stringify(rows[0]));
  const info1 = infoOf();
  if (!/Showing 1.20 of 25/.test(info1)) issues.push('page 1 label is "' + info1 + '"');
  const prev1 = bar ? [...bar.querySelectorAll('button')].find(b => /Previous/i.test(b.textContent)) : null;
  const next1 = bar ? [...bar.querySelectorAll('button')].find(b => /Next/i.test(b.textContent)) : null;
  if (!prev1 || !prev1.disabled) issues.push('Previous is not disabled on page 1');
  if (!next1 || next1.disabled) issues.push('Next is disabled on a two-page report');

  const revenue = reportCharts && reportCharts.revenue;
  const products = reportCharts && reportCharts.products;
  if (!revenue || !revenue.data || revenue.data.labels.length !== 3) {
    issues.push('the issued vs redeemed chart did not draw all months');
  } else if (revenue.data.datasets.length !== 2 ||
             revenue.data.datasets[0].label !== 'Points Issued' ||
             revenue.data.datasets[1].label !== 'Points Redeemed') {
    issues.push('the monthly chart datasets are not Points Issued and Points Redeemed');
  } else if (revenue.data.datasets[0].backgroundColor !== '#2563eb' ||
             revenue.data.datasets[1].backgroundColor !== '#16a34a') {
    issues.push('the monthly chart does not use the existing palette colours');
  }
  if (!products || !products.data || products.data.labels.length !== 2) {
    issues.push('the top customers chart did not draw the top customers');
  } else if (products.data.datasets[0].label !== 'Points earned') {
    issues.push('the top customers chart dataset is ' + products.data.datasets[0].label);
  } else if (products.data.datasets[0].backgroundColor !== '#16a34a') {
    issues.push('the top customers chart does not use the existing palette green');
  }

  const topCard = document.getElementById('loyalty-top-customers-card');
  const topBody = document.getElementById('loyalty-top-customers-body');
  if (!topCard || getComputedStyle(topCard).display === 'none') {
    issues.push('the Top Loyalty Customers card is not shown');
  } else if (!topBody || topBody.querySelectorAll('tr').length !== 2) {
    issues.push('the Top Loyalty Customers table does not show 2 rows');
  } else if (topBody.querySelector('tr td').textContent.trim() !== 'Alice') {
    issues.push('the Top Loyalty Customers table does not start with Alice');
  }

  const blocks = typeof reportExportBlocks === 'function' ? reportExportBlocks() : [];
  const topBlock = blocks.find(b => b.title === 'Top Loyalty Customers');
  if (!topBlock) issues.push('the Top Loyalty Customers block is missing from the export store');
  else if (!Array.isArray(topBlock.rows) || topBlock.rows.length !== 2) {
    issues.push('the export block does not carry the 2 top customer rows');
  }

  if (next1 && !next1.disabled) {
    next1.click();
    for (let i = 0; i < 100; i++) {
      rows = rowsOf();
      if (rows.length === 5) break;
      await sleep(50);
    }
    if (rows.length !== 5) issues.push('page 2 shows ' + rows.length + ' row(s), expected 5');
    const info2 = infoOf();
    if (!/Showing 21.25 of 25/.test(info2)) issues.push('page 2 label is "' + info2 + '"');
    if (rows[0] && rows[0][1] !== 'Ledger 21') issues.push('page 2 starts at ' + JSON.stringify(rows[0]));
  }

  // Back to the sales report, as a person would leave the tab.
  typeSelect.value = 'sales';
  typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
  return issues;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-report-loyalty-'));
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
    for (let i = 0; i < 120; i++) {
      await sleep(500);
      if (await evaluate("document.readyState === 'complete' && typeof login === 'function'")) { ready = true; break; }
    }
    if (!ready) throw new Error('the app never finished loading');

    const role = await evaluate(`(async () => {
      currentPin = '${PIN}';
      await login();
      return currentUser ? currentUser.role : 'none';
    })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await sleep(1200);
    await evaluate(`(() => {
      const loginScreen = document.querySelector('#login-screen');
      if (loginScreen) loginScreen.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      return true;
    })()`);
    await sleep(500);

    const result = await evaluate(PROBE);
    const failures = Array.isArray(result) ? result : ['the probe returned nothing'];
    if (failures.length) {
      console.error('Loyalty report check failed:');
      failures.forEach(f => console.error(' - ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: the Loyalty report draws the filter bar, stats, ledger table with 20 rows per page, both charts, the top customers table and its export block.');
    }
  } catch (err) {
    console.error('Loyalty report check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* leave the temp dir */ }
  }
})();
