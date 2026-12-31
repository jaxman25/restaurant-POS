#!/usr/bin/env node
/**
 * Stacking check for modals.
 *
 * A modal opened from another modal has to paint in front of the one it came
 * from. When it does not, the user sees a backdrop that cannot be dismissed and
 * no dialog: the app looks frozen. The z-index of every modal is assigned in JS,
 * so the order is testable without looking at pixels: for each pair, open both
 * and ask the browser which element is actually at the point where the second
 * dialog's content sits.
 *
 * Checks, in the order a cashier would hit them:
 *   - parent then child, for the flows that really nest (payment -> customers,
 *     settings -> change PIN, tables -> sections, ...)
 *   - open A, open B, close A, open C: C must still be in front of B
 *   - bring a lower modal to the front: it must get above the top one
 *   - a modal shown by direct DOM (what the inline onclick handlers do) must be
 *     auto-tracked in front of its parent
 *   - a modal nested in the markup must not be clipped by its parent
 *
 * Needs the app running; it launches its own headless Chrome:
 *
 *     python run.py
 *     node tests/browser/modal_stack.js
 *
 * Optional env: APP_URL (default http://127.0.0.1:5000), CHROME_PATH.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PORT = 9336;

// Flows where one modal opens another, taken from the screens that do it.
const PAIRS = [
  ['payment-modal', 'customer-management-modal'],
  ['customer-management-modal', 'customer-clv-modal'],
  ['customer-management-modal', 'customer-points-adjust-modal'],
  ['customer-360-modal', 'customer-preferences-modal'],
  ['user-management-modal', 'edit-user-modal'],
  ['table-management-modal', 'section-modal'],
  ['table-management-modal', 'table-item-modal'],
  ['security-settings-modal', 'change-pin-modal'],
  ['menu-management-modal', 'quick-add-ingredient-modal'],
  ['add-inventory-modal', 'receive-stock-modal'],
  ['view-branches-modal', 'edit-branch-modal'],
  ['restaurant-settings-modal', 'currency-settings-modal'],
  ['table-selection-modal', 'payment-modal'],
  ['pos-customer-modal', 'customer-modal'],
  ['kitchen-stations-modal', 'edit-kitchen-station-modal'],
  ['kitchen-stations-modal', 'delete-confirm-modal'],
  ['menu-management-modal', 'menu-item-stations-modal'],
  ['menu-management-modal', 'menu-item-variants-modal'],
  ['menu-management-modal', 'menu-item-components-modal'],
  // Quick Add is a child of Manage Recipe: the recipe modal must stay open
  // behind it, not be replaced by it.
  ['recipe-management-modal', 'quick-add-ingredient-modal'],
  // The size chooser must never paint behind an open dialog.
  ['payment-modal', 'menu-variant-modal'],
];

// The real click path: Manage Recipe stays open, Quick Add opens on top, and
// closing Quick Add puts Manage Recipe back on top. This is the guardrail for
// the bug where Quick Add closed its parent and reopened it afterwards.
const RECIPE_QUICK_ADD_PROBE = `(async () => {
  const issues = [];
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  for (const m of ModalManager.getStack()) ModalManager.close(m.id);
  if (typeof window.manageRecipe !== 'function') return ['manageRecipe is missing'];
  if (typeof window.showQuickAddIngredientModalForRecipe !== 'function') {
    return ['showQuickAddIngredientModalForRecipe is missing'];
  }

  try {
    await window.manageRecipe(1, 'Stack Check');
  } catch (e) {
    return ['manageRecipe failed: ' + e.message];
  }
  const parent = document.getElementById('recipe-management-modal');
  if (!parent) return ['recipe-management-modal was not created'];
  if (!ModalManager.isOpen('recipe-management-modal')) issues.push('Manage Recipe is not in the modal stack');
  const parentZ = parseInt(getComputedStyle(parent).zIndex, 10) || 0;

  const quickAddBtn = [...parent.querySelectorAll('button')]
    .find(b => /Quick Add New Ingredient/i.test(b.textContent));
  if (!quickAddBtn) issues.push('the Quick Add New Ingredient button is missing');
  else quickAddBtn.click();
  await frame();
  await frame();

  const child = document.getElementById('quick-add-ingredient-modal');
  if (!child) {
    issues.push('quick-add-ingredient-modal is missing');
  } else {
    const childZ = parseInt(getComputedStyle(child).zIndex, 10) || 0;
    if (!ModalManager.isOpen('quick-add-ingredient-modal')) issues.push('Quick Add did not open through ModalManager');
    if (!(childZ > parentZ)) issues.push('Quick Add is not above Manage Recipe (z ' + childZ + ' vs ' + parentZ + ')');
    const childCss = getComputedStyle(child);
    if (childCss.position !== 'fixed' || childCss.backgroundColor === 'rgba(0, 0, 0, 0)' || childCss.backgroundColor === 'transparent') {
      issues.push('Quick Add has no backdrop');
    }
    const box = (child.querySelector('.modal-content') || child).getBoundingClientRect();
    if (!(box.top >= -1 && box.left >= -1 && box.bottom <= window.innerHeight + 1 && box.right <= window.innerWidth + 1)) {
      issues.push('Quick Add does not fit the viewport');
    }
    const focus = document.activeElement && document.activeElement.closest
      ? (document.activeElement.closest('.modal') || {}).id || null : null;
    if (focus !== 'quick-add-ingredient-modal') issues.push('focus is not inside Quick Add (' + (focus || 'none') + ')');
    const stack = ModalManager.getStack().map(m => m.id);
    const parentIndex = stack.indexOf('recipe-management-modal');
    const childIndex = stack.indexOf('quick-add-ingredient-modal');
    if (!(parentIndex !== -1 && childIndex > parentIndex)) {
      issues.push('Quick Add is not a child of Manage Recipe in the stack (' + stack.join(' > ') + ')');
    }
    if (getComputedStyle(parent).display === 'none') issues.push('Manage Recipe is hidden while Quick Add is open');
    if (parentZ > childZ) issues.push('the dimmed Manage Recipe paints in front of Quick Add');
  }

  if (typeof closeQuickAddIngredientModal === 'function') closeQuickAddIngredientModal();
  await frame();
  await frame();
  if (ModalManager.isOpen('quick-add-ingredient-modal')) issues.push('Quick Add stayed open after closing it');
  if (!ModalManager.isOpen('recipe-management-modal')) issues.push('Manage Recipe is not open after Quick Add closed');
  const top = ModalManager.getStack().slice(-1)[0];
  if (!top || top.id !== 'recipe-management-modal') {
    issues.push('the top modal after closing Quick Add is ' + (top ? top.id : 'none'));
  }
  if (parent && getComputedStyle(parent).display === 'none') issues.push('Manage Recipe is not visible after Quick Add closed');

  if (typeof window.closeRecipeManagementModal === 'function') window.closeRecipeManagementModal();
  return issues;
})()`;

// A tap on a tile with sizes opens the chooser over the POS panel, starts focus
// on the first size, and hands focus back to the tile when it closes.
const VARIANT_CHOOSER_PROBE = `(async () => {
  const issues = [];
  if (typeof chooseMenuItem !== 'function') return ['chooseMenuItem is missing'];
  if (typeof closeVariantChooser !== 'function') return ['closeVariantChooser is missing'];
  for (const m of ModalManager.getStack()) ModalManager.close(m.id);

  const item = {
    id: 990001,
    name: 'Chooser Check',
    price: 900,
    category: 'Mains',
    variants: [
      { id: 990011, name: 'Small', price: 400, is_active: true, sort_order: 0 },
      { id: 990012, name: 'Large', price: 900, is_active: true, sort_order: 1 },
    ],
  };
  const restore = () => {
    menuItems = menuItems.filter(i => i.id !== item.id);
    renderMenu();
  };
  // A hidden tab cannot take focus, so show the till first.
  const showTill = () => {
    // The app's own boot can hide the dashboard again after the check reveals
    // it, so re-assert visibility on every wait step.
    const login = document.querySelector('#login-screen');
    if (login) login.style.display = 'none';
    const dash = document.getElementById('dashboard');
    if (dash) dash.style.display = 'block';
    document.querySelectorAll('#dashboard .tab-content').forEach(t => t.classList.remove('active'));
    const posTab = document.getElementById('pos-tab');
    if (posTab) posTab.classList.add('active');
    // The category filter hides items from other categories; show them all so
    // the injected tile is drawn whatever filter the till last used.
    if (typeof currentFilter !== 'undefined' && currentFilter !== 'all') currentFilter = 'all';
  };

  // The app may still be finishing its own boot (last-tab restore, first menu
  // paint), which can hide the till again. Wait until the injected tile is
  // really drawn and can take focus, instead of assuming one render is enough.
  let tile = null;
  const tileDeadline = Date.now() + 20000;
  while (Date.now() < tileDeadline) {
    showTill();
    menuItems = menuItems.filter(i => i.id !== item.id);
    menuItems.push(item);
    renderMenu();
    tile = [...document.querySelectorAll('#menu-grid .menu-item')]
      .find(t => t.textContent.includes('Chooser Check'));
    if (tile && tile.getClientRects().length) break;
    tile = null;
    await new Promise(r => setTimeout(r, 200));
  }
  if (!tile) {
    const grid = document.getElementById('menu-grid');
    const detail = 'menuItems: ' + (typeof menuItems !== 'undefined' ? menuItems.length : 'undefined') +
      '; has the item: ' + (typeof menuItems !== 'undefined' && menuItems.some(i => i.id === item.id)) +
      '; filter: ' + (typeof currentFilter !== 'undefined' ? currentFilter : 'undefined') +
      '; search: ' + JSON.stringify((document.getElementById('menu-search') || {}).value || '') +
      '; grid children: ' + (grid ? grid.children.length : 'no grid') +
      '; grid text: ' + JSON.stringify(grid ? String(grid.textContent).slice(0, 60) : '') +
      '; grid shown: ' + (grid ? grid.getClientRects().length > 0 : false) +
      '; till shown: ' + ((document.getElementById('pos-tab') || {}).getClientRects ? document.getElementById('pos-tab').getClientRects().length > 0 : false);
    restore();
    return ['the size tile is not on the menu grid (' + detail + ')'];
  }
  tile.focus();
  if (document.activeElement !== tile) { restore(); return ['the size tile cannot take focus']; }
  tile.click();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  const modal = document.getElementById('menu-variant-modal');
  if (!modal) { restore(); return ['menu-variant-modal is missing']; }
  if (!ModalManager.isOpen('menu-variant-modal')) issues.push('a size tap did not open the chooser through ModalManager');
  const css = getComputedStyle(modal);
  if (!(css.position === 'fixed' && css.backgroundColor !== 'rgba(0, 0, 0, 0)' && css.backgroundColor !== 'transparent')) {
    issues.push('no visible backdrop behind the chooser');
  }
  const box = (modal.querySelector('.modal-content') || modal).getBoundingClientRect();
  if (!(box.top >= -1 && box.left >= -1 && box.bottom <= window.innerHeight + 1 && box.right <= window.innerWidth + 1)) {
    issues.push('the chooser does not fit the viewport');
  }
  const first = document.querySelector('#variant-options .variant-option');
  if (!first) issues.push('the chooser shows no size option');
  if (!first || document.activeElement !== first) {
    issues.push('focus did not start on the first size');
  }
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height / 2, 60));
  const owner = hit && hit.closest ? hit.closest('.modal') : null;
  if (!owner || owner.id !== 'menu-variant-modal') issues.push('the chooser does not paint in front of the POS panel');

  const who = el => !el ? 'nothing' : (el.id ? '#' + el.id : (el.className ? el.tagName + '.' + String(el.className).split(' ')[0] : el.tagName));
  const focusBefore = who(document.activeElement);
  const stack = (ModalManager.openModals || []).filter(m => m.id === 'menu-variant-modal');
  const onCloseReady = stack.some(m => m.options && typeof m.options.onClose === 'function');
  const triggerIsTile = typeof variantChooserTrigger !== 'undefined' && variantChooserTrigger === tile;
  const reachable = !!(tile.getClientRects().length);
  closeVariantChooser();
  await new Promise(r => requestAnimationFrame(() => r()));
  if (ModalManager.isOpen('menu-variant-modal')) issues.push('the chooser stayed open after closing it');
  if (document.activeElement !== tile) {
    issues.push('focus did not return to the tile after closing the chooser (focus on the option: ' +
      focusBefore + '; focus after close: ' + who(document.activeElement) +
      '; tile still in the page: ' + document.contains(tile) +
      '; tile rendered: ' + reachable +
      '; trigger was the tile: ' + triggerIsTile +
      '; onClose registered: ' + onCloseReady +
      '; chooser stack entries: ' + stack.length + ')');
  }

  restore();
  return issues;
})()`;

const POS_CUSTOMER_WIDTHS = [1920, 1600, 1440, 1280, 1024, 900, 768, 480, 360];

// Add Customer opens the customer picker without reflowing the POS panel.
const POS_CUSTOMER_PROBE = `(async () => {
  const issues = [];
  if (typeof toggleCustomerSearch !== 'function') return ['toggleCustomerSearch is missing'];
  for (const m of ModalManager.getStack()) ModalManager.close(m.id);
  const itemsBefore = document.getElementById('cart-items');
  const itemsBoxBefore = itemsBefore ? itemsBefore.getBoundingClientRect() : null;
  toggleCustomerSearch();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const modal = document.getElementById('pos-customer-modal');
  if (!modal) return ['pos-customer-modal is missing'];
  const content = modal.querySelector('.modal-content');
  try { content.getAnimations({ subtree: true }).forEach(a => a.finish()); } catch (e) {}
  const box = content.getBoundingClientRect();
  const css = getComputedStyle(modal);
  const focus = document.activeElement && document.activeElement.closest
    ? (document.activeElement.closest('.modal') || {}).id || null : null;
  if (!ModalManager.isOpen('pos-customer-modal')) issues.push('Add Customer did not open through ModalManager');
  if (!(css.position === 'fixed' && css.backgroundColor !== 'rgba(0, 0, 0, 0)' && css.backgroundColor !== 'transparent')) {
    issues.push('no visible backdrop behind the dialog');
  }
  if (!(box.top >= -1 && box.left >= -1 && box.bottom <= window.innerHeight + 1 && box.right <= window.innerWidth + 1)) {
    issues.push('dialog does not fit the viewport');
  }
  if (focus !== 'pos-customer-modal') issues.push('focus is not inside the modal (' + (focus || 'none') + ')');
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height / 2, 80));
  const owner = hit && hit.closest ? hit.closest('.modal') : null;
  if (!owner || owner.id !== 'pos-customer-modal') issues.push('dialog does not paint in front of the POS panel');
  const itemsAfter = document.getElementById('cart-items');
  const itemsBoxAfter = itemsAfter ? itemsAfter.getBoundingClientRect() : null;
  if (itemsBoxBefore && itemsBoxAfter &&
      (Math.abs(itemsBoxBefore.top - itemsBoxAfter.top) > 1 || Math.abs(itemsBoxBefore.height - itemsBoxAfter.height) > 1)) {
    issues.push('the cart area reflowed when the modal opened');
  }
  if (!document.getElementById('customer-search')) issues.push('customer search input is missing');
  if (!document.getElementById('customer-search-results')) issues.push('customer search results list is missing');

  // Selecting a customer keeps the picker open and shows the details inside it.
  const firstRow = document.querySelector('#customer-search-results .customer-result-item');
  if (firstRow) {
    firstRow.click();
    await new Promise(r => setTimeout(r, 350));
    if (!ModalManager.isOpen('pos-customer-modal')) issues.push('the picker closed when a customer was selected');
    const badge = document.getElementById('selected-customer-badge');
    if (!badge || badge.getBoundingClientRect().height === 0) issues.push('the selected customer is not shown inside the modal');
    if (!badge || !modal.contains(badge)) issues.push('the customer badge is outside the Add Customer modal');
    const notes = document.getElementById('customer-notes-panel');
    if (!notes || !modal.contains(notes)) issues.push('the notes panel is not inside the Add Customer modal');
    const rowSelected = document.querySelector('#customer-search-results .customer-result-item.selected');
    if (!rowSelected) issues.push('the picked customer row has no Selected state');
    const itemsBoxSelected = itemsAfter ? itemsAfter.getBoundingClientRect() : null;
    if (itemsBoxBefore && itemsBoxSelected &&
        (Math.abs(itemsBoxBefore.top - itemsBoxSelected.top) > 1 || Math.abs(itemsBoxBefore.height - itemsBoxSelected.height) > 1)) {
      issues.push('the cart area reflowed when a customer was selected');
    }
  }

  if (ModalManager.isOpen('pos-customer-modal')) ModalManager.close('pos-customer-modal');
  return issues;
})()`;

// Colour helpers used by the contrast probes below. They run inside the page.
const CONTRAST_HELPERS = `
  // color-mix() is reported as color(srgb 0.96 0.86 0.75), not rgba, so the
  // parser has to read both forms or every mixed token looks transparent.
  const parse = value => {
    const text = String(value);
    const rgb = text.match(/rgba?\\(([^)]+)\\)/);
    if (rgb) {
      const p = rgb[1].split(',').map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    const srgb = text.match(/color\\(srgb\\s+([^)]+)\\)/);
    if (!srgb) return null;
    const p = srgb[1].split(/[\\s\\/]+/).filter(Boolean).map(Number);
    if (p.length < 3) return null;
    return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (fg, bg) => {
    const a = lum(fg), b = lum(bg);
    const hi = Math.max(a, b), lo = Math.min(a, b);
    return (hi + 0.05) / (lo + 0.05);
  };
  const overWhite = c => c.a >= 1 ? c : ({
    r: c.r * c.a + 255 * (1 - c.a),
    g: c.g * c.a + 255 * (1 - c.a),
    b: c.b * c.a + 255 * (1 - c.a),
    a: 1,
  });
`;

// The Customer 360 and CLV stat cards must stay readable. Both used to paint
// white text on pale pastel card backgrounds, which made the labels and values
// nearly invisible. Render each modal from a stub customer and measure the
// label/value contrast against the card background (AA: 4.5 for text, 3 for the
// large value numbers).
const STAT_CARD_CONTRAST_PROBE = `(async () => {
  const issues = [];
${CONTRAST_HELPERS}
  const check = (modalId) => {
    const modal = document.getElementById(modalId);
    if (!modal) { issues.push(modalId + ': the modal is missing'); return; }
    const cards = [...modal.querySelectorAll('.clv-stat-card')];
    if (cards.length < 4) { issues.push(modalId + ': expected 4 stat cards, found ' + cards.length); return; }
    cards.forEach((card, index) => {
      const bg = parse(getComputedStyle(card).backgroundColor);
      if (!bg || bg.a === 0) { issues.push(modalId + ': stat card ' + (index + 1) + ' has no solid background'); return; }
      const bgSolid = overWhite(bg);
      [['label', '.clv-stat-label, .stat-label', 4.5], ['value', '.clv-stat-value, .stat-value', 3]].forEach(([name, sel, min]) => {
        const el = card.querySelector(sel);
        if (!el) { issues.push(modalId + ': stat card ' + (index + 1) + ' has no ' + name); return; }
        const fg = parse(getComputedStyle(el).color);
        if (!fg) { issues.push(modalId + ': stat card ' + (index + 1) + ' ' + name + ' has no color'); return; }
        const c = ratio(overWhite(fg), bgSolid);
        if (!(c >= min)) {
          issues.push(modalId + ': stat card ' + (index + 1) + ' ' + name + ' contrast is ' + c.toFixed(2) + ':1, below ' + min + ':1');
        }
      });
    });
  };
  const stub = { id: 'contrast-check', name: 'Contrast Check', phone: '0700000000', totalSpent: 125, visitCount: 2, loyaltyPoints: 1, createdAt: new Date().toISOString() };

  if (typeof renderEnhancedCustomer360Profile !== 'function') {
    issues.push('renderEnhancedCustomer360Profile is missing');
  } else {
    ModalManager.open('customer-360-modal');
    try {
      renderEnhancedCustomer360Profile({
        customer: stub, preferences: {}, communications: [], feedback: [], notes: [],
        churnRisk: { risk_level: 'low', risk_score: 0 }, clvHistory: [], purchases: [], segmentInfo: {},
      });
      check('customer-360-modal');
    } catch (e) {
      issues.push('customer-360-modal did not render: ' + e.message);
    }
    ModalManager.close('customer-360-modal');
  }

  if (typeof renderCustomerCLVModalLocal !== 'function') {
    issues.push('renderCustomerCLVModalLocal is missing');
  } else {
    ModalManager.open('customer-clv-modal');
    try {
      renderCustomerCLVModalLocal(stub);
      check('customer-clv-modal');
    } catch (e) {
      issues.push('customer-clv-modal did not render: ' + e.message);
    }
    ModalManager.close('customer-clv-modal');
  }

  return issues;
})()`;

// The loyalty tier pill under the customer name must stay readable in both
// headers. It used to paint white text on a near-white pill (the silver and
// bronze rules in 06-modals-tables.css won the cascade), so the tier looked
// empty. Render both modals once per tier and measure the pill's own text and
// icon against its own background (AA: 4.5 for text, 3 for the icon).
const TIER_BADGE_CONTRAST_PROBE = `(async () => {
  const issues = [];
${CONTRAST_HELPERS}
  const checkBadge = (modalId, tierLabel) => {
    const modal = document.getElementById(modalId);
    if (!modal) { issues.push(modalId + ': the modal is missing'); return; }
    const badge = modal.querySelector('.tier-badge');
    if (!badge) { issues.push(modalId + ': the ' + tierLabel + ' header has no tier badge'); return; }
    const style = getComputedStyle(badge);
    const bg = parse(style.backgroundColor);
    if (!bg || bg.a < 0.99) {
      issues.push(modalId + ': the ' + tierLabel + ' tier badge has no solid tinted background (' + style.backgroundColor + ')');
      return;
    }
    const bgSolid = overWhite(bg);
    const fg = parse(style.color);
    if (!fg) { issues.push(modalId + ': the ' + tierLabel + ' tier badge has no text color'); return; }
    const text = ratio(overWhite(fg), bgSolid);
    if (!(text >= 4.5)) {
      issues.push(modalId + ': the ' + tierLabel + ' tier badge text contrast is ' + text.toFixed(2) + ':1, below 4.5:1');
    }
    const icon = badge.querySelector('i');
    if (icon) {
      const iconColor = parse(getComputedStyle(icon).color);
      if (!iconColor) {
        issues.push(modalId + ': the ' + tierLabel + ' tier badge icon has no color');
      } else {
        const iconRatio = ratio(overWhite(iconColor), bgSolid);
        if (!(iconRatio >= 3)) {
          issues.push(modalId + ': the ' + tierLabel + ' tier badge icon contrast is ' + iconRatio.toFixed(2) + ':1, below 3:1');
        }
      }
    }
  };
  const render360 = (customer) => {
    ModalManager.open('customer-360-modal');
    renderEnhancedCustomer360Profile({
      customer, preferences: {}, communications: [], feedback: [], notes: [],
      churnRisk: { risk_level: 'low', risk_score: 0 }, clvHistory: [], purchases: [], segmentInfo: {},
    });
    checkBadge('customer-360-modal', customer.name);
    ModalManager.close('customer-360-modal');
  };
  const renderClv = (customer) => {
    ModalManager.open('customer-clv-modal');
    renderCustomerCLVModalLocal(customer);
    checkBadge('customer-clv-modal', customer.name);
    ModalManager.close('customer-clv-modal');
  };
  if (typeof renderEnhancedCustomer360Profile !== 'function') {
    issues.push('renderEnhancedCustomer360Profile is missing');
  } else if (typeof renderCustomerCLVModalLocal !== 'function') {
    issues.push('renderCustomerCLVModalLocal is missing');
  } else {
    // 1000+ points is Gold, 500+ is Silver, below that is Bronze.
    for (const [tier, points] of [['Gold', 1200], ['Silver', 600], ['Bronze', 10]]) {
      const customer = {
        id: 'tier-contrast-' + tier.toLowerCase(), name: tier + ' Check',
        phone: '0700000000', totalSpent: 125, visitCount: 2,
        loyaltyPoints: points, createdAt: new Date().toISOString(),
      };
      for (const render of [render360, renderClv]) {
        try { render({ ...customer }); }
        catch (e) { issues.push('the ' + tier + ' badge did not render: ' + e.message); }
      }
    }
  }
  return issues;
})()`;

// A modal whose z-index is written by hand outruns the manager: 15-customer360-ui
// pinned its dialog to MODAL_BASE, which is the bottom of the stack. The manager
// owns stacking, so scan for the pattern instead of trusting it stays gone.
function handwrittenZIndexFailures() {
  const dir = path.join(__dirname, '..', '..', 'static', 'js');
  const owner = new Set(['01-base.js', '02-events.js']);
  const problems = [];
  const walk = folder => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.name.endsWith('.js') || owner.has(entry.name)) continue;
      fs.readFileSync(full, 'utf8').split(/\r?\n/).forEach((line, index) => {
        if (/\.style\.zIndex\s*=/.test(line) && !/^\s*\/\//.test(line)) {
          problems.push(
            `${path.relative(path.join(__dirname, '..', '..'), full)}:${index + 1} sets z-index directly ` +
            `(${line.trim().slice(0, 70)}) - open the modal through ModalManager instead`,
          );
        }
      });
    }
  };
  walk(dir);
  return problems;
}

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

// Runs inside the page. Returns, for every scenario, which modal is on top at
// the point where the modal that should be on top is drawn.
const SUITE = pairs => `(async () => {
  const out = { pairs: [], afterMiddleClose: null, bringToFront: null, directShow: null, nested: [], recipeFlow: null, posModals: null };
  // One paint's worth of waiting: the auto-tracker is a MutationObserver, so a
  // modal shown by direct DOM is only stacked on the next microtask.
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));

  const hitAt = el => {
    const box = (el.querySelector('.modal-content') || el).getBoundingClientRect();
    if (!box.width || !box.height) return { who: 'no-content', zIndex: getComputedStyle(el).zIndex };
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const owner = top && top.closest ? top.closest('.modal') : null;
    return {
      who: owner ? owner.id : (top ? 'outside-modals' : 'nothing'),
      zIndex: getComputedStyle(el).zIndex,
    };
  };
  const closeAll = () => { for (const m of ModalManager.getStack()) ModalManager.close(m.id); };

  // recipe-management-modal is built on demand, so create it before the pairs
  // or its pair would be skipped as missing.
  if (!document.getElementById('recipe-management-modal') && typeof window.manageRecipe === 'function') {
    try { await window.manageRecipe(1, 'Stack Check'); } catch (e) {}
    closeAll();
  }

  for (const [parentId, childId] of ${JSON.stringify(PAIRS)}) {
    const parent = document.getElementById(parentId);
    const child = document.getElementById(childId);
    if (!parent || !child) { out.pairs.push({ parentId, childId, skipped: 'missing' }); continue; }

    closeAll();
    ModalManager.open(parentId);
    ModalManager.open(childId);
    const childHit = hitAt(child);
    const parentHit = hitAt(parent);
    out.pairs.push({
      parentId, childId,
      onTop: childHit.who,
      childZ: childHit.zIndex,
      parentZ: parentHit.zIndex,
      focus: document.activeElement && document.activeElement.closest
        ? (document.activeElement.closest('.modal') || {}).id || null : null,
      // A modal nested in the markup can only be clipped by its own parent.
      clipped: (() => {
        if (!child.parentElement || !child.parentElement.closest('.modal')) return false;
        const c = child.querySelector('.modal-content') || child;
        const p = parent.getBoundingClientRect();
        const r = c.getBoundingClientRect();
        return r.top < p.top - 1 || r.bottom > p.bottom + 1;
      })(),
    });
    closeAll();
  }

  // Modals are display:none until opened, so a modal can only be judged to have
  // something to click by opening it first. (Filtering while hidden silently
  // skipped the next three checks, which are the ones this file exists for.)
  const pickVisible = () => {
    const found = [];
    for (const m of document.querySelectorAll('.modal[id]')) {
      if (found.length === 3) break;
      ModalManager.open(m.id);
      const box = (m.querySelector('.modal-content') || m).getBoundingClientRect();
      ModalManager.close(m.id);
      if (box.width && box.height) found.push(m.id);
    }
    closeAll();
    return found;
  };

  {
    const [a, b, c] = pickVisible();
    out.picked = [a, b, c];
    if (a && b && c) {
      closeAll();
      ModalManager.open(a); ModalManager.open(b); ModalManager.close(a); ModalManager.open(c);
      out.afterMiddleClose = {
        opened: [a, b], closed: a, then: c,
        onTop: hitAt(document.getElementById(c)).who,
        thirdZ: getComputedStyle(document.getElementById(c)).zIndex,
        secondZ: getComputedStyle(document.getElementById(b)).zIndex,
      };

      closeAll();
      ModalManager.open(a); ModalManager.open(b);
      ModalManager.bringToFront(a);
      out.bringToFront = {
        raised: a, other: b,
        onTop: hitAt(document.getElementById(a)).who,
        raisedZ: getComputedStyle(document.getElementById(a)).zIndex,
        otherZ: getComputedStyle(document.getElementById(b)).zIndex,
      };

      closeAll();
      ModalManager.open(a);
      const shown = document.getElementById(b);
      shown.style.display = 'flex';   // what an inline onclick="...style.display" does
      const immediately = hitAt(shown).who;
      await frame();
      await frame();
      out.directShow = { parent: a, shown: b, immediately, onTopAfterShow: hitAt(shown).who };
      closeAll();
    }
  }

  // The real code path that was broken: opening the 360 profile from the
  // customer list pinned it to the base layer. Stub one customer and call the
  // app's own function, then look at where it actually landed.
  if (typeof openCustomer360 === 'function' && typeof customers !== 'undefined') {
    closeAll();
    ModalManager.open('customer-management-modal');
    const stub = { id: 'modal-check-1', name: 'Modal Check', phone: '0700000000' };
    customers.push(stub);
    try {
      openCustomer360(stub.id);
    } catch (e) { /* the fetch behind it may fail; the stacking is already set */ }
    out.realFlow = {
      parent: 'customer-management-modal',
      child: 'customer-360-modal',
      childZ: getComputedStyle(document.getElementById('customer-360-modal')).zIndex,
      parentZ: getComputedStyle(document.getElementById('customer-management-modal')).zIndex,
      onTop: hitAt(document.getElementById('customer-360-modal')).who,
    };
    customers.pop();
    closeAll();
  }

  // Menu Management -> Manage Recipe: the dialog is built dynamically and was
  // shown before it was added to the page, so it stayed at the base z-index
  // under the parent and never received focus.
  if (typeof manageRecipe === 'function') {
    closeAll();
    ModalManager.open('menu-management-modal');
    let pending = null;
    try {
      pending = Promise.resolve(manageRecipe('modal-check', 'Modal Check'));
    } catch (e) { /* the fetch behind it may fail; the stacking is already set */ }
    await frame();
    await frame();
    const recipe = document.getElementById('recipe-management-modal');
    if (!recipe) {
      out.recipeFlow = { missing: true };
    } else {
      out.recipeFlow = {
        parent: 'menu-management-modal',
        child: 'recipe-management-modal',
        childZ: getComputedStyle(recipe).zIndex,
        parentZ: getComputedStyle(document.getElementById('menu-management-modal')).zIndex,
        onTop: hitAt(recipe).who,
        focus: document.activeElement && document.activeElement.closest
          ? (document.activeElement.closest('.modal') || {}).id || null : null,
      };
    }
    if (pending) { try { await pending; } catch (e) {} }
    if (typeof closeRecipeManagementModal === 'function') closeRecipeManagementModal();
    closeAll();
  }

  // The two POS modals must use the shared modal system: shared header,
  // backdrop, focus, sticky footer, viewport fit and equal option cards.
  {
    closeAll();
    const menuHeader = document.querySelector('#menu-management-modal .modal-header');
    const sharedHeaderBg = menuHeader ? getComputedStyle(menuHeader).backgroundColor : null;
    const pos = {};
    const inspect = id => {
      const modal = document.getElementById(id);
      if (!modal) return { missing: true };
      ModalManager.open(id);
      const content = modal.querySelector('.modal-content');
      const header = content.querySelector('.modal-header');
      const body = content.querySelector('.modal-body');
      const footer = content.querySelector('.modal-footer');
      try { content.getAnimations({ subtree: true }).forEach(a => a.finish()); } catch (e) {}
      const box = content.getBoundingClientRect();
      const footerBox = footer ? footer.getBoundingClientRect() : null;
      const modalCss = getComputedStyle(modal);
      const info = {
        headerClass: header ? header.className : null,
        headerBg: header ? getComputedStyle(header).backgroundColor : null,
        sharedHeaderBg,
        backdrop: modalCss.position === 'fixed' &&
          modalCss.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
          modalCss.backgroundColor !== 'transparent',
        footerPosition: footer ? getComputedStyle(footer).position : null,
        footerVisible: !!footerBox && footerBox.top >= box.top - 1 && footerBox.bottom <= box.bottom + 1,
        bodyOverflowY: body ? getComputedStyle(body).overflowY : null,
        fitsViewport: box.top >= -1 && box.left >= -1 && box.bottom <= window.innerHeight + 1 && box.right <= window.innerWidth + 1,
        focus: document.activeElement && document.activeElement.closest
          ? (document.activeElement.closest('.modal') || {}).id || null : null,
        buttons: footer ? [...footer.querySelectorAll('button')].map(b => ({
          text: b.textContent.trim().replace(/\s+/g, ' '),
          cls: b.className,
        })) : [],
      };
      if (id === 'table-selection-modal') {
        const cards = [...modal.querySelectorAll('.order-type-btn')].map(b => Math.round(b.getBoundingClientRect().height));
        info.optionCards = cards;
        info.equalCards = cards.length === 3 && Math.max(...cards) - Math.min(...cards) <= 1;
      }
      ModalManager.close(id);
      return info;
    };
    pos['table-selection-modal'] = inspect('table-selection-modal');
    pos['payment-modal'] = inspect('payment-modal');
    out.posModals = pos;
    closeAll();
  }

  for (const m of document.querySelectorAll('.modal[id]')) {
    const parent = m.parentElement && m.parentElement.closest('.modal');
    if (parent) out.nested.push([m.id, parent.id]);
  }

  return out;
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-modals-'));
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
        expression, returnByValue: true, awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };

    let ready = false;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      if (await evaluate("document.readyState === 'complete' && typeof ModalManager !== 'undefined'")) { ready = true; break; }
    }
    if (!ready) throw new Error('the app never finished loading');

    // The dashboard holds the modals; the login screen hides it, so reveal it the
    // way a logged-in browser would.
    await evaluate(`(() => {
      const login = document.querySelector('#login-screen');
      if (login) login.style.display = 'none';
      const dash = document.querySelector('#dashboard');
      if (dash) dash.style.display = 'block';
      return true;
    })()`);
    await sleep(1500);

    handwrittenZIndexFailures().forEach(f => failures.push(f));

    const r = await evaluate(SUITE(PAIRS));

    for (const width of POS_CUSTOMER_WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(250);
      const issues = await evaluate(POS_CUSTOMER_PROBE);
      for (const issue of issues || []) failures.push(`pos-customer-modal at ${width}px: ${issue}`);
      console.log(`pos-customer-modal ${width}px: ${(issues && issues.length) ? issues.join('; ') : 'ok'}`);

      const chooserIssues = await evaluate(VARIANT_CHOOSER_PROBE);
      for (const issue of chooserIssues || []) failures.push(`menu-variant-modal at ${width}px: ${issue}`);
      console.log(`menu-variant-modal ${width}px: ${(chooserIssues && chooserIssues.length) ? chooserIssues.join('; ') : 'ok'}`);

      const recipeIssues = await evaluate(RECIPE_QUICK_ADD_PROBE);
      for (const issue of recipeIssues || []) failures.push(`recipe-management-modal at ${width}px: ${issue}`);
      console.log(`recipe-management-modal ${width}px: ${(recipeIssues && recipeIssues.length) ? recipeIssues.join('; ') : 'ok'}`);
    }
    // Readable stat cards at both a desktop and a phone width.
    for (const width of [1440, 360]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(200);
      const contrastIssues = await evaluate(STAT_CARD_CONTRAST_PROBE);
      for (const issue of contrastIssues || []) failures.push(`${issue} (at ${width}px)`);
      console.log(`stat card contrast ${width}px: ${(contrastIssues && contrastIssues.length) ? contrastIssues.join('; ') : 'ok'}`);

      const badgeIssues = await evaluate(TIER_BADGE_CONTRAST_PROBE);
      for (const issue of badgeIssues || []) failures.push(`${issue} (at ${width}px)`);
      console.log(`tier badge contrast ${width}px: ${(badgeIssues && badgeIssues.length) ? badgeIssues.join('; ') : 'ok'}`);
    }

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(150);

    for (const pair of r.pairs) {
      if (pair.skipped) continue;
      if (pair.onTop === 'no-content') continue;   // an empty dialog cannot be hit-tested
      if (pair.clipped) failures.push(`${pair.childId}: clipped by its parent ${pair.parentId}`);
      // Same z-index would "work" only while document order happens to agree.
      if (!(parseInt(pair.childZ) > parseInt(pair.parentZ))) {
        failures.push(`${pair.childId} reused its parent's z-index (${pair.childZ} vs ${pair.parentZ})`);
      }
      if (pair.onTop !== pair.childId) {
        failures.push(
          `${pair.childId} opened from ${pair.parentId} is not in front: ` +
          `the point at its centre belongs to ${pair.onTop} (z ${pair.childZ} vs ${pair.parentZ})`,
        );
      }
      if (pair.focus !== pair.childId) {
        failures.push(
          `${pair.childId} opened from ${pair.parentId} did not receive focus ` +
          `(focus is in ${pair.focus || 'no modal'})`,
        );
      }
    }

    const afterClose = r.afterMiddleClose;
    if (!afterClose) failures.push('could not run the open-open-close-open check (not enough dialog content)');
    else if (!(parseInt(afterClose.thirdZ) > parseInt(afterClose.secondZ))) {
      failures.push(
        `${afterClose.then} got z-index ${afterClose.thirdZ}, the same as the still-open ` +
        `${afterClose.opened[1]} (${afterClose.secondZ}): which one is in front depends on document order`,
      );
    } else if (afterClose.onTop !== afterClose.then) {
      failures.push(
        `${afterClose.then} is not in front after closing ${afterClose.closed}: ` +
        `the top there is ${afterClose.onTop} (z ${afterClose.thirdZ} vs ${afterClose.secondZ})`,
      );
    }

    const raised = r.bringToFront;
    if (!raised) failures.push('could not run the bringToFront check (not enough dialog content)');
    else if (!(parseInt(raised.raisedZ) > parseInt(raised.otherZ))) {
      failures.push(
        `bringToFront(${raised.raised}) did not raise it: z ${raised.raisedZ} against the open ` +
        `${raised.other} at ${raised.otherZ}`,
      );
    } else if (raised.onTop !== raised.raised) {
      failures.push(
        `bringToFront(${raised.raised}) left it behind ${raised.onTop} ` +
        `(z ${raised.raisedZ} vs ${raised.otherZ})`,
      );
    }

    const realFlow = r.realFlow;
    if (realFlow) {
      if (!(parseInt(realFlow.childZ) > parseInt(realFlow.parentZ))) {
        failures.push(
          `the 360 profile opened from the customer list has z ${realFlow.childZ} against the list's ` +
          `${realFlow.parentZ}: it is pinned below the modal it was launched from`,
        );
      }
      if (realFlow.onTop !== realFlow.child) {
        failures.push(`the 360 profile opened from the customer list is behind ${realFlow.onTop}`);
      }
    }

    const recipe = r.recipeFlow;
    if (recipe) {
      if (recipe.missing) {
        failures.push('Manage Recipe modal was not created when opened from Menu Management');
      } else {
        if (!(parseInt(recipe.childZ) > parseInt(recipe.parentZ))) {
          failures.push(
            `the Manage Recipe modal opened from Menu Management has z ${recipe.childZ} against the ` +
            `${recipe.parentZ} of the parent: it opens behind it`,
          );
        }
        if (recipe.onTop !== recipe.child) {
          failures.push(`the Manage Recipe modal opened from Menu Management is behind ${recipe.onTop}`);
        }
        if (recipe.focus !== recipe.child) {
          failures.push(
            `the Manage Recipe modal opened from Menu Management did not receive focus ` +
            `(focus is in ${recipe.focus || 'no modal'})`,
          );
        }
      }
    }

    const pos = r.posModals || {};
    const hasButton = (info, text, cls) =>
      (info.buttons || []).some(b => b.text.includes(text) && b.cls.split(/\s+/).includes(cls));
    for (const id of ['table-selection-modal', 'payment-modal']) {
      const info = pos[id];
      if (!info || info.missing) {
        failures.push(`${id}: the modal is missing`);
        continue;
      }
      if (!info.headerClass || !info.headerClass.split(/\s+/).includes('modal-header')) {
        failures.push(`${id}: header does not use the shared .modal-header class (${info.headerClass || 'none'})`);
      }
      if (info.headerBg !== info.sharedHeaderBg) {
        failures.push(`${id}: header background ${info.headerBg} differs from Menu Management (${info.sharedHeaderBg})`);
      }
      if (!info.backdrop) failures.push(`${id}: no visible backdrop behind the dialog`);
      if (info.footerPosition !== 'sticky') failures.push(`${id}: footer is not sticky (position ${info.footerPosition})`);
      if (!info.footerVisible) failures.push(`${id}: footer is clipped outside the dialog and viewport`);
      if (info.bodyOverflowY !== 'auto') failures.push(`${id}: body does not scroll internally (overflow-y ${info.bodyOverflowY})`);
      if (!info.fitsViewport) failures.push(`${id}: dialog does not fit the viewport`);
      if (info.focus !== id) failures.push(`${id}: did not receive focus (focus is in ${info.focus || 'no modal'})`);
    }
    const tableInfo = pos['table-selection-modal'];
    if (tableInfo && !tableInfo.missing) {
      if (!tableInfo.equalCards) {
        failures.push(`Select Dining Option: option cards are not equal height (${JSON.stringify(tableInfo.optionCards)})`);
      }
      if (!hasButton(tableInfo, 'Proceed to Payment', 'btn-primary')) {
        failures.push('Select Dining Option: Proceed to Payment is not a btn-primary');
      }
      if (!hasButton(tableInfo, 'Cancel', 'btn-secondary')) {
        failures.push('Select Dining Option: Cancel is not a btn-secondary');
      }
    }
    const payInfo = pos['payment-modal'];
    if (payInfo && !payInfo.missing) {
      if (!hasButton(payInfo, 'Complete Payment', 'btn-primary')) {
        failures.push('Process Payment: Complete Payment is not a btn-primary');
      }
      if (!hasButton(payInfo, 'Cancel', 'btn-secondary')) {
        failures.push('Process Payment: Cancel is not a btn-secondary');
      }
    }

    const direct = r.directShow;
    if (!direct) failures.push('could not run the direct-DOM show check (not enough dialog content)');
    else if (direct.onTopAfterShow !== direct.shown) {
      failures.push(
        `${direct.shown} shown by direct DOM is behind ${direct.onTopAfterShow} instead of on top of ${direct.parent}`,
      );
    }

    console.log(`pairs      ${r.pairs.filter(p => !p.skipped && p.onTop !== 'no-content').length} tested, ` +
      `${r.pairs.filter(p => p.onTop === p.childId).length} in front`);
    for (const p of r.pairs) {
      if (p.skipped) continue;
      console.log(`  ${p.parentId} -> ${p.childId}: ${p.onTop}${p.onTop === 'no-content' ? ' (nothing to hit-test)' : ''}`);
    }
    if (afterClose) console.log(`after close ${afterClose.closed}, opened ${afterClose.then}: top is ${afterClose.onTop}`);
    if (raised) console.log(`bringToFront ${raised.raised}: top is ${raised.onTop}`);
    if (realFlow) console.log(`customer list -> 360 profile: top is ${realFlow.onTop} (z ${realFlow.childZ} vs ${realFlow.parentZ})`);
    if (recipe) {
      console.log(recipe.missing
        ? 'menu management -> manage recipe: modal missing'
        : `menu management -> manage recipe: top is ${recipe.onTop} (z ${recipe.childZ} vs ${recipe.parentZ}), focus in ${recipe.focus}`);
    }
    if (pos['table-selection-modal'] && !pos['table-selection-modal'].missing) {
      const t = pos['table-selection-modal'];
      const p = pos['payment-modal'];
      console.log(`POS modals table-selection header=${t.headerClass} backdrop=${t.backdrop} sticky=${t.footerPosition} cards=${JSON.stringify(t.optionCards)}; ` +
        `payment header=${p.headerClass} backdrop=${p.backdrop} sticky=${p.footerPosition}`);
    }
    if (direct) console.log(`direct DOM ${direct.shown}: on top after a frame = ${direct.onTopAfterShow} (before the frame: ${direct.immediately})`);
    console.log(`nested     ${r.nested.length ? r.nested.map(([c, p]) => `${c} in ${p}`).join(', ') : 'none'}`);

    if (failures.length) {
      console.error(`\n${failures.length} stacking problem(s):`);
      failures.forEach(f => console.error('  ' + f));
      process.exitCode = 1;
    } else {
      console.log('\nOK: every modal opens in front of the one it came from.');
    }
  } catch (err) {
    console.error('Modal check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
