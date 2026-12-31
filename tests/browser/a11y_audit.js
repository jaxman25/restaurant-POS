#!/usr/bin/env node
/**
 * Accessibility and i18n audit for the POS shell.
 *
 * Checks the things a machine can judge honestly, on the real page:
 *   - every control has an accessible name (text, aria-label or title)
 *   - every form field has a label
 *   - no duplicate ids, no <img> without alt, <html lang> is set
 *   - the focus ring is actually visible on the primary buttons
 *   - every modal fits the viewport at nine widths (360 to 1920) and the page
 *     does not scroll sideways while it is open
 *   - the PIN pad is reachable and operable with the keyboard (real buttons)
 *   - EN/SW/FR have the same keys, and switching language re-renders labels
 *     without a reload
 *
 * It is not a WCAG audit: contrast, screen-reader output and reading order
 * need a human with a screen reader.
 *
 * Needs the app running; it launches its own headless Chrome:
 *
 *     python run.py            # in another terminal
 *     node tests/browser/a11y_audit.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PORT = 9334;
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

const PROBE = `(() => {
  const visible = el => {
    if (!el.getClientRects().length) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };
  const name = el =>
    (el.getAttribute('aria-label') || el.getAttribute('title') ||
     (el.getAttribute('aria-labelledby') ? document.getElementById(el.getAttribute('aria-labelledby'))?.textContent : '') ||
     el.textContent || el.value || '').trim();

  const describe = el =>
    el.tagName.toLowerCase() +
    (el.id ? '#' + el.id : '') +
    (el.className && typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/)[0] : '');

  const namelessButtons = [];
  const unlabelledFields = [];
  const labelledBy = el => {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return true;
    if (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) return true;
    if (el.closest('label')) return true;
    return false;
  };

  document.querySelectorAll('button, a[href], [role="button"]').forEach(el => {
    if (!visible(el)) return;
    if (!name(el)) namelessButtons.push(describe(el));
  });

  document.querySelectorAll('input:not([type="hidden"]), select, textarea').forEach(el => {
    if (!visible(el)) return;
    if (!labelledBy(el) && !el.placeholder) unlabelledFields.push(describe(el));
  });

  const seen = new Map();
  const duplicateIds = [];
  document.querySelectorAll('[id]').forEach(el => {
    const n = (seen.get(el.id) || 0) + 1;
    seen.set(el.id, n);
    if (n === 2) duplicateIds.push(el.id);
  });

  const images = [...document.querySelectorAll('img')]
    .filter(img => visible(img) && !img.hasAttribute('alt'))
    .map(img => img.getAttribute('src') || '(no src)');

  return {
    namelessButtons: [...new Set(namelessButtons)],
    unlabelledFields: [...new Set(unlabelledFields)],
    duplicateIds: [...new Set(duplicateIds)],
    imagesWithoutAlt: images,
    lang: document.documentElement.lang || null,
    vw: window.innerWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
  };
})()`;

// Reading the focused element is left to the caller: the ring must be checked
// after real Tab presses, because programmatic focus() does not match
// :focus-visible and would report a ring that a keyboard user never sees.
const ACTIVE_PROBE = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const s = getComputedStyle(el);
  const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) ||
    (s.boxShadow && s.boxShadow !== 'none');
  return {
    el: el.tagName.toLowerCase() +
      (el.id ? '#' + el.id : '') +
      (el.className && typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\\s+/)[0] : ''),
    text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24),
    ring,
    outline: [s.outlineStyle, s.outlineWidth].join(' '),
  };
})()`;

const MODAL_PROBE = `(() => {
  const modals = [...document.querySelectorAll('.modal')].filter(m => m.querySelector('.modal-content'));
  const results = [];
  const restore = [];
  for (const modal of modals) {
    const prior = modal.style.display;
    restore.push([modal, prior]);
    modal.style.display = 'flex';
    const content = modal.querySelector('.modal-content');
    // Modals animate in (slideUp/scaleIn). Measuring mid-animation reports a
    // translated box and invents an overflow that a user never sees.
    try {
      content.getAnimations({ subtree: true }).forEach(a => {
        try { if (typeof a.finish === 'function') a.finish(); } catch { /* infinite or already finished */ }
      });
    } catch { /* no Web Animations here */ }
    const box = content.getBoundingClientRect();
    const offenders = [...content.querySelectorAll('*')]
      .filter(el => el.getBoundingClientRect().right > box.right + 1)
      .map(el => el.tagName.toLowerCase() +
        (el.id ? '#' + el.id : '') +
        (el.className && typeof el.className === 'string' && el.className.trim()
          ? '.' + el.className.trim().split(/\\s+/)[0] : ''))
      .slice(0, 4);
    results.push({
      id: modal.id || '(no id)',
      width: Math.round(box.width),
      left: Math.round(box.left),
      right: Math.round(box.right),
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      scrollOverflowX: content.scrollWidth - content.clientWidth,
      offenders: [...new Set(offenders)],
      vw: window.innerWidth,
      vh: window.innerHeight,
    });
  }
  for (const [modal, prior] of restore) modal.style.display = prior;
  return results;
})()`;

// The two POS modals must use the shared header, backdrop, focus, sticky
// footer, internal scroll and equal-height option cards.
const POS_MODALS_PROBE = `(() => {
  const issues = [];
  const menuHeader = document.querySelector('#menu-management-modal .modal-header');
  const sharedHeaderBg = menuHeader ? getComputedStyle(menuHeader).backgroundColor : null;
  for (const id of ['table-selection-modal', 'payment-modal']) {
    const modal = document.getElementById(id);
    if (!modal) { issues.push(id + ' is missing'); continue; }
    if (typeof ModalManager !== 'undefined') ModalManager.open(id);
    else modal.style.display = 'flex';
    const content = modal.querySelector('.modal-content');
    if (content && content.getAnimations) {
      try { content.getAnimations({ subtree: true }).forEach(a => a.finish()); } catch (e) {}
    }
    const header = content && content.querySelector('.modal-header');
    if (!header) issues.push(id + ': no shared .modal-header');
    else {
      if (!header.classList.contains('modal-header')) issues.push(id + ': header lacks .modal-header');
      if (getComputedStyle(header).backgroundColor !== sharedHeaderBg) {
        issues.push(id + ': header is not the shared orange used by Menu Management');
      }
    }
    const modalCss = getComputedStyle(modal);
    if (modalCss.position !== 'fixed' || modalCss.backgroundColor === 'rgba(0, 0, 0, 0)' || modalCss.backgroundColor === 'transparent') {
      issues.push(id + ': no backdrop behind the dialog');
    }
    const body = content && content.querySelector('.modal-body');
    if (!body || getComputedStyle(body).overflowY !== 'auto') issues.push(id + ': body does not scroll internally');
    const footer = content && content.querySelector('.modal-footer');
    if (!footer || getComputedStyle(footer).position !== 'sticky') issues.push(id + ': footer is not sticky');
    const buttons = footer ? [...footer.querySelectorAll('button')] : [];
    const has = (text, cls) => buttons.some(b => b.textContent.includes(text) && b.classList.contains(cls));
    if (id === 'table-selection-modal') {
      if (!has('Proceed to Payment', 'btn-primary')) issues.push(id + ': Proceed to Payment is not primary');
      if (!has('Cancel', 'btn-secondary')) issues.push(id + ': Cancel is not secondary');
      const cards = [...modal.querySelectorAll('.order-type-btn')].map(b => Math.round(b.getBoundingClientRect().height));
      if (cards.length !== 3 || Math.max(...cards) - Math.min(...cards) > 1) {
        issues.push(id + ': option cards are not equal height (' + JSON.stringify(cards) + ')');
      }
    } else {
      if (!has('Complete Payment', 'btn-primary')) issues.push(id + ': Complete Payment is not primary');
      if (!has('Cancel', 'btn-secondary')) issues.push(id + ': Cancel is not secondary');
    }
    const focus = document.activeElement && document.activeElement.closest
      ? (document.activeElement.closest('.modal') || {}).id || null : null;
    if (focus !== id) issues.push(id + ': did not receive focus after open');
    if (typeof ModalManager !== 'undefined' && ModalManager.isOpen(id)) ModalManager.close(id);
    else modal.style.display = 'none';
  }
  return issues;
})()`;

// The size chooser must be a labelled dialog whose size rows are real buttons
// with readable names, and it must say "unavailable" instead of offering a size
// when every size is switched off.
const VARIANT_CHOOSER_PROBE = `(() => {
  const issues = [];
  const modal = document.getElementById('menu-variant-modal');
  if (!modal) return ['menu-variant-modal is missing'];
  if (typeof ModalManager !== 'undefined') ModalManager.open('menu-variant-modal');
  else modal.style.display = 'flex';
  const content = modal.querySelector('.modal-content');
  if (!content) issues.push('menu-variant-modal: no .modal-content');
  if (modal.getAttribute('role') !== 'dialog') issues.push('menu-variant-modal: role is not dialog');
  if (modal.getAttribute('aria-modal') !== 'true') issues.push('menu-variant-modal: aria-modal is not true');
  const labelledBy = modal.getAttribute('aria-labelledby');
  const titleEl = labelledBy ? document.getElementById(labelledBy) : null;
  if (!titleEl || !titleEl.textContent.trim()) issues.push('menu-variant-modal: no non-empty title linked by aria-labelledby');
  const closeBtn = modal.querySelector('.close');
  if (!closeBtn) issues.push('menu-variant-modal: no close button');
  else if (!(closeBtn.getAttribute('aria-label') || closeBtn.textContent.trim() || closeBtn.getAttribute('title'))) {
    issues.push('menu-variant-modal: close button has no accessible name');
  }

  menuItems = menuItems || [];
  const item = {
    id: 991001, name: 'A11y Size Check', price: 900, category: 'Mains',
    variants: [
      { id: 991011, name: '1/4 kg', price: 450, is_active: true, sort_order: 0 },
      { id: 991012, name: '1 kg', price: 900, is_active: true, sort_order: 1 },
    ],
  };
  menuItems.push(item);
  openVariantChooser(item);
  const options = [...document.querySelectorAll('#variant-options .variant-option')];
  if (options.length !== 2) issues.push('menu-variant-modal: expected 2 size buttons, found ' + options.length);
  for (const option of options) {
    if (option.tagName !== 'BUTTON') issues.push('menu-variant-modal: a size row is not a button');
    if (!(option.textContent || '').trim()) issues.push('menu-variant-modal: a size button has no text');
    if (option.getAttribute('aria-label')) issues.push('menu-variant-modal: a size button hides its text behind aria-label');
    const box = option.getBoundingClientRect();
    if (box.width < 10 || box.height < 10) issues.push('menu-variant-modal: a size button is not visible');
  }
  const listEl = document.getElementById('variant-options');
  const listBox = listEl ? listEl.getBoundingClientRect() : null;
  const firstBox = options[0] ? options[0].getBoundingClientRect() : null;
  if (listBox && firstBox && (firstBox.left < listBox.left - 1 || firstBox.right > listBox.right + 1)) {
    issues.push('menu-variant-modal: a size button is clipped by the list');
  }

  const emptyItem = {
    id: 991002, name: 'A11y Empty Check', price: 0, category: 'Mains',
    variants: [{ id: 991021, name: 'Old size', price: 100, is_active: false, sort_order: 0 }],
  };
  openVariantChooser(emptyItem);
  const emptyText = listEl ? listEl.textContent : '';
  if (!/unavailable/i.test(emptyText)) {
    issues.push('menu-variant-modal: an item with no active size shows no unavailable message');
  }
  if (document.querySelectorAll('#variant-options .variant-option').length !== 0) {
    issues.push('menu-variant-modal: an item with no active size still offers buttons');
  }

  closeVariantChooser();
  menuItems = menuItems.filter(i => i.id !== item.id && i.id !== emptyItem.id);
  if (typeof ModalManager !== 'undefined' && ModalManager.isOpen('menu-variant-modal')) ModalManager.close('menu-variant-modal');
  else modal.style.display = 'none';
  return issues;
})()`;

// The Process Payment modal must show all four methods when M-Pesa is enabled,
// lay them out as a clean 2×2 grid, and reveal the M-Pesa form when selected.
const MPESA_PROBE = `(() => {
  const issues = [];
  const grid = document.querySelector('#payment-modal .payment-methods');
  if (!grid) return ['payment-modal: payment-methods grid is missing'];
  if (typeof ModalManager !== 'undefined') ModalManager.open('payment-modal');
  else document.getElementById('payment-modal').style.display = 'flex';
  const content = document.querySelector('#payment-modal .modal-content');
  if (content && content.getAnimations) {
    try { content.getAnimations({ subtree: true }).forEach(a => a.finish()); } catch (e) {}
  }
  const gridBox = grid.getBoundingClientRect();
  const ids = ['method-cash', 'method-card', 'method-gift', 'method-mpesa'];
  for (const id of ids) {
    const btn = document.getElementById(id);
    if (!btn) { issues.push('payment-modal: ' + id + ' is missing'); continue; }
    const s = getComputedStyle(btn);
    const r = btn.getBoundingClientRect();
    if (s.display === 'none' || s.visibility === 'hidden' || r.width < 10 || r.height < 10) {
      issues.push('payment-modal: ' + id + ' is not visible');
    } else if (r.left < gridBox.left - 1 || r.right > gridBox.right + 1) {
      issues.push('payment-modal: ' + id + ' is clipped by the grid');
    }
    const label = btn.querySelector('span');
    if (!label || !label.textContent.trim()) issues.push('payment-modal: ' + id + ' has no label');
  }
  const mpesa = document.getElementById('method-mpesa');
  const mpesaStyle = mpesa ? getComputedStyle(mpesa) : null;
  if (mpesaStyle) {
    const whiteOnWhite = mpesaStyle.color === 'rgb(255, 255, 255)' &&
      (mpesaStyle.backgroundColor === 'rgb(255, 255, 255)' || mpesaStyle.backgroundColor === 'rgba(0, 0, 0, 0)') &&
      mpesaStyle.backgroundImage === 'none';
    if (whiteOnWhite) issues.push('payment-modal: M-Pesa text is white on a white background');
  }
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
  if (!grid.classList.contains('has-mpesa')) issues.push('payment-modal: grid lacks has-mpesa class');
  if (cols !== 2) issues.push('payment-modal: four methods should lay out in 2 columns, got ' + cols);
  // Real click: fields must appear and Send Payment Request must be usable.
  if (mpesa) mpesa.click();
  const fields = document.getElementById('mpesa-payment-fields');
  const pay = document.getElementById('mpesa-pay-btn');
  const phone = document.getElementById('mpesa-phone');
  if (!mpesa || !mpesa.classList.contains('active')) issues.push('payment-modal: clicking M-Pesa did not mark it active');
  if (!fields || getComputedStyle(fields).display === 'none') issues.push('payment-modal: M-Pesa fields did not appear');
  if (!phone || getComputedStyle(phone).display === 'none') issues.push('payment-modal: phone input is not visible');
  if (!pay || pay.disabled) issues.push('payment-modal: Send Payment Request is disabled');
  if (typeof ModalManager !== 'undefined') ModalManager.close('payment-modal');
  else document.getElementById('payment-modal').style.display = 'none';
  return issues;
})()`;

// Every field and button the combo parts editor adds must have a name: the
// part select and its quantity are dynamic rows, and the dialog is opened from
// the menu list, so they only exist here.
const COMBO_FORM_PROBE = `(async () => {
  const issues = [];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const named = (el) => {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return true;
    if (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) return true;
    return !!el.closest('label');
  };
  const describe = (el) => el.tagName.toLowerCase() +
    (el.id ? '#' + el.id : '') +
    (el.className && typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(/\\s+/)[0] : '');
  const buttonName = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();

  const check = (root, label) => {
    if (!root) return;
    root.querySelectorAll('input:not([type="hidden"]), select').forEach(el => {
      if (!named(el)) issues.push(label + ': ' + describe(el) + ' has no label');
    });
    root.querySelectorAll('button').forEach(el => {
      if (!buttonName(el)) issues.push(label + ': ' + describe(el) + ' has no name');
    });
  };

  try {
    const menuModal = document.getElementById('menu-management-modal');
    if (!menuModal) return ['menu-management-modal is missing'];
    menuModal.style.display = 'flex';
    if (typeof addNewItemComponentRow !== 'function') {
      issues.push('addNewItemComponentRow is missing');
    } else {
      addNewItemComponentRow();
      await sleep(100);
      const section = document.getElementById('new-item-components-section');
      check(section, 'add form parts');
      if (!section || !section.querySelector('[data-component-row]')) {
        issues.push('the add form did not add a part row to check');
      }
    }

    const plain = (Array.isArray(menuItems) ? menuItems : []).find(item => !item.has_components);
    if (plain && typeof openMenuItemComponents === 'function') {
      await openMenuItemComponents(plain.id, plain.name);
      await sleep(200);
      const dialog = document.getElementById('menu-item-components-modal');
      if (!dialog || getComputedStyle(dialog).display === 'none') {
        issues.push('the Parts dialog did not open for the label check');
      } else {
        if (typeof addMenuItemComponentRow === 'function') {
          addMenuItemComponentRow();
          await sleep(100);
        }
        check(dialog, 'parts dialog');
        const price = document.getElementById('menu-item-combo-price');
        if (price && !named(price)) issues.push('parts dialog: the combo price field has no label');
        if (typeof ModalManager !== 'undefined') ModalManager.close('menu-item-components-modal');
        else dialog.style.display = 'none';
      }
    }

    if (typeof clearNewItemComponents === 'function') clearNewItemComponents();
    menuModal.style.display = 'none';
    return issues;
  } catch (error) {
    try { document.getElementById('menu-management-modal').style.display = 'none'; } catch (e) {}
    issues.push('parts label probe error: ' + error.message);
    return issues;
  }
})()`;

// The Default station selects in the user forms must have a label.
const USER_FORM_PROBE = `(() => {
  const issues = [];
  for (const id of ['new-user-default-station', 'edit-user-default-station']) {
    const el = document.getElementById(id);
    if (!el) { issues.push(id + ' is missing'); continue; }
    const hasLabel = !!(
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-labelledby') ||
      el.getAttribute('title') ||
      (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]'))
    );
    if (!hasLabel) issues.push(id + ' has no label');
  }
  return issues;
})()`;

// The Reports tab controls (including the new Kitchen Stations type) must have labels.
const KITCHEN_REPORT_PROBE = `(() => {
  const issues = [];
  const tab = document.getElementById('reports-tab');
  if (!tab) return ['reports-tab is missing'];
  const activeBefore = [...document.querySelectorAll('.tab-content.active')];
  tab.classList.add('active');
  tab.setAttribute('aria-hidden', 'false');
  for (const id of ['report-type', 'start-date', 'end-date', 'group-by']) {
    const el = document.getElementById(id);
    if (!el) { issues.push('reports control #' + id + ' is missing'); continue; }
    const hasLabel = !!(
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-labelledby') ||
      el.getAttribute('title') ||
      (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) ||
      el.closest('label')
    );
    if (!hasLabel) issues.push('reports control #' + id + ' has no label');
  }
  const type = document.getElementById('report-type');
  if (!type || ![...type.options].some(o => o.value === 'kitchen_stations')) {
    issues.push('reports control #report-type has no Kitchen Stations option');
  }
  if (!document.getElementById('report-station-history-note')) {
    issues.push('the station history note element is missing');
  }
  tab.classList.remove('active');
  tab.setAttribute('aria-hidden', 'true');
  for (const el of activeBefore) {
    el.classList.add('active');
    el.setAttribute('aria-hidden', 'false');
  }
  return issues;
})()`;

// The Adjust Points and Edit Preferences dialogs: every field and button needs
// a name, and every data-i18n key must exist in all three languages.
const CUSTOMER_DIALOG_PROBE = `(() => {
  const issues = [];
  const describe = (el) => el.tagName.toLowerCase() +
    (el.id ? '#' + el.id : '') +
    (el.className && typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(' ')[0] : '');
  const namedField = (el) => {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return true;
    if (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) return true;
    return !!el.closest('label');
  };
  const namedButton = (el) => !!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
    el.getAttribute('title') || (el.textContent || '').trim());
  const langs = Object.keys(languageData);
  for (const id of ['customer-points-adjust-modal', 'customer-preferences-modal']) {
    const modal = document.getElementById(id);
    if (!modal) { issues.push(id + ' is missing'); continue; }
    if (modal.getAttribute('role') !== 'dialog' || modal.getAttribute('aria-modal') !== 'true') {
      issues.push(id + ': not a modal dialog');
    }
    const labelledBy = modal.getAttribute('aria-labelledby');
    const titleEl = labelledBy ? document.getElementById(labelledBy) : null;
    if (!titleEl || !titleEl.textContent.trim()) issues.push(id + ': no linked title');
    modal.querySelectorAll('input:not([type="hidden"]), select, textarea').forEach(el => {
      if (!namedField(el)) issues.push(id + ': ' + describe(el) + ' has no label');
    });
    modal.querySelectorAll('button').forEach(el => {
      if (!namedButton(el)) issues.push(id + ': ' + describe(el) + ' has no accessible name');
    });
    modal.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      for (const lang of langs) {
        if (!languageData[lang][key]) issues.push(id + ': i18n key ' + key + ' missing in ' + lang);
      }
    });
  }
  return issues;
})()`;

const I18N_PROBE = `(() => {
  const langs = Object.keys(languageData);
  const en = Object.keys(languageData.en);
  const missing = {};
  for (const lang of langs) {
    if (lang === 'en') continue;
    const codes = new Set(Object.keys(languageData[lang]));
    missing[lang] = en.filter(k => !codes.has(k));
  }
  return { langs, enKeys: en.length, missing };
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-a11y-'));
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
  const failures = [];
  try {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch { /* not up yet */ }
      await sleep(250);
    }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    const pending = new Map();
    let nextId = 1;
    const pageErrors = [];
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.text);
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
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value;
    };

    // Wait for the document and the app's first render (the login screen).
    // Poll for the real condition and allow a slow single-worker boot to finish.
    let rendered = false;
    const bootDeadline = Date.now() + 45000;
    while (Date.now() < bootDeadline) {
      try {
        const state = await evaluate("document.readyState === 'complete' && !!document.querySelector('#login-screen') && typeof login === 'function'");
        if (state) { rendered = true; break; }
      } catch { /* the page may still be navigating */ }
      await sleep(250);
    }
    if (!rendered) throw new Error('the app never finished loading');

    // ---- login screen -------------------------------------------------
    const login = await evaluate(PROBE);
    const loginProblems = (label, r) => {
      r.namelessButtons.forEach(v => failures.push(`${label}: control with no accessible name -> ${v}`));
      r.unlabelledFields.forEach(v => failures.push(`${label}: form field with no label -> ${v}`));
      r.imagesWithoutAlt.forEach(v => failures.push(`${label}: image without alt -> ${v}`));
      r.duplicateIds.forEach(v => failures.push(`${label}: duplicate id -> ${v}`));
      if (!r.lang) failures.push(`${label}: <html> has no lang attribute`);
    };

    // Prove the checks can fail: plant one of each violation, confirm the probe
    // sees them, then take them away again. An audit that cannot detect a
    // planted problem is reporting nothing.
    const planted = await evaluate(`((probe) => {
      const btn = document.createElement('button');
      btn.className = 'audit-selftest-button';
      const field = document.createElement('input');
      field.type = 'text';
      field.className = 'audit-selftest-input';
      const dup = document.createElement('div');
      dup.id = 'login-screen';
      dup.className = 'audit-selftest-dup';
      document.body.append(btn, field, dup);
      const found = eval(probe);
      [btn, field, dup].forEach(el => el.remove());
      return found;
    })(${JSON.stringify(PROBE)})`);
    const selfTest = [
      ['nameless button', planted.namelessButtons.some(v => v.includes('audit-selftest-button'))],
      ['unlabelled input', planted.unlabelledFields.some(v => v.includes('audit-selftest-input'))],
      ['duplicate id', planted.duplicateIds.includes('login-screen')],
    ];
    for (const [what, caught] of selfTest) {
      if (!caught) failures.push(`audit self-test: the detector missed a planted ${what}`);
    }

    loginProblems('login', login);

    // The PIN pad must be real buttons, reachable by Tab.
    const pinPad = await evaluate(`(() => {
      const pad = document.querySelector('.pin-pad');
      if (!pad) return { missing: true };
      const keys = [...pad.querySelectorAll('button, [role="button"], div[onclick]')];
      return {
        total: keys.length,
        notButtons: keys.filter(k => k.tagName !== 'BUTTON').length,
        untabbable: keys.filter(k => k.tabIndex < 0).length,
        unnamed: keys.filter(k => !((k.getAttribute('aria-label') || k.textContent || '').trim())).length,
      };
    })()`);
    if (pinPad.missing) failures.push('login: no PIN pad found');
    else {
      if (pinPad.notButtons) failures.push(`login: ${pinPad.notButtons} PIN keys are not <button> elements`);
      if (pinPad.untabbable) failures.push(`login: ${pinPad.untabbable} PIN keys cannot be reached with Tab`);
      if (pinPad.unnamed) failures.push(`login: ${pinPad.unnamed} PIN keys have no accessible name`);
    }

    // Language switch must re-render labels without a reload.
    const langSwitch = await evaluate(`(() => {
      const el = document.querySelector('[data-i18n="login"]') || document.querySelector('[data-i18n]');
      if (!el) return { skipped: true };
      const key = el.getAttribute('data-i18n');
      switchLanguage('en');
      const en = el.textContent.trim();
      switchLanguage('sw');
      const sw = el.textContent.trim();
      switchLanguage('fr');
      const fr = el.textContent.trim();
      switchLanguage('en');
      return { key, en, sw, fr, restored: el.textContent.trim() };
    })()`);
    if (langSwitch.skipped) failures.push('i18n: no [data-i18n] element to switch');
    else {
      if (langSwitch.sw === langSwitch.en) failures.push(`i18n: "${langSwitch.key}" did not change in Swahili`);
      if (langSwitch.fr === langSwitch.en) failures.push(`i18n: "${langSwitch.key}" did not change in French`);
    }

    const i18n = await evaluate(I18N_PROBE);
    for (const [lang, keys] of Object.entries(i18n.missing || {})) {
      if (keys.length) {
        failures.push(`i18n: ${keys.length} key(s) missing in ${lang} (e.g. ${keys.slice(0, 5).join(', ')})`);
      }
    }

    // ---- dashboard ----------------------------------------------------
    // Reveal the shell before each poll: a boot tick may hide it again while
    // the app is still loading.
    const revealDashboard = () => evaluate(`(() => {
      const login = document.querySelector('#login-screen');
      if (login) login.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      return true;
    })()`);
    let laidOut = false;
    const layoutDeadline = Date.now() + 45000;
    while (Date.now() < layoutDeadline) {
      await revealDashboard();
      try {
        const h = await evaluate("(()=>{const b=document.querySelector('.top-bar');return b?Math.round(b.getBoundingClientRect().height):0;})()");
        if (h > 0) { laidOut = true; break; }
      } catch { /* the page may still be navigating */ }
      await sleep(250);
    }
    if (!laidOut) throw new Error('dashboard never laid out');

    const dash = await evaluate(PROBE);
    loginProblems('dashboard', dash);

    // Walk the page with Tab, the way a keyboard-only cashier does.
    const tab = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await sleep(60);
      return evaluate(ACTIVE_PROBE);
    };
    await evaluate('document.body.focus()');
    const focus = [];
    for (let i = 0; i < 12; i++) {
      const active = await tab();
      if (!active) continue;
      if (!focus.some(f => f.el === active.el && f.text === active.text)) focus.push(active);
    }
    if (!focus.length) failures.push('focus: Tab reached no control on the dashboard');
    for (const f of focus) {
      if (!f.ring) failures.push(`focus: ${f.el} ("${f.text}") has no visible focus ring (outline ${f.outline})`);
    }

    // Stub the branch status so the M-Pesa method button is enabled for the
    // modal checks, then let checkMpesaStatus() apply it through the real code.
    const mpesaSetup = await evaluate(`(async () => {
      const realFetch = window.fetch;
      window.fetch = (url, ...args) => String(url).includes('/api/mpesa/status')
        ? Promise.resolve(new Response(JSON.stringify({
            success: true, is_configured: true, is_active: true,
            payment_method: 'paybill', shortcode: '174379',
          }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
        : realFetch(url, ...args);
      await checkMpesaStatus();
      const btn = document.getElementById('method-mpesa');
      const grid = document.querySelector('#payment-modal .payment-methods');
      return {
        buttonShown: !!btn && getComputedStyle(btn).display !== 'none',
        gridHasMpesa: !!grid && grid.classList.contains('has-mpesa'),
      };
    })()`);
    if (!mpesaSetup.buttonShown) failures.push('M-Pesa setup: button did not show for an enabled branch');
    if (!mpesaSetup.gridHasMpesa) failures.push('M-Pesa setup: grid did not get the has-mpesa class');

    // ---- combo parts labels --------------------------------------------
    const comboIssues = await evaluate(COMBO_FORM_PROBE);
    for (const issue of comboIssues || []) failures.push(issue);

    // ---- user form labels ----------------------------------------------
    const userFormIssues = await evaluate(USER_FORM_PROBE);
    for (const issue of userFormIssues || []) failures.push(issue);

    // ---- customer 360 dialog labels + i18n -----------------------------
    const customerDialogIssues = await evaluate(CUSTOMER_DIALOG_PROBE);
    for (const issue of customerDialogIssues || []) failures.push(issue);

    // ---- reports controls labels ---------------------------------------
    const reportControlIssues = await evaluate(KITCHEN_REPORT_PROBE);
    for (const issue of reportControlIssues || []) failures.push(issue);

    // ---- modals per width --------------------------------------------
    const modalRows = [];
    let posModalIssues = 0;
    let mpesaModalIssues = 0;
    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(300);
      const page = await evaluate(PROBE);
      if (page.pageOverflow > 0) failures.push(`${width}px: page scrolls sideways by ${page.pageOverflow}px`);

      const posIssues = await evaluate(POS_MODALS_PROBE);
      posModalIssues += posIssues.length;
      for (const issue of posIssues) failures.push(`${width}px: ${issue}`);

      const mpesaIssues = await evaluate(MPESA_PROBE);
      mpesaModalIssues += mpesaIssues.length;
      for (const issue of mpesaIssues) failures.push(`${width}px: ${issue}`);

      const chooserIssues = await evaluate(VARIANT_CHOOSER_PROBE);
      for (const issue of chooserIssues) failures.push(`${width}px: ${issue}`);

      const modals = await evaluate(MODAL_PROBE);
      for (const m of modals) {
        const tooWide = m.right > m.vw + 1 || m.left < -1;
        const tooTall = m.bottom > m.vh + 1 || m.top < -1;
        if (tooWide || tooTall || m.scrollOverflowX > 0) {
          modalRows.push({ width, ...m, tooWide, tooTall });
          failures.push(
            `${width}px: modal ${m.id} does not fit ` +
            `(box ${m.width}x${m.bottom - m.top}px at ${m.left},${m.top}; viewport ${m.vw}x${m.vh}` +
            `${m.scrollOverflowX > 0 ? `, overflows internally by ${m.scrollOverflowX}px` : ''}` +
            `${m.offenders.length ? ` -> ${m.offenders.join(', ')}` : ''})`,
          );
        }
      }
    }

    // ---- report -------------------------------------------------------
    console.log(`login     nameless=${login.namelessButtons.length} unlabelled=${login.unlabelledFields.length} ` +
      `dupIds=${login.duplicateIds.length} noAlt=${login.imagesWithoutAlt.length} lang=${login.lang}`);
    console.log(`self-test ${selfTest.filter(([, caught]) => caught).length}/${selfTest.length} planted violations detected`);
    console.log(`PIN pad   keys=${pinPad.total} notButtons=${pinPad.notButtons || 0} untabbable=${pinPad.untabbable || 0} unnamed=${pinPad.unnamed || 0}`);
    console.log(`i18n      ${i18n.langs.join('/')} en=${i18n.enKeys} missing=` +
      Object.entries(i18n.missing || {}).map(([l, k]) => `${l}:${k.length}`).join(' '));
    console.log(`language  "${langSwitch.key}": en="${langSwitch.en}" sw="${langSwitch.sw}" fr="${langSwitch.fr}"`);
    console.log(`dashboard nameless=${dash.namelessButtons.length} unlabelled=${dash.unlabelledFields.length} ` +
      `dupIds=${dash.duplicateIds.length} noAlt=${dash.imagesWithoutAlt.length}`);
    console.log(`focus     ${focus.filter(f => f.ring).length}/${focus.length} tab stops show a ring` +
      (focus.length ? ` (${focus.map(f => f.text || f.el).slice(0, 5).join(', ')}...)` : ''));
    console.log(`modals    ${modalRows.length} fitting problem(s) across ${WIDTHS.length} widths`);
    console.log(`POS modals table-selection + payment: ${posModalIssues} style/fit problem(s)`);
    console.log(`POS payment methods (Cash/Card/Gift Card/M-Pesa): ${mpesaModalIssues} visibility/layout problem(s) across ${WIDTHS.length} widths`);
    if (dash.duplicateIds.length) console.log(`  duplicate ids: ${dash.duplicateIds.slice(0, 8).join(', ')}`);
    if (pageErrors.length) console.log(`page errors: ${pageErrors.slice(0, 3).join(' | ')}`);

    if (failures.length) {
      console.error(`\n${failures.length} accessibility problem(s):`);
      failures.slice(0, 40).forEach(f => console.error('  ' + f));
      process.exitCode = 1;
    } else {
      console.log('\nOK: no violations in the checks above.');
    }
  } catch (err) {
    console.error('Audit failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
