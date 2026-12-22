// =============================================
// IMPROVED API CALL WITH RETRY LOGIC
// =============================================

async function apiCall(url, options = {}, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      const response = await fetch(url, {
        ...options,
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...options.headers,
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const text = await response.text();
      // Check if response is HTML (API error)
      if (text.trim().startsWith("<")) {
        throw new Error(
          "Server returned HTML. Please check if Flask is running.",
        );
      }

      return JSON.parse(text);
    } catch (error) {
      console.error(
        `API call failed (attempt ${i + 1}/${retries + 1}):`,
        error,
      );
      if (i === retries) {
        throw error;
      }
      // Wait before retrying (exponential backoff)
      await new Promise((resolve) =>
        setTimeout(resolve, Math.pow(2, i) * 1000),
      );
    }
  }
}

// =============================================
// DATABASE-FIRST OPERATIONS
// =============================================

async function saveMenuItemToDatabase(item) {
  try {
    const response = await fetch("/api/menu-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: item.name,
        price: item.price,
        category: item.category,
      }),
    });

    const data = await response.json();

    if (data.success) {
      console.log(`Menu item saved to database: ${item.name}`);

      // Refresh menu items from database to update cache
      await loadMenuItems();

      return { success: true, id: data.id };
    } else {
      throw new Error(data.error || "Database save failed");
    }
  } catch (error) {
    console.error("Database save failed:", error);
    // Fallback to localStorage only
    saveToLocalStorageOnly("menuItems", item);
    showNotification(
      "Saved locally only. Will sync when database is available.",
      "warning",
    );
    return { success: false, error: error.message };
  }
}

async function saveInventoryItemToDatabase(item) {
  try {
    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: item.name,
        unit: item.unit,
        reorder: item.reorder,
        cost: item.cost,
      }),
    });

    const data = await response.json();

    if (data.success) {
      console.log(`Inventory item saved to database: ${item.name}`);
      await loadInventory(); // Refresh inventory
      return { success: true, id: data.id };
    } else {
      throw new Error(data.error || "Database save failed");
    }
  } catch (error) {
    console.error("Database save failed:", error);
    saveToLocalStorageOnly("inventoryItems", item);
    showNotification(
      "Saved locally only. Will sync when database is available.",
      "warning",
    );
    return { success: false, error: error.message };
  }
}

async function saveCustomerToDatabase(customer) {
  try {
    const response = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(customer),
    });

    const data = await response.json();

    if (data.success) {
      console.log(`Customer saved to database: ${customer.name}`);
      await loadCustomers(); // Refresh customers
      return { success: true, id: data.id };
    } else {
      throw new Error(data.error || "Database save failed");
    }
  } catch (error) {
    console.error("Database save failed:", error);
    saveToLocalStorageOnly("customers", customer);
    showNotification(
      "Saved locally only. Will sync when database is available.",
      "warning",
    );
    return { success: false, error: error.message };
  }
}

function saveToLocalStorageOnly(storageKey, item) {
  // Fallback: save to localStorage only
  let items = JSON.parse(localStorage.getItem(storageKey) || "[]");
  item.id = item.id || Date.now();
  items.push(item);
  localStorage.setItem(storageKey, JSON.stringify(items));

  // Queue for sync when database is available
  queueForSync(storageKey, item);
}

function queueForSync(table, item) {
  let syncQueue = JSON.parse(localStorage.getItem("syncQueue") || "[]");
  syncQueue.push({
    id: Date.now(),
    table: table,
    action: "create",
    data: item,
    timestamp: new Date().toISOString(),
  });
  localStorage.setItem("syncQueue", JSON.stringify(syncQueue));

  // Try to sync immediately
  setTimeout(() => processSyncQueue(), 1000);
}

// Update sync status indicator
function updateSyncStatus() {
  const syncStatus = document.getElementById("sync-status");
  const syncCountSpan = document.getElementById("sync-count");

  if (!syncStatus) return;

  // Make sure pendingSyncQueue exists
  const queueSize = window.pendingSyncQueue
    ? window.pendingSyncQueue.length
    : 0;

  console.log("Updating sync status - Queue size:", queueSize);

  if (queueSize > 0) {
    syncCountSpan.textContent = queueSize;
    syncStatus.style.display = "flex";

    if (navigator.onLine) {
      syncStatus.style.background = "var(--color-success-soft)";
      syncStatus.style.color = "var(--color-success)";
      syncStatus.querySelector("i").classList.add("fa-spin");
    } else {
      syncStatus.style.background = "var(--color-warning-soft)";
      syncStatus.style.color = "var(--color-warning)";
      syncStatus.querySelector("i").classList.remove("fa-spin");
    }
  } else {
    syncStatus.style.display = "none";
    // Also clear the sync queue from localStorage if it's empty
    if (
      localStorage.getItem("pendingSyncQueue") === "[]" ||
      JSON.parse(localStorage.getItem("pendingSyncQueue") || "[]").length === 0
    ) {
      localStorage.removeItem("pendingSyncQueue");
    }
  }
}

// Force clear and sync
async function forceClearAndSync() {
  console.log("Force clearing sync queue...");

  // Show loading
  showNotification("Force syncing...", "info");

  // Try to process pending items
  if (pendingSyncQueue && pendingSyncQueue.length > 0) {
    console.log("Processing", pendingSyncQueue.length, "items");
    await processSyncQueue();
  }

  // Check if still stuck
  setTimeout(() => {
    if (pendingSyncQueue && pendingSyncQueue.length > 0) {
      console.log("Some items still stuck, offering to clear...");

      const shouldClear = confirm(
        `${pendingSyncQueue.length} items failed to sync after multiple attempts.\n\n` +
          `This can happen if items were already deleted from the server.\n\n` +
          `Do you want to clear these stuck items from the queue?`,
      );

      if (shouldClear) {
        // Clear the stuck items
        pendingSyncQueue = [];
        localStorage.removeItem("pendingSyncQueue");
        updateSyncStatus();
        showNotification("Sync queue cleared!", "success");
      }
    } else {
      updateSyncStatus();
      showNotification("Sync completed!", "success");
    }
  }, 3000);
}

// Add this to window for console access
window.forceClearAndSync = forceClearAndSync;

async function processSyncQueue() {
  if (pendingSyncQueue.length === 0) return;

  if (!navigator.onLine) {
    console.log("Offline - cannot sync now");
    updateSyncStatus();
    return;
  }

  console.log(`Processing sync queue: ${pendingSyncQueue.length} items`);

  const queueToProcess = [...pendingSyncQueue];
  let processedCount = 0;
  let failedCount = 0;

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
          } else if (item.action === "create") {
            const res = await fetch("/api/menu-items", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify(item.data),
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
          } else if (item.action === "create") {
            const res = await fetch("/api/inventory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify(item.data),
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
          } else if (item.action === "create") {
            const res = await fetch("/api/customers", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify(item.data),
            });
            const data = await res.json();
            success = data.success;
          }
          break;

        case "order":
          if (item.action === "create") {
            const res = await fetch("/api/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify(item.data),
            });
            const data = await res.json();
            success = data.success;
          }
          break;
      }

      if (success) {
        pendingSyncQueue = pendingSyncQueue.filter((i) => i.id !== item.id);
        processedCount++;
        console.log(`Synced: ${item.action} ${item.entityType}`);
      } else {
        item.retryCount = (item.retryCount || 0) + 1;
        if (item.retryCount >= 5) {
          console.error(
            `Failed to sync after 5 attempts: ${item.action} ${item.entityType}`,
          );
          pendingSyncQueue = pendingSyncQueue.filter((i) => i.id !== item.id);
          failedCount++;
        }
      }
    } catch (error) {
      console.error(`Error processing sync item:`, error);
      item.retryCount = (item.retryCount || 0) + 1;
      if (item.retryCount >= 5) {
        pendingSyncQueue = pendingSyncQueue.filter((i) => i.id !== item.id);
        failedCount++;
      }
    }
  }

  savePendingSyncQueue();
  updateSyncStatus();

  if (processedCount > 0) {
    showNotification(
      `Synced ${processedCount} offline changes to server`,
      "success",
    );
  }
  if (failedCount > 0) {
    showNotification(`${failedCount} items failed to sync`, "warning");
  }
}

// Override the existing add functions to use database-first approach
const originalAddMenuItem = window.addMenuItem;
window.addMenuItem = async function () {
  const name = document.getElementById("new-menu-name").value.trim();
  const price = parseFloat(document.getElementById("new-menu-price").value);
  const category = document.getElementById("new-menu-category").value;

  if (!name || isNaN(price) || price <= 0) {
    showNotification("Please enter valid item details", "error");
    return;
  }

  const newItem = { name, price, category };

  // Show loading
  const addBtn = document.querySelector("#menu-management-modal .btn-primary");
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  addBtn.disabled = true;

  const result = await saveMenuItemToDatabase(newItem);

  if (result.success) {
    // Clear form
    document.getElementById("new-menu-name").value = "";
    document.getElementById("new-menu-price").value = "";
    document.getElementById("new-menu-category").value = "Mains";

    // Reload menu
    await loadMenuItems();
    renderMenu();

    showNotification("Menu item added successfully!", "success");
  } else {
    showNotification(`Saved locally: ${result.error}`, "warning");
    // Still clear form and reload from cache
    document.getElementById("new-menu-name").value = "";
    document.getElementById("new-menu-price").value = "";

    await loadMenuItems();
    renderMenu();
  }

  addBtn.innerHTML = originalText;
  addBtn.disabled = false;
};

// Override the inventory add function
window.addInventoryItem = async function () {
  const name = document.getElementById("new-item-name").value.trim();
  const unit = document.getElementById("new-item-unit").value;
  const reorder = parseInt(document.getElementById("new-item-reorder").value);
  const cost = parseFloat(document.getElementById("new-item-cost").value);

  if (!name || isNaN(reorder) || isNaN(cost)) {
    showNotification("Please enter valid item details", "error");
    return;
  }

  const newItem = { name, unit, reorder, cost };

  const addBtn = document.querySelector("#add-inventory-modal .btn-primary");
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  addBtn.disabled = true;

  const result = await saveInventoryItemToDatabase(newItem);

  if (result.success) {
    await loadInventory();
    closeAddInventoryModal();
    showNotification("Inventory item added successfully!", "success");
  } else {
    await loadInventory(); // Load from cache
    closeAddInventoryModal();
    showNotification(`Saved locally: ${result.error}`, "warning");
  }

  addBtn.innerHTML = originalText;
  addBtn.disabled = false;
};

// Function to sync all cache to database (for recovery)
async function syncAllToDatabase() {
  console.log("Syncing all cached data to database...");
  showNotification("Syncing all data to database...", "info");

  const results = {
    menuItems: { synced: 0, failed: 0, skipped: 0 },
    inventory: { synced: 0, failed: 0, skipped: 0 },
    customers: { synced: 0, failed: 0, skipped: 0 },
    orders: { synced: 0, failed: 0, skipped: 0 },
  };

  // Sync menu items
  const menuCache = JSON.parse(localStorage.getItem("menuItems") || "[]");
  for (const item of menuCache) {
    try {
      const response = await fetch("/api/menu-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: item.name,
          price: item.price,
          category: item.category,
        }),
      });
      const data = await response.json();
      if (data.success) {
        results.menuItems.synced++;
        console.log(`Synced menu item: ${item.name}`);
      } else {
        results.menuItems.failed++;
      }
    } catch (error) {
      console.error(`Error syncing menu item ${item.name}:`, error);
      results.menuItems.failed++;
    }
  }

  // Sync inventory
  const inventoryCache = JSON.parse(
    localStorage.getItem("inventoryItems") || "[]",
  );
  for (const item of inventoryCache) {
    try {
      const response = await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: item.name,
          unit: item.unit,
          reorder: item.reorder,
          cost: item.cost,
          stock: item.stock || 0,
        }),
      });
      const data = await response.json();
      if (data.success) {
        results.inventory.synced++;
        console.log(`Synced inventory item: ${item.name}`);
      } else {
        results.inventory.failed++;
      }
    } catch (error) {
      console.error(`Error syncing inventory item ${item.name}:`, error);
      results.inventory.failed++;
    }
  }

  // Sync customers
  const customerCache = JSON.parse(localStorage.getItem("customers") || "[]");
  for (const customer of customerCache) {
    try {
      const response = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: customer.name,
          phone: customer.phone,
          email: customer.email,
          birthday: customer.birthday,
          loyaltyPoints: customer.loyaltyPoints || 0,
        }),
      });
      const data = await response.json();
      if (data.success) {
        results.customers.synced++;
        console.log(`Synced customer: ${customer.name}`);
      } else {
        results.customers.failed++;
      }
    } catch (error) {
      console.error(`Error syncing customer ${customer.name}:`, error);
      results.customers.failed++;
    }
  }

  const totalSynced =
    results.menuItems.synced +
    results.inventory.synced +
    results.customers.synced;

  if (totalSynced > 0) {
    showNotification(`Synced ${totalSynced} items to database`, "success");
  } else {
    showNotification("No new items to sync", "info");
  }

  // Reload all data
  await loadMenuItems();
  await loadInventory();
  await refreshCustomers();
  renderMenu();

  console.log("Sync results:", results);
  return results;
}

// Add sync button to settings
function addSyncButton() {
  const allCards = document.querySelectorAll(".settings-card");
  let backupCard = null;

  for (let card of allCards) {
    const header = card.querySelector(".settings-card-header h3");
    if (header && header.textContent.includes("Backup & Restore")) {
      backupCard = card;
      break;
    }
  }

  if (backupCard) {
    const body = backupCard.querySelector(".settings-card-body");
    if (body && !body.querySelector(".sync-cache-btn")) {
      // Add a separator line
      const separator = document.createElement("hr");
      separator.style.margin = "15px 0";
      body.appendChild(separator);

      // Create sync cache button
      const syncBtn = document.createElement("button");
      syncBtn.className = "btn btn-warning sync-cache-btn";
      syncBtn.style.marginTop = "10px";
      syncBtn.style.width = "100%";
      syncBtn.innerHTML =
        '<i class="fas fa-cloud-upload-alt"></i> Sync Cache to Database';
      syncBtn.onclick = syncCacheToDatabase;
      body.appendChild(syncBtn);

      // Add hint text
      const hint = document.createElement("small");
      hint.className = "input-hint";
      hint.style.display = "block";
      hint.style.marginTop = "5px";
      hint.textContent = "Sync locally cached menu items to database";
      body.appendChild(hint);
    }
  }
}

// Show sync status modal
function showSyncStatusModal() {
  const queueSize = pendingSyncQueue.length;

  let modalHtml = `
        <div id="sync-status-modal" class="modal" style="display: flex;">
            <div class="modal-content" style="max-width: 600px;">
                <div class="modal-header modal-header-blue">
                    <h3><i class="fas fa-sync-alt"></i> Sync Status</h3>
                    <button class="close" onclick="closeSyncStatusModal()">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="sync-summary" style="margin-bottom: 20px; padding: 15px; background: var(--color-surface-subtle); border-radius: 8px;">
                        <h4>Sync Queue: ${queueSize} items pending</h4>
                        ${
                          queueSize > 0
                            ? `<p>${queueSize} items waiting to be synced to the server.</p>
                             <button class="btn btn-primary" onclick="forceSyncNow()">Force Sync Now</button>`
                            : "<p>All data is synced with the server.</p>"
                        }
                    </div>
                    
                    <div class="sync-history" style="margin-top: 20px;">
                        <h4>Recent Sync History</h4>
                        <div id="sync-history-list" style="max-height: 300px; overflow-y: auto;">
                            ${renderSyncHistory()}
                        </div>
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="closeSyncStatusModal()">Close</button>
                </div>
            </div>
        </div>
    `;

  // Remove existing modal if present
  const existingModal = document.getElementById("sync-status-modal");
  if (existingModal) existingModal.remove();

  document.body.insertAdjacentHTML("beforeend", modalHtml);
}

function closeSyncStatusModal() {
  const modal = document.getElementById("sync-status-modal");
  if (modal) modal.remove();
}

function forceSyncNow() {
  closeSyncStatusModal();
  processSyncQueue();
  showNotification("Starting sync...", "info");
}

function renderSyncHistory() {
  const syncHistory = JSON.parse(localStorage.getItem("syncHistory") || "[]");
  if (syncHistory.length === 0) {
    return "<p>No sync history available</p>";
  }

  let html = '<ul style="list-style: none; padding: 0;">';
  syncHistory.slice(0, 20).forEach((entry) => {
    const statusIcon = entry.success
      ? '<i class="fas fa-check-circle" style="color: var(--color-success);"></i>'
      : '<i class="fas fa-times-circle" style="color: var(--color-danger);"></i>';
    html += `
            <li style="padding: 8px; border-bottom: 1px solid var(--color-border);">
                ${statusIcon} ${entry.timestamp} - ${entry.action} ${entry.entityType}
                ${entry.success ? "" : `<span style="color: var(--color-danger);"> (Failed)</span>`}
            </li>
        `;
  });
  html += "</ul>";
  return html;
}

// Record sync history
function recordSyncHistory(action, entityType, success) {
  const syncHistory = JSON.parse(localStorage.getItem("syncHistory") || "[]");
  syncHistory.unshift({
    timestamp: new Date().toLocaleString(),
    action: action,
    entityType: entityType,
    success: success,
  });

  // Keep only last 100 entries
  if (syncHistory.length > 100) {
    syncHistory.pop();
  }

  localStorage.setItem("syncHistory", JSON.stringify(syncHistory));
}

// Auto-sync on startup
async function autoSyncOnStartup() {
  const syncQueue = JSON.parse(localStorage.getItem("syncQueue") || "[]");
  if (syncQueue.length > 0) {
    console.log(`Found ${syncQueue.length} items to sync`);
    await processSyncQueue();
  }
}

// Call auto-sync when page loads
document.addEventListener("DOMContentLoaded", function () {
  setTimeout(autoSyncOnStartup, 3000);
  setTimeout(addSyncButton, 1000);
});

// =============================================
// AUTO SYNC ALL DATA FUNCTION
// =============================================

let lastSyncHash = null;

async function autoSyncAllData() {
  // Calculate hash of current state
  const currentHash = await calculateStateHash();

  if (currentHash === lastSyncHash) {
    console.log("No changes detected, skipping sync");
    return;
  }

  lastSyncHash = currentHash;

  console.log("Auto-syncing data...");

  try {
    // Sync menu items
    await loadMenuItems();

    // Sync inventory
    await loadInventory();

    // Sync customers
    await refreshCustomers();

    // Sync kitchen orders
    await loadSavedKitchenOrders();

    // Update dashboard metrics
    await updateDashboardMetrics();

    // Update charts
    updateCharts();

    // Update low stock alerts
    updateLowStockAlerts();

    console.log("Auto-sync completed");
    return true;
  } catch (error) {
    console.error("Auto-sync failed:", error);
    return false;
  }
}

async function calculateStateHash() {
  const state = {
    menuItems: menuItems.length,
    inventory: inventoryItems.length,
    customers: customers.length,
    lastOrderId: localStorage.getItem("lastOrderId"),
  };
  return JSON.stringify(state);
}

// =============================================
// TAB PERSISTENCE FUNCTIONS
// =============================================

// Restore last active tab after page refresh
function restoreLastActiveTab() {
  const savedTab = sessionStorage.getItem("currentTab");
  if (!savedTab) return;

  // Check permissions BEFORE attempting switch
  const permissionMap = {
    inventory: "inventory",
    reports: "reports",
    settings: "settings",
    kitchen: "kitchen",
    pos: "pos",
  };

  let hasAccess = true;
  if (permissionMap[savedTab]) {
    hasAccess = hasPermission(permissionMap[savedTab]);
  }

  // Also check role-based restrictions
  if (savedTab === "overview" && currentUser?.role === "cook") {
    hasAccess = false;
  }

  if (hasAccess) {
    switchTab(savedTab);
  } else {
    // Fallback to first available tab
    const firstVisibleNav = Array.from(
      document.querySelectorAll(".nav-item"),
    ).find((item) => item.style.display !== "none");
    if (firstVisibleNav) {
      const fallbackTab = firstVisibleNav
        .getAttribute("onclick")
        ?.match(/'([^']+)'/)?.[1];
      if (fallbackTab) switchTab(fallbackTab);
    }
  }
}

// Save current tab to sessionStorage
function saveCurrentTab(tabName) {
  if (tabName) {
    sessionStorage.setItem("currentTab", tabName);
    console.log(`Saved current tab: ${tabName}`);
  }
}

