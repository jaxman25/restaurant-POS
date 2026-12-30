#!/usr/bin/env node
/**
 * POS "Current Order" panel layout check.
 *
 * The right panel is a flex column:
 *   fixed title -> compact 2-column customer/table controls ->
 *   order items (flex: 1, scrolls internally) -> totals -> action buttons.
 *
 * Checks empty, one-item and many-item carts at desktop and mobile widths:
 *   - the order-items area is the largest region of the panel
 *   - the empty placeholder fills that area and keeps its dashed border
 *   - Add Customer and Occupied Tables sit in one 2-column row, >=44px tall
 *   - totals and Clear / Process Payment stay pinned to the panel bottom
 *   - a long order scrolls inside the items area, not the whole panel
 *
 * Needs the app running:
 *     node tests/browser/pos_cart_layout.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PORT = 9371;
const SIZES = [1440, 768, 360];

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
  const panel = document.querySelector('#pos-tab .pos-cart');
  if (!panel) return { missing: 'panel' };
  const header = panel.querySelector(':scope > h2');
  const tools = panel.querySelector('.customer-section');
  const add = tools && tools.querySelector('.customer-search-toggle');
  const occupied = tools && tools.querySelector('#manage-occupied-tables-btn');
  const items = panel.querySelector('#cart-items');
  const empty = items && items.querySelector('.empty-cart');
  const summary = panel.querySelector(':scope > .cart-summary');
  const actions = panel.querySelector(':scope > .cart-actions');
  const staff = panel.querySelector(':scope > .order-staff-info');
  const notesPanel = panel.querySelector('#customer-notes-panel');
  const loyaltyBadge = panel.querySelector('.loyalty-tier-badge');
  if (!header || !tools || !add || !occupied || !items || !summary || !actions) {
    return { missing: 'panel children' };
  }

  const box = el => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
      display: cs.display,
      overflowY: cs.overflowY,
      paddingTop: parseFloat(cs.paddingTop) || 0,
      paddingBottom: parseFloat(cs.paddingBottom) || 0,
      paddingLeft: parseFloat(cs.paddingLeft) || 0,
      paddingRight: parseFloat(cs.paddingRight) || 0,
    };
  };
  const p = box(panel);
  const t = box(tools);
  const tcs = getComputedStyle(tools);
  return {
    panel: p,
    header: box(header),
    tools: t,
    toolsDisplay: tcs.display,
    toolsColumns: tcs.gridTemplateColumns,
    add: box(add),
    occupied: box(occupied),
    items: box(items),
    itemsClientHeight: items.clientHeight,
    itemsClientWidth: items.clientWidth,
    itemsScrollHeight: items.scrollHeight,
    itemsScrollTop: items.scrollTop,
    empty: empty ? box(empty) : null,
    emptyBorder: empty ? getComputedStyle(empty).borderTopStyle : '',
    cartItems: items.querySelectorAll('.cart-item').length,
    cartLines: [...items.querySelectorAll('.cart-item')].map(el => {
      const nameEl = el.querySelector('.cart-item-name');
      return {
        name: nameEl ? nameEl.textContent : '',
        nameScrollWidth: nameEl ? nameEl.scrollWidth : 0,
        nameClientWidth: nameEl ? nameEl.clientWidth : 0,
        right: el.getBoundingClientRect().right,
        height: el.getBoundingClientRect().height,
      };
    }),
    summary: box(summary),
    actions: box(actions),
    staff: staff ? box(staff) : null,
    notesPanel: !!notesPanel,
    loyaltyBadge: !!loyaltyBadge,
    actionsBottomGap: p.bottom - box(actions).bottom,
    summaryBottomGap: p.bottom - box(summary).bottom,
  };
})()`;

// The panel must be laid out before it is measured. Under load the browser
// can report zero sizes for a moment after a render or a viewport change, and
// the boot code can switch tabs back after the check shows the POS tab.
const LAYOUT_READY = `(() => {
  const tab = document.getElementById('pos-tab');
  if (!tab || !tab.classList.contains('active')) return false;
  const panel = tab.querySelector('.pos-cart');
  if (!panel) return false;
  const tools = panel.querySelector('.customer-section');
  const add = tools && tools.querySelector('.customer-search-toggle');
  const occupied = tools && tools.querySelector('#manage-occupied-tables-btn');
  const items = panel.querySelector('#cart-items');
  const summary = panel.querySelector(':scope > .cart-summary');
  const actions = panel.querySelector(':scope > .cart-actions');
  const header = panel.querySelector(':scope > h2');
  if (!tools || !add || !occupied || !items || !summary || !actions || !header) return false;
  const size = el => el.getBoundingClientRect();
  const p = size(panel);
  const sized = el => { const r = size(el); return r.width > 0 && r.height > 0; };
  return p.width > 0 && p.height > 0
    && sized(header) && sized(tools)
    && sized(add) && sized(occupied)
    && sized(items) && sized(summary)
    && sized(actions);
})()`;

function validate(probe, width, state, failures) {
  const label = `${width}px ${state}`;
  if (!probe || probe.missing) {
    failures.push(`${label}: POS cart panel is missing (${probe ? probe.missing : 'not found'})`);
    return;
  }
  if (probe.panel.display !== 'flex') {
    failures.push(`${label}: panel display is ${probe.panel.display}, expected flex`);
  }
  if (probe.panel.overflowY !== 'hidden') {
    failures.push(`${label}: panel overflow-y is ${probe.panel.overflowY}, expected hidden`);
  }
  if (probe.toolsDisplay !== 'grid' || probe.toolsColumns.trim().split(/\s+/).length !== 2) {
    failures.push(`${label}: controls are ${probe.toolsDisplay} (${probe.toolsColumns}), expected a 2-column grid`);
  }
  if (probe.staff) {
    failures.push(`${label}: the staff name chip is still inside the Current Order panel`);
  }
  if (probe.notesPanel) {
    failures.push(`${label}: the customer notes panel is still inside the Current Order panel`);
  }
  if (probe.loyaltyBadge) {
    failures.push(`${label}: a loyalty chip is injected above the cart`);
  }
  if (probe.header.bottom > probe.tools.top + 1) {
    failures.push(`${label}: the tools row is not directly below the panel header`);
  }
  if (probe.tools.bottom > probe.items.top + 1) {
    failures.push(`${label}: the cart area is not directly below the tools row`);
  }
  if (Math.abs(probe.add.top - probe.occupied.top) > 1) {
    failures.push(`${label}: Add Customer and Occupied Tables are not on one row`);
  }
  if (probe.add.width < 99.5 || probe.occupied.width < 99.5) {
    failures.push(`${label}: control widths are ${Math.round(probe.add.width)} / ${Math.round(probe.occupied.width)}, expected compact side-by-side buttons`);
  }
  if (probe.add.height < 43.5 || probe.occupied.height < 43.5) {
    failures.push(`${label}: control heights are ${Math.round(probe.add.height)} / ${Math.round(probe.occupied.height)}, expected >= 44px`);
  }
  if (probe.occupied.left < probe.add.right + 2) {
    failures.push(`${label}: control columns overlap`);
  }

  if (probe.items.height <= probe.summary.height ||
      probe.items.height <= probe.actions.height ||
      probe.items.height <= probe.tools.height ||
      probe.items.height <= probe.header.height) {
    failures.push(`${label}: order items area is ${Math.round(probe.items.height)}px, not the largest panel region`);
  }
  if (probe.items.overflowY !== 'auto') {
    failures.push(`${label}: order items overflow-y is ${probe.items.overflowY}, expected auto`);
  }
  if (probe.items.bottom > probe.summary.top + 1) {
    failures.push(`${label}: order items overlap the totals`);
  }
  if (probe.summary.bottom > probe.actions.top + 1) {
    failures.push(`${label}: totals overlap the action buttons`);
  }
  if (probe.actionsBottomGap < -1 || probe.actionsBottomGap > 1.5) {
    failures.push(`${label}: actions are ${probe.actionsBottomGap.toFixed(1)}px from the panel bottom, expected pinned`);
  }

  if (state === 'empty') {
    if (probe.cartItems !== 0 || !probe.empty) {
      failures.push(`${label}: empty placeholder is missing`);
      return;
    }
    if (probe.empty.display !== 'flex') {
      failures.push(`${label}: empty placeholder display is ${probe.empty.display}, expected flex`);
    }
    if (probe.emptyBorder !== 'dashed') {
      failures.push(`${label}: empty placeholder border is ${probe.emptyBorder}, expected dashed`);
    }
    const contentHeight = probe.itemsClientHeight - probe.items.paddingTop - probe.items.paddingBottom;
    const contentWidth = probe.itemsClientWidth - probe.items.paddingLeft - probe.items.paddingRight;
    if (probe.empty.height < contentHeight - 2) {
      failures.push(`${label}: empty placeholder height is ${Math.round(probe.empty.height)}px, expected to fill ${Math.round(contentHeight)}px`);
    }
    if (probe.empty.width < contentWidth - 2) {
      failures.push(`${label}: empty placeholder width is ${Math.round(probe.empty.width)}px, expected to fill ${Math.round(contentWidth)}px`);
    }
    if (probe.itemsScrollHeight > probe.itemsClientHeight + 1) {
      failures.push(`${label}: empty order area scrolls (${probe.itemsScrollHeight} > ${probe.itemsClientHeight}), expected the placeholder to fit`);
    }
  } else if (state === 'one') {
    if (probe.cartItems !== 1 || probe.empty) {
      failures.push(`${label}: one-item cart did not render exactly one item without the placeholder`);
    }
  } else if (state === 'variants') {
    // Two sizes of one item are two lines, and a long label wraps inside its
    // line instead of pushing the price out of the panel.
    if (probe.cartItems !== 2) {
      failures.push(`${label}: two sizes of one item rendered ${probe.cartItems} lines, expected 2`);
    }
    probe.cartLines.forEach((line, index) => {
      if (!/\u2014/.test(line.name)) {
        failures.push(`${label}: cart line ${index + 1} has no size label (${line.name})`);
      }
      if (line.nameScrollWidth > line.nameClientWidth + 1) {
        failures.push(`${label}: cart line ${index + 1} label overflows (${line.nameScrollWidth} > ${line.nameClientWidth})`);
      }
      if (line.right > probe.items.right + 1) {
        failures.push(`${label}: cart line ${index + 1} sticks out of the items area`);
      }
    });
  } else if (state === 'many') {
    if (probe.cartItems < 10) {
      failures.push(`${label}: many-item cart rendered ${probe.cartItems} items`);
    }
    if (probe.itemsScrollHeight <= probe.itemsClientHeight) {
      failures.push(`${label}: long order does not scroll inside the items area (${probe.itemsScrollHeight} <= ${probe.itemsClientHeight})`);
    }
    if (probe.itemsScrollTop <= 0) {
      failures.push(`${label}: items area did not scroll after setting scrollTop`);
    }
  }
}

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-cart-layout-'));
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
      "document.readyState === 'complete' && !!document.querySelector('#pos-tab .pos-cart') && typeof renderCart === 'function' && typeof cart !== 'undefined'",
      45000,
    );
    if (!booted) throw new Error('the app never finished loading');

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const reveal = () => evaluate("(() => { const login = document.querySelector('#login-screen'); if (login) login.style.display = 'none'; const dash = document.querySelector('#dashboard'); if (dash) dash.style.display = 'block'; document.querySelectorAll('#dashboard .tab-content').forEach(t => t.classList.remove('active')); const pos = document.getElementById('pos-tab'); if (pos) pos.classList.add('active'); return true; })()");
    await reveal();

    const failures = [];
    const measure = async (width, state) => {
      const deadline = Date.now() + 30000;
      let laidOut = null;
      while (Date.now() < deadline) {
        await reveal();
        let ready = false;
        try {
          ready = await evaluate(LAYOUT_READY);
        } catch { /* the page is still settling */ }
        if (ready) {
          if (state === 'many') {
            // Scroll only after the panel is sized: a scrollTop set before that
            // has no effect, so set it again on every poll until it holds.
            await evaluate("(() => { const items = document.getElementById('cart-items'); if (items) items.scrollTop = items.scrollHeight; return true; })()");
          }
          const probe = await evaluate(PROBE);
          const sized = probe && !probe.missing
            && probe.tools.width > 0 && probe.tools.height > 0
            && probe.add.width > 0 && probe.add.height > 0
            && probe.occupied.width > 0 && probe.occupied.height > 0
            && probe.items.width > 0 && probe.items.height > 0
            && probe.summary.width > 0 && probe.summary.height > 0
            && probe.actions.width > 0 && probe.actions.height > 0;
          if (sized) {
            laidOut = probe;
            if (state !== 'many' || probe.itemsScrollTop > 0) break;
          }
        }
        await sleep(150);
      }
      if (!laidOut) {
        failures.push(`${width}px ${state}: the POS panel never laid out (controls and order items stayed at zero size)`);
        return;
      }
      validate(laidOut, width, state, failures);
    };
    for (const width of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const sizeDeadline = Date.now() + 30000;
      while (Date.now() < sizeDeadline) {
        await reveal();
        try {
          if (await evaluate(LAYOUT_READY)) break;
        } catch { /* the page is still settling */ }
        await sleep(150);
      }

      // Empty cart: big drop-zone, pinned totals and actions.
      await evaluate("(() => { cart = []; selectedCustomer = null; renderCart(); document.getElementById('checkout-btn').disabled = true; return true; })()");
      await reveal();
      await measure(width, 'empty');

      // One item: placeholder goes away, structure stays.
      await evaluate("(() => { cart = [{ id: 900001, name: 'Layout Test Item', price: 250, category: 'Mains' }]; renderCart(); return true; })()");
      await reveal();
      await measure(width, 'one');

      // Two sizes of one item: separate lines, each label wraps inside the panel.
      await evaluate(`(() => {
        cart = [
          { id: 920001, name: 'Family Bucket Chicken With Chips And Kachumbari', price: 500, category: 'Mains', variant_id: 920011, variant_name: '1/4 kg' },
          { id: 920001, name: 'Family Bucket Chicken With Chips And Kachumbari', price: 1800, category: 'Mains', variant_id: 920012, variant_name: '1 kg' },
        ];
        renderCart();
        return true;
      })()`);
      await reveal();
      await measure(width, 'variants');

      // Many items: the list scrolls internally, totals/actions do not move.
      await evaluate(`(() => {
        cart = Array.from({ length: 20 }, (_, i) => ({ id: 910000 + i, name: 'Layout Item ' + (i + 1), price: 100 + i, category: 'Mains' }));
        renderCart();
        return true;
      })()`);
      await reveal();
      await measure(width, 'many');
    }

    if (failures.length) {
      console.error('POS cart layout check failed:');
      failures.forEach(f => console.error(`- ${f}`));
      process.exitCode = 1;
    } else {
      console.log('OK: POS Current Order panel fills and scrolls the items area, with compact controls and pinned totals/actions at ' + SIZES.join('/') + 'px.');
    }
  } catch (err) {
    console.error('POS cart layout check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir behind rather than fail the run */ }
  }
})();
