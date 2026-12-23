#!/usr/bin/env node
/**
 * Login screen check for Phase 1 of docs/TESTING_STRATEGY.md.
 *
 * The PIN pad validates length on the client, counts failed attempts and locks
 * the till for 15 minutes. All three are UI-only, so a server test cannot see
 * them. This drives the real screen in headless Chrome:
 *
 *   1. a five-digit PIN never reaches the server,
 *   2. five wrong PINs lock the screen,
 *   3. a locked screen refuses to send another request,
 *   4. reloading clears the lock (attempts are in-memory by design).
 *
 * It only ever submits wrong PINs, so it is safe against a live account.
 *
 *     python run.py
 *     node tests/browser/login_lockout.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PORT = 9334;
const WRONG_PIN = '99999999';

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

const clickDigits = digits =>
  `(() => {
     for (const d of ${JSON.stringify(digits)}) {
       document.querySelector('.pin-btn[aria-label="' + d + '"]').click();
     }
     return document.getElementById('pin-display').textContent.trim();
   })()`;

const PRESS_LOGIN = `(() => {
  const btn = document.querySelector('.login-btn');
  if (!btn) return false;
  btn.click();
  return true;
})()`;

const NOTICE = `(() => {
  const n = document.querySelector('.notification span');
  return n ? n.textContent.trim() : '';
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-login-'));
  const chrome = spawn(findChrome(), [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1024,900',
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
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };

    // Poll for a real page condition instead of waiting a fixed time: a boot
    // request on a single worker can take longer than any guessed sleep.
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
    const LOGIN_VISIBLE = `(() => {
      const s = document.getElementById('login-screen');
      return !!s && getComputedStyle(s).display !== 'none' && document.readyState === 'complete' && typeof login === 'function';
    })()`;
    await waitFor(LOGIN_VISIBLE, 45000);

    const failures = [];
    const check = (label, condition, detail) => {
      console.log(`${condition ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` -> ${detail}` : ''}`);
      if (!condition) failures.push(`${label}${detail ? ` (${detail})` : ''}`);
    };

    const loginVisible = await evaluate(`(() => {
      const s = document.getElementById('login-screen');
      return !!s && getComputedStyle(s).display !== 'none';
    })()`);
    check('login screen is shown at boot', loginVisible);

    // 0. One physical key press must add exactly one digit. A numeric keypad
    //    key reports both e.key "4" and e.code "Numpad4", so a handler that
    //    listens to both used to add two digits.
    const pressKey = async (key, code, vk) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await sleep(40);
    };
    const filledDots = `document.getElementById('pin-display').textContent.split('\u2022').length - 1`;

    await evaluate(`(() => { if (typeof clearPin === 'function') clearPin(); return true; })()`);
    await pressKey('4', 'Numpad4', 100);
    const oneDot = await evaluate(filledDots);
    check('one numpad press adds one digit', oneDot === 1, `${oneDot} dot(s)`);

    await evaluate(`(() => { if (typeof clearPin === 'function') clearPin(); return true; })()`);
    for (const digit of '42873538') {
      await pressKey(digit, `Numpad${digit}`, 96 + Number(digit));
    }
    const numpadDots = await evaluate(filledDots);
    const numpadPin = await evaluate(`typeof currentPin !== 'undefined' ? currentPin : ''`);
    check('numpad types 42873538 as 8 digits', numpadDots === 8 && numpadPin === '42873538', `${numpadDots} dot(s), pin=${numpadPin}`);

    // Numpad Delete (Num Lock on) removes one digit, not two.
    await pressKey('Delete', 'NumpadDecimal', 110);
    const afterDelete = await evaluate(filledDots);
    check('numpad Delete removes one digit', afterDelete === 7, `${afterDelete} dot(s)`);

    // Numpad Enter submits once.
    await evaluate(`(() => {
      window.__loginCalls = 0;
      window.__realLogin = window.login;
      window.login = function () { window.__loginCalls++; };
      return true;
    })()`);
    await pressKey('Enter', 'NumpadEnter', 13);
    const enterCalls = await evaluate('window.__loginCalls');
    await evaluate(`(() => {
      window.login = window.__realLogin;
      delete window.__realLogin;
      return true;
    })()`);
    check('numpad Enter submits once', enterCalls === 1, `${enterCalls} call(s)`);

    // Main-row digit keys still add exactly one digit.
    await evaluate(`(() => { if (typeof clearPin === 'function') clearPin(); return true; })()`);
    await pressKey('7', 'Digit7', 55);
    const mainKeyDots = await evaluate(filledDots);
    check('one main-row digit press adds one digit', mainKeyDots === 1, `${mainKeyDots} dot(s)`);

    // 1. A short PIN is refused before any request is made.
    await evaluate(`(() => { if (typeof clearPin === 'function') clearPin(); return true; })()`);
    await evaluate(clickDigits(['1', '2', '3', '4', '5']));
    await evaluate(PRESS_LOGIN);
    await waitFor(`/6-8/.test(${NOTICE})`, 15000);
    let notice = await evaluate(NOTICE);
    check('five digits are refused', /6-8/.test(notice), notice);

    // 2. Five wrong PINs lock the screen.
    await evaluate(`(() => { if (typeof clearPin === 'function') clearPin(); return true; })()`);
    let lockNotice = '';
    for (let attempt = 1; attempt <= 5; attempt++) {
      const previousNotice = await evaluate(NOTICE);
      await evaluate(clickDigits(WRONG_PIN.split('')));
      await evaluate(PRESS_LOGIN);
      await waitFor(`(() => { const n = ${NOTICE}; return n !== ${JSON.stringify(previousNotice)}; })()`, 15000);
      lockNotice = await evaluate(NOTICE);
      const display = await evaluate(`document.getElementById('pin-display').textContent.trim()`);
      if (attempt === 5) check('fifth failure reports a lockout', /lock/i.test(lockNotice), lockNotice);
      if (display.length > 8) failures.push(`attempt ${attempt}: PIN display not cleared (${display})`);
    }

    // 3. A locked screen must not send another request.
    const before = await evaluate(`(async () => (await fetch('/api/auth/me', { credentials: 'include' })).status)()`);
    await evaluate(clickDigits(WRONG_PIN.split('')));
    await evaluate(PRESS_LOGIN);
    await waitFor(`/lock/i.test(${NOTICE})`, 15000);
    notice = await evaluate(NOTICE);
    const after = await evaluate(`(async () => (await fetch('/api/auth/me', { credentials: 'include' })).status)()`);
    check('locked screen refuses further attempts', /lock/i.test(notice), notice);
    check('no session was created', before === after && after === 401, `me=${after}`);

    // 4. Reload clears the in-memory lock.
    await send('Page.navigate', { url: APP_URL + '/' });
    await waitFor(LOGIN_VISIBLE, 45000);
    await evaluate(clickDigits(['1', '2', '3', '4', '5']));
    await evaluate(PRESS_LOGIN);
    await waitFor(`/6-8/.test(${NOTICE})`, 15000);
    notice = await evaluate(NOTICE);
    check('reload clears the lockout', /6-8/.test(notice), notice);

    if (failures.length) {
      console.error('\nLogin screen regressions:');
      failures.forEach(f => console.error(`  ${f}`));
      process.exitCode = 1;
    } else {
      console.log('\nOK: keypad validation, lockout and reload behave.');
    }
  } catch (err) {
    console.error('Login check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
