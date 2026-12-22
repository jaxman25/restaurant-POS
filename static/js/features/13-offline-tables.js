// =============================================
// UTILITY FUNCTIONS
// =============================================

// Safe DOM manipulation utility
const SafeDOM = {
  // Set text content safely
  setText(element, text) {
    if (element) element.textContent = escapeHtml(text);
  },

  // Set HTML content safely with sanitization
  setHTML(element, html) {
    if (element && typeof DOMPurify !== "undefined") {
      element.innerHTML = DOMPurify.sanitize(html);
    } else if (element) {
      element.textContent = escapeHtml(html);
    }
  },

  // Create element with safe attributes
  createElement(tag, content, attributes = {}) {
    const el = document.createElement(tag);
    if (content) {
      if (typeof content === "string") {
        el.textContent = escapeHtml(content);
      } else {
        el.appendChild(content);
      }
    }
    Object.keys(attributes).forEach((key) => {
      if (key === "class") {
        el.className = safeAttr(attributes[key]);
      } else if (key === "style") {
        el.style.cssText = attributes[key];
      } else {
        el.setAttribute(key, safeAttr(attributes[key]));
      }
    });
    return el;
  },
};

function updateDateTime() {
  const now = new Date();
  document.getElementById("current-datetime").textContent = now.toLocaleString(
    "en-US",
    {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    },
  );
}

function showNotification(message, type = "info") {
  // Escape the message before displaying
  const safeMessage = escapeHtml(String(message));

  // Clear existing notification
  if (notificationTimeout) {
    clearTimeout(notificationTimeout);
  }

  const existing = document.querySelector(".notification");
  if (existing) {
    existing.remove();
  }

  const notification = document.createElement("div");
  notification.className = `notification ${type}`;

  const icon =
    type === "success"
      ? "fa-check-circle"
      : type === "error"
        ? "fa-times-circle"
        : type === "warning"
          ? "fa-exclamation-triangle"
          : "fa-info-circle";

  // Use textContent for message text (automatically escaped)
  const messageSpan = document.createElement("span");
  messageSpan.textContent = safeMessage;

  notification.innerHTML = `<i class="fas ${icon}"></i>`;
  notification.appendChild(messageSpan);

  const closeBtn = document.createElement("button");
  closeBtn.innerHTML = "&times;";
  closeBtn.className = "notification-close";
  closeBtn.onclick = () => notification.remove();
  closeBtn.style.cssText =
    "margin-left: auto; background: none; border: none; cursor: pointer; opacity: 0.6; font-size: 20px;";
  notification.appendChild(closeBtn);

  notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 15px 20px;
        background: var(--color-surface);
        border-radius: 8px;
        box-shadow: 0 5px 15px rgba(0,0,0,0.2);
        z-index: ${Z_LAYERS.TOAST};
        animation: slideIn 0.3s;
        border-left: 4px solid ${type === "success" ? "var(--color-success)" : type === "error" ? "var(--color-danger)" : type === "warning" ? "var(--color-warning)" : "var(--color-primary)"};
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 300px;
        max-width: 500px;
    `;

  document.body.appendChild(notification);

  notificationTimeout = setTimeout(() => {
    if (notification && notification.remove) {
      notification.remove();
    }
  }, 5000);
}

// Add styles
const style = document.createElement("style");
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    
    .btn-sm {
        padding: 5px 10px;
        font-size: 12px;
        border-radius: 4px;
        border: none;
        cursor: pointer;
    }
    
    .delete-btn {
        background: var(--color-danger-soft);
        color: var(--color-danger);
        border: 1px solid var(--color-danger-soft-strong);
        padding: 5px 10px;
        border-radius: 4px;
        cursor: pointer;
    }
    
    .delete-btn:hover {
        background: var(--color-danger);
        color: var(--color-surface);
    }
    
    .action-buttons {
        display: flex;
        gap: 5px;
    }
    
    .warning-icon {
        color: var(--color-danger);
        margin-right: 5px;
        font-size: 14px;
    }
    
    .inventory-suggestions {
        margin-bottom: 20px;
        padding: 15px;
        background: var(--color-primary-soft);
        border-radius: 8px;
        border-left: 4px solid var(--color-primary);
    }
    
    .alert {
        border-radius: 8px;
        margin-bottom: 10px;
        overflow: hidden;
    }
    
    .alert-danger {
        background-color: var(--color-danger-soft);
        border-left: 4px solid var(--color-danger);
    }
    
    .alert-warning {
        background-color: var(--color-warning-soft);
        border-left: 4px solid var(--color-warning);
    }
    
    .alert-success {
        background-color: var(--color-success-soft);
        border-left: 4px solid var(--color-success);
        padding: 15px;
        border-radius: 8px;
    }
    
    .alert-info {
        background-color: var(--color-primary-soft);
        border-left: 4px solid var(--color-primary);
        padding: 15px;
        border-radius: 8px;
    }
    
    /* Customer Management Styles */
    /* Loyalty tier chips: neutral with an amber accent for the top tier. */
    .badge-gold,
    .badge-silver,
    .badge-bronze {
        background: var(--color-surface-muted);
        color: var(--color-text);
        border: 1px solid var(--color-border);
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
    
    .badge-gold {
        background: var(--color-warning-soft);
        color: var(--color-warning);
        border-color: var(--color-warning);
    }
    
    /* Security Styles */
    .session-indicator {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        background: var(--color-surface-subtle);
        border-radius: 20px;
        font-size: 13px;
        color: var(--color-text-strong);
        border: 1px solid var(--color-border);
    }
    
    .session-indicator.warning {
        background: var(--color-warning-soft);
        color: var(--color-warning);
        border-color: var(--color-warning);
        animation: pulse 2s infinite;
    }
    
    .session-indicator.danger {
        background: var(--color-danger-soft);
        color: var(--color-danger);
        border-color: var(--color-danger);
        animation: pulse 1s infinite;
    }
    
    .change-pin-btn {
        background: none;
        border: none;
        color: var(--color-surface);
        font-size: 16px;
        cursor: pointer;
        padding: 8px;
        border-radius: 50%;
        transition: all 0.3s;
        margin-right: 5px;
    }
    
    .change-pin-btn:hover {
        background: rgba(255,255,255,0.1);
        transform: scale(1.1);
    }
    
    .audit-log-modal .modal-content {
        max-width: 800px;
    }
    
    .audit-log-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
    }
    
    .audit-log-table th {
        background: var(--color-surface-subtle);
        padding: 10px;
        text-align: left;
        font-weight: 600;
        color: var(--dark);
        border-bottom: 2px solid var(--secondary);
    }
    
    .audit-log-table td {
        padding: 8px 10px;
        border-bottom: 1px solid var(--color-border);
    }
    
    .audit-log-table tr:hover {
        background: var(--color-surface-muted);
    }
    
    .log-action {
        font-weight: 600;
        padding: 3px 8px;
        border-radius: 4px;
        display: inline-block;
    }
    
    /* Audit-log chips: neutral for normal events, green only for money,
       red only for destructive or failed events. */
    .log-action.login,
    .log-action.logout,
    .log-action.timeout,
    .log-action.create,
    .log-action.update,
    .log-action.pin_change,
    .log-action.export,
    .log-action.clear { background: var(--color-surface-muted); color: var(--color-text); }
    .log-action.delete,
    .log-action.lockout { background: var(--color-danger-soft); color: var(--color-danger); }
    .log-action.payment { background: var(--color-success-soft); color: var(--color-success); }
    
    /* Report Styles */
    .reports-dashboard {
        display: flex;
        flex-direction: column;
        gap: 20px;
    }
    
    .report-filters {
        background: var(--color-surface);
        border-radius: 12px;
        padding: 20px;
        box-shadow: 0 2px 5px rgba(0,0,0,0.05);
        display: flex;
        flex-wrap: wrap;
        gap: 15px;
        align-items: flex-end;
    }
    
    .filter-group {
        flex: 1;
        min-width: 150px;
    }
    
    .filter-group label {
        display: block;
        margin-bottom: 5px;
        font-size: 12px;
        color: var(--gray);
        font-weight: 500;
    }
    
    .filter-group input, .filter-group select {
        width: 100%;
        padding: 8px;
        border: 1px solid var(--color-border);
        border-radius: 6px;
        font-size: 14px;
    }
    
    .date-range {
        display: flex;
        gap: 10px;
        align-items: center;
    }
    
    .date-range input {
        width: 130px;
    }
    
    .report-actions {
        display: flex;
        gap: 10px;
        margin-left: auto;
    }
    
    .chart-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
        gap: 20px;
        margin-bottom: 20px;
    }
    
    .report-card-large {
        background: var(--color-surface);
        border-radius: 12px;
        padding: 20px;
        box-shadow: 0 2px 5px rgba(0,0,0,0.05);
    }
    
    .report-card-large h3 {
        margin: 0 0 15px 0;
        color: var(--dark);
        font-size: 16px;
        display: flex;
        justify-content: space-between;
        align-items: center;
    }
    
    .stats-cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 15px;
        margin-bottom: 20px;
    }
    
    .stat-card-detailed {
        background: var(--color-surface);
        border-radius: 12px;
        padding: 15px;
        box-shadow: 0 2px 5px rgba(0,0,0,0.05);
        border-left: 4px solid var(--color-border);
    }
    
    .stat-card-detailed.primary,
    .stat-card-detailed.success,
    .stat-card-detailed.warning,
    .stat-card-detailed.danger,
    .stat-card-detailed.info { border-left-color: var(--color-border); }
    
    .stat-card-detailed .stat-label {
        font-size: 12px;
        color: var(--gray);
        margin-bottom: 5px;
    }
    
    .stat-card-detailed .stat-value {
        font-size: 28px;
        font-weight: bold;
        color: var(--dark);
    }
    
    .stat-card-detailed .stat-trend {
        font-size: 12px;
        margin-top: 5px;
    }
    
    .trend-up { color: var(--success); }
    .trend-down { color: var(--danger); }
    
    .export-options {
        display: flex;
        gap: 10px;
        margin-top: 15px;
        flex-wrap: wrap;
    }
    
    .export-btn {
        padding: 8px 15px;
        border: 1px solid var(--color-border);
        background: var(--color-surface);
        border-radius: 6px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        transition: all 0.3s;
    }
    
    .export-btn:hover {
        background: var(--color-surface-subtle);
        border-color: var(--secondary);
    }
    
    .export-btn.pdf { color: var(--color-danger); }
    .export-btn.excel { color: var(--color-success); }
    .export-btn.csv { color: var(--color-primary); }
    .export-btn.print { color: var(--color-text-strong); }
    
    .data-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 14px;
    }
    
    .data-table th {
        background: var(--color-surface-subtle);
        padding: 12px;
        text-align: left;
        font-weight: 600;
        color: var(--dark);
        border-bottom: 2px solid var(--secondary);
    }
    
    .data-table td {
        padding: 10px 12px;
        border-bottom: 1px solid var(--color-border);
    }
    
    .data-table tr:hover {
        background: var(--color-surface-muted);
    }
    
    .data-table .text-right { text-align: right; }
    .data-table .text-center { text-align: center; }
    
    .pagination {
        display: flex;
        justify-content: flex-end;
        gap: 5px;
        margin-top: 15px;
    }
    
    .pagination button {
        padding: 5px 10px;
        border: 1px solid var(--color-border);
        background: var(--color-surface);
        border-radius: 4px;
        cursor: pointer;
    }
    
    .pagination button.active {
        background: var(--color-surface-muted);
        color: var(--color-text-strong);
        border-color: var(--color-primary);
    }
    
    /* Hardware Status */
    .hardware-status {
        display: flex;
        gap: 15px;
        align-items: center;
        margin-left: 15px;
    }
    
    .printer-status, .scanner-status {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        background: var(--color-surface-subtle);
        border-radius: 20px;
        font-size: 12px;
        border: 1px solid var(--color-border);
    }
    
    .printer-status.connected, .scanner-status.connected {
        background: var(--color-surface-muted);
        color: var(--color-text);
        border-color: var(--color-border);
    }
    
    .printer-status.disconnected, .scanner-status.disconnected {
        background: var(--color-warning-soft);
        color: var(--color-warning);
        border-color: var(--color-warning);
    }
    
    .barcode-input-container {
        display: flex;
        gap: 10px;
        margin-bottom: 20px;
    }
    
    .barcode-input {
        flex: 1;
        padding: 12px;
        border: 2px solid var(--color-primary);
        border-radius: 8px;
        font-size: 16px;
        letter-spacing: 2px;
    }
    
    .barcode-input:focus {
        outline: none;
        box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.3);
    }
    
    .scanner-mode-badge {
        background: var(--color-surface-muted);
        color: var(--color-text);
        border: 1px solid var(--color-border);
        padding: 5px 10px;
        border-radius: 20px;
        font-size: 12px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
    }
    
    /* Language Switcher */
    .language-switcher {
        display: flex;
        gap: 5px;
        margin-right: 15px;
    }
    
    .lang-btn {
        padding: 5px 10px;
        border: 1px solid var(--color-border);
        background: var(--color-surface);
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        transition: all 0.3s;
    }
    
    .lang-btn.active {
        background: var(--color-surface-muted);
        color: var(--color-text-strong);
        border-color: var(--color-border);
        font-weight: 600;
    }
    
    .lang-btn:hover {
        background: var(--light);
    }
`;
document.head.appendChild(style);

// =============================================
// SYNC QUEUE SYSTEM FOR OFFLINE DELETIONS
// =============================================

let pendingSyncQueue = [];

function loadPendingSyncQueue() {
  const saved = localStorage.getItem("pendingSyncQueue");
  if (saved) {
    try {
      pendingSyncQueue = JSON.parse(saved);
      console.log(`📦 Loaded ${pendingSyncQueue.length} pending sync items`);
    } catch (e) {
      console.error("Error loading sync queue:", e);
      pendingSyncQueue = [];
    }
  } else {
    pendingSyncQueue = [];
    console.log("📦 No pending sync items found");
  }
  updateSyncStatus();
}

function savePendingSyncQueue() {
  localStorage.setItem("pendingSyncQueue", JSON.stringify(pendingSyncQueue));
  updateSyncStatus();
}

window.addToPendingSync = function (action, entityType, data) {
  console.log("📝 Adding to pending sync:", { action, entityType, data });

  // Initialize pendingSyncQueue if not exists
  if (!window.pendingSyncQueue) {
    window.pendingSyncQueue = [];
  }

  // Load existing from localStorage
  let pendingSync = [];
  const saved = localStorage.getItem("pendingSyncQueue");
  if (saved) {
    try {
      pendingSync = JSON.parse(saved);
    } catch (e) {
      console.error("Error parsing sync queue:", e);
      pendingSync = [];
    }
  }

  // Add new item
  pendingSync.push({
    id: Date.now(),
    action: action,
    entityType: entityType,
    data: data,
    timestamp: new Date().toISOString(),
    retryCount: 0,
  });

  // Save to localStorage and global variable
  localStorage.setItem("pendingSyncQueue", JSON.stringify(pendingSync));
  window.pendingSyncQueue = pendingSync;

  // Update UI
  updateSyncStatus();

  // Try to sync immediately
  setTimeout(() => {
    if (navigator.onLine) {
      processSyncQueue();
    }
  }, 2000);
};

// View sync queue modal
function viewSyncQueue() {
  const queue = window.pendingSyncQueue || [];

  if (queue.length === 0) {
    showNotification("Sync queue is empty!", "success");
    return;
  }

  let modalHtml = `
        <div id="sync-queue-modal" class="modal" style="display: flex;">
            <div class="modal-content" style="max-width: 700px;">
                <div class="modal-header modal-header-blue">
                    <h3><i class="fas fa-clock"></i> Sync Queue (${queue.length} items)</h3>
                    <button class="close" onclick="closeSyncQueueModal()">&times;</button>
                </div>
                <div class="modal-body">
                    <div style="max-height: 400px; overflow-y: auto;">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th>Time</th>
                                    <th>Action</th>
                                    <th>Type</th>
                                    <th>Details</th>
                                    <th>Retries</th>
                                </tr>
                            </thead>
                            <tbody>
    `;

  queue.forEach((item) => {
    modalHtml += `
            <tr>
                <td>${new Date(item.timestamp).toLocaleString()}</td>
                <td><span class="badge-${item.action === "delete" ? "danger" : "success"}">${item.action}</span></td>
                <td>${item.entityType}</td>
                <td>${JSON.stringify(item.data).substring(0, 50)}...</td>
                <td>${item.retryCount || 0}/5</td>
            </tr>
        `;
  });

  modalHtml += `
                            </tbody>
                        </table>
                    </div>
                    <div style="margin-top: 15px;">
                        <button class="btn btn-danger" onclick="clearSyncQueue()">Clear All Pending</button>
                        <button class="btn btn-primary" onclick="forceSyncNow()">Sync Now</button>
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="closeSyncQueueModal()">Close</button>
                </div>
            </div>
        </div>
    `;

  // Remove existing modal if present
  const existingModal = document.getElementById("sync-queue-modal");
  if (existingModal) existingModal.remove();

  document.body.insertAdjacentHTML("beforeend", modalHtml);
}

function closeSyncQueueModal() {
  const modal = document.getElementById("sync-queue-modal");
  if (modal) modal.remove();
}

function clearSyncQueue() {
  if (
    confirm(
      "Are you sure you want to clear all pending sync items? This cannot be undone.",
    )
  ) {
    window.pendingSyncQueue = [];
    localStorage.removeItem("pendingSyncQueue");
    updateSyncStatus();
    closeSyncQueueModal();
    showNotification("Sync queue cleared!", "success");
  }
}

// Add to window
window.viewSyncQueue = viewSyncQueue;
window.clearSyncQueue = clearSyncQueue;

async function checkAndSyncQueue() {
  if (pendingSyncQueue.length === 0) return;

  try {
    const response = await fetch("/api/health", {
      method: "GET",
      credentials: "include",
      signal: AbortSignal.timeout(5000),
    });

    if (response.ok) {
      await processSyncQueue();
    }
  } catch (error) {
    console.log("⚠️ Offline, sync queue pending");
  }
}

// =============================================
// RUNTIME VALIDATION & FIXES
// =============================================

document.addEventListener("DOMContentLoaded", function () {
  // Ensure all critical functions are accessible from window for onclick handlers
  const criticalFunctions = [
    "nextStep",
    "prevStep",
    "selectSetupOption",
    "completeSetup",
    "addPin",
    "clearPin",
    "deletePin",
    "login",
    "logout",
    "switchTab",
    "filterMenu",
    "switchLanguage",
    "processPayment",
    "closePaymentModal",
    "completePayment",
    "addMenuItem",
    "closeMenuManagementModal",
    "openMenuManagement",
    "showAddInventoryModal",
    "closeAddInventoryModal",
    "addInventoryItem",
    "showReceiveStockModal",
    "closeReceiveStockModal",
    "receiveStock",
    "showAddCustomerModal",
    "closeCustomerModal",
    "saveCustomer",
    "openUserManagement",
    "closeUserManagementModal",
    "addNewUser",
    "deleteUser",
    "closeEditUserModal",
    "saveUserChanges",
    "openRestaurantSettings",
    "closeRestaurantSettingsModal",
    "saveRestaurantSettings",
    "openTaxSettings",
    "closeTaxSettingsModal",
    "saveTaxSettings",
    "openCurrencySettings",
    "closeCurrencySettingsModal",
    "saveCurrencySettings",
    "openHardwareSettings",
    "closeHardwareSettingsModal",
    "saveHardwareSettings",
    "openCustomerManagement",
    "closeCustomerManagementModal",
    "showInventoryTransactions",
    "closeInventoryTransactionsModal",
    "exportInventoryTransactions",
    "clearCompletedOrders",
    "openSecuritySettings",
    "closeSecuritySettingsModal",
    "saveSecuritySettings",
    "openChangePinModal",
    "closeChangePinModal",
    "changePIN",
    "autoSyncAllData",
    "viewSyncQueue",
    "exportAllData",
    "generateReport",
    "resetReportFilters",
    "exportChart",
    "exportData",
    "printReport",
  ];

  let missingFunctions = [];

  criticalFunctions.forEach((funcName) => {
    if (typeof window[funcName] !== "function") {
      console.warn(`⚠️ Function not found on window: ${funcName}`);
      missingFunctions.push(funcName);
    }
  });

  if (missingFunctions.length > 0) {
    console.error(
      `❌ ${missingFunctions.length} critical functions are missing:`,
      missingFunctions,
    );
  } else {
    console.log(
      `✓ All ${criticalFunctions.length} critical functions are available`,
    );
  }

  // Ensure all required modal DOM elements exist
  const requiredModals = [
    "user-management-modal",
    "edit-user-modal",
    "restaurant-settings-modal",
    "menu-management-modal",
    "tax-settings-modal",
    "currency-settings-modal",
    "language-settings-modal",
    "hardware-settings-modal",
    "customer-modal",
    "customer-management-modal",
    "add-inventory-modal",
    "receive-stock-modal",
    "delete-confirm-modal",
    "payment-modal",
    "security-settings-modal",
    "audit-log-modal",
    "change-pin-modal",
    "add-branch-modal",
    "view-branches-modal",
    "edit-branch-modal",
    "inventory-transactions-modal",
  ];

  let missingModals = [];

  requiredModals.forEach((modalId) => {
    if (!document.getElementById(modalId)) {
      console.warn(`⚠️ Modal not found in DOM: ${modalId}`);
      missingModals.push(modalId);
    }
  });

  if (missingModals.length > 0) {
    console.error(
      `❌ ${missingModals.length} required modals are missing from DOM:`,
      missingModals,
    );
  } else {
    console.log(
      `✓ All ${requiredModals.length} required modals are present in DOM`,
    );
  }

  console.log("✓ Runtime validation completed");
});

async function processSyncQueue() {
  if (pendingSyncQueue.length === 0) return;

  const queueToProcess = [...pendingSyncQueue];
  let processedCount = 0;

  for (const item of queueToProcess) {
    try {
      let success = false;

      switch (item.entityType) {
        case "menu-item":
          if (item.action === "delete") {
            const res = await fetch(`/api/menu-items/${item.data.id}`, {
              method: "DELETE",
              credentials: "include",
            });
            const data = await res.json();
            success = data.success;
          }
          break;
        case "user":
          if (item.action === "delete") {
            const res = await fetch(`/api/users/${item.data.id}`, {
              method: "DELETE",
              credentials: "include",
            });
            const data = await res.json();
            success = data.success;
          }
          break;
        case "inventory-item":
          if (item.action === "delete") {
            const res = await fetch(`/api/inventory/${item.data.id}`, {
              method: "DELETE",
              credentials: "include",
            });
            const data = await res.json();
            success = data.success;
          }
          break;
        case "customer":
          if (item.action === "delete") {
            const res = await fetch(`/api/customers/${item.data.id}`, {
              method: "DELETE",
              credentials: "include",
            });
            const data = await res.json();
            success = data.success;
          }
          break;
      }

      if (success) {
        pendingSyncQueue = pendingSyncQueue.filter((i) => i.id !== item.id);
        processedCount++;
        console.log(`✅ Synced: ${item.action} ${item.entityType}`);
      } else {
        item.retryCount++;
        if (item.retryCount >= 5) {
          console.error(
            `❌ Failed to sync after 5 attempts: ${item.action} ${item.entityType}`,
          );
          pendingSyncQueue = pendingSyncQueue.filter((i) => i.id !== item.id);
        }
      }
    } catch (error) {
      console.error(`Error processing sync item:`, error);
      item.retryCount++;
      if (item.retryCount >= 5) {
        pendingSyncQueue = pendingSyncQueue.filter((i) => i.id !== item.id);
      }
    }
  }

  savePendingSyncQueue();
  if (processedCount > 0) {
    showNotification(
      `Synced ${processedCount} offline changes to server`,
      "success",
    );
  }
}

// Expose handleBranchChange globally for HTML onchange events
window.handleBranchChange = handleBranchChange;

// Initialize sync queue on load
document.addEventListener("DOMContentLoaded", function () {
  loadPendingSyncQueue();
});

// =============================================
// TABLE MANAGEMENT FUNCTIONS
// =============================================

let tableSections = [];
let restaurantTables = [];

// Open Table Management Modal
function openTableManagement() {
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  document.getElementById("table-management-modal").style.display = "flex";
  loadSections();
  loadTables();
}

function closeTableManagementModal() {
  document.getElementById("table-management-modal").style.display = "none";
}

function switchTableMgmtTab(tab) {
  // Update tab buttons
  document
    .querySelectorAll(".table-mgmt-tab")
    .forEach((t) => (t.style.display = "none"));
  document
    .querySelectorAll(".tab-btn")
    .forEach((btn) => btn.classList.remove("active"));

  if (tab === "sections") {
    document.getElementById("table-sections-tab").style.display = "block";
    document.querySelector('[data-tab="sections"]').classList.add("active");
    loadSections();
  } else {
    document.getElementById("tables-tab").style.display = "block";
    document.querySelector('[data-tab="tables"]').classList.add("active");
    loadTables();
  }
}

// Load sections from API
async function loadSections() {
  console.log("🔵 Loading table sections...");

  try {
    const response = await fetch("/api/table-sections", {
      credentials: "include",
      headers: {
        "Cache-Control": "no-cache",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    if (data.success && data.sections) {
      tableSections = data.sections;
      console.log(`✅ Loaded ${tableSections.length} sections from API`);

      // Cache to localStorage for offline fallback
      localStorage.setItem("tableSections", JSON.stringify(tableSections));

      renderSectionsList();
      updateSectionDropdowns();
      return tableSections;
    } else {
      throw new Error(data.error || "Failed to load sections");
    }
  } catch (error) {
    console.error("Error loading sections from API:", error);

    // Fallback to localStorage
    const cached = localStorage.getItem("tableSections");
    if (cached) {
      try {
        tableSections = JSON.parse(cached);
        console.log(
          `✅ Loaded ${tableSections.length} sections from localStorage cache`,
        );
        renderSectionsList();
        updateSectionDropdowns();
        return tableSections;
      } catch (e) {
        console.error("Error parsing cached sections:", e);
      }
    }

    // If no cache, create empty array
    tableSections = [];
    renderSectionsList();
    updateSectionDropdowns();
    return [];
  }
}

// Render sections list in modal
function renderSectionsList() {
  const container = document.getElementById("sections-list");
  if (!container) return;

  if (!tableSections || tableSections.length === 0) {
    container.innerHTML = `
            <div class="empty-state" style="text-align: center; padding: 30px;">
                <i class="fas fa-layer-group" style="font-size: 48px; opacity: 0.5;"></i>
                <p>No sections yet. Click "Add Section" to create one.</p>
            </div>
        `;
    return;
  }

  let html = "";
  tableSections.forEach((section) => {
    html += `
            <div class="section-card">
                <div class="section-info">
                    <div class="section-name">
                        <span class="section-color-badge" style="background: ${escapeHtml(section.color)};"></span>
                        ${escapeHtml(section.name)}
                        <span class="badge-info" style="font-size: 10px;">Order: ${section.display_order || 0}</span>
                    </div>
                    ${section.description ? `<div class="section-description">${escapeHtml(section.description)}</div>` : ""}
                </div>
                <div class="table-actions">
                    <button class="btn-sm btn-primary" onclick="editSection(${section.id})">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn-sm btn-danger" onclick="deleteSection(${section.id})">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </div>
        `;
  });

  container.innerHTML = html;
}

// Show add section modal
function showAddSectionModal() {
  document.getElementById("section-id").value = "";
  document.getElementById("section-name").value = "";
  document.getElementById("section-description").value = "";
  document.getElementById("section-color").value = "var(--color-primary)";
  document.getElementById("section-order").value = "0";
  document.getElementById("section-modal-title").innerHTML =
    '<i class="fas fa-layer-group"></i> Add Section';
  document.getElementById("section-modal").style.display = "flex";
}

function closeSectionModal() {
  document.getElementById("section-modal").style.display = "none";
}

// Edit section
function editSection(sectionId) {
  const section = tableSections.find((s) => s.id === sectionId);
  if (!section) return;

  document.getElementById("section-id").value = section.id;
  document.getElementById("section-name").value = section.name || "";
  document.getElementById("section-description").value =
    section.description || "";
  document.getElementById("section-color").value = section.color || "var(--color-primary)";
  document.getElementById("section-order").value = section.display_order || 0;
  document.getElementById("section-modal-title").innerHTML =
    '<i class="fas fa-edit"></i> Edit Section';

  // IMPORTANT: Don't close the parent modal, just open section modal on top
  document.getElementById("section-modal").style.display = "flex";
}

// Save section
async function saveSection() {
  const id = document.getElementById("section-id").value;
  const name = document.getElementById("section-name").value.trim();
  const description = document.getElementById("section-description").value;
  const color = document.getElementById("section-color").value;
  const displayOrder =
    parseInt(document.getElementById("section-order").value) || 0;

  if (!name) {
    showNotification("Section name is required", "error");
    return;
  }

  const url = id ? `/api/table-sections/${id}` : "/api/table-sections";
  const method = id ? "PUT" : "POST";

  try {
    const response = await fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name,
        description,
        color,
        display_order: displayOrder,
      }),
    });

    const data = await response.json();

    if (data.success) {
      closeSectionModal();
      loadSections();
      showNotification(id ? "Section updated" : "Section added", "success");
    } else {
      showNotification(data.error || "Failed to save section", "error");
    }
  } catch (error) {
    console.error("Error saving section:", error);
    showNotification("Error saving section", "error");
  }
}

// Delete section
async function deleteSection(sectionId) {
  const section = tableSections.find((s) => s.id === sectionId);
  if (!section) return;

  if (
    !confirm(
      `Delete section "${section.name}"? This will also delete all tables in this section.`,
    )
  ) {
    return;
  }

  try {
    const response = await fetch(`/api/table-sections/${sectionId}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      loadSections();
      loadTables();
      showNotification("Section deleted", "success");
    } else {
      showNotification(data.error || "Failed to delete section", "error");
    }
  } catch (error) {
    console.error("Error deleting section:", error);
    showNotification("Error deleting section", "error");
  }
}

// Load tables - ALWAYS use current branch
async function loadTables() {
  let retries = 0;
  while ((!currentUser || !currentBranch) && retries < 10) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    retries++;
  }

  if (!currentUser || !currentBranch) {
    console.log("⏸️ loadTables deferred: user or branch not yet initialized");
    return;
  }
  if (!currentUser || !currentUser.id || !currentBranch?.id) {
    console.log(
      "Skipping loadTables: user or branch not initialized yet",
      currentUser,
      currentBranch,
    );
    return;
  }

  try {
    console.log("🔄 Loading tables for branch:", currentBranch?.id);

    const response = await fetch("/api/restaurant-tables", {
      credentials: "include",
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });
    const data = await response.json();

    if (data.success) {
      restaurantTables = data.tables;
      console.log(
        `✅ Loaded ${restaurantTables.length} tables for branch ${currentBranch?.id}`,
      );

      const sectionFilter = document.getElementById(
        "table-filter-section",
      )?.value;
      renderTablesList(sectionFilter);
      updateTableDropdowns();
      updateActiveTablesCount();
      renderTablesOverview(); // <-- ADD THIS LINE
    } else {
      console.error("Failed to load tables:", data.error);
    }
  } catch (error) {
    console.error("Error loading tables:", error);
  }
}

// Render tables list in modal
function renderTablesList(sectionFilter = "all") {
  const container = document.getElementById("tables-list");
  if (!container) return;

  let filteredTables = restaurantTables;
  if (sectionFilter !== "all") {
    filteredTables = restaurantTables.filter(
      (t) => t.section_id == sectionFilter,
    );
  }

  if (!filteredTables || filteredTables.length === 0) {
    container.innerHTML = `
            <div class="empty-state" style="text-align: center; padding: 30px;">
                <i class="fas fa-chair" style="font-size: 48px; opacity: 0.5;"></i>
                <p>No tables in this section. Click "Add Table" to create one.</p>
            </div>
        `;
    return;
  }

  let html = "";
  filteredTables.forEach((table) => {
    const statusClass = `status-${table.status}`;
    const statusText =
      table.status.charAt(0).toUpperCase() + table.status.slice(1);

    html += `
            <div class="table-card">
                <div class="table-info">
                    <div>
                        <span class="table-number">Table ${escapeHtml(table.table_number)}</span>
                        <span class="table-capacity"><i class="fas fa-users"></i> ${table.capacity} seats</span>
                        <span class="table-status ${statusClass}">${statusText}</span>
                    </div>
                    <div class="section-description" style="font-size: 11px;">
                        Section: ${escapeHtml(table.section_name)} | Order: ${table.display_order || 0}
                        ${table.notes ? ` | ${escapeHtml(table.notes)}` : ""}
                    </div>
                </div>
                <div class="table-actions">
                    <button class="btn-sm btn-primary" onclick="editTable(${table.id})">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn-sm btn-danger" onclick="deleteTable(${table.id})">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </div>
        `;
  });

  container.innerHTML = html;
}

// Show add table modal
function showAddTableModal() {
  updateSectionDropdowns();
  document.getElementById("table-id").value = "";
  document.getElementById("table-number").value = "";
  document.getElementById("table-capacity").value = "4";
  document.getElementById("table-status").value = "available";
  document.getElementById("table-notes").value = "";
  document.getElementById("table-display-order").value = "0";
  document.getElementById("table-modal-title").innerHTML =
    '<i class="fas fa-chair"></i> Add Table';
  document.getElementById("table-item-modal").style.display = "flex";
}

function closeTableItemModal() {
  document.getElementById("table-item-modal").style.display = "none";
}

// Edit table
function editTable(tableId) {
  const table = restaurantTables.find((t) => t.id === tableId);
  if (!table) return;

  updateSectionDropdowns(table.section_id);

  document.getElementById("table-id").value = table.id;
  document.getElementById("table-number").value = table.table_number;
  document.getElementById("table-capacity").value = table.capacity;
  document.getElementById("table-status").value = table.status;
  document.getElementById("table-notes").value = table.notes || "";
  document.getElementById("table-display-order").value =
    table.display_order || 0;
  document.getElementById("table-modal-title").innerHTML =
    '<i class="fas fa-edit"></i> Edit Table';

  // IMPORTANT: Don't close the parent modal, just open table modal on top
  document.getElementById("table-item-modal").style.display = "flex";
}

// Save table
async function saveTable() {
  const id = document.getElementById("table-id").value;
  const sectionId = document.getElementById("table-section").value;
  const tableNumber = document.getElementById("table-number").value.trim();
  const capacity =
    parseInt(document.getElementById("table-capacity").value) || 4;
  const status = document.getElementById("table-status").value;
  const notes = document.getElementById("table-notes").value;
  const displayOrder =
    parseInt(document.getElementById("table-display-order").value) || 0;

  if (!sectionId) {
    showNotification("Please select a section", "error");
    return;
  }

  if (!tableNumber) {
    showNotification("Table number is required", "error");
    return;
  }

  const url = id ? `/api/restaurant-tables/${id}` : "/api/restaurant-tables";
  const method = id ? "PUT" : "POST";

  try {
    const response = await fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        section_id: sectionId,
        table_number: tableNumber,
        capacity,
        status,
        notes,
        display_order: displayOrder,
      }),
    });

    const data = await response.json();

    if (data.success) {
      closeTableItemModal();
      loadTables();
      showNotification(id ? "Table updated" : "Table added", "success");
    } else {
      showNotification(data.error || "Failed to save table", "error");
    }
  } catch (error) {
    console.error("Error saving table:", error);
    showNotification("Error saving table", "error");
  }
}

// Delete table
async function deleteTable(tableId) {
  const table = restaurantTables.find((t) => t.id === tableId);
  if (!table) return;

  if (table.status === "occupied") {
    showNotification(
      "Cannot delete an occupied table. Free the table first.",
      "warning",
    );
    return;
  }

  if (!confirm(`Delete Table ${table.table_number}?`)) {
    return;
  }

  try {
    const response = await fetch(`/api/restaurant-tables/${tableId}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      loadTables();
      showNotification("Table deleted", "success");
    } else {
      showNotification(data.error || "Failed to delete table", "error");
    }
  } catch (error) {
    console.error("Error deleting table:", error);
    showNotification("Error deleting table", "error");
  }
}

// Update section dropdowns in forms
function updateSectionDropdowns(selectedId = null) {
  const selects = ["table-section", "table-filter-section"];

  selects.forEach((selectId) => {
    const select = document.getElementById(selectId);
    if (!select) return;

    if (!tableSections || tableSections.length === 0) {
      select.innerHTML = '<option value="">No sections available</option>';
      return;
    }

    let options =
      selectId === "table-filter-section"
        ? '<option value="all">All Sections</option>'
        : '<option value="">-- Select Section --</option>';

    tableSections.forEach((section) => {
      const selected = selectedId == section.id ? "selected" : "";
      options += `<option value="${section.id}" ${selected}>${escapeHtml(section.name)}</option>`;
    });

    select.innerHTML = options;
  });
}

// Update table dropdown for POS
function updateTableDropdowns() {
  const sectionSelect = document.getElementById("table-section-select");
  if (!sectionSelect) return;

  if (!tableSections || tableSections.length === 0) {
    sectionSelect.innerHTML = '<option value="">No sections available</option>';
    return;
  }

  let options = '<option value="">-- Select Section --</option>';
  tableSections.forEach((section) => {
    options += `<option value="${section.id}" data-color="${section.color}" style="background-color: ${section.color}20; border-left: 4px solid ${section.color};">
                  <span style="display: inline-block; width: 12px; height: 12px; background-color: ${section.color}; border-radius: 2px; margin-right: 8px;"></span>
                  ${escapeHtml(section.name)}
                </option>`;
  });

  sectionSelect.innerHTML = options;
}

// Load tables by selected section for POS
function loadTablesBySection() {
  const sectionSelect = document.getElementById("table-section-select");
  const tableSelect = document.getElementById("table-select");
  const sectionId = sectionSelect.value;

  if (!sectionId) {
    tableSelect.innerHTML = '<option value="">-- Select Table --</option>';
    return;
  }

  // Get the selected section's color
  const selectedOption = sectionSelect.options[sectionSelect.selectedIndex];
  const sectionColor = selectedOption?.getAttribute("data-color") || "var(--color-primary)";

  const filteredTables = restaurantTables.filter(
    (t) => t.section_id == sectionId,
  );

  if (filteredTables.length === 0) {
    tableSelect.innerHTML =
      '<option value="">No tables in this section</option>';
    return;
  }

  let options = '<option value="">-- Select Table --</option>';
  filteredTables.forEach((table) => {
    // Get status-based background color
    let statusColor = "";
    let statusIcon = "";

    switch (table.status) {
      case "occupied":
        statusColor = "var(--color-danger-soft)";
        statusIcon =
          '<i class="fas fa-circle" style="color: var(--color-danger); font-size: 10px;"></i>';
        break;
      case "reserved":
        statusColor = "var(--color-warning-soft)";
        statusIcon =
          '<i class="fas fa-circle" style="color: var(--color-warning); font-size: 10px;"></i>';
        break;
      case "cleaning":
        statusColor = "var(--color-primary-soft)";
        statusIcon =
          '<i class="fas fa-broom" style="color: var(--color-primary); font-size: 12px;"></i>';
        break;
      default: // available
        statusColor = sectionColor;
        statusIcon =
          '<i class="fas fa-circle" style="color: var(--color-success); font-size: 10px;"></i>';
        break;
    }

    // Add style attribute to the option with the appropriate color
    options += `<option value="${table.id}" 
                       data-status="${table.status}" 
                       data-number="${table.table_number}" 
                       data-capacity="${table.capacity}"
                       style="background-color: ${statusColor}; padding: 8px; border-radius: 4px;">
            ${statusIcon} Table ${escapeHtml(table.table_number)} (${table.capacity} seats) - ${table.status}
        </option>`;
  });

  tableSelect.innerHTML = options;
  hideTableStatusIndicator();
}

// Handle table selection in POS
function onTableSelect() {
  const tableSelect = document.getElementById("table-select");
  const selectedOption = tableSelect.options[tableSelect.selectedIndex];
  const tableStatus = selectedOption?.getAttribute("data-status");
  const tableNumber = selectedOption?.getAttribute("data-number");

  const indicator = document.getElementById("table-status-indicator");
  const statusText = document.getElementById("table-status-text");

  if (tableStatus === "occupied") {
    indicator.style.display = "block";
    indicator.className = "table-status-indicator danger";
    statusText.innerHTML = `<strong>⚠️ Table ${escapeHtml(tableNumber)} is currently OCCUPIED!</strong> Please select a different table or free the current table first.`;
    document.getElementById("checkout-btn").disabled = true;
  } else if (tableStatus === "reserved") {
    indicator.style.display = "block";
    indicator.className = "table-status-indicator warning";
    statusText.innerHTML = `<strong>📅 Table ${escapeHtml(tableNumber)} is RESERVED.</strong> You can still seat customers, but be aware of the reservation.`;
    document.getElementById("checkout-btn").disabled = false;
  } else if (tableStatus === "cleaning") {
    indicator.style.display = "block";
    indicator.className = "table-status-indicator warning";
    statusText.innerHTML = `<strong>🧹 Table ${escapeHtml(tableNumber)} is being CLEANED.</strong> Please wait a moment.`;
    document.getElementById("checkout-btn").disabled = true;
  } else {
    hideTableStatusIndicator();
  }
}

function hideTableStatusIndicator() {
  const indicator = document.getElementById("table-status-indicator");
  if (indicator) {
    indicator.style.display = "none";
    document.getElementById("checkout-btn").disabled = false;
  }
}

// Update table status when order is completed
async function markTableAsOccupied(tableId, orderId) {
  try {
    const response = await fetch("/api/restaurant-tables/status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        table_id: parseInt(tableId),
        status: "occupied",
        order_id: orderId,
      }),
    });

    const data = await response.json();
    if (data.success) {
      // Update local restaurantTables array
      const tableIndex = restaurantTables.findIndex((t) => t.id == tableId);
      if (tableIndex !== -1) {
        restaurantTables[tableIndex].status = "occupied";
        restaurantTables[tableIndex].occupied_at = new Date().toISOString();
        restaurantTables[tableIndex].occupied_by = currentUser?.name;
        restaurantTables[tableIndex].current_order_id = orderId;
      }

      // Refresh all UI components
      await loadTables();
      updateActiveTablesCount();
      renderTablesOverview();

      // Force refresh the POS dropdown if it's open
      const posTab = document.getElementById("pos-tab");
      if (posTab && posTab.classList.contains("active")) {
        const sectionSelect = document.getElementById("table-section-select");
        if (sectionSelect && sectionSelect.value) {
          loadTablesBySection();
        }
      }

      console.log(
        `✅ Table ${tableId} marked as occupied with order ${orderId}`,
      );
    } else {
      console.error("Failed to mark table as occupied:", data.error);
    }
  } catch (error) {
    console.error("Error marking table as occupied:", error);
  }
}

// Free a table (mark as available)
async function freeTable(tableId) {
  if (!confirm("Mark this table as available?")) return;

  try {
    const response = await fetch("/api/restaurant-tables/status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        table_id: parseInt(tableId),
        status: "available",
      }),
    });

    const data = await response.json();
    if (data.success) {
      // Update local array
      const tableIndex = restaurantTables.findIndex((t) => t.id == tableId);
      if (tableIndex !== -1) {
        restaurantTables[tableIndex].status = "available";
        restaurantTables[tableIndex].occupied_at = null;
        restaurantTables[tableIndex].occupied_by = null;
        restaurantTables[tableIndex].current_order_id = null;
      }

      loadTables();
      updateActiveTablesCount();
      renderTablesOverview();
      showNotification("Table marked as available", "success");
    } else {
      showNotification(data.error || "Failed to free table", "error");
    }
  } catch (error) {
    console.error("Error freeing table:", error);
    showNotification(
      "Error freeing table: " + (error.message || "Unknown error"),
      "error",
    );
  }
}

// Update active tables count in dashboard
function updateActiveTablesCount() {
  const occupiedTables = restaurantTables.filter(
    (t) => t.status === "occupied",
  ).length;
  const totalTables = restaurantTables.length;

  const activeTablesEl = document.getElementById("active-tables");
  if (activeTablesEl) {
    activeTablesEl.textContent = `${occupiedTables}/${totalTables}`;
  }

  const kitchenBadge = document.getElementById("kitchen-badge");
  if (kitchenBadge && occupiedTables > 0) {
    // Optionally show something
  }
}

// Render tables overview on dashboard
function renderTablesOverview() {
  const container = document.getElementById("tables-overview-container");
  if (!container) {
    console.warn("Tables overview container not found");
    return;
  }

  // Performance optimization: Only render if we're on overview tab
  const isOverviewActive = document
    .getElementById("overview-tab")
    ?.classList.contains("active");
  if (!isOverviewActive) {
    console.log(
      "Not on overview tab, skipping tables overview render to save resources",
    );
    // Store a flag that we need to render when tab becomes active
    window.needsTablesRender = true;
    // Clear any previous timeout
    if (window._tablesRenderTimeout) {
      clearTimeout(window._tablesRenderTimeout);
    }
    // FIX: Set a timeout to check again after 2 seconds in case tab switch didn't trigger
    window._tablesRenderTimeout = setTimeout(() => {
      if (window.needsTablesRender) {
        console.log("Tables render still pending, checking tab status...");
        const isOverviewActiveNow = document
          .getElementById("overview-tab")
          ?.classList.contains("active");
        if (isOverviewActiveNow) {
          renderTablesOverview();
        }
      }
    }, 2000);
    return;
  }

  // Clear the flag since we're rendering now
  window.needsTablesRender = false;
  if (window._tablesRenderTimeout) {
    clearTimeout(window._tablesRenderTimeout);
    window._tablesRenderTimeout = null;
  }

  if (!restaurantTables || restaurantTables.length === 0) {
    container.innerHTML = `
      <div class="alert alert-info" style="text-align: center; padding: 20px;">
        <i class="fas fa-chair" style="font-size: 32px; margin-bottom: 10px; display: block; opacity: 0.5;"></i>
        <p>No tables configured. Go to Settings > Table Management to add tables.</p>
      </div>
    `;
    return;
  }

  let html = '<div class="tables-overview-grid">';

  // Group tables by section for better organization
  const sections = {};
  restaurantTables.forEach((table) => {
    if (!sections[table.section_id]) {
      sections[table.section_id] = {
        name: table.section_name || "Unnamed Section",
        color: table.section_color || "var(--color-primary)",
        tables: [],
        display_order: table.section_order || 0,
      };
    }
    sections[table.section_id].tables.push(table);
  });

  // Sort sections by display order
  const sortedSections = Object.entries(sections).sort((a, b) => {
    const orderA = a[1].display_order || 0;
    const orderB = b[1].display_order || 0;
    return orderA - orderB;
  });

  // Render each section
  for (const [sectionId, section] of sortedSections) {
    // Sort tables within section by display order, then table number
    const sortedTables = [...section.tables].sort((a, b) => {
      const orderA = a.display_order || 0;
      const orderB = b.display_order || 0;
      if (orderA !== orderB) return orderA - orderB;
      return (a.table_number || 0) - (b.table_number || 0);
    });

    html += `
      <div class="overview-section" style="margin-bottom: 20px;">
        <div class="overview-section-header" style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px; padding-bottom: 5px; border-bottom: 2px solid ${section.color};">
          <span style="display: inline-block; width: 12px; height: 12px; background: ${section.color}; border-radius: 3px;"></span>
          <strong style="color: ${section.color};">${escapeHtml(section.name)}</strong>
          <span style="font-size: 12px; color: var(--color-muted);">(${sortedTables.length} tables)</span>
        </div>
        <div class="tables-overview-grid-inner" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 12px;">
    `;

    for (const table of sortedTables) {
      // Determine status class and styling
      const statusClass = table.status;
      const statusText =
        table.status.charAt(0).toUpperCase() + table.status.slice(1);

      // Set background color based on status
      let bgColor = "var(--color-success-soft)"; // default available
      let borderColor = section.color;

      switch (table.status) {
        case "occupied":
          bgColor = "var(--color-danger-soft)";
          borderColor = "var(--color-danger)";
          break;
        case "reserved":
          bgColor = "var(--color-warning-soft)";
          borderColor = "var(--color-warning)";
          break;
        case "cleaning":
          bgColor = "var(--color-primary-soft)";
          borderColor = "var(--color-primary)";
          break;
        default: // available
          bgColor = "var(--color-success-soft)";
          borderColor = "var(--color-success)";
          break;
      }

      // Status icon
      let statusIcon = "";
      switch (table.status) {
        case "occupied":
          statusIcon =
            '<i class="fas fa-circle" style="color: var(--color-danger); font-size: 10px;"></i>';
          break;
        case "reserved":
          statusIcon =
            '<i class="fas fa-circle" style="color: var(--color-warning); font-size: 10px;"></i>';
          break;
        case "cleaning":
          statusIcon =
            '<i class="fas fa-broom" style="color: var(--color-primary); font-size: 12px;"></i>';
          break;
        default:
          statusIcon =
            '<i class="fas fa-circle" style="color: var(--color-success); font-size: 10px;"></i>';
          break;
      }

      html += `
        <div class="table-card-small ${statusClass}" 
             onclick="showTableDetails(${table.id})" 
             style="cursor: pointer; background: ${bgColor}; border: 2px solid ${borderColor}; border-radius: 10px; padding: 12px 8px; text-align: center; transition: all 0.2s ease;">
          <div class="table-number-small" style="font-size: 20px; font-weight: bold; color: var(--color-text-strong);">${escapeHtml(table.table_number)}</div>
          <div class="table-capacity-small" style="font-size: 11px; color: var(--color-muted); margin-top: 5px;">
            <i class="fas fa-users"></i> ${table.capacity}
          </div>
          <div class="table-status-small" style="font-size: 10px; margin-top: 8px; font-weight: 500;">
            ${statusIcon} ${statusText}
          </div>
        </div>
      `;
    }

    html += `
        </div>
      </div>
    `;
  }

  html += "</div>";
  container.innerHTML = safeHtml(html);

  // Add hover effects and click handlers via event delegation
  const tableCards = container.querySelectorAll(".table-card-small");
  tableCards.forEach((card) => {
    card.addEventListener("mouseenter", function () {
      this.style.transform = "translateY(-3px)";
      this.style.boxShadow = "0 5px 15px rgba(0,0,0,0.15)";
    });
    card.addEventListener("mouseleave", function () {
      this.style.transform = "translateY(0)";
      this.style.boxShadow = "none";
    });
  });

  console.log(
    `✅ Tables overview rendered: ${restaurantTables.length} tables in ${Object.keys(sections).length} sections`,
  );
}

// Helper function to render tables only when needed
function renderTablesOverviewIfNeeded() {
  if (window.needsTablesRender) {
    console.log("🔄 Rendering pending tables overview");
    renderTablesOverview();
  }
}

// Show table details modal
function showTableDetails(tableId) {
  const table = restaurantTables.find((t) => t.id === tableId);
  if (!table) return;

  const statusClass = `status-${table.status}`;
  const statusText =
    table.status.charAt(0).toUpperCase() + table.status.slice(1);

  let modalHtml = `
        <div id="table-details-modal" class="modal" style="display: flex;">
            <div class="modal-content" style="max-width: 400px;">
                <div class="modal-header modal-header-blue">
                    <h3><i class="fas fa-chair"></i> Table ${escapeHtml(table.table_number)}</h3>
                    <button class="close" onclick="closeTableDetailsModal()">&times;</button>
                </div>
                <div class="modal-body">
                    <div style="text-align: center; margin-bottom: 20px;">
                        <span class="table-status ${statusClass}" style="font-size: 14px; padding: 4px 12px;">${statusText}</span>
                    </div>
                    <div class="info-row" style="margin-bottom: 10px;">
                        <strong><i class="fas fa-layer-group"></i> Section:</strong> ${escapeHtml(table.section_name)}
                    </div>
                    <div class="info-row" style="margin-bottom: 10px;">
                        <strong><i class="fas fa-users"></i> Capacity:</strong> ${table.capacity} seats
                    </div>
                    ${table.notes ? `<div class="info-row" style="margin-bottom: 10px;"><strong><i class="fas fa-sticky-note"></i> Notes:</strong> ${escapeHtml(table.notes)}</div>` : ""}
                    ${table.occupied_at ? `<div class="info-row" style="margin-bottom: 10px;"><strong><i class="fas fa-clock"></i> Occupied since:</strong> ${new Date(table.occupied_at).toLocaleString()}</div>` : ""}
                    ${table.occupied_by ? `<div class="info-row" style="margin-bottom: 10px;"><strong><i class="fas fa-user"></i> Server:</strong> ${escapeHtml(table.occupied_by)}</div>` : ""}
                </div>
                <div class="modal-footer">
                    ${table.status === "occupied" ? `<button class="btn btn-success" onclick="freeTable(${table.id}); closeTableDetailsModal();"><i class="fas fa-check"></i> Mark Available</button>` : ""}
                    <button class="btn btn-secondary" onclick="closeTableDetailsModal()">Close</button>
                </div>
            </div>
        </div>
    `;

  // Remove existing modal if present
  const existingModal = document.getElementById("table-details-modal");
  if (existingModal) existingModal.remove();

  document.body.insertAdjacentHTML("beforeend", modalHtml);
}

function closeTableDetailsModal() {
  const modal = document.getElementById("table-details-modal");
  if (modal) modal.remove();
}

// Add Table Management button to Settings
function addTableManagementButton() {
  const settingsGrid = document.querySelector(".settings-grid");
  if (!settingsGrid) return;

  // Check if already added
  if (document.querySelector(".table-management-card")) return;

  const tableCard = document.createElement("div");
  tableCard.className = "settings-card table-management-card";
  tableCard.innerHTML = `
        <div class="settings-card-header">
            <i class="fas fa-chair"></i>
            <h3>Table Management</h3>
        </div>
        <div class="settings-card-body">
            <p>Manage restaurant tables, sections, and seating arrangements.</p>
            <button class="btn btn-primary" onclick="openTableManagement()">
                <i class="fas fa-chair"></i> Manage Tables
            </button>
        </div>
    `;

  settingsGrid.appendChild(tableCard);
}

// Call initialization
document.addEventListener("DOMContentLoaded", function () {
  setTimeout(() => {
    addTableManagementButton();
    if (currentUser && currentBranch) {
      loadTables();
    }
  }, 1000);
});

// Override clearCart to optionally free table
const originalClearCart = window.clearCart;
window.clearCart = function () {
  originalClearCart();
  hideTableStatusIndicator();
};

// Free current table (mark as available)
async function freeCurrentTable() {
  const tableSelect = document.getElementById("table-select");
  const selectedTableId = tableSelect?.value;

  if (!selectedTableId) {
    showNotification("No table selected", "warning");
    return;
  }

  const selectedOption = tableSelect.options[tableSelect.selectedIndex];
  const tableNumber =
    selectedOption?.getAttribute("data-number") || selectedTableId;

  if (
    !confirm(
      `Mark Table ${tableNumber} as available? This will free the table for new customers.`,
    )
  ) {
    return;
  }

  try {
    // FIXED: Use proper number conversion
    const response = await fetch("/api/restaurant-tables/status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        table_id: Number(selectedTableId),
        status: "available",
      }),
    });

    const data = await response.json();

    if (data.success) {
      // Update local array
      const tableIndex = restaurantTables.findIndex(
        (t) => t.id == selectedTableId,
      );
      if (tableIndex !== -1) {
        restaurantTables[tableIndex].status = "available";
        restaurantTables[tableIndex].occupied_at = null;
        restaurantTables[tableIndex].occupied_by = null;
        restaurantTables[tableIndex].current_order_id = null;
      }

      // Refresh UI
      await loadTables();
      updateActiveTablesCount();
      renderTablesOverview();

      // Refresh POS dropdown
      const sectionSelect = document.getElementById("table-section-select");
      if (sectionSelect && sectionSelect.value) {
        loadTablesBySection();
      }

      // Hide the free table button
      const freeBtn = document.getElementById("free-table-btn");
      if (freeBtn) freeBtn.style.display = "none";
      hideTableStatusIndicator();

      showNotification(`Table ${tableNumber} is now available`, "success");
    } else {
      showNotification(data.error || "Failed to free table", "error");
    }
  } catch (error) {
    console.error("Error freeing table:", error);
    showNotification(
      "Error freeing table: " + (error.message || "Unknown error"),
      "error",
    );
  }
}

// Update the onTableSelect function to show/hide the free button
const originalOnTableSelect = window.onTableSelect;
window.onTableSelect = function () {
  originalOnTableSelect();

  const tableSelect = document.getElementById("table-select");
  const freeBtn = document.getElementById("free-table-btn");
  const selectedOption = tableSelect?.options[tableSelect.selectedIndex];
  const tableStatus = selectedOption?.getAttribute("data-status");

  if (freeBtn) {
    freeBtn.style.display = tableStatus === "occupied" ? "block" : "none";
  }
};

// Show occupied tables modal
async function showOccupiedTablesModal() {
  // Refresh tables first
  await loadTables();

  const occupiedTables = restaurantTables.filter(
    (t) => t.status === "occupied",
  );

  if (occupiedTables.length === 0) {
    showNotification("No occupied tables at the moment", "info");
    return;
  }

  const modal = document.getElementById("occupied-tables-modal");
  const listContainer = document.getElementById("occupied-tables-list");
  const freeAllBtn = document.getElementById("free-all-btn");

  if (!modal || !listContainer) {
    console.error("Modal elements not found");
    return;
  }

  // Build the list HTML
  let html = '<div style="display: flex; flex-direction: column; gap: 12px;">';

  occupiedTables.forEach((table) => {
    // Find section color
    const section = tableSections.find((s) => s.id === table.section_id);
    const sectionColor = section?.color || "var(--color-primary)";

    // Format occupied time
    let occupiedTime = "Unknown";
    if (table.occupied_at) {
      const occupiedDate = new Date(table.occupied_at);
      const now = new Date();
      const diffMinutes = Math.floor((now - occupiedDate) / 60000);
      if (diffMinutes < 60) {
        occupiedTime = `${diffMinutes} minutes ago`;
      } else {
        const diffHours = Math.floor(diffMinutes / 60);
        occupiedTime = `${diffHours} hour${diffHours > 1 ? "s" : ""} ago`;
      }
    }

    html += `
            <div class="occupied-table-card" style="display: flex; justify-content: space-between; align-items: center; padding: 15px; background: var(--color-surface); border-left: 5px solid ${sectionColor}; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                <div>
                    <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 5px;">
                        <span style="font-size: 20px; font-weight: bold; color: var(--color-danger);">🔴</span>
                        <span style="font-size: 18px; font-weight: bold;">Table ${escapeHtml(table.table_number)}</span>
                        <span style="font-size: 12px; background: ${sectionColor}20; color: ${sectionColor}; padding: 2px 8px; border-radius: 12px;">${escapeHtml(section?.name || "No Section")}</span>
                    </div>
                    <div style="font-size: 13px; color: var(--color-muted);">
                        <i class="fas fa-users"></i> ${table.capacity} seats
                        ${occupiedTime !== "Unknown" ? ` | <i class="fas fa-clock"></i> Occupied: ${occupiedTime}` : ""}
                        ${table.occupied_by ? ` | <i class="fas fa-user"></i> Server: ${escapeHtml(table.occupied_by)}` : ""}
                        ${table.current_order_id ? ` | <i class="fas fa-receipt"></i> Order #${table.current_order_id}` : ""}
                    </div>
                </div>
                <button class="btn btn-success btn-sm" onclick="freeSingleTable(${table.id}, '${escapeHtml(table.table_number)}')" style="padding: 8px 16px;">
                    <i class="fas fa-check-circle"></i> Free Table
                </button>
            </div>
        `;
  });

  html += "</div>";
  listContainer.innerHTML = html;

  // Show "Free All" button only if there are multiple occupied tables
  freeAllBtn.style.display = occupiedTables.length > 1 ? "inline-flex" : "none";

  modal.style.display = "flex";
}

// Close occupied tables modal
function closeOccupiedTablesModal() {
  const modal = document.getElementById("occupied-tables-modal");
  if (modal) {
    modal.style.display = "none";
  }
}

// Free a single table (from the modal)
window.freeSingleTable = async function (tableId, tableNumber) {
  if (
    !confirm(
      `Free Table ${tableNumber}? This will mark it as available for new customers.`,
    )
  ) {
    return;
  }

  // Show loading state on the button
  const buttons = document.querySelectorAll(
    `button[onclick*="freeSingleTable(${tableId},"]`,
  );
  let targetButton = null;
  let originalText = "";

  if (buttons.length > 0) {
    targetButton = buttons[0];
    originalText = targetButton.innerHTML;
    targetButton.innerHTML =
      '<i class="fas fa-spinner fa-spin"></i> Freeing...';
    targetButton.disabled = true;
  }

  try {
    const response = await fetch("/api/restaurant-tables/status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        table_id: Number(tableId),
        status: "available",
      }),
    });

    const data = await response.json();

    if (data.success) {
      // Update local array
      const tableIndex = restaurantTables.findIndex((t) => t.id == tableId);
      if (tableIndex !== -1) {
        restaurantTables[tableIndex].status = "available";
        restaurantTables[tableIndex].occupied_at = null;
        restaurantTables[tableIndex].occupied_by = null;
        restaurantTables[tableIndex].current_order_id = null;
      }

      // Refresh all UI components
      await loadTables();
      updateActiveTablesCount();
      renderTablesOverview();

      // Refresh POS dropdown if a section is selected
      const sectionSelect = document.getElementById("table-section-select");
      if (sectionSelect && sectionSelect.value) {
        loadTablesBySection();
      }

      // Update the occupied count badge
      updateOccupiedCountBadge();

      // Refresh the modal (remove this table from the list)
      const modal = document.getElementById("occupied-tables-modal");
      if (modal && modal.style.display === "flex") {
        await showOccupiedTablesModal();
      }

      showNotification(`Table ${tableNumber} is now available`, "success");
    } else {
      showNotification(data.error || "Failed to free table", "error");
    }
  } catch (error) {
    console.error("Error freeing table:", error);
    showNotification(
      "Error freeing table: " + (error.message || "Unknown error"),
      "error",
    );
  } finally {
    if (targetButton) {
      targetButton.innerHTML = originalText;
      targetButton.disabled = false;
    }
  }
};

// Free all occupied tables at once
async function freeAllOccupiedTables() {
  const occupiedTables = restaurantTables.filter(
    (t) => t.status === "occupied",
  );

  if (occupiedTables.length === 0) {
    showNotification("No occupied tables to free", "info");
    return;
  }

  if (
    !confirm(
      `Free ALL ${occupiedTables.length} occupied tables? This will mark them all as available.`,
    )
  ) {
    return;
  }

  const freeAllBtn = document.getElementById("free-all-btn");
  const originalText = freeAllBtn?.innerHTML || "";
  if (freeAllBtn) {
    freeAllBtn.innerHTML =
      '<i class="fas fa-spinner fa-spin"></i> Freeing all...';
    freeAllBtn.disabled = true;
  }

  let successCount = 0;
  let failCount = 0;

  for (const table of occupiedTables) {
    try {
      // FIXED: Use proper number conversion
      const response = await fetch("/api/restaurant-tables/status", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          table_id: Number(table.id),
          status: "available",
        }),
      });

      const data = await response.json();

      if (data.success) {
        successCount++;
        const tableIndex = restaurantTables.findIndex((t) => t.id === table.id);
        if (tableIndex !== -1) {
          restaurantTables[tableIndex].status = "available";
          restaurantTables[tableIndex].occupied_at = null;
          restaurantTables[tableIndex].occupied_by = null;
          restaurantTables[tableIndex].current_order_id = null;
        }
      } else {
        failCount++;
        console.error(
          `Failed to free table ${table.table_number}:`,
          data.error,
        );
      }
    } catch (error) {
      console.error(`Error freeing table ${table.table_number}:`, error);
      failCount++;
    }
  }

  // Refresh all UI components
  await loadTables();
  updateActiveTablesCount();
  renderTablesOverview();

  // Refresh POS dropdown
  const sectionSelect = document.getElementById("table-section-select");
  if (sectionSelect && sectionSelect.value) {
    loadTablesBySection();
  }

  // Update the occupied count badge
  updateOccupiedCountBadge();

  // Close modal and show result
  closeOccupiedTablesModal();

  if (successCount > 0) {
    showNotification(
      `✅ Freed ${successCount} table${successCount > 1 ? "s" : ""}`,
      "success",
    );
  }
  if (failCount > 0) {
    showNotification(
      `⚠️ Failed to free ${failCount} table${failCount > 1 ? "s" : ""}`,
      "warning",
    );
  }

  if (freeAllBtn) {
    freeAllBtn.innerHTML = originalText;
    freeAllBtn.disabled = false;
  }
}

// Update the occupied count badge on the button
function updateOccupiedCountBadge() {
  const occupiedTables = restaurantTables.filter(
    (t) => t.status === "occupied",
  );
  const countSpan = document.getElementById("occupied-count");
  const manageBtn = document.getElementById("manage-occupied-tables-btn");

  if (countSpan) {
    countSpan.textContent = occupiedTables.length;
  }

  if (manageBtn) {
    if (occupiedTables.length > 0) {
      manageBtn.style.background = "var(--color-danger)";
      manageBtn.style.borderColor = "var(--color-danger)";
      manageBtn.style.color = "white";
    } else {
      manageBtn.style.background = "";
      manageBtn.style.borderColor = "";
      manageBtn.style.color = "";
    }
  }
}

// Override loadTables to update the badge
const originalLoadTablesForBadge = window.loadTables;
window.loadTables = async function () {
  if (originalLoadTablesForBadge) {
    await originalLoadTablesForBadge();
  }
  updateOccupiedCountBadge();
};

