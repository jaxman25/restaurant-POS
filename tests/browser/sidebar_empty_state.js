#!/usr/bin/env node
/**
 * Sidebar and order-panel empty-state check.
 *
 * The collapsed sidebar gives icon-only nav items a uniform touch target,
 * and the "No items in order" placeholder of the order panel is a centered
 * flex box with reserved space and a dashed border.
 *
 * Needs the app running; it launches its own headless Chrome, so there is
 * nothing to install:
 *
 *     python run.py            # in another terminal
 *     node tests/browser/sidebar_empty_state.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PORT = 9333;
const WIDTHS = [1920, 1600, 1440, 1280, 1024, 900, 768, 480, 360];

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

const PROBE = `(() => {
  const bar = document.querySelector('.top-bar');
  const actions = document.querySelector('.top-bar-actions');
  const title = document.querySelector('.page-title');
  if (!bar || !actions) return { skipped: true };
  const btn = document.getElementById('topbar-overflow-btn');
  const menu = document.getElementById('topbar-overflow-menu');
  const chips = [...actions.children].filter(el => !btn || el !== btn);
  const refresh = chips.find(el => /refresh/i.test(el.textContent || '') && el.matches('button'));

  const barBox = bar.getBoundingClientRect();
  const clipped = [];
  actions.querySelectorAll('*').forEach(el => {
    if (el.children.length || el.clientWidth === 0 || getComputedStyle(el).display === 'none') return;
    if (el.scrollWidth > el.clientWidth + 1) clipped.push((el.textContent || el.tagName).trim().slice(0, 40));
  });
  const outside = [...actions.querySelectorAll('*')]
    .filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > barBox.right + 1 || b.left < barBox.left - 1); })
    .map(el => (el.className || el.tagName).toString().split(' ')[0]);

  const titleBox = title.getBoundingClientRect();
  const actionsBox = actions.getBoundingClientRect();
  const sameRow = Math.abs(titleBox.top - actionsBox.top) < 4;
  const collide = sameRow && actionsBox.left < titleBox.right - 1;

  return {
    overflow: bar.scrollWidth - bar.clientWidth,
    clipped,
    outside: [...new Set(outside)],
    collide,
    barHeight: Math.round(barBox.height),
    barDisplay: getComputedStyle(bar).display,
    vw: window.innerWidth,
    chipsOnBar: chips.map(el => el.id || (el.className || el.tagName).toString().split(' ')[0]),
    chipsInMenu: (menu ? [...menu.children].map(el => el.id || (el.className || el.tagName).toString().split(' ')[0]) : []),
    menuShown: !!(btn && !btn.hidden),
    menuExpanded: !!(btn && btn.getAttribute('aria-expanded') === 'true'),
    badge: document.getElementById('topbar-overflow-badge')?.textContent || '',
    refreshOnBar: !!(refresh && refresh.getClientRects().length),
  };
})()`;

// Opens the menu the way a pointer would (hit-testing the button, not calling
// its handler), checks that its contents are usable, then closes it with Escape.
const MENU_PROBE = `(() => {
  const btn = document.getElementById('topbar-overflow-btn');
  const menu = document.getElementById('topbar-overflow-menu');
  if (!btn || !menu) return { skipped: true };
  if (btn.hidden) return { skipped: true, why: 'button hidden' };

  const b = btn.getBoundingClientRect();
  const hit = document.elementFromPoint(Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2));
  if (!hit || !btn.contains(hit)) {
    return {
      unclickable: true,
      at: hit ? (hit.id || hit.className || hit.tagName) : null,
      btnRect: (() => { const r = btn.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })(),
    };
  }
  hit.click();

  const box = menu.getBoundingClientRect();
  const items = [...menu.children].filter(el => el.getClientRects().length);
  const clippedItems = items
    .filter(el => el.scrollWidth > el.clientWidth + 1)
    .map(el => (el.id || el.className || el.tagName).toString().split(' ')[0]);
  const result = {
    open: !menu.hidden,
    items: items.length,
    clippedItems,
    opensInViewport: box.left >= -1 && box.right <= window.innerWidth + 1 &&
                     box.top >= -1 && box.bottom <= window.innerHeight + 1,
    expanded: btn.getAttribute('aria-expanded'),
  };

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  result.closedByEscape = menu.hidden && btn.getAttribute('aria-expanded') === 'false';
  return result;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-layout-'));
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
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };

    // Poll for a real boot condition instead of a fixed sleep: a slow
    // single-worker boot can leave the app scripts undefined for longer.
    const waitFor = async (expression, timeoutMs = 45000, intervalMs = 250) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          if (await evaluate(expression)) return true;
        } catch { /* the page may still be navigating */ }
        await sleep(intervalMs);
      }
      return false;
    };
    const booted = await waitFor(
      "document.readyState === 'complete' && !!document.querySelector('#login-screen') && typeof renderMenu === 'function' && typeof menuItems !== 'undefined'",
      45000,
    );
    if (!booted) throw new Error('the app never finished loading');
    // The default headless viewport is 800x600, where the sidebar is hidden
    // by a media query; measure at a desktop size.
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Reveal the shell without logging in. The app hides it again on the next
    // boot tick, so re-apply right before every measurement.
    const reveal = () => evaluate("(() => { const login = document.querySelector('#login-screen'); if (login) login.style.display = 'none'; const dash = document.querySelector('#dashboard'); if (dash) dash.style.display = 'block'; return true; })()");
    await reveal();

    // Wait for the nav item to be laid out.
    let ready = false;
    const navDeadline = Date.now() + 45000;
    while (Date.now() < navDeadline) {
      await reveal();
      try {
        const h = await evaluate("(()=>{const n=document.querySelector('.nav-item');return n?n.getBoundingClientRect().height:0;})()");
        if (h > 0) { ready = true; break; }
      } catch { /* the page may still be navigating */ }
      await sleep(250);
    }
    if (!ready) throw new Error('dashboard nav never laid out');

    const failures = [];

    // 1. The empty state is a centered placeholder with reserved space.
    await reveal();
    const empty = await evaluate("(() => { const el = document.querySelector('.empty-cart'); if (!el) return { missing: true }; const cs = getComputedStyle(el); return { display: cs.display, minHeight: cs.minHeight, borderTopWidth: cs.borderTopWidth, borderTopStyle: cs.borderTopStyle, radius: cs.borderTopLeftRadius }; })()");
    if (empty.missing) {
      failures.push('No items in order placeholder missing');
    } else {
      if (empty.display !== 'flex') failures.push('empty-cart display is ' + empty.display + ', expected flex');
      if (parseFloat(empty.minHeight) < 120) failures.push('empty-cart min-height is ' + empty.minHeight + ', expected >= 120px');
      if (empty.borderTopStyle !== 'dashed') failures.push('empty-cart border-top-style is ' + empty.borderTopStyle + ', expected dashed');
    }

    // 2. Collapsed nav items have a uniform touch target.
    await evaluate("document.getElementById('main-sidebar').classList.add('collapsed')");
    await waitFor("(() => { const n=document.querySelector('.nav-item'); return !!n && n.getBoundingClientRect().height === 44; })()", 15000);
    await reveal();
    // Measure only once the item is drawn: reveal() and the app's own boot can
    // leave it at zero size for a moment, and a zero box is not a layout answer.
    const navBox = await (async () => {
      let box = null;
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        box = await evaluate("(() => { const n=document.querySelector('.nav-item'); if(!n) return null; const r=n.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()");
        if (box && box[0] > 0 && box[1] > 0) return box;
        await reveal();
        await sleep(250);
      }
      return box;
    })();
    if (!navBox || navBox[0] < 40 || navBox[0] > 48 || navBox[1] !== 44) {
      failures.push('collapsed nav item is ' + JSON.stringify(navBox) + ', expected ~44x44');
    }

    // 3. The menu's "no items" placeholder fills the grid instead of sitting
    //    in one narrow auto-fill column. Empty the menu in the page and run
    //    the real render, so the result does not depend on the seeded data.
    await reveal();
    const menu = await evaluate(`(() => {
      const tab = document.getElementById('pos-tab');
      if (tab) tab.classList.add('active');
      const grid = document.getElementById('menu-grid');
      if (!grid) return { missing: 'grid' };
      menuItems = [];
      renderMenu();
      const el = grid.querySelector('.empty-state');
      if (!el) return { missing: 'placeholder', rendered: grid.innerHTML.slice(0, 80) };
      const cs = getComputedStyle(el);
      return {
        display: cs.display,
        border: cs.borderTopStyle,
        gridWidth: Math.round(grid.getBoundingClientRect().width),
        width: Math.round(el.getBoundingClientRect().width),
      };
    })()`);
    if (menu.missing) {
      failures.push('menu empty placeholder missing: ' + JSON.stringify(menu));
    } else {
      if (menu.display !== 'flex') failures.push('menu placeholder display is ' + menu.display + ', expected flex');
      if (menu.border !== 'dashed') failures.push('menu placeholder border is ' + menu.border + ', expected dashed');
      if (menu.gridWidth < 100) failures.push('menu grid is ' + menu.gridWidth + 'px wide, too narrow to measure');
      else if (Math.abs(menu.width - menu.gridWidth) > 2) {
        failures.push('menu placeholder is ' + menu.width + 'px in a ' + menu.gridWidth + 'px grid, expected to fill it');
      }
    }

    if (failures.length) {
      console.error('Sidebar/empty-state check failed:');
      failures.forEach(f => console.error(f));
      process.exitCode = 1;
    } else {
      console.log('OK: collapsed nav item touch target, empty-cart placeholder, menu placeholder width.');
    }
  } catch (err) {
    console.error('Sidebar/empty-state check failed to run:', err.message);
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
