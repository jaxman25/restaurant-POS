#!/usr/bin/env node
/**
 * Menu manager empty-state check.
 *
 * The manager loads its list from /api/menu-items after the modal opens. When
 * that call answered with zero items the load path used to fall through with
 * nothing rendered, so the panel sat on "Loading menu items..." for good. This
 * logs in, opens the manager, and requires the list to settle on either menu
 * rows (when the database has items) or the shared .empty-state placeholder.
 *
 * Needs the app running; it launches its own headless Chrome, so there is
 * nothing to install:
 *
 *     python run.py            # in another terminal
 *     node tests/browser/menu_manager_empty.js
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
const PORT = 9342;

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-menu-'));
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

    // A real session, so the menu API answers instead of redirecting to login.
    const login = await evaluate(`(async () => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: ${JSON.stringify(PIN)} }),
      });
      if (!res.ok) return { ok: false, status: res.status };
      const data = await res.json();
      return { ok: true, user: (data.user && data.user.name) || null };
    })()`);
    if (!login.ok) {
      console.error(`Menu manager check needs a login, got HTTP ${login.status}. Set LOGIN_PIN.`);
      process.exitCode = 2;
      return;
    }

    const apiState = await evaluate(`(async () => {
      const res = await fetch('/api/menu-items', { credentials: 'include' });
      if (!res.ok) return { count: -1, withVariants: -1 };
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : null;
      if (!items) return { count: -1, withVariants: -1 };
      return {
        count: items.length,
        withVariants: items.filter(i => Array.isArray(i.variants) && i.variants.length > 0).length,
        withParts: items.filter(i => i.has_components).length,
      };
    })()`);
    const itemCount = apiState.count;

    await evaluate('openMenuManagement()');

    const read = `(() => {
      const list = document.getElementById('menu-items-list');
      if (!list) return { missing: true };
      const placeholder = list.querySelector('.empty-state');
      const cs = placeholder ? getComputedStyle(placeholder) : null;
      const rows = [...list.querySelectorAll('[data-item-id]')];
      return {
        rows: rows.length,
        rowsWithoutVariantsButton: rows.filter(r => !r.querySelector('.menu-variants-btn')).length,
        rowsWithoutPartsButton: rows.filter(r => !r.querySelector('.menu-components-btn')).length,
        rowsWithPartsBadge: rows.filter(r => r.querySelector('.menu-combo-badge')).length,
        badges: rows.filter(r => r.querySelector('.menu-variant-badge')).length,
        stuck: /Loading menu items/i.test(list.textContent || ''),
        placeholder: placeholder ? {
          text: placeholder.textContent.trim(),
          display: cs.display,
          border: cs.borderTopStyle,
          minHeight: cs.minHeight,
        } : null,
      };
    })()`;

    // The list paints only after the API answers, so wait for it to settle.
    let state = await evaluate(read);
    for (let i = 0; i < 40 && (state.missing || state.stuck || (state.rows === 0 && !state.placeholder)); i++) {
      await sleep(250);
      state = await evaluate(read);
    }

    const failures = [];
    if (state.missing) {
      failures.push('the menu manager list never appeared');
    } else {
      if (state.stuck) failures.push('the list is still showing "Loading menu items..." after 10s');
      if (state.rowsWithoutVariantsButton > 0) {
        failures.push(state.rowsWithoutVariantsButton + ' menu row(s) have no Variants button');
      }
      // Every row offers Parts, and only a combo row shows the combo badge.
      if (state.rowsWithoutPartsButton > 0) {
        failures.push(state.rowsWithoutPartsButton + ' menu row(s) have no Parts button');
      }
      if (state.rowsWithPartsBadge !== apiState.withParts) {
        failures.push(`${apiState.withParts} item(s) have parts but ${state.rowsWithPartsBadge} row(s) show a combo badge`);
      }
      // A row that has sizes must say so, with a badge next to its name.
      if (apiState.withVariants > 0 && state.badges < apiState.withVariants) {
        failures.push(`${apiState.withVariants} item(s) have sizes but only ${state.badges} row(s) show a size badge`);
      }
      if (itemCount === 0 && !state.placeholder) {
        failures.push('the menu is empty but no .empty-state placeholder is rendered');
      } else if (itemCount > 0 && state.rows !== itemCount) {
        failures.push(`${itemCount} menu item(s) in the API but ${state.rows} row(s) listed`);
      }
      if (state.placeholder) {
        if (state.placeholder.display !== 'flex') failures.push('placeholder display is ' + state.placeholder.display + ', expected flex');
        if (state.placeholder.border !== 'dashed') failures.push('placeholder border is ' + state.placeholder.border + ', expected dashed');
        if (parseFloat(state.placeholder.minHeight) < 120) failures.push('placeholder min-height is ' + state.placeholder.minHeight + ', expected >= 120px');
      }
    }

    if (failures.length) {
      console.error('Menu manager check failed:');
      failures.forEach(f => console.error(f));
      process.exitCode = 1;
    } else {
      const what = itemCount === 0 ? 'empty placeholder' : `${state.rows} menu row(s)`;
      console.log(`OK: menu manager settles on ${what} (API items: ${itemCount}).`);
    }
  } catch (err) {
    console.error('Menu manager check failed to run:', err.message);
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
