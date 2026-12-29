#!/usr/bin/env node
/**
 * Screenshots and checks for the brand mark surfaces: every brand place that
 * used the Font Awesome fork/spoon now shows the system square symbol.
 *
 *   - login screen at 1440 and 360
 *   - first-time setup (startup) screen at 1440 and 360
 *   - sidebar + top bar at 1440 and 360
 *   - Settings logo box: default symbol, an upload replaces it in the login
 *     box and the rail, removing it brings the symbol back
 *     (nothing is saved to the database)
 *
 *     LOGIN_PIN=12345678 node tests/browser/shots_brand_surfaces.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9391;
const OUT = 'C:/tmp';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const found = CANDIDATES.find(p => { try { return fs.existsSync(p); } catch { return false; } });
  if (!found) {
    console.error('Could not find Chrome. Set CHROME_PATH.');
    process.exit(2);
  }
  return found;
}

// Read every brand-mark slot: image src and loaded state, plus any old icon.
const MARKS = `(() => {
  const sel = {
    login: '#login-logo',
    startup: '.startup-logo',
    settings: '#logo-placeholder',
    sidebar: '#sidebar-logo',
  };
  const out = {};
  for (const [key, q] of Object.entries(sel)) {
    const box = document.querySelector(q);
    const img = box ? box.querySelector('img') : null;
    out[key] = {
      img: img ? img.getAttribute('src') : null,
      loaded: !!(img && img.complete && img.naturalWidth > 0),
      oldIcons: box ? box.querySelectorAll('i').length : 0,
    };
  }
  return out;
})()`;

const DASHBOARD_VIEW = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const startup = document.getElementById('startup-screen');
  if (startup) startup.style.display = 'none';
  const login = document.getElementById('login-screen');
  if (login) login.style.display = 'none';
  const dash = document.getElementById('dashboard');
  if (dash) dash.style.display = 'block';
  await sleep(300);
  return true;
})()`;

const STARTUP_VIEW = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const login = document.getElementById('login-screen');
  if (login) login.style.display = 'none';
  const dash = document.getElementById('dashboard');
  if (dash) dash.style.display = 'none';
  const startup = document.getElementById('startup-screen');
  if (startup) startup.style.display = 'flex';
  await sleep(300);
  return true;
})()`;

const LOGIN_VIEW = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const dash = document.getElementById('dashboard');
  if (dash) dash.style.display = 'none';
  const startup = document.getElementById('startup-screen');
  if (startup) startup.style.display = 'none';
  const login = document.getElementById('login-screen');
  if (login) login.style.display = 'flex';
  await sleep(300);
  return true;
})()`;

const LOGO_OVERRIDE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  window.tempLogoData = null;
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c0392b'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 36px sans-serif'; ctx.fillText('L', 18, 46);
  const dataUrl = canvas.toDataURL('image/png');
  updateLogoDisplay(dataUrl);
  document.getElementById('logo-preview').style.display = 'block';
  document.getElementById('logo-preview').src = dataUrl;
  document.getElementById('logo-placeholder').style.display = 'none';
  await sleep(300);
  return {
    login: (document.querySelector('#login-logo img') || {}).src || null,
    sidebar: (document.querySelector('#sidebar-logo img') || {}).getAttribute
      ? document.querySelector('#sidebar-logo img').getAttribute('src')
      : null,
    placeholder: getComputedStyle(document.getElementById('logo-placeholder')).display,
  };
})()`;

const LOGO_RESTORE = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  updateLogoDisplay(null);
  document.getElementById('logo-preview').style.display = 'none';
  document.getElementById('logo-preview').src = '';
  document.getElementById('logo-placeholder').style.display = 'flex';
  await sleep(300);
  return {
    login: (document.querySelector('#login-logo img') || {}).getAttribute
      ? document.querySelector('#login-logo img').getAttribute('src')
      : null,
    sidebar: (document.querySelector('#sidebar-logo img') || {}).getAttribute
      ? document.querySelector('#sidebar-logo img').getAttribute('src')
      : null,
    placeholder: getComputedStyle(document.getElementById('logo-placeholder')).display,
  };
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-shots-brand-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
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
    const waitFor = async (expression, timeoutMs = 60000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try { if (await evaluate(expression)) return true; } catch { /* still loading */ }
        await sleep(250);
      }
      return false;
    };
    const shot = async (file) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log('wrote', file);
    };

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function'"))) throw new Error('app did not load');
    const role = await evaluate(`(async () => { currentPin = '${PIN}'; await login(); return currentUser ? currentUser.role : 'none'; })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');
    await waitFor("typeof switchTab === 'function' && typeof updateLogoDisplay === 'function'");
    await sleep(800);

    // Every brand slot: images are the symbol and loaded, no old icons left.
    console.log('marks:', JSON.stringify(await evaluate(MARKS), null, 1));

    // Sidebar + top bar.
    await evaluate(DASHBOARD_VIEW);
    await sleep(500);
    await shot(`${OUT}/brand_dashboard_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await shot(`${OUT}/brand_dashboard_360.png`);

    // Login screen.
    await evaluate(LOGIN_VIEW);
    await sleep(400);
    await shot(`${OUT}/brand_login_360.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    await shot(`${OUT}/brand_login_1440.png`);

    // First-time setup wizard.
    await evaluate(STARTUP_VIEW);
    await sleep(400);
    await shot(`${OUT}/brand_startup_1440.png`);
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
    await sleep(500);
    await shot(`${OUT}/brand_startup_360.png`);

    // Settings logo box: default symbol, upload replaces, remove brings it back.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate(DASHBOARD_VIEW);
    await sleep(300);
    await evaluate(`(async () => { openRestaurantSettings(); return true; })()`);
    await sleep(700);
    await shot(`${OUT}/brand_settings_default_1440.png`);
    console.log('upload:', JSON.stringify(await evaluate(LOGO_OVERRIDE)));
    await shot(`${OUT}/brand_settings_upload_1440.png`);
    console.log('restore:', JSON.stringify(await evaluate(LOGO_RESTORE)));
    console.log('after:', JSON.stringify(await evaluate(MARKS), null, 1));
  } catch (err) {
    console.error('screenshots failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
  }
})();
