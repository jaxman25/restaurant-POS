// =============================================
// WRAPPER FUNCTIONS FOR EXISTING ONCLICK HANDLERS
// =============================================

// Override existing modal open functions to use the unified manager
window.openUserManagement = function () {
  if (hasPermission("manageUsers") || currentUser?.role === "admin") {
    ModalManager.open("user-management-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeUserManagementModal = function () {
  ModalManager.close("user-management-modal");
};

window.openMenuManagement = function () {
  ModalManager.open("menu-management-modal");
  loadMenuItemsForDisplay();
};

window.closeMenuManagementModal = function () {
  ModalManager.close("menu-management-modal");
};

window.openRestaurantSettings = async function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    await loadRestaurantInfoForSettings();
    ModalManager.open("restaurant-settings-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeRestaurantSettingsModal = function () {
  ModalManager.close("restaurant-settings-modal");
};

window.openTaxSettings = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("tax-settings-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeTaxSettingsModal = function () {
  ModalManager.close("tax-settings-modal");
};

window.openCurrencySettings = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("currency-settings-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeCurrencySettingsModal = function () {
  ModalManager.close("currency-settings-modal");
};

window.openLanguageSettings = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("language-settings-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeLanguageSettingsModal = function () {
  ModalManager.close("language-settings-modal");
};

window.openHardwareSettings = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("hardware-settings-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeHardwareSettingsModal = function () {
  ModalManager.close("hardware-settings-modal");
};

window.openCustomerManagement = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("customer-management-modal");
    renderCustomersTable();
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeCustomerManagementModal = function () {
  ModalManager.close("customer-management-modal");
};

window.showAddCustomerModal = function () {
  // Reset form
  document.getElementById("customer-id").value = "";
  document.getElementById("customer-name").value = "";
  document.getElementById("customer-phone").value = "";
  document.getElementById("customer-email").value = "";
  document.getElementById("customer-birthday").value = "";
  document.getElementById("customer-points").value = "0";
  document.getElementById("loyalty-points-group").style.display = "none";
  document.getElementById("customer-modal-title").textContent =
    "Add New Customer";

  ModalManager.open("customer-modal");
};

window.closeCustomerModal = function () {
  ModalManager.close("customer-modal");
};

window.openSecuritySettings = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    document.getElementById("session-timeout").value = sessionTimeout / 60000;
    document.getElementById("max-login-attempts").value = maxLoginAttempts;
    document.getElementById("lockout-duration").value = lockoutDuration / 60000;
    ModalManager.open("security-settings-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeSecuritySettingsModal = function () {
  ModalManager.close("security-settings-modal");
};

window.openChangePinModal = function () {
  document.getElementById("current-pin").value = "";
  document.getElementById("new-pin").value = "";
  document.getElementById("confirm-new-pin").value = "";
  ModalManager.open("change-pin-modal");
};

window.closeChangePinModal = function () {
  ModalManager.close("change-pin-modal");
};

window.showAddInventoryModal = function () {
  if (hasPermission("inventory")) {
    // Reset form
    document.getElementById("new-item-name").value = "";
    document.getElementById("new-item-unit").value = "kg";
    document.getElementById("new-item-reorder").value = "";
    document.getElementById("new-item-cost").value = "";

    ModalManager.open("add-inventory-modal");
    suggestInventoryItems();
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeAddInventoryModal = function () {
  ModalManager.close("add-inventory-modal");
};

window.showReceiveStockModal = function (itemId = null) {
  if (hasPermission("inventory")) {
    populateInventoryDropdown();
    if (itemId) {
      document.getElementById("receive-item").value = itemId;
    }
    ModalManager.open("receive-stock-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeReceiveStockModal = function () {
  ModalManager.close("receive-stock-modal");
};

window.showDeleteModal = function (itemId) {
  itemToDelete = itemId;
  deleteCallback = confirmDeleteItem;
  document.getElementById("delete-message").textContent = __(
    "Confirm Delete Inventory",
  );
  ModalManager.open("delete-confirm-modal");
};

window.closeDeleteModal = function () {
  ModalManager.close("delete-confirm-modal");
  itemToDelete = null;
  deleteCallback = null;
};

window.processPayment = function () {
  // ... existing payment validation code ...
  ModalManager.open("payment-modal", { closeOnBackdrop: false });
};

window.closePaymentModal = function () {
  ModalManager.close("payment-modal");
};

// Add wrapper for any other modals as needed
window.openAddBranchModal = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("add-branch-modal");
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeAddBranchModal = function () {
  ModalManager.close("add-branch-modal");
};

window.showViewBranchesModal = function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    ModalManager.open("view-branches-modal");
    loadBranches().then(() => renderViewBranchesList());
  } else {
    showNotification("Access Denied", "error");
  }
};

window.closeViewBranchesModal = function () {
  ModalManager.close("view-branches-modal");
};

document.addEventListener("DOMContentLoaded", () => {
  if (typeof ModalStack !== "undefined") {
    console.warn(
      "⚠️ ModalStack is defined. Consider using ModalManager for better modal handling.",
    );
  }
});

// Helper function to bring a modal to front of other open modals
function bringModalToFront(modal) {
  if (!modal) return;
  // Delegate to ModalManager which tracks all open modals
  const modalId = modal.id;
  if (modalId && ModalManager.isOpen(modalId)) {
    ModalManager.bringToFront(modalId);
  } else {
    // Fallback: scan DOM for highest z-index
    let maxZIndex = Z_LAYERS.MODAL_BASE;
    const allModals = document.querySelectorAll(".modal");
    allModals.forEach((m) => {
      const z = parseInt(window.getComputedStyle(m).zIndex);
      if (!isNaN(z) && z > maxZIndex) maxZIndex = z;
    });
    modal.style.zIndex = maxZIndex + 1;
  }
}

// Ensure openUserManagement is properly defined and accessible
window.openUserManagement = async function () {
  console.log("🔵 openUserManagement called");

  if (!hasPermission("manageUsers") && currentUser?.role !== "admin") {
    console.log("❌ Access denied - no permission");
    showNotification("Access Denied", "error");
    return;
  }

  console.log("✅ Permission granted, opening user management modal");

  // Show loading state
  const usersList = document.getElementById("users-list");
  if (usersList) {
    usersList.innerHTML =
      '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Loading users...</div>';
  }

  // Show modal FIRST
  const modal = document.getElementById("user-management-modal");
  if (!modal) {
    console.error("❌ User management modal not found in DOM!");
    showNotification("Error: User management modal not found", "error");
    return;
  }

  ModalManager.open("user-management-modal");
  console.log("✅ Modal displayed");

  try {
    // Load users from API
    console.log("📡 Loading users from API...");
    const response = await fetch("/api/users", {
      credentials: "include",
      headers: { "Cache-Control": "no-cache" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    console.log("📥 API response:", data);

    if (data.success && data.users) {
      users = data.users;
      localStorage.setItem("users", JSON.stringify(users));
      console.log(`✅ Loaded ${users.length} users from API`);

      // Log each user for debugging
      users.forEach((user) => {
        console.log(
          `   User: ${user.name} (ID: ${user.id}, Role: ${user.role})`,
        );
      });
    } else {
      throw new Error("API returned no users");
    }
  } catch (error) {
    console.error("API failed, using localStorage:", error);
    const saved = localStorage.getItem("users");
    if (saved) {
      users = JSON.parse(saved);
      console.log(`✅ Loaded ${users.length} users from localStorage`);
    } else {
      users = [];
      console.log("⚠️ No users found in localStorage");
    }
  }

  // Load branches
  if (typeof branches === "undefined" || branches.length === 0) {
    console.log("📡 Loading branches...");
    if (typeof loadBranches === "function") {
      await loadBranches();
    }
  }

  // Populate branch selects
  console.log("📝 Populating branch selects...");
  populateBranchSelects();

  // Render users list
  console.log("🎨 Rendering users list with", users.length, "users");
  renderUsersList(users);

  // Clear add user form
  clearUserForm();

  // Update role preview
  updateRolePreview();

  console.log("✅ User management modal fully loaded");
};

// =============================================
// TOP BAR OVERFLOW
// The bar has more chips than a narrow screen can hold (hardware state, session
// timer, branch, language, clock, refresh). Wrapping them into a tall block
// pushed the page title around, so instead the least important chips move into a
// menu behind a three-dot button: whole chips only, never half a clipped pill.
// Priority comes from data-topbar-priority; higher stays on the bar longer.
// =============================================
(function initTopBarOverflow() {
  const BTN_ID = "topbar-overflow-btn";
  const MENU_ID = "topbar-overflow-menu";
  const BADGE_ID = "topbar-overflow-badge";
  const PRIORITY_ATTR = "data-topbar-priority";
  const DEFAULT_PRIORITY = 60;

  let order = []; // chips in their original sequence, so restores are stable
  let busy = false;
  let frame = null;
  let observer = null;

  const bar = () => document.getElementById("top-bar-actions");
  const button = () => document.getElementById(BTN_ID);
  const menu = () => document.getElementById(MENU_ID);
  const badge = () => document.getElementById(BADGE_ID);

  const priorityOf = (el) => {
    const value = parseInt(el.getAttribute(PRIORITY_ATTR), 10);
    return Number.isFinite(value) ? value : DEFAULT_PRIORITY;
  };

  const chipNodes = () =>
    bar() ? [...bar().children].filter((el) => el.id !== BTN_ID) : [];

  const isLive = (el) => el.getClientRects().length > 0;

  /** Chips whose own state says someone must look at them. */
  const hasAlert = (el) =>
    el.matches(".disconnected, .error, .status-error") ||
    !!el.querySelector(".disconnected, .error, .status-error") ||
    (el.id === "drawer-indicator" && !el.classList.contains("connected"));

  function syncOrder() {
    for (const el of chipNodes()) if (!order.includes(el)) order.push(el);
    order = order.filter((el) => el.isConnected);
  }

  function restoreAll() {
    const container = bar();
    if (!container) return;
    for (const el of order) {
      if (!el.isConnected) continue;
      el.classList.remove("in-overflow-menu");
      container.appendChild(el);
    }
  }

  // The row is right-aligned, so chips that do not fit run off the *left* edge,
  // where scrollWidth cannot see them. Compare each chip's left edge instead.
  const isOverflowing = (container) => {
    if (container.scrollWidth > container.clientWidth + 1) return true;
    const box = container.getBoundingClientRect();
    return [...container.children].some((el) => {
      if (el.id === BTN_ID || !el.getClientRects().length) return false;
      return el.getBoundingClientRect().left < box.left - 1;
    });
  };

  function moveToMenu(el, target) {
    el.classList.add("in-overflow-menu");
    target.appendChild(el);
  }

  function sortMenu() {
    const target = menu();
    if (!target) return;
    for (const el of order) {
      if (el.parentElement === target) target.appendChild(el);
    }
  }

  function setBadge(hiddenChips) {
    const dot = badge();
    const alerted = hiddenChips.filter(hasAlert).length;
    if (dot) {
      dot.hidden = alerted === 0;
      dot.textContent = alerted > 0 ? String(alerted) : "";
    }
    const btn = button();
    if (btn) {
      btn.classList.toggle("has-alert", alerted > 0);
      btn.setAttribute(
        "aria-label",
        alerted > 0
          ? `More status and actions, ${alerted} needing attention`
          : "More status and actions",
      );
    }
  }

  function closeMenu() {
    const target = menu();
    const btn = button();
    if (!target || !btn) return;
    target.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", onDocumentClick, true);
    document.removeEventListener("keydown", onMenuKey);
  }

  function openMenu() {
    const target = menu();
    const btn = button();
    if (!target || !btn) return;
    target.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    const first = target.querySelector("button, select, [tabindex]");
    if (first) first.focus({ preventScroll: true });
    document.addEventListener("click", onDocumentClick, true);
    document.addEventListener("keydown", onMenuKey);
  }

  function onDocumentClick(event) {
    const target = menu();
    const btn = button();
    if (!target || !btn) return;
    if (btn.contains(event.target)) return;
    if (target.contains(event.target)) {
      // Let the chip's own handler run, then get out of the way.
      setTimeout(closeMenu, 0);
      return;
    }
    closeMenu();
  }

  function onMenuKey(event) {
    if (event.key !== "Escape") return;
    closeMenu();
    const btn = button();
    if (btn) btn.focus({ preventScroll: true });
  }

  function layout() {
    const container = bar();
    const btn = button();
    const target = menu();
    if (!container || !btn || !target) return;

    busy = true;
    // Layout moves chips between the bar and the menu, which is exactly what the
    // observer watches. Without this the observer sees its own work and loops.
    if (observer) observer.disconnect();
    try {
      syncOrder();
      const wasOpen = !target.hidden;
      closeMenu();

      // Put everything back on the bar first: measuring a chip inside the menu
      // gives the menu's width, not its own.
      restoreAll();
      btn.hidden = true;

      // Hide the least important chip until the row fits.
      for (let guard = 0; guard < 40 && isOverflowing(container); guard += 1) {
        const candidates = chipNodes().filter(
          (el) => el.parentElement === container && isLive(el),
        );
        if (!candidates.length) break;
        candidates.sort((a, b) => priorityOf(a) - priorityOf(b));
        moveToMenu(candidates[0], target);
      }

      const hidden = [...target.children];
      if (hidden.length) {
        sortMenu();
        btn.hidden = false;
        setBadge(hidden);
        if (wasOpen) openMenu();
      } else {
        setBadge([]);
        target.hidden = true;
      }
    } finally {
      busy = false;
      if (observer && container) {
        observer.observe(container, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["style", "class"],
        });
      }
    }
  }

  function scheduleLayout() {
    if (busy) return;
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = null;
      layout();
    });
  }

  function wire() {
    const btn = button();
    if (!btn || btn.dataset.wired === "1") return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      if (event.target.closest("[data-topbar-chip]")) return;
      if (menu() && menu().hidden) openMenu();
      else closeMenu();
    });
    scheduleLayout();
  }

  function start() {
    wire();
    const container = bar();
    if (container && !container.dataset.overflowWired) {
      container.dataset.overflowWired = "1";
      // The drawer chip, the sync banner and branch selector appear after boot
      // and change state later, so re-run whenever they do.
      observer = new MutationObserver(() => {
        if (!busy) scheduleLayout();
      });
      observer.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class"],
      });
      if (window.ResizeObserver) {
        new ResizeObserver(scheduleLayout).observe(container.parentElement || container);
      }
      window.addEventListener("resize", scheduleLayout);
    }
    scheduleLayout();
  }

  document.addEventListener("DOMContentLoaded", start);
  // The dashboard is revealed after login, not on DOMContentLoaded, and the boot
  // order does not announce it, so keep looking until the bar exists.
  const startupPoll = setInterval(() => {
    if (!bar() || !button()) return;
    clearInterval(startupPoll);
    start();
  }, 500);
  window.topbarOverflow = { layout: scheduleLayout };
})();
