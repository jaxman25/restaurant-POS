#!/usr/bin/env node
/**
 * Combo parts in Menu Management.
 *
 * Creates two plain items through the API, then drives the real dialogs:
 *   - the Add New Menu Item form has a Combo parts block: a part select that
 *     offers plain items only, a quantity, a remove button and the hint
 *   - a combo created from that form is stored with its parts
 *   - the row shows a "Combo · N parts" badge, a Parts button, and no Recipe
 *     button
 *   - the Parts dialog adds two parts, shows the a-la-carte hint, saves, and
 *     reopening it shows the same two parts
 *   - the Sizes dialog on a combo fixes the multiplier at 1 and explains that
 *     a size changes the price only
 *
 * Creates and removes its own menu items.
 *
 *     node tests/browser/combos_manager.js
 *
 * Optional env: APP_URL, CHROME_PATH, LOGIN_PIN (default 11111111).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PIN = process.env.LOGIN_PIN || '11111111';
const PORT = 9367;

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

const PROBE = `(async () => {
  const issues = [];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  const cokeName = 'CMG Coke ' + suffix;
  const friesName = 'CMG Fries ' + suffix;
  const comboName = 'CMG Combo ' + suffix;
  const formComboName = 'CMG Form ' + suffix;
  const created = [];
  const json = async (response) => response.json();
  const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  }).then(json);
  const remove = (id) => fetch('/api/menu-items/' + id, { method: 'DELETE', credentials: 'include' });
  const waitFor = async (check, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try { if (check()) return true; } catch (error) { /* not ready */ }
      await sleep(100);
    }
    return false;
  };
  const rowFor = (name) => [...document.querySelectorAll('#menu-items-list [data-item-id]')]
    .find(row => row.textContent.includes(name)) || null;
  const text = (el) => (el ? el.textContent.replace(/\\s+/g, ' ').trim() : '');

  try {
    // ---- fixtures: two plain items --------------------------------------
    const coke = await post('/api/menu-items', { name: cokeName, price: 100, category: 'Drinks' });
    if (!coke.success) { issues.push('could not create the first item: ' + coke.error); return { issues }; }
    created.push(coke.id);
    const fries = await post('/api/menu-items', { name: friesName, price: 150, category: 'Sides' });
    if (!fries.success) { issues.push('could not create the second item: ' + fries.error); return { issues }; }
    created.push(fries.id);
    // Priced below the parts on purpose, so the a-la-carte hint has a saving.
    const combo = await post('/api/menu-items', {
      name: comboName,
      price: 200,
      category: 'Mains',
      components: [
        { component_item_id: coke.id, quantity: 1 },
        { component_item_id: fries.id, quantity: 1 },
      ],
    });
    if (!combo.success) { issues.push('could not create the combo: ' + combo.error); return { issues }; }
    created.push(combo.id);

    if (typeof openMenuManagement !== 'function') {
      issues.push('openMenuManagement is missing');
      return { issues };
    }
    openMenuManagement();
    const menuModal = document.getElementById('menu-management-modal');
    if (!menuModal) return { issues: [...issues, 'menu-management-modal is missing'] };
    if (!(await waitFor(() => rowFor(comboName), 20000))) {
      issues.push('the combo is not listed in Menu Management');
      return { issues };
    }

    // The page refreshes its item cache in the background; make sure it is
    // current before reading the part select.
    if (typeof loadMenuItems === 'function') await loadMenuItems();

    // ---- add form: the Combo parts block --------------------------------
    const partsSection = document.getElementById('new-item-components-section');
    if (!partsSection) {
      issues.push('the add form has no Combo parts block');
    } else {
      const hint = text(partsSection.querySelector('.input-hint'));
      if (hint.indexOf('sold at one price') === -1) {
        issues.push('the Combo parts block does not explain the one price: ' + hint);
      }
      const addBtn = document.getElementById('add-new-item-part-btn');
      if (!addBtn) {
        issues.push('the add form has no Add part button');
      } else {
        addBtn.click();
        await sleep(150);
        const row = partsSection.querySelector('[data-component-row]');
        if (!row) {
          issues.push('Add part added no row to the add form');
        } else {
          const select = row.querySelector('[data-component-field="item"]');
          const quantity = row.querySelector('[data-component-field="quantity"]');
          if (!select) issues.push('a part row has no item select');
          if (!quantity) issues.push('a part row has no quantity field');
          if (select) {
            const names = [...select.options].map(option => option.textContent);
            if (!names.some(n => n.indexOf(cokeName) !== -1)) issues.push('the part select does not offer a plain item');
            if (names.some(n => n.indexOf(comboName) !== -1)) {
              const flags = menuItems
                .filter(item => item.name.indexOf('CMG') === 0)
                .map(item => item.name + '=' + item.has_components + '/' + (item.components || []).length);
              issues.push('the part select offers a combo as a part: ' + names.join(' | ') + ' [' + flags.join(', ') + ']');
            }
          }
          if (!row.querySelector('[data-component-action="remove"]')) {
            issues.push('a part row has no Remove button');
          }
        }
      }
    }

    // ---- create a combo through the form ---------------------------------
    const nameInput = document.getElementById('new-menu-name');
    const priceInput = document.getElementById('new-menu-price');
    const categoryInput = document.getElementById('new-menu-category');
    if (!nameInput || !priceInput || !categoryInput) {
      issues.push('the add form lost one of its fields');
      return { issues };
    }
    nameInput.value = formComboName;
    priceInput.value = '300';
    categoryInput.value = 'Mains';
    // A combo needs two parts, so the form gets a second row.
    document.getElementById('add-new-item-part-btn').click();
    await sleep(150);
    const formRows = [].slice.call(partsSection.querySelectorAll('[data-component-row]'));
    if (formRows.length !== 2) {
      issues.push('the add form shows ' + formRows.length + ' part row(s), expected 2');
      return { issues };
    }
    const fillPart = (row, partName, partQuantity) => {
      const select = row.querySelector('[data-component-field="item"]');
      const quantity = row.querySelector('[data-component-field="quantity"]');
      const option = select && [].slice.call(select.options)
        .find(entry => entry.textContent.indexOf(partName) !== -1);
      if (option) select.value = option.value;
      if (select) select.dispatchEvent(new Event('change', { bubbles: true }));
      if (quantity) {
        quantity.value = partQuantity;
        quantity.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
    fillPart(formRows[0], cokeName, '1');
    fillPart(formRows[1], friesName, '2');
    const formSummary = document.getElementById('new-item-components-summary');
    if (!formSummary || formSummary.textContent.indexOf('Parts cost') === -1) {
      issues.push('the add form shows no a-la-carte hint: ' + text(formSummary));
    }
    const addToMenu = [...menuModal.querySelectorAll('.menu-management-section .btn-primary')]
      .find(button => /Add to Menu/i.test(button.textContent));
    if (!addToMenu) {
      issues.push('the add form has no Add to Menu button');
      return { issues };
    }
    addToMenu.click();
    if (!(await waitFor(() => rowFor(formComboName), 20000))) {
      issues.push('the combo created from the form is not listed');
      return { issues };
    }

    const list = await json(await fetch('/api/menu-items', { credentials: 'include' }));
    const formCombo = (list.items || []).find(item => item.name === formComboName);
    if (!formCombo) {
      issues.push('the combo created from the form is not in the API list');
    } else {
      created.push(formCombo.id);
      if (!formCombo.has_components) issues.push('the form did not send the parts with the new item');
      const parts = formCombo.components || [];
      if (parts.length !== 2) {
        issues.push('the new combo has ' + parts.length + ' part(s), expected 2');
      } else if (Number(parts[1].quantity) !== 2) {
        issues.push('the second part quantity was saved as ' + parts[1].quantity + ', expected 2');
      }
    }

    // ---- the row: badge, Parts button, no Recipe -------------------------
    const formRowEl = rowFor(formComboName);
    if (!formRowEl) {
      issues.push('the new combo row disappeared');
    } else {
      const badge = formRowEl.querySelector('.menu-combo-badge');
      if (!badge) {
        issues.push('the combo row has no combo badge');
      } else if (!/Combo/.test(text(badge)) || !/2 parts/.test(text(badge))) {
        issues.push('the combo badge reads "' + text(badge) + '"');
      }
      if (!formRowEl.querySelector('.menu-components-btn')) issues.push('the combo row has no Parts button');
      if (formRowEl.querySelector('.recipe-menu-item-btn')) issues.push('the combo row still shows a Recipe button');
      const plainRow = rowFor(cokeName);
      if (plainRow && plainRow.querySelector('.menu-combo-badge')) {
        issues.push('a plain item row shows a combo badge');
      }
      if (plainRow && !plainRow.querySelector('.recipe-menu-item-btn')) {
        issues.push('a plain item row lost its Recipe button');
      }
    }

    // ---- the Parts dialog -----------------------------------------------
    const comboRow = rowFor(comboName);
    if (!comboRow) {
      issues.push('the combo row is missing before the dialog check');
      return { issues };
    }
    comboRow.querySelector('.menu-components-btn').click();
    const dialog = document.getElementById('menu-item-components-modal');
    if (!(await waitFor(() => dialog && getComputedStyle(dialog).display !== 'none', 10000))) {
      issues.push('the Parts dialog did not open');
      return { issues };
    }
    if (text(document.getElementById('menu-item-components-name')).indexOf(comboName) === -1) {
      issues.push('the Parts dialog does not name the combo');
    }
    const priceField = document.getElementById('menu-item-combo-price');
    if (!priceField || Number(priceField.value) !== 200) {
      issues.push('the Parts dialog shows the price as ' + (priceField ? priceField.value : 'missing'));
    } else if (priceField.readOnly) {
      issues.push('the combo price field is still read-only');
    }

    // The two parts come from the API. The a-la-carte hint counts them.
    const rows = [].slice.call(dialog.querySelectorAll('[data-component-row]'));
    if (rows.length !== 2) {
      issues.push('the Parts dialog shows ' + rows.length + ' row(s), expected 2');
    }
    const summaryText = text(document.getElementById('menu-item-components-summary'));
    if (summaryText.indexOf('Parts cost') === -1 || summaryText.indexOf('200') === -1) {
      issues.push('the Parts dialog shows no a-la-carte hint: ' + summaryText);
    }
    if (summaryText.indexOf('You save') === -1) {
      issues.push('the hint does not show the saving: ' + summaryText);
    }

    // The price is edited here and saved together with the parts.
    priceField.value = '350';
    priceField.dispatchEvent(new Event('input', { bubbles: true }));
    const repricedHint = text(document.getElementById('menu-item-components-summary'));
    if (repricedHint.indexOf('350') === -1) {
      issues.push('typing a price does not move the a-la-carte hint: ' + repricedHint);
    }

    document.getElementById('save-menu-item-components-btn').click();
    if (!(await waitFor(() => getComputedStyle(dialog).display === 'none', 15000))) {
      issues.push('the Parts dialog stayed open after Save');
    }
    const afterSave = await json(await fetch('/api/menu-items', { credentials: 'include' }));
    const pricedCombo = (afterSave.items || []).find(item => item.id === combo.id);
    if (!pricedCombo || Number(pricedCombo.price) !== 350) {
      issues.push('the price after Save is ' + (pricedCombo ? pricedCombo.price : 'missing') + ', expected 350');
    }

    // The till grid was redrawn by the save: the combo chip and the new price
    // must be there without a reload.
    const posTile = [].slice.call(document.querySelectorAll('#menu-grid .menu-item'))
      .find(el => el.textContent.indexOf(comboName) !== -1);
    if (!posTile) {
      issues.push('the POS grid has no tile for the saved combo');
    } else {
      if (!posTile.querySelector('.menu-item-combo')) {
        issues.push('the POS tile for the saved combo has no Combo chip');
      }
      if (posTile.textContent.indexOf('350') === -1) {
        issues.push('the POS tile does not show the saved price: ' + text(posTile));
      }
    }

    // ---- reopen: the parts and the price persisted -----------------------
    const refreshedRow = rowFor(comboName);
    if (!refreshedRow) {
      issues.push('the combo row disappeared after the save');
      return { issues };
    }
    const savedBadge = refreshedRow.querySelector('.menu-combo-badge');
    if (!savedBadge || !/2 parts/.test(text(savedBadge))) {
      issues.push('the badge after saving reads "' + text(savedBadge) + '", expected 2 parts');
    }
    refreshedRow.querySelector('.menu-components-btn').click();
    if (!(await waitFor(() => getComputedStyle(dialog).display !== 'none', 10000))) {
      issues.push('the Parts dialog did not reopen');
    } else {
      const reopenedPrice = document.getElementById('menu-item-combo-price');
      if (!reopenedPrice || Number(reopenedPrice.value) !== 350) {
        issues.push('the reopened dialog shows the price as ' + (reopenedPrice ? reopenedPrice.value : 'missing'));
      }
      const reopened = [...dialog.querySelectorAll('[data-component-row]')];
      if (reopened.length !== 2) {
        issues.push('reopening shows ' + reopened.length + ' part row(s), expected 2');
      }
      const values = reopened.map(row => {
        const select = row.querySelector('[data-component-field="item"]');
        return select ? text(select.options[select.selectedIndex]) : '';
      });
      if (!values.some(v => v.indexOf(cokeName) !== -1) || !values.some(v => v.indexOf(friesName) !== -1)) {
        issues.push('the saved parts are not both shown: ' + JSON.stringify(values));
      }
      ModalManager.close('menu-item-components-modal');
      await sleep(200);
    }

    // ---- the Sizes dialog on a combo -------------------------------------
    refreshedRow.querySelector('.menu-variants-btn').click();
    const sizesDialog = document.getElementById('menu-item-variants-modal');
    if (!(await waitFor(() => sizesDialog && getComputedStyle(sizesDialog).display !== 'none', 10000))) {
      issues.push('the Sizes dialog did not open on a combo');
      return { issues };
    }
    const comboHint = document.getElementById('menu-item-variants-combo-hint');
    if (!comboHint || getComputedStyle(comboHint).display === 'none') {
      issues.push('the Sizes dialog does not explain that a combo size changes the price only');
    } else if (text(comboHint).indexOf('parts stay the same') === -1) {
      issues.push('the combo size hint reads "' + text(comboHint) + '"');
    }
    document.getElementById('add-menu-item-variant-btn').click();
    await sleep(150);
    const sizeRow = sizesDialog.querySelector('[data-variant-row]');
    if (!sizeRow) {
      issues.push('Add size added no row on a combo');
    } else {
      const multiplier = sizeRow.querySelector('[data-variant-field="multiplier"]');
      if (!multiplier) {
        issues.push('a size row has no multiplier field');
      } else {
        if (!multiplier.readOnly) issues.push('the multiplier is editable on a combo');
        if (Number(multiplier.value) !== 1) issues.push('the multiplier is ' + multiplier.value + ' on a combo, expected 1');
      }
      const nameField = sizeRow.querySelector('[data-variant-field="name"]');
      const priceField2 = sizeRow.querySelector('[data-variant-field="price"]');
      if (nameField) nameField.value = 'Large';
      if (priceField2) priceField2.value = '400';
      document.getElementById('save-menu-item-variants-btn').click();
      if (!(await waitFor(() => getComputedStyle(sizesDialog).display === 'none', 15000))) {
        issues.push('the Sizes dialog stayed open after saving a combo size');
      }
      const after = await json(await fetch('/api/menu-items', { credentials: 'include' }));
      const saved = (after.items || []).find(item => item.id === combo.id);
      const variant = saved && (saved.variants || []).find(v => v.name === 'Large');
      if (!variant) {
        issues.push('the combo size was not saved');
      } else if (Number(variant.recipe_multiplier) !== 1) {
        issues.push('the saved combo size has multiplier ' + variant.recipe_multiplier);
      }
    }

    return { issues, comboName, formComboName };
  } catch (error) {
    return { issues: [...issues, 'probe error: ' + error.message] };
  } finally {
    // Combos first: a part cannot be deleted while a combo uses it.
    for (const id of created.slice().reverse()) {
      try { await remove(id); } catch (error) { /* cleanup is best effort */ }
    }
    try { if (typeof loadMenuItems === 'function') await loadMenuItems(); } catch (error) { /* ignore */ }
    try { if (typeof renderMenu === 'function') renderMenu(); } catch (error) { /* ignore */ }
  }
})()`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-combos-manager-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        if (res.ok) break;
      } catch { /* not up yet */ }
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

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: APP_URL + '/' });
    if (!(await waitFor("document.readyState === 'complete' && typeof login === 'function' && typeof addPin === 'function'"))) {
      throw new Error('the app never finished loading');
    }
    const role = await evaluate(`(async () => {
      currentPin = '${PIN}';
      await login();
      return currentUser ? currentUser.role : 'none';
    })()`);
    if (role === 'none') throw new Error('login failed; set LOGIN_PIN');

    if (!(await waitFor("typeof currentUser !== 'undefined' && !!currentUser && typeof openMenuManagement === 'function' && typeof displayMenuItems === 'function'", 60000))) {
      throw new Error('the menu manager never became ready');
    }

    const result = await evaluate(PROBE);
    const failures = [...(result.issues || [])];

    if (failures.length) {
      console.error('Combo manager check failed:');
      failures.forEach(f => console.error('- ' + f));
      process.exitCode = 1;
    } else {
      console.log('OK: the add form built a combo with its parts, the row showed a Combo badge with a Parts button and no Recipe button, the Parts dialog saved two parts and showed the a-la-carte hint, and a combo size kept multiplier 1.');
    }
  } catch (err) {
    console.error('Combo manager check failed to run:', err.message);
    process.exitCode = 2;
  } finally {
    if (ws) ws.close();
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* leave the temp dir rather than fail the run */ }
  }
})();
