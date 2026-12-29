// =============================================
// KEYBOARD SHORTCUTS MODULE
// =============================================
// Shortcut Reference:
//   F1  → New Order (switch to POS, clear cart)
//   F2  → Complete Payment
//   F3  → Cancel / Clear Cart
//   F4  → Focus Search Box
//   F5  → Refresh Current Tab
//   ESC → Close topmost open modal
//   Ctrl+1 → Show All categories
//   Ctrl+2 → Mains
//   Ctrl+3 → Sides
//   Ctrl+4 → Drinks
//   Ctrl+5 → Appetizers
//   Ctrl+6 → Desserts
//   Ctrl+S → Prevented (no browser save dialog)
// =============================================

(function () {
  "use strict";

  // ——— Helpers ———

  /** True when focus is inside a text-input element where keystrokes are data, not commands. */
  function isInputFocused() {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    const tag = el.tagName.toLowerCase();
    return (
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      el.isContentEditable
    );
  }

  /** True when the dashboard screen is visible (not login / setup). */
  function isDashboardVisible() {
    const dash = document.getElementById("dashboard");
    return dash && dash.style.display !== "none";
  }

  /** Show a small toast at the bottom-center for shortcut feedback. */
  let toastTimer = null;
  function showShortcutToast(message) {
    let toast = document.getElementById("shortcut-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "shortcut-toast";
      toast.style.cssText = [
        "position:fixed",
        "bottom:24px",
        "left:50%",
        "transform:translateX(-50%)",
        "background:var(--color-text-strong)",
        "color:var(--color-surface)",
        "padding:8px 18px",
        "border-radius:8px",
        "font-size:13px",
        "font-weight:500",
        "z-index:99999",
        "pointer-events:none",
        "opacity:0",
        "transition:opacity .2s",
        "box-shadow:0 4px 12px rgba(0,0,0,.25)",
        "white-space:nowrap",
      ].join(";");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.style.opacity = "0";
    }, 1400);
  }

  /** Detect whether any modal is currently visible. */
  function getVisibleModal() {
    const modals = document.querySelectorAll(".modal");
    for (let i = modals.length - 1; i >= 0; i--) {
      if (modals[i].style.display === "flex" || modals[i].style.display === "block") {
        return modals[i];
      }
    }
    return null;
  }

  /** Check if the POS tab is currently active. */
  function isPosTabActive() {
    const posTab = document.getElementById("pos-tab");
    return posTab && posTab.classList.contains("active");
  }

  // ——— Category map for Ctrl+number ———
  const categoryMap = {
    1: "all",
    2: "Mains",
    3: "Sides",
    4: "Drinks",
    5: "Appetizers",
    6: "Desserts",
  };

  // ——— Main handler ———

  document.addEventListener("keydown", function (e) {
    // Guard: never intercept when user is typing in a form field
    if (isInputFocused()) {
      // Only intercept Ctrl+S inside inputs to prevent browser save
      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
      }
      return;
    }

    // Guard: only work when the dashboard is visible
    if (!isDashboardVisible()) return;

    const key = e.key;
    const ctrl = e.ctrlKey || e.metaKey;

    // ——— ESC: Close topmost modal ———
    if (key === "Escape") {
      // If mobile sidebar is open, close it first
      const sidebar = document.getElementById("main-sidebar");
      if (sidebar && sidebar.classList.contains("mobile-open")) {
        closeMobileSidebar();
        showShortcutToast("ESC → Close Menu");
        return;
      }

      const modal = getVisibleModal();
      if (modal) {
        // Try calling the modal's close function by convention
        const id = modal.id;
        const closeMap = {
          "payment-modal": "closePaymentModal",
          "mpesa-settings-modal": "closeMpesaSettingsModal",
          "table-selection-modal": "closeTableSelectionModal",
          "change-pin-modal": "closeChangePinModal",
          "user-management-modal": "closeUserManagementModal",
          "menu-management-modal": "closeMenuManagementModal",
          "inventory-transactions-modal": "closeInventoryTransactionsModal",
          "audit-log-modal": "closeAuditLogModal",
          "security-settings-modal": "closeSecuritySettingsModal",
          "customer-management-modal": "closeCustomerManagementModal",
          "customer-360-modal": "closeCustomer360Modal",
          "table-management-modal": "closeTableManagementModal",
          "restaurant-settings-modal": "closeRestaurantSettingsModal",
          "occupied-tables-modal": "closeOccupiedTablesModal",
          "restore-modal": "closeRestoreModal",
          "table-details-modal": "closeTableDetailsModal",
          "sync-status-modal": "closeSyncStatusModal",
          "sync-queue-modal": "closeSyncQueueModal",
          "confirm-modal": "closeConfirmModal",
          "add-customer-modal": "closeAddCustomerModal",
          "edit-customer-modal": "closeEditCustomerModal",
          "add-inventory-modal": "closeAddInventoryModal",
          "receive-stock-modal": "closeReceiveStockModal",
          "add-menu-item-modal": "closeAddMenuItemModal",
          "edit-menu-item-modal": "closeEditMenuItemModal",
          "currency-settings-modal": "closeCurrencySettingsModal",
          "hardware-settings-modal": "closeHardwareSettingsModal",
          "language-settings-modal": "closeLanguageSettingsModal",
          "branch-management-modal": "closeBranchManagementModal",
          "view-branches-modal": "closeViewBranchesModal",
          "kitchen-stations-modal": "closeKitchenStationsModal",
          "edit-kitchen-station-modal": "closeEditKitchenStationModal",
          "menu-item-stations-modal": "closeMenuItemStationsModal",
          "menu-item-variants-modal": "closeMenuItemVariantsModal",
          "menu-item-components-modal": "closeMenuItemComponentsModal",
          "recipe-management-modal": "closeRecipeManagementModal",
        };
        const fnName = closeMap[id];
        if (fnName && typeof window[fnName] === "function") {
          window[fnName]();
        } else {
          // Fallback: hide the modal directly
          modal.style.display = "none";
        }
        showShortcutToast("ESC → Close");
        return;
      }
      return;
    }

    // ——— F1: New Order ———
    if (key === "F1") {
      e.preventDefault();
      // Switch to POS tab if not already there
      if (!isPosTabActive()) {
        const navPos = document.getElementById("nav-pos");
        if (navPos) navPos.click();
      }
      // Clear the cart for a fresh order
      if (typeof clearCart === "function") {
        clearCart();
      }
      showShortcutToast("F1 → New Order");
      return;
    }

    // ——— F2: Complete Payment ———
    if (key === "F2") {
      e.preventDefault();
      if (!isPosTabActive()) {
        showShortcutToast("F2 → Switch to POS first");
        return;
      }
      // If the payment modal is open, complete payment
      const paymentModal = document.getElementById("payment-modal");
      if (paymentModal && paymentModal.style.display === "flex") {
        if (typeof completePayment === "function") {
          completePayment();
          showShortcutToast("F2 → Payment Complete ");
        }
      } else {
        // Otherwise open the payment modal
        if (typeof processPayment === "function") {
          processPayment();
          showShortcutToast("F2 → Process Payment");
        }
      }
      return;
    }

    // ——— F3: Cancel / Clear Cart ———
    if (key === "F3") {
      e.preventDefault();
      if (!isPosTabActive()) {
        showShortcutToast("F3 → Switch to POS first");
        return;
      }
      if (typeof clearCart === "function") {
        clearCart();
        showShortcutToast("F3 → Cart Cleared");
      }
      return;
    }

    // ——— F4: Focus Search ———
    if (key === "F4") {
      e.preventDefault();
      if (!isPosTabActive()) {
        const navPos = document.getElementById("nav-pos");
        if (navPos) navPos.click();
      }
      const searchBox = document.getElementById("menu-search");
      if (searchBox) {
        searchBox.focus();
        searchBox.select();
        showShortcutToast("F4 → Search Menu");
      }
      return;
    }

    // ——— F5: Refresh Current Tab ———
    if (key === "F5") {
      e.preventDefault();
      // Trigger a resize event which many components listen to for refresh
      window.dispatchEvent(new Event("resize"));
      // Also refresh charts if on overview
      if (typeof updateCharts === "function") {
        updateCharts();
      }
      if (typeof renderTablesOverview === "function") {
        renderTablesOverview();
      }
      // Refresh kitchen display if visible
      if (typeof loadKitchenOrders === "function") {
        loadKitchenOrders();
      }
      // Refresh inventory if visible
      if (typeof loadInventory === "function") {
        loadInventory();
      }
      showShortcutToast("F5 → Refreshed");
      return;
    }

    // ——— Ctrl+S: Prevent browser save dialog ———
    if (ctrl && key.toLowerCase() === "s") {
      e.preventDefault();
      showShortcutToast("Ctrl+S → Prevented (auto-saved)");
      return;
    }

    // ——— Ctrl+1-6: Filter POS categories ———
    if (ctrl && /^[1-6]$/.test(key)) {
      e.preventDefault();
      const category = categoryMap[parseInt(key)];
      if (!category) return;

      // Switch to POS tab if not already there
      if (!isPosTabActive()) {
        const navPos = document.getElementById("nav-pos");
        if (navPos) navPos.click();
      }

      if (typeof filterMenu === "function") {
        // Click the button that owns this category, whatever its position.
        const labels = ["all", "Mains", "Sides", "Drinks", "Appetizers", "Desserts"];
        const targetIdx = parseInt(key) - 1;
        const target = document.querySelector(
          '.category-btn[data-category="' + category + '"]',
        );
        if (target) {
          target.click();
          showShortcutToast("Ctrl+" + key + " → " + labels[targetIdx]);
        }
      }
      return;
    }
  });
})();
