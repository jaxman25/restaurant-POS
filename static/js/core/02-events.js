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

