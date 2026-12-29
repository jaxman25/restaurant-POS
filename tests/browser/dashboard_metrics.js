#!/usr/bin/env node
/**
 * Dashboard metrics check.
 *
 * Logs in and checks the dashboard against the data the API returns:
 *   - Sales by Hour buckets every sale of today by its local hour (sum matches)
 *   - Sales by Category shows Mains/Drinks revenue from sale line categories
 *     and quantities
 *   - Active Tables shows occupied / actual table count for the current branch
 *
 * Needs the app running and at least one sale today:
 *     node tests/browser/dashboard_metrics.js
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
const PORT = 9352;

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-dashboard-'));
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

    // The check needs at least one real sale for today. Other browser checks
    // mock the checkout POST, so seed one cash takeout order through the normal
    // order API on a clean day, then refresh the already-loaded dashboard.
    const seed = await evaluate(`(async () => {
      const today = await fetch('/api/sales?period=today', { credentials: 'include' }).then(r => r.json());
      if ((today.sales || []).length > 0) return { seeded: false, count: today.sales.length };
      const menu = await fetch('/api/menu-items', { credentials: 'include' }).then(r => r.json());
      const items = menu.items || [];
      const picked = ['Mains', 'Drinks']
        .map(category => items.find(item => item.category === category))
        .filter(Boolean);
      if (picked.length === 0) return { error: 'no menu items available to seed a sale' };
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          items: picked.map(item => ({ id: item.id, name: item.name, price: Number(item.price), quantity: 1, category: item.category })),
          table_number: 'takeout',
          paymentMethod: 'Cash',
          tendered: 100000,
        }),
      });
      const json = await res.json();
      if (!json.success) return { error: json.error || 'order API refused the seed sale' };
      return { seeded: true, orderId: json.order_id, items: picked.map(item => item.category) };
    })()`);
    if (!seed || seed.error) {
      console.error(`Could not prepare a sale for today: ${seed && seed.error ? seed.error : 'unknown error'}`);
      process.exitCode = 2;
      return;
    }
    if (seed.seeded) {
      await evaluate(`(async () => {
        if (typeof updateDashboardMetrics === 'function') await updateDashboardMetrics();
        if (typeof updateCharts === 'function') updateCharts();
        return true;
      })()`);
      await sleep(800);
    }

    // Wait until charts and metrics have data.
    let result = null;
    for (let i = 0; i < 40; i++) {
      await sleep(300);
      result = await evaluate(`(async () => {
        const salesRes = await fetch('/api/sales?period=today', { credentials: 'include' });
        const salesJson = await salesRes.json();
        const tablesRes = await fetch('/api/restaurant-tables', { credentials: 'include' });
        const tablesJson = await tablesRes.json();
        const h = typeof hourlyChart !== 'undefined' ? hourlyChart : null;
        const c = typeof categoryChart !== 'undefined' ? categoryChart : null;
        const active = document.getElementById('active-tables')?.textContent || '';
        return {
          sales: salesJson.sales || [],
          tables: tablesJson.tables || [],
          hourlyLabels: h ? h.data.labels : [],
          hourlyData: h ? h.data.datasets[0].data : [],
          categoryLabels: c ? c.data.labels : [],
          categoryData: c ? c.data.datasets[0].data : [],
          categoryTitle: c ? c.options.plugins.title.text : '',
          active,
        };
      })()`);
      const hourlySum = (result.hourlyData || []).reduce((a, b) => a + b, 0);
      const categorySum = (result.categoryData || []).reduce((a, b) => a + b, 0);
      if ((result.sales.length === 0 && hourlySum === 0 && categorySum === 0) ||
          (hourlySum > 0 && categorySum > 0)) break;
    }

    const failures = [];
    const sales = result.sales;

    if (sales.length === 0) {
      failures.push('the API returned no sales for today, so there is nothing to compare');
    }

    // Hourly chart: all 24 hours and each sale in its local hour.
    const expectedHours = new Array(24).fill(0);
    sales.forEach(sale => {
      const hour = Number(sale.hour);
      if (Number.isFinite(hour) && hour >= 0 && hour <= 23) {
        expectedHours[Math.trunc(hour)] += parseFloat(sale.total) || 0;
      }
    });
    const totalToday = expectedHours.reduce((a, b) => a + b, 0);
    if (result.hourlyLabels.length !== 24) {
      failures.push(`hourly chart has ${result.hourlyLabels.length} labels, expected 24`);
    }
    const hourlySum = result.hourlyData.reduce((a, b) => a + b, 0);
    if (Math.abs(hourlySum - totalToday) > 0.01) {
      failures.push(`hourly chart total is ${hourlySum}, expected ${totalToday} from ${sales.length} sales`);
    }
    for (let hour = 0; hour <= 23; hour++) {
      if (Math.abs((result.hourlyData[hour] || 0) - expectedHours[hour]) > 0.01) {
        failures.push(`hour ${hour} shows ${result.hourlyData[hour]}, expected ${expectedHours[hour]}`);
      }
    }

    // Category chart: category from each line item, price * quantity.
    const expectedCategory = { Mains: 0, Drinks: 0, Appetizers: 0, Sides: 0, Desserts: 0 };
    sales.forEach(sale => {
      let items = sale.items;
      if (typeof items === 'string') {
        try { items = JSON.parse(items); } catch { items = []; }
      }
      (items || []).forEach(item => {
        const wanted = String(item.category || '').trim().toLowerCase();
        const key = Object.keys(expectedCategory).find(k => k.toLowerCase() === wanted);
        if (key) {
          const qty = parseInt(item.quantity, 10) || 1;
          expectedCategory[key] += (parseFloat(item.price) || 0) * qty;
        }
      });
    });
    result.categoryLabels.forEach((label, i) => {
      const expected = expectedCategory[label] || 0;
      const actual = result.categoryData[i] || 0;
      if (Math.abs(actual - expected) > 0.01) {
        failures.push(`category ${label} shows ${actual}, expected ${expected}`);
      }
    });
    if (expectedCategory.Mains > 0 && (result.categoryData[result.categoryLabels.indexOf('Mains')] || 0) <= 0) {
      failures.push('Mains category is not populated');
    }
    if (expectedCategory.Drinks > 0 && (result.categoryData[result.categoryLabels.indexOf('Drinks')] || 0) <= 0) {
      failures.push('Drinks category is not populated');
    }
    if (!/Today/.test(result.categoryTitle || '')) {
      failures.push(`category chart title is "${result.categoryTitle}", expected Today`);
    }

    // Active Tables: occupied / actual tables for this branch.
    const occupied = result.tables.filter(t => t.status === 'occupied').length;
    const expectedActive = `${occupied}/${result.tables.length}`;
    if (result.active.trim() !== expectedActive) {
      failures.push(`Active Tables shows "${result.active.trim()}", expected "${expectedActive}"`);
    }

    if (failures.length) {
      console.error('Dashboard metrics check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log(`OK: hourly total ${totalToday} across ${sales.length} sales; category Mains ${expectedCategory.Mains}, Drinks ${expectedCategory.Drinks}; active tables ${expectedActive}.`);
    }
  } catch (err) {
    console.error('Dashboard metrics check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
