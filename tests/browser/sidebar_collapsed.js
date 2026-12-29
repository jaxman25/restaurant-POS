#!/usr/bin/env node
/**
 * Collapsed sidebar rail geometry check.
 *
 * Desktop/tablet collapsed rail:
 *   - 64px wide, dark surface with a subtle white right border, no overflow
 *   - centered brand mark at the top
 *   - 44x44 nav items centered in the rail with equal 6px gaps
 *   - 20px muted light icons centered in each item
 *   - compact blue-tinted active highlight with a bright blue icon inside the rail
 *   - circular dark collapse toggle overlapping the top-right edge
 *   - 44x44 avatar with a subtle white ring, change-pin and logout controls
 *   - aria-label and tooltip/title on every nav item
 * Mobile: sidebar stays a 260px drawer with labels.
 *
 * Needs the app running:
 *     node tests/browser/sidebar_collapsed.js
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PORT = 9354;
const SIZES = [1920, 1440, 1024, 768, 360];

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

const alphaOf = color => {
  const m = String(color || '').match(/rgba?\(([^)]+)\)/);
  if (!m) return 0;
  const parts = m[1].split(',').map(s => parseFloat(s));
  return parts.length > 3 ? parts[3] : 1;
};

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-sidebar-rail-'));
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
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };

    let loaded = false;
    for (let i = 0; i < 160; i++) {
      try {
        loaded = await evaluate("document.readyState === 'complete' && typeof renderMenu === 'function' && !!document.querySelector('#main-sidebar')");
        if (loaded) break;
      } catch { /* page still navigating */ }
      await sleep(250);
    }
    if (!loaded) throw new Error('the app never finished loading');

    const reveal = () => evaluate("(() => { const login = document.querySelector('#login-screen'); if (login) login.style.display = 'none'; const dash = document.querySelector('#dashboard'); if (dash) dash.style.display = 'block'; return true; })()");
    await reveal();

    const failures = [];
    for (const width of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await reveal();
      await evaluate("(() => { const s = document.getElementById('main-sidebar'); s.classList.add('collapsed'); return true; })()");
      const targetWidth = width <= 768 ? 260 : 64;
      for (let i = 0; i < 40; i++) {
        await sleep(100);
        const w = await evaluate("document.getElementById('main-sidebar').getBoundingClientRect().width");
        if (Math.abs(w - targetWidth) <= 1) break;
      }
      // Let the color/hover transitions settle before checking colors.
      await sleep(450);
      await reveal();

      if (width <= 768) {
        // Mobile: the sidebar is a slide-in drawer, not an icon rail.
        const mobile = await evaluate(`(() => {
          const s = document.getElementById('main-sidebar');
          s.classList.add('mobile-open');
          const sr = s.getBoundingClientRect();
          const items = [...s.querySelectorAll('.nav-item')].filter(n => getComputedStyle(n).display !== 'none');
          const labels = items.map(n => ({ label: n.getAttribute('aria-label') || '', tooltip: n.getAttribute('data-tooltip') || '', title: n.getAttribute('title') || '' }));
          const clipped = items.filter(n => { const r = n.getBoundingClientRect(); return r.left < sr.left - 1 || r.right > sr.right + 1; }).length;
          const out = {
            width: Math.round(sr.width),
            clipped,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            labels,
          };
          s.classList.remove('mobile-open');
          return out;
        })()`);
        if (mobile.width !== 260) failures.push(`${width}px: mobile drawer width is ${mobile.width}, expected 260`);
        if (mobile.clipped) failures.push(`${width}px: ${mobile.clipped} nav item(s) clipped in the mobile drawer`);
        if (mobile.overflow > 1) failures.push(`${width}px: page has horizontal overflow (${mobile.overflow}px)`);
        if (mobile.labels.some(l => !l.label || !l.tooltip || !l.title)) {
          failures.push(`${width}px: a nav item is missing aria-label, tooltip or title`);
        }
        continue;
      }

      const probe = await evaluate(`(() => {
        const s = document.getElementById('main-sidebar');
        const sr = s.getBoundingClientRect();
        const cs = getComputedStyle(s);
        const rectOf = el => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            left: r.left - sr.left,
            right: r.right - sr.left,
            top: r.top,
            centerX: (r.left + r.right) / 2 - sr.left,
            centerY: (r.top + r.bottom) / 2,
            width: r.width,
            height: r.height,
            display: getComputedStyle(el).display,
            color: getComputedStyle(el).color,
            background: getComputedStyle(el).backgroundColor,
            boxShadow: getComputedStyle(el).boxShadow,
          };
        };
        const items = [...s.querySelectorAll('.nav-item')]
          .filter(n => getComputedStyle(n).display !== 'none')
          .map(n => {
            const r = n.getBoundingClientRect();
            const icon = n.querySelector('i');
            const ir = icon ? icon.getBoundingClientRect() : null;
            const csItem = getComputedStyle(n);
            return {
              id: n.id,
              left: r.left - sr.left,
              right: r.right - sr.left,
              top: r.top,
              width: r.width,
              height: r.height,
              centerX: (r.left + r.right) / 2 - sr.left,
              iconCenterX: ir ? ((ir.left + ir.right) / 2 - (r.left + r.right) / 2) : 999,
              iconCenterY: ir ? ((ir.top + ir.bottom) / 2 - (r.top + r.bottom) / 2) : 999,
              iconW: ir ? ir.width : 0,
              iconH: ir ? ir.height : 0,
              active: n.classList.contains('active'),
              color: csItem.color,
              background: csItem.backgroundColor,
              label: n.getAttribute('aria-label') || '',
              tooltip: n.getAttribute('data-tooltip') || '',
              title: n.getAttribute('title') || '',
            };
          });
        const toggle = s.querySelector('#sidebar-toggle-btn');
        const userInfo = rectOf(s.querySelector('.user-info'));
        // The collapse toggle intentionally overlaps the right edge; every
        // other visible child must stay inside the rail.
        let sidebarOverflow = 0;
        s.querySelectorAll('*').forEach(el => {
          if (toggle && (el === toggle || toggle.contains(el))) return;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || getComputedStyle(el).display === 'none') return;
          sidebarOverflow = Math.max(sidebarOverflow, r.right - sr.right, sr.left - r.left);
        });
        return {
          sidebarWidth: sr.width,
          sidebarBg: cs.backgroundColor,
          borderRightWidth: cs.borderRightWidth,
          borderRightStyle: cs.borderRightStyle,
          borderRightColor: cs.borderRightColor,
          sidebarOverflow,
          pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
          logo: (() => {
            const el = s.querySelector('.logo-image');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return {
              ...rectOf(el),
              radius: cs.borderTopLeftRadius,
              visible: r.width > 0 && r.height > 0 && el.getClientRects().length > 0,
            };
          })(),
          brandMarks: (() => {
            const marks = [...s.querySelectorAll('.logo-image, .rail-logo-icon')];
            return marks.filter(el => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none';
            }).length;
          })(),
          legacyRailIcons: s.querySelectorAll('.rail-logo-icon').length,
          visibleLogoImages: [...s.querySelectorAll('.logo-image img')].filter(img => {
            const r = img.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(img).display !== 'none';
          }).map(img => img.getAttribute('src') || ''),
          divider: rectOf(s.querySelector('.nav-divider')),
          items,
          toggle: rectOf(toggle),
          avatar: rectOf(s.querySelector('.user-avatar')),
          avatarIcon: rectOf(s.querySelector('.user-avatar i')),
          changePin: rectOf(s.querySelector('.change-pin-btn')),
          logout: rectOf(s.querySelector('.logout-btn')),
          userInfo,
        };
      })()`);

      if (Math.abs(probe.sidebarWidth - 64) > 1) {
        failures.push(`${width}px: collapsed sidebar width is ${probe.sidebarWidth}, expected 64`);
      }
      if (probe.sidebarBg !== 'rgb(30, 41, 59)') {
        failures.push(`${width}px: collapsed sidebar background is ${probe.sidebarBg}, expected dark slate rgb(30, 41, 59)`);
      }
      if (probe.borderRightStyle !== 'solid' || parseFloat(probe.borderRightWidth) < 1 || alphaOf(probe.borderRightColor) < 0.05) {
        failures.push(`${width}px: collapsed rail is missing its subtle white right border`);
      }
      if (probe.sidebarOverflow > 1) {
        failures.push(`${width}px: rail has horizontal overflow (${probe.sidebarOverflow}px)`);
      }
      if (probe.pageOverflow > 1) {
        failures.push(`${width}px: page has horizontal overflow (${probe.pageOverflow}px)`);
      }
      if (probe.items.length === 0) {
        failures.push(`${width}px: no visible nav items`);
        continue;
      }
      const railCenter = probe.sidebarWidth / 2;
      if (probe.brandMarks !== 1) {
        failures.push(`${width}px: the collapsed rail shows ${probe.brandMarks} brand icons, expected exactly one`);
      }
      if (probe.legacyRailIcons > 0) {
        failures.push(`${width}px: the duplicate no-background rail icon is still in the markup`);
      }
      if (!probe.logo || probe.logo.display === 'none' || !probe.logo.visible) {
        failures.push(`${width}px: rail brand icon is missing or hidden`);
      } else {
        if (Math.round(probe.logo.width) < 32 || Math.round(probe.logo.width) > 40 || Math.abs(probe.logo.width - probe.logo.height) > 1) {
          failures.push(`${width}px: rail brand icon is ${Math.round(probe.logo.width)}x${Math.round(probe.logo.height)}, expected a compact square slot`);
        }
        if (Math.abs(probe.logo.centerX - railCenter) > 1.5) {
          failures.push(`${width}px: rail brand icon center is ${probe.logo.centerX.toFixed(1)}, expected ${railCenter}`);
        }
        if (probe.logo.top < 0 || probe.logo.top > 40) {
          failures.push(`${width}px: rail brand icon top is ${probe.logo.top.toFixed(1)}, expected near the top`);
        }
        if (alphaOf(probe.logo.background) < 0.05) {
          failures.push(`${width}px: rail brand icon has no background tile (${probe.logo.background})`);
        }
        if (parseFloat(probe.logo.radius) < 4) {
          failures.push(`${width}px: rail brand tile radius is ${probe.logo.radius}, expected a rounded square`);
        }
      }
      // The rail shows one brand image: the system square symbol until Settings
      // holds an uploaded logo, then the uploaded logo itself.
      if (probe.visibleLogoImages.length !== 1) {
        failures.push(`${width}px: the collapsed rail shows ${probe.visibleLogoImages.length} logo image(s), expected 1`);
      } else if (probe.visibleLogoImages[0].indexOf('restaurant-pos-square-symbol.png') === -1) {
        failures.push(`${width}px: the rail logo image is ${probe.visibleLogoImages[0]}, expected the system square symbol`);
      }
      if (probe.divider && probe.divider.display !== 'none') {
        if (probe.divider.width > probe.sidebarWidth - 8 || Math.abs(probe.divider.centerX - railCenter) > 1.5) {
          failures.push(`${width}px: nav divider does not fit the rail center`);
        }
      }
      let prevTop = null;
      for (const item of probe.items) {
        if (Math.round(item.width) !== 44 || Math.round(item.height) !== 44) {
          failures.push(`${width}px ${item.id}: size is ${Math.round(item.width)}x${Math.round(item.height)}, expected 44x44`);
        }
        if (Math.abs(item.centerX - railCenter) > 1.5) {
          failures.push(`${width}px ${item.id}: center is at ${item.centerX.toFixed(1)}, expected ${railCenter}`);
        }
        if (item.left < -0.5 || item.right > probe.sidebarWidth + 0.5) {
          failures.push(`${width}px ${item.id}: item or active highlight is clipped by the rail`);
        }
        if (Math.abs(item.iconCenterX) > 1.5 || Math.abs(item.iconCenterY) > 1.5) {
          failures.push(`${width}px ${item.id}: icon is off-center by (${item.iconCenterX.toFixed(1)}, ${item.iconCenterY.toFixed(1)})`);
        }
        if (Math.abs(item.iconW - 20) > 1 || Math.abs(item.iconH - 20) > 1) {
          failures.push(`${width}px ${item.id}: icon is ${item.iconW.toFixed(1)}x${item.iconH.toFixed(1)}, expected 20x20`);
        }
        if (!item.label || !item.tooltip || !item.title) {
          failures.push(`${width}px ${item.id}: missing aria-label, tooltip or title`);
        }
        if (item.active) {
          if (item.background !== 'rgba(59, 130, 246, 0.22)') {
            failures.push(`${width}px ${item.id}: active highlight is ${item.background}, expected blue tint rgba(59, 130, 246, 0.22)`);
          }
          if (item.background === 'rgb(255, 255, 255)') {
            failures.push(`${width}px ${item.id}: active highlight is solid white, expected a tinted surface`);
          }
          if (item.color !== 'rgb(96, 165, 250)') {
            failures.push(`${width}px ${item.id}: active icon color is ${item.color}, expected bright blue rgb(96, 165, 250)`);
          }
        } else if (item.color !== 'rgba(255, 255, 255, 0.65)') {
          failures.push(`${width}px ${item.id}: icon color is ${item.color}, expected muted light rgba(255, 255, 255, 0.65)`);
        }
        if (prevTop !== null) {
          const gap = item.top - prevTop - 44;
          if (Math.abs(gap - 6) > 1.5) failures.push(`${width}px ${item.id}: vertical gap is ${gap.toFixed(1)}, expected 6`);
        }
        prevTop = item.top;
      }

      if (probe.toggle && probe.toggle.display !== 'none') {
        if (Math.round(probe.toggle.width) !== 44 || Math.round(probe.toggle.height) !== 44) {
          failures.push(`${width}px: collapse toggle is ${Math.round(probe.toggle.width)}x${Math.round(probe.toggle.height)}, expected 44x44 touch target`);
        }
        if (Math.abs(probe.toggle.centerX - probe.sidebarWidth) > 2) {
          failures.push(`${width}px: collapse toggle center is ${probe.toggle.centerX.toFixed(1)}, expected the rail's right edge (${probe.sidebarWidth})`);
        }
        if (!(probe.toggle.left < probe.sidebarWidth - 2 && probe.toggle.right > probe.sidebarWidth + 2)) {
          failures.push(`${width}px: collapse toggle does not overlap the rail edge`);
        }
        if (probe.toggle.top < -2 || probe.toggle.top > 32) {
          failures.push(`${width}px: collapse toggle top is ${probe.toggle.top.toFixed(1)}, expected near the top edge`);
        }
      }
      for (const [name, box] of [['avatar', probe.avatar], ['change-pin', probe.changePin], ['logout', probe.logout]]) {
        if (!box || box.display === 'none') {
          failures.push(`${width}px: bottom ${name} control is hidden`);
          continue;
        }
        if (Math.round(box.width) !== 44 || Math.round(box.height) !== 44) {
          failures.push(`${width}px: bottom ${name} is ${Math.round(box.width)}x${Math.round(box.height)}, expected 44x44 touch target`);
        }
        if (Math.abs(box.centerX - railCenter) > 1.5) {
          failures.push(`${width}px: bottom ${name} center is ${box.centerX.toFixed(1)}, expected ${railCenter}`);
        }
      }
      if (probe.avatarIcon && probe.avatarIcon.display !== 'none') {
        if (Math.abs(Math.round(probe.avatarIcon.width) - 32) > 2 || Math.abs(Math.round(probe.avatarIcon.height) - 32) > 2) {
          failures.push(`${width}px: avatar circle is ${Math.round(probe.avatarIcon.width)}x${Math.round(probe.avatarIcon.height)}, expected ~32px`);
        }
        if (Math.abs(probe.avatarIcon.centerX - railCenter) > 1.5) {
          failures.push(`${width}px: avatar circle center is ${probe.avatarIcon.centerX.toFixed(1)}, expected ${railCenter}`);
        }
        if (alphaOf(probe.avatarIcon.boxShadow) < 0.1) {
          failures.push(`${width}px: avatar circle is missing its subtle white ring`);
        }
      }
    }

    if (failures.length) {
      console.error('Collapsed sidebar check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log('OK: collapsed 64px rail is centered and aligned at ' + SIZES.join('/') + 'px; toggle, active state and bottom controls fit the rail.');
    }
  } catch (err) {
    console.error('Collapsed sidebar check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
