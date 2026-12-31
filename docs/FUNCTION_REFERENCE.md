# Restaurant POS — Complete Function Reference

**Generated:** August 31, 2026
**System:** Flask + PostgreSQL POS with Vanilla JS frontend
**Files Scanned:** `dashboard.html` (3,242 lines) · `dashboard.js` (30,602 lines) · `shortcuts.js` (280 lines)
**Total Functions:** 88+ documented below

---

## 📊 Function Index

> **Reading this doc:** Each section lists functions with their exact signatures,
> the HTML element or JS code that calls them, and what they do.
> Line numbers refer to `static/js/dashboard.js` unless noted otherwise.

---

### 1. Setup Wizard (4 functions)

| # | Function | Signature | Called By | Purpose |
|---|----------|-----------|-----------|---------|
| 1 | `nextStep()` | `nextStep()` | `#step1-next`, `#step2-next` buttons | Validates current step fields, advances wizard to next step, updates progress indicators |
| 2 | `prevStep()` | `prevStep()` | Back buttons (Steps 2 & 3) | Decrements `currentStep`, hides current step, shows previous step |
| 3 | `completeSetup()` | `completeSetup()` | `#complete-setup-btn` | Validates all steps, POSTs admin account + restaurant info + setup option to backend, shows login screen on success |
| 4 | `selectSetupOption(option)` | `selectSetupOption(option: string)` | Option cards | Sets selected setup option (`"empty"` or `"minimal"`), updates radio button + UI |

---

### 2. Authentication (5 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 5 | `addPin(digit)` | `addPin(digit: number)` | 6890 | `.pin-btn` buttons (0-9) | Appends digit to `currentPin` string (max 8 chars), calls `updatePinDisplay()` |
| 6 | `clearPin()` | `clearPin()` | 6897 | `C` button | Resets `currentPin = ""`, clears error message in `#login-error` |
| 7 | `deletePin()` | `deletePin()` | 6907 | `⌫` button | Removes last character: `currentPin = currentPin.slice(0, -1)` |
| 8 | `login()` | `login()` (async) | 6982 | Login button / Enter key | Validates PIN length (6-8), POSTs `{pin}` to `/api/auth/login` (the server verifies the PIN hash), loads user + permissions + menu on success |
| 9 | `logout()` | `logout()` (async) | 7243 | `.logout-btn` | POSTs to `/api/logout`, clears WebSocket, resets `currentUser`, shows login screen |

---

### 3. Sidebar & Navigation (6 functions)

| # | Function | Signature | Called By | Purpose |
|---|----------|-----------|-----------|---------|
| 10 | `toggleMobileSidebar()` | `toggleMobileSidebar()` | `#mobile-hamburger` | Adds/removes `.mobile-open` class on `#main-sidebar`, toggles overlay |
| 11 | `closeMobileSidebar()` | `closeMobileSidebar()` | Overlay click / nav item click | Removes `.mobile-open` class, hides overlay, restores body scroll |
| 12 | `switchTab(tabName, event)` | `switchTab(tabName: string, event: Event)` | `.nav-item` buttons | Saves tab to `sessionStorage`, hides all `.tab-content`, shows `#{tabName}-tab`, toggles `.active` on nav, loads tab-specific data |
| 13 | `switchMpesaTab(tabId)` | `switchMpesaTab(tabId: string)` | `onclick` on tab buttons | Toggles `.active` on `.mpesa-tabs .tab-btn`, shows/hides `#tab-{tabId}` panes |
| 14 | `switchTableMgmtTab(tab)` | `switchTableMgmtTab(tab: string)` | Table management tab buttons | Switches between Sections/Tables views in table management |
| 15 | `togglePaymentMethodFields(method)` | `togglePaymentMethodFields(method: string)` | Radio `onchange` | Toggles between Paybill/Till label + shows/hides `#till-fields` |

---

### 4. POS — Cart & Menu (11 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 16 | `window.addToCart(itemId)` | `addToCart(itemId: number)` | 11313 | `.menu-item` onclick | Finds menu item by ID, validates price > 0, pushes `{id, name, price, category}` to `cart[]`, renders cart, enables checkout |
| 17 | `renderMenu()` | `renderMenu()` | 11269 | `searchMenu()`, `filterMenu()` | Reads `#menu-search` + `currentFilter`, builds HTML into `#menu-grid`, each item calls `addToCart(id)` |
| 18 | `searchMenu()` | `searchMenu()` | 11265 | `#menu-search` onkeyup | Simply calls `renderMenu()` which applies the search filter |
| 19 | `filterMenu(category, event)` | `filterMenu(category: string, event: Event)` | 11251 | `.category-btn` buttons | Sets `currentFilter = category`, toggles `.active` on buttons, calls `renderMenu()` |
| 20 | `renderCart()` | `renderCart()` | 11336 | After any cart change | Renders cart HTML into `#cart-items`, shows empty state or item rows with +/- buttons |
| 21 | `removeFromCartByItemId(itemId)` | `removeFromCartByItemId(itemId: number)` | 11393 | Remove buttons in cart | Finds item index in `cart[]`, splices it out, re-renders, disables checkout if empty |
| 22 | `clearCart()` | `clearCart()` | 11406 | Clear button / F3 shortcut | Resets `cart = []`, clears `selectedCustomer`, hides customer selection, re-renders, disables checkout |
| 23 | `updateCartTotals()` | `updateCartTotals()` | 11442 | After cart change | Calculates subtotal/tax/total from `cart[]`, updates display elements |
| 24 | `checkCartAgainstInventory()` | `checkCartAgainstInventory()` | 14545 | Before payment | Returns array of out-of-stock item names by checking `cart[]` against `inventoryItems` |
| 25 | `renderCart()` | `renderCart()` | 11336 | After any cart modification | Renders cart items into `#cart-items` with quantity controls and remove buttons |

---

### 5. POS — Payment Processing (11 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 26 | `processPayment()` | `processPayment()` | 14487 | `#checkout-btn` / F2 | Validates cart (non-empty, items on menu, inventory check), resets tip/payment, opens `#payment-modal` |
| 27 | `validatePayment()` | `validatePayment()` | 14921 | `completePayment()` | Validates payment fields are filled correctly for the selected method |
| 28 | `selectPaymentMethod(method)` | `selectPaymentMethod(method: string)` | 30248 | `.payment-method-btn` | Sets `currentPaymentMethod`, toggles active button, shows/hides payment fields |
| 29 | `updatePaymentModal()` | `updatePaymentModal()` | 14563 | `processPayment()` | Populates payment modal with cart totals, tip options, customer info |
| 30 | `completePayment()` | `completePayment()` (async) | 14973 | `#submit-payment-btn` / F2 | Core checkout: calculates Kenya VAT (16%), loyalty discount, points, POSTs to `/api/orders`, updates customer points, clears cart, prints receipt |
| 31 | `calculateChange()` | `calculateChange()` | 14843 | `#amount-tendered` oninput | Reads tendered amount, computes change vs total, writes to `#change-amount` |
| 32 | `addTip(percentage)` | `addTip(percentage: number)` | 14862 | `.tip-btn` buttons | Calculates tip as percentage of subtotal, sets `tipAmount` |
| 33 | `customTip()` | `customTip()` | 14889 | Custom tip button | Shows `#custom-tip-field` input |
| 34 | `applyCustomTip()` | `applyCustomTip()` | 14893 | Custom tip input onchange | Reads custom amount, sets `tipAmount`, recalculates totals |
| 35 | `closePaymentModal()` | `closePaymentModal()` | 15435 | Cancel button / ESC | Hides `#payment-modal`, removes `.show` class, restores body scroll |
| 36 | `saveOrderToSalesHistory(order)` | `saveOrderToSalesHistory(order: object)` | 16154 | `completePayment()` | Saves completed order to `localStorage('dailySales')` for offline history |

---

### 6. M-Pesa Integration (12 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 37 | `openMpesaSettingsModal()` | `openMpesaSettingsModal()` (async) | 29759 | Configure M-Pesa button | Permission check, resets to Basic tab, shows modal, loads config from DB |
| 38 | `closeMpesaSettingsModal()` | `closeMpesaSettingsModal()` | 29772 | Close button / ESC | Hides `#mpesa-settings-modal` |
| 39 | `loadMpesaConfig()` | `loadMpesaConfig()` (async) | 29779 | Modal open | GETs `/api/mpesa/config`, populates form fields, clears credential fields for security |
| 40 | `clearMpesaForm()` | `clearMpesaForm()` | 29895 | After delete / no config | Resets all M-Pesa form fields to defaults |
| 41 | `saveMpesaConfig()` | `saveMpesaConfig()` (async) | 29931 | Save button | Validates fields, POSTs config to `/api/mpesa/config`, handles `preserve_credentials` for partial updates |
| 42 | `testMpesaConfig()` | `testMpesaConfig()` (async) | 30037 | Test button | Prompts for test phone/amount, POSTs to `/api/mpesa/config/test`, uses stored DB credentials when form fields empty |
| 43 | `deleteMpesaConfig()` | `deleteMpesaConfig()` (async) | 30137 | Delete button | Confirm dialog, DELETEs `/api/mpesa/config/delete`, clears form, updates badge |
| 44 | `updateMpesaStatusBadge(isConfigured)` | `updateMpesaStatusBadge(isConfigured: boolean)` | 30176 | After save/delete/load | Updates `#mpesa-status-badge` with green/red status indicator |
| 45 | `copyCallbackUrl()` | `copyCallbackUrl()` | 30195 | Copy button | Copies `#suggested-callback-url` text to clipboard |
| 46 | `checkMpesaStatus()` | `checkMpesaStatus()` (async) | 30205 | On dashboard load | GETs `/api/mpesa/status`, shows/hides M-Pesa payment button based on config |
| 47 | `initiateMpesaPayment()` | `initiateMpesaPayment()` (async) | 30279 | `#mpesa-pay-btn` | Validates phone (Kenyan regex), POSTs STK push to `/api/mpesa/stk-push`, starts polling |
| 48 | `startMpesaPolling(checkoutRequestId)` | `startMpesaPolling(checkoutRequestId: string)` | 30361 | After STK push | Polls `/api/mpesa/query-status` every 3s × 30 attempts, calls `completePaymentAfterMpesa()` on success |
| 49 | `completePaymentAfterMpesa()` | `completePaymentAfterMpesa()` | 30447 | Polling success / WebSocket | Guard against double-fire, sets `currentPaymentMethod = "mpesa"`, calls `completePayment()` |

---

### 7. Customer Management (10 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 50 | `showAddCustomerModal()` | `showAddCustomerModal()` | 13832 | New Customer button | Resets form fields, shows `#customer-modal` for adding new customer |
| 51 | `editCustomer(customerId)` | `editCustomer(customerId: number)` | 13867 | Edit buttons | Finds customer by ID, populates form, shows `#customer-modal` for editing |
| 52 | `saveCustomer()` | `saveCustomer()` (async) | 13900 | Save button in modal | Reads form, POSTs (add) or PUTs (edit) to `/api/customers`, updates local `customers[]` |
| 53 | `deleteCustomer(customerId)` | `deleteCustomer(customerId: number)` | 14014 | Delete buttons | Confirm dialog, DELETEs `/api/customers/{id}`, removes from local array |
| 54 | `removeCustomer()` | `removeCustomer()` | 14442 | Remove button | Clears `selectedCustomer = null`, hides customer selection in POS |
| 55 | `openCustomer360(customerId)` | `openCustomer360(customerId: number)` (async) | 26448 | View Analytics button | Loads full customer data (purchases, preferences, feedback), opens `#customer-360-modal` |
| 56 | `openCustomer360FromPOS()` | `openCustomer360FromPOS()` | 28328 | View Full Profile button | Wrapper: calls `openCustomer360(selectedCustomer.id)` or shows warning |
| 57 | `toggleCustomerNotesPanel()` | `toggleCustomerNotesPanel()` | 28040 | Toggle button | Shows/hides `#customer-notes-panel` |
| 58 | `addQuickCustomerNote()` | `addQuickCustomerNote()` | 28323 | Add note button | Focuses `#quick-note-text` input |
| 59 | `saveQuickCustomerNote()` | `saveQuickCustomerNote()` (async) | 28250 | Save note button | Reads note text, POSTs to `/api/customers/{id}/notes`, shows confirmation |
| 60 | `saveCustomerNote()` | `saveCustomerNote()` (async) | 27551 | Save in note modal | Reads note + category, POSTs to `/api/customers/{id}/notes` |
| 61 | `saveCustomerFeedback()` | `saveCustomerFeedback()` (async) | 27646 | Save feedback button | Reads rating + comment, POSTs to `/api/customers/{id}/feedback` |
| 62 | `closeCustomerCLVModal()` | `closeCustomerCLVModal()` | 24846 | Close button / ESC | Hides `#customer-clv-modal` |
| 63 | `closeCustomer360Modal()` | `closeCustomer360Modal()` | 26534 | Close button / ESC | Hides `#customer-360-modal`, resets data |
| 64 | `closeCustomerNoteModal()` | `closeCustomerNoteModal()` | 27543 | Close button / ESC | Hides `#customer-note-modal` |
| 65 | `closeCustomerFeedbackModal()` | `closeCustomerFeedbackModal()` | 27621 | Close button / ESC | Hides `#customer-feedback-modal` |

---

### 8. Table Management (10 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 66 | `selectOrderType(type)` | `selectOrderType(type: string)` | 25894 | `.order-type-btn` | Sets `selectedOrderType` (`"dine-in"`, `"takeout"`, `"delivery"`), toggles `.active` |
| 67 | `confirmTableSelection()` | `confirmTableSelection()` (async) | 26358 | `#confirm-selection-btn` | Validates selection, sets table status to `"occupied"`, closes modal, proceeds to POS |
| 68 | `loadTables()` | `loadTables()` (async) | 20533 | On dashboard load / refresh | GETs `/api/tables`, populates `restaurantTables[]` |
| 69 | `loadTablesForSelection()` | `loadTablesForSelection()` (async) | 25979 | Table selection modal | Loads sections + tables, renders grid of selectable table cards |
| 70 | `showOccupiedTablesModal()` | `showOccupiedTablesModal()` (async) | 21418 | Manage tables button | Refreshes tables, filters occupied, renders `#occupied-tables-modal` |
| 71 | `freeAllOccupiedTables()` | `freeAllOccupiedTables()` (async) | 21588 | Free all button | Confirm dialog, PUTs all occupied tables to `"available"` |
| 72 | `freeTable(tableId)` | `freeTable(tableId: number)` (async) | 20978 | Free table button | Confirm dialog, PUTs single table to `"available"` |
| 73 | `editTable(tableId)` | `editTable(tableId: number)` | 20661 | Edit button | Finds table, opens `#table-item-modal` with pre-filled data |
| 74 | `deleteTable(tableId)` | `deleteTable(tableId: number)` | — | Delete button | Confirm dialog, DELETEs `/api/tables/{id}` |
| 75 | `closeTableSelectionModal()` | `closeTableSelectionModal()` | 25878 | Cancel / ESC | Hides modal, removes backdrops, resets selections |
| 76 | `showTableDetailsModal(tableId)` | `showTableDetailsModal(tableId: number)` | — | Table card click | Opens modal showing table info + status actions |

---

### 9. Kitchen Display (3 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 77 | `loadSavedKitchenOrders()` | `loadSavedKitchenOrders()` (async) | 13058 | Tab switch / auto-refresh | GETs `/api/kitchen-orders`, populates `kitchenOrders[]`, falls back to localStorage |
| 78 | `renderKitchenOrders()` | `renderKitchenOrders()` | 13086 | After load | Renders order cards into `#kitchen-orders` with status badges + action buttons |
| 79 | `clearCompletedOrders()` | `clearCompletedOrders()` (async) | 13395 | `#clear-completed-btn` | Permission check, POSTs to `/api/kitchen-orders/completed/clear`, refreshes display |

---

### 10. Inventory Management (10 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 80 | `showAddInventoryModal()` | `showAddInventoryModal()` | 11975 | `#add-item-btn` | Resets form, shows `#add-inventory-modal` |
| 81 | `closeAddInventoryModal()` | `closeAddInventoryModal()` | 11996 | Close button / ESC | Hides modal, clears form fields |
| 82 | `showReceiveStockModal()` | `showReceiveStockModal()` | 12175 | `#receive-stock-btn` | Shows `#receive-stock-modal` for stock receiving |
| 83 | `closeReceiveStockModal()` | `closeReceiveStockModal()` | 12198 | Close button / ESC | Hides modal, clears quantity field |
| 84 | `receiveStock()` | `receiveStock()` (async) | 12203 | Receive Stock button | Reads quantity, PUTs to `/api/inventory/{id}/receive`, updates local data |
| 85 | `quickAddInventoryItem(name, unit, qty, cost)` | `quickAddInventoryItem(name: string, unit: string, qty: number, cost: number)` | — | Quick-add suggestions | One-click adds inventory item with preset values |
| 86 | `showInventoryTransactions()` | `showInventoryTransactions()` | 12520 | `#view-transactions-btn` | GETs transaction history, renders into `#inventory-transactions-modal` |
| 87 | `closeInventoryTransactionsModal()` | `closeInventoryTransactionsModal()` | 12544 | Close button / ESC | Hides `#inventory-transactions-modal` |
| 88 | `manageRecipe(itemId, name)` | `manageRecipe(itemId: number, name: string)` | — | Recipe button | Opens recipe/ingredient management modal for a menu item |
| 89 | `addIngredientToRecipe(menuItemId)` | `addIngredientToRecipe(menuItemId: number)` | — | Add ingredient button | Adds selected ingredient to the recipe list |
| 90 | `removeTempIngredient(index)` | `removeTempIngredient(index: number)` | 18386 | Remove button | Removes ingredient at index from temp recipe list |

---

### 11. User Management (7 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 91 | `editGranularPermissions(userId)` | `editGranularPermissions(userId: number)` | — | Edit permissions button | Opens `#granular-permission-modal` with per-module permission toggles |
| 92 | `openChangePinModal()` | `openChangePinModal()` | — | Change PIN button | Opens `#change-pin-modal` |
| 93 | `closeChangePinModal()` | `closeChangePinModal()` | 5446 | Close button / ESC | Hides `#change-pin-modal` |
| 94 | `closeUserManagementModal()` | `closeUserManagementModal()` | 8045 | Close button / ESC | Hides `#user-management-modal`, resets `currentEditUserId` |
| 95 | `closeEditUserModal()` | `closeEditUserModal()` | 8722 | Close button / ESC | Hides `#edit-user-modal`, resets `currentEditUserId` |

---

### 12. Branch Management (6 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 96 | `switchBranchInView(branchId)` | `switchBranchInView(branchId: number)` | — | Branch selector | Switches active branch, reloads all data for new branch |
| 97 | `setDefaultBranch(branchId)` | `setDefaultBranch(branchId: number)` | — | Set default button | PUTs to `/api/branches/{id}/default` |
| 98 | `showAddBranchModal()` | `showAddBranchModal()` | 17666 | Add branch button | Permission check, resets form, shows `#add-branch-modal` |
| 99 | `editBranch(branchId)` | `editBranch(branchId: number)` | — | Edit branch button | Opens `#edit-branch-modal` with pre-filled data |
| 100 | `deleteBranch(branchId)` | `deleteBranch(branchId: number)` | — | Delete branch button | Confirm dialog, DELETEs `/api/branches/{id}` |
| 101 | `closeViewBranchesModal()` | `closeViewBranchesModal()` | 17436 | Close button / ESC | Hides `#view-branches-modal` |

---

### 13. Section Management (4 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 102 | `editSection(sectionId)` | `editSection(sectionId: number)` | 20436 | Edit section button | Opens `#section-modal` with pre-filled data |
| 103 | `deleteSection(sectionId)` | `deleteSection(sectionId: number)` | — | Delete section button | Confirm dialog, DELETEs section |
| 104 | `closeSectionModal()` | `closeSectionModal()` | 20431 | Close button / ESC | Hides `#section-modal` |
| 105 | `closeTableManagementModal()` | `closeTableManagementModal()` | 20295 | Close button / ESC | Hides `#table-management-modal` |

---

### 14. Settings & Configuration (9 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 106 | `connectUSBDrawer()` | `connectUSBDrawer()` (async) | 22184 | `#connect-usb-drawer-btn` | Uses WebUSB API to connect to thermal printer / cash drawer |
| 107 | `disconnectUSBDrawer()` | `disconnectUSBDrawer()` (async) | 22248 | `#disconnect-usb-drawer-btn` | Closes WebUSB device connection |
| 108 | `removeLogo()` | `removeLogo()` | 9569 | `#remove-logo-btn` | Hides preview, shows placeholder, clears saved logo |
| 109 | `saveSecuritySettings()` | `saveSecuritySettings()` | 5390 | Save button | Updates session timeout + max login attempts |
| 110 | `saveCurrencySettings()` | `saveCurrencySettings()` | 5765 | Save button | Updates currency symbol, code, exchange rate |
| 111 | `saveTaxSettings()` | `saveTaxSettings()` (async) | 10370 | Save button | Validates + saves new tax rate |
| 112 | `saveRestaurantSettings()` | `saveRestaurantSettings()` | — | Save button | Updates restaurant name, address, phone, etc. |
| 113 | `closeHardwareSettingsModal()` | `closeHardwareSettingsModal()` | 3063 | Close button / ESC | Hides `#hardware-settings-modal` |
| 114 | `closeCurrencySettingsModal()` | `closeCurrencySettingsModal()` | 5761 | Close button / ESC | Hides `#currency-settings-modal` |

---

### 15. Data Sync & Offline (6 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 115 | `autoSyncAllData()` | `autoSyncAllData()` (async) | 1713 | Sync button / auto-timer | Calculates state hash, compares with server, syncs pending queue |
| 116 | `forceSyncNow()` | `forceSyncNow()` | 1648 | Force Sync button | Closes status modal, triggers `processSyncQueue()` |
| 117 | `clearSyncQueue()` | `clearSyncQueue()` | 19974 | Clear All Pending button | Confirm dialog, clears `pendingSyncQueue[]` + localStorage |
| 118 | `showSyncStatusModal()` | `showSyncStatusModal()` | 1601 | Status indicator click | Shows modal with queue size + pending items |
| 119 | `closeSyncStatusModal()` | `closeSyncStatusModal()` | 1643 | Close button / ESC | Removes `#sync-status-modal` from DOM |
| 120 | `closeSyncQueueModal()` | `closeSyncQueueModal()` | 19969 | Close button / ESC | Removes `#sync-queue-modal` from DOM |

---

### 16. Reports & Analytics (7 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 121 | `loadReports()` | `loadReports()` | 10955 | Tab switch | Calls `initReportFilters()` + `generateReport()` |
| 122 | `initReportFilters()` | `initReportFilters()` | 3704 | `loadReports()` | Sets default date range (last 30 days), populates filter dropdowns |
| 123 | `generateReport()` | `generateReport()` (async) | 22594 | Generate button | Reads report type + date range, fetches data, renders charts + table |
| 124 | `generateSalesReport(startDate, endDate, groupBy)` | `generateSalesReport(startDate: string, endDate: string, groupBy: string)` (async) | 22638 | Report generation | Fetches sales data, groups by period, returns formatted report |
| 125 | `goToReportPage(page)` | `goToReportPage(page: number)` | 4286 | Pagination buttons | Updates `reportData.currentPage`, re-renders table |
| 126 | `exportData(format)` | `exportData(format: string)` | 4451 | Export buttons | Generates CSV/PDF/Excel from `reportData.data`, triggers download |
| 127 | `printReport()` | `printReport()` | 4800 | Print button | Calls `exportData("pdf")` |
| 128 | `showCustomerCLVDetails(customerId)` | `showCustomerCLVDetails(customerId: number)` | — | Customer CLV button | Opens Customer Lifetime Value analytics modal |

---

### 17. Language & Localization (2 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 129 | `switchLanguage(lang)` | `switchLanguage(lang: string)` | 2772 | `.lang-btn` buttons | Sets `currentLanguage`, iterates all `[data-i18n]` elements, replaces text content |
| 130 | `__(key)` | `__(key: string)` | — | Throughout codebase | Translation lookup: returns translated string for current language, falls back to key |

---

### 18. Session Management (2 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 131 | `extendSession()` | `extendSession()` | 5231 | Extend Session button | Resets `lastActivity = Date.now()`, hides session warning |
| 132 | `checkSession()` | `checkSession()` | — | Auto-timer (30s) | Checks if session timeout exceeded, shows warning or logs out |

---

### 19. Backup & Restore (2 functions)

| # | Function | Signature | Line | Called By | Purpose |
|---|----------|-----------|------|-----------|---------|
| 133 | `restoreFromBackup()` | `restoreFromBackup()` (async) | — | `#restore-btn` | Reads uploaded JSON file, POSTs to `/api/restore`, reloads page on success |
| 134 | `closeRestoreModal()` | `closeRestoreModal()` | 10577 | Close / Cancel button | Hides `#restore-modal`, clears file input, hides preview |

---

### 20. Keyboard Shortcuts (in `shortcuts.js`)

| Key | Action | Function Called |
|-----|--------|----------------|
| `F1` | New Order | `switchTab('pos')` + `clearCart()` |
| `F2` | Complete Payment | `completePayment()` or `processPayment()` |
| `F3` | Cancel Cart | `clearCart()` |
| `F4` | Focus Search | Focuses `#menu-search` |
| `F5` | Refresh | `updateCharts()` + `loadSavedKitchenOrders()` |
| `ESC` | Close Modal | Calls modal-specific close function via ID map |
| `Ctrl+1` | All | `filterMenu('all')` |
| `Ctrl+2` | Mains | `filterMenu('Mains')` |
| `Ctrl+3` | Sides | `filterMenu('Sides')` |
| `Ctrl+4` | Drinks | `filterMenu('Drinks')` |
| `Ctrl+5` | Appetizers | `filterMenu('Appetizers')` |
| `Ctrl+6` | Desserts | `filterMenu('Desserts')` |
| `Ctrl+S` | Prevented | `e.preventDefault()` — no browser save dialog |

---

## 🔌 API Endpoints Reference

| Endpoint | Method | Purpose | Called By Function |
|----------|--------|---------|-------------------|
| `/api/login` | POST | User authentication | `login()` |
| `/api/logout` | POST | Session destroy | `logout()` |
| `/api/setup` | POST | First-time setup | `completeSetup()` |
| `/api/orders` | GET/POST | Order CRUD | `completePayment()`, `loadSavedKitchenOrders()` |
| `/api/kitchen-orders` | GET | Kitchen orders | `loadSavedKitchenOrders()` |
| `/api/kitchen-orders/{id}/status` | PUT | Update order status | Kitchen render buttons |
| `/api/kitchen-orders/completed/clear` | POST | Clear completed | `clearCompletedOrders()` |
| `/api/menu-items` | GET | Menu items | `renderMenu()`, `addToCart()` |
| `/api/customers` | GET/POST/PUT/DELETE | Customer CRUD | `saveCustomer()`, `deleteCustomer()` |
| `/api/customers/{id}/notes` | POST | Add note | `saveQuickCustomerNote()` |
| `/api/customers/{id}/feedback` | POST | Add feedback | `saveCustomerFeedback()` |
| `/api/inventory` | GET/POST/PUT | Inventory CRUD | Inventory functions |
| `/api/inventory/{id}/receive` | PUT | Receive stock | `receiveStock()` |
| `/api/tables` | GET/PUT | Table management | `loadTables()`, `freeTable()` |
| `/api/sections` | GET/POST/PUT/DELETE | Section CRUD | Section functions |
| `/api/branches` | GET/POST/PUT/DELETE | Branch CRUD | Branch functions |
| `/api/users` | GET/POST/PUT/DELETE | User CRUD | User functions |
| `/api/reports` | GET | Report data | `loadReports()`, `generateReport()` |
| `/api/mpesa/config` | GET/POST/PUT | M-Pesa config | `loadMpesaConfig()`, `saveMpesaConfig()` |
| `/api/mpesa/config/test` | POST | Test M-Pesa | `testMpesaConfig()` |
| `/api/mpesa/config/delete` | DELETE | Delete config | `deleteMpesaConfig()` |
| `/api/mpesa/stk-push` | POST | STK push | `initiateMpesaPayment()` |
| `/api/mpesa/query-status` | POST | Poll status | `startMpesaPolling()` |
| `/api/mpesa/status` | GET | Check availability | `checkMpesaStatus()` |
| `/api/mpesa/callback` | POST | Safaricom callback | (external) |
| `/api/sync` | POST | Data sync | `autoSyncAllData()`, `forceSyncNow()` |
| `/api/restaurant-info` | GET/PUT | Restaurant settings | `saveRestaurantSettings()` |

---

## 🧪 Testing Checklist

### Setup Wizard
- [ ] `nextStep()` — advances through all 3 steps with validation
- [ ] `prevStep()` — goes back preserving entered data
- [ ] `completeSetup()` — creates admin + restaurant in DB, redirects to login

### Authentication
- [ ] `addPin(0-9)` — each digit appears in PIN display
- [ ] `clearPin()` — full PIN cleared
- [ ] `deletePin()` — removes last digit only
- [ ] `login()` — valid PIN → dashboard; invalid → error message; lockout after 5 attempts
- [ ] `logout()` — session destroyed, returns to login

### Navigation
- [ ] `switchTab()` — each tab loads correct content, URL hash updates
- [ ] `toggleMobileSidebar()` — slides in/out on mobile, overlay dismisses
- [ ] `switchMpesaTab()` — 3 tabs switch correctly with visual active state

### POS Cart
- [ ] `addToCart()` — item appears in cart, checkout button enables
- [ ] `removeFromCartByItemId()` — item removed, cart re-renders
- [ ] `clearCart()` — cart empty, customer cleared, checkout disabled
- [ ] `filterMenu()` — each of 6 categories filters correctly, "All" shows everything
- [ ] `searchMenu()` — typing filters menu items in real-time

### Payment
- [ ] `processPayment()` — modal opens with correct totals for each payment method
- [ ] `selectPaymentMethod()` — correct fields shown for cash/card/gift/mpesa
- [ ] `completePayment()` — sale recorded, inventory updated, receipt printed, cart cleared
- [ ] `calculateChange()` — change computed correctly for cash payments
- [ ] `addTip()` / `customTip()` — tip applied to total

### M-Pesa
- [ ] `saveMpesaConfig()` — credentials encrypted and saved to DB
- [ ] `testMpesaConfig()` — STK push sent, uses stored credentials when form empty
- [ ] `initiateMpesaPayment()` — phone validated, STK sent, polling starts
- [ ] `startMpesaPolling()` — polls for 30s, shows success/failure, re-enables button on timeout
- [ ] `completePaymentAfterMpesa()` — only fires once (double-fire guard)

### Customer
- [ ] `showAddCustomerModal()` / `editCustomer()` — forms populate correctly
- [ ] `saveCustomer()` — add + edit both work
- [ ] `deleteCustomer()` — confirmation dialog, record removed
- [ ] `openCustomer360()` — full profile with purchases, points, feedback
- [ ] `saveQuickCustomerNote()` — note saved and displayed

### Tables
- [ ] `selectOrderType()` — dine-in/takeout/delivery toggle correctly
- [ ] `confirmTableSelection()` — table marked occupied, proceeds to POS
- [ ] `freeTable()` / `freeAllOccupiedTables()` — tables released
- [ ] `editTable()` / `deleteTable()` — CRUD operations work

### Kitchen
- [ ] `loadSavedKitchenOrders()` — loads from API, falls back to localStorage
- [ ] `clearCompletedOrders()` — only completed orders removed

### Inventory
- [ ] `showAddInventoryModal()` — form opens empty
- [ ] `receiveStock()` — quantity added to inventory
- [ ] `showInventoryTransactions()` — history renders correctly

### Keyboard Shortcuts
- [ ] F1-F5 work only when no input is focused
- [ ] ESC closes topmost modal
- [ ] Ctrl+1-6 filter POS categories
- [ ] F1/Ctrl+S prevent default browser behavior
- [ ] Shortcuts inactive on login/setup screens

---

## 📋 Bug Report Template

```markdown
**Bug #:** [Number]
**Function:** [Function name]
**Category:** [Category from above]
**Steps to Reproduce:**
1.
2.
3.

**Expected Result:**
**Actual Result:**
**Severity:** [Critical / High / Medium / Low]
**Browser/Device:**
**Console Errors:** (paste here)
**Screenshots:** (attach here)
```

---

## 📁 File Structure

```
static/js/
├── dashboard.js      # 30,602 lines — all core functions
├── shortcuts.js      # 280 lines — keyboard shortcuts module
templates/
├── dashboard.html    # 3,242 lines — all HTML with onclick handlers
static/css/
├── dashboard.css     # 9,421 lines — all styles + responsive
```

---

**Document Version:** 1.0
**Last Updated:** August 31, 2026
**Maintainer:** Development Team
