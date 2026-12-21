#!/usr/bin/env node
/**
 * Layout check for the dashboard top bar.
 *
 * The actions row is fed by chips that are injected at runtime (the cash drawer
 * indicator, hardware status), so the bar can outgrow its own card and squeeze
 * the labels over the page title. Chips that do not fit move into the menu
 * behind the three-dot button (core/02-events.js), so this walks a range of
 * viewport widths and fails if the bar overflows, if a chip leaves the card, if
 * a label is clipped, if a chip is neither on the bar nor in the menu, if
 * Refresh ever leaves the bar, or if the menu itself does not open cleanly.
 *
 * Needs the app running; it launches its own headless Chrome, so there is
 * nothing to install:
 *
 *     python run.py            # in another terminal
 *     node tests/browser/topbar_layout.js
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
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value;
    };

    // Reveal the shell without logging in, and inject the runtime chip the way
    // the app does after boot.
    const reveal = () => evaluate(`(() => {
      const login = document.querySelector('#login-screen');
      if (login) login.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      if (typeof window.addDrawerIndicator === 'function') window.addDrawerIndicator();
      return true;
    })()`);

    // Wait for the app's startup check to finish before revealing the shell.
    // That check hides #dashboard when it resolves; if it lands after the
    // reveal, the first width reads a 0px bar and no Refresh button.
    let booted = false;
    for (let i = 0; i < 180; i++) {
      try {
        booted = await evaluate("document.readyState === 'complete' && typeof renderMenu === 'function' && !!document.getElementById('login-screen') && document.getElementById('login-screen').style.display === 'flex'");
        if (booted) break;
      } catch { /* page is still navigating */ }
      await sleep(250);
    }
    if (!booted) throw new Error('the app never finished its startup check');
    await reveal();
    // Wait for the shell to actually lay out before measuring; an early read
    // otherwise reports a zero-height bar.
    let ready = false;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const h = await evaluate("(()=>{const b=document.querySelector('.top-bar');return b?b.getBoundingClientRect().height:0;})()");
      if (h > 0) { ready = true; break; }
    }
    if (!ready) throw new Error('dashboard top bar never laid out');

    // Every chip the bar owns has to end up somewhere: on the bar or in the menu.
    // The drawer chip is injected by the app's hardware poll, so counting before
    // it lands makes the total one short and fails every width.
    const CHIP_TOTAL = "(()=>{const a=document.getElementById('top-bar-actions');const b=document.getElementById('topbar-overflow-btn');const m=document.getElementById('topbar-overflow-menu');return a?[...a.children].filter(el=>el!==b).length+(m?m.children.length:0):0;})()";
    let totalChips = 0;
    for (let i = 0; i < 40; i++) {
      await evaluate("(() => { if (typeof window.addDrawerIndicator === 'function' && !document.getElementById('drawer-indicator')) window.addDrawerIndicator(); return true; })()");
      totalChips = await evaluate(CHIP_TOTAL);
      if (await evaluate("!!document.getElementById('drawer-indicator')")) break;
      await sleep(250);
    }

    const failures = [];
    const rows = [];
    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(400);
      // The app can re-hide the shell while a run is in flight; put it back.
      await evaluate(`(() => {
        const login = document.querySelector('#login-screen');
        if (login) login.style.display = 'none';
        const dash = document.querySelector('#dashboard');
        if (dash) dash.style.display = 'block';
        return true;
      })()`);
      await evaluate('window.topbarOverflow && window.topbarOverflow.layout()');
      await sleep(250);
      await reveal();
      const r = await evaluate(PROBE);
      if (r.skipped) throw new Error('dashboard top bar not found in the page');
      const menu = await evaluate(MENU_PROBE);
      rows.push({ width, ...r, menu });

      if (r.overflow > 0) failures.push(`  ${width}px: bar overflows by ${r.overflow}px`);
      if (r.outside.length) failures.push(`  ${width}px: outside the card -> ${r.outside.join(', ')}`);
      if (r.clipped.length) failures.push(`  ${width}px: clipped labels -> ${r.clipped.join(', ')}`);
      if (r.collide) failures.push(`  ${width}px: actions overlap the page title`);
      if (r.barHeight > 130) failures.push(`  ${width}px: bar is ${r.barHeight}px tall, so it wrapped again`);
      if (!r.refreshOnBar) failures.push(`  ${width}px: Refresh left the bar`);
      const onBar = r.chipsOnBar.length;
      const inMenu = r.chipsInMenu.length;
      if (onBar + inMenu !== totalChips) {
        failures.push(`  ${width}px: ${totalChips - onBar - inMenu} chip(s) lost (bar ${onBar}, menu ${inMenu})`);
      }
      if (r.menuShown && inMenu === 0) failures.push(`  ${width}px: menu button shown with nothing in the menu`);
      if (!r.menuShown && inMenu > 0) failures.push(`  ${width}px: chips sit in a menu that cannot be opened`);
      if (r.menuShown && r.badge && !/^\d+$/.test(r.badge)) failures.push(`  ${width}px: odd badge text "${r.badge}"`);
      if (r.menuExpanded) failures.push(`  ${width}px: menu left open after a measurement`);

      if (!menu.skipped) {
        if (menu.unclickable) failures.push(`  ${width}px: the three-dot button is covered (hit: ${menu.at}, btn: ${JSON.stringify(menu.btnRect)})`);
        if (!menu.open) failures.push(`  ${width}px: menu did not open`);
        if (menu.open && menu.items === 0) failures.push(`  ${width}px: menu opened empty`);
        if (menu.clippedItems && menu.clippedItems.length) failures.push(`  ${width}px: clipped menu items -> ${menu.clippedItems.join(', ')}`);
        if (menu.open && !menu.opensInViewport) failures.push(`  ${width}px: menu opens off screen`);
        if (menu.expanded !== 'true') failures.push(`  ${width}px: aria-expanded not true while open`);
        if (!menu.closedByEscape) failures.push(`  ${width}px: Escape did not close the menu`);
      }
    }

    console.log('width  vw    overflow  clipped  outside  collide  barHeight  onBar  inMenu  btn  badge');
    for (const r of rows) {
      console.log(`${String(r.width).padEnd(6)} ${String(r.vw).padEnd(5)} ${String(r.overflow).padEnd(9)} ${String(r.clipped.length).padEnd(8)} ${String(r.outside.length).padEnd(8)} ${String(r.collide).padEnd(8)} ${String(r.barHeight).padEnd(10)} ${r.chipsOnBar.join('|').padEnd(20)} ${r.chipsInMenu.join('|').padEnd(20)} ${String(r.menuShown ? 'yes' : 'no').padEnd(4)} ${r.badge || '-'}`);
    }

    if (failures.length) {
      console.error('\nTop bar layout regressions:');
      failures.forEach(f => console.error(f));
      process.exitCode = 1;
    } else {
      console.log(`\nOK: top bar holds at ${WIDTHS.length} widths.`);
    }
  } catch (err) {
    console.error('Layout check failed to run:', err.message);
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
