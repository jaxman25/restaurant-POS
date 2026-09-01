// =============================================
// RESTAURANT POS SYSTEM WITH MULTI-USER MANAGEMENT
// =============================================

// Global state
let menuItems = [];
let cart = [];
let currentFilter = "all";
let currentUser = null;
let currentPin = "";
let kitchenOrders = [];
let inventoryItems = [];
let currentPaymentMethod = "cash";
let tipAmount = 0;
let inventoryTransactions = [];
let itemToDelete = null;
let deleteCallback = null;
let restaurantInfoCache = null;
let currentEditingRecipeItemId = null;

// Currency state
let currencySymbol = "KSh";
let currencyCode = "KES";
let exchangeRate = 1.0;

// Customer Management Global State
let customers = [];
let selectedCustomer = null;
let loyaltyDiscount = 0;
let pointsEarned = 0;

// CHART VARIABLES
let revenueChart = null;
let productsChart = null;
let hourlyChart = null;
let categoryChart = null;

// Points redemption state
let pointsRedeemed = 0;
let pointsUsed = 0;
let customerAvailablePoints = 0;

// Global error handler
window.addEventListener("error", function (e) {
  console.error("Global error caught:", e.error);
  showNotification(
    "An unexpected error occurred. Please refresh the page.",
    "error",
  );
  return true; // Prevent default error handling
});

// Unhandled promise rejection handler
window.addEventListener("unhandledrejection", function (e) {
  console.error("Unhandled promise rejection:", e.reason);
  showNotification("Something went wrong. Please try again.", "error");
});

// =============================================
// XSS PROTECTION FUNCTIONS
// =============================================

// Use DOMPurify for any HTML that must contain user data
function safeHtml(html) {
  if (!html) return "";
  if (typeof DOMPurify !== "undefined") {
    return DOMPurify.sanitize(html, {
      ALLOWED_TAGS: [
        "div",
        "span",
        "strong",
        "em",
        "i",
        "b",
        "br",
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "table",
        "tr",
        "td",
        "th",
        "thead",
        "tbody",
        "button",
        "a",
        "img",
        "ul",
        "li",
      ],
      ALLOWED_ATTR: [
        "class",
        "id",
        "style",
        "href",
        "src",
        "alt",
        "title",
        "data-*",
      ],
      ALLOW_DATA_ATTR: true,
    });
  }
  return escapeHtml(html);
}

// Enhanced HTML escaping function
function escapeHtml(str) {
  if (!str) return "";
  if (typeof str !== "string") str = String(str);
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\//g, "&#x2F;")
    .replace(/`/g, "&#x60;")
    .replace(/=/g, "&#x3D;");
}

// =============================================
// IMPROVED VALIDATION FUNCTIONS
// =============================================

const Validators = {
  validatePIN(pin) {
    if (!pin) return { valid: false, message: "PIN is required" };
    if (pin.length < 6 || pin.length > 8)
      return { valid: false, message: "PIN must be 6-8 digits" };
    if (!/^\d+$/.test(pin))
      return { valid: false, message: "PIN must contain only digits" };
    return { valid: true };
  },

  validateEmail(email) {
    if (!email) return { valid: true }; // Optional
    const pattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!pattern.test(email)) {
      return { valid: false, message: "Please enter a valid email address" };
    }
    return { valid: true };
  },

  validatePhone(phone) {
    if (!phone) return { valid: true }; // Optional
    // Kenyan phone number format
    const cleaned = phone.replace(/[\s\-\(\)]/g, "");
    const pattern = /^(\+?254|0)[1-9]\d{8}$/;
    if (!pattern.test(cleaned)) {
      return {
        valid: false,
        message:
          "Please enter a valid Kenyan phone number (e.g., 0712345678 or +254712345678)",
      };
    }
    return { valid: true };
  },

  validatePrice(price) {
    const num = parseFloat(price);
    if (isNaN(num))
      return { valid: false, message: "Please enter a valid price" };
    if (num <= 0)
      return { valid: false, message: "Price must be greater than 0" };
    if (num > 999999.99) return { valid: false, message: "Price is too high" };
    return { valid: true };
  },

  validateQuantity(quantity) {
    const num = parseFloat(quantity);
    if (isNaN(num))
      return { valid: false, message: "Please enter a valid quantity" };
    if (num <= 0)
      return { valid: false, message: "Quantity must be greater than 0" };
    if (num > 999999) return { valid: false, message: "Quantity is too high" };
    return { valid: true };
  },

  validateName(name) {
    if (!name || !name.trim())
      return { valid: false, message: "Name is required" };
    if (name.length > 255)
      return { valid: false, message: "Name is too long (max 255 characters)" };
    return { valid: true };
  },
};

// Single global escape key handler
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    UnifiedModalManager.closeTop();
  }
});

// Handle clicks outside modal content
document.addEventListener("click", (e) => {
  if (e.target.classList.contains("modal")) {
    // Only close if it's the topmost modal
    const modalId = e.target.id;
    if (UnifiedModalManager.isOpen(modalId)) {
      const topModal =
        UnifiedModalManager.openModals[
          UnifiedModalManager.openModals.length - 1
        ];
      if (topModal && topModal.id === modalId) {
        // Check if modal should close on backdrop click (default true)
        const modalConfig = UnifiedModalManager.openModals.find(
          (m) => m.id === modalId,
        );
        if (!modalConfig?.options?.closeOnBackdrop === false) {
          UnifiedModalManager.close(modalId);
        }
      }
    } else {
      // If not in stack, just hide it
      e.target.style.display = "none";
    }
  }
});

// Override existing modal open functions
window.openUserManagement = function () {
  if (hasPermission("manageUsers") || currentUser?.role === "admin") {
    UnifiedModalManager.open("user-management-modal");
  }
};

window.closeUserManagementModal = function () {
  UnifiedModalManager.close("user-management-modal");
};

window.openMenuManagement = function () {
  UnifiedModalManager.open("menu-management-modal");
  loadMenuItemsForDisplay();
};

window.closeMenuManagementModal = function () {
  UnifiedModalManager.close("menu-management-modal");
};

window.openRestaurantSettings = async function () {
  if (hasPermission("settings") || currentUser?.role === "admin") {
    await loadRestaurantInfoForSettings();
    UnifiedModalManager.open("restaurant-settings-modal");
  }
};

window.closeRestaurantSettingsModal = function () {
  UnifiedModalManager.close("restaurant-settings-modal");
};

// Add for all other modals similarly

// =============================================
// IMPROVED NOTIFICATION WITH AUTO-DISMISS
// =============================================

// =============================================
// Z-INDEX SCALE - mirrors --z-* tokens in dashboard.css (:root). Keep in sync.
// =============================================

const Z_LAYERS = {
  SIDEBAR: 100,
  FULLSCREEN: 8000,
  BACKDROP: 9000,
  MODAL_BASE: 10000,
  TOAST: 20000,
};

let notificationTimeout = null;

function showNotification(message, type = "info") {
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

  notification.innerHTML = `
        <i class="fas ${icon}"></i>
        <span>${escapeHtml(message)}</span>
        <button class="notification-close" onclick="this.parentElement.remove()" style="margin-left: auto; background: none; border: none; cursor: pointer; opacity: 0.6;">&times;</button>
    `;

  notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 15px 20px;
        background: white;
        border-radius: 8px;
        box-shadow: 0 5px 15px rgba(0,0,0,0.2);
        z-index: ${Z_LAYERS.TOAST};
        animation: slideIn 0.3s;
        border-left: 4px solid ${type === "success" ? "#27ae60" : type === "error" ? "#e74c3c" : type === "warning" ? "#f39c12" : "#3498db"};
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 300px;
        max-width: 500px;
    `;

  document.body.appendChild(notification);

  // Auto-dismiss after 5 seconds
  notificationTimeout = setTimeout(() => {
    if (notification && notification.remove) {
      notification.remove();
    }
  }, 5000);
}

// =============================================
// SINGLE UNIFIED MODAL MANAGER
// =============================================

const ModalManager = {
  openModals: [],
  baseZIndex: Z_LAYERS.MODAL_BASE,

  /**
   * Open a modal with proper z-index stacking
   * @param {string} modalId - The ID of the modal element
   * @param {Object} options - Optional configuration
   * @param {boolean} options.closeOnBackdrop - Whether clicking backdrop closes modal (default: true)
   * @param {Function} options.onOpen - Callback when modal opens
   * @param {Function} options.onClose - Callback when modal closes
   * @returns {boolean} - Whether the operation succeeded
   */
  open(modalId, options = {}) {
    const modal = document.getElementById(modalId);
    if (!modal) {
      console.error(`❌ Modal not found: ${modalId}`);
      return false;
    }

    // Don't open if already open - bring to front instead
    if (this.isOpen(modalId)) {
      this.bringToFront(modalId);
      return true;
    }

    // Calculate new z-index based on stack depth
    const newZIndex = this.baseZIndex + this.openModals.length + 1;

    // Store modal data
    this.openModals.push({
      id: modalId,
      modal: modal,
      zIndex: newZIndex,
      options: {
        closeOnBackdrop: options.closeOnBackdrop !== false,
        onOpen: options.onOpen || null,
        onClose: options.onClose || null,
      },
      openedAt: Date.now(),
    });

    // Apply z-index and show modal
    modal.style.zIndex = newZIndex;
    modal.style.display = "flex";

    // Disable body scroll for first modal only
    if (this.openModals.length === 1) {
      document.body.style.overflow = "hidden";
      document.body.classList.add("modal-open");
    }

    // Call onOpen callback
    if (options.onOpen) {
      try {
        options.onOpen();
      } catch (e) {
        console.error("onOpen error:", e);
      }
    }

    // Dispatch event
    const event = new CustomEvent("modal:opened", {
      detail: {
        modalId,
        stackDepth: this.openModals.length,
        zIndex: newZIndex,
      },
    });
    document.dispatchEvent(event);

    console.log(
      `📂 Modal opened: ${modalId} (stack depth: ${this.openModals.length}, z-index: ${newZIndex})`,
    );
    return true;
  },

  /**
   * Close a specific modal
   * @param {string} modalId - The ID of the modal to close
   * @returns {boolean} - Whether the operation succeeded
   */
  close(modalId) {
    const index = this.openModals.findIndex((m) => m.id === modalId);
    if (index === -1) {
      // Try direct DOM close as fallback
      const modal = document.getElementById(modalId);
      if (modal && modal.style.display === "flex") {
        modal.style.display = "none";
        console.log(`📂 Modal closed (direct): ${modalId}`);
        return true;
      }
      console.warn(`⚠️ Modal not found in stack: ${modalId}`);
      return false;
    }

    const { modal, options } = this.openModals[index];

    // Hide the modal
    if (modal) {
      modal.style.display = "none";
    }

    // Remove from stack
    this.openModals.splice(index, 1);

    // Re-enable body scroll if no modals left
    if (this.openModals.length === 0) {
      document.body.style.overflow = "";
      document.body.classList.remove("modal-open");
    }

    // Call onClose callback
    if (options.onClose) {
      try {
        options.onClose();
      } catch (e) {
        console.error("onClose error:", e);
      }
    }

    // Dispatch event
    const event = new CustomEvent("modal:closed", {
      detail: { modalId, remainingDepth: this.openModals.length },
    });
    document.dispatchEvent(event);

    console.log(
      `📂 Modal closed: ${modalId} (remaining: ${this.openModals.length})`,
    );
    return true;
  },

  /**
   * Close the topmost modal (for Escape key handler)
   * @returns {boolean} - Whether a modal was closed
   */
  closeTop() {
    if (this.openModals.length === 0) return false;
    const topModal = this.openModals[this.openModals.length - 1];
    return this.close(topModal.id);
  },

  /**
   * Close all open modals
   */
  closeAll() {
    const modalIds = [...this.openModals.map((m) => m.id)];
    for (const modalId of modalIds) {
      this.close(modalId);
    }
  },

  /**
   * Check if a modal is currently open
   * @param {string} modalId - The ID of the modal
   * @returns {boolean}
   */
  isOpen(modalId) {
    return this.openModals.some((m) => m.id === modalId);
  },

  /**
   * Bring a modal to the front (increases its z-index)
   * @param {string} modalId - The ID of the modal
   * @returns {boolean}
   */
  bringToFront(modalId) {
    const modalEntry = this.openModals.find((m) => m.id === modalId);
    if (!modalEntry) return false;

    const newZIndex = this.baseZIndex + this.openModals.length;
    modalEntry.modal.style.zIndex = newZIndex;
    modalEntry.zIndex = newZIndex;

    // Move to end of stack (becomes topmost)
    const index = this.openModals.indexOf(modalEntry);
    if (index !== -1) {
      this.openModals.splice(index, 1);
      this.openModals.push(modalEntry);
    }

    console.log(
      `📂 Modal brought to front: ${modalId} (z-index: ${newZIndex})`,
    );
    return true;
  },

  /**
   * Get the current stack (for debugging)
   * @returns {Array}
   */
  getStack() {
    return [...this.openModals];
  },
};

// =============================================
// GLOBAL EVENT HANDLERS (Single source of truth)
// =============================================

// Escape key closes topmost modal
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    ModalManager.closeTop();
  }
});

// Click outside modal content closes the topmost modal
document.addEventListener("click", (e) => {
  // Only handle clicks on modal backdrops
  if (e.target.classList && e.target.classList.contains("modal")) {
    const modalId = e.target.id;
    if (ModalManager.isOpen(modalId)) {
      const modalEntry = ModalManager.openModals.find((m) => m.id === modalId);
      // Only close if it's the topmost modal and closeOnBackdrop is true
      const isTopmost =
        ModalManager.openModals.length > 0 &&
        ModalManager.openModals[ModalManager.openModals.length - 1].id ===
          modalId;
      const closeOnBackdrop = modalEntry?.options?.closeOnBackdrop !== false;

      if (isTopmost && closeOnBackdrop) {
        ModalManager.close(modalId);
      }
    } else {
      // If modal is open but not in stack (shouldn't happen), still close it
      e.target.style.display = "none";
    }
  }
});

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
      "⚠️ ModalStack is defined. Consider using UnifiedModalManager for better modal handling.",
    );
  }
});

// Helper function to bring modal to front
function bringModalToFront(modal) {
  if (!modal) return;

  // Get current highest z-index (floor = modal base layer)
  let maxZIndex = Z_LAYERS.MODAL_BASE;
  const allModals = document.querySelectorAll(".modal");
  allModals.forEach((m) => {
    const zIndex = parseInt(window.getComputedStyle(m).zIndex);
    if (!isNaN(zIndex) && zIndex > maxZIndex) {
      maxZIndex = zIndex;
    }
  });

  // Set modal to highest + 1
  modal.style.zIndex = maxZIndex + 1;
}

// UnifiedModalManager fallback (if not defined)
if (typeof UnifiedModalManager === "undefined") {
  window.UnifiedModalManager = {
    openModals: [],
    open: function (modalId, options = {}) {
      const modal = document.getElementById(modalId);
      if (!modal) return false;

      if (!this.isOpen(modalId)) {
        this.openModals.push({ id: modalId, modal: modal, options: options });
        const newZIndex = Z_LAYERS.MODAL_BASE + this.openModals.length;
        modal.style.zIndex = newZIndex;
      }
      modal.style.display = "flex";
      return true;
    },
    close: function (modalId) {
      const index = this.openModals.findIndex((m) => m.id === modalId);
      if (index !== -1) {
        this.openModals.splice(index, 1);
      }
      const modal = document.getElementById(modalId);
      if (modal) modal.style.display = "none";
      return true;
    },
    closeTop: function () {
      if (this.openModals.length === 0) return false;
      const topModal = this.openModals[this.openModals.length - 1];
      return this.close(topModal.id);
    },
    isOpen: function (modalId) {
      return this.openModals.some((m) => m.id === modalId);
    },
  };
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

  modal.style.display = "flex";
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
      console.log(`✅ Menu item saved to database: ${item.name}`);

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
      console.log(`✅ Inventory item saved to database: ${item.name}`);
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
      console.log(`✅ Customer saved to database: ${customer.name}`);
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

  console.log("🔄 Updating sync status - Queue size:", queueSize);

  if (queueSize > 0) {
    syncCountSpan.textContent = queueSize;
    syncStatus.style.display = "flex";

    if (navigator.onLine) {
      syncStatus.style.background = "#e8f5e9";
      syncStatus.style.color = "#27ae60";
      syncStatus.querySelector("i").classList.add("fa-spin");
    } else {
      syncStatus.style.background = "#fff3e0";
      syncStatus.style.color = "#f39c12";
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
  console.log("🔧 Force clearing sync queue...");

  // Show loading
  showNotification("Force syncing...", "info");

  // Try to process pending items
  if (pendingSyncQueue && pendingSyncQueue.length > 0) {
    console.log("📦 Processing", pendingSyncQueue.length, "items");
    await processSyncQueue();
  }

  // Check if still stuck
  setTimeout(() => {
    if (pendingSyncQueue && pendingSyncQueue.length > 0) {
      console.log("⚠️ Some items still stuck, offering to clear...");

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
    console.log("📴 Offline - cannot sync now");
    updateSyncStatus();
    return;
  }

  console.log(`🔄 Processing sync queue: ${pendingSyncQueue.length} items`);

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
        console.log(`✅ Synced: ${item.action} ${item.entityType}`);
      } else {
        item.retryCount = (item.retryCount || 0) + 1;
        if (item.retryCount >= 5) {
          console.error(
            `❌ Failed to sync after 5 attempts: ${item.action} ${item.entityType}`,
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
  console.log("🔄 Syncing all cached data to database...");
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
        console.log(`✅ Synced menu item: ${item.name}`);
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
        console.log(`✅ Synced inventory item: ${item.name}`);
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
        console.log(`✅ Synced customer: ${customer.name}`);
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
    showNotification(`✅ Synced ${totalSynced} items to database`, "success");
  } else {
    showNotification("📋 No new items to sync", "info");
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
                <div class="modal-header modal-header-info">
                    <h3><i class="fas fa-sync-alt"></i> Sync Status</h3>
                    <button class="close" onclick="closeSyncStatusModal()">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="sync-summary" style="margin-bottom: 20px; padding: 15px; background: #f8f9fa; border-radius: 8px;">
                        <h4>Sync Queue: ${queueSize} items pending</h4>
                        ${
                          queueSize > 0
                            ? `<p>${queueSize} items waiting to be synced to the server.</p>
                             <button class="btn btn-primary" onclick="forceSyncNow()">Force Sync Now</button>`
                            : "<p>✅ All data is synced with the server.</p>"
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
    const statusIcon = entry.success ? "✅" : "❌";
    html += `
            <li style="padding: 8px; border-bottom: 1px solid #eee;">
                ${statusIcon} ${entry.timestamp} - ${entry.action} ${entry.entityType}
                ${entry.success ? "" : `<span style="color: #e74c3c;"> (Failed)</span>`}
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

  console.log("🔄 Auto-syncing data...");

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

    console.log("✅ Auto-sync completed");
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
    console.log(`💾 Saved current tab: ${tabName}`);
  }
}

// =============================================
// LANGUAGE SUPPORT (NEW)
// =============================================
let currentLanguage = "en";
let translations = {};

// Language translations
const languageData = {
  en: {
    // General
    welcome: "Welcome to Your POS System!",
    setupSubtitle: "Let's get your restaurant set up in just a few steps",
    adminAccount: "Admin Account",
    restaurantInfo: "Restaurant Information",
    quickSetup: "Quick Setup",
    createAdminAccount: "Create Admin Account",
    adminAccountDesc:
      "This account will have full access to all system features.",
    fullName: "Full Name",
    emailOptional: "Email Address (optional)",
    "pin6-8Digit": "6-8 Digit PIN",
    confirmPIN: "Confirm PIN",
    nextStep: "Next Step",
    back: "Back",
    completeSetup: "Complete Setup",
    startFresh: "Start Fresh",
    startFreshDesc:
      "Begin with an empty system. Add your menu items and inventory manually.",
    loadDemo: "Load Demo Data",
    loadDemoDesc:
      "Start with sample menu items and inventory to explore the system.",
    minimalSetup: "Minimal Setup",
    minimalSetupDesc: "Start with basic categories and a few essential items.",
    setupSummary: "Setup Summary",
    restaurant: "Restaurant",
    taxRate: "Tax Rate",
    setupOption: "Setup Option",
    enterPIN: "Enter your 6-8 digit PIN",
    login: "Login",
    overview: "Overview",
    pointOfSale: "Point of Sale",
    kitchenDisplay: "Kitchen Display",
    inventory: "Inventory",
    reports: "Reports",
    settings: "Settings",
    refresh: "Refresh",
    todaysSales: "Today's Sales",
    ordersToday: "Orders Today",
    activeTables: "Active Tables",
    avgOrderValue: "Avg Order Value",
    salesByHour: "Sales by Hour",
    selectPeriod: "Select period",
    today: "Today",
    yesterday: "Yesterday",
    thisWeek: "This Week",
    salesByCategory: "Sales by Category",
    topSellingItems: "Top Selling Items",
    item: "Item",
    qty: "Qty",
    revenue: "Revenue",
    noSalesData: "No sales data yet",
    lowStockAlerts: "Low Stock Alerts",
    loadingInventory: "Loading inventory...",
    menuItems: "Menu Items",
    all: "All",
    mains: "Mains",
    sides: "Sides",
    drinks: "Drinks",
    appetizers: "Appetizers",
    desserts: "Desserts",
    currentOrder: "Current Order",
    addCustomer: "Add Customer",
    findCustomer: "Find Customer",
    newCustomer: "New Customer",
    loyaltyBenefits: "Loyalty Benefits",
    bronze: "Bronze (0-499 pts):",
    silver: "Silver (500-999 pts):",
    gold: "Gold (1000+ pts):",
    noDiscount: "No discount",
    fivePercentOff: "5% off",
    tenPercentOff: "10% off",
    orderDetails: "ORDER DETAILS",
    selectTable: "Select table",
    table: "Table",
    takeout: "Takeout",
    delivery: "Delivery",
    noItems: "No items in order",
    subtotal: "Subtotal:",
    loyaltyDiscount: "Loyalty Discount:",
    tax: "Tax",
    total: "Total:",
    pointsToEarn: "Points to earn:",
    clear: "Clear",
    processPayment: "Process Payment",
    kitchenDisplaySystem: "Kitchen Display System",
    new: "New",
    preparing: "Preparing",
    ready: "Ready",
    clearCompleted: "Clear Completed",
    inventoryManagement: "Inventory Management",
    addItem: "Add Item",
    receiveStock: "Receive Stock",
    totalValue: "Total Value",
    lowStock: "Low Stock",
    stock: "Stock",
    unit: "Unit",
    status: "Status",
    actions: "Actions",
    systemSettings: "⚙️ System Settings",
    userManagement: "User Management",
    userManagementDesc:
      "Add, edit, or remove system users. Assign roles and permissions.",
    manageUsers: "Manage Users",
    restaurantInformation: "Restaurant Information",
    restaurantInfoDesc:
      "Update your restaurant name, address, contact details, and logo.",
    editInfo: "Edit Info",
    menuManagement: "Menu Management",
    menuManagementDesc: "Add, edit, or remove menu items and categories.",
    manageMenu: "Manage Menu",
    taxSettings: "Tax Settings",
    taxSettingsDesc: "Configure tax rates and apply to orders. Current rate:",
    configureTax: "Configure Tax",
    currencySettings: "Currency Settings",
    currencySettingsDesc:
      "Configure your local currency symbol and code. Currently using",
    changeCurrency: "Change Currency",
    languageSettings: "Language Settings",
    languageSettingsDesc:
      "Choose your preferred language for the system interface.",
    hardwareSettings: "Hardware Settings",
    hardwareSettingsDesc:
      "Configure printers, barcode scanners, and other hardware.",
    configureHardware: "Configure Hardware",
    customerManagement: "Customer Management",
    customerManagementDesc:
      "Manage customers, view loyalty points, and purchase history.",
    manageCustomers: "Manage Customers",
    securitySettings: "Security Settings",
    securitySettingsDesc:
      "Configure security options, view audit logs, and manage sessions.",
    backupRestore: "Backup & Restore",
    backupRestoreDesc: "Export data or restore from backup.",
    exportData: "Export Data",
    addNewUser: "Add New User",
    role: "Role",
    staff: "Staff - POS Only",
    cook: "Cook - Kitchen Only",
    manager: "Manager - Inventory & Reports",
    admin: "Admin - Full Access",
    quickPreview: "Quick Preview",
    addUser: "Add User",
    currentUsers: "Current Users",
    close: "Close",
    editUser: "Edit User",
    pinLeaveBlank: "PIN (leave blank to keep current)",
    cancel: "Cancel",
    saveChanges: "Save Changes",
    restaurantLogo: "Restaurant Logo",
    chooseImage: "Choose Image",
    remove: "Remove",
    logoHint: "Recommended size: 200x200px. Max file size: 2MB.",
    streetAddress: "Street Address",
    city: "City",
    state: "State/County",
    zipCode: "Postal Code",
    phoneNumber: "Phone Number",
    addNewMenuItem: "Add New Menu Item",
    itemName: "Item Name",
    price: "Price",
    category: "Category",
    addToMenu: "Add to Menu",
    currentMenuItems: "Current Menu Items",
    currencySymbol: "Currency Symbol",
    symbolHint: "The symbol that appears before prices",
    currencyCode: "Currency Code",
    codeHint: "3-letter currency code (KES for Kenya Shilling)",
    exchangeRate: "Exchange Rate (1 KES = ?)",
    rateHint: "How many units of this currency equal 1 Kenyan Shilling (KES)",
    quickSelect: "Quick Select with Exchange Rates:",
    base: "Base",
    preview: "Preview (1000 KES):",
    selectLanguage: "Select System Language",
    translationContributors: "Translation Contributors",
    missingTranslations: "Missing Translations",
    missingTranslationsHint:
      "Any text not translated will default to English. You can contribute translations by exporting the language file.",
    exportLanguageFile: "Export Language File",
    applyLanguage: "Apply Language",
    printerSettings: "Printer Settings",
    printerType: "Printer Type",
    noPrinter: "No Printer",
    thermalPrinter: "Thermal Printer (80mm)",
    thermalPrinter58: "Thermal Printer (58mm)",
    usbPrinter: "USB Printer",
    networkPrinter: "Network Printer",
    bluetoothPrinter: "Bluetooth Printer",
    printerIP: "Printer IP Address",
    printerPort: "Port",
    vendorID: "Vendor ID",
    productID: "Product ID",
    receiptCopies: "Receipt Copies",
    autoPrintReceipt: "Automatically print receipt after payment",
    autoPrintKitchen: "Automatically print kitchen tickets",
    testPrinter: "Test Printer",
    scannerSettings: "Barcode Scanner Settings",
    scannerMode: "Scanner Mode",
    usbScanner: "USB Scanner (Keyboard Emulation)",
    bluetoothScanner: "Bluetooth Scanner",
    serialScanner: "Serial/COM Port",
    comPort: "COM Port",
    baudRate: "Baud Rate",
    scannerAddLine: "Add Enter key after scan",
    scannerBeep: "Beep on successful scan",
    testScanner: "Test Scanner",
    lastScan: "Last Scan:",
    addNewCustomer: "Add New Customer",
    emailAddress: "Email Address",
    birthday: "Birthday",
    loyaltyPoints: "Loyalty Points",
    pointsHint: "Customers earn 1 point per 100 KSh spent",
    saveCustomer: "Save Customer",
    name: "Name",
    phone: "Phone",
    email: "Email",
    tier: "Tier",
    totalSpent: "Total Spent",
    loadingCustomers: "Loading customers...",
    addInventoryItem: "Add Inventory Item",
    kilograms: "Kilograms (kg) - Meat, Flour, Sugar",
    grams: "Grams (g) - Spices, Tea Leaves",
    liters: "Liters - Milk, Oil, Juice",
    milliliters: "Milliliters - Soda, Syrup",
    pieces: "Piece - Sausages, Fish, Eggs",
    bunches: "Bunch - Sukuma Wiki, Coriander",
    heads: "Head - Cabbage, Lettuce",
    crates: "Crate - Beers, Sodas (12 pieces)",
    bottles: "Bottle - Soda, Beer, Water",
    packs: "Pack - Sausages, Samosa Pastry",
    meters: "Meter - Mutura Intestines",
    whole: "Whole - Fish, Pineapple, Chicken",
    reorderLevel: "Reorder Level",
    reorderHint: "Minimum stock before warning",
    costPerUnit: "Cost per Unit",
    costHint: "Your purchase price per unit",
    selectItem: "-- Select Item --",
    quantityReceived: "Quantity Received",
    quantityHint: "Enter amount in the item's unit",
    confirmDelete: "Confirm Delete",
    deleteMessage: "Are you sure you want to delete this item?",
    deleteWarning: "This action cannot be undone.",
    delete: "Delete",
    orderSummary: "Order Summary",
    paymentMethod: "Payment Method",
    cash: "Cash",
    card: "Card",
    giftCard: "Gift Card",
    amountTendered: "Amount Tendered",
    changeDue: "Change Due",
    cardNumber: "Card Number",
    expiry: "Expiry",
    cvv: "CVV",
    giftCardNumber: "Gift Card Number",
    addTip: "Add Tip",
    noTip: "No Tip",
    custom: "Custom",
    customTipAmount: "Custom tip amount",
    completePayment: "Complete Payment",
    sessionTimeout: "Session Timeout",
    autoLogoutAfter: "Auto-logout after (minutes)",
    timeoutHint: "User will be automatically logged out after inactivity",
    loginAttempts: "Login Attempts",
    maxFailedAttempts: "Max failed attempts before lockout",
    maxAttemptsHint: "User will be locked out after this many failed attempts",
    lockoutDuration: "Lockout duration (minutes)",
    auditLog: "Audit Log",
    viewAuditLogs: "View Audit Logs",
    clearAuditLogs: "Clear Audit Logs",
    auditLogs: "Audit Logs",
    time: "Time",
    user: "User",
    action: "Action",
    details: "Details",
    ip: "IP",
    exportLogs: "Export Logs",
    changePIN: "Change PIN",
    currentPIN: "Current PIN",
    newPIN: "New PIN",
    confirmNewPIN: "Confirm New PIN",
    updatePIN: "Update PIN",
    printer: "Printer",
    scanner: "Scanner",
    scanning: "Scanning",
    reportType: "Report Type",
    salesReport: "Sales Report",
    inventoryReport: "Inventory Report",
    customerReport: "Customer Report",
    staffReport: "Staff Performance",
    financialReport: "Financial Summary",
    dateRange: "Date Range",
    groupBy: "Group By",
    day: "Day",
    week: "Week",
    month: "Month",
    year: "Year",
    generate: "Generate",
    reset: "Reset",
    revenueOverTime: "Revenue Over Time",
    topProducts: "Top Products",
    detailedData: "Detailed Data",
    print: "Print",
  },
  sw: {
    // Swahili translations
    welcome: "Karibu kwenye Mfumo wako wa POS!",
    setupSubtitle: "Wacha tuanzishe mgahawa wako kwa hatua chache tu",
    adminAccount: "Akaunti ya Msimamizi",
    restaurantInfo: "Taarifa za Mgahawa",
    quickSetup: "Usanidi wa Haraka",
    createAdminAccount: "Unda Akaunti ya Msimamizi",
    adminAccountDesc:
      "Akaunti hii itakuwa na ufikiaji kamili wa vipengele vyote vya mfumo.",
    fullName: "Jina Kamili",
    emailOptional: "Barua pepe (si lazima)",
    "pin6-8Digit": "Nambari ya siri ya tarakimu 6-8",
    confirmPIN: "Thibitisha Nambari ya siri",
    nextStep: "Hatua Inayofuata",
    back: "Nyuma",
    completeSetup: "Kamilisha Usanidi",
    startFresh: "Anza Upya",
    startFreshDesc:
      "Anza na mfumo tupu. Ongeza bidhaa zako na orodha ya bidhaa mwenyewe.",
    loadDemo: "Pakia Data ya Mfano",
    loadDemoDesc:
      "Anza na bidhaa za mfano na orodha ya bidhaa ili kuchunguza mfumo.",
    minimalSetup: "Usanidi Mdogo",
    minimalSetupDesc: "Anza na kategoria za msingi na bidhaa muhimu chache.",
    setupSummary: "Muhtasari wa Usanidi",
    restaurant: "Mgahawa",
    taxRate: "Kiwango cha Kodi",
    setupOption: "Chaguo la Usanidi",
    enterPIN: "Weka nambari yako ya siri ya tarakimu 4",
    login: "Ingia",
    overview: "Muhtasari",
    pointOfSale: "Sehemu ya Mauzo",
    kitchenDisplay: "Maonyesho ya Jikoni",
    inventory: "Orodha ya Bidhaa",
    reports: "Ripoti",
    settings: "Mipangilio",
    refresh: "Fresha",
    todaysSales: "Mauzo ya Leo",
    ordersToday: "Maagizo ya Leo",
    activeTables: "Meza Zinazotumika",
    avgOrderValue: "Thamani ya Wastani ya Agizo",
    salesByHour: "Mauzo kwa Saa",
    selectPeriod: "Chagua kipindi",
    today: "Leo",
    yesterday: "Jana",
    thisWeek: "Wiki Hii",
    salesByCategory: "Mauzo kwa Kategoria",
    topSellingItems: "Bidhaa Zinazouza Zaidi",
    item: "Bidhaa",
    qty: "Idadi",
    revenue: "Mapato",
    noSalesData: "Hakuna data ya mauzo bado",
    lowStockAlerts: "Tahadhari za Bidhaa Chache",
    loadingInventory: "Inapakia orodha ya bidhaa...",
    menuItems: "Bidhaa za Menyu",
    all: "Zote",
    mains: "Kikuu",
    sides: "Kando",
    drinks: "Vinywaji",
    appetizers: "Vitafunwa",
    desserts: "Vitandawazi",
    currentOrder: "Agizo la Sasa",
    addCustomer: "Ongeza Mteja",
    findCustomer: "Tafuta Mteja",
    newCustomer: "Mteja Mpya",
    loyaltyBenefits: "Faida za Uaminifu",
    bronze: "Shaba (pointi 0-499):",
    silver: "Fedha (pointi 500-999):",
    gold: "Dhahabu (pointi 1000+):",
    noDiscount: "Hakuna punguzo",
    fivePercentOff: "Punguzo la 5%",
    tenPercentOff: "Punguzo la 10%",
    orderDetails: "MAELEZO YA AGIZO",
    selectTable: "Chagua meza",
    table: "Meza",
    takeout: "Kuchukua",
    delivery: "Uwasilishaji",
    noItems: "Hakuna bidhaa kwenye agizo",
    subtotal: "Jumla ndogo:",
    loyaltyDiscount: "Punguzo la Uaminifu:",
    tax: "Kodi",
    total: "Jumla:",
    pointsToEarn: "Pointi za kupata:",
    clear: "Futa",
    processPayment: "Chakata Malipo",
    kitchenDisplaySystem: "Mfumo wa Maonyesho ya Jikoni",
    new: "Mpya",
    preparing: "Inatayarishwa",
    ready: "Tayari",
    clearCompleted: "Futa Zilizokamilika",
    inventoryManagement: "Usimamizi wa Orodha ya Bidhaa",
    addItem: "Ongeza Bidhaa",
    receiveStock: "Pokea Bidhaa",
    totalValue: "Thamani ya Jumla",
    lowStock: "Bidhaa Chache",
    stock: "Akiba",
    unit: "Kipimo",
    status: "Hali",
    actions: "Vitendo",
    systemSettings: "⚙️ Mipangilio ya Mfumo",
    userManagement: "Usimamizi wa Watumiaji",
    userManagementDesc:
      "Ongeza, hariri, au ondoa watumiaji wa mfumo. Wape majukumu na ruhusa.",
    manageUsers: "Simamia Watumiaji",
    restaurantInformation: "Taarifa za Mgahawa",
    restaurantInfoDesc:
      "Sasisha jina la mgahawa wako, anwani, maelezo ya mawasiliano, na nembo.",
    editInfo: "Hariri Taarifa",
    menuManagement: "Usimamizi wa Menyu",
    menuManagementDesc:
      "Ongeza, hariri, au ondoa bidhaa na kategoria za menyu.",
    manageMenu: "Simamia Menyu",
    taxSettings: "Mipangilio ya Kodi",
    taxSettingsDesc:
      "Sanidi viwango vya kodi na tumia kwenye maagizo. Kiwango cha sasa:",
    configureTax: "Sanidi Kodi",
    currencySettings: "Mipangilio ya Sarafu",
    currencySettingsDesc:
      "Sanidi alama yako ya sarafu na msimbo. Kwa sasa inatumia",
    changeCurrency: "Badilisha Sarafu",
    languageSettings: "Mipangilio ya Lugha",
    languageSettingsDesc: "Chagua lugha unayopendelea kwa kiolesura cha mfumo.",
    hardwareSettings: "Mipangilio ya Vifaa",
    hardwareSettingsDesc:
      "Sanidi vichapishi, visomaji vya misimbo pau, na vifaa vingine.",
    configureHardware: "Sanidi Vifaa",
    customerManagement: "Usimamizi wa Wateja",
    customerManagementDesc:
      "Simamia wateja, tazama pointi za uaminifu, na historia ya ununuzi.",
    manageCustomers: "Simamia Wateja",
    securitySettings: "Mipangilio ya Usalama",
    securitySettingsDesc:
      "Sanidi chaguo za usalama, tazama kumbukumbu za ukaguzi, na simamia vipindi.",
    backupRestore: "Hifadhi Rudufu na Rejesha",
    backupRestoreDesc: "Hamisha data au rejesha kutoka kwenye hifadhi rudufu.",
    exportData: "Hamisha Data",
    addNewUser: "Ongeza Mtumiaji Mpya",
    role: "Jukumu",
    staff: "Wafanyakazi - POS Pekee",
    cook: "Mpishi - Jikoni Pekee",
    manager: "Meneja - Orodha ya Bidhaa na Ripoti",
    admin: "Msimamizi - Ufikiaji Kamili",
    quickPreview: "Hakikisho la Haraka",
    addUser: "Ongeza Mtumiaji",
    currentUsers: "Watumiaji wa Sasa",
    close: "Funga",
    editUser: "Hariri Mtumiaji",
    pinLeaveBlank: "Nambari ya siri (acha wazi kuweka ile ya sasa)",
    cancel: "Ghairi",
    saveChanges: "Hifadhi Mabadiliko",
    restaurantLogo: "Nembo ya Mgahawa",
    chooseImage: "Chagua Picha",
    remove: "Ondoa",
    logoHint:
      "Ukubwa unaopendekezwa: 200x200px. Ukubwa wa faili: chini ya 2MB.",
    streetAddress: "Anwani ya Mtaa",
    city: "Mji",
    state: "Kaunti",
    zipCode: "Msimbo wa Posta",
    phoneNumber: "Nambari ya Simu",
    addNewMenuItem: "Ongeza Bidhaa Mpya ya Menyu",
    itemName: "Jina la Bidhaa",
    price: "Bei",
    category: "Kategoria",
    addToMenu: "Ongeza kwenye Menyu",
    currentMenuItems: "Bidhaa za Sasa za Menyu",
    currencySymbol: "Alama ya Sarafu",
    symbolHint: "Alama inayoonekana kabla ya bei",
    currencyCode: "Msimbo wa Sarafu",
    codeHint: "Msimbo wa herufi 3 (KES kwa Shilingi ya Kenya)",
    exchangeRate: "Kiwango cha ubadilishaji (1 KES = ?)",
    rateHint: "Vitengo vingapi vya sarafu hii ni sawa na Shilingi 1 ya Kenya",
    quickSelect: "Chagua Haraka na Viwango vya Ubadilishaji:",
    base: "Msingi",
    preview: "Hakikisho (KES 1000):",
    selectLanguage: "Chagua Lugha ya Mfumo",
    translationContributors: "Wachangiaji wa Tafsiri",
    missingTranslations: "Tafsiri Zinazokosekana",
    missingTranslationsHint:
      "Maandishi yoyote ambayo hayajatafsiriwa yataonyeshwa kwa Kiingereza. Unaweza kuchangia tafsiri kwa kuhamisha faili ya lugha.",
    exportLanguageFile: "Hamisha Faili ya Lugha",
    applyLanguage: "Tumia Lugha",
    printerSettings: "Mipangilio ya Kichapishi",
    printerType: "Aina ya Kichapishi",
    noPrinter: "Hakuna Kichapishi",
    thermalPrinter: "Kichapishi cha Joto (80mm)",
    thermalPrinter58: "Kichapishi cha Joto (58mm)",
    usbPrinter: "Kichapishi cha USB",
    networkPrinter: "Kichapishi cha Mtandao",
    bluetoothPrinter: "Kichapishi cha Bluetooth",
    printerIP: "Anwani ya IP ya Kichapishi",
    printerPort: "Bandari",
    vendorID: "Kitambulisho cha Muuzaji",
    productID: "Kitambulisho cha Bidhaa",
    receiptCopies: "Nakala za Stakabadhi",
    autoPrintReceipt: "Chapisha stakabadhi kiotomatiki baada ya malipo",
    autoPrintKitchen: "Chapisha tiketi za jikoni kiotomatiki",
    testPrinter: "Jaribu Kichapishi",
    scannerSettings: "Mipangilio ya Kisoma Misimbo Pau",
    scannerMode: "Hali ya Kisoma",
    usbScanner: "Kisoma cha USB (Uigaji wa Kibodi)",
    bluetoothScanner: "Kisoma cha Bluetooth",
    serialScanner: "Bandari ya Serial/COM",
    comPort: "Bandari ya COM",
    baudRate: "Kiwango cha Baud",
    scannerAddLine: "Ongeza kitufe cha Enter baada ya skanning",
    scannerBeep: "Toa sauti kwenye skanning iliyofanikiwa",
    testScanner: "Jaribu Kisoma",
    lastScan: "Skanning ya Mwisho:",
    addNewCustomer: "Ongeza Mteja Mpya",
    emailAddress: "Anwani ya Barua pepe",
    birthday: "Siku ya Kuzaliwa",
    loyaltyPoints: "Pointi za Uaminifu",
    pointsHint: "Wateja hupata pointi 1 kwa kila KSh 100 wanazotumia",
    saveCustomer: "Hifadhi Mteja",
    name: "Jina",
    phone: "Simu",
    email: "Barua pepe",
    tier: "Daraja",
    totalSpent: "Jumla Iliyotumika",
    loadingCustomers: "Inapakia wateja...",
    addInventoryItem: "Ongeza Bidhaa kwenye Orodha",
    kilograms: "Kilogramu (kg) - Nyama, Unga, Sukari",
    grams: "Gramu (g) - Viungo, Majani ya Chai",
    liters: "Lita - Maziwa, Mafuta, Juisi",
    milliliters: "Mililita - Soda, Sharubati",
    pieces: "Kipande - Soseji, Samaki, Mayai",
    bunches: "Fungu - Sukuma Wiki, Majani ya Mtama",
    heads: "Kichwa - Kabichi, Saladi",
    crates: "Kreti - Bia, Soda (vipande 12)",
    bottles: "Chupa - Soda, Bia, Maji",
    packs: "Pakiti - Soseji, Pastry za Samosa",
    meters: "Mita - Matumbo ya Mutura",
    whole: "Nzima - Samaki, Nanasi, Kuku",
    reorderLevel: "Kiwango cha Kuagiza Tena",
    reorderHint: "Akiba ya chini kabla ya tahadhari",
    costPerUnit: "Gharama kwa Kipimo",
    costHint: "Bei yako ya ununuzi kwa kila kipimo",
    selectItem: "-- Chagua Bidhaa --",
    quantityReceived: "Idadi Iliyopokelewa",
    quantityHint: "Weka idadi katika kipimo cha bidhaa",
    confirmDelete: "Thibitisha Kufuta",
    deleteMessage: "Una uhakika unataka kufuta bidhaa hii?",
    deleteWarning: "Kitendo hakiwezi kutenduliwa.",
    delete: "Futa",
    orderSummary: "Muhtasari wa Agizo",
    paymentMethod: "Njia ya Malipo",
    cash: "Taslimu",
    card: "Kadi",
    giftCard: "Kadi ya Zawadi",
    amountTendered: "Kiasi Kilicholipwa",
    changeDue: "Kiasi cha Kurudishiwa",
    cardNumber: "Nambari ya Kadi",
    expiry: "Mwisho wa Matumizi",
    cvv: "CVV",
    giftCardNumber: "Nambari ya Kadi ya Zawadi",
    addTip: "Ongeza Bakshishi",
    noTip: "Hakuna Bakshishi",
    custom: "Ingiza Kiasi",
    customTipAmount: "Kiasi cha bakshishi",
    completePayment: "Kamilisha Malipo",
    sessionTimeout: "Muda wa Kikao",
    autoLogoutAfter: "Toka kiotomatiki baada ya (dakika)",
    timeoutHint: "Mtumiaji atatolewa kiotomatiki baada ya kutofanya kazi",
    loginAttempts: "Majerabio ya Kuingia",
    maxFailedAttempts:
      "Idadi ya juu ya majaribio yaliyoshindwa kabla ya kufungwa",
    maxAttemptsHint:
      "Mtumiaji atafungwa baada ya majaribio haya mengi kushindwa",
    lockoutDuration: "Muda wa kufungwa (dakika)",
    auditLog: "Kumbukumbu ya Ukaguzi",
    viewAuditLogs: "Tazama Kumbukumbu za Ukaguzi",
    clearAuditLogs: "Futa Kumbukumbu za Ukaguzi",
    auditLogs: "Kumbukumbu za Ukaguzi",
    time: "Muda",
    user: "Mtumiaji",
    action: "Kitendo",
    details: "Maelezo",
    ip: "Anwani ya IP",
    exportLogs: "Hamisha Kumbukumbu",
    changePIN: "Badilisha Nambari ya siri",
    currentPIN: "Nambari ya siri ya Sasa",
    newPIN: "Nambari ya siri Mpya",
    confirmNewPIN: "Thibitisha Nambari ya siri Mpya",
    updatePIN: "Sasisha Nambari ya siri",
    printer: "Kichapishi",
    scanner: "Kisoma",
    scanning: "Inaskana",
    reportType: "Aina ya Ripoti",
    salesReport: "Ripoti ya Mauzo",
    inventoryReport: "Ripoti ya Orodha ya Bidhaa",
    customerReport: "Ripoti ya Wateja",
    staffReport: "Utendaji wa Wafanyakazi",
    financialReport: "Muhtasari wa Kifedha",
    dateRange: "Muda",
    groupBy: "Panga Kwa",
    day: "Siku",
    week: "Wiki",
    month: "Mwezi",
    year: "Mwaka",
    generate: "Tengeneza",
    reset: "Weka Upya",
    revenueOverTime: "Mapato kwa Muda",
    topProducts: "Bidhaa Bora",
    detailedData: "Data ya Kina",
    print: "Chapisha",
  },
  fr: {
    // French translations
    welcome: "Bienvenue dans votre système de point de vente !",
    setupSubtitle: "Configurons votre restaurant en quelques étapes simples",
    adminAccount: "Compte Administrateur",
    restaurantInfo: "Informations du Restaurant",
    quickSetup: "Configuration Rapide",
    createAdminAccount: "Créer un Compte Administrateur",
    adminAccountDesc:
      "Ce compte aura un accès complet à toutes les fonctionnalités du système.",
    fullName: "Nom Complet",
    emailOptional: "Adresse E-mail (optionnelle)",
    "pin6-8Digit": "Code PIN à 6-8 chiffres",
    confirmPIN: "Confirmer le Code PIN",
    nextStep: "Étape Suivante",
    back: "Retour",
    completeSetup: "Terminer la Configuration",
    startFresh: "Commencer à zéro",
    startFreshDesc:
      "Commencez avec un système vide. Ajoutez vos articles de menu et votre inventaire manuellement.",
    loadDemo: "Charger des Données de Démonstration",
    loadDemoDesc:
      "Commencez avec des articles de menu et un inventaire exemples pour explorer le système.",
    minimalSetup: "Configuration Minimale",
    minimalSetupDesc:
      "Commencez avec des catégories de base et quelques articles essentiels.",
    setupSummary: "Résumé de la Configuration",
    restaurant: "Restaurant",
    taxRate: "Taux de Taxe",
    setupOption: "Option de Configuration",
    enterPIN: "Entrez votre code PIN à 4 chiffres",
    login: "Connexion",
    overview: "Aperçu",
    pointOfSale: "Point de Vente",
    kitchenDisplay: "Affichage Cuisine",
    inventory: "Inventaire",
    reports: "Rapports",
    settings: "Paramètres",
    refresh: "Actualiser",
    todaysSales: "Ventes du Jour",
    ordersToday: "Commandes du Jour",
    activeTables: "Tables Actives",
    avgOrderValue: "Valeur Moyenne des Commandes",
    salesByHour: "Ventes par Heure",
    selectPeriod: "Sélectionner la période",
    today: "Aujourd'hui",
    yesterday: "Hier",
    thisWeek: "Cette Semaine",
    salesByCategory: "Ventes par Catégorie",
    topSellingItems: "Articles les Plus Vendus",
    item: "Article",
    qty: "Qté",
    revenue: "Revenu",
    noSalesData: "Pas encore de données de vente",
    lowStockAlerts: "Alertes de Stock Faible",
    loadingInventory: "Chargement de l'inventaire...",
    menuItems: "Articles du Menu",
    all: "Tous",
    mains: "Plats Principaux",
    sides: "Accompagnements",
    drinks: "Boissons",
    appetizers: "Entrées",
    desserts: "Desserts",
    currentOrder: "Commande en Cours",
    addCustomer: "Ajouter un Client",
    findCustomer: "Trouver un Client",
    newCustomer: "Nouveau Client",
    loyaltyBenefits: "Avantages Fidélité",
    bronze: "Bronze (0-499 pts):",
    silver: "Argent (500-999 pts):",
    gold: "Or (1000+ pts):",
    noDiscount: "Pas de réduction",
    fivePercentOff: "5% de réduction",
    tenPercentOff: "10% de réduction",
    orderDetails: "DÉTAILS DE LA COMMANDE",
    selectTable: "Sélectionner la table",
    table: "Table",
    takeout: "À Emporter",
    delivery: "Livraison",
    noItems: "Aucun article dans la commande",
    subtotal: "Sous-total:",
    loyaltyDiscount: "Réduction Fidélité:",
    tax: "Taxe",
    total: "Total:",
    pointsToEarn: "Points à gagner:",
    clear: "Effacer",
    processPayment: "Traiter le Paiement",
    kitchenDisplaySystem: "Système d'Affichage Cuisine",
    new: "Nouveau",
    preparing: "En Préparation",
    ready: "Prêt",
    clearCompleted: "Effacer Terminés",
    inventoryManagement: "Gestion d'Inventaire",
    addItem: "Ajouter un Article",
    receiveStock: "Recevoir du Stock",
    totalValue: "Valeur Totale",
    lowStock: "Stock Faible",
    stock: "Stock",
    unit: "Unité",
    status: "Statut",
    actions: "Actions",
    systemSettings: "⚙️ Paramètres Système",
    userManagement: "Gestion des Utilisateurs",
    userManagementDesc:
      "Ajoutez, modifiez ou supprimez des utilisateurs. Attribuez des rôles et des permissions.",
    manageUsers: "Gérer les Utilisateurs",
    restaurantInformation: "Informations du Restaurant",
    restaurantInfoDesc:
      "Mettez à jour le nom, l'adresse, les coordonnées et le logo de votre restaurant.",
    editInfo: "Modifier les Infos",
    menuManagement: "Gestion du Menu",
    menuManagementDesc:
      "Ajoutez, modifiez ou supprimez des articles et catégories de menu.",
    manageMenu: "Gérer le Menu",
    taxSettings: "Paramètres de Taxe",
    taxSettingsDesc:
      "Configurez les taux de taxe et appliquez-les aux commandes. Taux actuel:",
    configureTax: "Configurer la Taxe",
    currencySettings: "Paramètres de Devise",
    currencySettingsDesc:
      "Configurez votre symbole et code de devise. Utilisation actuelle",
    changeCurrency: "Changer la Devise",
    languageSettings: "Paramètres de Langue",
    languageSettingsDesc:
      "Choisissez votre langue préférée pour l'interface système.",
    hardwareSettings: "Paramètres Matériel",
    hardwareSettingsDesc:
      "Configurez les imprimantes, scanners de codes-barres et autres matériels.",
    configureHardware: "Configurer le Matériel",
    customerManagement: "Gestion des Clients",
    customerManagementDesc:
      "Gérez les clients, consultez les points de fidélité et l'historique des achats.",
    manageCustomers: "Gérer les Clients",
    securitySettings: "Paramètres de Sécurité",
    securitySettingsDesc:
      "Configurez les options de sécurité, consultez les journaux d'audit et gérez les sessions.",
    backupRestore: "Sauvegarde et Restauration",
    backupRestoreDesc:
      "Exportez des données ou restaurez à partir d'une sauvegarde.",
    exportData: "Exporter les Données",
    addNewUser: "Ajouter un Nouvel Utilisateur",
    role: "Rôle",
    staff: "Personnel - POS uniquement",
    cook: "Cuisinier - Cuisine uniquement",
    manager: "Gérant - Inventaire et Rapports",
    admin: "Administrateur - Accès Complet",
    quickPreview: "Aperçu Rapide",
    addUser: "Ajouter un Utilisateur",
    currentUsers: "Utilisateurs Actuels",
    close: "Fermer",
    editUser: "Modifier l'Utilisateur",
    pinLeaveBlank: "Code PIN (laisser vide pour conserver l'actuel)",
    cancel: "Annuler",
    saveChanges: "Enregistrer les Modifications",
    restaurantLogo: "Logo du Restaurant",
    chooseImage: "Choisir une Image",
    remove: "Supprimer",
    logoHint: "Taille recommandée: 200x200px. Taille max du fichier: 2MB.",
    streetAddress: "Adresse",
    city: "Ville",
    state: "État/Comté",
    zipCode: "Code Postal",
    phoneNumber: "Numéro de Téléphone",
    addNewMenuItem: "Ajouter un Nouvel Article au Menu",
    itemName: "Nom de l'Article",
    price: "Prix",
    category: "Catégorie",
    addToMenu: "Ajouter au Menu",
    currentMenuItems: "Articles du Menu Actuels",
    currencySymbol: "Symbole de la Devise",
    symbolHint: "Le symbole qui apparaît avant les prix",
    currencyCode: "Code de la Devise",
    codeHint: "Code à 3 lettres (KES pour Shilling Kenyan)",
    exchangeRate: "Taux de Change (1 KES = ?)",
    rateHint: "Combien d'unités de cette devise équivalent à 1 Shilling Kenyan",
    quickSelect: "Sélection Rapide avec Taux de Change:",
    base: "Base",
    preview: "Aperçu (1000 KES):",
    selectLanguage: "Sélectionner la Langue du Système",
    translationContributors: "Contributeurs de Traduction",
    missingTranslations: "Traductions Manquantes",
    missingTranslationsHint:
      "Tout texte non traduit apparaîtra en anglais par défaut. Vous pouvez contribuer aux traductions en exportant le fichier de langue.",
    exportLanguageFile: "Exporter le Fichier de Langue",
    applyLanguage: "Appliquer la Langue",
    printerSettings: "Paramètres de l'Imprimante",
    printerType: "Type d'Imprimante",
    noPrinter: "Pas d'Imprimante",
    thermalPrinter: "Imprimante Thermique (80mm)",
    thermalPrinter58: "Imprimante Thermique (58mm)",
    usbPrinter: "Imprimante USB",
    networkPrinter: "Imprimante Réseau",
    bluetoothPrinter: "Imprimante Bluetooth",
    printerIP: "Adresse IP de l'Imprimante",
    printerPort: "Port",
    vendorID: "ID du Vendeur",
    productID: "ID du Produit",
    receiptCopies: "Copies du Reçu",
    autoPrintReceipt: "Imprimer automatiquement le reçu après paiement",
    autoPrintKitchen: "Imprimer automatiquement les tickets de cuisine",
    testPrinter: "Tester l'Imprimante",
    scannerSettings: "Paramètres du Scanner de Codes-barres",
    scannerMode: "Mode du Scanner",
    usbScanner: "Scanner USB (Émulation Clavier)",
    bluetoothScanner: "Scanner Bluetooth",
    serialScanner: "Port Série/COM",
    comPort: "Port COM",
    baudRate: "Débit en Baud",
    scannerAddLine: "Ajouter la touche Entrée après scan",
    scannerBeep: "Bip après scan réussi",
    testScanner: "Tester le Scanner",
    lastScan: "Dernier Scan:",
    addNewCustomer: "Ajouter un Nouveau Client",
    emailAddress: "Adresse E-mail",
    birthday: "Date de Naissance",
    loyaltyPoints: "Points de Fidélité",
    pointsHint: "Les clients gagnent 1 point pour 100 KSh dépensés",
    saveCustomer: "Enregistrer le Client",
    name: "Nom",
    phone: "Téléphone",
    email: "E-mail",
    tier: "Niveau",
    totalSpent: "Total Dépensé",
    loadingCustomers: "Chargement des clients...",
    addInventoryItem: "Ajouter un Article à l'Inventaire",
    kilograms: "Kilogrammes (kg) - Viande, Farine, Sucre",
    grams: "Grammes (g) - Épices, Feuilles de Thé",
    liters: "Litres - Lait, Huile, Jus",
    milliliters: "Millilitres - Soda, Sirop",
    pieces: "Pièce - Saucisses, Poissons, Œufs",
    bunches: "Botte - Légumes, Coriandre",
    heads: "Tête - Chou, Laitue",
    crates: "Caisse - Bières, Sodas (12 pièces)",
    bottles: "Bouteille - Soda, Bière, Eau",
    packs: "Paquet - Saucisses, Pâte à Samosa",
    meters: "Mètre - Boyaux pour Mutura",
    whole: "Entier - Poisson, Ananas, Poulet",
    reorderLevel: "Niveau de Réapprovisionnement",
    reorderHint: "Stock minimum avant alerte",
    costPerUnit: "Coût par Unité",
    costHint: "Votre prix d'achat par unité",
    selectItem: "-- Sélectionner un Article --",
    quantityReceived: "Quantité Reçue",
    quantityHint: "Entrez la quantité dans l'unité de l'article",
    confirmDelete: "Confirmer la Suppression",
    deleteMessage: "Êtes-vous sûr de vouloir supprimer cet article ?",
    deleteWarning: "Cette action ne peut pas être annulée.",
    delete: "Supprimer",
    orderSummary: "Résumé de la Commande",
    paymentMethod: "Méthode de Paiement",
    cash: "Espèces",
    card: "Carte",
    giftCard: "Carte Cadeau",
    amountTendered: "Montant Versé",
    changeDue: "Monnaie à Rendre",
    cardNumber: "Numéro de Carte",
    expiry: "Expiration",
    cvv: "CVV",
    giftCardNumber: "Numéro de Carte Cadeau",
    addTip: "Ajouter un Pourboire",
    noTip: "Pas de Pourboire",
    custom: "Personnalisé",
    customTipAmount: "Montant du pourboire",
    completePayment: "Finaliser le Paiement",
    sessionTimeout: "Délai d'Expiration de Session",
    autoLogoutAfter: "Déconnexion automatique après (minutes)",
    timeoutHint:
      "L'utilisateur sera automatiquement déconnecté après inactivité",
    loginAttempts: "Tentatives de Connexion",
    maxFailedAttempts: "Nombre max de tentatives échouées avant verrouillage",
    maxAttemptsHint:
      "L'utilisateur sera verrouillé après ce nombre de tentatives échouées",
    lockoutDuration: "Durée de verrouillage (minutes)",
    auditLog: "Journal d'Audit",
    viewAuditLogs: "Voir les Journaux d'Audit",
    clearAuditLogs: "Effacer les Journaux d'Audit",
    auditLogs: "Journaux d'Audit",
    time: "Heure",
    user: "Utilisateur",
    action: "Action",
    details: "Détails",
    ip: "IP",
    exportLogs: "Exporter les Journaux",
    changePIN: "Changer le Code PIN",
    currentPIN: "Code PIN Actuel",
    newPIN: "Nouveau Code PIN",
    confirmNewPIN: "Confirmer le Nouveau Code PIN",
    updatePIN: "Mettre à Jour le Code PIN",
    printer: "Imprimante",
    scanner: "Scanner",
    scanning: "Scan en cours",
    reportType: "Type de Rapport",
    salesReport: "Rapport de Ventes",
    inventoryReport: "Rapport d'Inventaire",
    customerReport: "Rapport Clients",
    staffReport: "Performance du Personnel",
    financialReport: "Résumé Financier",
    dateRange: "Période",
    groupBy: "Grouper Par",
    day: "Jour",
    week: "Semaine",
    month: "Mois",
    year: "Année",
    generate: "Générer",
    reset: "Réinitialiser",
    revenueOverTime: "Revenus dans le Temps",
    topProducts: "Produits les Plus Vendus",
    detailedData: "Données Détaillées",
    print: "Imprimer",
  },
};

// =============================================
// LANGUAGE FUNCTIONS (NEW)
// =============================================

// Initialize language
function initLanguage() {
  const savedLang = localStorage.getItem("language");
  if (savedLang && languageData[savedLang]) {
    currentLanguage = savedLang;
  }

  // Update language switcher buttons
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.remove("active");
  });
  document.getElementById(`lang-${currentLanguage}`)?.classList.add("active");

  // Apply translations
  applyTranslations();
}

// Switch language
function switchLanguage(lang) {
  if (!languageData[lang]) return;

  currentLanguage = lang;
  localStorage.setItem("language", lang);

  // Update active button
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.remove("active");
  });
  document.getElementById(`lang-${lang}`)?.classList.add("active");

  // Apply translations
  applyTranslations();

  showNotification(
    `Language changed to ${lang === "en" ? "English" : lang === "sw" ? "Kiswahili" : "Français"}`,
    "success",
  );
}

// Apply translations to all elements with data-i18n attribute
function applyTranslations() {
  const elements = document.querySelectorAll("[data-i18n]");
  elements.forEach((element) => {
    const key = element.getAttribute("data-i18n");
    if (languageData[currentLanguage] && languageData[currentLanguage][key]) {
      // For elements that might contain HTML (like buttons with icons)
      if (element.tagName === "BUTTON" || element.tagName === "SPAN") {
        // Preserve existing HTML structure but update text nodes
        const textNode = Array.from(element.childNodes).find(
          (node) =>
            node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== "",
        );
        if (textNode) {
          textNode.textContent = languageData[currentLanguage][key];
        } else {
          element.textContent = languageData[currentLanguage][key];
        }
      } else {
        element.textContent = languageData[currentLanguage][key];
      }
    }
  });

  // Update placeholders
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    const key = element.getAttribute("data-i18n-placeholder");
    if (languageData[currentLanguage] && languageData[currentLanguage][key]) {
      element.placeholder = languageData[currentLanguage][key];
    }
  });
}

// Get translated text
function __(key) {
  return languageData[currentLanguage] && languageData[currentLanguage][key]
    ? languageData[currentLanguage][key]
    : languageData["en"][key] || key;
}

// Open language settings modal
function openLanguageSettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  // Highlight current language option
  document.querySelectorAll(".language-option").forEach((opt) => {
    opt.style.borderColor = "#ddd";
  });
  document.getElementById(`lang-option-${currentLanguage}`).style.borderColor =
    "#3498db";

  document.getElementById("language-settings-modal").style.display = "flex";
}

// Close language settings modal
function closeLanguageSettingsModal() {
  document.getElementById("language-settings-modal").style.display = "none";
}

// Select language in modal
function selectLanguage(lang) {
  document.querySelectorAll(".language-option").forEach((opt) => {
    opt.style.borderColor = "#ddd";
  });
  document.getElementById(`lang-option-${lang}`).style.borderColor = "#3498db";
}

// Save language settings
function saveLanguageSettings() {
  const selectedLang = Array.from(
    document.querySelectorAll(".language-option"),
  ).findIndex((opt) => opt.style.borderColor === "rgb(52, 152, 219)");

  const langs = ["en", "sw", "fr"];
  if (selectedLang >= 0) {
    switchLanguage(langs[selectedLang]);
  }

  closeLanguageSettingsModal();
  showNotification("Language updated successfully", "success");
}

// Export language file for translation
function exportLanguageFile() {
  const langData = languageData[currentLanguage];
  const blob = new Blob([JSON.stringify(langData, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `translations-${currentLanguage}.json`;
  a.click();

  showNotification("Language file exported", "success");
}

// Set default language (from settings)
function setDefaultLanguage(lang) {
  switchLanguage(lang);
  showNotification(
    `Default language set to ${lang === "en" ? "English" : lang === "sw" ? "Kiswahili" : "Français"}`,
    "success",
  );
}

// =============================================
// HARDWARE INTEGRATION (NEW)
// =============================================

let hardwareSettings = {
  printer: {
    type: "none",
    ip: "",
    port: 9100,
    vid: "",
    pid: "",
    copies: 1,
    autoPrintReceipt: true,
    autoPrintKitchen: true,
  },
  scanner: {
    mode: "usb",
    port: "COM1",
    baud: 9600,
    addEnter: true,
    beep: true,
  },
};

// Load hardware settings
function loadHardwareSettings() {
  const saved = localStorage.getItem("hardwareSettings");
  if (saved) {
    try {
      hardwareSettings = JSON.parse(saved);
    } catch (e) {
      console.error("Failed to load hardware settings");
    }
  }

  updateHardwareStatus();
}

// Save hardware settings
function saveHardwareSettings() {
  hardwareSettings.printer.type = document.getElementById("printer-type").value;
  hardwareSettings.printer.ip =
    document.getElementById("printer-ip")?.value || "";
  hardwareSettings.printer.port = parseInt(
    document.getElementById("printer-port")?.value || "9100",
  );
  hardwareSettings.printer.vid =
    document.getElementById("printer-vid")?.value || "";
  hardwareSettings.printer.pid =
    document.getElementById("printer-pid")?.value || "";
  hardwareSettings.printer.copies = parseInt(
    document.getElementById("receipt-copies").value,
  );
  hardwareSettings.printer.autoPrintReceipt =
    document.getElementById("auto-print-receipt").checked;
  hardwareSettings.printer.autoPrintKitchen =
    document.getElementById("auto-print-kitchen").checked;

  hardwareSettings.scanner.mode = document.getElementById("scanner-mode").value;
  hardwareSettings.scanner.port =
    document.getElementById("scanner-port")?.value || "COM1";
  hardwareSettings.scanner.baud = parseInt(
    document.getElementById("scanner-baud")?.value || "9600",
  );
  hardwareSettings.scanner.addEnter =
    document.getElementById("scanner-add-line").checked;
  hardwareSettings.scanner.beep =
    document.getElementById("scanner-beep").checked;

  localStorage.setItem("hardwareSettings", JSON.stringify(hardwareSettings));

  updateHardwareStatus();
  closeHardwareSettingsModal();
  showNotification("Hardware settings saved", "success");
}

// Update hardware status indicators
function updateHardwareStatus() {
  const printerStatus = document.getElementById("printer-status");
  const scannerStatus = document.getElementById("scanner-status");

  // Load saved hardware settings
  const savedHardware = localStorage.getItem("hardwareSettings");
  if (savedHardware) {
    try {
      const settings = JSON.parse(savedHardware);

      if (printerStatus) {
        if (settings.printer && settings.printer.type !== "none") {
          printerStatus.className = "printer-status connected";
          printerStatus.title = `Printer: ${settings.printer.type}`;
          printerStatus.innerHTML = `<i class="fas fa-print"></i> <span>${__("printer")}: ${settings.printer.type}</span>`;
        } else {
          printerStatus.className = "printer-status disconnected";
          printerStatus.title = "No printer configured";
          printerStatus.innerHTML = `<i class="fas fa-print"></i> <span>${__("printer")}: ${__("Not Configured")}</span>`;
        }
      }

      if (scannerStatus) {
        if (settings.scanner && settings.scanner.mode !== "none") {
          scannerStatus.className = "scanner-status connected";
          scannerStatus.title = `Scanner: ${settings.scanner.mode}`;
          scannerStatus.innerHTML = `<i class="fas fa-qrcode"></i> <span>${__("scanner")}: ${settings.scanner.mode}</span>`;
        } else {
          scannerStatus.className = "scanner-status disconnected";
          scannerStatus.title = "No scanner configured";
          scannerStatus.innerHTML = `<i class="fas fa-qrcode"></i> <span>${__("scanner")}: ${__("Not Configured")}</span>`;
        }
      }
    } catch (e) {
      console.error("Error parsing hardware settings:", e);
    }
  } else {
    // Default disconnected state
    if (printerStatus) {
      printerStatus.className = "printer-status disconnected";
      printerStatus.innerHTML = `<i class="fas fa-print"></i> <span>${__("printer")}: ${__("Not Configured")}</span>`;
    }
    if (scannerStatus) {
      scannerStatus.className = "scanner-status disconnected";
      scannerStatus.innerHTML = `<i class="fas fa-qrcode"></i> <span>${__("scanner")}: ${__("Not Configured")}</span>`;
    }
  }
}

// Open hardware settings modal
function openHardwareSettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  // Load current settings into form
  document.getElementById("printer-type").value = hardwareSettings.printer.type;
  document.getElementById("printer-ip").value = hardwareSettings.printer.ip;
  document.getElementById("printer-port").value = hardwareSettings.printer.port;
  document.getElementById("printer-vid").value = hardwareSettings.printer.vid;
  document.getElementById("printer-pid").value = hardwareSettings.printer.pid;
  document.getElementById("receipt-copies").value =
    hardwareSettings.printer.copies;
  document.getElementById("auto-print-receipt").checked =
    hardwareSettings.printer.autoPrintReceipt;
  document.getElementById("auto-print-kitchen").checked =
    hardwareSettings.printer.autoPrintKitchen;

  document.getElementById("scanner-mode").value = hardwareSettings.scanner.mode;
  document.getElementById("scanner-port").value = hardwareSettings.scanner.port;
  document.getElementById("scanner-baud").value = hardwareSettings.scanner.baud;
  document.getElementById("scanner-add-line").checked =
    hardwareSettings.scanner.addEnter;
  document.getElementById("scanner-beep").checked =
    hardwareSettings.scanner.beep;

  updatePrinterSettings();
  updateScannerMode();

  document.getElementById("hardware-settings-modal").style.display = "flex";
}

// Close hardware settings modal
function closeHardwareSettingsModal() {
  document.getElementById("hardware-settings-modal").style.display = "none";
}

// Update printer settings based on type
function updatePrinterSettings() {
  const type = document.getElementById("printer-type").value;
  const networkSettings = document.getElementById("printer-network-settings");
  const usbSettings = document.getElementById("printer-usb-settings");
  const bluetoothSettings = document.getElementById(
    "printer-bluetooth-settings",
  );
  const thermalSettings = document.getElementById("printer-thermal-settings");

  // Hide all settings panels first
  if (networkSettings) networkSettings.style.display = "none";
  if (usbSettings) usbSettings.style.display = "none";
  if (bluetoothSettings) bluetoothSettings.style.display = "none";
  if (thermalSettings) thermalSettings.style.display = "none";

  // Show relevant settings based on printer type
  switch (type) {
    case "network":
      if (networkSettings) networkSettings.style.display = "block";
      break;
    case "usb":
      if (usbSettings) usbSettings.style.display = "block";
      break;
    case "bluetooth":
      if (bluetoothSettings) bluetoothSettings.style.display = "block";
      break;
    case "thermal":
    case "thermal-58":
      if (thermalSettings) thermalSettings.style.display = "block";
      break;
  }

  // Save current selection to localStorage
  const printerSettings = {
    type: type,
    ip: document.getElementById("printer-ip")?.value || "",
    port: document.getElementById("printer-port")?.value || 9100,
    vid: document.getElementById("printer-vid")?.value || "",
    pid: document.getElementById("printer-pid")?.value || "",
    copies: parseInt(document.getElementById("receipt-copies")?.value || 1),
    autoPrintReceipt:
      document.getElementById("auto-print-receipt")?.checked || false,
    autoPrintKitchen:
      document.getElementById("auto-print-kitchen")?.checked || false,
  };

  localStorage.setItem("printerSettings", JSON.stringify(printerSettings));

  // Update hardware settings globally
  if (typeof hardwareSettings !== "undefined") {
    hardwareSettings.printer = printerSettings;
    localStorage.setItem("hardwareSettings", JSON.stringify(hardwareSettings));
  }

  console.log(`✅ Printer settings updated: ${type}`);
}

// Add Bluetooth settings UI update
function updateBluetoothPrinterSettings() {
  const deviceSelect = document.getElementById("bluetooth-device-select");
  if (deviceSelect && navigator.bluetooth) {
    deviceSelect.innerHTML =
      '<option value="">-- Select Bluetooth Device --</option>';
  }
}

// Add thermal printer paper size settings
function updateThermalPrinterSettings() {
  const paperSize =
    document.getElementById("printer-type").value === "thermal-58"
      ? "58mm"
      : "80mm";
  const paperSizeDisplay = document.getElementById("paper-size-display");
  if (paperSizeDisplay) {
    paperSizeDisplay.textContent = paperSize;
  }
}

// Update scanner mode
function updateScannerMode() {
  const mode = document.getElementById("scanner-mode").value;
  const serialSettings = document.getElementById("scanner-serial-settings");
  const usbSettings = document.getElementById("scanner-usb-settings");
  const bluetoothSettings = document.getElementById(
    "scanner-bluetooth-settings",
  );

  // Hide all settings panels
  if (serialSettings) serialSettings.style.display = "none";
  if (usbSettings) usbSettings.style.display = "none";
  if (bluetoothSettings) bluetoothSettings.style.display = "none";

  // Show relevant settings
  switch (mode) {
    case "serial":
      if (serialSettings) serialSettings.style.display = "block";
      break;
    case "usb":
      if (usbSettings) usbSettings.style.display = "block";
      // Attempt to auto-connect USB scanner
      if (typeof connectUSBScanner === "function") {
        setTimeout(() => connectUSBScanner(), 500);
      }
      break;
    case "bluetooth":
      if (bluetoothSettings) bluetoothSettings.style.display = "block";
      // Scan for Bluetooth devices
      scanForBluetoothScanners();
      break;
  }

  // Save scanner settings to localStorage
  const scannerSettings = {
    mode: mode,
    port: document.getElementById("scanner-port")?.value || "COM1",
    baud: parseInt(document.getElementById("scanner-baud")?.value || 9600),
    addEnter: document.getElementById("scanner-add-line")?.checked || true,
    beep: document.getElementById("scanner-beep")?.checked || true,
    autoConnect:
      document.getElementById("scanner-auto-connect")?.checked || false,
  };

  localStorage.setItem("scannerSettings", JSON.stringify(scannerSettings));

  // Update hardware settings globally
  if (typeof hardwareSettings !== "undefined") {
    hardwareSettings.scanner = scannerSettings;
    localStorage.setItem("hardwareSettings", JSON.stringify(hardwareSettings));
  }

  console.log(`✅ Scanner mode updated: ${mode}`);
}

// Bluetooth scanner scanning function
async function scanForBluetoothScanners() {
  if (!navigator.bluetooth) {
    console.warn("Web Bluetooth API not supported");
    showNotification("Bluetooth not supported in this browser", "warning");
    return;
  }

  try {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: false,
      filters: [
        { services: ["battery_service"] },
        { namePrefix: "Scanner" },
        { namePrefix: "BCR" },
        { namePrefix: "HID" },
      ],
      optionalServices: ["device_information"],
    });

    console.log("Bluetooth scanner selected:", device.name);
    showNotification(`Scanner connected: ${device.name}`, "success");

    // Save scanner info
    localStorage.setItem("bluetoothScannerName", device.name);
    localStorage.setItem("bluetoothScannerId", device.id);

    // Update UI
    const deviceSelect = document.getElementById("bluetooth-scanner-select");
    if (deviceSelect) {
      const option = document.createElement("option");
      option.value = device.id;
      option.textContent = device.name;
      option.selected = true;
      deviceSelect.appendChild(option);
    }
  } catch (error) {
    console.error("Bluetooth scanner selection error:", error);
    if (error.name !== "NotFoundError") {
      showNotification("Failed to connect Bluetooth scanner", "error");
    }
  }
}

// Test printer
function testPrinter() {
  showNotification("Testing printer...", "info");

  // Simulate printer test
  setTimeout(() => {
    if (Math.random() > 0.3) {
      // 70% success rate for demo
      showNotification("Printer test successful!", "success");
      if (hardwareSettings.printer.autoPrintReceipt) {
        printTestPage();
      }
    } else {
      showNotification("Printer test failed. Check connection.", "error");
    }
  }, 1500);
}

// Print test page
async function printTestPage() {
  const restaurant = await getRestaurantInfo();

  const fullAddress = [
    restaurant.address,
    restaurant.city,
    restaurant.state,
    restaurant.zip,
  ]
    .filter((part) => part && part.trim() !== "")
    .join(", ");

  const testContent = `
        <div style="font-family: 'Courier New', monospace; padding: 20px;">
            <div style="text-align: center;">
                <h2 style="margin: 0; font-size: 24px;">${escapeHtml(restaurant.name || "Restaurant Name")}</h2>
                ${fullAddress ? `<p style="margin: 5px 0;">${escapeHtml(fullAddress)}</p>` : ""}
                ${restaurant.phone ? `<p style="margin: 5px 0;">${escapeHtml(restaurant.phone)}</p>` : ""}
            </div>
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            <p><strong>Printer Test Page</strong></p>
            <p>Date: ${new Date().toLocaleString()}</p>
            <p>Printer Type: ${hardwareSettings.printer.type}</p>
            <p>Connection: ${hardwareSettings.printer.type === "network" ? hardwareSettings.printer.ip : "USB"}</p>
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            <p style="text-align: center;">✅ Printer is working correctly!</p>
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            <p style="text-align: center; font-size: 12px;">${escapeHtml(restaurant.name)}</p>
        </div>
    `;

  const printWindow = window.open("", "_blank", "width=400,height=300");
  if (printWindow) {
    printWindow.document.write(testContent);
    printWindow.document.close();
    printWindow.print();
    setTimeout(() => printWindow.close(), 500);
  }
}

// Test scanner
function testScanner() {
  showNotification("Scanner ready. Please scan a barcode...", "info");

  // Focus barcode input for testing
  const barcodeInput = document.getElementById("barcode-input");
  if (barcodeInput) {
    barcodeInput.focus();
    barcodeInput.value = "";
  }
}

// Handle barcode scan
function handleBarcodeScan(barcode) {
  if (!barcode) return;

  // Play beep if enabled
  if (hardwareSettings.scanner.beep) {
    const audio = new Audio(
      "data:audio/wav;base64,UklGRlwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVQAAACEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhIQ=",
    );
    audio.play().catch((e) => console.log("Beep failed"));
  }

  // Show last scan
  const lastScan = document.getElementById("last-scan-code");
  const testResult = document.getElementById("scanner-test-result");
  if (lastScan && testResult) {
    lastScan.textContent = barcode;
    testResult.style.display = "block";
  }

  // Try to find item by barcode (assuming items have barcode field)
  const item = menuItems.find((i) => i.barcode === barcode);
  if (item) {
    addToCart(item.id);
    showNotification(`Scanned: ${item.name}`, "success");
  } else {
    // If not found, search by name or show option to add
    const searchInput = document.getElementById("menu-search");
    if (searchInput) {
      searchInput.value = barcode;
      searchMenu();
    }
    showNotification(`Barcode scanned: ${barcode}`, "info");
  }
}

// =============================================
// USB SCANNER DETECTION WITH WebUSB API
// =============================================

let usbScannerDevice = null;
let usbScannerConnected = false;

// Common USB scanner vendor IDs
const SCANNER_VENDORS = [
  0x0416, // Honeywell/Metrologic
  0x05e0, // Symbol/Motorola/Zebra
  0x0c2e, // Metrologic
  0x1a86, // QinHeng (generic)
  0x10c4, // Silicon Labs
  0x067b, // Prolific
  0x04b4, // Cypress
  0x046d, // Logitech
  0x0a5c, // Broadcom
  0x0bda, // Realtek
];

// Request USB scanner connection
async function connectUSBScanner() {
  if (!("usb" in navigator)) {
    showNotification(
      "WebUSB not supported. Please use Chrome/Edge with HTTPS.",
      "error",
    );
    return false;
  }

  try {
    const device = await navigator.usb.requestDevice({
      filters: SCANNER_VENDORS.map((vid) => ({ vendorId: vid })),
    });

    await device.open();

    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    await device.claimInterface(0);

    // Set up data transfer
    await device.controlTransferOut({
      requestType: "class",
      recipient: "interface",
      request: 0x22,
      value: 0x01,
      index: 0x02,
    });

    usbScannerDevice = device;
    usbScannerConnected = true;

    // Start reading data
    readScannerData(device);

    // Update UI
    updateScannerStatus(true, device.productName);

    // Save connection state
    localStorage.setItem("scannerConnected", "true");
    localStorage.setItem("scannerVendorId", device.vendorId);
    localStorage.setItem("scannerProductId", device.productId);

    showNotification(`✅ Scanner connected: ${device.productName}`, "success");

    // Update hardware settings
    if (window.hardwareSettings) {
      hardwareSettings.scanner.mode = "usb";
      hardwareSettings.scanner.vendorId = device.vendorId;
      hardwareSettings.scanner.productId = device.productId;
      localStorage.setItem(
        "hardwareSettings",
        JSON.stringify(hardwareSettings),
      );
    }

    return true;
  } catch (error) {
    console.error("Scanner connection error:", error);
    showNotification("Scanner connection failed: " + error.message, "error");
    return false;
  }
}

// Read data from USB scanner
async function readScannerData(device) {
  const decoder = new TextDecoder("ascii");
  let buffer = "";

  try {
    while (device.opened) {
      const result = await device.transferIn(1, 64);
      const data = decoder.decode(result.data);

      // Accumulate data until we have a complete barcode
      buffer += data;

      // Look for terminator characters (CR, LF, or null)
      if (
        buffer.includes("\r") ||
        buffer.includes("\n") ||
        buffer.includes("\x00")
      ) {
        // Extract barcode (remove control characters)
        let barcode = buffer.replace(/[\x00-\x1F]/g, "").trim();
        buffer = "";

        if (barcode) {
          console.log("📷 Scanned:", barcode);

          // Trigger barcode event
          const event = new CustomEvent("scannerData", { detail: barcode });
          document.dispatchEvent(event);

          // Process the barcode
          handleBarcodeScan(barcode);
        }
      }
    }
  } catch (error) {
    if (error.name !== "NotFoundError") {
      console.error("Scanner read error:", error);
    }
    usbScannerConnected = false;
    updateScannerStatus(false);
  }
}

// Disconnect USB scanner
async function disconnectUSBScanner() {
  if (usbScannerDevice && usbScannerDevice.opened) {
    try {
      await usbScannerDevice.close();
      console.log("USB Scanner disconnected");
    } catch (error) {
      console.error("Error disconnecting scanner:", error);
    }
  }
  usbScannerDevice = null;
  usbScannerConnected = false;
  updateScannerStatus(false);
  localStorage.setItem("scannerConnected", "false");
  showNotification("Scanner disconnected", "info");
}

// Update scanner status in UI
function updateScannerStatus(connected, deviceName = "") {
  const scannerStatus = document.getElementById("scanner-status");
  const barcodeInput = document.getElementById("barcode-input");

  if (scannerStatus) {
    if (connected) {
      scannerStatus.className = "scanner-status connected";
      scannerStatus.innerHTML = `<i class="fas fa-qrcode"></i> <span>${deviceName || "Scanner Ready"}</span>`;
    } else {
      scannerStatus.className = "scanner-status disconnected";
      scannerStatus.innerHTML =
        '<i class="fas fa-qrcode"></i> <span>Scanner Disconnected</span>';
    }
  }

  if (barcodeInput) {
    if (connected) {
      barcodeInput.style.borderColor = "#27ae60";
      barcodeInput.style.backgroundColor = "#e8f5e9";
      barcodeInput.placeholder = "Scanner ready - Scan barcode...";
    } else {
      barcodeInput.style.borderColor = "#e74c3c";
      barcodeInput.style.backgroundColor = "#ffebee";
      barcodeInput.placeholder =
        "Scanner disconnected - Type or click to connect";
    }
  }
}

// Test scanner
async function testScannerHardware() {
  if (usbScannerConnected && usbScannerDevice) {
    showNotification("Scanner is connected. Please scan a barcode...", "info");

    // Set up one-time listener
    const handler = (event) => {
      showNotification(
        `✅ Scanner test successful! Scanned: ${event.detail}`,
        "success",
      );
      document.removeEventListener("scannerData", handler);
    };

    document.addEventListener("scannerData", handler, { once: true });

    // Timeout after 10 seconds
    setTimeout(() => {
      document.removeEventListener("scannerData", handler);
    }, 10000);
  } else {
    // Fallback to keyboard input test
    showNotification(
      "Scanner not connected. Please scan a barcode with the input field focused...",
      "info",
    );

    const barcodeInput = document.getElementById("barcode-input");
    if (barcodeInput) {
      barcodeInput.focus();
      barcodeInput.value = "";

      const handler = (e) => {
        if (e.key === "Enter" && barcodeInput.value) {
          showNotification(
            `✅ Test successful! Scanned: ${barcodeInput.value}`,
            "success",
          );
          barcodeInput.value = "";
          barcodeInput.removeEventListener("keyup", handler);
        }
      };

      barcodeInput.addEventListener("keyup", handler);

      setTimeout(() => {
        barcodeInput.removeEventListener("keyup", handler);
      }, 30000);
    }
  }
}

// Auto-reconnect on page load if previously connected
async function autoReconnectScanner() {
  const wasConnected = localStorage.getItem("scannerConnected") === "true";
  if (wasConnected && "usb" in navigator) {
    try {
      const devices = await navigator.usb.getDevices();
      const savedVid = parseInt(localStorage.getItem("scannerVendorId"), 10);
      const savedPid = parseInt(localStorage.getItem("scannerProductId"), 10);

      const savedDevice = devices.find(
        (d) => d.vendorId === savedVid && d.productId === savedPid,
      );

      if (savedDevice) {
        await connectUSBScanner();
      }
    } catch (error) {
      console.error("Auto-reconnect failed:", error);
    }
  }
}

// Override testScanner function
const originalTestScanner = window.testScanner;
window.testScanner = function () {
  testScannerHardware();
};

// Enhanced hardware settings modal
const originalOpenHardwareSettings = window.openHardwareSettings;
window.openHardwareSettings = function () {
  originalOpenHardwareSettings();

  // Add scanner connection buttons if not already present
  setTimeout(() => {
    const modal = document.getElementById("hardware-settings-modal");
    const scannerSection = modal?.querySelector(".modal-body");

    if (scannerSection && !document.getElementById("scanner-connect-buttons")) {
      const buttonDiv = document.createElement("div");
      buttonDiv.id = "scanner-connect-buttons";
      buttonDiv.style.marginBottom = "20px";
      buttonDiv.style.display = "flex";
      buttonDiv.style.gap = "10px";
      buttonDiv.style.flexWrap = "wrap";

      const connectBtn = document.createElement("button");
      connectBtn.className = "btn btn-primary";
      connectBtn.style.marginTop = "15px";
      connectBtn.innerHTML = '<i class="fas fa-plug"></i> Connect USB Scanner';
      connectBtn.onclick = connectUSBScanner;

      const disconnectBtn = document.createElement("button");
      disconnectBtn.className = "btn btn-danger";
      disconnectBtn.style.marginTop = "15px";
      disconnectBtn.innerHTML =
        '<i class="fas fa-unlink"></i> Disconnect Scanner';
      disconnectBtn.onclick = disconnectUSBScanner;

      const testBtn = document.createElement("button");
      testBtn.className = "btn btn-secondary";
      testBtn.style.marginTop = "15px";
      testBtn.innerHTML = '<i class="fas fa-qrcode"></i> Test Scanner';
      testBtn.onclick = testScannerHardware;

      buttonDiv.appendChild(connectBtn);
      buttonDiv.appendChild(disconnectBtn);
      buttonDiv.appendChild(testBtn);

      // Find scanner settings section
      const scannerHeader = Array.from(
        scannerSection.querySelectorAll("h4"),
      ).find((h) => h.textContent.includes("Barcode Scanner"));

      if (scannerHeader) {
        scannerHeader.insertAdjacentElement("afterend", buttonDiv);
      } else {
        scannerSection.insertBefore(buttonDiv, scannerSection.firstChild);
      }

      // Update status display
      updateScannerStatus(usbScannerConnected);
    }
  }, 100);
};

// Initialize scanner on page load
document.addEventListener("DOMContentLoaded", function () {
  setTimeout(autoReconnectScanner, 2000);
});

// Add event listener for barcode input (keyboard fallback)
document.addEventListener("DOMContentLoaded", function () {
  const barcodeInput = document.getElementById("barcode-input");
  if (barcodeInput) {
    barcodeInput.addEventListener("keyup", function (e) {
      if (e.key === "Enter" && this.value) {
        handleBarcodeScan(this.value);
        this.value = "";
      }
    });
  }
});

// =============================================
// ENHANCED REPORTING FUNCTIONS - FINAL FIXED VERSION
// =============================================

let reportCharts = {
  revenue: null,
  products: null,
};

let reportData = {
  currentPage: 1,
  pageSize: 20,
  totalPages: 1,
  data: [],
};

// Initialize report date inputs
function initReportFilters() {
  const today = new Date();
  const startDate = new Date();
  startDate.setDate(today.getDate() - 30);

  const endDateInput = document.getElementById("end-date");
  const startDateInput = document.getElementById("start-date");

  if (endDateInput) endDateInput.value = today.toISOString().split("T")[0];
  if (startDateInput)
    startDateInput.value = startDate.toISOString().split("T")[0];
}

// Update report filters based on type
function updateReportFilters() {
  const type = document.getElementById("report-type").value;
  const groupBy = document.getElementById("group-by");

  if (!groupBy) return;

  // Adjust group by options based on report type
  if (type === "inventory") {
    groupBy.innerHTML = `
            <option value="category" data-i18n="category">Category</option>
            <option value="supplier" data-i18n="supplier">Supplier</option>
            <option value="location" data-i18n="location">Location</option>
        `;
  } else if (type === "customers") {
    groupBy.innerHTML = `
            <option value="tier" data-i18n="tier">Tier</option>
            <option value="location" data-i18n="location">Location</option>
            <option value="acquisition" data-i18n="acquisition">Acquisition Date</option>
        `;
  } else {
    groupBy.innerHTML = `
            <option value="day" data-i18n="day">Day</option>
            <option value="week" data-i18n="week">Week</option>
            <option value="month" data-i18n="month">Month</option>
            <option value="year" data-i18n="year">Year</option>
        `;
  }

  applyTranslations();
}

// Group sales data by period
function groupSalesByPeriod(salesData, groupBy) {
  const grouped = new Map();

  salesData.forEach((sale) => {
    const date = new Date(sale.timestamp);
    let key;
    let label;

    if (groupBy === "day") {
      key = date.toISOString().split("T")[0];
      label = key;
    } else if (groupBy === "week") {
      // Get week number
      const weekStart = new Date(date);
      weekStart.setDate(date.getDate() - date.getDay());
      key = weekStart.toISOString().split("T")[0];
      label = `Week of ${key}`;
    } else if (groupBy === "month") {
      key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      label = date.toLocaleDateString("default", {
        month: "long",
        year: "numeric",
      });
    } else if (groupBy === "year") {
      key = date.getFullYear().toString();
      label = key;
    } else {
      key = date.toISOString().split("T")[0];
      label = key;
    }

    if (!grouped.has(key)) {
      grouped.set(key, {
        date: label,
        orders: 0,
        total: 0,
        items: 0,
      });
    }

    const group = grouped.get(key);
    group.orders++;
    group.total += sale.total || 0;
    group.items += Array.isArray(sale.items) ? sale.items.length : 0;
  });

  // Convert to array and sort by date
  return Array.from(grouped.values()).sort((a, b) => {
    return new Date(a.date) - new Date(b.date);
  });
}

// Render report table with grouping
function renderReportTableWithGrouping(groupedData) {
  const tableBody = document.getElementById("report-table-body");
  const tableHeader = document.getElementById("report-table-header");

  if (!tableBody) return;

  // Update header
  if (tableHeader) {
    const groupBy = document.getElementById("group-by")?.value || "day";
    let periodLabel = "";

    if (groupBy === "day") periodLabel = "Day";
    else if (groupBy === "week") periodLabel = "Week";
    else if (groupBy === "month") periodLabel = "Month";
    else if (groupBy === "year") periodLabel = "Year";

    tableHeader.innerHTML = `
            <tr>
                <th class="text-left">${periodLabel}</th>
                <th class="text-center">Orders</th>
                <th class="text-center">Items Sold</th>
                <th class="text-right">Total Revenue</th>
            </tr>
        `;
  }

  if (!groupedData || groupedData.length === 0) {
    tableBody.innerHTML =
      '<tr><td colspan="4" class="loading">No data to display</td></tr>';
    return;
  }

  let html = "";
  let totalOrders = 0;
  let totalItems = 0;
  let totalRevenue = 0;

  groupedData.forEach((group) => {
    totalOrders += group.orders;
    totalItems += group.items;
    totalRevenue += group.total;

    html += `
            <tr>
                <td class="text-left"><strong>${escapeHtml(group.date)}</strong></td>
                <td class="text-center">${group.orders}</td>
                <td class="text-center">${group.items}</td>
                <td class="text-right">${formatPrice(group.total)}</td>
            </tr>
        `;
  });

  // Add total row
  html += `
        <tr class="total-row">
            <td class="text-left"><strong>Total</strong></td>
            <td class="text-center"><strong>${totalOrders}</strong></td>
            <td class="text-center"><strong>${totalItems}</strong></td>
            <td class="text-right"><strong>${formatPrice(totalRevenue)}</strong></td>
        </tr>
    `;

  tableBody.innerHTML = html;
}

// Load real report data from database
async function loadReportData(type, startDate, endDate, groupBy) {
  const salesData = await getSalesData();
  const customers = JSON.parse(localStorage.getItem("customers") || "[]");

  if (!salesData || salesData.length === 0) {
    return {
      totalSales: 0,
      totalOrders: 0,
      avgOrderValue: 0,
      uniqueCustomers: 0,
      totalCustomers: customers.length,
      salesData: [],
      categoryData: [],
      productData: [],
    };
  }

  // Filter by date range
  const start = new Date(startDate);
  const end = new Date(endDate);
  end.setHours(23, 59, 59, 999);

  const filtered = salesData.filter((sale) => {
    if (!sale.timestamp) return false;
    const saleDate = new Date(sale.timestamp);
    return saleDate >= start && saleDate <= end;
  });

  // Store filtered data for table display
  reportData.data = filtered.map((sale) => {
    // Find customer name from customers list if available
    let customerName = "Walk-in";
    if (sale.customer && sale.customer.id) {
      const customer = customers.find((c) => c.id === sale.customer.id);
      if (customer) {
        customerName = customer.name;
      } else if (sale.customer.name) {
        customerName = sale.customer.name;
      }
    }

    return {
      date: sale.date || new Date(sale.timestamp).toLocaleDateString(),
      order: `#${sale.id}`,
      customer: customerName,
      customerId: sale.customer?.id || null,
      items: Array.isArray(sale.items) ? sale.items.length : 0,
      total: sale.total || 0,
      payment: sale.paymentMethod || "Cash",
    };
  });

  reportData.totalPages = Math.ceil(
    reportData.data.length / reportData.pageSize,
  );
  reportData.currentPage = 1;

  // Calculate summary stats
  const totalSales = filtered.reduce((sum, sale) => sum + (sale.total || 0), 0);
  const totalOrders = filtered.length;
  const avgOrderValue = totalOrders > 0 ? totalSales / totalOrders : 0;

  // Calculate unique customers from the filtered sales data
  // This counts customers that made purchases in the selected period
  const uniqueCustomerIds = new Set();
  filtered.forEach((sale) => {
    if (sale.customer && sale.customer.id) {
      uniqueCustomerIds.add(sale.customer.id);
    }
  });
  const uniqueCustomers = uniqueCustomerIds.size;

  // Calculate category data
  const categoryRevenue = calculateCategoryRevenue(filtered);

  // Calculate product data based on menu items only
  const productRevenue = calculateProductRevenueFromMenu(filtered);

  return {
    totalSales,
    totalOrders,
    avgOrderValue,
    uniqueCustomers,
    totalCustomers: customers.length, // Total customers in the system
    salesData: filtered,
    categoryData: categoryRevenue,
    productData: productRevenue,
  };
}

// Calculate revenue by category from real sales data
function calculateCategoryRevenue(salesData) {
  const categoryMap = new Map();
  const categories = ["Mains", "Drinks", "Appetizers", "Sides", "Desserts"];
  categories.forEach((cat) => categoryMap.set(cat, 0));

  const menuItemsList = JSON.parse(localStorage.getItem("menuItems") || "[]");
  const itemCategoryMap = {};
  menuItemsList.forEach((item) => {
    if (item && item.name) {
      itemCategoryMap[item.name.toLowerCase()] = item.category;
    }
  });

  salesData.forEach((sale) => {
    if (sale.items) {
      let items = sale.items;
      if (typeof items === "string") {
        try {
          items = JSON.parse(items);
        } catch (e) {
          return;
        }
      }

      if (Array.isArray(items)) {
        items.forEach((item) => {
          const itemName = item.name?.toLowerCase() || "";
          const category = itemCategoryMap[itemName] || "Other";
          const price = parseFloat(item.price) || 0;

          if (categoryMap.has(category)) {
            categoryMap.set(category, categoryMap.get(category) + price);
          } else if (category === "Other") {
            if (
              itemName.includes("beer") ||
              itemName.includes("soda") ||
              itemName.includes("juice") ||
              itemName.includes("chai")
            ) {
              categoryMap.set("Drinks", categoryMap.get("Drinks") + price);
            } else if (
              itemName.includes("choma") ||
              itemName.includes("biryani")
            ) {
              categoryMap.set("Mains", categoryMap.get("Mains") + price);
            } else if (
              itemName.includes("ugali") ||
              itemName.includes("sukuma")
            ) {
              categoryMap.set("Sides", categoryMap.get("Sides") + price);
            } else {
              categoryMap.set(
                "Appetizers",
                categoryMap.get("Appetizers") + price,
              );
            }
          }
        });
      }
    }
  });

  return Array.from(categoryMap.entries()).map(([category, revenue]) => ({
    category,
    revenue,
  }));
}

// Calculate top products from menu items only
function calculateProductRevenueFromMenu(salesData) {
  const productMap = new Map();
  const menuItemsList = JSON.parse(localStorage.getItem("menuItems") || "[]");

  menuItemsList.forEach((item) => {
    if (item && item.name) {
      productMap.set(item.name, 0);
    }
  });

  salesData.forEach((sale) => {
    if (sale.items) {
      let items = sale.items;
      if (typeof items === "string") {
        try {
          items = JSON.parse(items);
        } catch (e) {
          return;
        }
      }

      if (Array.isArray(items)) {
        items.forEach((item) => {
          const itemName = item.name;
          const price = parseFloat(item.price) || 0;
          if (productMap.has(itemName)) {
            productMap.set(itemName, productMap.get(itemName) + price);
          }
        });
      }
    }
  });

  return Array.from(productMap.entries())
    .map(([name, revenue]) => ({ name, revenue }))
    .filter((item) => item.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
}

// Show message when no data is available
function showNoDataMessage() {
  const statsDiv = document.getElementById("report-stats");
  const tableBody = document.getElementById("report-table-body");

  if (statsDiv) {
    statsDiv.innerHTML = `
            <div class="stat-card-detailed" style="grid-column: 1 / -1; text-align: center; padding: 40px;">
                <i class="fas fa-chart-bar" style="font-size: 48px; color: #bdc3c7; margin-bottom: 15px;"></i>
                <h3 style="color: #7f8c8d; margin-bottom: 10px;">No Data Available</h3>
                <p style="color: #95a5a6;">No sales data found for the selected period.</p>
                <p style="color: #95a5a6; margin-top: 10px;">Complete some transactions to see reports here.</p>
            </div>
        `;
  }

  if (tableBody) {
    tableBody.innerHTML =
      '<tr><td colspan="6" class="loading">No data to display</td></tr>';
  }
}

// Render report statistics with real data
function renderReportStats(totalSales, totalOrders, avgOrderValue) {
  const statsDiv = document.getElementById("report-stats");
  if (!statsDiv) return;

  statsDiv.innerHTML = `
        <div class="stat-card-detailed primary">
            <div class="stat-label">Total Sales</div>
            <div class="stat-value">${formatPrice(totalSales)}</div>
            <div class="stat-trend">${totalOrders} orders</div>
        </div>
        <div class="stat-card-detailed success">
            <div class="stat-label">Total Orders</div>
            <div class="stat-value">${totalOrders}</div>
            <div class="stat-trend">${formatPrice(avgOrderValue)} avg</div>
        </div>
        <div class="stat-card-detailed warning">
            <div class="stat-label">Avg Order Value</div>
            <div class="stat-value">${formatPrice(avgOrderValue)}</div>
            <div class="stat-trend">per order</div>
        </div>
    `;
}

// Render report charts with real data
function renderReportCharts(categoryData, productData) {
  // Category chart
  const categoryCtx = document.getElementById("revenueChart")?.getContext("2d");
  if (categoryCtx) {
    if (reportCharts?.revenue) reportCharts.revenue.destroy();

    reportCharts.revenue = new Chart(categoryCtx, {
      type: "pie",
      data: {
        labels: categoryData.map((c) => c.category),
        datasets: [
          {
            data: categoryData.map((c) => c.revenue),
            backgroundColor: [
              "#3498db",
              "#27ae60",
              "#f39c12",
              "#e74c3c",
              "#9b59b6",
            ],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          tooltip: {
            callbacks: {
              label: function (context) {
                const value = context.raw;
                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                const percentage =
                  total > 0 ? ((value / total) * 100).toFixed(1) : 0;
                return `${context.label}: ${formatPrice(value)} (${percentage}%)`;
              },
            },
          },
        },
      },
    });
  }

  // Products chart
  const productsCtx = document
    .getElementById("productsChart")
    ?.getContext("2d");
  if (productsCtx) {
    if (reportCharts?.products) reportCharts.products.destroy();

    const topProducts = productData.slice(0, 5);

    reportCharts.products = new Chart(productsCtx, {
      type: "bar",
      data: {
        labels: topProducts.map((p) => p.name),
        datasets: [
          {
            label: "Revenue",
            data: topProducts.map((p) => p.revenue),
            backgroundColor: "#3498db",
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          tooltip: {
            callbacks: {
              label: function (context) {
                return `Revenue: ${formatPrice(context.raw)}`;
              },
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: function (value) {
                return formatPrice(value);
              },
            },
          },
        },
      },
    });
  }
}

// Render report table with real data
function renderReportTable(salesData) {
  const tableBody = document.getElementById("report-table-body");
  const tableHeader = document.getElementById("report-table-header");

  if (!tableBody) return;

  // Update table header
  if (tableHeader) {
    tableHeader.innerHTML = `
      <tr>
        <th>Date</th>
        <th>Order #</th>
        <th>Customer</th>
        <th class="text-center">Items</th>
        <th class="text-right">Total</th>
        <th>Payment</th>
      </tr>
    `;
  }

  if (!salesData || salesData.length === 0) {
    tableBody.innerHTML =
      '<tr><td colspan="6" class="loading">No data to display</td></tr>';
    return;
  }

  let html = "";
  const startIdx = (reportData.currentPage - 1) * reportData.pageSize;
  const endIdx = startIdx + reportData.pageSize;
  const pageData = salesData.slice(startIdx, endIdx);

  pageData.forEach((sale) => {
    html += "<tr>";
    html += `<td>${escapeHtml(sale.date || new Date(sale.timestamp).toLocaleDateString())}</td>`;
    html += `<td>${escapeHtml(sale.order || "#" + (sale.id || sale.order_id || "N/A"))}</td>`;
    html += `<td>${escapeHtml(sale.customer || "Walk-in")}</td>`;
    html += `<td class="text-center">${sale.items || 0}</td>`;
    html += `<td class="text-right">${formatPrice(sale.total || 0)}</td>`;
    html += `<td>${escapeHtml(sale.payment || "Cash")}</td>`;
    html += "</tr>";
  });

  tableBody.innerHTML = html;

  // Update pagination
  updateReportPagination();
}

// Update report pagination display
function updateReportPagination() {
  const paginationDiv = document.getElementById("report-pagination");
  if (!paginationDiv || reportData.totalPages <= 1) return;

  let html = "";
  const maxButtons = 5;
  const startPage = Math.max(
    1,
    reportData.currentPage - Math.floor(maxButtons / 2),
  );
  const endPage = Math.min(reportData.totalPages, startPage + maxButtons - 1);

  // Previous button
  html += `<button onclick="goToReportPage(${reportData.currentPage - 1})" ${reportData.currentPage === 1 ? "disabled" : ""}><i class="fas fa-chevron-left"></i></button>`;

  // Page numbers
  for (let i = startPage; i <= endPage; i++) {
    html += `<button onclick="goToReportPage(${i})" class="${i === reportData.currentPage ? "active" : ""}">${i}</button>`;
  }

  // Next button
  html += `<button onclick="goToReportPage(${reportData.currentPage + 1})" ${reportData.currentPage === reportData.totalPages ? "disabled" : ""}><i class="fas fa-chevron-right"></i></button>`;

  paginationDiv.innerHTML = html;
}

// Go to page in report table
function goToReportPage(page) {
  if (page < 1 || page > reportData.totalPages) return;
  reportData.currentPage = page;
  renderReportTable(reportData.data);
}

// Export chart as image/PDF
function exportChart(format, chartId) {
  // Map the chartId to the correct canvas ID
  let canvasId = "";
  if (chartId === "revenue-chart") {
    canvasId = "revenueChart";
  } else if (chartId === "products-chart") {
    canvasId = "productsChart";
  } else {
    canvasId = chartId;
  }

  // Get the canvas element
  const canvas = document.getElementById(canvasId);

  // Check if canvas exists
  if (!canvas) {
    console.error(`Canvas with id '${canvasId}' not found`);
    showNotification(
      "Chart not found. Please generate a report first.",
      "warning",
    );
    return;
  }

  // Check if chart has data (not just empty)
  const hasData = reportData.data && reportData.data.length > 0;
  if (!hasData) {
    showNotification(
      "No data to export. Please generate a report with data first.",
      "warning",
    );
    return;
  }

  if (format === "png") {
    try {
      // Create a temporary link to download the PNG
      const link = document.createElement("a");
      link.download = `${chartId}-${new Date().toISOString().split("T")[0]}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
      showNotification("Chart exported as PNG", "success");
    } catch (error) {
      console.error("Error exporting PNG:", error);
      showNotification("Error exporting chart as PNG", "error");
    }
  } else if (format === "pdf") {
    try {
      // Get chart data URL
      const imgData = canvas.toDataURL("image/png");

      // Create a printable window
      const printWindow = window.open("", "_blank", "width=800,height=600");
      if (!printWindow) {
        showNotification("Please allow pop-ups for this site", "warning");
        return;
      }

      // Get chart title based on chartId
      let chartTitle = "";
      if (chartId === "revenue-chart") {
        chartTitle = "Revenue Over Time";
      } else if (chartId === "products-chart") {
        chartTitle = "Top Products";
      } else {
        chartTitle = chartId
          .replace("Chart", "")
          .replace(/([A-Z])/g, " $1")
          .trim();
      }

      // Get period information
      const startDate = document.getElementById("start-date")?.value || "N/A";
      const endDate = document.getElementById("end-date")?.value || "N/A";

      // Write printable HTML
      printWindow.document.write(`
                <!DOCTYPE html>
                <html>
                <head>
                    <title>${chartTitle} - ${startDate} to ${endDate}</title>
                    <style>
                        body {
                            font-family: Arial, sans-serif;
                            margin: 40px;
                            text-align: center;
                        }
                        h1 {
                            color: #2c3e50;
                            border-bottom: 2px solid #3498db;
                            padding-bottom: 10px;
                            margin-bottom: 20px;
                        }
                        .chart-container {
                            margin: 30px auto;
                            max-width: 800px;
                        }
                        img {
                            max-width: 100%;
                            height: auto;
                            border: 1px solid #ddd;
                            border-radius: 8px;
                            padding: 10px;
                        }
                        .info {
                            color: #7f8c8d;
                            margin: 20px 0;
                            font-size: 14px;
                        }
                        .footer {
                            margin-top: 40px;
                            color: #7f8c8d;
                            font-size: 12px;
                            border-top: 1px dashed #bdc3c7;
                            padding-top: 20px;
                        }
                        @media print {
                            body { margin: 20px; }
                            button { display: none; }
                        }
                    </style>
                </head>
                <body>
                    <h1>${chartTitle}</h1>
                    <div class="info">
                        Period: ${startDate} to ${endDate}
                    </div>
                    <div class="chart-container">
                        <img src="${imgData}" alt="${chartTitle}">
                    </div>
                    <div class="footer">
                        Generated on: ${new Date().toLocaleString()}
                    </div>
                    <div style="margin-top: 30px;">
                        <button onclick="window.print()" style="padding: 10px 20px; background: #3498db; color: white; border: none; border-radius: 4px; cursor: pointer; margin-right: 10px;">
                            <i class="fas fa-print"></i> Print Chart
                        </button>
                        <button onclick="window.close()" style="padding: 10px 20px; background: #e74c3c; color: white; border: none; border-radius: 4px; cursor: pointer;">
                            <i class="fas fa-times"></i> Close
                        </button>
                    </div>
                </body>
                </html>
            `);
      printWindow.document.close();

      showNotification("Chart ready for printing", "success");
    } catch (error) {
      console.error("Error exporting chart to PDF:", error);
      showNotification(
        "Error exporting chart. Please try PNG format instead.",
        "error",
      );
    }
  }
}

// Export data in various formats - FIXED VERSION
function exportData(format) {
  const data = reportData.data;

  if (!data || data.length === 0) {
    showNotification(
      "No data to export. Please generate a report with data first.",
      "warning",
    );
    return;
  }

  // Get date range for filename
  const startDate = document.getElementById("start-date")?.value || "start";
  const endDate = document.getElementById("end-date")?.value || "end";
  const filename = `report-${startDate}-to-${endDate}`.replace(/\//g, "-");

  if (format === "csv") {
    try {
      // Convert to CSV
      const headers = [
        "Date",
        "Order #",
        "Customer",
        "Items",
        "Total",
        "Payment",
      ];
      const csvRows = [];
      csvRows.push(headers.join(","));

      data.forEach((row) => {
        const values = [
          row.date || "",
          row.order || "",
          `"${(row.customer || "Walk-in").replace(/"/g, '""')}"`, // Escape quotes in CSV
          row.items || 0,
          (row.total || 0).toFixed(2),
          row.payment || "Cash",
        ];
        csvRows.push(values.join(","));
      });

      const csvString = csvRows.join("\n");
      const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${filename}.csv`;
      a.click();
      URL.revokeObjectURL(url);

      showNotification("Data exported as CSV", "success");
    } catch (error) {
      console.error("Error exporting CSV:", error);
      showNotification("Error exporting data as CSV", "error");
    }
  } else if (format === "excel") {
    try {
      // Create HTML table for Excel
      let html =
        '<html><head><meta charset="utf-8"><title>Sales Report</title>';
      html += "<style>";
      html += "td,th{padding:8px;border:1px solid #ddd;}";
      html += "th{background:#34495e;color:white;font-weight:bold;}";
      html += "tr:nth-child(even){background:#f8f9fa;}";
      html += ".total-row{font-weight:bold;background:#ecf0f1;}";
      html += "</style>";
      html += "</head><body>";
      html += "<h2>Sales Report</h2>";
      html += `<p>Period: ${startDate} to ${endDate}</p>`;
      html += `<p>Generated on: ${new Date().toLocaleString()}</p>`;
      html += '<table border="1" cellspacing="0" cellpadding="5">';
      html +=
        "<thead><tr><th>Date</th><th>Order #</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th></tr></thead>";
      html += "<tbody>";

      let totalSum = 0;
      data.forEach((row) => {
        totalSum += row.total || 0;
        html += `<tr>
                    <td>${escapeHtml(row.date || "")}</td>
                    <td>${escapeHtml(row.order || "")}</td>
                    <td>${escapeHtml(row.customer || "Walk-in")}</td>
                    <td align="center">${row.items || 0}</td>
                    <td align="right">${formatPrice(row.total || 0)}</td>
                    <td>${escapeHtml(row.payment || "Cash")}</td>
                </tr>`;
      });

      // Add total row
      html += `<tr class="total-row">
                <td colspan="4" align="right"><strong>Total:</strong></td>
                <td align="right"><strong>${formatPrice(totalSum)}</strong></td>
                <td></td>
             </tr>`;
      html += "</tbody>";

      html += "</table>";
      html += `<p><em>${data.length} orders total</em></p>`;
      html += "</body></html>";

      const blob = new Blob([html], { type: "application/vnd.ms-excel" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${filename}.xls`;
      a.click();
      URL.revokeObjectURL(url);

      showNotification("Data exported as Excel", "success");
    } catch (error) {
      console.error("Error exporting Excel:", error);
      showNotification("Error exporting data as Excel", "error");
    }
  } else if (format === "pdf" || format === "print") {
    // Make it an async IIFE to await getRestaurantInfo
    (async () => {
      try {
        // Get restaurant info for header
        const restaurant = await getRestaurantInfo();

        // Print-friendly version
        const printWindow = window.open("", "_blank", "width=1000,height=700");
        if (!printWindow) {
          showNotification("Please allow pop-ups for this site", "warning");
          return;
        }

        // Calculate totals
        let totalSum = 0;
        let tableRows = "";
        data.forEach((row) => {
          totalSum += row.total || 0;
          tableRows += `
                        <tr>
                            <td>${row.date || "N/A"}</td>
                            <td>${row.order || "N/A"}</td>
                            <td>${escapeHtml(row.customer || "Walk-in")}</td>
                            <td class="text-center">${row.items || 0}</td>
                            <td class="text-right">${formatPrice(row.total || 0)}</td>
                            <td>${row.payment || "Cash"}</td>
                        </tr>
                    `;
        });

        // Get report type for title
        const reportType =
          document.getElementById("report-type")?.value || "sales";
        const reportTypeText =
          reportType.charAt(0).toUpperCase() + reportType.slice(1) + " Report";

        // Format address
        const fullAddress = [
          restaurant.address,
          restaurant.city,
          restaurant.state,
          restaurant.zip,
        ]
          .filter((part) => part && part.trim() !== "")
          .join(", ");

        printWindow.document.write(`
                    <!DOCTYPE html>
                    <html>
                    <head>
                        <title>${reportTypeText} - ${startDate} to ${endDate}</title>
                        <style>
                            body {
                                font-family: Arial, sans-serif;
                                margin: 40px;
                                color: #2c3e50;
                            }
                            h1 {
                                color: #2c3e50;
                                border-bottom: 2px solid #3498db;
                                padding-bottom: 10px;
                            }
                            .restaurant-header {
                                text-align: center;
                                margin-bottom: 30px;
                                padding-bottom: 15px;
                                border-bottom: 1px solid #ddd;
                            }
                            .restaurant-name {
                                font-size: 24px;
                                font-weight: bold;
                                margin-bottom: 5px;
                                color: #2c3e50;
                            }
                            .restaurant-address {
                                color: #7f8c8d;
                                font-size: 12px;
                                margin: 3px 0;
                            }
                            .header {
                                margin-bottom: 30px;
                                color: #7f8c8d;
                                line-height: 1.6;
                            }
                            .summary-cards {
                                display: flex;
                                gap: 20px;
                                margin-bottom: 30px;
                                flex-wrap: wrap;
                            }
                            .card {
                                background: #f8f9fa;
                                border-left: 4px solid #3498db;
                                padding: 15px 20px;
                                border-radius: 8px;
                                min-width: 150px;
                            }
                            .card.primary { border-left-color: #3498db; }
                            .card.success { border-left-color: #27ae60; }
                            .card.warning { border-left-color: #f39c12; }
                            .card .label {
                                font-size: 12px;
                                color: #7f8c8d;
                                margin-bottom: 5px;
                            }
                            .card .value {
                                font-size: 24px;
                                font-weight: bold;
                                color: #2c3e50;
                            }
                            table {
                                width: 100%;
                                border-collapse: collapse;
                                margin-top: 20px;
                                font-size: 14px;
                            }
                            th {
                                background: #34495e;
                                color: white;
                                padding: 12px;
                                text-align: left;
                                font-weight: 600;
                            }
                            td {
                                padding: 10px 12px;
                                border-bottom: 1px solid #ecf0f1;
                            }
                            tr:nth-child(even) {
                                background: #f8f9fa;
                            }
                            tr:hover {
                                background: #f0f0f0;
                            }
                            .text-right {
                                text-align: right;
                            }
                            .text-center {
                                text-align: center;
                            }
                            .total-row {
                                font-weight: bold;
                                background: #ecf0f1 !important;
                            }
                            .footer {
                                margin-top: 40px;
                                text-align: center;
                                color: #7f8c8d;
                                font-size: 12px;
                                border-top: 1px dashed #bdc3c7;
                                padding-top: 20px;
                            }
                            @media print {
                                body { margin: 20px; }
                                .no-print { display: none; }
                            }
                        </style>
                    </head>
                    <body>
                        <div class="restaurant-header">
                            <div class="restaurant-name">${escapeHtml(restaurant.name || "Restaurant POS")}</div>
                            ${fullAddress ? `<div class="restaurant-address">${escapeHtml(fullAddress)}</div>` : ""}
                            ${restaurant.phone ? `<div class="restaurant-address">${__("tel")}: ${escapeHtml(restaurant.phone)}</div>` : ""}
                            ${restaurant.tax_rate ? `<div class="restaurant-address">VAT: ${restaurant.tax_rate}%</div>` : ""}
                        </div>
                        
                        <h1>${reportTypeText}</h1>
                        <div class="header">
                            <p><strong>Period:</strong> ${startDate} to ${endDate}</p>
                            <p><strong>Generated on:</strong> ${new Date().toLocaleString()}</p>
                            <p><strong>Total Orders:</strong> ${data.length}</p>
                        </div>
                        
                        <div class="summary-cards">
                            <div class="card primary">
                                <div class="label">Total Sales</div>
                                <div class="value">${formatPrice(totalSum)}</div>
                            </div>
                            <div class="card success">
                                <div class="label">Average Order</div>
                                <div class="value">${formatPrice(totalSum / data.length)}</div>
                            </div>
                        </div>
                        
                        <h3>Detailed Orders</h3>
                        <table>
                            <thead>
                                <tr>
                                    <th>Date</th>
                                    <th>Order #</th>
                                    <th>Customer</th>
                                    <th>Items</th>
                                    <th class="text-right">Total</th>
                                    <th>Payment</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tableRows}
                                <tr class="total-row">
                                    <td colspan="4" class="text-right"><strong>Grand Total:</strong></td>
                                    <td class="text-right"><strong>${formatPrice(totalSum)}</strong></td>
                                    <td></td>
                                </tr>
                            </tbody>
                        </table>
                        
                        <div class="footer">
                            <p>${escapeHtml(restaurant.name || "Restaurant POS")}</p>
                            <p>${__("Thank you for dining with us!")}</p>
                            <p>${__("Please come again")}</p>
                        </div>
                        
                        <div class="no-print" style="text-align: center; margin-top: 30px;">
                            <button onclick="window.print()" style="padding: 10px 20px; background: #3498db; color: white; border: none; border-radius: 4px; cursor: pointer; margin-right: 10px;">
                                <i class="fas fa-print"></i> Print Report
                            </button>
                            <button onclick="window.close()" style="padding: 10px 20px; background: #e74c3c; color: white; border: none; border-radius: 4px; cursor: pointer;">
                                <i class="fas fa-times"></i> Close
                            </button>
                        </div>
                    </body>
                    </html>
                `);
        printWindow.document.close();

        showNotification("Report ready for printing", "success");
      } catch (error) {
        console.error("Error printing report:", error);
        showNotification("Error preparing report for printing", "error");
      }
    })(); // Execute the async IIFE
  }
}

// Print report
function printReport() {
  exportData("pdf");
}

// Reset report filters
function resetReportFilters() {
  initReportFilters();
  document.getElementById("report-type").value = "sales";
  const groupBy = document.getElementById("group-by");
  if (groupBy) {
    groupBy.innerHTML = `
            <option value="day" data-i18n="day">Day</option>
            <option value="week" data-i18n="week">Week</option>
            <option value="month" data-i18n="month">Month</option>
            <option value="year" data-i18n="year">Year</option>
        `;
  }
  generateReport();
}

// =============================================
// API BASE URL
// =============================================
const API_BASE = "";

// Function to handle API errors
async function safeFetch(url, options = {}) {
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
    // Check if response is HTML (starts with <)
    if (text.trim().startsWith("<")) {
      throw new Error(
        "Server returned HTML instead of JSON. Make sure Flask is running.",
      );
    }

    return JSON.parse(text);
  } catch (error) {
    console.error("API request failed:", error);
    throw error;
  }
}

// =============================================
// SECURITY FUNCTIONS - PIN HASHING
// =============================================

// Simple SHA-256 implementation for PIN hashing
async function hashPIN(pin) {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin + ENCRYPTION_KEY);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hashHex;
}

// Verify PIN against hash
async function verifyPIN(plainPin, hashedPin) {
  const hash = await hashPIN(plainPin);
  return hash === hashedPin;
}

// Migrate existing plain text PINs to hashed
async function migratePINs() {
  const users = JSON.parse(localStorage.getItem("users") || "[]");
  let migrated = false;

  for (let user of users) {
    // Check if PIN is plain text (6-8 digits and not a hash)
    if (
      user.pin &&
      user.pin.length >= 6 &&
      user.pin.length <= 8 &&
      /^\d+$/.test(user.pin)
    ) {
      user.pin = await hashPIN(user.pin);
      migrated = true;
    }
  }

  if (migrated) {
    localStorage.setItem("users", JSON.stringify(users));
    addAuditLog(
      "System",
      "MIGRATE",
      "PINs migrated to encrypted format",
      "System",
    );
  }
}

// Helper function to migrate plain text PINs to hashed format (for DOMContentLoaded)
async function migratePlainTextPINs() {
  const users = JSON.parse(localStorage.getItem("users") || "[]");
  let migrated = false;

  for (let i = 0; i < users.length; i++) {
    const user = users[i];
    // Check if PIN is plain text (6-8 digits, not a hash)
    if (user.pin && /^\d{6,8}$/.test(user.pin)) {
      console.log(`🔄 Migrating PIN for user: ${user.name}`);
      user.pin = await hashPIN(user.pin);
      migrated = true;
    }
  }

  if (migrated) {
    localStorage.setItem("users", JSON.stringify(users));
    console.log("✅ PIN migration complete - all PINs are now hashed");
    showNotification(
      "PIN security upgrade complete. Please login again.",
      "info",
    );
  }

  return migrated;
}

async function loadRestaurantInfoForSettings() {
  try {
    const response = await fetch("/api/restaurant/info", {
      credentials: "include",
    });
    const info = await response.json();

    document.getElementById("settings-restaurant-name").value = info.name || "";
    document.getElementById("settings-restaurant-address").value =
      info.address || "";
    document.getElementById("settings-restaurant-city").value = info.city || "";
    document.getElementById("settings-restaurant-state").value =
      info.state || "";
    document.getElementById("settings-restaurant-zip").value = info.zip || "";
    document.getElementById("settings-restaurant-phone").value =
      info.phone || "";

    if (info.logo) {
      document.getElementById("logo-preview").src = info.logo;
      document.getElementById("logo-preview").style.display = "block";
      document.getElementById("logo-placeholder").style.display = "none";
      document.getElementById("remove-logo-btn").style.display = "inline-flex";
      window.tempLogoData = info.logo;
    } else {
      document.getElementById("logo-preview").style.display = "none";
      document.getElementById("logo-placeholder").style.display = "flex";
      document.getElementById("remove-logo-btn").style.display = "none";
      window.tempLogoData = null;
    }
  } catch (error) {
    console.error("Failed to load restaurant info:", error);
    const info = JSON.parse(localStorage.getItem("restaurantInfo") || "{}");
    document.getElementById("settings-restaurant-name").value = info.name || "";
    document.getElementById("settings-restaurant-address").value =
      info.address || "";
    document.getElementById("settings-restaurant-city").value = info.city || "";
    document.getElementById("settings-restaurant-state").value =
      info.state || "";
    document.getElementById("settings-restaurant-zip").value = info.zip || "";
    document.getElementById("settings-restaurant-phone").value =
      info.phone || "";
    // ... handle logo similarly
  }
}

// =============================================
// SESSION MANAGEMENT
// =============================================

let sessionTimerInterval = null;
let sessionWarningShown = false;

// Initialize session management after login
function initSessionManagement() {
  console.log("🕐 Initializing session management...");

  // Load saved settings
  const savedTimeout = localStorage.getItem("sessionTimeout");
  if (savedTimeout) {
    sessionTimeout = parseInt(savedTimeout);
  }

  // Reset last activity to NOW (not 0)
  lastActivity = Date.now();
  sessionWarningShown = false;

  // Reset the indicator visual
  const indicator = document.getElementById("session-indicator");
  if (indicator) {
    indicator.classList.remove("warning", "danger");
    indicator.style.background = "#f8f9fa";
    indicator.style.color = "#2c3e50";
  }

  // Start the session timer
  startSessionTimer();

  // Attach activity listeners
  attachActivityListeners();

  // Update timer display immediately
  updateSessionTimerDisplay();

  console.log(
    `✅ Session management initialized with ${sessionTimeout / 60000} minute timeout`,
  );
}

let lastActivityReset = 0;
const ACTIVITY_RESET_THROTTLE = 5000;

// Reset session activity timestamp
function resetSessionActivity() {
  const now = Date.now();
  if (now - lastActivityReset < ACTIVITY_RESET_THROTTLE) {
    return; // Skip if too frequent
  }
  lastActivityReset = now;

  lastActivity = now;
  sessionWarningShown = false;

  // Update timer display immediately
  updateSessionTimerDisplay();

  // Remove warning classes
  const indicator = document.getElementById("session-indicator");
  if (indicator) {
    indicator.classList.remove("warning", "danger");
    // Reset to normal style
    indicator.style.background = "#f8f9fa";
    indicator.style.color = "#2c3e50";
  }

  console.log("🔄 Session activity reset");
}

// Attach event listeners for user activity
function attachActivityListeners() {
  // Use event delegation on document for all click events
  // This ensures dynamically added elements also trigger reset
  document.removeEventListener("click", handleActivity);
  document.removeEventListener("keydown", handleActivity);
  document.removeEventListener("mousemove", handleActivity);
  document.removeEventListener("scroll", handleActivity);
  document.removeEventListener("touchstart", handleActivity);
  document.removeEventListener("touchmove", handleActivity);
  document.removeEventListener("wheel", handleActivity);

  document.addEventListener("click", handleActivity);
  document.addEventListener("keydown", handleActivity);
  document.addEventListener("mousemove", handleActivity);
  document.addEventListener("scroll", handleActivity);
  document.addEventListener("touchstart", handleActivity);
  document.addEventListener("touchmove", handleActivity);
  document.addEventListener("wheel", handleActivity);

  console.log("✅ Activity listeners attached (event delegation)");
}

// Central activity handler
function handleActivity() {
  resetSessionActivity();
}

// Start the session timer
function startSessionTimer() {
  // Clear existing timer
  if (sessionTimerInterval) {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = null;
  }

  // Start new timer that updates every second
  sessionTimerInterval = setInterval(() => {
    // Only run if user is logged in and dashboard is visible
    const dashboard = document.getElementById("dashboard");
    if (!currentUser || !dashboard || dashboard.style.display !== "block") {
      return;
    }

    const now = Date.now();
    const elapsed = now - lastActivity;
    const remaining = Math.max(0, sessionTimeout - elapsed);

    // Update timer display
    updateSessionTimerDisplay();

    // Check for warning (last 5 minutes)
    if (remaining <= 300000 && remaining > 0 && !sessionWarningShown) {
      sessionWarningShown = true;
      const indicator = document.getElementById("session-indicator");
      if (indicator) {
        indicator.classList.add("warning");
        indicator.style.background = "#fff3e0";
        indicator.style.color = "#f57c00";
      }
      showNotification(
        `Session will expire in ${Math.ceil(remaining / 60000)} minute(s) due to inactivity`,
        "warning",
      );
    }

    // Check for danger (last 1 minute)
    if (remaining <= 60000 && remaining > 0) {
      const indicator = document.getElementById("session-indicator");
      if (indicator) {
        indicator.classList.remove("warning");
        indicator.classList.add("danger");
        indicator.style.background = "#ffebee";
        indicator.style.color = "#e74c3c";
      }
    }

    // Auto logout if timeout reached
    if (remaining <= 0 && currentUser) {
      console.log("⏰ Session timeout reached - auto logout");
      autoLogout();
    }
  }, 1000);

  console.log("✅ Session timer started");
}

// Update the session timer display
function updateSessionTimerDisplay() {
  const timerDisplay = document.getElementById("session-timer");
  if (!timerDisplay) return;

  const now = Date.now();
  const elapsed = now - lastActivity;
  const remaining = Math.max(0, sessionTimeout - elapsed);

  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);

  timerDisplay.textContent = `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;

  // Add visual indicator when time is low
  if (remaining <= 300000 && remaining > 0) {
    timerDisplay.style.fontWeight = "bold";
    if (remaining <= 60000) {
      timerDisplay.style.color = "#e74c3c";
    } else {
      timerDisplay.style.color = "#f39c12";
    }
  } else {
    timerDisplay.style.fontWeight = "normal";
    timerDisplay.style.color = "inherit";
  }
}

// Auto logout due to inactivity
async function autoLogout() {
  console.log("🚪 Auto-logging out due to inactivity");

  // Clear session timer
  if (sessionTimerInterval) {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = null;
  }

  // Remove activity listeners
  removeActivityListeners();

  // Add audit log
  if (currentUser) {
    addAuditLog(
      currentUser.name,
      "TIMEOUT",
      "Session expired due to inactivity",
    );
  }

  showNotification(
    "Session expired due to inactivity. Please login again.",
    "warning",
  );

  // Perform logout
  await logout();
}

// Remove activity listeners
function removeActivityListeners() {
  const events = [
    "mousedown",
    "keydown",
    "click",
    "scroll",
    "mousemove",
    "touchstart",
    "touchmove",
    "wheel",
  ];

  events.forEach((event) => {
    document.removeEventListener(event, resetSessionActivity);
  });

  const mainContent = document.querySelector(".main-content");
  if (mainContent) {
    events.forEach((event) => {
      mainContent.removeEventListener(event, resetSessionActivity);
    });
  }

  console.log("✅ Activity listeners removed");
}

// Get current session remaining time (in seconds)
function getSessionRemainingTime() {
  const elapsed = Date.now() - lastActivity;
  return Math.max(0, Math.floor((sessionTimeout - elapsed) / 1000));
}

// Extend session manually (if user wants more time)
function extendSession() {
  lastActivity = Date.now();
  sessionWarningShown = false;

  // Reset indicator visual
  const indicator = document.getElementById("session-indicator");
  if (indicator) {
    indicator.classList.remove("warning", "danger");
    indicator.style.background = "#f8f9fa";
    indicator.style.color = "#2c3e50";
  }

  updateSessionTimerDisplay();
  showNotification("Session extended!", "success");
  console.log("🔋 Session manually extended");
}

// =============================================
// AUDIT LOGGING
// =============================================

// Add entry to audit log
function addAuditLog(user, action, details, ip = "local") {
  const logEntry = {
    id: Date.now() + Math.random(),
    timestamp: new Date().toISOString(),
    user: user,
    action: action,
    details: details,
    ip: ip,
  };

  auditLogs.unshift(logEntry);

  // Keep only last 1000 logs
  if (auditLogs.length > 1000) {
    auditLogs = auditLogs.slice(0, 1000);
  }

  localStorage.setItem("auditLogs", JSON.stringify(auditLogs));
}

// Load audit logs
function loadAuditLogs() {
  const saved = localStorage.getItem("auditLogs");
  auditLogs = saved ? JSON.parse(saved) : [];
}

// View audit logs
function viewAuditLogs() {
  renderAuditLogs();
  document.getElementById("audit-log-modal").style.display = "flex";
}

// Render audit logs
function renderAuditLogs(filter = "") {
  const tbody = document.getElementById("audit-log-body");
  if (!tbody) return;

  let filtered = auditLogs;
  if (filter) {
    filter = filter.toLowerCase();
    filtered = auditLogs.filter(
      (log) =>
        (log.user && log.user.toLowerCase().includes(filter)) ||
        (log.action && log.action.toLowerCase().includes(filter)) ||
        (log.details && log.details.toLowerCase().includes(filter)),
    );
  }

  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="loading">' + __("noAuditLogs") + "</td></tr>";
    return;
  }

  let html = "";
  filtered.slice(0, 100).forEach((log) => {
    const date = new Date(log.timestamp);
    const timeStr = date.toLocaleString();
    const actionClass = log.action ? log.action.toLowerCase() : "";

    html += "<tr>";
    html += "<td>" + timeStr + "</td>";
    html += "<td>" + escapeHtml(log.user || "System") + "</td>";
    html +=
      '<td><span class="log-action ' +
      actionClass +
      '">' +
      (log.action || "") +
      "</span></td>";
    html += "<td>" + escapeHtml(log.details || "") + "</td>";
    html += "<td>" + (log.ip || "local") + "</td>";
    html += "</tr>";
  });

  tbody.innerHTML = html;
}

// Filter audit logs
function filterAuditLogs() {
  const search = document.getElementById("audit-log-search").value;
  renderAuditLogs(search);
}

// Close audit log modal
function closeAuditLogModal() {
  document.getElementById("audit-log-modal").style.display = "none";
}

// Export audit logs
function exportAuditLogs() {
  const dataStr = JSON.stringify(auditLogs, null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `audit-logs-${new Date().toISOString().split("T")[0]}.json`;
  a.click();

  addAuditLog(currentUser?.name, "EXPORT", "Exported audit logs");
  showNotification(__("Audit logs exported"), "success");
}

// Clear audit logs
function clearAuditLogs() {
  if (!confirm(__("Confirm clear audit logs"))) {
    return;
  }

  auditLogs = [];
  localStorage.setItem("auditLogs", JSON.stringify(auditLogs));
  renderAuditLogs();
  addAuditLog(currentUser?.name, "CLEAR", "Cleared audit logs");
  showNotification(__("Audit logs cleared"), "success");
}

// =============================================
// SECURITY SETTINGS FUNCTIONS
// =============================================

function openSecuritySettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access denied"), "error");
    return;
  }

  // Load current settings
  document.getElementById("session-timeout").value = sessionTimeout / 60000;
  document.getElementById("max-login-attempts").value = maxLoginAttempts;
  document.getElementById("lockout-duration").value = lockoutDuration / 60000;

  document.getElementById("security-settings-modal").style.display = "flex";
}

function closeSecuritySettingsModal() {
  document.getElementById("security-settings-modal").style.display = "none";
}

function saveSecuritySettings() {
  const newTimeout =
    parseInt(document.getElementById("session-timeout").value) * 60000;
  const newMaxAttempts = parseInt(
    document.getElementById("max-login-attempts").value,
  );
  const newLockoutDuration =
    parseInt(document.getElementById("lockout-duration").value) * 60000;

  if (newTimeout < 60000) {
    showNotification("Session timeout must be at least 1 minute", "error");
    return;
  }

  if (newMaxAttempts < 3 || newMaxAttempts > 10) {
    showNotification("Max attempts must be between 3 and 10", "error");
    return;
  }

  sessionTimeout = newTimeout;
  maxLoginAttempts = newMaxAttempts;
  lockoutDuration = newLockoutDuration;

  // Save to localStorage
  localStorage.setItem("sessionTimeout", sessionTimeout);
  localStorage.setItem("maxLoginAttempts", maxLoginAttempts);
  localStorage.setItem("lockoutDuration", lockoutDuration);

  // Restart session timer with new timeout
  if (currentUser) {
    resetSessionActivity();
    if (sessionTimerInterval) {
      clearInterval(sessionTimerInterval);
      startSessionTimer();
    }
  }

  addAuditLog(currentUser.name, "UPDATE", "Updated security settings");
  closeSecuritySettingsModal();
  showNotification("Security settings saved", "success");
}

// =============================================
// CHANGE PIN MODAL FUNCTIONS
// =============================================

function openChangePinModal() {
  // Clear any previous values
  document.getElementById("current-pin").value = "";
  document.getElementById("new-pin").value = "";
  document.getElementById("confirm-new-pin").value = "";

  // Show the modal
  document.getElementById("change-pin-modal").style.display = "flex";
}

function closeChangePinModal() {
  document.getElementById("change-pin-modal").style.display = "none";
}

// Change PIN function - UPDATED to work with database
const originalChangePIN = window.changePIN;
window.changePIN = async function () {
  const currentPIN = document.getElementById("current-pin").value;
  const newPIN = document.getElementById("new-pin").value;
  const confirmPIN = document.getElementById("confirm-new-pin").value;

  // Validate current PIN
  const currentValidation = Validators.validatePIN(currentPIN);
  if (!currentValidation.valid) {
    showNotification(currentValidation.message, "error");
    return;
  }

  // Validate new PIN
  const newValidation = Validators.validatePIN(newPIN);
  if (!newValidation.valid) {
    showNotification(newValidation.message, "error");
    return;
  }

  // Check if PINs match
  if (newPIN !== confirmPIN) {
    showNotification(__("New PINs do not match"), "error");
    return;
  }

  // Check if new PIN is different from current
  if (currentPIN === newPIN) {
    showNotification(
      __("New PIN must be different from current PIN"),
      "warning",
    );
    return;
  }

  const changeBtn = document.querySelector("#change-pin-modal .btn-primary");
  const originalText = changeBtn.innerHTML;
  changeBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Updating...';
  changeBtn.disabled = true;

  try {
    const response = await fetch(`${API_BASE}/api/auth/change-pin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        currentPin: currentPIN,
        newPin: newPIN,
      }),
    });

    const data = await response.json();

    if (data.success) {
      closeChangePinModal();
      showNotification(__("PIN changed successfully!"), "success");
    } else {
      showNotification(data.error || __("Failed to change PIN"), "error");
    }
  } catch (error) {
    console.error("Failed to change PIN:", error);
    showNotification(__("Network error. Please try again."), "error");
  } finally {
    changeBtn.innerHTML = originalText;
    changeBtn.disabled = false;
  }
};

// Helper function to update localStorage PIN
async function updateLocalStoragePIN(currentPIN, newPIN) {
  const users = JSON.parse(localStorage.getItem("users") || "[]");
  const userIndex = users.findIndex((u) => u.id === currentUser.id);

  if (userIndex !== -1) {
    // Verify current PIN in localStorage
    const isValid = await verifyPIN(currentPIN, users[userIndex].pin);

    if (isValid) {
      // Update to new PIN
      users[userIndex].pin = await hashPIN(newPIN);
      localStorage.setItem("users", JSON.stringify(users));
      console.log("✅ localStorage PIN updated");
    }
  }
}

// Handle offline PIN change (when API is unavailable)
async function handleOfflinePINChange(currentPIN, newPIN) {
  const users = JSON.parse(localStorage.getItem("users") || "[]");
  const userIndex = users.findIndex((u) => u.id === currentUser.id);

  if (userIndex === -1) {
    showNotification(__("User not found"), "error");
    return;
  }

  // Check if stored PIN is hashed or plain text
  const storedPin = users[userIndex].pin;
  let isValid = false;

  if (storedPin && storedPin.length === 64) {
    // Hashed PIN
    const currentHash = await hashPIN(currentPIN);
    isValid = currentHash === storedPin;
  } else {
    // Plain text PIN (old format)
    isValid = currentPIN === storedPin;
  }

  if (!isValid) {
    showNotification(__("Incorrect current PIN"), "error");
    addAuditLog(
      currentUser.name,
      "FAILED_PIN_CHANGE",
      "Incorrect current PIN (offline mode)",
    );
    return;
  }

  // Hash the new PIN
  const newHash = await hashPIN(newPIN);

  // Update in localStorage
  users[userIndex].pin = newHash;
  localStorage.setItem("users", JSON.stringify(users));

  closeChangePinModal();
  addAuditLog(
    currentUser.name,
    "PIN_CHANGE",
    "PIN changed successfully (offline mode)",
  );
  showNotification(__("PIN changed") + " (offline mode)", "success");
}

// =============================================
// CURRENCY FUNCTIONS
// =============================================

// Initialize currency from localStorage
function initCurrency() {
  const savedSymbol = localStorage.getItem("currencySymbol");
  const savedCode = localStorage.getItem("currencyCode");
  const savedRate = localStorage.getItem("exchangeRate");

  if (savedSymbol && savedCode) {
    currencySymbol = savedSymbol;
    currencyCode = savedCode;
    exchangeRate = savedRate ? parseFloat(savedRate) : 1.0;
  }

  // Update UI
  updateCurrencyPreview();
  updateAllCurrencyDisplays();
}

// Set currency with exchange rate
function setCurrencyWithRate(symbol, code, rate) {
  currencySymbol = symbol;
  currencyCode = code;
  exchangeRate = rate;

  // Update form fields
  document.getElementById("currency-symbol").value = symbol;
  document.getElementById("currency-code").value = code;
  document.getElementById("exchange-rate").value = rate.toFixed(4);

  // Update preview
  updateCurrencyPreview();

  showNotification(__("Preview") + ": " + formatPrice(1000), "info");
}

// Update the preview in currency modal
function updateCurrencyPreview() {
  const previewEl = document.getElementById("currency-preview");
  if (previewEl) {
    previewEl.textContent = formatPrice(1000);
  }
}

// Format price with current currency (converts from KES stored value)
function formatPrice(priceInKES) {
  // Ensure price is a number
  let numericPrice;

  if (typeof priceInKES === "string") {
    // Try to extract number from string (e.g., "KSh 638.00")
    const numericMatch = priceInKES.match(/[\d.]+/);
    numericPrice = numericMatch ? parseFloat(numericMatch[0]) : 0;
  } else {
    numericPrice = parseFloat(priceInKES);
  }

  if (isNaN(numericPrice)) numericPrice = 0;

  // If exchange rate is 1 (default KES), just format
  if (exchangeRate === 1.0 || exchangeRate === undefined) {
    return `${currencySymbol} ${numericPrice.toFixed(2)}`;
  }

  const convertedValue = numericPrice * exchangeRate;
  return `${currencySymbol} ${convertedValue.toFixed(2)}`;
}

// Convert display price back to KES (for storage)
function parsePriceToKES(displayPrice) {
  // Remove currency symbol and commas, parse float
  const numericValue = parseFloat(displayPrice.replace(/[^0-9.-]+/g, ""));
  if (isNaN(numericValue)) return 0;

  // Convert back to KES
  return numericValue / exchangeRate;
}

// Update all displays with new currency
function updateAllCurrencyDisplays() {
  // Update cart
  updateCartTotals();

  // Update payment modal if open
  if (document.getElementById("payment-modal")?.style.display === "flex") {
    updatePaymentModal();
  }

  // Update menu
  renderMenu();

  // Update inventory total
  const totalValue = calculateTotalInventoryValue();
  const totalValueEl = document.getElementById("total-inventory-value");
  if (totalValueEl) totalValueEl.textContent = formatPrice(totalValue);

  // Update KPI displays
  const todaySales = document.getElementById("today-sales");
  if (todaySales) {
    const kesValue = parsePriceToKES(todaySales.textContent);
    if (!isNaN(kesValue)) {
      todaySales.textContent = formatPrice(kesValue);
    }
  }

  const avgOrder = document.getElementById("avg-order");
  if (avgOrder) {
    const kesValue = parsePriceToKES(avgOrder.textContent);
    if (!isNaN(kesValue)) {
      avgOrder.textContent = formatPrice(kesValue);
    }
  }

  // Update reports if visible
  if (document.getElementById("reports-tab").classList.contains("active")) {
    loadReports();
  }
}

// Quick select currency (legacy support)
function quickSelectCurrency(symbol, code) {
  document.getElementById("currency-symbol").value = symbol;
  document.getElementById("currency-code").value = code;

  // Set default exchange rate if known
  let rate = 1.0;
  if (code === "USD") rate = 0.0067;
  else if (code === "EUR") rate = 0.0062;
  else if (code === "GBP") rate = 0.0053;

  document.getElementById("exchange-rate").value = rate.toFixed(4);
  updateCurrencyPreview();

  showNotification(__("Preview") + ": " + symbol + " 1,000.00", "info");
}

// Set currency (legacy support)
function setCurrency(symbol, code) {
  currencySymbol = symbol;
  currencyCode = code;
  exchangeRate = 1.0; // Default to 1:1 if no rate provided

  localStorage.setItem("currencySymbol", symbol);
  localStorage.setItem("currencyCode", code);
  localStorage.setItem("exchangeRate", exchangeRate.toString());

  updateAllCurrencyDisplays();
  showNotification(
    __("Currency changed") + " " + code + " (" + symbol + ")",
    "success",
  );
}

// =============================================
// CURRENCY SETTINGS MODAL
// =============================================

function openCurrencySettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access denied"), "error");
    return;
  }

  // Load current values
  document.getElementById("currency-symbol").value = currencySymbol;
  document.getElementById("currency-code").value = currencyCode;
  document.getElementById("exchange-rate").value = exchangeRate.toFixed(4);

  updateCurrencyPreview();

  document.getElementById("currency-settings-modal").style.display = "flex";
}

function closeCurrencySettingsModal() {
  document.getElementById("currency-settings-modal").style.display = "none";
}

function saveCurrencySettings() {
  const symbol = document.getElementById("currency-symbol").value.trim();
  const code = document
    .getElementById("currency-code")
    .value.trim()
    .toUpperCase();
  const rate = parseFloat(document.getElementById("exchange-rate").value);

  if (!symbol) {
    showNotification(__("Enter currency symbol"), "error");
    return;
  }

  if (!code || code.length !== 3) {
    showNotification(__("Enter valid currency code"), "error");
    return;
  }

  if (isNaN(rate) || rate <= 0) {
    showNotification(__("Enter valid exchange rate"), "error");
    return;
  }

  // Sanitize symbol to prevent XSS
  const sanitizedSymbol = symbol.replace(/[<>]/g, "");

  // Save to global state and localStorage
  currencySymbol = sanitizedSymbol;
  currencyCode = code;
  exchangeRate = rate;

  localStorage.setItem("currencySymbol", sanitizedSymbol);
  localStorage.setItem("currencyCode", code);
  localStorage.setItem("exchangeRate", rate.toString());

  // Update all displays
  updateAllCurrencyDisplays();

  closeCurrencySettingsModal();
  showNotification(
    __("Currency changed") +
      " " +
      code +
      " (" +
      sanitizedSymbol +
      ") " +
      __("At rate") +
      " " +
      rate.toFixed(4),
    "success",
  );
}

// =============================================
// CHART INITIALIZATION
// =============================================
function initializeCharts() {
  console.log("Initializing charts...");

  // Only initialize if we're on the overview tab or if charts will be visible
  // Use a flag to prevent multiple initializations
  if (window.chartsInitialized) {
    console.log("Charts already initialized");
    return;
  }

  // Check if we're on overview tab
  const isOverviewActive = document
    .getElementById("overview-tab")
    ?.classList.contains("active");

  // Initialize hourly chart
  const hourlyCtx = document.getElementById("hourlyChart")?.getContext("2d");
  if (hourlyCtx) {
    // Only destroy if the chart exists and has a destroy method
    if (
      window.hourlyChart &&
      typeof window.hourlyChart.destroy === "function"
    ) {
      window.hourlyChart.destroy();
    }
    window.hourlyChart = new Chart(hourlyCtx, {
      type: "line",
      data: {
        labels: [
          "8 AM",
          "9 AM",
          "10 AM",
          "11 AM",
          "12 PM",
          "1 PM",
          "2 PM",
          "3 PM",
          "4 PM",
          "5 PM",
          "6 PM",
          "7 PM",
          "8 PM",
          "9 PM",
        ],
        datasets: [
          {
            label: "Sales",
            data: new Array(14).fill(0),
            borderColor: "#3498db",
            backgroundColor: "rgba(52, 152, 219, 0.1)",
            tension: 0.4,
            fill: true,
            pointBackgroundColor: "#3498db",
            pointBorderColor: "#fff",
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: true, position: "top" },
          tooltip: {
            callbacks: {
              label: function (context) {
                return `Sales: ${formatPrice(context.raw)}`;
              },
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: function (value) {
                return formatPrice(value);
              },
            },
          },
        },
      },
    });
    hourlyChart = window.hourlyChart;
    console.log("✅ Hourly chart initialized");
  } else {
    console.log("⚠️ Hourly chart canvas not found");
  }

  // Initialize category chart
  const categoryCtx = document
    .getElementById("categoryChart")
    ?.getContext("2d");
  if (categoryCtx) {
    // Only destroy if the chart exists and has a destroy method
    if (
      window.categoryChart &&
      typeof window.categoryChart.destroy === "function"
    ) {
      window.categoryChart.destroy();
    }
    window.categoryChart = new Chart(categoryCtx, {
      type: "doughnut",
      data: {
        labels: ["Mains", "Drinks", "Appetizers", "Sides", "Desserts"],
        datasets: [
          {
            data: [0, 0, 0, 0, 0],
            backgroundColor: [
              "#3498db",
              "#27ae60",
              "#f39c12",
              "#e74c3c",
              "#9b59b6",
            ],
            borderWidth: 0,
            hoverOffset: 10,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "60%",
        plugins: {
          title: {
            display: true,
            text: "Sales by Category",
            font: { size: 14, weight: "bold" },
          },
          legend: {
            position: "bottom",
            labels: { boxWidth: 12, padding: 15, font: { size: 11 } },
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                let label = context.label || "";
                let value = context.raw || 0;
                let total = context.dataset.data.reduce((a, b) => a + b, 0);
                let percentage =
                  total > 0 ? ((value / total) * 100).toFixed(1) : 0;
                return `${label}: ${formatPrice(value)} (${percentage}%)`;
              },
            },
          },
        },
      },
    });
    categoryChart = window.categoryChart;
    console.log("✅ Category chart initialized");
  } else {
    console.log("⚠️ Category chart canvas not found");
  }

  window.chartsInitialized = true;

  // If we're on overview tab, update charts immediately
  if (isOverviewActive) {
    setTimeout(() => {
      updateCharts();
    }, 100);
  }
}

// Override updateCharts to re-initialize if needed
const originalUpdateCharts = window.updateCharts;
window.updateCharts = function () {
  // Check if on overview tab
  const isOverviewActive = document
    .getElementById("overview-tab")
    ?.classList.contains("active");
  if (!isOverviewActive) {
    console.log("Not on overview tab, skipping chart update");
    return;
  }

  // Re-initialize charts if they were destroyed or don't exist
  if (!window.hourlyChart || !window.categoryChart) {
    window.chartsInitialized = false;
    initializeCharts();
    return;
  }

  // Call original update function
  if (originalUpdateCharts && typeof originalUpdateCharts === "function") {
    originalUpdateCharts();
  }
};

// =============================================
// INITIALIZATION
// =============================================

document.addEventListener("DOMContentLoaded", async () => {
  console.log("DOM loaded, initializing app...");

  // Initialize language
  initLanguage();

  // Load security settings
  const savedTimeout = localStorage.getItem("sessionTimeout");
  const savedMaxAttempts = localStorage.getItem("maxLoginAttempts");
  const savedLockoutDuration = localStorage.getItem("lockoutDuration");

  if (savedTimeout) sessionTimeout = parseInt(savedTimeout);
  if (savedMaxAttempts) maxLoginAttempts = parseInt(savedMaxAttempts);
  if (savedLockoutDuration) lockoutDuration = parseInt(savedLockoutDuration);

  // Load audit logs
  loadAuditLogs();

  // Migrate existing PINs to hashed
  await migratePlainTextPINs();

  // Initialize currency from localStorage
  initCurrency();

  // Load customers from localStorage
  loadCustomers();

  // Load hardware settings
  loadHardwareSettings();

  // Initialize report filters
  initReportFilters();

  initializeCharts();

  try {
    const response = await fetch(`${API_BASE}/api/setup/status`);
    const data = await response.json();

    if (!data.has_users) {
      document.getElementById("startup-screen").style.display = "flex";
      document.getElementById("login-screen").style.display = "none";
      document.getElementById("dashboard").style.display = "none";
    } else {
      document.getElementById("startup-screen").style.display = "none";
      document.getElementById("login-screen").style.display = "flex";
      document.getElementById("dashboard").style.display = "none";
      await loadLoginScreenRestaurantInfo();
    }
  } catch (error) {
    console.error("Failed to check setup status:", error);
    const users = JSON.parse(localStorage.getItem("users") || "[]");
    if (users.length === 0) {
      document.getElementById("startup-screen").style.display = "flex";
      document.getElementById("login-screen").style.display = "none";
      document.getElementById("dashboard").style.display = "none";
    } else {
      document.getElementById("startup-screen").style.display = "none";
      document.getElementById("login-screen").style.display = "flex";
      document.getElementById("dashboard").style.display = "none";
      await loadLoginScreenRestaurantInfo();
    }
  }

  // Add input listeners for currency preview
  const symbolInput = document.getElementById("currency-symbol");
  const codeInput = document.getElementById("currency-code");
  const rateInput = document.getElementById("exchange-rate");

  if (symbolInput) symbolInput.addEventListener("input", updateCurrencyPreview);
  if (codeInput) codeInput.addEventListener("input", updateCurrencyPreview);
  if (rateInput) rateInput.addEventListener("input", updateCurrencyPreview);

  // Add barcode scanner listener
  const barcodeInput = document.getElementById("barcode-input");
  if (barcodeInput) {
    barcodeInput.addEventListener("keyup", function (e) {
      if (e.key === "Enter") {
        handleBarcodeScan(this.value);
        this.value = "";
      }
    });
  }

  // Load pending sync queue from localStorage
  loadPendingSyncQueue();

  // Set up periodic sync check
  let syncInterval = setInterval(() => {
    if (navigator.onLine) {
      console.log("🔄 Running periodic sync check...");
      processSyncQueue();
    }
  }, 30000);

  // Also sync when coming back online
  window.addEventListener("online", () => {
    console.log("🌐 Back online - syncing data...");
    showNotification("Connection restored. Syncing data...", "success");
    processSyncQueue();
    autoSyncAllData();
  });

  window.addEventListener("offline", () => {
    console.log("📴 Offline mode - changes will be saved locally");
    showNotification(
      "You are offline. Changes will sync when connection returns.",
      "warning",
    );
  });

  // Update sync status indicator
  updateSyncStatus();

  updateDateTime();
  setInterval(updateDateTime, 1000);

  // Auto-sync data when page loads (after login)
  const checkDashboardInterval = setInterval(() => {
    const dashboard = document.getElementById("dashboard");
    if (dashboard && dashboard.style.display === "block") {
      clearInterval(checkDashboardInterval);
      // Wait 2 seconds after login to sync
      setTimeout(() => {
        autoSyncAllData();
      }, 2000);
    }
  }, 500);

  // Set up periodic sync to keep data fresh
  setInterval(async () => {
    // Only sync if dashboard is visible (user is logged in)
    const dashboard = document.getElementById("dashboard");
    if (dashboard && dashboard.style.display === "block") {
      console.log("🔄 Running periodic auto-sync...");
      await autoSyncAllData();
    }
  }, 30000); // Sync every 30 seconds
});

// Function to initialize default data for new installations
function initializeDefaultData() {
  console.log("🆕 Initializing default data for new installation...");

  // Check if we already have data
  const existingMenu = localStorage.getItem("menuItems");
  if (existingMenu && JSON.parse(existingMenu).length > 0) {
    console.log("Data already exists, skipping initialization");
    return;
  }

  // Default menu items
  const defaultMenuItems = [
    { id: Date.now() + 1, name: "Nyama Choma", price: 800, category: "Mains" },
    { id: Date.now() + 2, name: "Ugali", price: 150, category: "Sides" },
    { id: Date.now() + 3, name: "Sukuma Wiki", price: 120, category: "Sides" },
    {
      id: Date.now() + 4,
      name: "Kachumbari",
      price: 100,
      category: "Appetizers",
    },
    { id: Date.now() + 5, name: "Soda", price: 80, category: "Drinks" },
    { id: Date.now() + 6, name: "Chapati", price: 50, category: "Sides" },
  ];

  localStorage.setItem("menuItems", JSON.stringify(defaultMenuItems));

  // Default inventory items
  const defaultInventory = [
    {
      id: Date.now() + 100,
      name: "Beef",
      stock: 50,
      unit: "kg",
      reorder: 10,
      cost: 500,
    },
    {
      id: Date.now() + 101,
      name: "Maize Flour",
      stock: 100,
      unit: "kg",
      reorder: 20,
      cost: 120,
    },
    {
      id: Date.now() + 102,
      name: "Sukuma Wiki",
      stock: 30,
      unit: "bunch",
      reorder: 5,
      cost: 50,
    },
  ];

  localStorage.setItem("inventoryItems", JSON.stringify(defaultInventory));

  // Default customers (sample)
  const defaultCustomers = [
    {
      id: Date.now() + 200,
      name: "John Doe",
      phone: "0712345678",
      email: "john@example.com",
      loyaltyPoints: 150,
      totalSpent: 15000,
      visitCount: 15,
    },
    {
      id: Date.now() + 201,
      name: "Jane Smith",
      phone: "0723456789",
      email: "jane@example.com",
      loyaltyPoints: 800,
      totalSpent: 80000,
      visitCount: 25,
    },
  ];

  localStorage.setItem("customers", JSON.stringify(defaultCustomers));

  console.log("✅ Default data initialized successfully");
}

// =============================================
// SETUP FUNCTIONS
// =============================================

let currentStep = 1;
let setupOption = "empty";

function nextStep() {
  if (typeof window.nextStep === "undefined") {
    console.error("nextStep function not defined");
  }
  if (currentStep === 1) {
    const name = document.getElementById("admin-full-name").value.trim();
    const pin = document.getElementById("admin-pin").value;
    const confirmPin = document.getElementById("admin-confirm-pin").value;

    if (!name) {
      showNotification(__("Please Enter Admin Name"), "error");
      return;
    }

    if (!pin || pin.length < 6 || pin.length > 8) {
      showNotification(__("Please enter a 6-8 digit PIN"), "error");
      return;
    }

    if (pin !== confirmPin) {
      showNotification(__("PINs Do Not Match"), "error");
      return;
    }

    document.getElementById("summary-admin").textContent = name;
  }

  if (currentStep === 2) {
    const restaurantName = document
      .getElementById("restaurant-name")
      .value.trim();
    if (!restaurantName) {
      showNotification(__("Please Enter Restaurant Name"), "error");
      return;
    }

    document.getElementById("summary-restaurant").textContent = restaurantName;
    document.getElementById("summary-tax").textContent =
      document.getElementById("restaurant-tax-rate").value + "%";
  }

  document.getElementById(`step${currentStep}`).classList.remove("active");
  document
    .getElementById(`step${currentStep}-indicator`)
    .classList.remove("active");

  currentStep++;

  document.getElementById(`step${currentStep}`).classList.add("active");
  document
    .getElementById(`step${currentStep}-indicator`)
    .classList.add("active");
}

function prevStep() {
  currentStep--;

  document.getElementById(`step${currentStep + 1}`).classList.remove("active");
  document
    .getElementById(`step${currentStep + 1}-indicator`)
    .classList.remove("active");

  document.getElementById(`step${currentStep}`).classList.add("active");
  document
    .getElementById(`step${currentStep}-indicator`)
    .classList.add("active");
}

function selectSetupOption(option) {
  setupOption = option;

  document.querySelectorAll(".setup-option-card").forEach((card) => {
    card.classList.remove("selected");
  });
  document.getElementById(`option-${option}`).classList.add("selected");

  const optionLabels = {
    empty: __("startFresh"),
  };

  if (optionLabels[option]) {
    document.getElementById("summary-option").textContent =
      optionLabels[option];
  }
}

async function completeSetup() {
  const adminName = document.getElementById("admin-full-name").value.trim();
  const adminPin = document.getElementById("admin-pin").value;
  const adminEmail = document.getElementById("admin-email").value;
  const adminConfirmPin = document.getElementById("admin-confirm-pin").value;

  // Validate admin name
  if (!adminName) {
    showNotification(__("Please enter admin name"), "error");
    return;
  }

  // Validate PIN
  if (!adminPin || adminPin.length < 6 || adminPin.length > 8) {
    showNotification(__("Please enter a 6-8 digit PIN"), "error");
    return;
  }

  // Check if PINs match
  if (adminPin !== adminConfirmPin) {
    showNotification(__("PINs do not match"), "error");
    return;
  }

  // Validate email if provided
  if (adminEmail) {
    const emailValidation = Validators.validateEmail(adminEmail);
    if (!emailValidation.valid) {
      showNotification(emailValidation.message, "error");
      return;
    }
  }

  const adminUser = {
    name: adminName,
    pin: adminPin,
    email: adminEmail || "",
    role: "admin",
    permissions: {
      pos: true,
      kitchen: true,
      inventory: true,
      reports: true,
      settings: true,
      manageUsers: true,
    },
  };

  const restaurantName = document
    .getElementById("restaurant-name")
    .value.trim();

  // Validate restaurant name
  if (!restaurantName) {
    showNotification(__("Please enter restaurant name"), "error");
    return;
  }

  const restaurantInfo = {
    name: restaurantName,
    address: document.getElementById("restaurant-address").value.trim(),
    city: document.getElementById("restaurant-city").value.trim(),
    state: document.getElementById("restaurant-state").value.trim(),
    zip: document.getElementById("restaurant-zip").value.trim(),
    phone: document.getElementById("restaurant-phone").value.trim(),
    taxRate: parseFloat(document.getElementById("restaurant-tax-rate").value),
    logo: null,
  };

  // Validate tax rate
  if (
    isNaN(restaurantInfo.taxRate) ||
    restaurantInfo.taxRate < 0 ||
    restaurantInfo.taxRate > 100
  ) {
    showNotification(__("Please enter a valid tax rate (0-100)"), "error");
    return;
  }

  // Show loading state on the complete button
  const completeBtn = document.getElementById("complete-setup-btn");
  const originalText = completeBtn.innerHTML;
  completeBtn.innerHTML =
    '<i class="fas fa-spinner fa-spin"></i> Setting up...';
  completeBtn.disabled = true;

  // Hash the PIN before saving
  const hashedPin = await hashPIN(adminPin);

  try {
    const response = await fetch(`${API_BASE}/api/setup/init`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        admin: adminUser,
        restaurant: restaurantInfo,
        setupOption: setupOption,
      }),
    });

    const data = await response.json();

    if (data.success) {
      // Save to localStorage as backup with HASHED PIN
      const initialUsers = [
        {
          id: 1,
          name: adminName,
          pin: hashedPin, // Use HASHED PIN, not plain text!
          email: adminEmail,
          role: "admin",
          permissions: adminUser.permissions,
          createdAt: new Date().toISOString(),
        },
      ];
      localStorage.setItem("users", JSON.stringify(initialUsers));

      const initialRestaurantInfo = {
        ...restaurantInfo,
        tax_rate: restaurantInfo.taxRate,
        receiptFooter: "Thank you for dining with us! Please come again.",
      };
      localStorage.setItem(
        "restaurantInfo",
        JSON.stringify(initialRestaurantInfo),
      );

      // Store branch info
      if (data.branch) {
        localStorage.setItem("branches", JSON.stringify([data.branch]));
        localStorage.setItem("currentBranch", JSON.stringify(data.branch));
        localStorage.setItem("lastSelectedBranch", data.branch.id);
      }

      // Hide startup screen, show login screen
      document.getElementById("startup-screen").style.display = "none";
      document.getElementById("login-screen").style.display = "flex";
      document.getElementById("login-restaurant-name").textContent =
        restaurantInfo.name;

      // Update login screen logo if any
      if (restaurantInfo.logo) {
        const loginLogo = document.querySelector(".login-logo");
        if (loginLogo) {
          loginLogo.innerHTML = `<img src="${restaurantInfo.logo}" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
        }
      }

      showNotification(__("Setup Complete! Please login."), "success");

      // Clear any previous PIN input
      clearPin();

      // Focus the PIN input area
      setTimeout(() => {
        const loginScreen = document.getElementById("login-screen");
        if (loginScreen) {
          loginScreen.focus();
        }
      }, 500);
    } else {
      showNotification(
        __("Setup Failed") + ": " + (data.error || "Unknown error"),
        "error",
      );
    }
  } catch (error) {
    console.error("Setup failed:", error);

    // =============================================
    // OFFLINE FALLBACK - Save to localStorage only with HASHED PIN
    // =============================================

    console.log("⚠️ API unavailable - saving setup to localStorage only");

    // Create default branch
    const defaultBranch = {
      id: 1,
      name: restaurantInfo.name || "Main Branch",
      code: "MAIN-001",
      address: restaurantInfo.address || "",
      phone: restaurantInfo.phone || "",
      email: adminEmail || "",
      manager: adminName,
      is_default: true,
      is_current: true,
      created_at: new Date().toISOString(),
    };

    // Create admin user with HASHED PIN (already hashed above)
    const adminUserLocal = {
      id: 1,
      name: adminName,
      pin: hashedPin, // Use the already hashed PIN
      email: adminEmail || "",
      role: "admin",
      permissions: adminUser.permissions,
      branch_id: defaultBranch.id,
      branchPermissions: {
        viewAllBranches: true,
        canSwitchBranch: true,
        canManageBranches: true,
        assignedBranches: [defaultBranch.id.toString()],
      },
      created_at: new Date().toISOString(),
    };

    // Save to localStorage
    localStorage.setItem("users", JSON.stringify([adminUserLocal]));
    localStorage.setItem("branches", JSON.stringify([defaultBranch]));
    localStorage.setItem("currentBranch", JSON.stringify(defaultBranch));
    localStorage.setItem("lastSelectedBranch", defaultBranch.id);

    const restaurantInfoLocal = {
      ...restaurantInfo,
      tax_rate: restaurantInfo.taxRate,
      receiptFooter: "Thank you for dining with us! Please come again.",
    };
    localStorage.setItem("restaurantInfo", JSON.stringify(restaurantInfoLocal));

    // Create empty arrays for other data
    localStorage.setItem("menuItems", JSON.stringify([]));
    localStorage.setItem("inventoryItems", JSON.stringify([]));
    localStorage.setItem("customers", JSON.stringify([]));
    localStorage.setItem("kitchenOrders", JSON.stringify([]));
    localStorage.setItem("dailySales", JSON.stringify([]));

    // Add sample data if minimal or demo option was selected
    if (setupOption === "minimal") {
      const minimalMenu = [
        {
          id: Date.now() + 1,
          name: "Nyama Choma",
          price: 800,
          category: "Mains",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 2,
          name: "Ugali",
          price: 150,
          category: "Sides",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 3,
          name: "Soda",
          price: 80,
          category: "Drinks",
          branch_id: defaultBranch.id,
        },
      ];
      localStorage.setItem("menuItems", JSON.stringify(minimalMenu));

      const minimalInventory = [
        {
          id: Date.now() + 4,
          name: "Beef",
          stock: 20,
          unit: "kg",
          reorder: 5,
          cost: 500,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 5,
          name: "Maize Flour",
          stock: 30,
          unit: "kg",
          reorder: 10,
          cost: 120,
          branch_id: defaultBranch.id,
        },
      ];
      localStorage.setItem("inventoryItems", JSON.stringify(minimalInventory));
    } else if (setupOption === "demo") {
      // ... demo data remains the same ...
      const demoMenu = [
        {
          id: Date.now() + 1,
          name: "Nyama Choma",
          price: 800,
          category: "Mains",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 2,
          name: "Ugali",
          price: 150,
          category: "Sides",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 3,
          name: "Sukuma Wiki",
          price: 120,
          category: "Sides",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 4,
          name: "Kachumbari",
          price: 100,
          category: "Appetizers",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 5,
          name: "Soda",
          price: 80,
          category: "Drinks",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 6,
          name: "Chapati",
          price: 50,
          category: "Sides",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 7,
          name: "Beef Stew",
          price: 450,
          category: "Mains",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 8,
          name: "French Fries",
          price: 180,
          category: "Sides",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 9,
          name: "Chicken Wings",
          price: 350,
          category: "Appetizers",
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 10,
          name: "Ice Cream",
          price: 120,
          category: "Desserts",
          branch_id: defaultBranch.id,
        },
      ];
      localStorage.setItem("menuItems", JSON.stringify(demoMenu));

      const demoInventory = [
        {
          id: Date.now() + 11,
          name: "Beef",
          stock: 50,
          unit: "kg",
          reorder: 10,
          cost: 500,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 12,
          name: "Maize Flour",
          stock: 100,
          unit: "kg",
          reorder: 20,
          cost: 120,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 13,
          name: "Sukuma Wiki",
          stock: 30,
          unit: "bunch",
          reorder: 5,
          cost: 50,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 14,
          name: "Tomatoes",
          stock: 20,
          unit: "kg",
          reorder: 5,
          cost: 80,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 15,
          name: "Onions",
          stock: 15,
          unit: "kg",
          reorder: 5,
          cost: 60,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 16,
          name: "Cooking Oil",
          stock: 40,
          unit: "liter",
          reorder: 10,
          cost: 250,
          branch_id: defaultBranch.id,
        },
        {
          id: Date.now() + 17,
          name: "Chicken",
          stock: 30,
          unit: "kg",
          reorder: 8,
          cost: 400,
          branch_id: defaultBranch.id,
        },
      ];
      localStorage.setItem("inventoryItems", JSON.stringify(demoInventory));
    }

    // Show success message
    document.getElementById("startup-screen").style.display = "none";
    document.getElementById("login-screen").style.display = "flex";
    document.getElementById("login-restaurant-name").textContent =
      restaurantInfo.name;

    showNotification(
      __("Setup Complete (Offline Mode)! Please login."),
      "success",
    );

    // Clear PIN and focus
    clearPin();
    setTimeout(() => {
      const loginScreen = document.getElementById("login-screen");
      if (loginScreen) {
        loginScreen.focus();
      }
    }, 500);
  } finally {
    // Restore button state
    completeBtn.innerHTML = originalText;
    completeBtn.disabled = false;
  }
}

// =============================================
// SECURITY & SESSION MANAGEMENT
// =============================================
let sessionTimeout = 30 * 60 * 1000;
let sessionTimer = null;
let lastActivity = Date.now();
let failedLoginAttempts = 0;
let maxLoginAttempts = 5;
let lockoutUntil = null;
let lockoutDuration = 15 * 60 * 1000;
let auditLogs = [];
const ENCRYPTION_KEY = "POS-System-v1";

// Add these functions BEFORE the login function
function isLockedOut() {
  if (lockoutUntil && Date.now() < lockoutUntil) {
    const remainingMinutes = Math.ceil((lockoutUntil - Date.now()) / 60000);
    showNotification(
      `Account locked. Please try again in ${remainingMinutes} minute(s).`,
      "error",
    );
    return true;
  }
  return false;
}

function recordFailedAttempt() {
  failedLoginAttempts++;

  const remainingAttempts = maxLoginAttempts - failedLoginAttempts;

  if (remainingAttempts > 0) {
    showNotification(
      `Invalid PIN. ${remainingAttempts} attempt(s) remaining before lockout.`,
      "warning",
    );
  }

  if (failedLoginAttempts >= maxLoginAttempts) {
    lockoutUntil = Date.now() + lockoutDuration;
    addAuditLog(
      "System",
      "LOCKOUT",
      `Account locked for ${lockoutDuration / 60000} minutes after ${failedLoginAttempts} failed attempts`,
    );
    showNotification(
      `Too many failed attempts. Account locked for ${lockoutDuration / 60000} minutes.`,
      "error",
    );
    return true;
  }
  return false;
}

function resetFailedAttempts() {
  failedLoginAttempts = 0;
  lockoutUntil = null;
}

// =============================================
// NOTIFICATION PERMISSIONS
// =============================================

// Request permission for desktop notifications
function requestNotificationPermission() {
  if (!("Notification" in window)) {
    console.log("This browser does not support desktop notifications");
    return;
  }

  if (Notification.permission === "granted") {
    console.log("Notification permission already granted");
    return;
  }

  if (Notification.permission !== "denied") {
    Notification.requestPermission()
      .then((permission) => {
        if (permission === "granted") {
          console.log("Notification permission granted");
          // Test notification
          new Notification("POS System Ready", {
            body: "You will receive notifications for new orders",
            icon: "/static/logo.png",
          });
        } else {
          console.log("Notification permission denied");
        }
      })
      .catch((error) => {
        console.error("Error requesting notification permission:", error);
      });
  }
}

window.requestNotificationPermission = requestNotificationPermission;

// =============================================
// LOGIN FUNCTIONS
// =============================================

/* global currentPin, resetSession, isLockedOut, showNotification, __, API_BASE, 
   currentUser, resetFailedAttempts, applyPermissions, loadRestaurantInfo, 
   startSessionTimer, loadAllData, addAuditLog, migratePINs, verifyPIN, 
   sessionTimer, cart, selectedCustomer, loadLoginScreenRestaurantInfo, 
   clearInterval, fetch, JSON, localStorage, console, document */

function addPin(digit) {
  if (currentPin.length < 8) {
    currentPin += digit;
    updatePinDisplay();
  }
}

function clearPin() {
  currentPin = "";
  updatePinDisplay();
  // Clear any error messages
  const loginError = document.getElementById("login-error");
  if (loginError) {
    loginError.textContent = "";
  }
}

function deletePin() {
  currentPin = currentPin.slice(0, -1);
  updatePinDisplay();
}

function updatePinDisplay() {
  const pinDisplay = document.getElementById("pin-display");
  if (!pinDisplay) return;

  // Show dots only for the digits entered, then show empty circles for remaining
  const enteredDots = "•".repeat(currentPin.length);
  const remainingCircles = "○".repeat(8 - currentPin.length);
  pinDisplay.textContent = enteredDots + remainingCircles;
}

// Setup activity listeners for session reset
function setupActivityListeners() {
  const events = ["mousedown", "keydown", "scroll", "mousemove", "touchstart"];

  events.forEach((event) => {
    document.removeEventListener(event, resetSession);
    document.addEventListener(event, resetSession);
  });
}

// Add this new function to load restaurant info for login screen
async function loadLoginScreenRestaurantInfo() {
  try {
    // Try API first
    const response = await fetch(`${API_BASE}/api/restaurant/info`, {
      credentials: "include",
    });
    const info = await response.json();

    updateLoginScreenLogo(info);
  } catch (error) {
    console.error("Failed to load restaurant info for login screen:", error);

    // Fallback to localStorage
    const info = JSON.parse(localStorage.getItem("restaurantInfo") || "{}");
    updateLoginScreenLogo(info);
  }
}

// Add this helper function to update login screen logo
function updateLoginScreenLogo(info) {
  const loginLogo = document.querySelector(".login-logo");
  if (!loginLogo) return;

  if (info.logo) {
    loginLogo.innerHTML = `<img src="${info.logo}" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
  } else {
    loginLogo.innerHTML = '<i class="fas fa-utensils"></i>';
  }

  // Also update restaurant name if available
  const loginRestaurantName = document.getElementById("login-restaurant-name");
  if (loginRestaurantName && info.name) {
    loginRestaurantName.textContent = info.name;
  }
}

// Add this helper function to update sidebar logo
function updateSidebarLogo(info) {
  const sidebarLogo = document.getElementById("sidebar-logo");
  if (!sidebarLogo) return;

  if (info.logo) {
    sidebarLogo.innerHTML = `<img src="${info.logo}" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">`;
  } else {
    sidebarLogo.innerHTML = '<i class="fas fa-utensils"></i>';
  }
}

// LOGIN FUNCTION
async function login() {
  console.log("🔐 LOGIN FUNCTION STARTED");

  if (isLockedOut()) {
    clearPin();
    return;
  }

  if (currentPin.length < 6 || currentPin.length > 8) {
    showNotification(__("Enter 6-8 Digit PIN"), "error");
    return;
  }

  console.log("📤 Sending login request for PIN:", currentPin.length, "digits");

  try {
    const response = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ pin: currentPin }),
    });

    console.log("📥 Login response status:", response.status);

    const data = await response.json();
    console.log("📥 Login response data:", data);

    if (data.success) {
      console.log("✅ Login successful for user:", data.user.name);

      currentUser = data.user;

      // CRITICAL: Ensure permissions object exists with all required properties
      if (!currentUser.permissions) {
        currentUser.permissions = {
          pos: false,
          kitchen: false,
          inventory: false,
          reports: false,
          settings: false,
          manageUsers: false,
        };
      }

      // Ensure permissions_granular exists
      if (!currentUser.permissions_granular) {
        currentUser.permissions_granular = {};
      }

      // For admin users, force all permissions to true
      if (currentUser.role === "admin") {
        currentUser.permissions = {
          pos: true,
          kitchen: true,
          inventory: true,
          reports: true,
          settings: true,
          manageUsers: true,
        };
      }

      // Reset failed attempts
      resetFailedAttempts();

      // Update UI with user info
      document.getElementById("staff-name").textContent = currentUser.name;
      document.getElementById("staff-role").textContent = currentUser.role;
      document.getElementById("current-staff-name").textContent =
        currentUser.name;

      console.log("🔄 Calling applyPermissions...");
      // Apply permissions based on user role
      applyPermissions();

      console.log("🔄 Loading restaurant info...");
      await loadRestaurantInfo();

      console.log("🔄 Initializing branches...");
      await initBranches();

      console.log("🔄 Showing dashboard...");
      document.getElementById("login-screen").style.display = "none";
      document.getElementById("dashboard").style.display = "block";

      restoreLastActiveTab();
      initSessionManagement();

      console.log("🔄 Loading all data...");
      await loadAllData();

      clearPin();
      addAuditLog(currentUser.name, "LOGIN", "Successful login");
      showNotification("Welcome, " + currentUser.name + "!", "success");
    } else {
      // Handle failed login
      console.error("Login failed:", data);
      showNotification(data.error || "Invalid PIN", "error");
      clearPin();

      // Record failed attempt for lockout
      recordFailedAttempt();
    }
  } catch (error) {
    console.error("Login error - trying offline mode:", error);

    try {
      // Try to login from localStorage
      const users = JSON.parse(localStorage.getItem("users") || "[]");
      let foundUser = null;
      let usedHashedComparison = false;

      for (const user of users) {
        let isValid = false;

        // Check if PIN is hashed (64 characters hex)
        if (
          user.pin &&
          user.pin.length === 64 &&
          /^[a-f0-9]{64}$/i.test(user.pin)
        ) {
          // Hashed PIN - use hashPIN function
          const currentHash = await hashPIN(currentPin);
          isValid = currentHash === user.pin;
          usedHashedComparison = true;
          console.log("🔐 Testing hashed PIN - valid:", isValid);
        } else {
          // Plain text PIN (legacy or setup issue)
          isValid = currentPin === user.pin;
          console.log("🔐 Testing plain PIN - valid:", isValid);
        }

        if (isValid) {
          foundUser = user;
          break;
        }
      }

      if (foundUser) {
        console.log("✅ Offline login successful for user:", foundUser.name);
        console.log("📊 Used hashed comparison:", usedHashedComparison);

        currentUser = foundUser;

        // Ensure permissions object exists
        if (!currentUser.permissions) {
          currentUser.permissions = {
            pos:
              currentUser.role === "staff" ||
              currentUser.role === "cashier" ||
              currentUser.role === "waiter",
            kitchen: currentUser.role === "cook",
            inventory:
              currentUser.role === "manager" || currentUser.role === "admin",
            reports:
              currentUser.role === "manager" || currentUser.role === "admin",
            settings: currentUser.role === "admin",
            manageUsers: currentUser.role === "admin",
          };
        }

        // Reset failed attempts
        resetFailedAttempts();

        // Update UI
        document.getElementById("staff-name").textContent = currentUser.name;
        document.getElementById("staff-role").textContent = currentUser.role;
        document.getElementById("current-staff-name").textContent =
          currentUser.name;

        // Apply permissions
        applyPermissions();

        // Load restaurant info from localStorage
        const savedRestaurant = localStorage.getItem("restaurantInfo");
        if (savedRestaurant) {
          try {
            const info = JSON.parse(savedRestaurant);
            document.getElementById("login-restaurant-name").textContent =
              info.name;
            const dashboardNameDisplay = document.getElementById(
              "restaurant-name-display",
            );
            if (dashboardNameDisplay) {
              dashboardNameDisplay.textContent = info.name || "Restaurant POS";
            }
          } catch (e) {}
        }

        // Load branches from localStorage
        const savedBranches = localStorage.getItem("branches");
        if (savedBranches) {
          try {
            branches = JSON.parse(savedBranches);
            const savedCurrent = localStorage.getItem("currentBranch");
            currentBranch = savedCurrent
              ? JSON.parse(savedCurrent)
              : branches[0] || null;
            updateBranchSelector();
          } catch (e) {}
        }

        // Show dashboard
        document.getElementById("login-screen").style.display = "none";
        document.getElementById("dashboard").style.display = "block";

        // Restore last active tab
        restoreLastActiveTab();

        // Start session management
        initSessionManagement();

        // Load cached data
        await loadAllData();

        // Clear PIN
        clearPin();

        // Show notification
        let notificationMessage = `Welcome ${currentUser.name}! (Offline Mode)`;
        if (!usedHashedComparison) {
          notificationMessage +=
            " - Please update your PIN for better security";
        }
        showNotification(notificationMessage, "success");

        console.log(
          `✅ User ${currentUser.name} logged in offline at ${new Date().toLocaleString()}`,
        );
        console.log(
          "📊 PIN format:",
          usedHashedComparison ? "Hashed ✓" : "Plain Text ⚠️",
        );

        // Try to initialize WebSocket (will reconnect when online)
        setTimeout(() => {
          if (currentUser && navigator.onLine) {
            console.log(
              "🔌 Attempting WebSocket connection in offline mode...",
            );
            initWebSocket();
          }
        }, 3000);
      } else {
        showNotification("Invalid PIN (Offline Mode)", "error");
        clearPin();
        recordFailedAttempt();
      }
    } catch (offlineError) {
      console.error("Offline login failed:", offlineError);
      showNotification(
        "Unable to login. Please check your connection.",
        "error",
      );
      clearPin();
    }
  }
}

async function logout() {
  console.log("🚪 Logging out...");

  // Prevent further WebSocket activity
  webSocketInitialized = false;

  // Clear session timer
  if (sessionTimerInterval) {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = null;
  }

  // Remove activity listeners
  removeActivityListeners();

  // Disconnect WebSocket properly
  disconnectWebSocket();

  if (currentUser) {
    addAuditLog(currentUser.name, "LOGOUT", "User logged out");
  }

  try {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
    });
  } catch (error) {
    console.error("Logout error:", error);
  }

  currentUser = null;
  cart = [];
  selectedCustomer = null;
  sessionWarningShown = false;

  // Load restaurant info for login screen BEFORE showing it
  await loadLoginScreenRestaurantInfo();

  document.getElementById("login-screen").style.display = "flex";
  document.getElementById("dashboard").style.display = "none";
  clearPin();
}

// =============================================
// WEBSOCKET REAL-TIME CONNECTION
// =============================================

let socket = null;
let socketConnected = false;
let socketReconnectAttempts = 0;
let socketReconnectTimer = null;
let webSocketInitialized = false;

function initWebSocket() {
  // Don't initialize if already initialized and connected
  if (webSocketInitialized && socket && socket.connected) {
    console.log("WebSocket already connected");
    return;
  }

  // Don't initialize if no current user
  if (!currentUser) {
    console.log("No current user, WebSocket initialization deferred");
    return;
  }

  // Clean up any existing socket properly
  if (socket) {
    console.log("Cleaning up existing WebSocket connection...");
    try {
      socket.removeAllListeners();
      socket.disconnect();
    } catch (e) {
      console.error("Error cleaning up socket:", e);
    }
    socket = null;
  }

  socketConnected = false;
  webSocketInitialized = false;

  try {
    console.log("🔌 Initializing WebSocket connection...");

    // Check if socket.io is loaded
    if (typeof io === "undefined") {
      console.error(
        "Socket.IO library not loaded. Make sure socket.io client is included.",
      );
      setTimeout(() => {
        if (currentUser && !socketConnected) {
          console.log("Retrying WebSocket initialization...");
          initWebSocket();
        }
      }, 2000);
      return;
    }

    // FIX: Use polling as primary transport to avoid frame header issues
    socket = io({
      transports: ["polling", "websocket"], // Try polling first, then upgrade
      upgrade: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      autoConnect: true,
      forceNew: true, // Force a new connection
    });

    // Connection events
    socket.on("connect", () => {
      console.log(`🔌 WebSocket connected: ${socket.id}`);
      socketConnected = true;
      webSocketInitialized = true;
      socketReconnectAttempts = 0;

      // Clear any pending reconnect timer
      if (socketReconnectTimer) {
        clearTimeout(socketReconnectTimer);
        socketReconnectTimer = null;
      }

      // Join appropriate rooms based on user permissions
      if (currentUser) {
        // Join kitchen room if user has kitchen permission or is cook
        const hasKitchenAccess =
          hasPermission("kitchen") || currentUser?.role === "cook";
        if (hasKitchenAccess) {
          socket.emit("join_kitchen", {});
          console.log("📡 Joined kitchen room");
        }

        // Join POS room if user has POS permission or is staff/cashier/waiter
        const hasPOSAccess =
          hasPermission("pos") ||
          currentUser?.role === "staff" ||
          currentUser?.role === "cashier" ||
          currentUser?.role === "waiter";
        if (hasPOSAccess) {
          socket.emit("join_pos", {});
          console.log("📡 Joined POS room");
        }
      }

      if (socketReconnectAttempts === 0) {
        showNotification("Real-time connection established", "success");
      }
    });

    socket.on("disconnect", (reason) => {
      console.log(`🔌 WebSocket disconnected: ${reason}`);
      socketConnected = false;

      if (
        reason !== "io client disconnect" &&
        reason !== "transport close" &&
        currentUser &&
        webSocketInitialized
      ) {
        console.log("Real-time connection lost. Will attempt to reconnect.");
      }
    });

    socket.on("connect_error", (error) => {
      console.error("WebSocket connection error:", error);
      socketConnected = false;
    });

    socket.on("reconnect_attempt", (attemptNumber) => {
      console.log(`🔄 WebSocket reconnect attempt ${attemptNumber}`);
      socketReconnectAttempts = attemptNumber;
    });

    socket.on("reconnect", (attemptNumber) => {
      console.log(`🔄 WebSocket reconnected after ${attemptNumber} attempts`);
      socketConnected = true;
      socketReconnectAttempts = 0;

      if (currentUser) {
        const hasKitchenAccess =
          hasPermission("kitchen") || currentUser?.role === "cook";
        if (hasKitchenAccess) {
          socket.emit("join_kitchen", {});
        }
        const hasPOSAccess =
          hasPermission("pos") ||
          currentUser?.role === "staff" ||
          currentUser?.role === "cashier" ||
          currentUser?.role === "waiter";
        if (hasPOSAccess) {
          socket.emit("join_pos", {});
        }
      }

      showNotification("Real-time connection restored", "success");
    });

    socket.on("reconnect_failed", () => {
      console.error("WebSocket reconnection failed after maximum attempts");
      socketConnected = false;
    });

    // Handle new orders in kitchen
    socket.on("new_order", (order) => {
      console.log("🆕 New order received:", order);
      const newOrder = {
        id: order.order_id,
        table_number: order.table,
        time: order.time,
        status: "new",
        created_by: order.staff,
        items: order.items,
      };
      if (typeof kitchenOrders !== "undefined") {
        kitchenOrders.unshift(newOrder);
        if (
          document.getElementById("kitchen-tab")?.classList.contains("active")
        ) {
          renderKitchenOrders();
        }
        updateKitchenBadges();
        playNewOrderSound();
        if (Notification.permission === "granted") {
          new Notification("New Order!", {
            body: `Order #${order.order_id} from ${order.table}`,
            icon: "/static/logo.png",
          });
        }
        showNotification(
          `📢 New order #${order.order_id} from ${order.table}!`,
          "info",
        );
      }
    });

    // Handle inventory updates
    socket.on("inventory_updated", (data) => {
      console.log("📦 Inventory update received:", data);
      if (
        document.getElementById("inventory-tab")?.classList.contains("active")
      ) {
        loadInventory();
      }
      updateLowStockAlerts();
    });

    // Handle order status changes
    socket.on("order_status_changed", (data) => {
      console.log("🔄 Order status changed:", data);
      if (typeof kitchenOrders !== "undefined") {
        const orderIndex = kitchenOrders.findIndex(
          (o) => o.id === data.order_id,
        );
        if (orderIndex !== -1) {
          kitchenOrders[orderIndex].status = data.status;
          if (
            document.getElementById("kitchen-tab")?.classList.contains("active")
          ) {
            renderKitchenOrders();
          }
          updateKitchenBadges();
        }
      }
    });

    // Handle menu updates
    socket.on("menu_updated", (data) => {
      console.log("📋 Menu updated, refreshing...");
      loadMenuItems();
      if (
        document.getElementById("menu-management-modal")?.style.display ===
        "flex"
      ) {
        loadMenuItemsForDisplay();
      }
    });

    // Handle table status changes
    socket.on("table_status_changed", (data) => {
      console.log("🪑 Table status changed:", data);
      if (
        document.getElementById("overview-tab")?.classList.contains("active") ||
        document.getElementById("pos-tab")?.classList.contains("active")
      ) {
        loadTables();
      }
    });

    // Handle connected confirmation
    socket.on("connected", (data) => {
      console.log("✅ Server confirmed connection:", data);
    });
  } catch (error) {
    console.error("Failed to initialize WebSocket:", error);
    socketConnected = false;
    webSocketInitialized = false;
  }
}

function disconnectWebSocket() {
  console.log("🔌 Disconnecting WebSocket...");
  webSocketInitialized = false;

  if (socket) {
    // Remove all listeners to prevent memory leaks
    try {
      socket.removeAllListeners();
      // Disconnect with a reason that won't trigger reconnect
      socket.disconnect();
    } catch (e) {
      console.error("Error disconnecting socket:", e);
    }
    socket = null;
  }

  socketConnected = false;

  if (socketReconnectTimer) {
    clearTimeout(socketReconnectTimer);
    socketReconnectTimer = null;
  }
}

// =============================================
// KEYBOARD SUPPORT FOR PIN ENTRY
// =============================================

// Add keyboard listener for PIN entry on login screen
document.addEventListener("DOMContentLoaded", function () {
  // Listen for keyboard input when login screen is visible
  document.addEventListener("keydown", function (e) {
    const loginScreen = document.getElementById("login-screen");

    // Only process keyboard input when login screen is visible
    if (!loginScreen || loginScreen.style.display === "none") {
      return;
    }

    // Ignore if user is typing in an input field
    if (
      e.target.tagName === "INPUT" ||
      e.target.tagName === "TEXTAREA" ||
      e.target.tagName === "SELECT"
    ) {
      return;
    }

    // Handle number keys (0-9)
    if (e.key >= "0" && e.key <= "9") {
      e.preventDefault();
      addPin(parseInt(e.key));
    }

    // Handle Backspace or Delete
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      deletePin();
    }

    // Handle Escape or 'c' or 'C' to clear
    if (e.key === "Escape" || e.key === "c" || e.key === "C") {
      e.preventDefault();
      clearPin();
    }

    // Handle Enter to submit/login
    if (e.key === "Enter") {
      e.preventDefault();
      if (currentPin.length >= 6) {
        login();
      }
    }

    // Handle numpad keys
    if (e.code === "Numpad0") {
      e.preventDefault();
      addPin(0);
    }
    if (e.code === "Numpad1") {
      e.preventDefault();
      addPin(1);
    }
    if (e.code === "Numpad2") {
      e.preventDefault();
      addPin(2);
    }
    if (e.code === "Numpad3") {
      e.preventDefault();
      addPin(3);
    }
    if (e.code === "Numpad4") {
      e.preventDefault();
      addPin(4);
    }
    if (e.code === "Numpad5") {
      e.preventDefault();
      addPin(5);
    }
    if (e.code === "Numpad6") {
      e.preventDefault();
      addPin(6);
    }
    if (e.code === "Numpad7") {
      e.preventDefault();
      addPin(7);
    }
    if (e.code === "Numpad8") {
      e.preventDefault();
      addPin(8);
    }
    if (e.code === "Numpad9") {
      e.preventDefault();
      addPin(9);
    }
    if (e.code === "NumpadDecimal" || e.code === "NumpadDelete") {
      e.preventDefault();
      deletePin();
    }
    if (e.code === "NumpadEnter") {
      e.preventDefault();
      if (currentPin.length >= 6) {
        login();
      }
    }
  });

  // Auto-focus the login screen for keyboard input
  const loginScreen = document.getElementById("login-screen");
  if (loginScreen) {
    // Make the login screen focusable
    loginScreen.setAttribute("tabindex", "0");

    // When login screen is shown, focus it for keyboard input
    const observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        if (mutation.target.style.display === "flex") {
          setTimeout(() => {
            loginScreen.focus();
          }, 200);
        }
      });
    });

    observer.observe(loginScreen, {
      attributes: true,
      attributeFilter: ["style"],
    });
  }
});

// =============================================
// PERMISSIONS MANAGEMENT
// =============================================

function applyPermissions() {
  console.log("🔐 applyPermissions CALLED");
  console.log("🔐 currentUser:", currentUser);

  if (!currentUser) {
    console.warn("⚠️ applyPermissions: currentUser is null!");
    return;
  }

  // Ensure permissions object exists with defaults
  if (!currentUser.permissions) {
    console.warn("⚠️ User permissions not defined, creating defaults");
    currentUser.permissions = {
      pos: false,
      kitchen: false,
      inventory: false,
      reports: false,
      settings: false,
      manageUsers: false,
    };
  }

  // Also ensure permissions_granular exists
  if (!currentUser.permissions_granular) {
    currentUser.permissions_granular = {};
  }

  const perms = currentUser.permissions;
  const userRole = currentUser.role;

  // Helper function to safely show/hide elements
  const setElementVisibility = (elementId, shouldShow) => {
    const element = document.getElementById(elementId);
    if (element) {
      if (shouldShow) {
        element.style.display = "";
        element.style.visibility = "visible";
        element.classList.remove("hidden");
      } else {
        element.style.display = "none";
        element.style.visibility = "hidden";
        element.classList.add("hidden");
      }
      element.setAttribute("aria-hidden", (!shouldShow).toString());
      console.log(`   ${elementId}: ${shouldShow ? "VISIBLE" : "HIDDEN"}`);
    } else {
      console.debug(`   ${elementId}: element not found (optional)`);
    }
  };

  // Apply permissions to navigation items
  // IMPORTANT: Check both permissions and role-based access

  // Inventory tab - show if user has inventory permission OR is manager/admin
  const showInventory =
    perms.inventory === true || userRole === "admin" || userRole === "manager";
  setElementVisibility("nav-inventory", showInventory);

  // Reports tab - show if user has reports permission OR is manager/admin
  const showReports =
    perms.reports === true || userRole === "admin" || userRole === "manager";
  setElementVisibility("nav-reports", showReports);

  // Settings tab - show if user has settings OR manageUsers permission, or is admin
  const showSettings =
    perms.settings === true ||
    perms.manageUsers === true ||
    userRole === "admin";
  setElementVisibility("nav-settings", showSettings);

  // Kitchen tab - allow for cooks AND if kitchen permission is true
  const showKitchen =
    perms.kitchen === true || userRole === "cook" || userRole === "admin";
  setElementVisibility("nav-kitchen", showKitchen);

  // POS tab - allow for cashier, waiter, bartender roles OR if pos permission is true
  const showPOS =
    perms.pos === true ||
    userRole === "admin" ||
    userRole === "cashier" ||
    userRole === "waiter" ||
    userRole === "bartender";
  setElementVisibility("nav-pos", showPOS);

  // Overview tab - always show except for cooks (cooks only see kitchen)
  const showOverview = userRole !== "cook";
  setElementVisibility("nav-overview", showOverview);

  // If no tabs are visible, at least show overview or pos as fallback
  const anyVisible =
    showOverview ||
    showPOS ||
    showKitchen ||
    showInventory ||
    showReports ||
    showSettings;
  if (!anyVisible) {
    console.warn("⚠️ No tabs visible! Forcing overview tab to be visible.");
    setElementVisibility("nav-overview", true);
  }

  // Inventory action buttons - Show if user has inventory permission
  const showInventoryActions =
    perms.inventory === true || userRole === "admin" || userRole === "manager";
  setElementVisibility("inventory-actions", showInventoryActions);

  // Inventory table actions header
  const inventoryActionsHeader = document.getElementById(
    "inventory-actions-header",
  );
  if (inventoryActionsHeader) {
    inventoryActionsHeader.style.display = showInventoryActions
      ? "table-cell"
      : "none";
  }

  // Kitchen clear button
  const showClearButton =
    perms.reports === true || perms.settings === true || userRole === "admin";
  const clearBtn = document.getElementById("clear-completed-btn");
  if (clearBtn) {
    clearBtn.style.display = showClearButton ? "inline-flex" : "none";
  }

  console.log("✅ Permissions applied:", {
    showOverview: showOverview,
    showPOS: showPOS,
    showKitchen: showKitchen,
    showInventory: showInventory,
    showReports: showReports,
    showSettings: showSettings,
    showInventoryActions: showInventoryActions,
    showClearButton: showClearButton,
  });

  // If current tab is hidden, switch to first visible tab
  const currentActiveNav = document.querySelector(".nav-item.active");
  const currentTabId = currentActiveNav?.getAttribute("id");

  if (currentTabId) {
    const isCurrentVisible =
      document.getElementById(currentTabId)?.style.display !== "none";
    if (!isCurrentVisible) {
      // Find first visible tab and switch to it
      const firstVisibleNav = Array.from(
        document.querySelectorAll(".nav-item"),
      ).find((item) => item.style.display !== "none");
      if (firstVisibleNav) {
        const onclickAttr = firstVisibleNav.getAttribute("onclick");
        const match = onclickAttr?.match(/switchTab\('([^']+)'/);
        if (match && match[1]) {
          console.log(`🔄 Switching to first visible tab: ${match[1]}`);
          switchTab(match[1]);
        }
      }
    }
  }
}

function updateDynamicPermissions() {
  // Hide/show edit/delete buttons in tables based on permissions
  const editButtons = document.querySelectorAll(
    ".edit-inventory-btn, .edit-menu-btn, .edit-customer-btn",
  );
  const deleteButtons = document.querySelectorAll(
    ".delete-inventory-btn, .delete-menu-btn, .delete-customer-btn",
  );

  if (!hasPermission("inventory.edit")) {
    editButtons.forEach((btn) => (btn.style.display = "none"));
  }

  if (!hasPermission("inventory.delete")) {
    deleteButtons.forEach((btn) => (btn.style.display = "none"));
  }
}

function hasPermission(permission) {
  console.log(`🔐 hasPermission called with: "${permission}"`);

  // First check: if user doesn't exist
  if (!currentUser) {
    console.warn(
      `hasPermission(${permission}) - No currentUser, returning false`,
    );
    return false;
  }

  // Admin always has all permissions
  if (currentUser.role === "admin") {
    console.log(`hasPermission(${permission}) => true (admin role)`);
    return true;
  }

  // Check for exact permission match in granular permissions
  if (currentUser.permissions_granular) {
    if (currentUser.permissions_granular[permission] === true) {
      console.log(`hasPermission(${permission}) => true (granular match)`);
      return true;
    }
  }

  // Handle legacy permission names
  const legacyToGranular = {
    pos: ["pos.view_menu", "pos.add_to_cart", "pos.process_payment"],
    kitchen: ["kitchen.view_orders", "kitchen.update_status"],
    inventory: ["inventory.view", "inventory.add", "inventory.edit"],
    reports: ["reports.view_sales", "reports.export"],
    settings: ["settings.restaurant", "settings.tax", "settings.currency"],
    manageUsers: [
      "users.create",
      "users.edit",
      "users.delete",
      "users.assign_permissions",
    ],
  };

  if (legacyToGranular[permission]) {
    const hasAny = legacyToGranular[permission].some(
      (p) =>
        currentUser.permissions_granular &&
        currentUser.permissions_granular[p] === true,
    );
    if (hasAny) {
      console.log(`hasPermission(${permission}) => true (mapped to granular)`);
      return true;
    }
  }

  // Fallback to legacy permissions object
  if (currentUser.permissions && currentUser.permissions[permission] === true) {
    console.log(`hasPermission(${permission}) => true (legacy permissions)`);
    return true;
  }

  // Special role-based permissions
  if (permission === "kitchen" && currentUser.role === "cook") {
    console.log(`hasPermission(${permission}) => true (cook role override)`);
    return true;
  }

  if (
    permission === "pos" &&
    ["cashier", "waiter", "bartender"].includes(currentUser.role)
  ) {
    console.log(
      `hasPermission(${permission}) => true (${currentUser.role} role override)`,
    );
    return true;
  }

  console.log(`hasPermission(${permission}) => false (no match found)`);
  return false;
}

// =============================================
// USER MANAGEMENT FUNCTIONS - WITH BRANCH PERMISSIONS
// =============================================

let users = [];
let currentEditUserId = null;

// Load users from API/localStorage
async function loadUsers() {
  try {
    const response = await fetch("/api/users", {
      credentials: "include",
      headers: { "Cache-Control": "no-cache" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    if (data.success && data.users) {
      users = data.users;
      localStorage.setItem("users", JSON.stringify(users));
      console.log(`✅ Loaded ${users.length} users from API`);
      return users;
    } else {
      throw new Error("API returned no users");
    }
  } catch (error) {
    console.error("API failed, using localStorage:", error);
    const saved = localStorage.getItem("users");
    if (saved) {
      users = JSON.parse(saved);
      console.log(`✅ Loaded ${users.length} users from localStorage`);
      return users;
    }
    users = [];
    return [];
  }
}

// Save users to localStorage as fallback
function saveUsersToLocal() {
  localStorage.setItem("users", JSON.stringify(users));
}

// Open user management modal
async function openUserManagement() {
  if (!hasPermission("manageUsers") && currentUser.role !== "admin") {
    showNotification("Access Denied", "error");
    return;
  }

  // Show loading state
  document.getElementById("users-list").innerHTML = `
    <div class="loading">
      <i class="fas fa-spinner fa-spin"></i> Loading users...
    </div>
  `;

  // Show modal immediately
  const modal = document.getElementById("user-management-modal");
  if (modal) {
    modal.style.display = "flex";
  }

  await loadUsers();

  // Load branches for the permission section
  if (typeof branches === "undefined" || branches.length === 0) {
    if (typeof loadBranches === "function") {
      await loadBranches();
    }
  }

  // Populate branch selects
  populateBranchSelects();

  // Render users list (now users array has data!)
  renderUsersList(users);

  // Clear add user form
  clearUserForm();

  // Update role preview
  updateRolePreview();
}

// Close user management modal
function closeUserManagementModal() {
  document.getElementById("user-management-modal").style.display = "none";
  currentEditUserId = null;
}

// Populate branch selects in user forms
function populateBranchSelects() {
  const newUserSelect = document.getElementById("new-user-assigned-branches");
  const editUserSelect = document.getElementById("edit-user-assigned-branches");

  if (!branches || branches.length === 0) {
    const emptyOption = '<option value="">No branches available</option>';
    if (newUserSelect) {
      newUserSelect.innerHTML = emptyOption;
      newUserSelect.disabled = true;
    }
    if (editUserSelect) {
      editUserSelect.innerHTML = emptyOption;
      editUserSelect.disabled = true;
    }
    return;
  }

  let options = "";
  branches.forEach((branch) => {
    options += `<option value="${branch.id}">${escapeHtml(branch.name)} (${escapeHtml(branch.code)})</option>`;
  });

  if (newUserSelect) {
    newUserSelect.innerHTML = options;
    newUserSelect.disabled = false;
    // Add event listener for selected branches display
    newUserSelect.addEventListener("change", function () {
      updateSelectedBranchesDisplay("new");
    });
  }

  if (editUserSelect) {
    editUserSelect.innerHTML = options;
    editUserSelect.disabled = false;
    // Add event listener for selected branches display
    editUserSelect.addEventListener("change", function () {
      updateSelectedBranchesDisplay("edit");
    });
  }
}

// Update selected branches display tags
function updateSelectedBranchesDisplay(type) {
  const select = document.getElementById(`${type}-user-assigned-branches`);
  const container = document.getElementById(`${type}-user-selected-branches`);

  if (!select || !container) return;

  const selectedOptions = Array.from(select.selectedOptions).map((opt) => ({
    id: opt.value,
    name: opt.text.split(" (")[0], // Get branch name without code
  }));

  if (selectedOptions.length === 0) {
    container.style.display = "none";
    container.innerHTML = "";
    return;
  }

  let html = '<div class="selected-branches-summary">';
  selectedOptions.forEach((option) => {
    html += `<span class="branch-tag">${escapeHtml(option.name)} <i class="fas fa-times" onclick="removeSelectedBranch('${type}', '${option.id}')"></i></span>`;
  });
  html += "</div>";

  container.innerHTML = html;
  container.style.display = "block";
}

// Remove selected branch from multi-select
function removeSelectedBranch(type, branchId) {
  const select = document.getElementById(`${type}-user-assigned-branches`);
  if (!select) return;

  const options = Array.from(select.options);
  const optionToRemove = options.find((opt) => opt.value === branchId);

  if (optionToRemove) {
    optionToRemove.selected = false;
  }

  updateSelectedBranchesDisplay(type);
}

// Update role preview
function updateRolePreview() {
  const role = document.getElementById("new-user-role").value;
  const preview = document.getElementById("role-permissions");

  let badges = "";
  if (role === "admin") {
    badges =
      '<span class="permission-badge admin"><i class="fas fa-crown"></i> Admin Full Access</span>';
  } else if (role === "manager") {
    badges =
      '<span class="permission-badge pos"><i class="fas fa-cash-register"></i> POS</span><span class="permission-badge kitchen"><i class="fas fa-kitchen-set"></i> Kitchen</span><span class="permission-badge inventory"><i class="fas fa-boxes"></i> Inventory</span><span class="permission-badge reports"><i class="fas fa-chart-line"></i> Reports</span>';
  } else if (role === "cook") {
    badges =
      '<span class="permission-badge kitchen"><i class="fas fa-utensils"></i> Kitchen Only</span>';
  } else {
    badges =
      '<span class="permission-badge pos"><i class="fas fa-cash-register"></i> POS Only</span>';
  }

  preview.innerHTML = badges;
}

// Set role preset for new user - AUTOMATICALLY SETS BRANCH PERMISSIONS
function setRolePreset(role) {
  document.getElementById("new-user-role").value = role;
  updateRolePreview();

  // Get permission checkboxes
  const viewAllBranches = document.getElementById("new-user-view-all-branches");
  const switchBranch = document.getElementById("new-user-switch-branch");
  const manageBranches = document.getElementById("new-user-manage-branches");
  const branchSelect = document.getElementById("new-user-assigned-branches");

  // Auto-set permissions based on role
  if (role === "admin") {
    // Admin: Full access to everything
    viewAllBranches.checked = true;
    switchBranch.checked = true;
    manageBranches.checked = true;

    // Admin gets ALL branches automatically
    if (branchSelect) {
      const options = Array.from(branchSelect.options);
      options.forEach((opt) => (opt.selected = true));
    }

    showNotification(
      "Admin role selected - full access to all branches",
      "info",
    );
  } else if (role === "manager") {
    // Manager: Can view all branches and switch, but not manage
    viewAllBranches.checked = true;
    switchBranch.checked = true;
    manageBranches.checked = false;

    // Manager gets ALL branches too (since they can view all)
    if (branchSelect) {
      const options = Array.from(branchSelect.options);
      options.forEach((opt) => (opt.selected = true));
    }

    showNotification(
      "Manager role selected - can view and switch between all branches",
      "info",
    );
  } else if (role === "cook") {
    // Cook: Kitchen only, usually assigned to specific branch
    viewAllBranches.checked = false;
    switchBranch.checked = false;
    manageBranches.checked = false;

    // Cook should be assigned to current branch by default
    if (branchSelect && currentBranch) {
      const options = Array.from(branchSelect.options);
      options.forEach((opt) => {
        opt.selected = opt.value == currentBranch.id;
      });
    }

    showNotification(
      "Cook role selected - kitchen access only, assign to specific branch",
      "info",
    );
  } else {
    // staff
    // Staff: POS only, usually assigned to specific branch
    viewAllBranches.checked = false;
    switchBranch.checked = false;
    manageBranches.checked = false;

    // Staff should be assigned to current branch by default
    if (branchSelect && currentBranch) {
      const options = Array.from(branchSelect.options);
      options.forEach((opt) => {
        opt.selected = opt.value == currentBranch.id;
      });
    }

    showNotification(
      "Staff role selected - POS only, assign to specific branch",
      "info",
    );
  }

  // Update the selected branches display
  updateSelectedBranchesDisplay("new");
}

// Set role preset for edit user - AUTOMATICALLY SETS BRANCH PERMISSIONS
function setEditRolePreset(role) {
  document.getElementById("edit-user-role").value = role;

  // Get permission checkboxes
  const viewAllBranches = document.getElementById(
    "edit-user-view-all-branches",
  );
  const switchBranch = document.getElementById("edit-user-switch-branch");
  const manageBranches = document.getElementById("edit-user-manage-branches");
  const branchSelect = document.getElementById("edit-user-assigned-branches");

  // Auto-set permissions based on role
  if (role === "admin") {
    viewAllBranches.checked = true;
    switchBranch.checked = true;
    manageBranches.checked = true;

    // Admin gets ALL branches
    if (branchSelect) {
      const options = Array.from(branchSelect.options);
      options.forEach((opt) => (opt.selected = true));
    }
  } else if (role === "manager") {
    viewAllBranches.checked = true;
    switchBranch.checked = true;
    manageBranches.checked = false;

    // Manager gets ALL branches
    if (branchSelect) {
      const options = Array.from(branchSelect.options);
      options.forEach((opt) => (opt.selected = true));
    }
  } else if (role === "cook") {
    viewAllBranches.checked = false;
    switchBranch.checked = false;
    manageBranches.checked = false;

    // Keep existing branch selections for cook/staff
  } else {
    // staff
    viewAllBranches.checked = false;
    switchBranch.checked = false;
    manageBranches.checked = false;
  }

  // Update the selected branches display
  updateSelectedBranchesDisplay("edit");
}

// Clear add user form
function clearUserForm() {
  document.getElementById("new-user-name").value = "";
  document.getElementById("new-user-pin").value = "";
  document.getElementById("new-user-role").value = "staff";

  // Reset checkboxes
  document.getElementById("new-user-view-all-branches").checked = false;
  document.getElementById("new-user-switch-branch").checked = false;
  document.getElementById("new-user-manage-branches").checked = false;

  // Reset branch selection to default based on role (staff = current branch)
  const branchSelect = document.getElementById("new-user-assigned-branches");
  if (branchSelect && currentBranch) {
    const options = Array.from(branchSelect.options);
    options.forEach((opt) => {
      opt.selected = opt.value == currentBranch.id;
    });
  }

  updateSelectedBranchesDisplay("new");
  updateRolePreview();
}

// Add new user with branch permissions
async function addNewUser() {
  const name = document.getElementById("new-user-name").value.trim();
  const pin = document.getElementById("new-user-pin").value;
  const role = document.getElementById("new-user-role").value;

  // Get branch permissions
  const viewAllBranches = document.getElementById(
    "new-user-view-all-branches",
  ).checked;
  const canSwitchBranch = document.getElementById(
    "new-user-switch-branch",
  ).checked;
  const canManageBranches = document.getElementById(
    "new-user-manage-branches",
  ).checked;

  // Get assigned branches
  const branchSelect = document.getElementById("new-user-assigned-branches");
  let assignedBranches = [];

  if (branchSelect && branchSelect.options.length > 0) {
    assignedBranches = Array.from(branchSelect.selectedOptions).map(
      (opt) => opt.value,
    );
  }

  if (assignedBranches.length === 0 && !viewAllBranches && currentBranch) {
    assignedBranches = [currentBranch.id.toString()];
  }

  if (!name) {
    showNotification("Please enter user name", "error");
    return;
  }

  if (!pin || pin.length < 6 || pin.length > 8) {
    showNotification("Please enter a 6-8 digit PIN", "error");
    return;
  }

  const permissions = getPermissionsForRole(role);

  // CRITICAL: Create user object WITHOUT an 'id' field
  // Let the database generate the ID
  const newUser = {
    name: name,
    pin: pin,
    email: document.getElementById("new-user-email")?.value || "",
    role: role,
    permissions: permissions,
    role_template: role, // Store the template for reference
    branchPermissions: {
      viewAllBranches: viewAllBranches,
      canSwitchBranch: canSwitchBranch,
      canManageBranches: canManageBranches,
      assignedBranches: assignedBranches,
    },
    // DO NOT include 'id' here - let the backend generate it
  };

  const addBtn = document.querySelector('button[onclick="addNewUser()"]');
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML =
    '<i class="fas fa-spinner fa-spin"></i> Saving to database...';
  addBtn.disabled = true;

  try {
    console.log("Sending user data:", newUser);

    const response = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(newUser),
    });

    const data = await response.json();
    console.log("Response:", data);

    if (data.success) {
      console.log(`✅ User saved to DATABASE with ID: ${data.id}`);

      await loadUsers();
      renderUsersList(users);
      clearUserForm();

      showNotification(`User ${name} added to database!`, "success");
    } else {
      showNotification(data.error || "Failed to add user", "error");
    }
  } catch (error) {
    console.error("Database save failed:", error);
    showNotification("Database error: " + error.message, "error");
  } finally {
    addBtn.innerHTML = originalText;
    addBtn.disabled = false;
  }
}

// Get permissions for role
function getPermissionsForRole(role) {
  switch (role) {
    case "admin":
      return {
        pos: true,
        kitchen: true,
        inventory: true,
        reports: true,
        settings: true,
        manageUsers: true,
      };
    case "manager":
      return {
        pos: true,
        kitchen: true,
        inventory: true,
        reports: true,
        settings: false,
        manageUsers: false,
      };
    case "cook":
      return {
        pos: false,
        kitchen: true,
        inventory: false,
        reports: false,
        settings: false,
        manageUsers: false,
      };
    default: // staff
      return {
        pos: true,
        kitchen: false,
        inventory: false,
        reports: false,
        settings: false,
        manageUsers: false,
      };
  }
}

// Render users list with branch information
function renderUsersList(users) {
  const list = document.getElementById("users-list");
  if (!list) {
    console.error("Users list element not found!");
    return;
  }

  console.log("Rendering users list with", users?.length || 0, "users");
  console.log("Users data:", users);

  if (!users || users.length === 0) {
    console.log("No users to display, showing empty state");
    list.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-users" style="font-size: 48px; opacity: 0.3; margin-bottom: 15px;"></i>
                <p>No users found. Add your first user above.</p>
            </div>
        `;
    return;
  }

  let html = "";
  users.forEach((user) => {
    const isCurrentUser = currentUser && currentUser.id === user.id;
    const roleClass =
      user.role === "admin"
        ? "danger"
        : user.role === "manager"
          ? "warning"
          : user.role === "cook"
            ? "success"
            : "info";

    const roleIcon =
      user.role === "admin"
        ? "fa-crown"
        : user.role === "manager"
          ? "fa-chart-line"
          : user.role === "cook"
            ? "fa-utensils"
            : "fa-user";

    // Build branch text with proper fallback
    let branchText = "";
    const branchPerms = user.branch_permissions || user.branchPermissions || {};

    if (branchPerms.viewAllBranches) {
      branchText =
        '<span class="branch-badge all-branches"><i class="fas fa-globe"></i> All Branches</span>';
    } else if (
      branchPerms.assignedBranches &&
      branchPerms.assignedBranches.length > 0
    ) {
      const branchCount = branchPerms.assignedBranches.length;
      branchText = `<span class="branch-badge"><i class="fas fa-code-branch"></i> ${branchCount} Branch(es)</span>`;
    } else if (user.branch_id) {
      branchText =
        '<span class="branch-badge"><i class="fas fa-building"></i> Single Branch</span>';
    } else {
      branchText =
        '<span class="branch-badge no-branch"><i class="fas fa-times-circle"></i> No Branch</span>';
    }

    // Get template display name
    const templateName =
      user.role_template || getTemplateNameFromRole(user.role);
    const templateDisplay =
      templateName !== user.role ? ` (${templateName})` : "";

    html += `
            <div class="user-item ${isCurrentUser ? "current-user" : ""}" id="user-item-${user.id}">
                <div class="user-item-info">
                    <div class="user-item-avatar">
                        <i class="fas fa-user-circle"></i>
                    </div>
                    <div class="user-item-details">
                        <div class="user-item-name">
                            ${escapeHtml(user.name)}
                            ${isCurrentUser ? '<span class="current-user-badge">(You)</span>' : ""}
                        </div>
                        <div class="user-item-metadata">
                            <span class="user-item-role role-${roleClass}">
                                <i class="fas ${roleIcon}"></i> 
                                ${escapeHtml(user.role)}${templateDisplay}
                            </span>
                            <span class="user-item-pin">
                                <i class="fas fa-key"></i> PIN: ••••••••
                            </span>
                            ${branchText}
                            ${user.email ? `<span class="user-item-email"><i class="fas fa-envelope"></i> ${escapeHtml(user.email)}</span>` : ""}
                        </div>
                    </div>
                </div>
                <div class="user-item-actions" data-user-id="${user.id}">
                    <!-- Edit Button -->
                    <button class="btn-sm btn-primary edit-user-btn" data-user-id="${user.id}" title="Edit User">
                        <i class="fas fa-edit"></i>
                    </button>
                    
                    <!-- Granular permission button -->
                    <button class="btn-sm btn-info" onclick="editGranularPermissions(${user.id})" title="Granular Permissions">
                        <i class="fas fa-lock"></i>
                    </button>
                    
                    ${
                      !isCurrentUser
                        ? `
                        <button class="btn-sm btn-warning reset-pin-btn" data-user-id="${user.id}" title="Reset PIN">
                            <i class="fas fa-key"></i>
                        </button>
                        <button class="btn-sm btn-danger delete-user-btn" data-user-id="${user.id}" title="Delete User">
                            <i class="fas fa-trash"></i>
                        </button>
                    `
                        : ""
                    }
                </div>
            </div>
        `;
  });

  list.innerHTML = html;
  console.log("Users list rendered with", users.length, "items");

  // Attach event listeners to buttons
  attachUserActionListeners();
}

function getTemplateNameFromRole(role) {
  const roleToTemplate = {
    admin: "admin",
    manager: "manager",
    cook: "cook",
    staff: "cashier",
  };
  return roleToTemplate[role] || "cashier";
}

function attachUserActionListeners() {
  // Edit buttons
  document.querySelectorAll(".edit-user-btn").forEach((btn) => {
    btn.removeEventListener("click", handleEditUserClick);
    btn.addEventListener("click", handleEditUserClick);
  });

  // Reset PIN buttons
  document.querySelectorAll(".reset-pin-btn").forEach((btn) => {
    btn.removeEventListener("click", handleResetPinClick);
    btn.addEventListener("click", handleResetPinClick);
  });

  // Delete buttons
  document.querySelectorAll(".delete-user-btn").forEach((btn) => {
    btn.removeEventListener("click", handleDeleteUserClick);
    btn.addEventListener("click", handleDeleteUserClick);
  });
}

// Handler functions
function handleEditUserClick(e) {
  e.preventDefault();
  e.stopPropagation();
  const userId = this.getAttribute("data-user-id");
  if (userId) {
    editUser(parseInt(userId));
  }
}

function handleResetPinClick(e) {
  e.preventDefault();
  e.stopPropagation();
  const userId = this.getAttribute("data-user-id");
  if (userId) {
    resetUserPin(parseInt(userId));
  }
}

function handleDeleteUserClick(e) {
  e.preventDefault();
  e.stopPropagation();
  const userId = this.getAttribute("data-user-id");
  if (userId) {
    deleteUser(parseInt(userId));
  }
}

// Expose user management functions globally for onclick handlers
window.editUser = editUser;
window.resetUserPin = resetUserPin;
window.deleteUser = deleteUser;
window.closeEditUserModal = closeEditUserModal;
window.saveUserChanges = saveUserChanges;

// Edit user
async function editUser(userId) {
  const user = users.find((u) => u.id === userId);
  if (!user) return;

  currentEditUserId = userId;

  // Populate edit form
  document.getElementById("edit-user-id").value = user.id;
  document.getElementById("edit-user-name").value = user.name || "";
  document.getElementById("edit-user-pin").value = "";

  // Set role (use role_template if available, otherwise role)
  const roleTemplate = user.role_template || getTemplateNameFromRole(user.role);
  document.getElementById("edit-user-role").value = roleTemplate;

  // Set branch permissions with proper fallback
  const branchPerms = user.branch_permissions ||
    user.branchPermissions || {
      viewAllBranches: false,
      canSwitchBranch: false,
      canManageBranches: false,
      assignedBranches: [],
    };

  const viewAllBranches = document.getElementById(
    "edit-user-view-all-branches",
  );
  const switchBranch = document.getElementById("edit-user-switch-branch");
  const manageBranches = document.getElementById("edit-user-manage-branches");
  const branchSelect = document.getElementById("edit-user-assigned-branches");

  if (viewAllBranches)
    viewAllBranches.checked = branchPerms.viewAllBranches || false;
  if (switchBranch) switchBranch.checked = branchPerms.canSwitchBranch || false;
  if (manageBranches)
    manageBranches.checked = branchPerms.canManageBranches || false;

  // Set assigned branches
  if (branchSelect && branchPerms.assignedBranches) {
    const options = Array.from(branchSelect.options);
    options.forEach((opt) => {
      opt.selected = branchPerms.assignedBranches.includes(opt.value);
    });
  } else if (
    branchSelect &&
    !branchPerms.assignedBranches &&
    !branchPerms.viewAllBranches
  ) {
    // Default: assign current branch
    const options = Array.from(branchSelect.options);
    options.forEach((opt) => {
      opt.selected = currentBranch && opt.value == currentBranch.id;
    });
  }

  updateSelectedBranchesDisplay("edit");

  // IMPORTANT: Open edit modal on top
  const modal = document.getElementById("edit-user-modal");
  if (modal) {
    modal.style.display = "flex";
    bringModalToFront(modal);
  }
}

// Close edit user modal
function closeEditUserModal() {
  document.getElementById("edit-user-modal").style.display = "none";
  currentEditUserId = null;
}

// Save user changes
async function saveUserChanges() {
  const userId = parseInt(document.getElementById("edit-user-id").value);
  const name = document.getElementById("edit-user-name").value.trim();
  const pin = document.getElementById("edit-user-pin").value;
  const roleTemplate = document.getElementById("edit-user-role").value;

  // Get branch permissions
  const viewAllBranches =
    document.getElementById("edit-user-view-all-branches")?.checked || false;
  const canSwitchBranch =
    document.getElementById("edit-user-switch-branch")?.checked || false;
  const canManageBranches =
    document.getElementById("edit-user-manage-branches")?.checked || false;

  // Get assigned branches
  const select = document.getElementById("edit-user-assigned-branches");
  const assignedBranches = select
    ? Array.from(select.selectedOptions).map((opt) => opt.value)
    : [];

  // Validation
  if (!name) {
    showNotification("Please enter user name", "error");
    return;
  }

  if (pin && (pin.length < 6 || pin.length > 8 || !/^\d+$/.test(pin))) {
    showNotification("PIN must be 6-8 digits", "error");
    return;
  }

  // Build update data
  const updateData = {
    name: name,
    role_template: roleTemplate,
    branchPermissions: {
      viewAllBranches: viewAllBranches,
      canSwitchBranch: canSwitchBranch,
      canManageBranches: canManageBranches,
      assignedBranches: assignedBranches,
    },
  };

  // Only include PIN if it was entered
  if (pin) {
    updateData.pin = pin;
  }

  // Show loading on save button
  const saveBtn = document.querySelector("#edit-user-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch(`/api/users/${userId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(updateData),
    });

    const data = await response.json();

    if (data.success) {
      closeEditUserModal();
      await openUserManagement(); // This will reload the users list

      // If this was the current user, show notification that they need to re-login for changes to take effect
      if (currentUser && currentUser.id === userId) {
        showNotification(
          "Your permissions have been updated. Please log out and back in for changes to take effect.",
          "warning",
        );
      } else {
        showNotification("User updated successfully", "success");
      }

      if (typeof addAuditLog === "function") {
        addAuditLog(currentUser?.name, "UPDATE", `Updated user: ${name}`);
      }
    } else {
      showNotification(data.error || "Failed to update user", "error");
    }
  } catch (error) {
    console.error("Failed to update user:", error);
    showNotification("Network error. Please try again.", "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Delete user
function deleteUser(userId) {
  itemToDelete = userId;
  deleteCallback = confirmDeleteUser;
  document.getElementById("delete-message").textContent =
    "Are you sure you want to delete this user?";
  document.getElementById("delete-confirm-modal").style.display = "flex";
}

// Confirm delete user - WITH DATABASE SYNC
async function confirmDeleteUser() {
  try {
    const response = await fetch(`/api/users/${itemToDelete}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      // Close edit-user-modal if it's open for this user
      const editUserModal = document.getElementById("edit-user-modal");
      if (editUserModal && editUserModal.style.display === "flex") {
        closeEditUserModal();
      }

      await loadUsers();
      renderUsersList(users);
      addAuditLog(
        currentUser.name,
        "DELETE",
        `Deleted user ID: ${itemToDelete}`,
      );
      showNotification("User deleted successfully", "success");
    } else {
      showNotification(data.error || "Failed to delete user", "error");
    }
  } catch (error) {
    console.error("Failed to delete user:", error);

    if (
      confirm(
        "Server error. Delete locally only? (Will sync when connection returns)",
      )
    ) {
      const deletedUser = users.find((u) => u.id === itemToDelete);
      users = users.filter((u) => u.id !== itemToDelete);
      saveUsersToLocal();
      addToPendingSync("delete", "user", {
        id: itemToDelete,
        name: deletedUser?.name,
      });

      // Close edit-user-modal if it's open for this user
      const editUserModal = document.getElementById("edit-user-modal");
      if (editUserModal && editUserModal.style.display === "flex") {
        closeEditUserModal();
      }

      renderUsersList(users);
      addAuditLog(
        currentUser.name,
        "DELETE",
        `Deleted user: ${deletedUser?.name} (offline mode - pending sync)`,
      );
      showNotification(
        "User deleted locally. Will sync when connection returns.",
        "warning",
      );
    }
  } finally {
    closeDeleteModal();
  }
}

// Reset user PIN (for admin/manager to reset other users' PINs)
async function resetUserPin(userId) {
  // Check permission
  if (!hasPermission("manageUsers") && currentUser.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  const user = users.find((u) => u.id === userId);
  if (!user) {
    showNotification("User not found", "error");
    return;
  }

  // Don't allow resetting own PIN here (use change PIN modal instead)
  if (currentUser && currentUser.id === userId) {
    showNotification(
      'Use "Change PIN" button to change your own PIN',
      "warning",
    );
    return;
  }

  // Don't allow resetting primary admin (ID 1) unless user is admin
  if (userId === 1 && currentUser.role !== "admin") {
    showNotification("Only admin can reset the primary admin PIN", "error");
    return;
  }

  // Prompt for new PIN
  const newPin = prompt(`Enter new 6-8 digit PIN for ${user.name}:`, "");
  if (!newPin) {
    return; // User cancelled
  }

  // Validate PIN
  if (newPin.length < 6 || newPin.length > 8 || !/^\d+$/.test(newPin)) {
    showNotification("PIN must be 6-8 digits", "error");
    return;
  }

  // Confirm the new PIN
  const confirmPin = prompt(`Confirm new 6-8 digit PIN for ${user.name}:`, "");
  if (newPin !== confirmPin) {
    showNotification("PINs do not match", "error");
    return;
  }

  // Show loading state on the button that was clicked
  const buttons = document.querySelectorAll(
    `button[onclick="resetUserPin(${userId})"]`,
  );
  let clickedBtn = null;
  let originalText = "";

  if (buttons.length > 0) {
    clickedBtn = buttons[0];
    originalText = clickedBtn.innerHTML;
    clickedBtn.innerHTML =
      '<i class="fas fa-spinner fa-spin"></i> Resetting...';
    clickedBtn.disabled = true;
  }

  try {
    // Call the backend API
    const response = await fetch(`/api/users/${userId}/reset-pin`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ pin: newPin }),
    });

    const data = await response.json();

    if (data.success) {
      // Update local users array (mask the PIN)
      const userIndex = users.findIndex((u) => u.id === userId);
      if (userIndex !== -1) {
        users[userIndex].pin = "••••"; // Don't store actual PIN in UI state
      }

      // If the users list is currently rendered, update it
      if (
        document.getElementById("user-management-modal").style.display ===
        "flex"
      ) {
        renderUsersList(users);
      }

      addAuditLog(
        currentUser.name,
        "PIN_RESET",
        `Reset PIN for user: ${user.name}`,
      );
      showNotification(`PIN reset for ${user.name} successfully`, "success");
    } else {
      showNotification(data.error || "Failed to reset PIN", "error");
    }
  } catch (error) {
    console.error("Failed to reset PIN via API:", error);

    // Fallback to localStorage if API fails
    if (confirm("Server error. Update PIN locally? (Offline mode)")) {
      // Hash the new PIN if using hashed PINs
      let hashedPin = newPin;

      // Check if we're using hashed PINs
      const sampleUser = users.find((u) => u.pin && u.pin.length === 64);
      if (sampleUser && typeof hashPIN === "function") {
        try {
          hashedPin = await hashPIN(newPin);
        } catch (e) {
          console.error("Failed to hash PIN:", e);
          // Fall back to plain text
        }
      }

      // Update in localStorage
      const userIndex = users.findIndex((u) => u.id === userId);
      if (userIndex !== -1) {
        users[userIndex].pin = hashedPin;
        saveUsersToLocal();

        // If the users list is currently rendered, update it
        if (
          document.getElementById("user-management-modal").style.display ===
          "flex"
        ) {
          renderUsersList(users);
        }

        addAuditLog(
          currentUser.name,
          "PIN_RESET",
          `Reset PIN for user: ${user.name} (offline mode)`,
        );
        showNotification(
          `PIN reset for ${user.name} successfully (offline mode)`,
          "success",
        );
      }
    }
  } finally {
    // Restore button if it exists
    if (clickedBtn) {
      clickedBtn.innerHTML = originalText;
      clickedBtn.disabled = false;
    }
  }
}

// Add CSS for user management
function addUserManagementStyles() {
  const styleId = "user-management-styles";
  if (document.getElementById(styleId)) return;

  const style = document.createElement("style");
  style.id = styleId;
  style.textContent = `
          body {
            position: relative;
        }
    
        /* Ensure modals stack properly */
        .modal {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.5);
            z-index: ${Z_LAYERS.MODAL_BASE};
            display: none;
            align-items: center;
            justify-content: center;
        }
    
        /* Ensure proper z-index stacking */
        .modal-content {
            position: relative;
        }
        .user-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 15px;
            border-bottom: 1px solid #e0e0e0;
            transition: background 0.2s;
        }
        
        .user-item:hover {
            background: #f8f9fa;
        }
        
        .user-item.current-user {
            background: #e8f5e9;
            border-left: 4px solid #27ae60;
        }
        
        .user-item-info {
            display: flex;
            align-items: center;
            gap: 15px;
            flex: 1;
        }
        
        .user-item-avatar i {
            font-size: 40px;
            color: #7f8c8d;
        }
        
        .user-item.current-user .user-item-avatar i {
            color: #27ae60;
        }
        
        .user-item-details {
            flex: 1;
        }
        
        .user-item-name {
            font-weight: 600;
            font-size: 16px;
            margin-bottom: 5px;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        
        .current-user-badge {
            background: #27ae60;
            color: white;
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
            font-weight: normal;
        }
        
        .user-item-metadata {
            display: flex;
            gap: 15px;
            flex-wrap: wrap;
            font-size: 13px;
        }
        
        .user-item-role {
            padding: 2px 8px;
            border-radius: 4px;
            font-weight: 500;
        }
        
        .user-item-role.role-danger {
            background: #ffebee;
            color: #e74c3c;
        }
        
        .user-item-role.role-warning {
            background: #fff3e0;
            color: #f39c12;
        }
        
        .user-item-role.role-success {
            background: #e8f5e9;
            color: #27ae60;
        }
        
        .user-item-role.role-info {
            background: #e3f2fd;
            color: #3498db;
        }
        
        .user-item-pin, .user-item-created {
            color: #7f8c8d;
            display: flex;
            align-items: center;
            gap: 4px;
        }
        
        .branch-badge {
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        
        .branch-badge.all-branches {
            background: #e8f5e9;
            color: #27ae60;
        }
        
        .branch-badge.no-branch {
            background: #ffebee;
            color: #e74c3c;
        }
        
        .user-item-actions {
            display: flex;
            gap: 5px;
        }
        
        .selected-branches-summary {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-top: 10px;
            padding: 10px;
            background: #f0f7ff;
            border-radius: 6px;
        }
        
        .branch-tag {
            background: white;
            padding: 4px 10px;
            border-radius: 16px;
            font-size: 12px;
            border: 1px solid #3498db;
            color: #3498db;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        
        .branch-tag i {
            font-size: 10px;
            color: #e74c3c;
            cursor: pointer;
            opacity: 0.7;
        }
        
        .branch-tag i:hover {
            opacity: 1;
        }
        
        .branch-multi-select {
            width: 100%;
            min-height: 100px;
            padding: 8px;
            border: 1px solid #ddd;
            border-radius: 6px;
            font-size: 13px;
        }
        
        .branch-multi-select option {
            padding: 8px;
        }
        
        .branch-multi-select option:checked {
            background: #3498db linear-gradient(0deg, #3498db 0%, #3498db 100%);
            color: white;
        }
        
        .permission-checkboxes {
            display: flex;
            flex-direction: column;
            gap: 10px;
            margin-bottom: 15px;
        }
        
        .permission-checkbox-item {
            display: flex;
            align-items: center;
            padding: 8px 12px;
            background: white;
            border: 1px solid #e0e0e0;
            border-radius: 6px;
        }
        
        .permission-checkbox-item:hover {
            background: #f0f7ff;
            border-color: #3498db;
        }
        
        .permission-checkbox-item input[type="checkbox"] {
            width: 18px;
            height: 18px;
            margin-right: 10px;
            accent-color: #3498db;
        }
        
        .permission-checkbox-item label {
            flex: 1;
            cursor: pointer;
            font-size: 14px;
            color: #2c3e50;
        }
        
        .role-preset-badge {
            display: inline-block;
            padding: 6px 12px;
            border-radius: 20px;
            font-size: 12px;
            font-weight: 500;
            margin-right: 8px;
            margin-bottom: 8px;
            cursor: pointer;
            transition: all 0.2s;
            border: 1px solid transparent;
        }
        
        .role-preset-badge.admin {
            background: #e74c3c;
            color: white;
        }
        
        .role-preset-badge.manager {
            background: #f39c12;
            color: white;
        }
        
        .role-preset-badge.cook {
            background: #27ae60;
            color: white;
        }
        
        .role-preset-badge.staff {
            background: #3498db;
            color: white;
        }
        
        .role-preset-badge:hover {
            transform: translateY(-2px);
            box-shadow: 0 2px 8px rgba(0,0,0,0.2);
        }
        
        .permission-preview {
            padding: 8px;
            background: #f8f9fa;
            border-radius: 6px;
            min-height: 36px;
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
        }
        
        .permission-badge {
            display: inline-block;
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 11px;
            font-weight: 500;
        }
        
        .permission-badge.pos {
            background: #e3f2fd;
            color: #1976d2;
        }
        
        .permission-badge.kitchen {
            background: #fff3e0;
            color: #f57c00;
        }
        
        .permission-badge.inventory {
            background: #e8f5e9;
            color: #388e3c;
        }
        
        .permission-badge.reports {
            background: #fce4ec;
            color: #c2185b;
        }
        
        .permission-badge.admin {
            background: #ede7f6;
            color: #5e35b1;
        }
    `;
  document.head.appendChild(style);
}

// Call this on initialization
document.addEventListener("DOMContentLoaded", function () {
  addUserManagementStyles();
});

// Helper to check if PINs are hashed
function arePinsHashed() {
  if (users.length === 0) return false;
  const sampleUser = users.find((u) => u.pin && typeof u.pin === "string");
  return sampleUser && sampleUser.pin.length === 64;
}

// =============================================
// RESTAURANT SETTINGS FUNCTIONS
// =============================================

async function openRestaurantSettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access Denied"), "error");
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/api/restaurant/info`, {
      credentials: "include",
    });
    const info = await response.json();

    document.getElementById("settings-restaurant-name").value = info.name || "";
    document.getElementById("settings-restaurant-address").value =
      info.address || "";
    document.getElementById("settings-restaurant-city").value = info.city || "";
    document.getElementById("settings-restaurant-state").value =
      info.state || "";
    document.getElementById("settings-restaurant-zip").value = info.zip || "";
    document.getElementById("settings-restaurant-phone").value =
      info.phone || "";

    if (info.logo) {
      document.getElementById("logo-preview").src = info.logo;
      document.getElementById("logo-preview").style.display = "block";
      document.getElementById("logo-placeholder").style.display = "none";
      document.getElementById("remove-logo-btn").style.display = "inline-flex";
      window.tempLogoData = info.logo;
    } else {
      document.getElementById("logo-preview").style.display = "none";
      document.getElementById("logo-placeholder").style.display = "flex";
      document.getElementById("remove-logo-btn").style.display = "none";
      window.tempLogoData = null;
    }
  } catch (error) {
    console.error("Failed to load restaurant info:", error);

    const info = JSON.parse(localStorage.getItem("restaurantInfo") || "{}");

    document.getElementById("settings-restaurant-name").value = info.name || "";
    document.getElementById("settings-restaurant-address").value =
      info.address || "";
    document.getElementById("settings-restaurant-city").value = info.city || "";
    document.getElementById("settings-restaurant-state").value =
      info.state || "";
    document.getElementById("settings-restaurant-zip").value = info.zip || "";
    document.getElementById("settings-restaurant-phone").value =
      info.phone || "";

    if (info.logo) {
      document.getElementById("logo-preview").src = info.logo;
      document.getElementById("logo-preview").style.display = "block";
      document.getElementById("logo-placeholder").style.display = "none";
      document.getElementById("remove-logo-btn").style.display = "inline-flex";
      window.tempLogoData = info.logo;
    } else {
      document.getElementById("logo-preview").style.display = "none";
      document.getElementById("logo-placeholder").style.display = "flex";
      document.getElementById("remove-logo-btn").style.display = "none";
      window.tempLogoData = null;
    }
  }

  document.getElementById("restaurant-settings-modal").style.display = "flex";
}

function closeRestaurantSettingsModal() {
  document.getElementById("restaurant-settings-modal").style.display = "none";
}

// Save restaurant settings
const originalSaveRestaurantSettings = window.saveRestaurantSettings;
window.saveRestaurantSettings = async function () {
  const receiptFooter =
    document.getElementById("settings-receipt-footer").value.trim() ||
    "Thank you for dining with us! Please come again.";
  const useBranchFooter =
    document.getElementById("settings-use-branch-footer")?.checked || false;

  const info = {
    name: document.getElementById("settings-restaurant-name").value.trim(),
    address: document
      .getElementById("settings-restaurant-address")
      .value.trim(),
    city: document.getElementById("settings-restaurant-city").value.trim(),
    state: document.getElementById("settings-restaurant-state").value.trim(),
    zip: document.getElementById("settings-restaurant-zip").value.trim(),
    phone: document.getElementById("settings-restaurant-phone").value.trim(),
    email:
      document.getElementById("settings-restaurant-email")?.value.trim() || "",
    tax_rate: parseFloat(
      document.getElementById("tax-rate-display")?.textContent || "16.0",
    ),
    receipt_footer: receiptFooter,
    use_branch_specific_footer: useBranchFooter,
    logo: window.tempLogoData || null,
  };

  const saveBtn = document.querySelector(
    "#restaurant-settings-modal .btn-primary",
  );
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML =
    '<i class="fas fa-spinner fa-spin"></i> Saving to database...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/restaurant/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(info),
    });

    const data = await response.json();

    if (data.success) {
      console.log("✅ Restaurant settings saved to DATABASE");

      // Update cache
      restaurantInfoCache = info;
      localStorage.setItem("restaurantInfo", JSON.stringify(info));

      // Update UI displays
      document.getElementById("restaurant-name-display").textContent =
        info.name;
      document.getElementById("login-restaurant-name").textContent = info.name;
      updateLogoDisplay(info.logo);

      closeRestaurantSettingsModal();
      showNotification("Restaurant settings saved to database!", "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    console.error("Database save failed:", error);
    showNotification("Database error! Settings saved locally only.", "error");

    // Fallback to localStorage
    localStorage.setItem("restaurantInfo", JSON.stringify(info));
    restaurantInfoCache = info;
    closeRestaurantSettingsModal();
    showNotification(
      "Settings saved locally. Will sync when connection is available.",
      "warning",
    );
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
};

// =============================================
// LOGO UPLOAD FUNCTIONS
// =============================================

function handleLogoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  if (file.size > 2 * 1024 * 1024) {
    showNotification(__("Logo Too Large"), "error");
    return;
  }

  if (!file.type.match("image.*")) {
    showNotification(__("Please Select Image"), "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = function (e) {
    const logoData = e.target.result;

    document.getElementById("logo-preview").src = logoData;
    document.getElementById("logo-preview").style.display = "block";
    document.getElementById("logo-placeholder").style.display = "none";
    document.getElementById("remove-logo-btn").style.display = "inline-flex";

    window.tempLogoData = logoData;
  };
  reader.readAsDataURL(file);
}

function removeLogo() {
  document.getElementById("logo-preview").style.display = "none";
  document.getElementById("logo-preview").src = "";
  document.getElementById("logo-placeholder").style.display = "flex";
  document.getElementById("remove-logo-btn").style.display = "none";

  window.tempLogoData = null;

  document.getElementById("logo-upload").value = "";
}

function updateLogoDisplay(logoData) {
  // Update sidebar logo
  const sidebarLogo = document.getElementById("sidebar-logo");
  if (sidebarLogo) {
    if (logoData) {
      sidebarLogo.innerHTML = `<img src="${logoData}" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">`;
    } else {
      sidebarLogo.innerHTML = '<i class="fas fa-utensils"></i>';
    }
  }

  // Update login screen logo
  const loginLogo = document.querySelector(".login-logo");
  if (loginLogo) {
    if (logoData) {
      loginLogo.innerHTML = `<img src="${logoData}" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
    } else {
      loginLogo.innerHTML = '<i class="fas fa-utensils"></i>';
    }
  }

  // Update receipt logo preview in settings modal if open
  const logoPreview = document.getElementById("logo-preview");
  if (logoPreview) {
    if (logoData) {
      logoPreview.src = logoData;
      logoPreview.style.display = "block";
      document.getElementById("logo-placeholder").style.display = "none";
      document.getElementById("remove-logo-btn").style.display = "inline-flex";
    } else {
      logoPreview.style.display = "none";
      document.getElementById("logo-placeholder").style.display = "flex";
      document.getElementById("remove-logo-btn").style.display = "none";
    }
  }
}

async function loadRestaurantInfo() {
  try {
    const response = await fetch("/api/restaurant/info", {
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();
    if (text.trim().startsWith("<")) {
      throw new Error("Server returned HTML");
    }

    const info = JSON.parse(text);

    // Update cache
    restaurantInfoCache = info;
    localStorage.setItem("restaurantInfo", JSON.stringify(info));

    // Update UI elements
    if (info.name) {
      document.getElementById("login-restaurant-name").textContent = info.name;
    }

    const dashboardNameDisplay = document.getElementById(
      "restaurant-name-display",
    );
    if (dashboardNameDisplay) {
      dashboardNameDisplay.textContent = info.name || "Restaurant POS";
    }

    if (info.logo) {
      updateLogoDisplay(info.logo);
    }

    if (info.tax_rate) {
      const taxDisplay = document.getElementById("tax-rate-display");
      if (taxDisplay) {
        taxDisplay.textContent = info.tax_rate;
      }
    }

    console.log("✅ Restaurant info loaded:", info.name);
  } catch (error) {
    console.error("Failed to load restaurant info:", error);

    // Fallback to localStorage
    const saved = localStorage.getItem("restaurantInfo");
    if (saved) {
      try {
        const info = JSON.parse(saved);
        restaurantInfoCache = info;

        if (info.name) {
          document.getElementById("login-restaurant-name").textContent =
            info.name;
        }

        const dashboardNameDisplay = document.getElementById(
          "restaurant-name-display",
        );
        if (dashboardNameDisplay) {
          dashboardNameDisplay.textContent = info.name || "Restaurant POS";
        }

        if (info.logo) {
          updateLogoDisplay(info.logo);
        }

        if (info.tax_rate) {
          const taxDisplay = document.getElementById("tax-rate-display");
          if (taxDisplay) {
            taxDisplay.textContent = info.tax_rate;
          }
        }
      } catch (e) {
        console.error("Error parsing cached restaurant info:", e);
      }
    }
  }
}

// =============================================
// MENU MANAGEMENT
// =============================================

window.openMenuManagement = function () {
  console.log("🔵 Opening menu management");

  const modal = document.getElementById("menu-management-modal");
  if (!modal) {
    console.error("❌ Menu modal not found");
    showNotification("Error: Menu modal not found", "error");
    return;
  }

  modal.style.display = "flex";

  // Load fresh menu items for display
  loadMenuItemsForDisplay();
};

window.closeMenuManagementModal = function () {
  console.log("🔵 Closing menu management");
  const modal = document.getElementById("menu-management-modal");
  if (modal) {
    modal.style.display = "none";
  }

  // Reset form
  const nameInput = document.getElementById("new-menu-name");
  const priceInput = document.getElementById("new-menu-price");
  const categorySelect = document.getElementById("new-menu-category");

  if (nameInput) nameInput.value = "";
  if (priceInput) priceInput.value = "";
  if (categorySelect) categorySelect.value = "Mains";
};

// Load menu items for display
function loadMenuItemsForDisplay() {
  console.log("🔵 Loading menu items for display");

  const list = document.getElementById("menu-items-list");
  if (!list) {
    console.error("❌ Menu items list element not found");
    return;
  }

  // Use the global menuItems array if it has data
  if (menuItems && menuItems.length > 0) {
    displayMenuItems(menuItems);
    return;
  }

  list.innerHTML = '<div class="loading">Loading menu items...</div>';

  // Try to load from localStorage first
  try {
    const savedItems = localStorage.getItem("menuItems");
    if (savedItems) {
      const items = JSON.parse(savedItems);
      if (items.length > 0) {
        displayMenuItems(items);
        menuItems = items;
        return;
      }
    }
  } catch (e) {
    console.log("Error loading from localStorage:", e);
  }

  // Then try API to get latest data
  fetch("/api/menu-items", {
    credentials: "include",
    headers: {
      "Cache-Control": "no-cache",
    },
  })
    .then((response) => {
      if (!response.ok) {
        throw new Error("Network response was not ok");
      }
      return response.json();
    })
    .then((data) => {
      console.log("✅ Menu items loaded from API:", data);
      if (data.items && data.items.length > 0) {
        displayMenuItems(data.items);
        menuItems = data.items;
        localStorage.setItem("menuItems", JSON.stringify(data.items));
      } else if (data.success === false) {
        console.log("API returned error, using localStorage");
      }
    })
    .catch((error) => {
      console.log("Using localStorage (API error):", error);
    });
}

// Display menu items in the list
function displayMenuItems(items) {
  const list = document.getElementById("menu-items-list");
  if (!list) return;

  if (!items || items.length === 0) {
    list.innerHTML =
      '<div class="loading" style="text-align: center; padding: 30px; color: #7f8c8d;">No menu items yet. Add your first item above.</div>';
    return;
  }

  let html = '<div style="display: flex; flex-direction: column; gap: 10px;">';

  items.forEach((item) => {
    const safeName = escapeHtml(item.name);
    const safeCategory = escapeHtml(item.category);
    const safePrice = escapeHtml(formatPrice(item.price));

    // Get recipe status
    const hasRecipe = item.ingredient_count > 0;
    const recipeBadge = hasRecipe
      ? '<span class="badge-success" style="margin-left: 8px;"><i class="fas fa-check"></i> Recipe Ready</span>'
      : '<span class="badge-warning" style="margin-left: 8px;"><i class="fas fa-exclamation-triangle"></i> No Recipe</span>';

    html += `<div style="display: flex; justify-content: space-between; align-items: center; padding: 15px; background: white; border: 1px solid #e0e0e0; border-radius: 8px;" data-item-id="${item.id}">`;
    html += '<div style="display: flex; align-items: center; gap: 15px;">';
    html +=
      '<div style="width: 40px; height: 40px; background: #e8f5e9; border-radius: 8px; display: flex; align-items: center; justify-content: center;">';
    html +=
      '<i class="fas fa-utensils" style="color: #27ae60; font-size: 20px;"></i>';
    html += "</div>";
    html += "<div>";
    html += `<div style="font-weight: 600; font-size: 16px; color: #2c3e50;">${safeName}${recipeBadge}</div>`;
    html += '<div style="display: flex; gap: 10px; margin-top: 4px;">';
    html += `<span style="background: #e3f2fd; color: #1976d2; padding: 2px 8px; border-radius: 12px; font-size: 12px;">${safeCategory}</span>`;
    if (hasRecipe) {
      html += `<span style="color: #7f8c8d; font-size: 12px;"><i class="fas fa-list-ul"></i> ${item.ingredient_count} ingredients</span>`;
    }
    html += "</div>";
    html += "</div>";
    html += "</div>";
    html += '<div style="display: flex; align-items: center; gap: 20px;">';
    html += `<span style="font-weight: bold; color: #27ae60; font-size: 20px;">${safePrice}</span>`;
    html += `<button class="btn-sm btn-info" onclick="manageRecipe(${item.id}, '${safeName}')" title="Manage Recipe">`;
    html += '<i class="fas fa-list-ul"></i> Recipe';
    html += "</button>";
    html += `<button class="delete-menu-item-btn" data-item-id="${item.id}" data-item-name="${safeName}" style="padding: 8px 12px; background: #ffebee; color: #e74c3c; border: 1px solid #ffcdd2; border-radius: 4px; cursor: pointer;">`;
    html += '<i class="fas fa-trash"></i>';
    html += "</button>";
    html += "</div>";
    html += "</div>";
  });

  html += "</div>";
  list.innerHTML = safeHtml(html);

  // Attach event listeners
  const deleteButtons = list.querySelectorAll(".delete-menu-item-btn");
  deleteButtons.forEach((btn) => {
    btn.removeEventListener("click", handleDeleteClick);
    btn.addEventListener("click", handleDeleteClick);
  });
}

// Separate handler function for delete clicks
function handleDeleteClick(event) {
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget;
  const itemId = button.getAttribute("data-item-id");
  const itemName = button.getAttribute("data-item-name");

  if (itemId) {
    console.log("Delete button clicked for item ID:", itemId);
    // Call the delete function
    deleteMenuItem(parseInt(itemId));
  }
}

// Add new menu item
async function addMenuItem() {
  const name = document.getElementById("new-menu-name").value.trim();
  const price = parseFloat(document.getElementById("new-menu-price").value);
  const category = document.getElementById("new-menu-category").value;

  if (!name || isNaN(price) || price <= 0) {
    showNotification("Please enter valid item details", "error");
    return;
  }

  const newItem = { name, price, category };

  const addBtn = document.querySelector("#menu-management-modal .btn-primary");
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  addBtn.disabled = true;

  try {
    const response = await fetch("/api/menu-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(newItem),
    });

    const data = await response.json();

    if (data.success) {
      console.log("✅ Menu item saved to DATABASE");

      // Clear form
      document.getElementById("new-menu-name").value = "";
      document.getElementById("new-menu-price").value = "";
      document.getElementById("new-menu-category").value = "Mains";

      // Refresh menu items from database
      await loadMenuItems();

      // CRITICAL FIX: Update the modal display immediately WITHOUT CLOSING IT
      const modal = document.getElementById("menu-management-modal");
      if (modal && modal.style.display === "flex") {
        // Get current menu items from the global array (already updated by loadMenuItems)
        const currentItems = menuItems;

        // Update the modal display directly using displayMenuItems function
        const listContainer = document.getElementById("menu-items-list");
        if (listContainer) {
          if (currentItems.length === 0) {
            listContainer.innerHTML =
              '<div class="loading" style="text-align: center; padding: 30px; color: #7f8c8d;">No menu items yet. Add your first item above.</div>';
          } else {
            displayMenuItems(currentItems);
          }
        }
      }

      // Update POS menu
      renderMenu();

      showNotification("Menu item added successfully!", "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    console.error("Database save failed:", error);
    showNotification("Database error! Please check your connection.", "error");
  } finally {
    addBtn.innerHTML = originalText;
    addBtn.disabled = false;
  }
}

// Delete menu item
async function deleteMenuItem(itemId) {
  // Find the item in our current menuItems array
  const itemToDelete = menuItems.find((item) => item.id === itemId);

  if (!itemToDelete) {
    showNotification("Item not found. Refreshing menu...", "warning");
    await loadMenuItems();
    renderMenu();
    if (
      document.getElementById("menu-management-modal").style.display === "flex"
    ) {
      loadMenuItemsForDisplay();
    }
    return;
  }

  if (
    !confirm(
      `Are you sure you want to delete "${itemToDelete.name}"? This action cannot be undone.`,
    )
  ) {
    return;
  }

  // Show loading state on the delete button
  const deleteBtn = document.querySelector(`button[data-item-id="${itemId}"]`);
  let originalText = "";
  if (deleteBtn) {
    originalText = deleteBtn.innerHTML;
    deleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    deleteBtn.disabled = true;
  }

  // Check if user is logged in
  if (!currentUser) {
    showNotification("You must be logged in to delete items", "error");
    if (deleteBtn) {
      deleteBtn.innerHTML = originalText;
      deleteBtn.disabled = false;
    }
    return;
  }

  console.log("Current user:", currentUser);
  console.log("Has settings permission:", hasPermission("settings"));

  try {
    // Try to delete from database
    console.log(`Attempting to delete menu item ${itemId} from API...`);

    const response = await fetch(`/api/menu-items/${itemId}`, {
      method: "DELETE",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    });

    // Check if response is ok
    if (!response.ok) {
      // Try to parse error response
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const errorData = await response.json();
        if (errorData.error) {
          errorMessage = errorData.error;
        }
      } catch (e) {
        // If response is not JSON, get text
        const text = await response.text();
        if (text) {
          errorMessage = text;
        }
      }
      console.error("Delete response error:", errorMessage);
      throw new Error(errorMessage);
    }

    const data = await response.json();
    console.log("Delete response:", data);

    if (data.success) {
      console.log("✅ Menu item deleted from database");

      // IMPORTANT: Remove from menuItems array FIRST
      menuItems = menuItems.filter((item) => item.id !== itemId);

      // Update localStorage
      localStorage.setItem("menuItems", JSON.stringify(menuItems));

      // CRITICAL FIX: Update the modal display immediately
      const modal = document.getElementById("menu-management-modal");
      if (modal && modal.style.display === "flex") {
        const listContainer = document.getElementById("menu-items-list");
        if (listContainer) {
          if (menuItems.length === 0) {
            listContainer.innerHTML =
              '<div class="loading" style="text-align: center; padding: 30px; color: #7f8c8d;">No menu items yet. Add your first item above.</div>';
          } else {
            // Use displayMenuItems to rebuild with proper event binding
            displayMenuItems(menuItems);
          }
        }
      }

      // Refresh POS menu
      renderMenu();

      // Also refresh the menu grid if on POS tab
      if (document.getElementById("pos-tab").classList.contains("active")) {
        filterMenu(currentFilter);
      }

      showNotification(
        `"${itemToDelete.name}" deleted successfully`,
        "success",
      );
    } else {
      // If item not found in database, delete from cache only
      if (data.error && data.error.includes("not found")) {
        console.log("Item not in database, removing from cache only");

        // Remove from menuItems array
        menuItems = menuItems.filter((item) => item.id !== itemId);

        // Update localStorage
        localStorage.setItem("menuItems", JSON.stringify(menuItems));

        // Update modal display
        const modal = document.getElementById("menu-management-modal");
        if (modal && modal.style.display === "flex") {
          const listContainer = document.getElementById("menu-items-list");
          if (listContainer) {
            if (menuItems.length === 0) {
              listContainer.innerHTML =
                '<div class="loading" style="text-align: center; padding: 30px; color: #7f8c8d;">No menu items yet. Add your first item above.</div>';
            } else {
              displayMenuItems(menuItems);
            }
          }
        }

        renderMenu();
        if (document.getElementById("pos-tab").classList.contains("active")) {
          filterMenu(currentFilter);
        }

        showNotification(
          `"${escapeHtml(itemToDelete.name)}" removed from local cache`,
          "warning",
        );
      } else {
        throw new Error(data.error || "Database delete failed");
      }
    }
  } catch (error) {
    console.error("Database delete failed:", error);
    showNotification(
      `Failed to delete "${itemToDelete.name}". Error: ${error.message}`,
      "error",
    );
  } finally {
    // Restore button
    if (deleteBtn) {
      deleteBtn.innerHTML = originalText;
      deleteBtn.disabled = false;
    }
  }
}

// COMPLETE VERSION - Syncs all data types
async function syncCacheToDatabase() {
  showNotification("Syncing all cache to database...", "info");

  const results = {
    menuItems: { synced: 0, failed: 0, skipped: 0 },
    inventory: { synced: 0, failed: 0, skipped: 0 },
    customers: { synced: 0, failed: 0, skipped: 0 },
  };

  // Sync menu items
  const cachedMenuItems = JSON.parse(localStorage.getItem("menuItems") || "[]");
  for (const item of cachedMenuItems) {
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
      } else {
        results.menuItems.failed++;
      }
    } catch (error) {
      console.error(`Failed to sync menu item: ${item.name}`, error);
      results.menuItems.failed++;
    }
  }

  // Sync inventory items
  const cachedInventory = JSON.parse(
    localStorage.getItem("inventoryItems") || "[]",
  );
  for (const item of cachedInventory) {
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
      } else {
        results.inventory.failed++;
      }
    } catch (error) {
      console.error(`Failed to sync inventory item: ${item.name}`, error);
      results.inventory.failed++;
    }
  }

  // Sync customers
  const cachedCustomers = JSON.parse(localStorage.getItem("customers") || "[]");
  for (const customer of cachedCustomers) {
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
      } else {
        results.customers.failed++;
      }
    } catch (error) {
      console.error(`Failed to sync customer: ${customer.name}`, error);
      results.customers.failed++;
    }
  }

  // Show summary
  const totalSynced =
    results.menuItems.synced +
    results.inventory.synced +
    results.customers.synced;
  const totalFailed =
    results.menuItems.failed +
    results.inventory.failed +
    results.customers.failed;

  if (totalSynced > 0) {
    showNotification(
      `✅ Synced ${totalSynced} items (${totalFailed} failed)`,
      "success",
    );
  } else if (totalFailed > 0) {
    showNotification(`⚠️ Sync failed for ${totalFailed} items`, "warning");
  } else {
    showNotification("📋 No items to sync", "info");
  }

  // Refresh data
  await loadMenuItems();
  await loadInventory();
  await refreshCustomers();
  renderMenu();
  if (
    document.getElementById("menu-management-modal").style.display === "flex"
  ) {
    loadMenuItemsForDisplay();
  }
}

// Add a button to call this function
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

// Call addSyncButton when settings tab becomes active
document.addEventListener("DOMContentLoaded", function () {
  // Add restore button when settings tab is shown
  const settingsTab = document.getElementById("settings-tab");
  if (settingsTab) {
    let restoreButtonAdded = false;
    const restoreObserver = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        if (
          mutation.target.id === "settings-tab" &&
          mutation.target.classList.contains("active") &&
          !restoreButtonAdded
        ) {
          restoreButtonAdded = true;
          setTimeout(addRestoreButton, 500);
          restoreObserver.disconnect();
        }
      });
    });

    restoreObserver.observe(settingsTab, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }
});

// Safe text content
function safeText(str) {
  if (!str) return "";
  return String(str).replace(/[&<>]/g, function (m) {
    if (m === "&") return "&amp;";
    if (m === "<") return "&lt;";
    if (m === ">") return "&gt;";
    return m;
  });
}

// Safe attribute values
function safeAttr(str) {
  if (!str) return "";
  return String(str).replace(/[&"']/g, function (m) {
    if (m === "&") return "&amp;";
    if (m === '"') return "&quot;";
    if (m === "'") return "&#39;";
    return m;
  });
}

// =============================================
// TAX SETTINGS FUNCTIONS
// =============================================

async function openTaxSettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access Denied"), "error");
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/api/restaurant/info`, {
      credentials: "include",
    });
    const info = await response.json();
    document.getElementById("tax-rate").value = info.tax_rate || 16.0;
  } catch (error) {
    console.error("Failed to load tax rate:", error);
    const info = JSON.parse(localStorage.getItem("restaurantInfo") || "{}");
    document.getElementById("tax-rate").value = info.taxRate || 16.0;
  }

  document.getElementById("tax-settings-modal").style.display = "flex";
}

function closeTaxSettingsModal() {
  document.getElementById("tax-settings-modal").style.display = "none";
}

async function saveTaxSettings() {
  const taxRate = parseFloat(document.getElementById("tax-rate").value);

  // Validate
  if (isNaN(taxRate) || taxRate < 0 || taxRate > 100) {
    showNotification("Please enter a valid tax rate (0-100)", "error");
    return;
  }

  const saveBtn = document.querySelector("#tax-settings-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    // First get current restaurant info
    const getResponse = await fetch("/api/restaurant/info", {
      credentials: "include",
    });
    let info = await getResponse.json();

    info.tax_rate = taxRate;

    // Save to database
    const saveResponse = await fetch("/api/restaurant/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(info),
    });

    const data = await saveResponse.json();

    if (data.success) {
      console.log("✅ Tax rate saved to DATABASE");

      // Update display
      document.getElementById("tax-rate-display").textContent = taxRate;

      // CRITICAL: Refresh all calculations with new rate
      if (cart.length > 0) {
        updateCartTotals(); // Refresh cart display
      }

      // Refresh payment modal if open
      if (document.getElementById("payment-modal").style.display === "flex") {
        updatePaymentModal();
      }

      // Refresh any open reports
      if (document.getElementById("reports-tab").classList.contains("active")) {
        generateReport();
      }

      // Update points conversion info
      const conversionInfo = document.querySelector(".points-conversion-info");
      if (conversionInfo) {
        conversionInfo.innerHTML = `<i class="fas fa-info-circle"></i> 100 loyalty points = KSh 50 off your food subtotal (before ${taxRate}% VAT)`;
      }

      closeTaxSettingsModal();
      showNotification(`Tax rate changed to ${taxRate}%`, "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    console.error("Database save failed:", error);
    showNotification("Database error! Tax rate saved locally only.", "error");

    // Fallback to localStorage
    const info = JSON.parse(localStorage.getItem("restaurantInfo") || "{}");
    info.taxRate = taxRate;
    localStorage.setItem("restaurantInfo", JSON.stringify(info));

    document.getElementById("tax-rate-display").textContent = taxRate;

    // Still refresh UI with new rate
    if (cart.length > 0) updateCartTotals();
    if (document.getElementById("payment-modal").style.display === "flex")
      updatePaymentModal();

    closeTaxSettingsModal();
    showNotification(`Tax rate changed to ${taxRate}% (local only)`, "warning");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// =============================================
// DATA EXPORT FUNCTIONS
// =============================================

function exportAllData() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access Denied"), "error");
    return;
  }

  const data = {
    users: JSON.parse(localStorage.getItem("users") || "[]"),
    restaurantInfo: JSON.parse(localStorage.getItem("restaurantInfo") || "{}"),
    menuItems: JSON.parse(localStorage.getItem("menuItems") || "[]"),
    inventoryItems: JSON.parse(localStorage.getItem("inventoryItems") || "[]"),
    kitchenOrders: JSON.parse(localStorage.getItem("kitchenOrders") || "[]"),
    dailySales: JSON.parse(localStorage.getItem("dailySales") || "[]"),
    customers: JSON.parse(localStorage.getItem("customers") || "[]"),
    auditLogs: auditLogs,
    hardwareSettings: hardwareSettings,
    currencySymbol: currencySymbol,
    currencyCode: currencyCode,
    exchangeRate: exchangeRate,
    exportDate: new Date().toISOString(),
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pos-backup-${new Date().toISOString().split("T")[0]}.json`;
  a.click();

  addAuditLog(currentUser.name, "EXPORT", "Exported all data");
  showNotification(__("Data Exported"), "success");
}

// =============================================
// RESTORE/IMPORT FUNCTIONS
// =============================================

// Open restore modal
function openRestoreModal() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  // Create modal if it doesn't exist
  if (!document.getElementById("restore-modal")) {
    createRestoreModal();
  }

  document.getElementById("restore-modal").style.display = "flex";
}

// Create restore modal
function createRestoreModal() {
  const modal = document.createElement("div");
  modal.id = "restore-modal";
  modal.className = "modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "restore-title");

  modal.innerHTML = `
        <div class="modal-content" style="max-width: 500px;">
            <div class="modal-header modal-header-orange">
                <h3 id="restore-title"> Restore from Backup</h3>
                <button class="close" onclick="closeRestoreModal()" aria-label="Close">&times;</button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label>Select Backup File (JSON)</label>
                    <input type="file" id="restore-file" accept=".json" class="form-control">
                    <small class="input-hint">Choose a previously exported backup file</small>
                </div>
                
                <div class="alert alert-warning" style="margin-top: 20px;">
                    <i class="fas fa-exclamation-triangle"></i>
                    <strong>Warning:</strong> Restoring will overwrite ALL current data!
                </div>
                
                <div id="restore-preview" style="margin-top: 20px; display: none;">
                    <h4>Backup Summary:</h4>
                    <div id="restore-summary" style="background: #f8f9fa; padding: 15px; border-radius: 8px;"></div>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn btn-secondary" onclick="closeRestoreModal()">Cancel</button>
                <button class="btn btn-danger" onclick="restoreFromBackup()" id="restore-btn" disabled>Restore Data</button>
            </div>
        </div>
    `;

  document.body.appendChild(modal);

  // Add event listener for file selection
  document
    .getElementById("restore-file")
    .addEventListener("change", function (e) {
      const file = e.target.files[0];
      const restoreBtn = document.getElementById("restore-btn");

      if (file) {
        // Preview backup contents
        previewBackup(file);
        restoreBtn.disabled = false;
      } else {
        document.getElementById("restore-preview").style.display = "none";
        restoreBtn.disabled = true;
      }
    });
}

// Close restore modal
function closeRestoreModal() {
  const modal = document.getElementById("restore-modal");
  if (modal) {
    modal.style.display = "none";
    document.getElementById("restore-file").value = "";
    document.getElementById("restore-preview").style.display = "none";
    document.getElementById("restore-btn").disabled = true;
  }
}

// Preview backup file
function previewBackup(file) {
  const reader = new FileReader();

  reader.onload = function (e) {
    try {
      const backup = JSON.parse(e.target.result);
      const preview = document.getElementById("restore-preview");
      const summary = document.getElementById("restore-summary");

      // Count items in backup
      const counts = {
        users: backup.users?.length || 0,
        menuItems: backup.menuItems?.length || 0,
        inventoryItems: backup.inventoryItems?.length || 0,
        customers: backup.customers?.length || 0,
        dailySales: backup.dailySales?.length || 0,
        auditLogs: backup.auditLogs?.length || 0,
      };

      summary.innerHTML = `
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                    <div><strong>Export Date:</strong></div>
                    <div>${backup.exportDate || "Unknown"}</div>
                    
                    <div><strong>Users:</strong></div>
                    <div>${counts.users}</div>
                    
                    <div><strong>Menu Items:</strong></div>
                    <div>${counts.menuItems}</div>
                    
                    <div><strong>Inventory Items:</strong></div>
                    <div>${counts.inventoryItems}</div>
                    
                    <div><strong>Customers:</strong></div>
                    <div>${counts.customers}</div>
                    
                    <div><strong>Sales Records:</strong></div>
                    <div>${counts.dailySales}</div>
                    
                    <div><strong>Audit Logs:</strong></div>
                    <div>${counts.auditLogs}</div>
                </div>
                <p style="color: #e74c3c; margin-top: 15px; font-weight: bold;">
                    ⚠️ This will replace ALL current data!
                </p>
            `;

      preview.style.display = "block";
    } catch (error) {
      showNotification("Invalid backup file: " + error.message, "error");
      document.getElementById("restore-btn").disabled = true;
    }
  };

  reader.readAsText(file);
}

// Restore from backup
async function restoreFromBackup() {
  if (
    !confirm(
      "⚠️ WARNING: This will overwrite ALL current data. Are you ABSOLUTELY sure?",
    )
  ) {
    return;
  }

  const fileInput = document.getElementById("restore-file");
  const file = fileInput.files[0];

  if (!file) {
    showNotification("Please select a backup file", "error");
    return;
  }

  const reader = new FileReader();

  reader.onload = async function (e) {
    try {
      const backup = JSON.parse(e.target.result);

      showNotification("Restoring data...", "info");

      // Try API first (if you have backend endpoints)
      try {
        await restoreViaAPI(backup);
      } catch (apiError) {
        console.log("API restore failed, using localStorage:", apiError);
        restoreToLocalStorage(backup);
      }

      closeRestoreModal();
      showNotification(
        "✅ System restored successfully! Page will reload...",
        "success",
      );

      // Reload page after 2 seconds
      setTimeout(() => {
        window.location.reload();
      }, 2000);
    } catch (error) {
      showNotification("Failed to restore: " + error.message, "error");
    }
  };

  reader.readAsText(file);
}

// Restore to localStorage (offline mode)
function restoreToLocalStorage(backup) {
  // Restore all data to localStorage
  if (backup.users) localStorage.setItem("users", JSON.stringify(backup.users));
  if (backup.restaurantInfo)
    localStorage.setItem(
      "restaurantInfo",
      JSON.stringify(backup.restaurantInfo),
    );
  if (backup.menuItems)
    localStorage.setItem("menuItems", JSON.stringify(backup.menuItems));
  if (backup.inventoryItems)
    localStorage.setItem(
      "inventoryItems",
      JSON.stringify(backup.inventoryItems),
    );
  if (backup.kitchenOrders)
    localStorage.setItem("kitchenOrders", JSON.stringify(backup.kitchenOrders));
  if (backup.dailySales)
    localStorage.setItem("dailySales", JSON.stringify(backup.dailySales));
  if (backup.customers)
    localStorage.setItem("customers", JSON.stringify(backup.customers));
  if (backup.auditLogs)
    localStorage.setItem("auditLogs", JSON.stringify(backup.auditLogs));
  if (backup.hardwareSettings)
    localStorage.setItem(
      "hardwareSettings",
      JSON.stringify(backup.hardwareSettings),
    );
  if (backup.currencySymbol)
    localStorage.setItem("currencySymbol", backup.currencySymbol);
  if (backup.currencyCode)
    localStorage.setItem("currencyCode", backup.currencyCode);
  if (backup.exchangeRate)
    localStorage.setItem("exchangeRate", backup.exchangeRate);

  console.log("✅ Data restored to localStorage");
}

// Restore via API (requires backend endpoints to handle each data type)
async function restoreViaAPI(backup) {
  const promises = [];

  // Users (with PIN hashing handled by server)
  if (backup.users && backup.users.length > 0) {
    promises.push(
      fetch("/api/restore/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ users: backup.users }),
      }),
    );
  }

  // Restaurant Info
  if (backup.restaurantInfo) {
    promises.push(
      fetch("/api/restore/restaurant-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backup.restaurantInfo),
      }),
    );
  }

  // Menu Items
  if (backup.menuItems && backup.menuItems.length > 0) {
    promises.push(
      fetch("/api/restore/menu-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: backup.menuItems }),
      }),
    );
  }

  // Inventory Items
  if (backup.inventoryItems && backup.inventoryItems.length > 0) {
    promises.push(
      fetch("/api/restore/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: backup.inventoryItems }),
      }),
    );
  }

  // Kitchen Orders
  if (backup.kitchenOrders && backup.kitchenOrders.length > 0) {
    promises.push(
      fetch("/api/restore/kitchen-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orders: backup.kitchenOrders }),
      }),
    );
  }

  // Daily Sales / Order History
  if (backup.dailySales && backup.dailySales.length > 0) {
    promises.push(
      fetch("/api/restore/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sales: backup.dailySales }),
      }),
    );
  }

  // Customers
  if (backup.customers && backup.customers.length > 0) {
    promises.push(
      fetch("/api/restore/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customers: backup.customers }),
      }),
    );
  }

  // Audit Logs
  if (backup.auditLogs && backup.auditLogs.length > 0) {
    promises.push(
      fetch("/api/restore/audit-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logs: backup.auditLogs }),
      }),
    );
  }

  // Hardware Settings
  if (backup.hardwareSettings) {
    promises.push(
      fetch("/api/restore/hardware-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backup.hardwareSettings),
      }),
    );
  }

  // Currency Settings
  if (backup.currencySymbol || backup.currencyCode || backup.exchangeRate) {
    promises.push(
      fetch("/api/restore/currency-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: backup.currencySymbol || "KSh",
          code: backup.currencyCode || "KES",
          rate: backup.exchangeRate || 1.0,
        }),
      }),
    );
  }

  // Inventory Transactions (if present)
  if (backup.inventoryTransactions && backup.inventoryTransactions.length > 0) {
    promises.push(
      fetch("/api/restore/inventory-transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactions: backup.inventoryTransactions }),
      }),
    );
  }

  // Wait for all restore operations to complete
  if (promises.length > 0) {
    try {
      const results = await Promise.allSettled(promises);

      // Log any failures
      results.forEach((result, index) => {
        if (result.status === "rejected") {
          console.error(`Restore operation ${index} failed:`, result.reason);
        }
      });

      console.log(
        `✅ Data restored via API: ${results.filter((r) => r.status === "fulfilled").length}/${promises.length} operations successful`,
      );
    } catch (error) {
      console.error("Error during API restore:", error);
      throw error; // Re-throw to trigger localStorage fallback
    }
  } else {
    console.log("No data to restore via API");
  }
}

// Add restore button to Settings page
function addRestoreButton() {
  const backupCard = Array.from(
    document.querySelectorAll(".settings-card"),
  ).find((card) => {
    const header = card.querySelector(".settings-card-header h3");
    return header && header.textContent.includes("Backup & Restore");
  });

  if (backupCard) {
    const body = backupCard.querySelector(".settings-card-body");

    if (body && !body.querySelector(".restore-backup-btn")) {
      // Add separator
      const separator = document.createElement("hr");
      separator.style.margin = "15px 0";
      body.appendChild(separator);

      // Create restore button
      const restoreBtn = document.createElement("button");
      restoreBtn.className = "btn btn-danger restore-backup-btn";
      restoreBtn.style.marginTop = "10px";
      restoreBtn.style.width = "100%";
      restoreBtn.innerHTML =
        '<i class="fas fa-upload"></i> Restore from Backup';
      restoreBtn.onclick = openRestoreModal;
      body.appendChild(restoreBtn);

      // Add hint text
      const hint = document.createElement("small");
      hint.className = "input-hint";
      hint.style.display = "block";
      hint.style.marginTop = "5px";
      hint.textContent =
        "Restore data from a previous backup (overwrites all current data)";
      body.appendChild(hint);
    }
  }
}

// Call this after DOM loads
document.addEventListener("DOMContentLoaded", function () {
  // Your existing code...

  // Add restore button when settings tab is shown
  const observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      if (
        mutation.target.id === "settings-tab" &&
        mutation.target.classList.contains("active")
      ) {
        setTimeout(addRestoreButton, 500);
      }
    });
  });

  observer.observe(document.getElementById("settings-tab"), {
    attributes: true,
    attributeFilter: ["class"],
  });
});

// =============================================
// DATA LOADING FUNCTIONS
// =============================================

function loadReports() {
  console.log("Loading reports...");
  initReportFilters();
  generateReport();
}

async function loadAllData() {
  console.log("🔄 loadAllData called");

  // First, ensure permissions are applied
  if (currentUser) {
    console.log("📋 Applying permissions for user:", currentUser.name);
    applyPermissions();
  }

  // Then load all data
  await loadMenuItems();
  await loadInventory();
  await loadSavedKitchenOrders();
  await updateDashboardMetrics();

  const salesData = await getSalesData();
  if (salesData && salesData.length > 0) {
    updateCharts();
    updateTopItems();
  } else {
    updateCharts();
  }

  updateLowStockAlerts();

  if (hasPermission("reports")) {
    loadReports();
  }

  // Re-apply permissions after data load (in case any dynamic elements were added)
  setTimeout(() => {
    if (currentUser) {
      applyPermissions();
    }
  }, 500);
}

async function refreshData() {
  await loadInventory();
  await loadSavedKitchenOrders();
  await updateDashboardMetrics();

  const salesData = await getSalesData();

  updateCharts();
  updateTopItems();

  updateLowStockAlerts();
  showNotification(__("Data Refreshed"), "success");
}

// =============================================
// TAB SWITCHING
// =============================================

function switchTab(tabName, event) {
  saveCurrentTab(tabName);

  console.log(`🔄 switchTab called for: ${tabName}`);
  console.log(`Current user role: ${currentUser?.role}`);
  console.log(
    `Current user permissions:`,
    JSON.stringify(currentUser?.permissions, null, 2),
  );

  // Define which permission each tab requires
  const tabPermissionMap = {
    pos: "pos",
    kitchen: "kitchen",
    inventory: "inventory",
    reports: "reports",
    settings: "settings",
  };

  // CHECK PERMISSIONS
  let hasAccess = true;

  // Overview tab - special handling
  if (tabName === "overview") {
    if (currentUser?.role === "cook") {
      hasAccess = false;
      showNotification("Access Denied - Cooks cannot view Overview", "error");
      return false;
    }
    hasAccess = true;
  }
  // Settings tab - special handling
  else if (tabName === "settings") {
    if (currentUser?.role === "admin") {
      hasAccess = true;
    } else if (currentUser?.permissions?.settings === true) {
      hasAccess = true;
    } else {
      hasAccess = false;
    }
    console.log(`Settings access: ${hasAccess}`);
  }
  // All other tabs - check permissions
  else if (tabPermissionMap[tabName]) {
    const requiredPerm = tabPermissionMap[tabName];

    // Check if user has the required permission
    if (
      currentUser?.permissions &&
      currentUser.permissions[requiredPerm] === true
    ) {
      hasAccess = true;
      console.log(`✅ User has ${requiredPerm} permission = true`);
    }
    // Special role overrides
    else if (tabName === "kitchen" && currentUser?.role === "cook") {
      hasAccess = true;
      console.log(`✅ Cook role grants kitchen access`);
    } else if (
      tabName === "pos" &&
      (currentUser?.role === "cashier" ||
        currentUser?.role === "waiter" ||
        currentUser?.role === "bartender")
    ) {
      hasAccess = true;
      console.log(`✅ ${currentUser?.role} role grants POS access`);
    } else {
      hasAccess = false;
      console.log(`❌ User does NOT have ${requiredPerm} permission`);
    }
  }

  if (!hasAccess) {
    console.warn(`Access denied for tab: ${tabName}`);
    showNotification(
      `Access Denied - You don't have permission to view ${tabName}`,
      "error",
    );
    return false;
  }

  // Update navigation active state
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.remove("active");
    item.setAttribute("aria-current", "false");
  });

  if (event && event.currentTarget) {
    event.currentTarget.classList.add("active");
    event.currentTarget.setAttribute("aria-current", "page");
  } else {
    // Find and activate the nav item by tab name
    const navItem = Array.from(document.querySelectorAll(".nav-item")).find(
      (item) => {
        const onclick = item.getAttribute("onclick");
        return onclick && onclick.includes(`'${tabName}'`);
      },
    );
    if (navItem) {
      navItem.classList.add("active");
      navItem.setAttribute("aria-current", "page");
    }
  }

  // Update content visibility
  document.querySelectorAll(".tab-content").forEach((tab) => {
    tab.classList.remove("active");
    tab.setAttribute("aria-hidden", "true");
  });

  const activeTab = document.getElementById(`${tabName}-tab`);
  if (activeTab) {
    activeTab.classList.add("active");
    activeTab.setAttribute("aria-hidden", "false");
    console.log(`✅ Activated tab content: ${tabName}-tab`);
  } else {
    console.error(`Tab content not found: ${tabName}-tab`);
    return false;
  }

  // Update page title
  const titles = {
    overview: "Overview",
    pos: "Point of Sale",
    kitchen: "Kitchen Display",
    inventory: "Inventory",
    reports: "Reports",
    settings: "Settings",
  };

  const pageTitle = document.getElementById("page-title");
  if (pageTitle) {
    pageTitle.textContent = titles[tabName] || tabName;
  }

  // Load tab-specific data after switching
  setTimeout(() => {
    if (tabName === "inventory") {
      loadInventory();
    } else if (tabName === "reports") {
      if (typeof loadReports === "function") loadReports();
      if (typeof generateReport === "function") generateReport();
    } else if (tabName === "overview") {
      getSalesData().then(() => {
        updateDashboardMetrics();
        updateCharts();
        updateTopItems();
        updateLowStockAlerts();
        if (typeof renderTablesOverviewIfNeeded === "function")
          renderTablesOverviewIfNeeded();
      });
    } else if (tabName === "kitchen") {
      renderKitchenOrders();
    } else if (tabName === "pos") {
      if (menuItems.length === 0) {
        loadMenuItems();
      }
    }
  }, 50);

  console.log(`✅ Switched to tab: ${tabName}`);
  return true;
}

// Auto-sync when tab becomes visible again
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    const dashboard = document.getElementById("dashboard");
    if (dashboard && dashboard.style.display === "block") {
      console.log("👁️ Tab visible - auto-syncing...");
      autoSyncAllData();
    }
  }
});

// =============================================
// MENU FUNCTIONS - FOR POS DISPLAY
// =============================================

async function loadMenuItems() {
  console.log("🔵 Loading menu items...");

  try {
    const response = await fetch(`${API_BASE}/api/menu-items`, {
      credentials: "include",
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();

    if (data.success === false) {
      throw new Error(data.error || "API returned error");
    }

    if (data.items && Array.isArray(data.items)) {
      menuItems = data.items;
      console.log(`✅ Menu auto-synced: ${menuItems.length} items from API`);
      localStorage.setItem("menuItems", JSON.stringify(menuItems));
    } else {
      // Fallback to localStorage
      const saved = localStorage.getItem("menuItems");
      menuItems = saved ? JSON.parse(saved) : [];
      console.log(`⚠️ Using cached menu: ${menuItems.length} items`);
    }

    filterMenu("all");
  } catch (error) {
    console.error("Failed to load menu items:", error);

    // Fallback to localStorage
    const saved = localStorage.getItem("menuItems");
    if (saved) {
      try {
        menuItems = JSON.parse(saved);
        filterMenu("all");
        console.log(
          `⚠️ Offline mode - using cached menu: ${menuItems.length} items`,
        );
      } catch (e) {
        console.error("Failed to parse cached menu items:", e);
        menuItems = [];
      }
    } else {
      menuItems = [];
    }
  }
}

function filterMenu(category, event) {
  currentFilter = category;

  document.querySelectorAll(".category-btn").forEach((btn) => {
    btn.classList.remove("active");
  });

  if (event && event.currentTarget) {
    event.currentTarget.classList.add("active");
  }

  renderMenu();
}

function searchMenu() {
  renderMenu();
}

function renderMenu() {
  const grid = document.getElementById("menu-grid");
  if (!grid) return;

  const searchTerm =
    document.getElementById("menu-search")?.value.toLowerCase() || "";

  let filtered = [...menuItems];

  if (currentFilter !== "all") {
    filtered = filtered.filter((item) => item.category === currentFilter);
  }

  if (searchTerm) {
    filtered = filtered.filter((item) =>
      item.name.toLowerCase().includes(searchTerm),
    );
  }

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div class="loading">' +
      escapeHtml(__("No Menu Items Found")) +
      "</div>";
    return;
  }

  let html = "";
  for (const item of filtered) {
    html += '<div class="menu-item" onclick="addToCart(' + item.id + ')">';
    html += '<div class="menu-item-name">' + escapeHtml(item.name) + "</div>";
    html +=
      '<div class="price">' + escapeHtml(formatPrice(item.price)) + "</div>";
    html += "</div>";
  }

  grid.innerHTML = html;
}

// =============================================
// CART FUNCTIONS
// =============================================

const originalAddToCart = window.addToCart;
window.addToCart = function (itemId) {
  const item = menuItems.find((i) => i.id === itemId);
  if (item) {
    // Validate price
    const price = parseFloat(item.price);
    if (isNaN(price) || price <= 0) {
      showNotification(`Invalid price for ${item.name}`, "error");
      return;
    }

    const itemToAdd = {
      id: item.id,
      name: item.name,
      price: price,
      category: item.category,
    };
    cart.push(itemToAdd);
    renderCart();
    document.getElementById("checkout-btn").disabled = false;
    showNotification(`${escapeHtml(item.name)} added to cart`, "success");
  }
};

function renderCart() {
  const cartDiv = document.getElementById("cart-items");
  if (!cartDiv) return;

  if (cart.length === 0) {
    cartDiv.innerHTML =
      '<div class="empty-cart">' + __("No Items In Cart") + "</div>";
    updateCartTotals();
    return;
  }

  // Group identical items for display
  const itemMap = new Map();
  cart.forEach((item) => {
    const key = `${item.id}-${item.name}`;
    const price = parseFloat(item.price) || 0;

    if (itemMap.has(key)) {
      const existing = itemMap.get(key);
      existing.quantity += 1;
    } else {
      itemMap.set(key, {
        id: item.id,
        name: item.name,
        price: price,
        quantity: 1,
      });
    }
  });

  const groupedCart = Array.from(itemMap.values());

  let html = "";
  groupedCart.forEach((item) => {
    const itemTotal = item.price * item.quantity;
    html += '<div class="cart-item">';
    html += '<div class="cart-item-info">';
    html +=
      '<div class="cart-item-name">' +
      escapeHtml(item.name) +
      (item.quantity > 1 ? " (x" + item.quantity + ")" : "") +
      "</div>";
    html += "</div>";
    html += '<div class="cart-item-price">' + formatPrice(itemTotal) + "</div>";
    html += '<div class="cart-item-actions">';
    html +=
      '<button onclick="removeFromCartByItemId(' +
      item.id +
      ')"><i class="fas fa-trash"></i></button>';
    html += "</div>";
    html += "</div>";
  });

  cartDiv.innerHTML = html;
  updateCartTotals();
}

function removeFromCartByItemId(itemId) {
  // Find the item in cart
  const itemIndex = cart.findIndex((item) => item.id === itemId);

  if (itemIndex !== -1) {
    const itemName = cart[itemIndex].name;
    cart.splice(itemIndex, 1); // Remove the item
    renderCart();
    document.getElementById("checkout-btn").disabled = cart.length === 0;
    showNotification(`${itemName} removed from cart`, "info");
  }
}

function clearCart() {
  cart = [];
  selectedCustomer = null;
  hideCustomerSelection();
  renderCart();
  document.getElementById("checkout-btn").disabled = true;
}

// Calculate loyalty discount based on customer points
function calculateLoyaltyDiscount() {
  if (!selectedCustomer) return 0;

  const points = selectedCustomer.loyaltyPoints || 0;

  // Tier system: Bronze (0-499): 0%, Silver (500-999): 5%, Gold (1000+): 10%
  if (points >= 1000) {
    return 0.1; // 10% discount for Gold tier
  } else if (points >= 500) {
    return 0.05; // 5% discount for Silver tier
  }
  return 0; // No discount for Bronze
}

// Calculate points to earn based on subtotal
function calculatePointsToEarn(subtotal) {
  // 1 point per 100 KSh spent
  return Math.floor(subtotal / 100);
}

// Get customer tier name
function getCustomerTier(points) {
  if (points >= 1000) return __("gold");
  if (points >= 500) return __("silver");
  return __("bronze");
}

function updateCartTotals() {
  // Ensure all prices are numbers with proper rounding
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return roundToPrecision(sum + price, 2);
  }, 0);

  // DYNAMIC VAT CALCULATION - Reads from current settings
  const vatRate = getCurrentVATRate();
  const vatAmount = calculateDynamicVATAmount(subtotalKES);
  const taxableAmount = calculateDynamicTaxableAmount(subtotalKES);

  // Calculate loyalty discount (applies to taxable amount only)
  let loyaltyDiscount = 0;
  let discountAmount = 0;
  let finalTotal = subtotalKES; // Start with subtotal (includes VAT)

  if (selectedCustomer) {
    const discountRate = calculateLoyaltyDiscount();
    if (discountRate > 0) {
      discountAmount = roundToPrecision(taxableAmount * discountRate, 2);
      // Apply discount to taxable amount, then add VAT back
      const afterDiscountTaxable = roundToPrecision(
        taxableAmount - discountAmount,
        2,
      );
      finalTotal = roundToPrecision(afterDiscountTaxable + vatAmount, 2);
      loyaltyDiscount = discountAmount;
    }
  } else {
    finalTotal = subtotalKES; // No discount, full price with VAT
  }

  // Calculate points to earn (based on taxable amount, 1 point per KSh 100)
  const pointsEarned = Math.floor(taxableAmount / 100);

  // Update display
  const cartSubtotal = document.getElementById("cart-subtotal");
  if (cartSubtotal) {
    cartSubtotal.textContent = formatPrice(subtotalKES);
  }

  // Show/hide discount row
  const discountRow = document.getElementById("discount-row");
  const cartDiscount = document.getElementById("cart-discount");
  if (discountRow && cartDiscount) {
    if (loyaltyDiscount > 0) {
      discountRow.style.display = "flex";
      cartDiscount.textContent = "-" + formatPrice(loyaltyDiscount);
    } else {
      discountRow.style.display = "none";
    }
  }

  // Update VAT display with current rate
  const cartTax = document.getElementById("cart-tax");
  if (cartTax) {
    cartTax.textContent = formatPrice(vatAmount);
  }

  // Optional: Show taxable amount in a tooltip or small text
  let taxableRow = document.getElementById("cart-taxable-row");
  if (!taxableRow && document.querySelector(".cart-summary")) {
    const summaryDiv = document.querySelector(".cart-summary");
    if (summaryDiv && !document.getElementById("cart-taxable-row")) {
      taxableRow = document.createElement("div");
      taxableRow.id = "cart-taxable-row";
      taxableRow.className = "summary-row";
      taxableRow.style.fontSize = "11px";
      taxableRow.style.color = "#7f8c8d";
      taxableRow.style.display = "flex";
      taxableRow.style.justifyContent = "space-between";
      // Insert before the total row
      const totalRow = summaryDiv.querySelector(".total");
      if (totalRow) {
        summaryDiv.insertBefore(taxableRow, totalRow);
      } else {
        summaryDiv.appendChild(taxableRow);
      }
    }
    taxableRow = document.getElementById("cart-taxable-row");
  }
  if (taxableRow) {
    taxableRow.innerHTML = `
      <span><i class="fas fa-receipt"></i> Taxable Amount (before ${vatRate}% VAT):</span>
      <span>${formatPrice(taxableAmount)}</span>
    `;
    taxableRow.style.display = "flex";
  }

  // Update total display - NOW INCLUDES VAT!
  const cartTotal = document.getElementById("cart-total");
  if (cartTotal) {
    cartTotal.textContent = formatPrice(finalTotal);
  }

  // Update points to earn display
  const pointsRow = document.getElementById("points-to-earn-row");
  const pointsSpan = document.getElementById("points-to-earn");
  if (pointsRow && pointsSpan) {
    if (selectedCustomer && pointsEarned > 0) {
      pointsRow.style.display = "flex";
      pointsSpan.textContent = pointsEarned;
    } else {
      pointsRow.style.display = "none";
    }
  }
}

// =============================================
// INVENTORY FUNCTIONS
// =============================================

async function loadInventory() {
  try {
    // Always fetch fresh data from API first
    const response = await fetch(`${API_BASE}/api/inventory`, {
      credentials: "include",
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });

    const data = await response.json();

    if (data.success && data.inventory) {
      // Update global variable
      inventoryItems = data.inventory;
      // Update localStorage with fresh data
      localStorage.setItem("inventoryItems", JSON.stringify(inventoryItems));
      console.log(
        `✅ Inventory auto-synced: ${inventoryItems.length} items from API`,
      );
    } else {
      // Fallback to localStorage if API fails
      const saved = localStorage.getItem("inventoryItems");
      inventoryItems = saved ? JSON.parse(saved) : [];
      console.log(`⚠️ Using cached inventory: ${inventoryItems.length} items`);
    }
  } catch (error) {
    console.error("Failed to load inventory from API:", error);
    // Fallback to localStorage
    const saved = localStorage.getItem("inventoryItems");
    inventoryItems = saved ? JSON.parse(saved) : [];
    console.log(
      `⚠️ Offline mode - using cached inventory: ${inventoryItems.length} items`,
    );
  }

  // Update UI
  renderInventory(inventoryItems);
  populateInventoryDropdown();
}

function renderInventory(items) {
  const tbody = document.getElementById("inventory-body");
  if (!tbody) return;

  if (!items || items.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="loading">' +
      escapeHtml(__("No Inventory Items Found")) +
      "</td></tr>";
    updateInventoryStats(0, 0);
    return;
  }

  // Calculate stats
  const lowStock = items.filter(
    (item) => item.stock > 0 && item.stock <= item.reorder,
  ).length;
  const outOfStock = items.filter((item) => item.stock <= 0).length;
  const totalValueKES = calculateTotalInventoryValue();
  const alertCount = lowStock + outOfStock;

  // Update stats display
  updateInventoryStats(totalValueKES, alertCount);

  let html = "";
  for (const item of items) {
    if (!item) continue;

    let statusClass = "badge-success";
    let statusText = __("In Stock");

    // Use rounded stock for comparison
    const stockValue = roundToPrecision(item.stock, 3);

    if (stockValue <= 0) {
      statusClass = "badge-danger";
      statusText = __("Out Of Stock");
    } else if (stockValue <= item.reorder) {
      statusClass = "badge-warning";
      statusText = __("Low Stock");
    }

    // Format stock display
    let stockDisplay;
    if (
      item.unit === "kg" ||
      item.unit === "liter" ||
      item.unit === "g" ||
      item.unit === "ml"
    ) {
      stockDisplay = roundToPrecision(stockValue, 2).toFixed(1);
    } else {
      stockDisplay = Math.round(stockValue);
    }

    // Unit display mapping
    const unitMap = {
      kg: "kg",
      g: "g",
      liter: "L",
      ml: "ml",
      piece: "pcs",
      bunch: __("bunches"),
      head: __("heads"),
      crate: __("crates"),
      bottle: __("bottles"),
      pack: __("packs"),
      meter: "m",
      whole: __("whole"),
    };
    const unitDisplay = unitMap[item.unit] || item.unit;

    // Check if item is on menu
    const matchingMenuItem = menuItems.find(
      (menuItem) =>
        menuItem &&
        menuItem.name &&
        item.name &&
        menuItem.name.toLowerCase().includes(item.name.toLowerCase()),
    );

    const warningIcon =
      stockValue <= 0 && matchingMenuItem
        ? '<span class="warning-icon" title="' +
          escapeHtml(__("Item on menu but out of stock")) +
          '"><i class="fas fa-exclamation-triangle"></i></span> '
        : "";

    html += "<tr>";
    html +=
      "<td>" + warningIcon + escapeHtml(item.name || __("unnamed")) + "</td>";
    html += "<td>" + escapeHtml(String(stockDisplay)) + "</td>";
    html += "<td>" + escapeHtml(unitDisplay) + "</td>";
    html +=
      '<td><span class="' +
      statusClass +
      '">' +
      escapeHtml(statusText) +
      "</span></td>";
    html += "<td>";

    if (hasPermission("inventory")) {
      html += '<div class="action-buttons" style="display: flex; gap: 5px;">';
      html +=
        '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' +
        item.id +
        ')">' +
        escapeHtml(__("Receive")) +
        "</button>";
      html +=
        '<button class="delete-btn" onclick="showDeleteModal(' +
        item.id +
        ')"><i class="fas fa-trash"></i></button>';
      html += "</div>";
    } else {
      html += "-";
    }
    html += "</td>";
    html += "</tr>";
  }

  tbody.innerHTML = html;
}

function calculateTotalInventoryValue() {
  if (!inventoryItems || inventoryItems.length === 0) return 0;

  let total = 0;
  for (const item of inventoryItems) {
    const cost = parseFloat(item.cost) || 0;
    const stock = roundToPrecision(item.stock, 3);
    total += roundToPrecision(cost * stock, 2);
  }
  return roundToPrecision(total, 2);
}
// COMPLETE VERSION with better error handling
function populateInventoryDropdown() {
  const select = document.getElementById("receive-item");
  if (!select) return;

  if (!inventoryItems || inventoryItems.length === 0) {
    select.innerHTML =
      '<option value="">' + __("No Items Available") + "</option>";
    select.disabled = true;
    return;
  }

  select.disabled = false;
  let options = '<option value="">' + __("Select Item") + "</option>";

  inventoryItems.forEach((item) => {
    if (!item) return;

    let stockDisplay = item.stock;
    if (
      item.unit === "kg" ||
      item.unit === "liter" ||
      item.unit === "g" ||
      item.unit === "ml"
    ) {
      stockDisplay = parseFloat(item.stock).toFixed(1);
    } else {
      stockDisplay = Math.round(item.stock);
    }

    const stockStatus =
      item.stock <= 0
        ? __("Out Of Stock")
        : item.stock <= item.reorder
          ? __("Low Stock")
          : "";
    const statusText = stockStatus ? ` [${stockStatus}]` : "";

    options += `<option value="${item.id}" ${item.stock <= 0 ? 'disabled style="opacity:0.5;"' : ""}>
      ${escapeHtml(item.name)} (${__("Current")}: ${stockDisplay} ${item.unit})${statusText}
    </option>`;
  });

  select.innerHTML = options;
}

function showAddInventoryModal() {
  if (!hasPermission("inventory")) {
    showNotification(__("Access Denied"), "error");
    return;
  }

  const unitSelect = document.getElementById("new-item-unit");
  if (unitSelect) {
    unitSelect.innerHTML = `
            <option value="kg">${__("kilograms")}</option>
            <option value="g">${__("grams")}</option>
            <option value="liter">${__("liters")}</option>
            <option value="ml">${__("milliliters")}</option>
            <option value="piece">${__("pieces")}</option>
            <option value="bunch">${__("bunches")}</option>
            <option value="head">${__("heads")}</option>
            <option value="crate">${__("crates")}</option>
            <option value="bottle">${__("bottles")}</option>
            <option value="pack">${__("packs")}</option>
            <option value="meter">${__("meters")}</option>
            <option value="whole">${__("whole")}</option>
        `;
  }

  // Clear form
  document.getElementById("new-item-name").value = "";
  document.getElementById("new-item-reorder").value = "";
  document.getElementById("new-item-cost").value = "";

  // Remove old suggestions element if it exists
  const oldSuggestions = document.getElementById("inventory-suggestions");
  if (oldSuggestions) {
    oldSuggestions.remove();
  }

  // IMPORTANT: Refresh inventory items from localStorage first
  const savedInventory = localStorage.getItem("inventoryItems");
  if (savedInventory) {
    inventoryItems = JSON.parse(savedInventory);
  }

  // Also refresh menu items
  const savedMenu = localStorage.getItem("menuItems");
  if (savedMenu) {
    menuItems = JSON.parse(savedMenu);
  }

  // Call suggestInventoryItems to create fresh suggestions
  suggestInventoryItems();

  // Show modal
  document.getElementById("add-inventory-modal").style.display = "flex";
}

function suggestInventoryItems() {
  // Get current menu items and inventory items from localStorage (fresh data)
  const currentMenuItems = JSON.parse(
    localStorage.getItem("menuItems") || "[]",
  );
  const currentInventoryItems = JSON.parse(
    localStorage.getItem("inventoryItems") || "[]",
  );

  console.log("=== INVENTORY SUGGESTIONS DEBUG ===");
  console.log(
    "Menu items:",
    currentMenuItems.map((i) => i.name),
  );
  console.log(
    "Inventory items:",
    currentInventoryItems.map((i) => i.name),
  );

  // Find menu items that DON'T have inventory tracking AND DON'T have recipes
  const missingInventory = currentMenuItems.filter((menuItem) => {
    // Check if this menu item has a matching inventory item (case insensitive)
    const hasInventory = currentInventoryItems.some(
      (invItem) =>
        invItem.name &&
        invItem.name.toLowerCase() === menuItem.name.toLowerCase(),
    );

    // Check if this menu item has a recipe (ingredients already set up)
    const hasRecipe = menuItem.ingredient_count > 0;

    // Only suggest if NO inventory item AND NO recipe exists
    return !hasInventory && !hasRecipe;
  });

  console.log(
    "Missing inventory/recipe items:",
    missingInventory.map((i) => i.name),
  );

  let suggestionsEl = document.getElementById("inventory-suggestions");

  // Create suggestions element if it doesn't exist
  if (!suggestionsEl) {
    const modalBody = document.querySelector(
      "#add-inventory-modal .modal-body",
    );
    if (modalBody) {
      const suggestions = document.createElement("div");
      suggestions.id = "inventory-suggestions";
      suggestions.className = "inventory-suggestions";
      suggestions.style.marginBottom = "20px";
      suggestions.style.padding = "15px";
      suggestions.style.background = "#e8f4fd";
      suggestions.style.borderRadius = "8px";
      suggestions.style.borderLeft = "4px solid #3498db";
      modalBody.insertBefore(suggestions, modalBody.firstChild);
      suggestionsEl = suggestions;
    }
  }

  if (suggestionsEl) {
    // Case 1: No menu items exist at all
    if (currentMenuItems.length === 0) {
      suggestionsEl.innerHTML = `
        <h4 style="margin: 0 0 5px 0; color: #f39c12; font-size: 14px;">
          <i class="fas fa-info-circle"></i> No Menu Items Found
        </h4>
        <p style="margin: 0; color: #2c3e50; font-size: 13px;">
          Add menu items first to see inventory suggestions.
        </p>
      `;
      suggestionsEl.style.display = "block";
      return;
    }

    // Case 2: There are menu items that need inventory/recipe tracking
    if (missingInventory.length > 0) {
      let html = `
        <h4 style="margin: 0 0 10px 0; color: #2c3e50; font-size: 14px;">
          <i class="fas fa-lightbulb" style="color: #f39c12;"></i> 
          Suggested Items to Add to Inventory or Create Recipe
        </h4>
        <p style="margin: 0 0 10px 0; color: #2c3e50; font-size: 13px;">
          These menu items don't have inventory tracking or recipes yet. Click to add them:
        </p>
        <div style="display: flex; flex-wrap: wrap; gap: 8px;">
      `;

      missingInventory.forEach((item) => {
        const suggestedCost = (item.price * 0.3).toFixed(2);
        html += `
          <button class="btn-sm btn-secondary" onclick="quickAddInventoryItem('${escapeHtml(item.name)}', 'kg', 10, ${suggestedCost})">
            <i class="fas fa-plus"></i> ${escapeHtml(item.name)} (KSh ${suggestedCost})
          </button>
        `;
      });

      html += `</div>`;

      // Add note about recipes
      html += `
        <p style="margin-top: 10px; font-size: 12px; color: #7f8c8d;">
          <i class="fas fa-info-circle"></i> 
          Tip: You can also create recipes with multiple ingredients from the Menu Management section.
        </p>
      `;

      suggestionsEl.innerHTML = html;
      suggestionsEl.style.display = "block";
      return;
    }

    // Case 3: All menu items have inventory tracking OR recipes
    if (missingInventory.length === 0 && currentMenuItems.length > 0) {
      // Check if any menu items have recipes vs just inventory
      const hasRecipes = currentMenuItems.some(
        (item) => item.ingredient_count > 0,
      );
      const hasInventory = currentMenuItems.some((item) =>
        currentInventoryItems.some(
          (inv) => inv.name.toLowerCase() === item.name.toLowerCase(),
        ),
      );

      if (hasRecipes || hasInventory) {
        suggestionsEl.innerHTML = `
          <h4 style="margin: 0 0 5px 0; color: #27ae60; font-size: 14px;">
            <i class="fas fa-check-circle"></i> All Items Tracked
          </h4>
          <p style="margin: 0; color: #2c3e50; font-size: 13px;">
            All ${currentMenuItems.length} menu items have ${
              hasRecipes ? "recipes" : "inventory tracking"
            } set up. You can still add more inventory items if needed.
          </p>
        `;
      } else {
        suggestionsEl.innerHTML = `
          <h4 style="margin: 0 0 5px 0; color: #27ae60; font-size: 14px;">
            <i class="fas fa-check-circle"></i> Setup Complete
          </h4>
          <p style="margin: 0; color: #2c3e50; font-size: 13px;">
            All ${currentMenuItems.length} menu items are configured. No suggestions at this time.
          </p>
        `;
      }
      suggestionsEl.style.display = "block";
      return;
    }

    // Default: hide
    suggestionsEl.style.display = "none";
  }
}

function quickAddInventoryItem(name, unit, reorder, cost) {
  document.getElementById("new-item-name").value = name;
  document.getElementById("new-item-unit").value = unit;
  document.getElementById("new-item-reorder").value = reorder;
  document.getElementById("new-item-cost").value = cost;

  showNotification(__("Ready To Add") + " " + name, "success");
}

function closeAddInventoryModal() {
  document.getElementById("add-inventory-modal").style.display = "none";
  document.getElementById("new-item-name").value = "";
  document.getElementById("new-item-unit").value = "kg";
  document.getElementById("new-item-reorder").value = "";
  document.getElementById("new-item-cost").value = "";

  const suggestionsEl = document.getElementById("inventory-suggestions");
  if (suggestionsEl) {
    suggestionsEl.remove();
  }
}

function updateInventoryStats(totalValueKES = null, alertCount = null) {
  // Calculate if not provided
  if (totalValueKES === null) {
    totalValueKES = calculateTotalInventoryValue();
  }

  if (alertCount === null && inventoryItems) {
    const lowStock = inventoryItems.filter((item) => {
      const stockValue = roundToPrecision(item.stock, 3);
      return stockValue > 0 && stockValue <= item.reorder;
    }).length;
    const outOfStock = inventoryItems.filter((item) => {
      const stockValue = roundToPrecision(item.stock, 3);
      return stockValue <= 0;
    }).length;
    alertCount = lowStock + outOfStock;
  }

  // Update total value display
  const totalValueEl = document.getElementById("total-inventory-value");
  if (totalValueEl) {
    totalValueEl.textContent = formatPrice(totalValueKES);
  }

  // Update low stock count display
  const lowStockCountEl = document.getElementById("low-stock-count");
  if (lowStockCountEl) {
    lowStockCountEl.textContent = alertCount || 0;
  }

  // Update inventory badge in sidebar
  const badge = document.getElementById("inventory-badge");
  if (badge) {
    badge.textContent = alertCount || 0;
    badge.style.display = (alertCount || 0) > 0 ? "inline-block" : "none";
  }
}

function calculateTotalInventoryValue() {
  if (!inventoryItems || inventoryItems.length === 0) return 0;
  return inventoryItems.reduce(
    (sum, item) =>
      sum + (parseFloat(item.cost) || 0) * (parseFloat(item.stock) || 0),
    0,
  );
}

const originalAddInventoryItem = window.addInventoryItem;
window.addInventoryItem = async function () {
  const name = document.getElementById("new-item-name").value.trim();
  const unit = document.getElementById("new-item-unit").value;
  const reorder = parseInt(document.getElementById("new-item-reorder").value);
  const cost = parseFloat(document.getElementById("new-item-cost").value);

  // Get initial stock if field exists
  const stockInput = document.getElementById("new-item-stock");
  const stock = stockInput ? parseFloat(stockInput.value) || 0 : 0;

  console.log("📦 Adding inventory item:", {
    name,
    unit,
    reorder,
    cost,
    stock,
  });

  // Validate name
  if (!name) {
    showNotification("Please enter item name", "error");
    return;
  }

  // Validate reorder level
  if (isNaN(reorder) || reorder <= 0) {
    showNotification("Please enter a valid reorder level", "error");
    return;
  }

  // Validate cost
  if (isNaN(cost) || cost <= 0) {
    showNotification("Please enter a valid cost", "error");
    return;
  }

  const newItem = {
    name,
    unit,
    reorder,
    cost,
    stock: stock,
    category: "Other",
  };

  const addBtn = document.querySelector("#add-inventory-modal .btn-primary");
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  addBtn.disabled = true;

  try {
    console.log("📤 Sending to API:", newItem);

    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(newItem),
    });

    console.log("📥 Response status:", response.status);

    const data = await response.json();
    console.log("📥 Response data:", data);

    if (data.success) {
      console.log("✅ Inventory item saved to database:", data.id);

      // Clear form
      document.getElementById("new-item-name").value = "";
      document.getElementById("new-item-unit").value = "kg";
      document.getElementById("new-item-reorder").value = "";
      document.getElementById("new-item-cost").value = "";
      if (stockInput) stockInput.value = "";

      // Refresh from database
      await loadInventory();

      // Refresh suggestions
      if (typeof suggestInventoryItems === "function") {
        suggestInventoryItems();
      }

      closeAddInventoryModal();
      showNotification(`✅ ${name} added to inventory!`, "success");
    } else {
      throw new Error(data.error || "Failed to save");
    }
  } catch (error) {
    console.error("❌ Failed to add inventory item:", error);

    // Fallback to localStorage
    const fallbackItem = {
      ...newItem,
      id: Date.now(),
      status: stock > 0 ? (stock <= reorder ? "low" : "ok") : "out",
    };

    let localInventory = JSON.parse(
      localStorage.getItem("inventoryItems") || "[]",
    );
    localInventory.push(fallbackItem);
    localStorage.setItem("inventoryItems", JSON.stringify(localInventory));

    inventoryItems = localInventory;

    // Clear form
    document.getElementById("new-item-name").value = "";
    document.getElementById("new-item-unit").value = "kg";
    document.getElementById("new-item-reorder").value = "";
    document.getElementById("new-item-cost").value = "";
    if (stockInput) stockInput.value = "";

    renderInventory(inventoryItems);
    closeAddInventoryModal();

    showNotification(
      `⚠️ ${name} saved locally. Will sync when connection returns.`,
      "warning",
    );
  } finally {
    addBtn.innerHTML = originalText;
    addBtn.disabled = false;
  }
};

function showReceiveStockModal(itemId = null) {
  if (!hasPermission("inventory")) {
    showNotification(__("Access Denied"), "error");
    return;
  }

  populateInventoryDropdown();

  if (itemId) {
    document.getElementById("receive-item").value = itemId;
  }

  document.getElementById("receive-stock-modal").style.display = "flex";
}

function closeReceiveStockModal() {
  document.getElementById("receive-stock-modal").style.display = "none";
  document.getElementById("receive-quantity").value = "";
}

window.receiveStock = async function () {
  const itemId = document.getElementById("receive-item").value;
  const quantityInput = document.getElementById("receive-quantity").value;

  if (!itemId) {
    showNotification("Please select an item", "error");
    return;
  }

  // Validate quantity
  const quantityValidation = Validators.validateQuantity(quantityInput);
  if (!quantityValidation.valid) {
    showNotification(quantityValidation.message, "error");
    return;
  }

  const quantity = parseFloat(quantityInput);

  // Get the selected item name for better error messages
  const selectedOption = document.querySelector(
    `#receive-item option[value="${itemId}"]`,
  );
  const itemName = selectedOption ? selectedOption.text.split(" (")[0] : "item";

  // Show loading state
  const receiveBtn = document.querySelector(
    "#receive-stock-modal .btn-primary",
  );
  const originalText = receiveBtn.innerHTML;
  receiveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';
  receiveBtn.disabled = true;

  try {
    const response = await fetch(
      `${API_BASE}/api/inventory/${itemId}/receive`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ quantity: quantity }),
      },
    );

    const data = await response.json();

    if (data.success) {
      await loadInventory();
      closeReceiveStockModal();
      showNotification(`✅ Received ${quantity} of ${itemName}`, "success");
    } else {
      showNotification(data.error || "Failed to receive stock", "error");
    }
  } catch (error) {
    console.error("Failed to receive stock:", error);
    showNotification("Network error. Please check your connection.", "error");
  } finally {
    receiveBtn.innerHTML = originalText;
    receiveBtn.disabled = false;
    document.getElementById("receive-quantity").value = "";
  }
};

function showDeleteModal(itemId) {
  itemToDelete = itemId;
  deleteCallback = confirmDeleteItem;
  document.getElementById("delete-message").textContent = __(
    "Confirm Delete Inventory",
  );
  document.getElementById("delete-confirm-modal").style.display = "flex";
}

function closeDeleteModal() {
  document.getElementById("delete-confirm-modal").style.display = "none";
  itemToDelete = null;
  deleteCallback = null;
}

function confirmDelete() {
  if (deleteCallback) {
    deleteCallback();
  }
  closeDeleteModal();
}

// Confirm delete inventory item - WITH DATABASE SYNC

async function confirmDeleteItem() {
  const itemToDeleteNow = itemToDelete;
  const deletedItem = inventoryItems.find((i) => i.id === itemToDeleteNow);

  if (!deletedItem) {
    showNotification("Item not found", "error");
    closeDeleteModal();
    return;
  }

  const deletedItemName = deletedItem.name || "Unknown item";

  // Show loading state
  const deleteBtn = document.querySelector("#delete-confirm-modal .btn-danger");
  const originalText = deleteBtn ? deleteBtn.innerHTML : "Delete";
  if (deleteBtn) {
    deleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    deleteBtn.disabled = true;
  }

  try {
    console.log(
      `🗑️ Attempting to delete inventory item: ${itemToDeleteNow} - ${deletedItemName}`,
    );

    const response = await fetch(`/api/inventory/${itemToDeleteNow}`, {
      method: "DELETE",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
    });

    console.log("📥 Delete response status:", response.status);

    const data = await response.json();
    console.log("📥 Delete response data:", data);

    if (data.success) {
      // Remove from global array
      inventoryItems = inventoryItems.filter((i) => i.id !== itemToDeleteNow);

      // Update localStorage
      localStorage.setItem("inventoryItems", JSON.stringify(inventoryItems));

      // IMMEDIATELY UPDATE ALL UI COMPONENTS
      renderInventory(inventoryItems);
      populateInventoryDropdown();
      updateLowStockAlerts();

      // Update inventory total value
      const totalValue = calculateTotalInventoryValue();
      const totalValueEl = document.getElementById("total-inventory-value");
      if (totalValueEl) {
        totalValueEl.textContent = formatPrice(totalValue);
      }

      // Update badge count
      const lowStockCount = inventoryItems.filter(
        (i) => i.stock > 0 && i.stock <= i.reorder,
      ).length;
      const outOfStockCount = inventoryItems.filter((i) => i.stock <= 0).length;
      const alertCount = lowStockCount + outOfStockCount;
      const badge = document.getElementById("inventory-badge");
      if (badge) {
        badge.textContent = alertCount;
        badge.style.display = alertCount > 0 ? "inline-block" : "none";
      }

      const lowStockCountEl = document.getElementById("low-stock-count");
      if (lowStockCountEl) {
        lowStockCountEl.textContent = alertCount;
      }

      // Refresh the inventory suggestions if modal is open
      const inventoryModal = document.getElementById("add-inventory-modal");
      if (inventoryModal && inventoryModal.style.display === "flex") {
        const oldSuggestions = document.getElementById("inventory-suggestions");
        if (oldSuggestions) {
          oldSuggestions.remove();
        }
        if (typeof suggestInventoryItems === "function") {
          suggestInventoryItems();
        }
      }

      // Show success message with details
      let successMsg = `✅ "${deletedItemName}" deleted successfully!`;
      if (data.recipe_refs_deleted > 0) {
        successMsg += ` (Removed from ${data.recipe_refs_deleted} recipe(s))`;
      }
      showNotification(successMsg, "success");

      // Log audit
      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name || "System",
          "DELETE",
          `Deleted inventory item: ${deletedItemName}`,
        );
      }
    } else {
      // Handle specific error messages
      if (data.error && data.error.includes("used in recipes")) {
        showNotification(
          `❌ Cannot delete "${deletedItemName}" because it's used in recipes. Remove it from all recipes first.`,
          "error",
        );
      } else {
        showNotification(data.error || "Failed to delete item", "error");
      }
    }
  } catch (error) {
    console.error("❌ Failed to delete inventory item via API:", error);

    // Ask user if they want to force delete locally
    if (
      confirm(
        `Server error: ${error.message}\n\n` +
          `Do you want to delete "${deletedItemName}" locally only?\n` +
          `(This will remove it from your view but may reappear after refresh if the server still has it)`,
      )
    ) {
      // Remove from local arrays
      inventoryItems = inventoryItems.filter((i) => i.id !== itemToDeleteNow);
      localStorage.setItem("inventoryItems", JSON.stringify(inventoryItems));

      // Add to pending sync for later deletion
      if (typeof addToPendingSync === "function") {
        addToPendingSync("delete", "inventory-item", {
          id: itemToDeleteNow,
          name: deletedItem.name,
        });
      }

      // Update UI
      renderInventory(inventoryItems);
      populateInventoryDropdown();
      updateLowStockAlerts();

      // Update counts
      const alertCount = inventoryItems.filter(
        (i) => i.stock <= i.reorder,
      ).length;
      const badge = document.getElementById("inventory-badge");
      if (badge) {
        badge.textContent = alertCount;
        badge.style.display = alertCount > 0 ? "inline-block" : "none";
      }

      const lowStockCountEl = document.getElementById("low-stock-count");
      if (lowStockCountEl) {
        lowStockCountEl.textContent = alertCount;
      }

      const totalValue = calculateTotalInventoryValue();
      const totalValueEl = document.getElementById("total-inventory-value");
      if (totalValueEl) {
        totalValueEl.textContent = formatPrice(totalValue);
      }

      showNotification(
        `⚠️ "${deletedItemName}" removed locally. Will sync when connection returns.`,
        "warning",
      );
    }
  } finally {
    // Restore button
    if (deleteBtn) {
      deleteBtn.innerHTML = originalText;
      deleteBtn.disabled = false;
    }
    closeDeleteModal();
  }
}

function checkInventoryWarnings() {
  if (!inventoryItems || !menuItems) return;

  const outOfStockMenuItems = menuItems.filter((menuItem) => {
    const inventoryItem = inventoryItems.find(
      (invItem) =>
        invItem.name &&
        invItem.name.toLowerCase() === menuItem.name.toLowerCase(),
    );
    return inventoryItem && inventoryItem.stock <= 0;
  });

  if (outOfStockMenuItems.length > 0) {
    const items = outOfStockMenuItems.map((i) => i.name).join(", ");
    showNotification(__("Out Of Stock Warning") + ": " + items, "error");
  }

  const lowStockItems = inventoryItems.filter(
    (item) =>
      item.stock > 0 &&
      item.stock <= item.reorder &&
      menuItems.some(
        (menuItem) => menuItem.name.toLowerCase() === item.name.toLowerCase(),
      ),
  );

  if (lowStockItems.length > 0) {
    const items = lowStockItems.map((i) => i.name).join(", ");
    showNotification(__("Low Stock Warning") + ": " + items, "warning");
  }
}

// =============================================
// INVENTORY TRANSACTIONS FUNCTIONS
// =============================================

// Load inventory transactions
async function loadInventoryTransactions() {
  try {
    // Try to get from API first
    const response = await fetch("/api/inventory/transactions", {
      credentials: "include",
    });

    if (response.ok) {
      const data = await response.json();
      if (data.success) {
        inventoryTransactions = data.transactions || [];
        localStorage.setItem(
          "inventoryTransactions",
          JSON.stringify(inventoryTransactions),
        );
        console.log(
          `✅ Loaded ${inventoryTransactions.length} transactions from API`,
        );
        return;
      }
    }
    throw new Error("API failed");
  } catch (error) {
    console.log("Loading transactions from localStorage");
    const saved = localStorage.getItem("inventoryTransactions");
    inventoryTransactions = saved ? JSON.parse(saved) : [];
  }
}

// Show inventory transactions modal
async function showInventoryTransactions() {
  if (!hasPermission("inventory") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  await loadInventoryTransactions();
  renderInventoryTransactions();
  document.getElementById("inventory-transactions-modal").style.display =
    "flex";
}

function closeInventoryTransactionsModal() {
  document.getElementById("inventory-transactions-modal").style.display =
    "none";
}

function renderInventoryTransactions() {
  const tbody = document.getElementById("transactions-body");
  if (!tbody) return;

  if (!inventoryTransactions || inventoryTransactions.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="loading">No transactions found</td></tr>';
    return;
  }

  let html = "";
  // Show most recent first
  const sorted = [...inventoryTransactions].reverse().slice(0, 200);

  sorted.forEach((trans) => {
    const typeClass =
      trans.type === "received"
        ? "badge-success"
        : trans.type === "sold"
          ? "badge-warning"
          : "badge-info";
    const typeIcon =
      trans.type === "received"
        ? '<i class="fas fa-arrow-down" style="color: #27ae60; margin-right: 5px;"></i>'
        : trans.type === "sold"
          ? '<i class="fas fa-arrow-up" style="color: #e74c3c; margin-right: 5px;"></i>'
          : '<i class="fas fa-edit" style="color: #f39c12; margin-right: 5px;"></i>';

    html += "<tr>";
    html += `<td>${escapeHtml(trans.timestamp || new Date(trans.created_at).toLocaleString())}</td>`;
    html += `<td><strong>${escapeHtml(trans.item_name || "Unknown")}</strong></td>`;
    html += `<td><span class="${typeClass}">${typeIcon} ${escapeHtml(trans.type)}</span></td>`;
    html += `<td>${trans.quantity} ${trans.unit || ""}</td>`;
    html += `<td>${escapeHtml(trans.staff || "System")}</td>`;
    html += `<td>${trans.order_id || "-"}</td>`;
    html += "</tr>";
  });

  tbody.innerHTML = html;
}

function filterTransactions() {
  const searchTerm = document
    .getElementById("transaction-search")
    .value.toLowerCase();
  const rows = document.querySelectorAll("#transactions-body tr");

  rows.forEach((row) => {
    const text = row.textContent.toLowerCase();
    row.style.display = text.includes(searchTerm) ? "" : "none";
  });
}

function exportInventoryTransactions() {
  if (!inventoryTransactions || inventoryTransactions.length === 0) {
    showNotification("No transactions to export", "warning");
    return;
  }

  // Prepare CSV data
  const headers = [
    "Date",
    "Item",
    "Type",
    "Quantity",
    "Unit",
    "Staff",
    "Order ID",
  ];
  const csvRows = [headers.join(",")];

  inventoryTransactions.forEach((trans) => {
    const row = [
      `"${trans.timestamp || ""}"`,
      `"${trans.item_name || ""}"`,
      trans.type || "",
      trans.quantity || 0,
      trans.unit || "",
      `"${trans.staff || ""}"`,
      trans.order_id || "",
    ];
    csvRows.push(row.join(","));
  });

  const csvString = csvRows.join("\n");
  const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `inventory-transactions-${new Date().toISOString().split("T")[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);

  showNotification("Transactions exported successfully", "success");
}

// Add transaction when stock is received
function addInventoryTransaction(
  itemId,
  itemName,
  quantity,
  type,
  staff,
  orderId = null,
  unit = "each",
  costPerUnit = 0,
) {
  const transaction = {
    id: Date.now(),
    item_id: itemId,
    item_name: itemName,
    quantity: quantity,
    type: type,
    staff: staff,
    order_id: orderId,
    unit: unit,
    cost_per_unit: costPerUnit,
    timestamp: new Date().toLocaleString(),
    created_at: new Date().toISOString(),
  };

  inventoryTransactions.unshift(transaction);

  // Keep only last 1000 transactions
  if (inventoryTransactions.length > 1000) {
    inventoryTransactions = inventoryTransactions.slice(0, 1000);
  }

  localStorage.setItem(
    "inventoryTransactions",
    JSON.stringify(inventoryTransactions),
  );

  // Try to save to API
  fetch("/api/inventory/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(transaction),
  }).catch((error) =>
    console.error("Failed to save transaction to API:", error),
  );
}

// =============================================
// OVERVIEW DASHBOARD FUNCTIONS
// =============================================

async function updateDashboardMetrics() {
  console.log("Updating dashboard metrics...");

  // Get sales data
  const salesData = await getSalesData();

  if (!salesData || salesData.length === 0) {
    console.log("No sales data found");
    document.getElementById("today-sales").textContent = formatPrice(0);
    document.getElementById("today-orders").textContent = "0";
    document.getElementById("avg-order").textContent = formatPrice(0);
    return;
  }

  // Get today's date in multiple formats for comparison
  const now = new Date();
  const todayDate = now.toLocaleDateString(); // e.g., "3/25/2026"

  // Also get formatted date without leading zeros for comparison
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const todayFormatted = `${todayMonth}/${todayDay}/${todayYear}`;

  console.log(`Today's date: ${todayDate} (or ${todayFormatted})`);

  // Filter today's sales - try multiple date formats
  const todaySales = salesData.filter((sale) => {
    const saleDate = sale.date || new Date(sale.timestamp).toLocaleDateString();

    // Try both date formats
    return (
      saleDate === todayDate ||
      saleDate === todayFormatted ||
      saleDate.includes(todayFormatted) ||
      saleDate.includes(todayDate)
    );
  });

  console.log(`Today's sales: ${todaySales.length} orders`);

  // Also show sample dates for debugging
  if (todaySales.length === 0 && salesData.length > 0) {
    console.log(
      "Sample sale dates:",
      salesData
        .slice(0, 3)
        .map((s) => s.date || new Date(s.timestamp).toLocaleDateString()),
    );
  }

  // Calculate totals
  const todayTotalKES = todaySales.reduce((sum, sale) => {
    const total = parseFloat(sale.total) || 0;
    return sum + total;
  }, 0);

  const todayOrders = todaySales.length;
  const avgOrderValueKES = todayOrders > 0 ? todayTotalKES / todayOrders : 0;

  // Update UI
  const todaySalesEl = document.getElementById("today-sales");
  if (todaySalesEl) {
    todaySalesEl.textContent = formatPrice(todayTotalKES);
  }

  const todayOrdersEl = document.getElementById("today-orders");
  if (todayOrdersEl) {
    todayOrdersEl.textContent = todayOrders;
  }

  const avgOrderEl = document.getElementById("avg-order");
  if (avgOrderEl) {
    avgOrderEl.textContent = formatPrice(avgOrderValueKES);
  }

  const activeTablesEl = document.getElementById("active-tables");
  if (activeTablesEl && kitchenOrders) {
    activeTablesEl.textContent = `${kitchenOrders.length}/8`;
  }

  console.log(
    `Dashboard updated: Total: ${formatPrice(todayTotalKES)}, Orders: ${todayOrders}, Avg: ${formatPrice(avgOrderValueKES)}`,
  );
}

async function updateTopItems() {
  const tbody = document.getElementById("top-items-body");
  if (!tbody) return;

  const salesData = await getSalesData();

  if (!menuItems || menuItems.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="loading">No menu items</td></tr>';
    return;
  }

  if (!salesData || salesData.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="loading">No sales data</td></tr>';
    return;
  }

  console.log(`Processing ${salesData.length} sales records for top items`);

  // Create a map to track sales by menu item name
  const itemSales = new Map();

  // Initialize all menu items with zero sales
  menuItems.forEach((item) => {
    itemSales.set(item.name, {
      name: item.name,
      quantity: 0,
      revenue: 0,
    });
  });

  // Process sales data
  salesData.forEach((sale) => {
    if (sale.items) {
      let items = sale.items;

      if (typeof items === "string") {
        try {
          items = JSON.parse(items);
        } catch (e) {
          return;
        }
      }

      if (Array.isArray(items)) {
        items.forEach((item) => {
          const itemName = item.name;
          const price = parseFloat(item.price) || 0;

          if (itemSales.has(itemName)) {
            const existing = itemSales.get(itemName);
            existing.quantity += 1;
            existing.revenue += price;
          }
        });
      }
    }
  });

  // Convert to array and filter out items with zero sales
  const itemsWithSales = Array.from(itemSales.values())
    .filter((item) => item.quantity > 0)
    .sort((a, b) => b.revenue - a.revenue);

  if (itemsWithSales.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="loading">No sales data</td></tr>';
    return;
  }

  // Take top 5 items
  const topItems = itemsWithSales.slice(0, 5);

  let html = "";
  topItems.forEach((item, index) => {
    html += "<tr>";
    html += "<td>";
    if (index === 0) {
      html +=
        '<i class="fas fa-crown" style="color: #f1c40f; margin-right: 5px;"></i> ';
    } else if (index === 1) {
      html +=
        '<i class="fas fa-medal" style="color: #bdc3c7; margin-right: 5px;"></i> ';
    } else if (index === 2) {
      html +=
        '<i class="fas fa-medal" style="color: #cd7f32; margin-right: 5px;"></i> ';
    }
    html += "<strong>" + escapeHtml(item.name) + "</strong>";
    html += "</td>";
    html += "<td>" + item.quantity + "</td>";
    html += "<td>" + formatPrice(item.revenue) + "</td>";
    html += "</tr>";
  });

  tbody.innerHTML = html;
  console.log(`Top items updated: ${topItems.length} items displayed`);
}

function updateLowStockAlerts() {
  const alertsDiv = document.getElementById("low-stock-alerts");
  if (!alertsDiv) return;

  alertsDiv.innerHTML = "";

  // If no inventory items, show message
  if (!inventoryItems || inventoryItems.length === 0) {
    alertsDiv.innerHTML =
      '<div class="alert alert-info">No Inventory Items</div>';
    return;
  }

  // Get low stock and out of stock items
  const lowStock = inventoryItems.filter(
    (item) => item.stock > 0 && item.stock <= item.reorder,
  );
  const outOfStock = inventoryItems.filter((item) => item.stock <= 0);

  if (lowStock.length === 0 && outOfStock.length === 0) {
    alertsDiv.innerHTML =
      '<div class="alert alert-success"><i class="fas fa-check-square"></i> All Stock Good</div>';
    return;
  }

  // Show out of stock items first (red alerts)
  outOfStock.forEach((item) => {
    const isOnMenu = menuItems.some(
      (menuItem) =>
        menuItem.name &&
        menuItem.name.toLowerCase() === (item.name || "").toLowerCase(),
    );
    const menuWarning = isOnMenu
      ? ' <i class="fas fa-tag" style="color: #3498db;"></i> On Menu'
      : "";

    const alertItem = document.createElement("div");
    alertItem.className = "alert alert-danger";

    let stockDisplay = item.stock;
    if (
      item.unit === "kg" ||
      item.unit === "liter" ||
      item.unit === "g" ||
      item.unit === "ml"
    ) {
      stockDisplay = parseFloat(item.stock).toFixed(1);
    } else {
      stockDisplay = Math.round(item.stock);
    }

    let html =
      '<div style="display: flex; align-items: center; gap: 10px; padding: 8px 12px;">';
    html +=
      '<i class="fas fa-exclamation-triangle" style="color: #e74c3c;"></i>';
    html += '<div style="flex: 1;">';
    html += "<strong>" + escapeHtml(item.name || "Unnamed Item") + "</strong>";
    html +=
      '<span style="color: #7f8c8d; margin-left: 5px;">- Out of Stock!' +
      menuWarning +
      "</span>";
    html += "</div>";

    if (hasPermission("inventory")) {
      html +=
        '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' +
        item.id +
        ')">';
      html += '<i class="fas fa-plus"></i> Order Stock';
      html += "</button>";
    }

    html += "</div>";
    alertItem.innerHTML = html;
    alertsDiv.appendChild(alertItem);
  });

  // Show low stock items (yellow alerts)
  lowStock.forEach((item) => {
    const alertItem = document.createElement("div");
    alertItem.className = "alert alert-warning";

    let stockDisplay = item.stock;
    if (
      item.unit === "kg" ||
      item.unit === "liter" ||
      item.unit === "g" ||
      item.unit === "ml"
    ) {
      stockDisplay = parseFloat(item.stock).toFixed(1);
    } else {
      stockDisplay = Math.round(item.stock);
    }

    let html =
      '<div style="display: flex; align-items: center; gap: 10px; padding: 8px 12px;">';
    html += '<i class="fas fa-exclamation-circle" style="color: #f39c12;"></i>';
    html += '<div style="flex: 1;">';
    html += "<strong>" + escapeHtml(item.name || "Unnamed Item") + "</strong>";
    html +=
      '<span style="color: #7f8c8d; margin-left: 5px;">- Low Stock: ' +
      stockDisplay +
      " " +
      (item.unit || "") +
      " remaining (Reorder at: " +
      item.reorder +
      ")</span>";
    html += "</div>";

    if (hasPermission("inventory")) {
      html +=
        '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' +
        item.id +
        ')">';
      html += '<i class="fas fa-plus"></i> Order Stock';
      html += "</button>";
    }

    html += "</div>";
    alertItem.innerHTML = html;
    alertsDiv.appendChild(alertItem);
  });
}

// Helper function to check inventory warnings (called from other parts of the system)
function checkInventoryWarnings() {
  if (!inventoryItems || !menuItems) return;

  const outOfStockMenuItems = menuItems.filter((menuItem) => {
    const inventoryItem = inventoryItems.find(
      (invItem) =>
        invItem.name &&
        invItem.name.toLowerCase() === (menuItem.name || "").toLowerCase(),
    );
    return inventoryItem && inventoryItem.stock <= 0;
  });

  if (outOfStockMenuItems.length > 0) {
    const items = outOfStockMenuItems.map((i) => i.name).join(", ");
    showNotification(__("Out of Stock") + ": " + items, "error");
  }

  const lowStockItems = inventoryItems.filter(
    (item) =>
      item.stock > 0 &&
      item.stock <= item.reorder &&
      menuItems.some(
        (menuItem) =>
          (menuItem.name || "").toLowerCase() ===
          (item.name || "").toLowerCase(),
      ),
  );

  if (lowStockItems.length > 0) {
    const items = lowStockItems.map((i) => i.name).join(", ");
    showNotification(__("Low Stock") + ": " + items, "warning");
  }
}

// Make sure to call updateLowStockAlerts whenever inventory changes
// Add this to your loadInventory function
const originalLoadInventory = loadInventory;
loadInventory = async function () {
  await originalLoadInventory();
  updateLowStockAlerts();
};

// Also update when receiving stock
const originalReceiveStock = receiveStock;
receiveStock = async function () {
  await originalReceiveStock();
  updateLowStockAlerts();
};

// =============================================
// KITCHEN FUNCTIONS
// =============================================

async function loadSavedKitchenOrders() {
  try {
    const response = await fetch(`${API_BASE}/api/kitchen-orders`, {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success && data.orders) {
      kitchenOrders = data.orders;
    } else if (!data.success) {
      // API error - fall back to localStorage
      const saved = localStorage.getItem("kitchenOrders");
      kitchenOrders = saved ? JSON.parse(saved) : [];
    }
    // If success but empty orders, keep kitchenOrders as empty (no stale data)
  } catch (error) {
    console.error("Failed to load kitchen orders:", error);
    const saved = localStorage.getItem("kitchenOrders");
    kitchenOrders = saved ? JSON.parse(saved) : [];
  }

  renderKitchenOrders();
}

function saveKitchenOrders() {
  localStorage.setItem("kitchenOrders", JSON.stringify(kitchenOrders));
}

// Render kitchen orders - UPDATED
function renderKitchenOrders() {
  const container = document.getElementById("kitchen-orders");
  if (!container) return;

  if (!kitchenOrders || kitchenOrders.length === 0) {
    container.innerHTML =
      '<div class="loading">' + escapeHtml(__("No Active Orders")) + "</div>";
    updateKitchenBadges();
    return;
  }

  const sortedOrders = [...kitchenOrders].sort((a, b) => {
    const statusOrder = { new: 0, preparing: 1, ready: 2 };
    const statusA = statusOrder[a.status] ?? 999;
    const statusB = statusOrder[b.status] ?? 999;
    if (statusA !== statusB) return statusA - statusB;
    return new Date(`1970/01/01 ${b.time}`) - new Date(`1970/01/01 ${a.time}`);
  });

  updateKitchenBadges();

  let html = "";
  for (const order of sortedOrders) {
    const canUpdate = hasPermission("kitchen") || currentUser?.role === "cook";

    let statusDisplay = order.status;
    if (order.status === "new")
      statusDisplay =
        '<i class="fas fa-bell" style="color: #3498db; margin-right: 5px;"></i> ' +
        escapeHtml(__("New"));
    else if (order.status === "preparing")
      statusDisplay =
        '<i class="fas fa-fire" style="color: #f39c12; margin-right: 5px;"></i> ' +
        escapeHtml(__("Preparing"));
    else if (order.status === "ready")
      statusDisplay =
        '<i class="fas fa-check-circle" style="color: #27ae60; margin-right: 5px;"></i> ' +
        escapeHtml(__("Ready"));

    const printOrder = {
      id: order.id,
      table:
        order.table_number === "Takeout"
          ? "takeout"
          : order.table_number === "Delivery"
            ? "delivery"
            : order.table_number.replace("Table ", ""),
      items: order.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
      })),
      staff: order.created_by,
    };

    const printOrderJson = JSON.stringify(printOrder).replace(/'/g, "\\'");

    html += '<div class="kitchen-order-card ' + escapeHtml(order.status) + '">';
    html += '<div class="kitchen-order-header">';
    html +=
      '<span class="kitchen-order-table">' +
      escapeHtml(order.table_number || __("unknown")) +
      "</span>";
    html +=
      '<span class="kitchen-order-time">' +
      escapeHtml(order.time || "") +
      "</span>";
    html += "</div>";
    html += '<div class="kitchen-order-items">';

    if (order.items && order.items.length > 0) {
      for (const item of order.items) {
        html +=
          '<div class="kitchen-order-item">' +
          (item.quantity || 1) +
          "x " +
          escapeHtml(item.name || __("unknown")) +
          "</div>";
      }
    } else {
      html +=
        '<div class="kitchen-order-item">' +
        escapeHtml(__("No Items")) +
        "</div>";
    }

    html += "</div>";
    html += '<div class="kitchen-order-footer">';
    html +=
      '<i class="fas fa-user"></i> ' +
      escapeHtml(__("Taken By")) +
      ": " +
      escapeHtml(order.created_by || __("unknown"));
    html +=
      "<br><small>" +
      escapeHtml(__("Status")) +
      ": " +
      statusDisplay +
      "</small>";
    html += "</div>";

    if (order.status !== "completed" && order.status !== "done") {
      html += '<div class="kitchen-order-actions">';
      if (canUpdate) {
        if (order.status === "new") {
          html +=
            '<button class="btn-secondary" onclick="updateOrderStatus(' +
            order.id +
            ", 'preparing')\">" +
            escapeHtml(__("Start Preparing")) +
            "</button>";
        } else if (order.status === "preparing") {
          html +=
            '<button class="btn-primary" onclick="updateOrderStatus(' +
            order.id +
            ", 'ready')\">" +
            escapeHtml(__("Mark Ready")) +
            "</button>";
        }
      }
      html +=
        '<button class="btn-info" onclick=\'printKitchenTicket(' +
        printOrderJson +
        ')\' style="margin-left: 5px;">';
      html += '<i class="fas fa-print"></i> ' + escapeHtml(__("print"));
      html += "</button>";
      html += "</div>";
    }

    html += "</div>";
  }

  container.innerHTML = html;
}

// Update kitchen badges
function updateKitchenBadges() {
  const newCount = kitchenOrders.filter((o) => o.status === "new").length;
  const preparingCount = kitchenOrders.filter(
    (o) => o.status === "preparing",
  ).length;
  const readyCount = kitchenOrders.filter((o) => o.status === "ready").length;
  const completedCount = kitchenOrders.filter(
    (o) => o.status === "completed" || o.status === "done",
  ).length;

  const kitchenBadge = document.getElementById("kitchen-badge");
  if (kitchenBadge) {
    const activeOrders = newCount + preparingCount + readyCount;
    kitchenBadge.textContent = activeOrders;
    kitchenBadge.style.display = activeOrders > 0 ? "inline-block" : "none";
  }

  const newCountEl = document.getElementById("new-count");
  if (newCountEl) newCountEl.textContent = newCount;

  const preparingCountEl = document.getElementById("preparing-count");
  if (preparingCountEl) preparingCountEl.textContent = preparingCount;

  const readyCountEl = document.getElementById("ready-count");
  if (readyCountEl) readyCountEl.textContent = readyCount;
}

// Update order status
async function updateOrderStatus(orderId, newStatus) {
  const orderIndex = kitchenOrders.findIndex((o) => o.id === orderId);
  if (orderIndex === -1) {
    showNotification(__("Order Not Found"), "error");
    return;
  }

  const oldStatus = kitchenOrders[orderIndex].status;
  kitchenOrders[orderIndex].status = newStatus;

  // Re-render immediately for better UX
  renderKitchenOrders();
  saveKitchenOrders();

  addAuditLog(
    currentUser.name,
    "UPDATE",
    "Updated kitchen order " +
      orderId +
      " from " +
      oldStatus +
      " to " +
      newStatus,
  );
  showNotification(`Order status updated to ${newStatus}`, "success");

  // If marked as ready, auto-remove after 5 minutes
  if (newStatus === "ready") {
    setTimeout(() => {
      const orderStillReady = kitchenOrders.find(
        (o) => o.id === orderId && o.status === "ready",
      );
      if (orderStillReady) {
        // Auto-complete the order
        kitchenOrders[orderIndex].status = "completed";
        renderKitchenOrders();
        saveKitchenOrders();
        showNotification(`Order #${orderId} auto-completed`, "info");
      }
    }, 300000); // 5 minutes
  }

  // Try to update via API
  try {
    const response = await fetch(
      `${API_BASE}/api/kitchen-orders/${orderId}/status`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ status: newStatus }),
      },
    );

    const data = await response.json();

    if (!data.success) {
      console.error("Failed to update order status via API:", data.error);
    }
  } catch (error) {
    console.error("Failed to update order status via API:", error);
  }
}

// Add to kitchen function
const originalAddOrderToKitchen = window.addOrderToKitchen;
window.addOrderToKitchen = async function (order) {
  // Get customer notes for the kitchen
  let customerNotes = "";
  let customerAllergies = "";

  if (order.customer && order.customer.id) {
    try {
      const notesResp = await fetch(
        `/api/customers/${order.customer.id}/notes`,
        {
          credentials: "include",
        },
      );
      const notesData = await notesResp.json();

      if (notesData.success && notesData.notes) {
        const allergyNotes = notesData.notes.filter(
          (n) => n.category === "allergy",
        );
        if (allergyNotes.length > 0) {
          customerAllergies = allergyNotes.map((n) => n.note).join(", ");
          customerNotes = `⚠️ ALLERGY WARNING: ${customerAllergies}`;
        }

        const preferenceNotes = notesData.notes.filter(
          (n) => n.category === "preference",
        );
        if (preferenceNotes.length > 0) {
          customerNotes +=
            (customerNotes ? " | " : "") +
            `❤️ Preferences: ${preferenceNotes.map((n) => n.note).join(", ")}`;
        }
      }
    } catch (error) {
      console.error("Error fetching customer notes for kitchen:", error);
    }
  }

  // Add notes to enhanced order object
  const enhancedOrder = {
    id: order.id,
    table_number:
      order.table === "takeout"
        ? "Takeout"
        : order.table === "delivery"
          ? "Delivery"
          : `Table ${order.table}`,
    time: new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    status: "new",
    created_by: order.staff,
    items: order.items.map((item) => ({ name: item.name, quantity: 1 })),
    notes: order.notes || "",
    customer_notes: customerNotes,
    customer_allergies: customerAllergies,
  };

  // Store for kitchen display
  kitchenOrders.unshift(enhancedOrder);
  renderKitchenOrders();
  saveKitchenOrders();

  // Auto-print kitchen ticket if enabled
  if (
    hardwareSettings.printer.autoPrintKitchen &&
    hardwareSettings.printer.type !== "none"
  ) {
    setTimeout(() => printKitchenTicketWithNotes(order, customerNotes), 500);
  }

  addAuditLog(currentUser.name, "CREATE", `Sent order ${order.id} to kitchen`);
  showNotification("Order Sent To Kitchen", "success");
};

// Clear completed orders
async function clearCompletedOrders() {
  if (
    !hasPermission("reports") &&
    !hasPermission("settings") &&
    currentUser.role !== "admin"
  ) {
    showNotification(__("Access Denied"), "error");
    return;
  }

  // Count orders that are ready/completed
  const completedOrders = kitchenOrders.filter(
    (o) =>
      o.status === "ready" || o.status === "completed" || o.status === "done",
  );

  if (completedOrders.length === 0) {
    showNotification(__("No Completed Orders"), "info");
    return;
  }

  if (
    !confirm(
      `Are you sure you want to clear ${completedOrders.length} completed orders?`,
    )
  ) {
    return;
  }

  // Show loading on button
  const clearBtn = document.getElementById("clear-completed-btn");
  const originalText = clearBtn ? clearBtn.innerHTML : "";
  if (clearBtn) {
    clearBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Clearing...';
    clearBtn.disabled = true;
  }

  try {
    const response = await fetch(`${API_BASE}/api/kitchen-orders/completed`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      // Remove completed orders from local array
      kitchenOrders = kitchenOrders.filter(
        (o) =>
          o.status !== "ready" &&
          o.status !== "completed" &&
          o.status !== "done",
      );

      // Save to localStorage
      saveKitchenOrders();

      // Re-render kitchen orders
      renderKitchenOrders();

      // Update dashboard metrics
      updateDashboardMetrics();

      addAuditLog(
        currentUser.name,
        "DELETE",
        "Cleared " + completedOrders.length + " completed orders",
      );
      showNotification(
        `✅ Cleared ${completedOrders.length} completed orders`,
        "success",
      );
    } else {
      showNotification(data.error || "Failed to clear orders", "error");
    }
  } catch (error) {
    console.error("Failed to clear completed orders:", error);

    // Fallback: remove locally
    kitchenOrders = kitchenOrders.filter(
      (o) =>
        o.status !== "ready" && o.status !== "completed" && o.status !== "done",
    );
    saveKitchenOrders();
    renderKitchenOrders();
    updateDashboardMetrics();

    addAuditLog(
      currentUser.name,
      "DELETE",
      "Cleared " + completedOrders.length + " completed orders (offline mode)",
    );
    showNotification(
      `Cleared ${completedOrders.length} completed orders (offline mode)`,
      "success",
    );
  } finally {
    // Restore button
    if (clearBtn) {
      clearBtn.innerHTML = originalText;
      clearBtn.disabled = false;
    }
  }
}

// =============================================
// CUSTOMER MANAGEMENT FUNCTIONS
// =============================================

// Load customers from localStorage (fallback)
function loadCustomers() {
  const saved = localStorage.getItem("customers");
  customers = saved ? JSON.parse(saved) : [];
  console.log("📋 Customers loaded from localStorage:", customers.length);
  return customers;
}

// Refresh customers from database
async function refreshCustomers() {
  try {
    const response = await fetch("/api/customers", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success && data.customers) {
      // Map database field names to frontend field names
      customers = data.customers.map((customer) => ({
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        birthday: customer.birthday,
        loyaltyPoints: customer.loyalty_points || 0, // Map snake_case to camelCase
        totalSpent: customer.total_spent || 0, // Map snake_case to camelCase
        visitCount: customer.visit_count || 0, // Map snake_case to camelCase
        createdAt: customer.created_at,
        updatedAt: customer.updated_at,
      }));
      localStorage.setItem("customers", JSON.stringify(customers));
      console.log(`✅ Loaded ${customers.length} customers from database`);
      return customers;
    } else {
      console.log("⚠️ No customers from API, using localStorage");
      throw new Error("Failed to load customers");
    }
  } catch (error) {
    console.error("Failed to load customers from API:", error);
    const saved = localStorage.getItem("customers");
    customers = saved ? JSON.parse(saved) : [];
    console.log(`⚠️ Using cached customers: ${customers.length} customers`);
    return customers;
  }
}

// Save customers to localStorage
function saveCustomers() {
  localStorage.setItem("customers", JSON.stringify(customers));
}

// Open customer management modal (from settings)
function openCustomerManagement() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access Denied"), "error");
    return;
  }

  renderCustomersTable();
  document.getElementById("customer-management-modal").style.display = "flex";
}

function closeCustomerManagementModal() {
  document.getElementById("customer-management-modal").style.display = "none";
}

// Render customers table in management modal
function renderCustomersTable() {
  const tbody = document.getElementById("customers-table-body");
  if (!tbody) return;

  if (!customers || customers.length === 0) {
    tbody.innerHTML = `
    <tr>
      <td colspan="8" class="empty-state-cell">
        <div class="simple-empty-state">
          <div class="simple-empty-icon">
            <i class="fas fa-user-friends"></i>
          </div>
          <div class="simple-empty-title">No customers added yet</div>
          <div class="simple-empty-text">Add your first customer to start tracking loyalty points and purchase history</div>
          <button class="btn btn-primary" onclick="showAddCustomerModal()">
            <i class="fas fa-plus"></i> Add Customer
          </button>
        </div>
      </td>
    </tr>
  `;

    // Update stats
    document.getElementById("total-customers-stat").textContent = "0";
    document.getElementById("gold-stat-count").textContent = "0";
    document.getElementById("silver-stat-count").textContent = "0";
    document.getElementById("bronze-stat-count").textContent = "0";
    return;
  }

  let html = "";
  let goldCount = 0;
  let silverCount = 0;
  let bronzeCount = 0;

  customers.forEach((customer) => {
    const tier = getCustomerTier(customer.loyaltyPoints || 0);
    const tierClass =
      tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
    const avgOrderValue =
      customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

    // Count tiers
    if (tier === "Gold") goldCount++;
    else if (tier === "Silver") silverCount++;
    else bronzeCount++;

    const tierDisplay =
      tier === "Gold"
        ? '<i class="fas fa-crown" style="color: #f1c40f; margin-right: 5px;"></i> Gold'
        : tier === "Silver"
          ? '<i class="fas fa-medal" style="color: #bdc3c7; margin-right: 5px;"></i> Silver'
          : '<i class="fas fa-medal" style="color: #cd7f32; margin-right: 5px;"></i> Bronze';

    // Format birthday if exists
    const birthdayHtml = customer.birthday
      ? `
        <div class="contact-birthday">
            <i class="fas fa-birthday-cake" style="color: #e74c3c; margin-right: 5px;"></i> ${new Date(customer.birthday).toLocaleDateString()}
        </div>
    `
      : "";

    html += `
            <tr onclick="showCustomerCLVDetails(${customer.id})" style="cursor: pointer;">
                <td style="padding: 16px;">
                    <div class="customer-name-cell">
                        <div class="customer-name">${escapeHtml(customer.name || "Unknown")}</div>
                        <div class="customer-phone-small">
                            <i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "No phone")}
                        </div>
                    </div>
                </td>
                <td style="padding: 16px;">
                    <div class="contact-cell">
                        <div class="contact-email">
                            <i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "No email")}
                        </div>
                        ${birthdayHtml}
                    </div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="points-cell">${(customer.loyaltyPoints || 0).toLocaleString()} pts</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <span class="tier-badge ${tierClass}">${tierDisplay}</span>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="total-spent-cell">${formatPrice(customer.totalSpent || 0)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="visits-cell">${customer.visitCount || 0}</div>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="avg-order-cell">${formatPrice(avgOrderValue)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="action-buttons" onclick="event.stopPropagation()">
                        <button class="btn-sm btn-primary" onclick="editCustomer(${customer.id})" title="Edit Customer">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-sm btn-info" onclick="showCustomerCLVDetails(${customer.id})" title="View Analytics">
                            <i class="fas fa-chart-line"></i>
                        </button>
                        <button class="btn-sm btn-danger" onclick="deleteCustomer(${customer.id})" title="Delete Customer">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
  });

  tbody.innerHTML = html;

  // Update footer stats
  document.getElementById("total-customers-stat").textContent =
    customers.length;
  document.getElementById("gold-stat-count").textContent = goldCount;
  document.getElementById("silver-stat-count").textContent = silverCount;
  document.getElementById("bronze-stat-count").textContent = bronzeCount;
}

// Show customer details (simple view)
function showCustomerDetails(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) return;

  // Optional: Show a quick tooltip or navigate to edit
  // For now, we'll just show the CLV details
  showCustomerCLVDetails(customerId);
}

// Search customers in management modal
function searchManagementCustomers() {
  const searchTerm =
    document
      .getElementById("customer-management-search")
      ?.value.toLowerCase()
      .trim() || "";
  const tbody = document.getElementById("customers-table-body");

  if (!tbody) return;

  if (!searchTerm) {
    renderCustomersTable();
    return;
  }

  const filtered = customers.filter(
    (c) =>
      (c.name && c.name.toLowerCase().includes(searchTerm)) ||
      (c.phone && c.phone.toLowerCase().includes(searchTerm)) ||
      (c.email && c.email.toLowerCase().includes(searchTerm)),
  );

  if (filtered.length === 0) {
    tbody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align: center; padding: 60px 20px; color: #95a5a6;">
                    <i class="fas fa-search" style="font-size: 48px; margin-bottom: 15px; display: block; opacity: 0.5;"></i>
                    No customers found matching "${escapeHtml(searchTerm)}"
                </td>
            </tr>
        `;
    return;
  }

  // Render filtered results
  let html = "";
  let goldCount = 0;
  let silverCount = 0;
  let bronzeCount = 0;

  filtered.forEach((customer) => {
    const tier = getCustomerTier(customer.loyaltyPoints || 0);
    const tierClass =
      tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
    const avgOrderValue =
      customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

    if (tier === "Gold") goldCount++;
    else if (tier === "Silver") silverCount++;
    else bronzeCount++;

    const tierDisplay =
      tier === "Gold"
        ? '<i class="fas fa-crown tier-icon gold"></i> Gold'
        : tier === "Silver"
          ? '<i class="fas fa-medal tier-icon silver"></i> Silver'
          : '<i class="fas fa-medal tier-icon bronze"></i> Bronze';

    // Format birthday if exists
    const birthdayHtml = customer.birthday
      ? `
        <div class="contact-birthday">
            <i class="fas fa-birthday-cake birthday-icon"></i> ${new Date(customer.birthday).toLocaleDateString()}
        </div>
    `
      : "";

    html += `
            <tr onclick="showCustomerDetails(${customer.id})" style="cursor: pointer;">
                <td style="padding: 16px;">
                    <div class="customer-name-cell">
                        <div class="customer-name">${escapeHtml(customer.name || "Unknown")}</div>
                        <div class="customer-phone-small">
                            <i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "No phone")}
                        </div>
                    </div>
                </td>
                <td style="padding: 16px;">
                    <div class="contact-cell">
                        <div class="contact-email">
                            <i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "No email")}
                        </div>
                        ${birthdayHtml}
                    </div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="points-cell">${(customer.loyaltyPoints || 0).toLocaleString()} pts</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <span class="tier-badge ${tierClass}">${tierDisplay}</span>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="total-spent-cell">${formatPrice(customer.totalSpent || 0)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="visits-cell">${customer.visitCount || 0}</div>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="avg-order-cell">${formatPrice(avgOrderValue)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="action-buttons" onclick="event.stopPropagation()">
                        <button class="btn-sm btn-primary" onclick="editCustomer(${customer.id})" title="Edit Customer">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-sm btn-info" onclick="showCustomerCLVDetails(${customer.id})" title="View Analytics">
                            <i class="fas fa-chart-line"></i>
                        </button>
                        <button class="btn-sm btn-danger" onclick="deleteCustomer(${customer.id})" title="Delete Customer">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
  });

  tbody.innerHTML = html;

  // Update stats for filtered view
  document.getElementById("total-customers-stat").textContent = filtered.length;
  document.getElementById("gold-stat-count").textContent = goldCount;
  document.getElementById("silver-stat-count").textContent = silverCount;
  document.getElementById("bronze-stat-count").textContent = bronzeCount;
}

// Show add customer modal
function showAddCustomerModal() {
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

  // Show the modal
  const modal = document.getElementById("customer-modal");
  if (modal) {
    modal.style.display = "flex";
    bringModalToFront(modal);
  }

  // Remove any CLV button if present
  const clvButton = document.getElementById("view-clv-btn");
  if (clvButton) {
    clvButton.remove();
  }

  const modalFooter = document.querySelector("#customer-modal .modal-footer");
  if (modalFooter) {
    const footerClvBtn = modalFooter.querySelector(".btn-info");
    if (footerClvBtn && footerClvBtn.innerHTML.includes("CLV")) {
      footerClvBtn.remove();
    }
  }
}

// Edit customer
function editCustomer(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  // Populate the edit form
  document.getElementById("customer-id").value = customer.id;
  document.getElementById("customer-name").value = customer.name || "";
  document.getElementById("customer-phone").value = customer.phone || "";
  document.getElementById("customer-email").value = customer.email || "";
  document.getElementById("customer-birthday").value = customer.birthday || "";
  document.getElementById("customer-points").value =
    customer.loyaltyPoints || 0;
  document.getElementById("loyalty-points-group").style.display = "block";
  document.getElementById("customer-modal-title").textContent = "Edit Customer";

  // Open the modal
  const modal = document.getElementById("customer-modal");
  if (modal) {
    modal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(modal);
  }
}

// Close customer modal
function closeCustomerModal() {
  document.getElementById("customer-modal").style.display = "none";
}

// Save customer (add or edit)
async function saveCustomer() {
  const id = document.getElementById("customer-id").value;
  const name = document.getElementById("customer-name").value.trim();
  const phone = document.getElementById("customer-phone").value.trim();
  const email = document.getElementById("customer-email").value.trim();
  const birthday = document.getElementById("customer-birthday").value;
  const points =
    parseInt(document.getElementById("customer-points").value) || 0;

  // Get current branch ID from session or global variable
  const branchId = currentBranch
    ? currentBranch.id
    : window.currentBranchId || null;

  if (!name) {
    showNotification("Please enter customer name", "error");
    return;
  }

  if (!branchId) {
    showNotification("No branch selected. Please refresh the page.", "error");
    return;
  }

  // Prepare birthday - send null if empty, otherwise send the date
  let birthdayValue = null;
  if (birthday && birthday.trim() !== "") {
    birthdayValue = birthday;
  }

  const customerData = {
    name: name,
    phone: phone || null,
    email: email || null,
    birthday: birthdayValue,
    loyaltyPoints: points,
    branch_id: branchId, // ADD THIS LINE - include branch_id
  };

  const saveBtn = document.querySelector("#customer-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    let response;

    if (id) {
      // Update existing customer
      response = await fetch(`/api/customers/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(customerData),
      });
    } else {
      // Create new customer
      response = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(customerData),
      });
    }

    const data = await response.json();

    if (data.success) {
      console.log("✅ Customer saved to DATABASE");

      closeCustomerModal();

      // Refresh the customers array from database
      await refreshCustomers();

      // If the customer management modal is open, refresh its display
      const managementModal = document.getElementById(
        "customer-management-modal",
      );
      if (managementModal && managementModal.style.display === "flex") {
        renderCustomersTable();
      }

      // If POS customer search area is visible, refresh the search results
      const searchArea = document.getElementById("customer-search-area");
      if (searchArea && searchArea.style.display === "block") {
        const searchTerm = document.getElementById("customer-search").value;
        if (searchTerm) {
          searchCustomers();
        } else {
          searchCustomers();
        }
      }

      showNotification(
        `Customer ${id ? "updated" : "added"} successfully!`,
        "success",
      );
    } else {
      throw new Error(data.error || "Failed to save customer");
    }
  } catch (error) {
    console.error("Database save failed:", error);
    showNotification(
      error.message || "Failed to save customer. Please try again.",
      "error",
    );
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Delete customer
function deleteCustomer(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  itemToDelete = customerId;
  deleteCallback = confirmDeleteCustomer;
  document.getElementById("delete-message").textContent =
    `Are you sure you want to delete "${customer.name}"?`;
  document.getElementById("delete-confirm-modal").style.display = "flex";
}

// Confirm delete customer - WITH DATABASE SYNC
function confirmDeleteCustomer() {
  const deletedCustomer = customers.find((c) => c.id === itemToDelete);

  if (!deletedCustomer) {
    showNotification("Customer not found", "error");
    closeDeleteModal();
    return;
  }

  // Show loading state on delete button
  const deleteBtn = document.querySelector("#delete-confirm-modal .btn-danger");
  const originalText = deleteBtn ? deleteBtn.innerHTML : "Delete";
  if (deleteBtn) {
    deleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    deleteBtn.disabled = true;
  }

  // Try API first
  fetch(`/api/customers/${itemToDelete}`, {
    method: "DELETE",
    credentials: "include",
  })
    .then((response) => response.json())
    .then((data) => {
      if (data.success) {
        // Remove from local array
        customers = customers.filter((c) => c.id !== itemToDelete);
        saveCustomers();

        // If this customer was selected in POS, clear selection
        if (selectedCustomer && selectedCustomer.id === itemToDelete) {
          selectedCustomer = null;
          hideCustomerSelection();
          updateCartTotals();
        }

        // Close customer view/edit modal if it was open for this customer
        const customerModal = document.getElementById("customer-modal");
        if (customerModal && customerModal.style.display === "flex") {
          closeCustomerModal();
        }

        // Update UI if management modal is open
        if (
          document.getElementById("customer-management-modal").style.display ===
          "flex"
        ) {
          renderCustomersTable();
        }

        // Update POS customer search if open
        const searchArea = document.getElementById("customer-search-area");
        if (searchArea && searchArea.style.display === "block") {
          searchCustomers();
        }

        addAuditLog(
          currentUser.name,
          "DELETE",
          `Deleted customer: ${deletedCustomer.name}`,
        );
        showNotification(
          `Customer "${escapeHtml(deletedCustomer.name)}" deleted successfully`,
          "success",
        );
      } else {
        showNotification(data.error || "Failed to delete customer", "error");
      }
    })
    .catch((error) => {
      console.error("API delete failed:", error);

      if (
        confirm(
          "Server error. Delete locally only? (Will sync when connection returns)",
        )
      ) {
        // Remove from local arrays
        customers = customers.filter((c) => c.id !== itemToDelete);
        saveCustomers();
        addToPendingSync("delete", "customer", {
          id: itemToDelete,
          name: deletedCustomer.name,
        });

        // If this customer was selected in POS, clear selection
        if (selectedCustomer && selectedCustomer.id === itemToDelete) {
          selectedCustomer = null;
          hideCustomerSelection();
          updateCartTotals();
        }

        // Close customer view/edit modal if it was open for this customer
        const customerModal = document.getElementById("customer-modal");
        if (customerModal && customerModal.style.display === "flex") {
          closeCustomerModal();
        }

        // Update UI if management modal is open
        if (
          document.getElementById("customer-management-modal").style.display ===
          "flex"
        ) {
          renderCustomersTable();
        }

        // Update POS customer search if open
        const searchArea = document.getElementById("customer-search-area");
        if (searchArea && searchArea.style.display === "block") {
          searchCustomers();
        }

        addAuditLog(
          currentUser.name,
          "DELETE",
          `Deleted customer: ${deletedCustomer.name} (offline mode - pending sync)`,
        );
        showNotification(
          `Customer "${deletedCustomer.name}" deleted locally. Will sync when connection returns.`,
          "warning",
        );
      }
    })
    .finally(() => {
      // Restore button
      if (deleteBtn) {
        deleteBtn.innerHTML = originalText;
        deleteBtn.disabled = false;
      }
      closeDeleteModal();
    });
}

// Toggle customer search in POS
function toggleCustomerSearch() {
  const searchArea = document.getElementById("customer-search-area");
  const selectedBadge = document.getElementById("selected-customer-badge");

  console.log(
    "Toggling customer search - Current state:",
    searchArea.style.display,
  );

  if (searchArea.style.display === "none" || searchArea.style.display === "") {
    searchArea.style.display = "block";
    document.getElementById("customer-search").focus();

    // Load and display customers
    if (customers.length === 0) {
      console.log("No customers loaded, refreshing...");
      refreshCustomers().then(() => {
        searchCustomers();
      });
    } else {
      searchCustomers();
    }

    // Hide selected badge if showing
    if (selectedBadge) {
      selectedBadge.style.display = "none";
    }
  } else {
    searchArea.style.display = "none";
  }
}
// Search customers in POS
function searchCustomers() {
  const searchTerm = document
    .getElementById("customer-search")
    .value.toLowerCase();
  const resultsDiv = document.getElementById("customer-search-results");

  console.log(
    "🔍 Searching customers - Term:",
    searchTerm,
    "Total customers:",
    customers.length,
  );

  if (!resultsDiv) {
    console.error("❌ Results div not found!");
    return;
  }

  if (!customers || customers.length === 0) {
    resultsDiv.innerHTML = safeHtml(
      '<div style="padding: 10px; text-align: center; color: #7f8c8d;">No customers found. Click "New Customer" to add one.</div>',
    );
    return;
  }

  let filteredCustomers = [];

  if (!searchTerm) {
    // Show recent customers (last 5 added)
    filteredCustomers = [...customers]
      .sort((a, b) => {
        const dateA = a.updatedAt ? new Date(a.updatedAt) : new Date(0);
        const dateB = b.updatedAt ? new Date(b.updatedAt) : new Date(0);
        return dateB - dateA;
      })
      .slice(0, 5);
  } else {
    // Filter customers by search term
    filteredCustomers = customers
      .filter(
        (c) =>
          (c.name && c.name.toLowerCase().includes(searchTerm)) ||
          (c.phone && c.phone.toLowerCase().includes(searchTerm)),
      )
      .slice(0, 10);
  }

  console.log("🔍 Found customers to display:", filteredCustomers.length);

  if (filteredCustomers.length === 0) {
    resultsDiv.innerHTML = safeHtml(
      '<div style="padding: 10px; text-align: center; color: #7f8c8d;">No customers found. <a href="#" onclick="showAddCustomerModal(); return false;">Add New Customer</a>?</div>',
    );
    return;
  }

  // Build HTML with proper onclick handlers
  let html = "";
  filteredCustomers.forEach((customer) => {
    // Use a data attribute instead of inline onclick for better debugging
    html += `<div class="customer-result-item" data-customer-id="${customer.id}" style="cursor: pointer;">`;
    html += '<div class="customer-result-info">';
    html +=
      '<span class="customer-result-name">' +
      escapeHtml(customer.name) +
      "</span>";
    html +=
      '<span class="customer-result-phone">' +
      escapeHtml(customer.phone || "No Phone") +
      "</span>";
    html += "</div>";
    html +=
      '<div class="customer-result-points">' +
      escapeHtml(customer.loyaltyPoints || 0) +
      " pts</div>";
    html += "</div>";
  });

  resultsDiv.innerHTML = safeHtml(html);

  // Add click event listeners to each result item
  const resultItems = resultsDiv.querySelectorAll(".customer-result-item");
  console.log("🔍 Found result items:", resultItems.length);

  resultItems.forEach((item) => {
    const customerId = item.getAttribute("data-customer-id");
    console.log("🔍 Adding click listener for customer ID:", customerId);

    // Remove any existing listeners
    const newItem = item.cloneNode(true);
    item.parentNode.replaceChild(newItem, item);

    // Add new click listener
    newItem.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      const id = this.getAttribute("data-customer-id");
      console.log("👆 Customer clicked! ID:", id);
      selectCustomer(id);
    });

    // Add hover effect
    newItem.style.cursor = "pointer";
    newItem.onmouseover = function () {
      this.style.backgroundColor = "#e3f2fd";
    };
    newItem.onmouseout = function () {
      this.style.backgroundColor = "";
    };
  });
}

function forceShowCustomerSearch() {
  console.log("🔧 Force showing customer search");

  const searchArea = document.getElementById("customer-search-area");
  const selectedBadge = document.getElementById("selected-customer-badge");

  if (searchArea) {
    searchArea.style.display = "block";
    document.getElementById("customer-search").focus();
  }

  if (selectedBadge) {
    selectedBadge.style.display = "none";
  }

  // Refresh customers
  refreshCustomers().then(() => {
    searchCustomers();
  });
}

// Override the toggle function for debugging
const originalToggle = window.toggleCustomerSearch;
window.toggleCustomerSearch = function () {
  console.log("🔘 Toggle Customer Search clicked");
  originalToggle();
};

// Select a customer for the current order
function selectCustomer(customerId) {
  console.log("🔍 selectCustomer called with ID:", customerId);
  console.log("🔍 Current customers array:", customers);

  // Ensure customerId is a number
  const id = parseInt(customerId);

  const customer = customers.find((c) => c.id === id);
  console.log("🔍 Found customer:", customer);

  if (!customer) {
    console.error("❌ Customer not found for ID:", id);
    showNotification("Customer not found", "error");
    return;
  }

  console.log("✅ Customer selected:", customer);

  selectedCustomer = customer;

  // Update UI elements
  const searchArea = document.getElementById("customer-search-area");
  const selectedBadge = document.getElementById("selected-customer-badge");
  const selectedNameDisplay = document.getElementById(
    "selected-customer-name-display",
  );
  const selectedPhoneDisplay = document.getElementById(
    "selected-customer-phone-display",
  );
  const selectedPointsDisplay = document.getElementById(
    "selected-customer-points-display",
  );
  const loyaltyBenefits = document.getElementById("loyalty-benefits");
  const selectedCustomerNameSpan = document.getElementById(
    "selected-customer-name",
  );

  console.log("🔍 UI Elements found:", {
    searchArea: !!searchArea,
    selectedBadge: !!selectedBadge,
    selectedNameDisplay: !!selectedNameDisplay,
    selectedPhoneDisplay: !!selectedPhoneDisplay,
    selectedPointsDisplay: !!selectedPointsDisplay,
    loyaltyBenefits: !!loyaltyBenefits,
  });

  // Hide search area
  if (searchArea) {
    searchArea.style.display = "none";
    console.log("✅ Hidden search area");
  }

  // Show selected customer badge
  if (selectedBadge) {
    selectedBadge.style.display = "flex";
    console.log("✅ Showing selected badge");
  }

  // Update customer info
  if (selectedNameDisplay) {
    selectedNameDisplay.textContent = escapeHtml(customer.name);
    console.log("✅ Updated name:", customer.name);
  }

  if (selectedPhoneDisplay) {
    selectedPhoneDisplay.textContent = customer.phone || "No Phone";
    console.log("✅ Updated phone:", customer.phone);
  }

  if (selectedPointsDisplay) {
    selectedPointsDisplay.textContent = (customer.loyaltyPoints || 0) + " pts";
    console.log("✅ Updated points:", customer.loyaltyPoints);
  }

  if (selectedCustomerNameSpan) {
    selectedCustomerNameSpan.textContent = escapeHtml(customer.name);
    selectedCustomerNameSpan.style.display = "inline";
    console.log("✅ Updated selected name span");
  }

  // Show loyalty benefits
  if (loyaltyBenefits) {
    loyaltyBenefits.style.display = "block";
    console.log("✅ Showing loyalty benefits");
  }

  // Update cart totals with discount
  console.log("🔄 Updating cart totals...");
  updateCartTotals();

  // Update payment modal if open
  if (
    document.getElementById("payment-modal") &&
    document.getElementById("payment-modal").style.display === "flex"
  ) {
    updatePaymentModal();
    console.log("✅ Updated payment modal");
  }

  // Force a cart render to show discount
  renderCart();

  showNotification(`✅ Customer selected: ${customer.name}`, "success");
}

// Remove selected customer
function removeCustomer() {
  console.log("Removing selected customer");

  selectedCustomer = null;

  // Update UI
  const selectedBadge = document.getElementById("selected-customer-badge");
  const loyaltyBenefits = document.getElementById("loyalty-benefits");
  const selectedCustomerNameSpan = document.getElementById(
    "selected-customer-name",
  );

  if (selectedBadge) selectedBadge.style.display = "none";
  if (loyaltyBenefits) loyaltyBenefits.style.display = "none";
  if (selectedCustomerNameSpan) selectedCustomerNameSpan.textContent = "";

  // Update cart totals (removes discount)
  updateCartTotals();

  showNotification("Customer removed", "info");
}

// Hide customer selection UI
function hideCustomerSelection() {
  document.getElementById("selected-customer-badge").style.display = "none";
  document.getElementById("loyalty-benefits").style.display = "none";
}

// Update customer points after purchase
function updateCustomerPoints(customerId, pointsEarned, totalSpentKES) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) return;

  customer.loyaltyPoints = (customer.loyaltyPoints || 0) + pointsEarned;
  customer.totalSpent = (customer.totalSpent || 0) + totalSpentKES;
  customer.visitCount = (customer.visitCount || 0) + 1;
  customer.updatedAt = new Date().toISOString();

  saveCustomers();
}

// =============================================
// PAYMENT FUNCTIONS
// =============================================

function processPayment() {
  if (!currentUser) {
    showNotification(__("Please Login"), "error");
    return;
  }

  if (cart.length === 0) {
    showNotification(__("Cart is Empty"), "error");
    return;
  }

  // Validate cart items against menu
  const invalidItems = cart.filter((cartItem) => {
    return !menuItems.some(
      (menuItem) =>
        menuItem.id === cartItem.id || menuItem.name === cartItem.name,
    );
  });

  if (invalidItems.length > 0) {
    const itemNames = invalidItems.map((i) => i.name).join(", ");
    showNotification(
      `The following items are no longer available: ${itemNames}. Please remove them from your cart.`,
      "warning",
    );
    return;
  }

  // Check inventory
  const outOfStockItems = checkCartAgainstInventory();
  if (outOfStockItems.length > 0) {
    const items = outOfStockItems.join(", ");
    if (
      !confirm(
        __("Warning: Out of Stock") +
          ": " +
          items +
          "\n\n" +
          __("Continue Anyway"),
      )
    ) {
      return;
    }
  }

  tipAmount = 0;
  currentPaymentMethod = "cash";

  updatePaymentModal();

  const modal = document.getElementById("payment-modal");
  if (modal) {
    modal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(modal);
  }
}

function checkCartAgainstInventory() {
  const outOfStock = [];

  cart.forEach((item) => {
    const inventoryItem = inventoryItems.find(
      (inv) => inv.name && inv.name.toLowerCase() === item.name.toLowerCase(),
    );

    if (inventoryItem && inventoryItem.stock <= 0) {
      if (!outOfStock.includes(item.name)) {
        outOfStock.push(item.name);
      }
    }
  });

  return outOfStock;
}

function updatePaymentModal() {
  // Calculate subtotal from cart items
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return roundToPrecision(sum + price, 2);
  }, 0);

  // DYNAMIC VAT CALCULATION
  const vatRate = getCurrentVATRate();
  const vatAmount = calculateDynamicVATAmount(subtotalKES);
  const taxableAmount = calculateDynamicTaxableAmount(subtotalKES);

  // Calculate loyalty discount (applies to taxable amount only)
  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountAmount = roundToPrecision(
    taxableAmount * discountRate,
    2,
  );
  const afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - loyaltyDiscountAmount,
    2,
  );

  // Apply points redemption (applies to taxable amount after loyalty discount)
  const afterPointsRedemption = Math.max(
    0,
    afterLoyaltyDiscount - pointsRedeemed,
  );
  const totalKES = roundToPrecision(
    afterPointsRedemption + vatAmount + tipAmount,
    2,
  );

  // Calculate points to earn (based on taxable amount)
  const pointsToEarn = Math.floor(taxableAmount / 100);

  // Update summary displays
  document.getElementById("payment-subtotal").textContent =
    formatPrice(subtotalKES);

  // Show/hide taxable amount row
  let taxableRow = document.getElementById("payment-taxable-row");
  if (!taxableRow) {
    const taxRow = document.getElementById("payment-tax")?.parentElement;
    if (taxRow) {
      taxableRow = document.createElement("div");
      taxableRow.id = "payment-taxable-row";
      taxableRow.className = "payment-row";
      taxableRow.style.fontSize = "11px";
      taxableRow.style.color = "#7f8c8d";
      taxRow.insertAdjacentElement("beforebegin", taxableRow);
    }
  }
  if (taxableRow) {
    taxableRow.innerHTML = `
            <span><i class="fas fa-receipt"></i> Taxable Amount (before ${vatRate}% VAT):</span>
            <span>${formatPrice(taxableAmount)}</span>
        `;
    taxableRow.style.display = "flex";
  }

  // Show/hide loyalty discount row
  const discountRow = document.getElementById("payment-discount-row");
  if (loyaltyDiscountAmount > 0) {
    if (discountRow) {
      discountRow.style.display = "flex";
      document.getElementById("payment-discount").textContent =
        "-" + formatPrice(loyaltyDiscountAmount);
    }
  } else if (discountRow) {
    discountRow.style.display = "none";
  }

  // Show/hide points redemption row
  let pointsRow = document.getElementById("payment-points-redemption-row");
  if (pointsRedeemed > 0) {
    if (!pointsRow) {
      pointsRow = document.createElement("div");
      pointsRow.id = "payment-points-redemption-row";
      pointsRow.className = "payment-row";
      pointsRow.style.color = "#27ae60";
      pointsRow.style.fontSize = "13px";
      if (discountRow) {
        discountRow.insertAdjacentElement("afterend", pointsRow);
      } else {
        const taxRow = document.getElementById("payment-tax")?.parentElement;
        if (taxRow) taxRow.insertAdjacentElement("beforebegin", pointsRow);
      }
    }
    pointsRow.innerHTML = `
            <span><i class="fas fa-star" style="color: #f39c12;"></i> Points Redeemed:</span>
            <span>-${formatPrice(pointsRedeemed)} (${pointsUsed} pts)</span>
        `;
    pointsRow.style.display = "flex";
  } else if (pointsRow) {
    pointsRow.style.display = "none";
  }

  // Update VAT display with rate
  const paymentTax = document.getElementById("payment-tax");
  if (paymentTax) {
    paymentTax.textContent = formatPrice(vatAmount);
    // Add tooltip or small text showing the rate
    paymentTax.title = `VAT at ${vatRate}%`;
  }

  // Update total display
  document.getElementById("payment-total").textContent = formatPrice(totalKES);

  // Show/hide points to earn row
  const pointsRowEarn = document.getElementById("payment-points-row");
  if (selectedCustomer && pointsToEarn > 0) {
    if (pointsRowEarn) {
      pointsRowEarn.style.display = "flex";
      document.getElementById("payment-points").textContent = pointsToEarn;
    }
  } else if (pointsRowEarn) {
    pointsRowEarn.style.display = "none";
  }

  // Show customer info in payment modal
  const customerInfo = document.getElementById("payment-customer-info");
  if (selectedCustomer) {
    if (customerInfo) {
      customerInfo.style.display = "block";
      document.getElementById("payment-customer-name").textContent = escapeHtml(
        selectedCustomer.name,
      );
      document.getElementById("payment-customer-points").textContent =
        (selectedCustomer.loyaltyPoints || 0) + " pts";

      const tier = getCustomerTier(selectedCustomer.loyaltyPoints || 0);
      const discountPercent = discountRate * 100;
      document.getElementById("payment-customer-tier").innerHTML =
        `${tier} tier • ${discountPercent}% off <span style="font-size: 10px;">(taxable amount)</span>`;
    }
  } else if (customerInfo) {
    customerInfo.style.display = "none";
  }

  // Update points redemption section
  if (selectedCustomer) {
    const customerAvailablePoints = selectedCustomer.loyaltyPoints || 0;
    const availableSpan = document.getElementById("payment-available-points");
    const valueSpan = document.getElementById("payment-points-value");
    const redemptionSection = document.getElementById(
      "points-redemption-section",
    );

    // Points value based on taxable amount conversion (100 points = KSh 50)
    const pointsValue = customerAvailablePoints * 0.5;

    if (availableSpan) availableSpan.textContent = customerAvailablePoints;
    if (valueSpan) valueSpan.textContent = formatPrice(pointsValue);

    // Update conversion info with current VAT rate
    const conversionInfo = document.querySelector(".points-conversion-info");
    if (conversionInfo) {
      conversionInfo.innerHTML = `<i class="fas fa-info-circle"></i> 100 loyalty points = KSh 50 off your food subtotal (before ${vatRate}% VAT)`;
    }

    const MIN_POINTS_REDEEM = 100;
    if (redemptionSection) {
      redemptionSection.style.display =
        customerAvailablePoints >= MIN_POINTS_REDEEM ? "block" : "none";
    }

    // Reset redemption state for new customer
    const checkbox = document.getElementById("use-points-checkbox");
    if (checkbox && !checkbox.checked) {
      pointsRedeemed = 0;
      pointsUsed = 0;
      const controlsDiv = document.getElementById("points-redeem-controls");
      if (controlsDiv) controlsDiv.style.display = "none";
      const pointsInput = document.getElementById("points-to-redeem-input");
      if (pointsInput) pointsInput.value = "";
    }
  } else {
    // Hide redemption section if no customer selected
    const redemptionSection = document.getElementById(
      "points-redemption-section",
    );
    if (redemptionSection) redemptionSection.style.display = "none";
    pointsRedeemed = 0;
    pointsUsed = 0;
    const checkbox = document.getElementById("use-points-checkbox");
    if (checkbox) checkbox.checked = false;
  }

  // Display items grouped
  const itemsDiv = document.getElementById("payment-items");
  if (itemsDiv) {
    // Group identical items for display
    const itemMap = new Map();
    cart.forEach((item) => {
      const key = item.name;
      const price = parseFloat(item.price) || 0;

      if (itemMap.has(key)) {
        const existing = itemMap.get(key);
        existing.quantity += 1;
        existing.total = roundToPrecision(existing.total + price, 2);
      } else {
        itemMap.set(key, {
          name: item.name,
          price: price,
          quantity: 1,
          total: price,
        });
      }
    });

    let html = "";
    itemMap.forEach((item) => {
      const itemVat = calculateDynamicVATAmount(item.total);
      const itemTaxable = calculateDynamicTaxableAmount(item.total);
      html += '<div class="payment-item" style="margin-bottom: 5px;">';
      html += `<div style="display: flex; justify-content: space-between;">`;
      html += `<span>${escapeHtml(item.name)}${item.quantity > 1 ? " (x" + item.quantity + ")" : ""}</span>`;
      html += `<span>${formatPrice(item.total)}</span>`;
      html += `</div>`;
      html += `<div style="font-size: 10px; color: #7f8c8d; margin-left: 15px;">`;
      html += `<span>VAT: ${formatPrice(itemVat)} | Taxable: ${formatPrice(itemTaxable)}</span>`;
      html += `</div>`;
      html += "</div>";
    });
    itemsDiv.innerHTML = html;
  }

  // Reset form fields
  const amountTendered = document.getElementById("amount-tendered");
  if (amountTendered) amountTendered.value = "";

  const changeAmount = document.getElementById("change-amount");
  if (changeAmount) changeAmount.value = formatPrice(0);

  // Clear card fields
  const cardNumber = document.getElementById("card-number");
  if (cardNumber) cardNumber.value = "";

  const cardExpiry = document.getElementById("card-expiry");
  if (cardExpiry) cardExpiry.value = "";

  const cardCvv = document.getElementById("card-cvv");
  if (cardCvv) cardCvv.value = "";

  // Clear gift card fields
  const giftCardNumber = document.getElementById("gift-card-number");
  if (giftCardNumber) giftCardNumber.value = "";

  // Hide custom tip field
  const customTipField = document.getElementById("custom-tip-field");
  if (customTipField) customTipField.style.display = "none";

  // Reset tip amount
  tipAmount = 0;
}

function selectPaymentMethod(method) {
  currentPaymentMethod = method;

  document.querySelectorAll(".payment-method-btn").forEach((btn) => {
    btn.classList.remove("active");
  });

  const methodBtn = document.getElementById(`method-${method}`);
  if (methodBtn) methodBtn.classList.add("active");

  const cashFields = document.getElementById("cash-payment-fields");
  const cardFields = document.getElementById("card-payment-fields");
  const giftFields = document.getElementById("gift-payment-fields");

  if (cashFields)
    cashFields.style.display = method === "cash" ? "block" : "none";
  if (cardFields)
    cardFields.style.display = method === "card" ? "block" : "none";
  if (giftFields)
    giftFields.style.display = method === "gift" ? "block" : "none";
}

function calculateChange() {
  const totalEl = document.getElementById("payment-total");
  if (!totalEl) return;

  const totalKES = parsePriceToKES(totalEl.textContent);
  const amountTendered = document.getElementById("amount-tendered");
  const tenderedDisplay = parseFloat(amountTendered?.value) || 0;

  // Convert tendered amount to KES for calculation
  const tenderedKES = tenderedDisplay / exchangeRate;
  const changeKES = tenderedKES - totalKES;

  const changeAmount = document.getElementById("change-amount");
  if (changeAmount) {
    changeAmount.value =
      changeKES > 0 ? formatPrice(changeKES * exchangeRate) : formatPrice(0);
  }
}

function addTip(percentage) {
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return sum + price;
  }, 0);

  const taxRate = parseFloat(
    document.getElementById("tax-rate-display")?.textContent || "16.0",
  );

  // Apply discount first
  const discountRate = calculateLoyaltyDiscount();
  const discountedSubtotalKES = subtotalKES - subtotalKES * discountRate;
  const vatFraction = taxRate / (100 + taxRate);
  const taxKES = discountedSubtotalKES * vatFraction;

  if (percentage === 0) {
    tipAmount = 0;
  } else {
    tipAmount = discountedSubtotalKES * (percentage / 100);
  }

  const newTotalKES = discountedSubtotalKES + taxKES + tipAmount;
  document.getElementById("payment-total").textContent =
    formatPrice(newTotalKES);
  document.getElementById("custom-tip-field").style.display = "none";
}

function customTip() {
  document.getElementById("custom-tip-field").style.display = "block";
}

function applyCustomTip() {
  const customTipDisplay =
    parseFloat(document.getElementById("custom-tip-amount").value) || 0;

  if (customTipDisplay > 0) {
    const subtotalKES = cart.reduce((sum, item) => {
      const price = parseFloat(item.price) || 0;
      return sum + price;
    }, 0);

    const taxRate = parseFloat(
      document.getElementById("tax-rate-display")?.textContent || "16.0",
    );

    // Apply discount first
    const discountRate = calculateLoyaltyDiscount();
    const discountedSubtotalKES = subtotalKES - subtotalKES * discountRate;
    const vatFraction = taxRate / (100 + taxRate);
  const taxKES = discountedSubtotalKES * vatFraction;

    // Convert tip to KES
    tipAmount = customTipDisplay / exchangeRate;

    const newTotalKES = discountedSubtotalKES + taxKES + tipAmount;
    document.getElementById("payment-total").textContent =
      formatPrice(newTotalKES);
  }
}

function validatePayment() {
  if (currentPaymentMethod === "cash") {
    const totalEl = document.getElementById("payment-total");
    const amountTendered = document.getElementById("amount-tendered");

    if (!totalEl || !amountTendered) return false;

    const totalKES = parsePriceToKES(totalEl.textContent);
    const tenderedDisplay = parseFloat(amountTendered.value) || 0;
    const tenderedKES = tenderedDisplay / exchangeRate;

    if (tenderedKES < totalKES - 0.01) {
      // Allow small rounding error
      showNotification(__("Insufficient Amount"), "warning");
      return false;
    }
  } else if (currentPaymentMethod === "card") {
    const cardNumber = document.getElementById("card-number");
    const expiry = document.getElementById("card-expiry");
    const cvv = document.getElementById("card-cvv");

    if (!cardNumber || !expiry || !cvv) return false;

    const cardNum = cardNumber.value.replace(/\s/g, "");

    if (cardNum.length < 15 || cardNum.length > 16) {
      showNotification(__("Invalid Card Number"), "warning");
      return false;
    }

    if (!expiry.value.match(/^\d{2}\/\d{2}$/)) {
      showNotification(__("Invalid Expiry Date"), "warning");
      return false;
    }

    if (cvv.value.length < 3 || cvv.value.length > 4) {
      showNotification(__("Invalid CVV"), "warning");
      return false;
    }
  } else if (currentPaymentMethod === "gift") {
    const giftNumber = document.getElementById("gift-card-number");
    if (!giftNumber) return false;

    if (!giftNumber.value) {
      showNotification(__("Enter Gift Card Number"), "warning");
      return false;
    }
  }

  return true;
}

async function completePayment() {
  if (!validatePayment()) {
    return;
  }

  const tableSelect = document.getElementById("table-select");
  const table = tableSelect ? tableSelect.value : "1";

  // Get points redemption values
  const checkbox = document.getElementById("use-points-checkbox");
  const usePointsRedemption = checkbox && checkbox.checked;
  let pointsRedeemedValue = 0;
  let pointsUsedCount = 0;

  if (usePointsRedemption && selectedCustomer) {
    pointsRedeemedValue = pointsRedeemed;
    pointsUsedCount = pointsUsed;
  }

  // Calculate subtotal in KES (VAT-inclusive)
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return sum + price;
  }, 0);

  // KENYA VAT COMPLIANT CALCULATIONS
  const vatRate = 16;
  const vatFraction = vatRate / (100 + vatRate); // 16/116
  const vatAmount = roundToPrecision(subtotalKES * vatFraction, 2);
  const taxableAmount = roundToPrecision(subtotalKES - vatAmount, 2);

  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = roundToPrecision(taxableAmount * discountRate, 2);
  const afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - loyaltyDiscountKES,
    2,
  );

  // Apply points redemption to taxable amount only
  const afterPointsRedemption = Math.max(
    0,
    afterLoyaltyDiscount - pointsRedeemedValue,
  );
  const totalKES = roundToPrecision(
    afterPointsRedemption + vatAmount + tipAmount,
    2,
  );

  // Points earned based on taxable amount (1 point per KSh 100)
  const pointsEarned = Math.floor(taxableAmount / 100);

  // Group items for inventory checking
  const itemQuantities = {};
  cart.forEach((item) => {
    const itemName = item.name;
    itemQuantities[itemName] = (itemQuantities[itemName] || 0) + 1;
  });

  const order = {
    id: Date.now(),
    table: table,
    items: cart.map((item) => ({
      id: item.id,
      name: item.name,
      price: parseFloat(item.price) || 0,
      category: item.category,
    })),
    subtotal: subtotalKES,
    vat_amount: vatAmount,
    taxable_amount: taxableAmount,
    discount: loyaltyDiscountKES,
    pointsRedemption: pointsRedeemedValue,
    pointsUsed: pointsUsedCount,
    total: totalKES,
    tip: tipAmount,
    paymentMethod: currentPaymentMethod,
    staff: currentUser ? currentUser.name : "unknown",
    timestamp: new Date().toLocaleString(),
    branch_id: currentBranch ? currentBranch.id : null,
    customer: selectedCustomer
      ? {
          id: selectedCustomer.id,
          name: selectedCustomer.name,
          pointsEarned: pointsEarned,
          pointsUsed: pointsUsedCount,
        }
      : null,
  };

  if (currentPaymentMethod === "cash") {
    const amountTendered = document.getElementById("amount-tendered");
    if (amountTendered) {
      const tenderedDisplay = parseFloat(amountTendered.value);
      const tenderedKES = tenderedDisplay / exchangeRate;
      const changeKES = tenderedKES - totalKES;
      order.tendered = tenderedKES;
      order.change = changeKES;
    }
  }

  // Link this sale to its M-Pesa transaction so the callback can mark it paid
  if (currentPaymentMethod === "mpesa" && currentCheckoutRequestId) {
    order.checkout_request_id = currentCheckoutRequestId;
  }

  const paymentBtn = document.querySelector("#payment-modal .btn-primary");
  const originalText = paymentBtn.innerHTML;
  paymentBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';
  paymentBtn.disabled = true;

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(order),
    });

    const data = await response.json();

    if (data.success) {
      console.log("✅ Order saved successfully");

      // Check for inventory warnings
      if (
        data.warnings &&
        data.warnings.low_stock &&
        data.warnings.low_stock.length > 0
      ) {
        const lowStockItems = data.warnings.low_stock
          .map(
            (item) =>
              `${item.name} (${item.stock} left, reorder at ${item.reorder})`,
          )
          .join(", ");
        showNotification(`⚠️ Low stock alert: ${lowStockItems}`, "warning");
      }

      // Update customer points if customer was selected
      if (selectedCustomer) {
        // Calculate new points: subtract used points, add earned points
        const newPoints =
          (selectedCustomer.loyaltyPoints || 0) -
          pointsUsedCount +
          pointsEarned;
        const newTotalSpent = (selectedCustomer.totalSpent || 0) + totalKES;
        const newVisitCount = (selectedCustomer.visitCount || 0) + 1;

        try {
          // Update via API
          const updateResponse = await fetch(
            `/api/customers/${selectedCustomer.id}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                loyaltyPoints: newPoints,
                totalSpent: newTotalSpent,
                visitCount: newVisitCount,
              }),
            },
          );

          const updateData = await updateResponse.json();

          if (updateData.success) {
            // Update local customer data
            const customerIndex = customers.findIndex(
              (c) => c.id === selectedCustomer.id,
            );
            if (customerIndex !== -1) {
              customers[customerIndex].loyaltyPoints = newPoints;
              customers[customerIndex].totalSpent = newTotalSpent;
              customers[customerIndex].visitCount = newVisitCount;
              saveCustomers();
            }

            // Show points redemption confirmation
            if (pointsUsedCount > 0) {
              showNotification(
                ` ${pointsUsedCount} points redeemed for ${formatPrice(pointsRedeemedValue)} discount! New balance: ${newPoints} points`,
                "success",
              );
            } else {
              console.log(
                `✅ Customer points updated: +${pointsEarned} (Total: ${newPoints})`,
              );
            }
          } else {
            console.error("API returned error:", updateData.error);
          }
        } catch (error) {
          console.error("Failed to update customer points via API:", error);
          // Still update local data
          const customerIndex = customers.findIndex(
            (c) => c.id === selectedCustomer.id,
          );
          if (customerIndex !== -1) {
            customers[customerIndex].loyaltyPoints = newPoints;
            customers[customerIndex].totalSpent = newTotalSpent;
            customers[customerIndex].visitCount = newVisitCount;
            saveCustomers();
          }
          // Add to sync queue for later
          if (typeof addToPendingSync === "function") {
            addToPendingSync("update", "customer-points", {
              id: selectedCustomer.id,
              loyaltyPoints: newPoints,
              totalSpent: newTotalSpent,
              visitCount: newVisitCount,
            });
          }
        }
      }

      // Show points earned/used message
      if (selectedCustomer) {
        let message = "";
        if (pointsEarned > 0 && pointsUsedCount > 0) {
          message = `🎉 You earned ${pointsEarned} points and redeemed ${pointsUsedCount} points!`;
        } else if (pointsEarned > 0) {
          const newTier = getCustomerTier(
            (selectedCustomer.loyaltyPoints || 0) -
              pointsUsedCount +
              pointsEarned,
          );
          message = `🎉 You earned ${pointsEarned} loyalty points! Now at ${newTier} tier`;
        } else if (pointsUsedCount > 0) {
          message = ` ${pointsUsedCount} points redeemed for ${formatPrice(pointsRedeemedValue)} discount!`;
        }
        if (message) showNotification(message, "success");
      }

      closePaymentModal();

      // Print receipt
      if (
        hardwareSettings.printer.autoPrintReceipt &&
        hardwareSettings.printer.type !== "none"
      ) {
        setTimeout(() => printReceipt(order), 500);
      } else {
        setTimeout(() => printReceipt(order), 500);
      }

      addOrderToKitchen(order);
      clearCart();
      await refreshData();

      // Reset points redemption state
      pointsRedeemed = 0;
      pointsUsed = 0;
      const pointsCheckbox = document.getElementById("use-points-checkbox");
      if (pointsCheckbox) pointsCheckbox.checked = false;

      // Refresh inventory display if inventory tab is open
      if (
        document.getElementById("inventory-tab").classList.contains("active")
      ) {
        await loadInventory();
      }

      // Refresh low stock alerts on overview
      updateLowStockAlerts();

      // Trigger cash drawer on cash payment
      if (currentPaymentMethod === "cash") {
        setTimeout(async () => {
          const drawerOpened = await triggerCashDrawerOnPayment(order);
          if (drawerOpened) {
            console.log("💰 Cash drawer opened successfully");
          } else {
            console.log("⚠️ Cash drawer could not be opened");
          }
        }, 500);
      }

      // User-friendly success message
      let successMessage = `✅ Payment successful! ${formatPrice(totalKES)} paid. Thank you!`;
      if (pointsEarned > 0 && selectedCustomer) {
        successMessage += ` You earned ${pointsEarned} loyalty points!`;
      }
      if (pointsUsedCount > 0 && selectedCustomer) {
        successMessage += ` You redeemed ${pointsUsedCount} points!`;
      }
      showNotification(successMessage, "success");

      addAuditLog(
        currentUser.name,
        "PAYMENT",
        `Processed payment of ${formatPrice(totalKES)} for order #${order.id}${
          pointsUsedCount > 0 ? ` (Redeemed ${pointsUsedCount} points)` : ""
        }`,
      );
    } else {
      // Handle specific error messages
      if (data.error && data.error.includes("Out of stock")) {
        showNotification(data.error, "error");
        if (data.out_of_stock && data.out_of_stock.length > 0) {
          const details = data.out_of_stock
            .map(
              (item) =>
                `${item.name}: need ${item.requested}, have ${item.available}`,
            )
            .join("\n");
          showNotification(`Cannot complete order:\n${details}`, "error");
        }
      } else if (data.error && data.error.includes("item")) {
        showNotification(
          "Unable to complete order. Please check that all items are properly added to the menu.",
          "error",
        );
      } else {
        showNotification(
          data.error || "Unable to process payment. Please try again.",
          "error",
        );
      }
    }
  } catch (error) {
    console.error("Payment processing error:", error);

    // User-friendly error message for offline/connection issues
    showNotification(
      "⚠️ Unable to process payment. Your order has been saved locally and will be processed when connection is restored.",
      "warning",
    );

    // Save order locally as backup
    let salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");
    order.timestamp = new Date().toISOString();
    order.date = new Date().toLocaleDateString();
    order.hour = new Date().getHours();
    salesData.push(order);
    localStorage.setItem("dailySales", JSON.stringify(salesData));

    // Also save kitchen order locally
    let kitchenOrdersLocal = JSON.parse(
      localStorage.getItem("kitchenOrders") || "[]",
    );
    const kitchenOrder = {
      id: order.id,
      table_number:
        order.table === "takeout"
          ? "Takeout"
          : order.table === "delivery"
            ? "Delivery"
            : `Table ${order.table}`,
      time: new Date().toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      status: "new",
      created_by: order.staff,
      items: order.items.map((item) => ({
        name: item.name,
        quantity: 1,
      })),
    };
    kitchenOrdersLocal.unshift(kitchenOrder);
    localStorage.setItem("kitchenOrders", JSON.stringify(kitchenOrdersLocal));

    // Update customer points locally if customer was selected
    if (selectedCustomer) {
      const customer = customers.find((c) => c.id === selectedCustomer.id);
      if (customer) {
        customer.loyaltyPoints =
          (customer.loyaltyPoints || 0) - pointsUsedCount + pointsEarned;
        customer.totalSpent = (customer.totalSpent || 0) + totalKES;
        customer.visitCount = (customer.visitCount || 0) + 1;
        saveCustomers();
      }
    }

    closePaymentModal();
    clearCart();

    // Reset points redemption state
    pointsRedeemed = 0;
    pointsUsed = 0;
    const pointsCheckbox = document.getElementById("use-points-checkbox");
    if (pointsCheckbox) pointsCheckbox.checked = false;

    // Refresh UI from localStorage
    await refreshData();

    showNotification(
      "✅ Order saved locally. It will sync when connection is restored.",
      "success",
    );

    // Queue for sync when connection returns
    addToPendingSync("create", "order", order);
  } finally {
    paymentBtn.innerHTML = originalText;
    paymentBtn.disabled = false;
  }
}

// ESC/POS Commands for Cash Drawer
const ESC_POS_COMMANDS = {
  // Drawer kick pulse (pin #2)
  DRAWER_KICK_PIN_2: new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]),
  // Drawer kick pulse (pin #5)
  DRAWER_KICK_PIN_5: new Uint8Array([0x1b, 0x70, 0x01, 0x19, 0xfa]),
  // Cash drawer status
  DRAWER_STATUS: new Uint8Array([0x1b, 0x73, 0x01]),
};

// Send raw ESC/POS command to printer
async function sendESCPOSCommand(command) {
  if (
    hardwareSettings.printer.type === "network" &&
    hardwareSettings.printer.ip
  ) {
    try {
      const socket = new WebSocket(`ws://${hardwareSettings.printer.ip}:9100`);
      socket.onopen = () => {
        socket.send(command);
        setTimeout(() => socket.close(), 500);
      };
      return true;
    } catch (error) {
      console.error("Failed to send ESC/POS command:", error);
      return false;
    }
  }
  return false;
}

function validateCartItems() {
  const invalidItems = [];

  for (const cartItem of cart) {
    // Check if item exists in menuItems
    const menuItem = menuItems.find(
      (mi) => mi.id === cartItem.id || mi.name === cartItem.name,
    );

    if (!menuItem) {
      invalidItems.push(cartItem.name);
    } else if (parseFloat(menuItem.price) !== parseFloat(cartItem.price)) {
      console.warn(
        `Price mismatch for ${cartItem.name}: Cart has ${cartItem.price}, Menu has ${menuItem.price}`,
      );
      // Optionally update the cart price
      cartItem.price = parseFloat(menuItem.price);
    }
  }

  if (invalidItems.length > 0) {
    showNotification(
      `The following items are no longer in the menu: ${invalidItems.join(", ")}. Please remove them and try again.`,
      "error",
    );
    return false;
  }

  return true;
}

function closePaymentModal() {
  const modal = document.getElementById("payment-modal");
  if (modal) {
    modal.style.display = "none";
    modal.classList.remove("show");
    document.body.style.overflow = "auto";
    document.body.style.position = "relative";
  }

  const backdrops = document.querySelectorAll(".modal-backdrop");
  backdrops.forEach((backdrop) => backdrop.remove());
}

// =============================================
// RECEIPT PRINTING FUNCTIONS
// =============================================

// Get restaurant info
async function getRestaurantInfo() {
  try {
    // Try to fetch from API first
    const response = await fetch("/api/restaurant/info", {
      credentials: "include",
    });

    if (response.ok) {
      const info = await response.json();
      // Cache in localStorage for offline use
      localStorage.setItem("restaurantInfo", JSON.stringify(info));

      // Ensure receipt_footer has a default value
      if (!info.receipt_footer) {
        info.receipt_footer =
          "Thank you for dining with us! Please come again.";
      }

      return info;
    } else {
      throw new Error("API failed");
    }
  } catch (error) {
    console.error("Failed to load restaurant info from API:", error);
    // Fallback to localStorage
    const saved = localStorage.getItem("restaurantInfo");
    if (saved) {
      try {
        const info = JSON.parse(saved);
        if (!info.receipt_footer) {
          info.receipt_footer =
            "Thank you for dining with us! Please come again.";
        }
        return info;
      } catch (e) {
        console.error("Failed to parse saved restaurant info");
      }
    }
    // Return default info if nothing exists
    return {
      name: "Restaurant Name",
      address: "123 Main Street",
      city: "City",
      state: "ST",
      zip: "12345",
      phone: "(555) 123-4567",
      tax_rate: 16.0,
      logo: null,
      receipt_footer: "Thank you for dining with us! Please come again.",
    };
  }
}

// Load and cache restaurant info
async function loadRestaurantInfoWithCache() {
  try {
    const response = await fetch("/api/restaurant/info", {
      credentials: "include",
    });

    if (response.ok) {
      const text = await response.text();
      if (!text.trim().startsWith("<")) {
        const info = JSON.parse(text);
        restaurantInfoCache = info;
        localStorage.setItem("restaurantInfo", JSON.stringify(info));
        console.log("✅ Restaurant info loaded from API");
        return info;
      }
    }
    throw new Error("API returned HTML");
  } catch (error) {
    console.error("Failed to load restaurant info from API:", error);
    // Fallback to localStorage
    const saved = localStorage.getItem("restaurantInfo");
    if (saved) {
      try {
        restaurantInfoCache = JSON.parse(saved);
        console.log("✅ Restaurant info loaded from localStorage");
        return restaurantInfoCache;
      } catch (e) {
        console.error("Error parsing cached restaurant info:", e);
      }
    }
  }

  // Return default if nothing found
  restaurantInfoCache = {
    name: "Restaurant Name",
    address: "123 Main Street",
    city: "City",
    state: "ST",
    zip: "12345",
    phone: "(555) 123-4567",
    email: "",
    taxRate: 16,
    receiptFooter: "Thank you for dining with us!",
  };
  return restaurantInfoCache;
}

// Print receipt
async function printReceipt(order) {
  const restaurant = await getRestaurantInfo();

  // KENYA VAT COMPLIANT RECEIPT DISPLAY
  const vatRate = 16;
  const vatFraction = vatRate / (100 + vatRate);
  const vatAmount = roundToPrecision(order.subtotal * vatFraction, 2);
  const taxableAmount = roundToPrecision(order.subtotal - vatAmount, 2);
  const loyaltyDiscountOnTaxable = order.discount || 0;
  const pointsDiscount = order.pointsRedemption || 0;
  const afterDiscounts = roundToPrecision(
    taxableAmount - loyaltyDiscountOnTaxable - pointsDiscount,
    2,
  );
  const finalTotal = roundToPrecision(
    afterDiscounts + vatAmount + (order.tip || 0),
    2,
  );

  let tableDisplay = order.table;
  if (order.table === "takeout") {
    tableDisplay = __("takeout").toUpperCase();
  } else if (order.table === "delivery") {
    tableDisplay = __("delivery").toUpperCase();
  } else {
    tableDisplay = __("table") + " " + order.table;
  }

  const itemMap = new Map();
  order.items.forEach((item) => {
    const key = item.name;
    if (itemMap.has(key)) {
      const existing = itemMap.get(key);
      existing.quantity += 1;
    } else {
      itemMap.set(key, {
        name: item.name,
        price: item.price,
        quantity: 1,
      });
    }
  });

  let itemsHtml = "";
  itemMap.forEach((item) => {
    const itemVat = roundToPrecision(item.price * vatFraction, 2);
    const itemTaxable = roundToPrecision(item.price - itemVat, 2);
    itemsHtml += `<tr>
            <td style="text-align: left;">${escapeHtml(item.name)}</td>
            <td style="text-align: center;">${item.quantity}</td>
            <td style="text-align: right;">${formatPrice(item.price * item.quantity)}</td>
        </tr>`;
  });

  // Add customer info to receipt if available
  const customerHtml = order.customer
    ? `
        <div style="margin-bottom: 10px; padding: 5px; background: #f1c40f; color: #2c3e50; border-radius: 3px;">
            <p><strong>👤 ${__("Loyalty Customer")}:</strong> ${escapeHtml(order.customer.name)}</p>
            ${order.customer.pointsEarned > 0 ? `<p><strong><i class="fas fa-star"></i> ${__("Points Earned")}:</strong> +${order.customer.pointsEarned}</p>` : ""}
            ${order.customer.pointsUsed > 0 ? `<p><strong> ${__("Points Redeemed")}:</strong> -${order.customer.pointsUsed} points</p>` : ""}
        </div>
        `
    : "";

  // Format address properly
  const fullAddress = [
    restaurant.address,
    restaurant.city,
    restaurant.state,
    restaurant.zip,
  ]
    .filter((part) => part && part.trim() !== "")
    .join(", ");

  const receiptFooter =
    restaurant.receipt_footer ||
    "Thank you for dining with us! Please come again.";

  // Build points redemption section for receipt
  const pointsRedemptionHtml =
    order.pointsUsed > 0 && order.pointsRedemption > 0
      ? `
        <div style="display: flex; justify-content: space-between; color: #27ae60; margin-top: 5px;">
            <span> Points Redeemed (${order.pointsUsed} pts):</span>
            <span>-${formatPrice(order.pointsRedemption)}</span>
        </div>
        `
      : "";

  // Build points earned section
  const pointsEarnedHtml =
    order.customer && order.customer.pointsEarned > 0
      ? `
        <div style="display: flex; justify-content: space-between; color: #f39c12; margin-top: 5px; border-top: 1px dashed #dee2e6; padding-top: 8px;">
            <span><i class="fas fa-star"></i> ${__("Points Earned")}:</span>
            <span>+${order.customer.pointsEarned} pts</span>
        </div>
        `
      : "";

  const receiptContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 24px;">${escapeHtml(restaurant.name || "Restaurant")}</h2>
                ${fullAddress ? `<p style="margin: 5px 0; font-size: 12px;">${escapeHtml(fullAddress)}</p>` : ""}
                ${restaurant.phone ? `<p style="margin: 5px 0; font-size: 12px;">${__("tel")}: ${escapeHtml(restaurant.phone)}</p>` : ""}
                <p style="margin: 5px 0; font-size: 11px;">VAT Registration: Included</p>
                <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>${__("Order Number")}:</strong> ${order.id}</p>
                <p><strong>${escapeHtml(tableDisplay)}</strong></p>
                <p><strong>${__("Server")}:</strong> ${escapeHtml(order.staff)}</p>
                <p><strong>${__("Date")}:</strong> ${order.timestamp}</p>
            </div>
            
            ${customerHtml}
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <table style="width: 100%; font-size: 14px;">
                    <thead>
                        <tr>
                            <th style="text-align: left;">${__("item")}</th>
                            <th style="text-align: center;">${__("qty")}</th>
                            <th style="text-align: right;">${__("price")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsHtml}
                    </tbody>
                </table>
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <div style="display: flex; justify-content: space-between;">
                    <span>${__("Subtotal")} (VAT Incl.):</span>
                    <span>${formatPrice(order.subtotal)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 11px; color: #7f8c8d;">
                    <span>   VAT (16%):</span>
                    <span>${formatPrice(vatAmount)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 11px; color: #7f8c8d;">
                    <span>   Taxable Amount:</span>
                    <span>${formatPrice(taxableAmount)}</span>
                </div>
                ${
                  order.discount > 0
                    ? `
                <div style="display: flex; justify-content: space-between; color: #27ae60;">
                    <span><i class="fas fa-trophy" style="color: #f1c40f; margin-right: 5px;"></i> ${__("Tier Discount")}:</span>
                    <span>-${formatPrice(order.discount)}</span>
                </div>
                `
                    : ""
                }
                ${pointsRedemptionHtml}
                ${
                  order.tip > 0
                    ? `
                <div style="display: flex; justify-content: space-between;">
                    <span>${__("tip")}:</span>
                    <span>${formatPrice(order.tip)}</span>
                </div>
                `
                    : ""
                }
                <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 18px; margin-top: 10px; border-top: 1px solid #000; padding-top: 10px;">
                    <span>${__("Total")}:</span>
                    <span>${formatPrice(finalTotal)}</span>
                </div>
                ${pointsEarnedHtml}
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>${__("Payment Method")}:</strong> ${order.paymentMethod.toUpperCase()}</p>
                ${
                  order.tendered
                    ? `
                <p><strong>${__("Amount Tendered")}:</strong> ${formatPrice(order.tendered)}</p>
                <p><strong>${__("Change Due")}:</strong> ${formatPrice(order.change)}</p>
                `
                    : ""
                }
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="text-align: center; font-size: 12px;">
                <p>${__("Thank You")}</p>
                <p>${escapeHtml(receiptFooter)}</p>
                <p style="font-size: 10px; color: #7f8c8d;">VAT (16%) included in menu prices</p>
                ${order.pointsUsed > 0 ? `<p style="color: #f39c12; margin-top: 8px;"> You saved ${formatPrice(order.pointsRedemption)} with loyalty points!</p>` : ""}
                ${order.customer && order.customer.pointsEarned > 0 ? `<p style="color: #27ae60;"><i class="fas fa-star"></i> You earned ${order.customer.pointsEarned} loyalty points!</p>` : ""}
                <div style="margin-top: 10px;">******************</div>
            </div>
        </div>
    `;

  const printWindow = window.open("", "_blank", "width=400,height=600");
  if (printWindow) {
    printWindow.document.write(`
            <html>
                <head>
                    <title>${__("Receipt")} - ${__("Order Number")} ${order.id}</title>
                    <style>
                        body { margin: 0; padding: 20px; font-family: 'Courier New', monospace; }
                        @media print {
                            body { margin: 0; padding: 0; }
                        }
                    </style>
                </head>
                <body>
                    ${receiptContent}
                    <script>
                        window.onload = function() {
                            setTimeout(function() {
                                window.print();
                                setTimeout(function() { window.close(); }, 500);
                            }, 100);
                        };
                    <\/script>
                </body>
            </html>
        `);
    printWindow.document.close();
  }
}

function enhanceRestaurantSettingsModal() {
  // Check if the receipt footer field already exists
  const modalBody = document.querySelector(
    "#restaurant-settings-modal .modal-body",
  );
  if (!modalBody) return;

  // Look for existing receipt footer field
  const existingFooter = document.getElementById("settings-receipt-footer");
  if (existingFooter) return;

  // Find the phone number field's parent to add the footer after it
  const phoneGroup = modalBody
    .querySelector("#settings-restaurant-phone")
    ?.closest(".form-group");
  if (phoneGroup) {
    const footerHtml = `
            <div class="form-group">
                <label>${__("Receipt Footer Message")}</label>
                <textarea id="settings-receipt-footer" rows="3" class="form-control" 
                    placeholder="${__("Thank you for dining with us!")}"></textarea>
                <small class="input-hint">${__("This message will appear at the bottom of receipts")}</small>
            </div>
        `;
    phoneGroup.insertAdjacentHTML("afterend", footerHtml);
  }
}

document.addEventListener("DOMContentLoaded", function () {
  // Enhance restaurant settings modal when settings tab becomes active
  const observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      if (
        mutation.target.id === "settings-tab" &&
        mutation.target.classList.contains("active")
      ) {
        setTimeout(enhanceRestaurantSettingsModal, 500);
      }
    });
  });

  const settingsTab = document.getElementById("settings-tab");
  if (settingsTab) {
    observer.observe(settingsTab, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  // Also load restaurant info on page load
  loadRestaurantInfoWithCache();
});

// Print kitchen ticket
async function printKitchenTicketWithNotes(order, customerNotes) {
  const restaurant = await getRestaurantInfo();

  let tableDisplay =
    order.table === "takeout"
      ? "TAKEOUT"
      : order.table === "delivery"
        ? "DELIVERY"
        : `Table ${order.table}`;

  // Group items
  const itemMap = new Map();
  order.items.forEach((item) => {
    const name = item.name;
    const quantity = 1;
    if (itemMap.has(name)) {
      itemMap.get(name).quantity += quantity;
    } else {
      itemMap.set(name, { name, quantity });
    }
  });

  let itemsHtml = "";
  itemMap.forEach((item) => {
    itemsHtml += `<div style="font-size: 16px; margin-bottom: 8px;">
                        <strong>${item.quantity}x ${escapeHtml(item.name)}</strong>
                      </div>`;
  });

  const now = new Date();
  const timeStr = now.toLocaleTimeString();
  const dateStr = now.toLocaleDateString();

  // Add customer warnings to ticket
  const warningsHtml = customerNotes
    ? `
        <div style="background: #ffebee; padding: 8px; margin: 10px 0; border-left: 4px solid #e74c3c; border-radius: 4px;">
            <strong style="color: #e74c3c;"><i class="fas fa-exclamation-triangle"></i> ${customerNotes}</strong>
        </div>
    `
    : "";

  const ticketContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 20px;"><i class="fas fa-fire"></i> KITCHEN TICKET</h2>
                <h3 style="margin: 5px 0; font-size: 16px;">${escapeHtml(restaurant.name || "Restaurant")}</h3>
                <div style="border-top: 2px solid #000; margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>Order #:</strong> ${order.id}</p>
                <p><strong>${escapeHtml(tableDisplay)}</strong></p>
                <p><strong>Date:</strong> ${dateStr}</p>
                <p><strong>Time:</strong> ${timeStr}</p>
                <p><strong>Server:</strong> ${escapeHtml(order.staff || "unknown")}</p>
            </div>
            
            ${warningsHtml}
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <h3 style="margin: 0 0 10px 0; font-size: 14px;">ITEMS TO PREPARE:</h3>
                ${itemsHtml}
            </div>
            
            <div style="border-top: 2px solid #000; margin: 10px 0;"></div>
            
            <div style="text-align: center; font-size: 12px;">
                <p><i class="fas fa-fire" style="color: #e74c3c;"></i> FIRE UP <i class="fas fa-fire" style="color: #e74c3c;"></i></p>
                <p style="margin-top: 10px;">${escapeHtml(restaurant.name)}</p>
            </div>
        </div>
    `;

  const printWindow = window.open("", "_blank", "width=400,height=500");
  if (printWindow) {
    printWindow.document.write(`
            <html>
                <head>
                    <title>Kitchen Ticket - Order #${order.id}</title>
                    <style>
                        body { margin: 0; padding: 20px; font-family: 'Courier New', monospace; }
                        @media print {
                            body { margin: 0; padding: 0; }
                        }
                    </style>
                </head>
                <body>
                    ${ticketContent}
                    <script>
                        window.onload = function() {
                            setTimeout(function() {
                                window.print();
                                setTimeout(function() { window.close(); }, 500);
                            }, 100);
                        };
                    <\/script>
                </body>
            </html>
        `);
    printWindow.document.close();
  }
}

// =============================================
// INVENTORY FUNCTIONS
// =============================================

function updateInventoryFromOrder(order) {
  if (!inventoryItems || inventoryItems.length === 0) return;

  order.items.forEach((item) => {
    const inventoryItem = inventoryItems.find(
      (i) => i.name && i.name.toLowerCase() === item.name.toLowerCase(),
    );

    if (inventoryItem) {
      const oldStock = inventoryItem.stock;
      inventoryItem.stock = Math.max(0, inventoryItem.stock - 1);

      if (inventoryItem.stock <= 0) {
        inventoryItem.status = "out";
      } else if (inventoryItem.stock <= inventoryItem.reorder) {
        inventoryItem.status = "low";
      } else {
        inventoryItem.status = "ok";
      }
    }
  });

  localStorage.setItem("inventoryItems", JSON.stringify(inventoryItems));
  renderInventory(inventoryItems);
  updateLowStockAlerts();
}

function saveInventoryTransaction(item, quantity, type, orderId) {
  const transaction = {
    id: Date.now() + Math.random(),
    itemId: item.id,
    itemName: item.name,
    quantity: quantity,
    type: type,
    orderId: orderId,
    timestamp: new Date().toLocaleString(),
    staff: currentUser ? currentUser.name : "System",
  };

  inventoryTransactions.unshift(transaction);

  if (inventoryTransactions.length > 100) {
    inventoryTransactions = inventoryTransactions.slice(0, 100);
  }

  localStorage.setItem(
    "inventoryTransactions",
    JSON.stringify(inventoryTransactions),
  );
}

// =============================================
// SALES DATA FUNCTIONS
// =============================================

async function getSalesData(period = "all") {
  try {
    const url = `/api/sales?period=${encodeURIComponent(period)}`;
    const response = await fetch(url, {
      credentials: "include",
    });

    if (response.ok) {
      const data = await response.json();
      if (data.sales && data.sales.length > 0) {
        const normalizedSales = data.sales.map((sale) => {
          let saleDate = sale.date;
          let saleTimestamp = sale.timestamp;
          let saleHour = sale.hour;

          // Debug: Log each sale's items
          console.log("Sale items:", sale.items);

          // Parse the timestamp properly if it's a string
          if (saleTimestamp && typeof saleTimestamp === "string") {
            try {
              const timestamp = new Date(saleTimestamp);
              if (!saleDate) {
                saleDate = timestamp.toISOString().split("T")[0];
              }
              if (!saleHour) {
                saleHour = timestamp.getHours();
              }
            } catch (e) {
              console.warn("Failed to parse timestamp:", saleTimestamp);
            }
          }

          let items = sale.items;
          if (items && typeof items === "string") {
            try {
              items = JSON.parse(items);
            } catch (e) {
              items = [];
            }
          }
          if (!items) items = [];

          return {
            ...sale,
            total: parseFloat(sale.total) || 0,
            tip: parseFloat(sale.tip) || 0,
            tendered: parseFloat(sale.tendered) || 0,
            change: parseFloat(sale.change) || 0,
            date: saleDate,
            hour: saleHour,
            timestamp: saleTimestamp || new Date().toISOString(),
            items: items,
          };
        });
        console.log(`Loaded ${normalizedSales.length} sales records from API`);
        console.log("Sample sale from API:", normalizedSales[0]);
        console.log("Sample sale items from API:", normalizedSales[0]?.items);
        return normalizedSales;
      }
    }
  } catch (error) {
    console.error("Failed to load sales data from API:", error);
  }

  // Fallback to localStorage
  const localData = JSON.parse(localStorage.getItem("dailySales") || "[]");
  console.log(`Loaded ${localData.length} sales records from localStorage`);

  let normalizedLocal = localData.map((sale) => {
    let saleDate = sale.date;
    let saleHour = sale.hour;

    if (sale.timestamp && !saleDate) {
      try {
        const timestamp = new Date(sale.timestamp);
        saleDate = timestamp.toISOString().split("T")[0];
        if (!saleHour) saleHour = timestamp.getHours();
      } catch (e) {}
    }

    let items = sale.items;
    if (items && typeof items === "string") {
      try {
        items = JSON.parse(items);
      } catch (e) {
        items = [];
      }
    }
    if (!items) items = [];

    return {
      ...sale,
      total: parseFloat(sale.total) || 0,
      tip: parseFloat(sale.tip) || 0,
      tendered: parseFloat(sale.tendered) || 0,
      change: parseFloat(sale.change) || 0,
      date: saleDate,
      hour: saleHour,
      timestamp: sale.timestamp || new Date().toISOString(),
      items: items,
    };
  });

  if (["today", "yesterday", "week", "month"].includes(period)) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    normalizedLocal = normalizedLocal.filter((sale) => {
      const saleDate = sale.date
        ? new Date(sale.date)
        : new Date(sale.timestamp);
      if (isNaN(saleDate.getTime())) return false;
      const normalizedSaleDate = new Date(
        saleDate.getFullYear(),
        saleDate.getMonth(),
        saleDate.getDate(),
      );
      if (period === "today") {
        return normalizedSaleDate.getTime() === today.getTime();
      }
      if (period === "yesterday") {
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);
        return normalizedSaleDate.getTime() === yesterday.getTime();
      }
      if (period === "week") {
        const weekAgo = new Date(today);
        weekAgo.setDate(today.getDate() - 7);
        return normalizedSaleDate.getTime() >= weekAgo.getTime();
      }
      if (period === "month") {
        const monthAgo = new Date(today);
        monthAgo.setDate(today.getDate() - 30);
        return normalizedSaleDate.getTime() >= monthAgo.getTime();
      }
      return true;
    });
  }

  console.log("Sample sale from localStorage:", normalizedLocal[0]);
  return normalizedLocal;
}

function saveOrderToSalesHistory(order) {
  let salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");

  order.timestamp = new Date().toISOString();
  order.date = new Date().toLocaleDateString();
  order.hour = new Date().getHours();

  if (!order.items) {
    order.items = [];
  }

  salesData.push(order);

  if (salesData.length > 1000) {
    salesData = salesData.slice(-1000);
  }

  localStorage.setItem("dailySales", JSON.stringify(salesData));

  setTimeout(() => {
    updateDashboardMetrics();
    updateTopItems();
    updateCharts();
  }, 100);
}

// =============================================
// MANUAL REFRESH FUNCTION
// =============================================

async function refreshDashboard() {
  console.log("🔄 Manual refresh triggered...");
  showNotification("Refreshing data...", "info");

  const success = await autoSyncAllData();

  if (success) {
    showNotification("Data refreshed successfully", "success");
  } else {
    showNotification("Refresh failed. Using cached data.", "warning");
  }
}

// =============================================
// CHART FUNCTIONS
// =============================================

function updateCharts() {
  console.log("Updating charts...");

  // Make sure charts are initialized
  if (!hourlyChart || !categoryChart) {
    initializeCharts();
  }

  // Small delay to ensure DOM is ready
  setTimeout(() => {
    try {
      if (hourlyChart) {
        updateHourlyChart();
      }
      if (categoryChart) {
        updateCategoryChart();
      }
    } catch (error) {
      console.error("Error updating charts:", error);
    }
  }, 200);
}

function updateHourlyChart() {
  const canvas = document.getElementById("hourlyChart");
  if (!canvas) {
    console.error("Hourly chart canvas not found");
    return;
  }

  if (!hourlyChart) {
    console.log("Hourly chart not initialized, initializing now...");
    initializeCharts();
    if (!hourlyChart) return;
  }

  const period = document.getElementById("hourly-period")?.value || "today";

  console.log("📊 Updating hourly chart for period:", period);

  getSalesData(period)
    .then((salesData) => {
      if (!salesData || salesData.length === 0) {
        console.log("No sales data available for hourly chart");
        const emptyData = new Array(14).fill(0);
        hourlyChart.data.datasets[0].data = emptyData;
        hourlyChart.data.datasets[0].label = "No Sales Data";
        hourlyChart.update();
        return;
      }

      const now = new Date();
      let filteredSales = [];
      let chartLabel = "";

      if (period === "today") {
        // Get today's date in ISO format for reliable comparison
        const todayStr = now.toISOString().split("T")[0];

        console.log(`Filtering for today (ISO): ${todayStr}`);

        filteredSales = salesData.filter((sale) => {
          let saleDate = sale.date;
          if (!saleDate && sale.timestamp) {
            try {
              const timestamp = new Date(sale.timestamp);
              saleDate = timestamp.toISOString().split("T")[0];
            } catch (e) {
              return false;
            }
          } else if (saleDate) {
            // Convert various date formats to ISO date string
            try {
              const date = new Date(saleDate);
              if (!isNaN(date.getTime())) {
                saleDate = date.toISOString().split("T")[0];
              }
            } catch (e) {}
          }
          return saleDate === todayStr;
        });
        chartLabel = "Today";
        console.log(`Found ${filteredSales.length} sales for today`);
      } else if (period === "yesterday") {
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = yesterday.toISOString().split("T")[0];

        filteredSales = salesData.filter((sale) => {
          let saleDate = sale.date;
          if (!saleDate && sale.timestamp) {
            try {
              const timestamp = new Date(sale.timestamp);
              saleDate = timestamp.toISOString().split("T")[0];
            } catch (e) {
              return false;
            }
          } else if (saleDate) {
            try {
              const date = new Date(saleDate);
              if (!isNaN(date.getTime())) {
                saleDate = date.toISOString().split("T")[0];
              }
            } catch (e) {}
          }
          return saleDate === yesterdayStr;
        });
        chartLabel = "Yesterday";
        console.log(`Found ${filteredSales.length} sales for yesterday`);
      } else if (period === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);

        filteredSales = salesData.filter((sale) => {
          if (!sale.timestamp) return false;
          try {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
          } catch (e) {
            return false;
          }
        });
        chartLabel = "This Week";
        console.log(`Found ${filteredSales.length} sales for this week`);
      } else {
        filteredSales = salesData;
        chartLabel = "All Time";
      }

      // Create hourly data for 8 AM to 9 PM (14 hours)
      const hourLabels = [];
      const hourValues = [];
      for (let hour = 8; hour <= 21; hour++) {
        let hourStr =
          hour < 12
            ? `${hour}:00 AM`
            : hour === 12
              ? `12:00 PM`
              : `${hour - 12}:00 PM`;
        hourLabels.push(hourStr);
        hourValues.push(0);
      }

      // Fill in data
      filteredSales.forEach((sale) => {
        let saleHour = sale.hour;

        // If hour not stored, try to extract from timestamp
        if (!saleHour && sale.timestamp) {
          try {
            const date = new Date(sale.timestamp);
            saleHour = date.getHours();
            console.log(
              `Extracted hour ${saleHour} from timestamp: ${sale.timestamp}`,
            );
          } catch (e) {
            console.warn("Could not parse timestamp:", sale.timestamp);
          }
        }

        // Also try from timestamp_string if available
        if (!saleHour && sale.timestamp_string) {
          try {
            const date = new Date(sale.timestamp_string);
            saleHour = date.getHours();
          } catch (e) {}
        }

        // Only include hours between 8 AM and 9 PM
        if (saleHour >= 8 && saleHour <= 21) {
          const amount = parseFloat(sale.total) || 0;
          hourValues[saleHour - 8] += amount;
          console.log(`Added ${formatPrice(amount)} to hour ${saleHour}:00`);
        } else if (saleHour !== undefined) {
          console.log(`Skipped hour ${saleHour} (outside 8AM-9PM range)`);
        }
      });

      // Log hourly totals for debugging
      console.log(
        "Hourly totals:",
        hourLabels
          .map((label, i) => `${label}: ${formatPrice(hourValues[i])}`)
          .join(", "),
      );

      // Update chart
      hourlyChart.data.labels = hourLabels;
      hourlyChart.data.datasets[0].data = hourValues;
      hourlyChart.data.datasets[0].label = `Sales (${chartLabel})`;
      hourlyChart.update();

      console.log("Hourly chart updated successfully");
    })
    .catch((error) => {
      console.error("Error loading sales data for hourly chart:", error);
      hourlyChart.data.datasets[0].label = "Error Loading Data";
      hourlyChart.update();
    });
}

function updateHourlyChartWithLocalData(salesData, period) {
  if (!hourlyChart) {
    console.error("Hourly chart not initialized");
    return;
  }

  const now = new Date();
  let filteredSales = [];
  let chartLabel = "";

  if (period === "today") {
    const todayStr = now.toLocaleDateString();
    filteredSales = salesData.filter((sale) => {
      const saleDate =
        sale.date || new Date(sale.timestamp).toLocaleDateString();
      return saleDate === todayStr;
    });
    chartLabel = "Today";
    console.log(`Local data: Found ${filteredSales.length} sales for today`);
  } else if (period === "yesterday") {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toLocaleDateString();
    filteredSales = salesData.filter((sale) => {
      const saleDate =
        sale.date || new Date(sale.timestamp).toLocaleDateString();
      return saleDate === yesterdayStr;
    });
    chartLabel = "Yesterday";
  } else {
    filteredSales = salesData;
    chartLabel = period === "week" ? "This Week" : "All Time";
  }

  const hourLabels = [];
  const hourValues = [];
  for (let hour = 8; hour <= 21; hour++) {
    let hourStr =
      hour < 12 ? `${hour} AM` : hour === 12 ? `12 PM` : `${hour - 12} PM`;
    hourLabels.push(hourStr);
    hourValues.push(0);
  }

  filteredSales.forEach((sale) => {
    let saleHour = sale.hour;
    if (!saleHour && sale.timestamp) {
      const date = new Date(sale.timestamp);
      saleHour = date.getHours();
    }
    if (saleHour >= 8 && saleHour <= 21) {
      hourValues[saleHour - 8] += parseFloat(sale.total) || 0;
    }
  });

  hourlyChart.data.labels = hourLabels;
  hourlyChart.data.datasets[0].data = hourValues;
  hourlyChart.data.datasets[0].label = `Sales (${chartLabel})`;
  hourlyChart.update();
}

function updateCategoryChart() {
  const canvas = document.getElementById("categoryChart");
  if (!canvas) {
    console.error("Category chart canvas not found");
    return;
  }

  if (!categoryChart) {
    console.log("Category chart not initialized, initializing now...");
    initializeCharts();
    if (!categoryChart) return;
  }

  const period = document.getElementById("category-period")?.value || "today";

  console.log("📊 Updating category chart for period:", period);

  getSalesData(period)
    .then((salesData) => {
      if (!salesData || salesData.length === 0) {
        console.log("No sales data available for category chart");
        categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
        categoryChart.options.plugins.title.text =
          "Sales by Category - No Data";
        categoryChart.update();
        return;
      }

      const categories = ["Mains", "Drinks", "Appetizers", "Sides", "Desserts"];
      const categoryRevenue = [0, 0, 0, 0, 0];

      // Get menu items to map categories - ensure we have fresh data
      let menuItemsList = menuItems;
      if (!menuItemsList || menuItemsList.length === 0) {
        try {
          menuItemsList = JSON.parse(localStorage.getItem("menuItems") || "[]");
        } catch (e) {
          menuItemsList = [];
        }
      }

      const itemCategoryMap = {};
      menuItemsList.forEach((item) => {
        if (item && item.name) {
          itemCategoryMap[item.name.toLowerCase().trim()] =
            item.category || "Appetizers";
        }
      });

      console.log(
        "Category map built from menu items:",
        Object.keys(itemCategoryMap).slice(0, 5),
      );

      // Filter by period
      const now = new Date();
      let filteredSales = [];
      let chartTitle = "";

      if (period === "today") {
        const todayStr = now.toISOString().split("T")[0];

        console.log(`Filtering category chart for today (ISO): ${todayStr}`);

        filteredSales = salesData.filter((sale) => {
          let saleDate = sale.date;
          if (!saleDate && sale.timestamp) {
            try {
              const timestamp = new Date(sale.timestamp);
              saleDate = timestamp.toISOString().split("T")[0];
            } catch (e) {
              return false;
            }
          } else if (saleDate) {
            try {
              const date = new Date(saleDate);
              if (!isNaN(date.getTime())) {
                saleDate = date.toISOString().split("T")[0];
              }
            } catch (e) {}
          }
          return saleDate === todayStr;
        });
        chartTitle = "Sales by Category - Today";
        console.log(
          `Found ${filteredSales.length} sales for today's category chart`,
        );
      } else if (period === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);

        filteredSales = salesData.filter((sale) => {
          if (!sale.timestamp) return false;
          try {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
          } catch (e) {
            return false;
          }
        });
        chartTitle = "Sales by Category - This Week";
        console.log(
          `Found ${filteredSales.length} sales for this week's category chart`,
        );
      } else {
        filteredSales = salesData;
        chartTitle = "Sales by Category - All Time";
      }

      // Log sample of filtered sales for debugging
      if (filteredSales.length > 0) {
        console.log(
          "Sample filtered sale for category chart:",
          filteredSales[0],
        );
        console.log("Sample sale items:", filteredSales[0].items);
      } else {
        console.log("No filtered sales for category chart");
        categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
        categoryChart.options.plugins.title.text =
          "Sales by Category - No Data for Selected Period";
        categoryChart.update();
        return;
      }

      // Calculate revenue by category
      let totalProcessed = 0;

      filteredSales.forEach((sale, saleIndex) => {
        if (sale.items) {
          let items = sale.items;
          if (typeof items === "string") {
            try {
              items = JSON.parse(items);
            } catch (e) {
              console.warn(`Failed to parse items for sale ${saleIndex}:`, e);
              return;
            }
          }

          if (Array.isArray(items) && items.length > 0) {
            console.log(
              `Processing ${items.length} items from sale ${saleIndex}`,
            );

            items.forEach((item) => {
              const itemName = (item.name || "").toLowerCase().trim();
              const price = parseFloat(item.price) || 0;

              if (price === 0) {
                console.warn(`Item ${item.name} has zero price, skipping`);
                return;
              }

              totalProcessed += price;

              // Find category from menu items
              let category = itemCategoryMap[itemName];

              if (!category) {
                // Auto-categorize based on name - expanded matching
                const lowerName = itemName;
                if (
                  lowerName.includes("beer") ||
                  lowerName.includes("soda") ||
                  lowerName.includes("juice") ||
                  lowerName.includes("chai") ||
                  lowerName.includes("water") ||
                  lowerName.includes("coke") ||
                  lowerName.includes("fanta") ||
                  lowerName.includes("sprite") ||
                  lowerName.includes("tea") ||
                  lowerName.includes("coffee") ||
                  lowerName.includes("smoothie") ||
                  lowerName.includes("milk")
                ) {
                  category = "Drinks";
                } else if (
                  lowerName.includes("choma") ||
                  lowerName.includes("biryani") ||
                  lowerName.includes("tilapia") ||
                  lowerName.includes("steak") ||
                  lowerName.includes("beef") ||
                  lowerName.includes("chicken") ||
                  lowerName.includes("kuku") ||
                  lowerName.includes("fish") ||
                  lowerName.includes("pilau") ||
                  lowerName.includes("curry") ||
                  lowerName.includes("stew") ||
                  lowerName.includes("roast")
                ) {
                  category = "Mains";
                } else if (
                  lowerName.includes("ugali") ||
                  lowerName.includes("sukuma") ||
                  lowerName.includes("kachumbari") ||
                  lowerName.includes("rice") ||
                  lowerName.includes("chapati") ||
                  lowerName.includes("mandazi") ||
                  lowerName.includes("fries") ||
                  lowerName.includes("chips") ||
                  lowerName.includes("mchicha") ||
                  lowerName.includes("nyama") ||
                  lowerName.includes("salad")
                ) {
                  category = "Sides";
                } else if (
                  lowerName.includes("samosa") ||
                  lowerName.includes("bhajia") ||
                  lowerName.includes("egg roll") ||
                  lowerName.includes("spring roll") ||
                  lowerName.includes("kebab")
                ) {
                  category = "Appetizers";
                } else {
                  // Default to Appetizers for unknown
                  category = "Appetizers";
                }
                console.log(`Auto-categorized "${item.name}" as ${category}`);
              }

              const categoryIndex = categories.indexOf(category);
              if (categoryIndex !== -1) {
                categoryRevenue[categoryIndex] += price;
                console.log(
                  `Added ${formatPrice(price)} to ${category} (Total now: ${formatPrice(categoryRevenue[categoryIndex])})`,
                );
              } else {
                // Default to Appetizers (index 2)
                categoryRevenue[2] += price;
                console.log(
                  `Added ${formatPrice(price)} to Appetizers (default) for category: ${category}`,
                );
              }
            });
          }
        }
      });

      console.log(
        "Total processed revenue for category chart:",
        formatPrice(totalProcessed),
      );
      console.log(
        "Final Category Revenue:",
        categories
          .map((cat, i) => `${cat}: ${formatPrice(categoryRevenue[i])}`)
          .join(", "),
      );

      const totalRevenue = categoryRevenue.reduce((a, b) => a + b, 0);
      const finalTitle =
        totalRevenue > 0 ? chartTitle : "Sales by Category - No Data";

      // Update chart
      categoryChart.data.datasets[0].data = categoryRevenue;
      categoryChart.options.plugins.title.text = finalTitle;
      categoryChart.update();

      console.log(
        "Category chart updated successfully, total revenue:",
        formatPrice(totalRevenue),
      );
    })
    .catch((error) => {
      console.error("Error loading sales data for category chart:", error);
      categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
      categoryChart.options.plugins.title.text = "Error Loading Data";
      categoryChart.update();
    });
}

// =============================================
// BRANCH MANAGEMENT FUNCTIONS
// =============================================
let branches = [];
let currentBranch = null;

// LOAD BRANCHES FROM API/LOCALSTORAGE
async function loadBranches() {
  console.log("🔵 Loading branches...");

  try {
    const response = await fetch("/api/branches", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success) {
      branches = data.branches || [];
      console.log(`✅ Loaded ${branches.length} branches from API`);

      // Find current branch from session
      currentBranch =
        branches.find((b) => b.is_current) ||
        branches.find((b) => b.is_default) ||
        (branches.length > 0 ? branches[0] : null);

      // Save to localStorage as backup
      localStorage.setItem("branches", JSON.stringify(branches));
      if (currentBranch) {
        localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
      }

      // Update ALL UI components immediately
      updateBranchSelector();
      renderViewBranchesList();
      updateBranchPermissions();

      console.log(`✅ Current branch: ${currentBranch?.name || "None"}`);
    } else {
      console.error("Failed to load branches:", data.error);
      loadBranchesFromLocal();
    }
  } catch (error) {
    console.error("Error loading branches:", error);
    loadBranchesFromLocal();
  }

  return branches;
}

// FALLBACK: LOAD BRANCHES FROM LOCALSTORAGE
function loadBranchesFromLocal() {
  console.log("🔵 Loading branches from localStorage fallback");

  const saved = localStorage.getItem("branches");
  if (saved) {
    try {
      branches = JSON.parse(saved);
      const savedCurrent = localStorage.getItem("currentBranch");
      currentBranch = savedCurrent
        ? JSON.parse(savedCurrent)
        : branches.find((b) => b.is_default) || branches[0] || null;

      console.log(`✅ Loaded ${branches.length} branches from localStorage`);

      // Ensure each branch has required fields
      branches = branches.map((b) => ({
        ...b,
        is_current: currentBranch && b.id === currentBranch.id,
        is_default: b.is_default || false,
      }));

      // Update UI components
      updateBranchSelector();
      renderViewBranchesList();
      updateBranchPermissions();

      // Update sync status
      if (typeof updateSyncStatus === "function") {
        updateSyncStatus();
      }
    } catch (e) {
      console.error("Error parsing branches from localStorage:", e);
      branches = [];
      currentBranch = null;
      initializeDefaultBranch();
    }
  } else {
    console.log("ℹ️ No branches found in localStorage");
    initializeDefaultBranch();
  }
}

// Helper function to initialize default branch when none exists
function initializeDefaultBranch() {
  console.log("🆕 Creating default branch...");

  const defaultBranch = {
    id: 1,
    name: "Main Branch",
    code: "MAIN-001",
    address: "",
    phone: "",
    email: "",
    manager: currentUser?.name || "Admin",
    is_default: true,
    is_current: true,
    created_at: new Date().toISOString(),
    settings: {},
  };

  branches = [defaultBranch];
  currentBranch = defaultBranch;

  localStorage.setItem("branches", JSON.stringify(branches));
  localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
  localStorage.setItem("lastSelectedBranch", defaultBranch.id);

  updateBranchSelector();
  renderViewBranchesList();
  updateBranchPermissions();
}

// SAVE BRANCHES TO LOCALSTORAGE
function saveBranchesToLocal() {
  localStorage.setItem("branches", JSON.stringify(branches));
  if (currentBranch) {
    localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
  }
  console.log("✅ Branches saved to localStorage");
}

async function saveEditBranch() {
  const branchId = document.getElementById("edit-branch-id").value;
  const name = document.getElementById("edit-branch-name").value.trim();
  const code = document
    .getElementById("edit-branch-code")
    .value.trim()
    .toUpperCase();
  const address = document.getElementById("edit-branch-address").value.trim();
  const phone = document.getElementById("edit-branch-phone").value.trim();
  const email = document.getElementById("edit-branch-email").value.trim();
  const manager = document.getElementById("edit-branch-manager").value.trim();
  const isDefault = document.getElementById("edit-branch-is-default").checked;

  if (!name) {
    showNotification("Branch name is required", "error");
    return;
  }

  if (!code) {
    showNotification("Branch code is required", "error");
    return;
  }

  // Show loading state
  const saveBtn = document.querySelector("#edit-branch-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch(`/api/branches/${branchId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: name,
        code: code,
        address: address,
        phone: phone,
        email: email,
        manager: manager,
        is_default: isDefault,
      }),
    });

    // Check if response is OK
    if (!response.ok) {
      const text = await response.text();
      console.error("Response error:", text);
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    // Parse JSON response
    const data = await response.json();
    console.log("Update response:", data);

    if (data.success) {
      // Reload branches
      await loadBranches();

      // Close modal
      closeEditBranchModal();

      // Refresh all UI components
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();

      showNotification("Branch updated successfully", "success");

      // Log audit
      if (typeof addAuditLog === "function") {
        addAuditLog(currentUser?.name, "UPDATE", `Updated branch: ${name}`);
      }
    } else {
      showNotification(data.error || "Failed to update branch", "error");
    }
  } catch (error) {
    console.error("Error updating branch:", error);
    showNotification("Error updating branch: " + error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// UPDATE BRANCH SELECTOR IN HEADER - WITH PERMISSIONS & PERSISTENCE

function updateBranchSelector() {
  const selector = document.getElementById("branch-selector");
  const container = document.getElementById("branch-selector-container");

  if (!selector) {
    console.warn("⚠️ Branch selector element not found");
    return;
  }

  // Always show the container if we have branches
  if (container) {
    container.style.display = "flex";
  }

  // If no branches, try to load from localStorage or create default
  if (!branches || branches.length === 0) {
    // Check localStorage for cached branch
    const cachedBranches = localStorage.getItem("branches");
    if (cachedBranches) {
      try {
        branches = JSON.parse(cachedBranches);
      } catch (e) {
        branches = [];
      }
    }

    // If still no branches, show loading
    if (!branches || branches.length === 0) {
      selector.innerHTML = '<option value="">Loading branches...</option>';
      return;
    }
  }

  // CHECK USER PERMISSIONS
  const canViewAllBranches =
    currentUser?.branchPermissions?.viewAllBranches ||
    currentUser?.role === "admin";
  const canSwitchBranch =
    currentUser?.branchPermissions?.canSwitchBranch ||
    currentUser?.role === "admin" ||
    currentUser?.role === "manager";

  // Get user's assigned branches
  const assignedBranches =
    currentUser?.branchPermissions?.assignedBranches || [];

  // Filter branches based on user permissions
  let visibleBranches = branches;
  if (!canViewAllBranches && assignedBranches.length > 0) {
    visibleBranches = branches.filter((b) =>
      assignedBranches.includes(b.id.toString()),
    );
  }

  // HIDE SELECTOR IF USER CAN'T VIEW/ACCESS BRANCHES
  if (!visibleBranches || visibleBranches.length === 0) {
    if (container) container.style.display = "none";
    selector.innerHTML = '<option value="">No Branches Available</option>';
    return;
  }

  // DETERMINE WHICH BRANCH SHOULD BE SELECTED
  let selectedBranchId = null;

  // Priority 1: Current branch from session (already logged in)
  if (currentBranch && visibleBranches.some((b) => b.id === currentBranch.id)) {
    selectedBranchId = currentBranch.id;
  }

  // Priority 2: Last selected branch from localStorage (previous login)
  if (!selectedBranchId) {
    const lastBranchId = localStorage.getItem("lastSelectedBranch");
    if (lastBranchId && visibleBranches.some((b) => b.id == lastBranchId)) {
      selectedBranchId = parseInt(lastBranchId);
    }
  }

  // Priority 3: Default branch
  if (!selectedBranchId) {
    const defaultBranch = visibleBranches.find((b) => b.is_default);
    if (defaultBranch) {
      selectedBranchId = defaultBranch.id;
    }
  }

  // Priority 4: First available branch
  if (!selectedBranchId && visibleBranches.length > 0) {
    selectedBranchId = visibleBranches[0].id;
  }

  // BUILD SELECTOR OPTIONS
  let options = "";

  // Add all visible branches
  visibleBranches.forEach((branch) => {
    const isSelected = branch.id === selectedBranchId;
    const defaultStar = branch.is_default ? " ★" : "";
    const selected = isSelected ? "selected" : "";
    const disabled = !canSwitchBranch ? "disabled" : "";

    // Use the branch name directly - it should already be the restaurant name from setup
    const displayName = branch.name || "Branch";

    options += `<option value="${branch.id}" ${selected} ${disabled}>${escapeHtml(displayName)}${defaultStar}</option>`;
  });

  selector.innerHTML = options;

  // UPDATE CURRENT BRANCH IF NEEDED
  if (selectedBranchId) {
    const newCurrentBranch = branches.find((b) => b.id === selectedBranchId);
    if (!currentBranch || currentBranch.id !== selectedBranchId) {
      currentBranch = newCurrentBranch;
      localStorage.setItem("lastSelectedBranch", selectedBranchId);
      console.log(`✅ Current branch set to: ${currentBranch?.name}`);
    }
  }

  // SHOW/HIDE CONTAINER
  if (container) {
    container.style.display = "flex";
  }

  console.log(
    `✅ Branch selector updated: ${visibleBranches.length} branches, selected: ${currentBranch?.name}`,
  );
}

// HANDLE BRANCH CHANGE - WITH PERMISSION CHECK AND DATA RELOAD
async function handleBranchChange(branchId) {
  if (!branchId) return;

  // VERIFY USER HAS PERMISSION TO SWITCH
  const canSwitchBranch =
    currentUser?.branchPermissions?.canSwitchBranch ||
    currentUser?.role === "admin" ||
    currentUser?.role === "manager";

  if (!canSwitchBranch) {
    showNotification("You do not have permission to switch branches", "error");
    // Reset selector to previous value
    if (currentBranch) {
      document.getElementById("branch-selector").value = currentBranch.id;
    }
    return;
  }

  const selectedBranch = branches.find((b) => b.id == branchId);
  if (!selectedBranch) return;

  // VERIFY USER HAS ACCESS TO THIS BRANCH
  const canViewAllBranches =
    currentUser?.branchPermissions?.viewAllBranches ||
    currentUser?.role === "admin";
  const assignedBranches =
    currentUser?.branchPermissions?.assignedBranches || [];

  if (!canViewAllBranches && assignedBranches.length > 0) {
    if (!assignedBranches.includes(branchId.toString())) {
      showNotification("You do not have access to this branch", "error");
      if (currentBranch) {
        document.getElementById("branch-selector").value = currentBranch.id;
      }
      return;
    }
  }

  // Don't switch if already on this branch
  if (currentBranch && currentBranch.id == branchId) {
    console.log(`ℹ️ Already on ${selectedBranch.name} branch`);
    return;
  }

  console.log(
    `🔄 Switching to branch: ${selectedBranch.name} (ID: ${branchId})`,
  );
  showNotification(`Switching to ${selectedBranch.name} branch...`, "info");

  // Show loading indicator on branch selector
  const selector = document.getElementById("branch-selector");
  const originalDisabled = selector.disabled;
  selector.disabled = true;

  try {
    // FIXED: Don't send JSON body - the endpoint only needs the URL parameter
    const response = await fetch(`/api/branches/${branchId}/switch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      // IMPORTANT: Don't send body - branch_id is in URL
    });

    // Check if response is OK
    if (!response.ok) {
      // Try to parse error
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {
        // Couldn't parse JSON error
      }
      throw new Error(errorMessage);
    }

    const data = await response.json();

    if (data.success) {
      // Update current branch
      currentBranch = data.branch;

      // Save to localStorage for next login
      localStorage.setItem("lastSelectedBranch", branchId);
      localStorage.setItem("currentBranch", JSON.stringify(currentBranch));

      // Update branches array with new current status
      branches = branches.map((b) => ({
        ...b,
        is_current: b.id == branchId,
      }));

      // Save to localStorage
      saveBranchesToLocal();

      // Update all UI components
      updateBranchSelector();
      renderViewBranchesList();
      updateBranchPermissions();

      console.log(`✅ Switched to branch: ${currentBranch.name}`);
      showNotification(
        `✅ Switched to ${currentBranch.name} branch`,
        "success",
      );

      // CRITICAL: Reload ALL branch-specific data
      await reloadBranchData();

      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name,
          "BRANCH_SWITCH",
          `Switched to branch: ${currentBranch.name}`,
        );
      }
    } else {
      console.error("❌ API error:", data.error);
      showNotification(data.error || "Failed to switch branch", "error");
      // Reset selector to previous value
      if (currentBranch) {
        document.getElementById("branch-selector").value = currentBranch.id;
      }
    }
  } catch (error) {
    console.error("❌ Error switching branch:", error);
    showNotification("Error switching branch: " + error.message, "error");
    if (currentBranch) {
      document.getElementById("branch-selector").value = currentBranch.id;
    }
  } finally {
    selector.disabled = originalDisabled;
  }
}

// Reload all branch-specific data
async function reloadBranchData() {
  console.log(
    "🔄 Reloading branch-specific data for branch:",
    currentBranch?.id,
  );
  showNotification(`Loading ${currentBranch?.name} branch data...`, "info");

  // Store current tab before reload
  const currentActiveTab = sessionStorage.getItem("currentTab") || "overview";

  // Also check which nav item is active as fallback
  let activeTabName = currentActiveTab;
  const activeNavItem = document.querySelector(".nav-item.active");
  if (activeNavItem) {
    const onclickAttr = activeNavItem.getAttribute("onclick");
    if (onclickAttr) {
      const match = onclickAttr.match(/'([^']+)'/);
      if (match && match[1]) {
        activeTabName = match[1];
      }
    }
  }

  console.log(`Current active tab before reload: ${activeTabName}`);

  // Don't switch tabs during reload - maintain current position

  try {
    // Show loading indicators on all potential content areas
    const menuGrid = document.getElementById("menu-grid");
    if (menuGrid)
      menuGrid.innerHTML =
        '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Loading menu...</div>';

    const inventoryBody = document.getElementById("inventory-body");
    if (inventoryBody)
      inventoryBody.innerHTML =
        '<tr><td colspan="5" class="loading">Loading inventory...</td></tr>';

    const kitchenOrders = document.getElementById("kitchen-orders");
    if (kitchenOrders)
      kitchenOrders.innerHTML = '<div class="loading">Loading orders...</div>';

    // Reload tables and sections for the new branch FIRST
    await loadSections();
    await loadTables();

    // Reload all data in parallel
    await Promise.all([
      loadMenuItems(),
      loadInventory(),
      refreshCustomers(),
      loadSavedKitchenOrders(),
      updateDashboardMetrics(),
    ]);

    // Update charts and UI
    updateCharts();
    updateLowStockAlerts();
    updateTopItems();

    // Force refresh table overview
    renderTablesOverview();

    // CRITICAL: Restore the active tab after data reload
    // Small delay to ensure DOM is ready
    setTimeout(() => {
      // Validate that the stored tab is still accessible (permissions may have changed)
      let targetTab = activeTabName;

      // Check if user still has permission for this tab
      const permissionMap = {
        inventory: "inventory",
        reports: "reports",
        settings: "settings",
        kitchen: "kitchen",
        pos: "pos",
      };

      if (
        permissionMap[targetTab] &&
        !hasPermission(permissionMap[targetTab])
      ) {
        // User lost permission, switch to overview or pos
        targetTab = currentUser?.role === "cook" ? "kitchen" : "overview";
        console.log(
          `Permission lost for ${activeTabName}, switching to ${targetTab}`,
        );
      }

      // Special case for overview and cooks
      if (targetTab === "overview" && currentUser?.role === "cook") {
        targetTab = "kitchen";
      }

      // Switch to the preserved tab (without event to avoid double-triggering)
      const navItem = Array.from(document.querySelectorAll(".nav-item")).find(
        (item) => {
          const onclick = item.getAttribute("onclick");
          return onclick && onclick.includes(`'${targetTab}'`);
        },
      );

      if (navItem && navItem.style.display !== "none") {
        switchTab(targetTab);
        console.log(`✅ Restored tab: ${targetTab}`);
      } else {
        // Fallback to first available tab
        const firstVisibleNav = Array.from(
          document.querySelectorAll(".nav-item"),
        ).find((item) => item.style.display === "flex");
        if (firstVisibleNav) {
          const fallbackTab = firstVisibleNav
            .getAttribute("onclick")
            ?.match(/'([^']+)'/)?.[1];
          if (fallbackTab) {
            switchTab(fallbackTab);
            console.log(`⚠️ Fallback to tab: ${fallbackTab}`);
          }
        }
      }
    }, 200);

    // Refresh current cart (clear it since prices/menu might change)
    if (cart.length > 0) {
      if (
        confirm("Branch changed. Your current cart will be cleared. Continue?")
      ) {
        clearCart();
      }
    }

    console.log("✅ Branch data reloaded successfully");
    showNotification(
      `Now viewing ${currentBranch?.name} branch data`,
      "success",
    );
  } catch (error) {
    console.error("❌ Error reloading branch data:", error);
    showNotification(
      "Error loading branch data. Please refresh the page.",
      "error",
    );
  }
}

// UPDATE BRANCH PERMISSIONS IN USER MANAGEMENT
function updateBranchPermissions() {
  console.log("🔄 Updating branch permissions in user management");

  // Update new user modal branch select
  const newUserSelect = document.getElementById("new-user-assigned-branches");
  if (newUserSelect) {
    updateBranchSelect(newUserSelect, "new");
  }

  // Update edit user modal branch select
  const editUserSelect = document.getElementById("edit-user-assigned-branches");
  if (editUserSelect) {
    updateBranchSelect(editUserSelect, "edit");
  }
}

// UPDATE INDIVIDUAL BRANCH SELECT
function updateBranchSelect(selectElement, type) {
  if (!selectElement) return;

  if (!branches || branches.length === 0) {
    selectElement.innerHTML = '<option value="">No branches available</option>';
    selectElement.disabled = true;
    return;
  }

  // Save currently selected values
  const selectedValues = Array.from(selectElement.selectedOptions).map(
    (opt) => opt.value,
  );

  // Build new options
  let options = "";
  branches.forEach((branch) => {
    const selected = selectedValues.includes(branch.id.toString())
      ? "selected"
      : "";
    options += `<option value="${branch.id}" ${selected}>${escapeHtml(branch.name)} (${escapeHtml(branch.code)})</option>`;
  });

  selectElement.innerHTML = options;
  selectElement.disabled = false;

  // Update the selected branches display
  if (type) {
    updateSelectedBranchesDisplay(type);
  }

  console.log(`✅ Branch select updated with ${branches.length} options`);
}

// SHOW VIEW BRANCHES MODAL
function showViewBranchesModal() {
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  console.log("🔵 Opening view branches modal");

  // Load fresh data first, then render
  loadBranches().then(() => {
    renderViewBranchesList();
    document.getElementById("view-branches-modal").style.display = "flex";
  });
}

// CLOSE VIEW BRANCHES MODAL
function closeViewBranchesModal() {
  document.getElementById("view-branches-modal").style.display = "none";
}

// RENDER BRANCHES LIST IN VIEW MODAL

function renderViewBranchesList() {
  const container = document.getElementById("view-branches-list");
  if (!container) {
    console.warn("⚠️ View branches list container not found");
    return;
  }

  const modal = document.getElementById("view-branches-modal");
  const isModalOpen = modal && modal.style.display === "flex";

  if (!branches || branches.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="fas fa-store"></i>
        <p>No branches found. Click "Add New Branch" to create one.</p>
      </div>
    `;
    return;
  }

  let html = "";
  branches.forEach((branch) => {
    const isCurrent = currentBranch && currentBranch.id === branch.id;
    const defaultBadge = branch.is_default
      ? '<span class="badge-success"><i class="fas fa-star"></i> Default</span>'
      : "";
    const currentBadge = isCurrent
      ? '<span class="badge-info"><i class="fas fa-check-circle"></i> Current</span>'
      : "";
    const currentClass = isCurrent ? "current" : "";

    // Format address properly
    const addressDisplay = branch.address || "<em>No address provided</em>";
    const phoneDisplay = branch.phone ? branch.phone : "<em>No phone</em>";
    const emailDisplay = branch.email ? branch.email : "";
    const managerDisplay = branch.manager
      ? `Manager: ${escapeHtml(branch.manager)}`
      : "";

    // Format created date
    const createdDate = branch.created_at
      ? new Date(branch.created_at).toLocaleDateString("en-GB")
      : "";

    html += `
      <div class="branch-item ${currentClass}" id="branch-item-${branch.id}">
        <div class="branch-info">
          <div class="branch-header">
            <strong class="branch-name">${escapeHtml(branch.name || "Unnamed Branch")}</strong>
            <span class="branch-code">${escapeHtml(branch.code || "NO-CODE")}</span>
            ${defaultBadge}
            ${currentBadge}
          </div>
          <div class="branch-details">
            <div class="detail-row"><i class="fas fa-map-marker-alt"></i> ${escapeHtml(addressDisplay)}</div>
            <div class="detail-row"><i class="fas fa-phone"></i> ${escapeHtml(phoneDisplay)}</div>
            ${emailDisplay ? `<div class="detail-row"><i class="fas fa-envelope"></i> ${escapeHtml(emailDisplay)}</div>` : ""}
            ${managerDisplay ? `<div class="detail-row"><i class="fas fa-user-tie"></i> ${escapeHtml(managerDisplay)}</div>` : ""}
            ${createdDate ? `<div class="detail-row"><i class="fas fa-calendar"></i> Created: ${createdDate}</div>` : ""}
          </div>
        </div>
        <div class="branch-actions">
          ${
            !isCurrent
              ? `
            <button class="btn-sm btn-primary" onclick="switchBranchInView(${branch.id})" title="Switch to this branch">
              <i class="fas fa-code-branch"></i> Switch
            </button>
          `
              : `
            <span class="current-branch-indicator">
              <i class="fas fa-check-circle"></i> Currently Active
            </span>
          `
          }
          ${
            !branch.is_default
              ? `
            <button class="btn-sm btn-success" onclick="setDefaultBranch(${branch.id})" title="Set as Default">
              <i class="fas fa-star"></i>
            </button>
          `
              : ""
          }
          <button class="btn-sm btn-warning" onclick="editBranch(${branch.id})" title="Edit Branch">
            <i class="fas fa-edit"></i>
          </button>
          ${
            !branch.is_default && !isCurrent
              ? `
            <button class="btn-sm btn-danger" onclick="deleteBranch(${branch.id})" title="Delete Branch">
              <i class="fas fa-trash"></i>
            </button>
          `
              : ""
          }
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

// SWITCH BRANCH FROM VIEW MODAL
async function switchBranchInView(branchId) {
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return;

  if (currentBranch && currentBranch.id === branchId) {
    showNotification(`Already on ${branch.name} branch`, "info");
    return;
  }

  console.log(`🔄 Switching to branch: ${branch.name} from view modal`);

  // Find and disable the button
  const buttons = document.querySelectorAll(
    `button[onclick="switchBranchInView(${branchId})"]`,
  );
  let switchBtn = null;
  let originalText = "";

  if (buttons.length > 0) {
    switchBtn = buttons[0];
    originalText = switchBtn.innerHTML;
    switchBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Switching...';
    switchBtn.disabled = true;
  }

  try {
    // FIXED: Don't send JSON body
    const response = await fetch(`/api/branches/${branchId}/switch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      // IMPORTANT: Don't send body
    });

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {}
      throw new Error(errorMessage);
    }

    const data = await response.json();

    if (data.success) {
      // Update current branch
      currentBranch = data.branch;

      // Update all branches list with new current status
      branches = branches.map((b) => ({
        ...b,
        is_current: b.id === branchId,
      }));

      // Save to localStorage
      saveBranchesToLocal();

      // IMMEDIATELY UPDATE ALL UI COMPONENTS
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();

      console.log(`✅ Switched to branch: ${branch.name}`);
      showNotification(`✅ Switched to ${branch.name} branch`, "success");

      // Reload branch-specific data
      await reloadBranchData();

      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name,
          "BRANCH_SWITCH",
          `Switched to branch: ${branch.name}`,
        );
      }
    } else {
      showNotification(data.error || "Failed to switch branch", "error");
    }
  } catch (error) {
    console.error("Error switching branch:", error);

    // OFFLINE FALLBACK - still switch locally
    currentBranch = branch;
    branches = branches.map((b) => ({
      ...b,
      is_current: b.id === branchId,
    }));

    saveBranchesToLocal();

    renderViewBranchesList();
    updateBranchSelector();
    updateBranchPermissions();

    showNotification(
      `Switched to ${branch.name} branch (offline mode)`,
      "warning",
    );

    if (typeof addAuditLog === "function") {
      addAuditLog(
        currentUser?.name,
        "BRANCH_SWITCH",
        `Switched to branch: ${branch.name} (offline mode)`,
      );
    }
  } finally {
    // Restore button
    if (switchBtn) {
      switchBtn.innerHTML = originalText;
      switchBtn.disabled = false;
    }
  }
}

// SHOW ADD BRANCH MODAL
function showAddBranchModal() {
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  console.log("🔵 Opening add branch modal");

  // Clear form
  document.getElementById("branch-name").value = "";
  document.getElementById("branch-code").value = "";
  document.getElementById("branch-address").value = "";
  document.getElementById("branch-phone").value = "";
  document.getElementById("branch-email").value = "";
  document.getElementById("branch-manager").value = "";
  document.getElementById("branch-is-default").checked = false;

  document.getElementById("add-branch-modal").style.display = "flex";
}

// CLOSE ADD BRANCH MODAL
function closeAddBranchModal() {
  document.getElementById("add-branch-modal").style.display = "none";
}

// SHOW ADD BRANCH FROM VIEW MODAL
function showAddBranchFromViewModal() {
  showAddBranchModal();
  const addBranchModal = document.getElementById("add-branch-modal");
  if (addBranchModal) {
    bringModalToFront(addBranchModal);
  }
}

// SAVE NEW BRANCH
async function saveNewBranch() {
  const name = document.getElementById("branch-name").value.trim();
  const code = document
    .getElementById("branch-code")
    .value.trim()
    .toUpperCase();
  const address = document.getElementById("branch-address").value.trim();
  const phone = document.getElementById("branch-phone").value.trim();
  const email = document.getElementById("branch-email").value.trim();
  const manager = document.getElementById("branch-manager").value.trim();
  const isDefault = document.getElementById("branch-is-default").checked;

  if (!name) {
    showNotification("Branch name is required", "error");
    return;
  }

  if (!code) {
    showNotification("Branch code is required", "error");
    return;
  }

  console.log(`🔄 Creating new branch: ${name} (${code})`);

  const branchData = {
    name,
    code,
    address,
    phone,
    email,
    manager,
    is_default: isDefault,
  };

  // Show loading on button
  const saveBtn = document.querySelector("#add-branch-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/branches", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify(branchData),
    });

    const data = await response.json();

    if (data.success) {
      // Reload all branches
      await loadBranches();

      closeAddBranchModal();

      // UI already updated by loadBranches()
      console.log(`✅ Branch added successfully: ${name}`);
      showNotification("Branch added successfully", "success");

      if (typeof addAuditLog === "function") {
        addAuditLog(currentUser?.name, "CREATE", `Added branch: ${name}`);
      }
    } else {
      showNotification(data.error || "Failed to add branch", "error");
    }
  } catch (error) {
    console.error("Error adding branch:", error);

    // OFFLINE FALLBACK
    const newBranch = {
      id: Date.now(),
      ...branchData,
      is_current: false,
      created_at: new Date().toISOString(),
    };

    if (isDefault) {
      branches.forEach((b) => (b.is_default = false));
    }

    branches.push(newBranch);
    saveBranchesToLocal();

    // If this is the first branch, set it as current
    if (branches.length === 1) {
      currentBranch = newBranch;
      newBranch.is_current = true;
    }

    closeAddBranchModal();

    // IMMEDIATELY UPDATE ALL UI COMPONENTS
    updateBranchSelector();
    renderViewBranchesList();
    updateBranchPermissions();

    showNotification("Branch added successfully (offline mode)", "success");

    if (typeof addAuditLog === "function") {
      addAuditLog(
        currentUser?.name,
        "CREATE",
        `Added branch: ${name} (offline mode)`,
      );
    }
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// REFRESH VIEW BRANCHES
function refreshViewBranches() {
  console.log("🔄 Refreshing branches view");
  loadBranches().then(() => {
    showNotification("Branches refreshed", "success");
  });
}

// SET DEFAULT BRANCH
async function setDefaultBranch(branchId) {
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return;

  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  console.log(`🔄 Setting default branch: ${branch.name}`);

  try {
    const response = await fetch(`/api/branches/${branchId}/set-default`, {
      method: "POST",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      await loadBranches(); // This will update all UI

      showNotification(`${branch.name} set as default branch`, "success");

      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name,
          "UPDATE",
          `Set default branch: ${branch.name}`,
        );
      }
    } else {
      showNotification(data.error || "Failed to set default branch", "error");
    }
  } catch (error) {
    console.error("Error setting default branch:", error);

    // OFFLINE FALLBACK
    branches.forEach((b) => {
      b.is_default = b.id === branchId;
    });
    saveBranchesToLocal();

    // IMMEDIATELY UPDATE ALL UI COMPONENTS
    updateBranchSelector();
    renderViewBranchesList();

    showNotification(
      `${branch.name} set as default branch (offline mode)`,
      "success",
    );

    if (typeof addAuditLog === "function") {
      addAuditLog(
        currentUser?.name,
        "UPDATE",
        `Set default branch: ${branch.name} (offline mode)`,
      );
    }
  }
}

// INITIALIZE BRANCHES ON LOGIN
async function initBranches() {
  console.log("🔵 Initializing branches...");
  await loadBranches();

  if (!branches || branches.length === 0) {
    console.log("⚠️ No branches found, creating default branch...");

    // Get restaurant info to create default branch
    let restaurantName = "Main Branch";
    let restaurantAddress = "";
    let restaurantPhone = "";
    let restaurantEmail = "";

    try {
      const restaurantInfo = await getRestaurantInfo();
      if (restaurantInfo && restaurantInfo.name) {
        restaurantName = restaurantInfo.name;
        restaurantAddress = restaurantInfo.address || "";
        restaurantPhone = restaurantInfo.phone || "";
      }
    } catch (e) {
      console.log("Could not load restaurant info, using defaults");
    }

    // Create default branch
    const defaultBranch = {
      name: restaurantName,
      code: "MAIN-001",
      address: restaurantAddress,
      phone: restaurantPhone,
      email: restaurantEmail || "",
      manager: currentUser?.name || "Admin",
      is_default: true,
      is_current: true,
      created_at: new Date().toISOString(),
    };

    try {
      // Try to save to API first
      const response = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(defaultBranch),
      });

      const data = await response.json();

      if (data.success) {
        defaultBranch.id = data.id;
        branches = [defaultBranch];
        currentBranch = defaultBranch;
        localStorage.setItem("branches", JSON.stringify(branches));
        localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
        localStorage.setItem("lastSelectedBranch", defaultBranch.id);
        console.log(`✅ Default branch created: ${defaultBranch.name}`);
      } else {
        throw new Error(data.error || "API failed");
      }
    } catch (error) {
      console.error(
        "API branch creation failed, using localStorage fallback:",
        error,
      );
      // Fallback to localStorage only
      defaultBranch.id = Date.now();
      branches = [defaultBranch];
      currentBranch = defaultBranch;
      localStorage.setItem("branches", JSON.stringify(branches));
      localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
      localStorage.setItem("lastSelectedBranch", defaultBranch.id);
      console.log(
        `✅ Default branch created in localStorage: ${defaultBranch.name}`,
      );
    }

    // Update UI
    updateBranchSelector();
    renderViewBranchesList();

    console.log("✅ Branch initialization complete with default branch");
    return;
  }

  console.log(`✅ Found ${branches.length} existing branches`);

  const branchIdFromSession = currentBranch?.id;
  const lastBranchId = localStorage.getItem("lastSelectedBranch");

  let targetBranch = null;

  // Priority 1: Branch from session (backend sets this on login)
  if (branchIdFromSession) {
    targetBranch = branches.find((b) => b.id == branchIdFromSession);
    if (targetBranch) {
      console.log(`✅ Restoring branch from session: ${targetBranch.name}`);
    }
  }

  // Priority 2: Last selected branch from localStorage
  if (!targetBranch && lastBranchId) {
    targetBranch = branches.find((b) => b.id == lastBranchId);
    if (targetBranch) {
      console.log(`✅ Restoring last selected branch: ${targetBranch.name}`);
    }
  }

  // Priority 3: Default branch
  if (!targetBranch) {
    targetBranch = branches.find((b) => b.is_default);
    if (targetBranch) {
      console.log(`✅ Using default branch: ${targetBranch.name}`);
    }
  }

  // Priority 4: First branch
  if (!targetBranch && branches.length > 0) {
    targetBranch = branches[0];
    console.log(`✅ Using first available branch: ${targetBranch.name}`);
  }

  if (targetBranch) {
    currentBranch = targetBranch;
    localStorage.setItem("lastSelectedBranch", targetBranch.id);
    localStorage.setItem("currentBranch", JSON.stringify(currentBranch));

    // Update UI
    updateBranchSelector();
    renderViewBranchesList();

    // Reload branch-specific data
    await reloadBranchData();
  }

  console.log(
    "✅ Branch initialization complete. Current branch:",
    currentBranch?.name,
  );
}

// Edit branch function
function editBranch(branchId) {
  console.log("🔵 Editing branch:", branchId);

  // Check permission
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  const branch = branches.find((b) => b.id === branchId);
  if (!branch) {
    showNotification("Branch not found", "error");
    return;
  }

  console.log("📝 Branch data:", branch);

  // Get form elements
  const idField = document.getElementById("edit-branch-id");
  const nameField = document.getElementById("edit-branch-name");
  const codeField = document.getElementById("edit-branch-code");
  const addressField = document.getElementById("edit-branch-address");
  const phoneField = document.getElementById("edit-branch-phone");
  const emailField = document.getElementById("edit-branch-email");
  const managerField = document.getElementById("edit-branch-manager");
  const defaultField = document.getElementById("edit-branch-is-default");

  // Verify all elements exist
  if (
    !idField ||
    !nameField ||
    !codeField ||
    !addressField ||
    !phoneField ||
    !emailField ||
    !managerField ||
    !defaultField
  ) {
    console.error("❌ Edit branch modal elements not found in DOM");
    showNotification("Edit form not ready. Please refresh the page.", "error");
    return;
  }

  // Populate form
  idField.value = branch.id;
  nameField.value = branch.name || "";
  codeField.value = branch.code || "";
  addressField.value = branch.address || "";
  phoneField.value = branch.phone || "";
  emailField.value = branch.email || "";
  managerField.value = branch.manager || "";
  defaultField.checked = branch.is_default || false;

  // IMPORTANT: Don't close the view branches modal, just open edit modal on top
  document.getElementById("edit-branch-modal").style.display = "flex";
}

// Close edit branch modal
function closeEditBranchModal() {
  const modal = document.getElementById("edit-branch-modal");
  if (modal) {
    modal.style.display = "none";
  }
  // Clear form fields
  const idField = document.getElementById("edit-branch-id");
  const nameField = document.getElementById("edit-branch-name");
  const codeField = document.getElementById("edit-branch-code");
  const addressField = document.getElementById("edit-branch-address");
  const phoneField = document.getElementById("edit-branch-phone");
  const emailField = document.getElementById("edit-branch-email");
  const managerField = document.getElementById("edit-branch-manager");
  const defaultField = document.getElementById("edit-branch-is-default");

  if (idField) idField.value = "";
  if (nameField) nameField.value = "";
  if (codeField) codeField.value = "";
  if (addressField) addressField.value = "";
  if (phoneField) phoneField.value = "";
  if (emailField) emailField.value = "";
  if (managerField) managerField.value = "";
  if (defaultField) defaultField.checked = false;
}

// Save edited branch
async function saveEditBranch() {
  const branchId = document.getElementById("edit-branch-id").value;
  const name = document.getElementById("edit-branch-name").value.trim();
  const code = document
    .getElementById("edit-branch-code")
    .value.trim()
    .toUpperCase();
  const address = document.getElementById("edit-branch-address").value.trim();
  const phone = document.getElementById("edit-branch-phone").value.trim();
  const email = document.getElementById("edit-branch-email").value.trim();
  const manager = document.getElementById("edit-branch-manager").value.trim();
  const isDefault = document.getElementById("edit-branch-is-default").checked;

  // Validate inputs
  if (!name) {
    showNotification("Branch name is required", "error");
    return;
  }

  if (!code) {
    showNotification("Branch code is required", "error");
    return;
  }

  // Validate code format (alphanumeric, uppercase, with optional hyphen)
  const codeRegex = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
  if (!codeRegex.test(code)) {
    showNotification(
      "Branch code must contain only uppercase letters, numbers, and hyphens",
      "error",
    );
    return;
  }

  // Validate phone if provided
  if (phone && !/^[0-9+\-\s()]+$/.test(phone)) {
    showNotification("Please enter a valid phone number", "error");
    return;
  }

  // Validate email if provided
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showNotification("Please enter a valid email address", "error");
    return;
  }

  // Show loading state
  const saveBtn = document.querySelector("#edit-branch-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch(`/api/branches/${branchId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: name,
        code: code,
        address: address,
        phone: phone,
        email: email,
        manager: manager,
        is_default: isDefault,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("Response error:", text);
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();

    if (data.success) {
      await loadBranches();
      closeEditBranchModal();
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();
      showNotification("Branch updated successfully", "success");
    } else {
      showNotification(data.error || "Failed to update branch", "error");
    }
  } catch (error) {
    console.error("Error updating branch:", error);
    showNotification("Error updating branch. Please try again.", "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Delete branch function
async function deleteBranch(branchId) {
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return;

  if (
    !confirm(
      `Are you sure you want to delete "${branch.name}"? This action cannot be undone.`,
    )
  ) {
    return;
  }

  // Don't allow deleting the only branch
  if (branches.length <= 1) {
    showNotification("Cannot delete the only branch", "error");
    return;
  }

  // Check if it's the current branch
  if (currentBranch && currentBranch.id === branchId) {
    showNotification(
      "Cannot delete the current active branch. Switch to another branch first.",
      "error",
    );
    return;
  }

  try {
    const response = await fetch(`/api/branches/${branchId}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      await loadBranches();
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();
      showNotification(
        `Branch "${branch.name}" deleted successfully`,
        "success",
      );
    } else {
      showNotification(data.error || "Failed to delete branch", "error");
    }
  } catch (error) {
    console.error("Error deleting branch:", error);
    showNotification("Error deleting branch", "error");
  }
}

// =============================================
// RECIPE INGREDIENT MANAGEMENT
// =============================================

// Temporary storage for ingredients being added to new menu item
let tempNewItemIngredients = [];

// Temporary storage for ingredients being added to new menu item
window.tempNewItemIngredients = [];

// Load ingredients for menu item selection
async function loadAvailableIngredients() {
  try {
    const response = await fetch("/api/inventory/available-for-recipe", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success) {
      const select = document.getElementById("new-item-ingredient-select");
      if (select) {
        let options = '<option value="">-- Select ingredient --</option>';
        data.items.forEach((item) => {
          options += `<option value="${item.id}" data-unit="${item.unit}" data-name="${item.name}">${escapeHtml(item.name)} (${item.stock} ${item.unit} available)</option>`;
        });
        select.innerHTML = options;
      }
    }
  } catch (error) {
    console.error("Error loading ingredients:", error);
  }
}

// Update unit field when ingredient is selected
document.addEventListener("DOMContentLoaded", function () {
  const ingredientSelect = document.getElementById(
    "new-item-ingredient-select",
  );
  if (ingredientSelect) {
    ingredientSelect.addEventListener("change", function () {
      const selected = this.options[this.selectedIndex];
      const unit = selected.getAttribute("data-unit") || "";
      document.getElementById("new-item-ingredient-unit").value = unit;
    });
  }
});

// Add ingredient to new menu item (temporary)
function addIngredientToNewItem() {
  const select = document.getElementById("new-item-ingredient-select");
  const qtyInput = document.getElementById("new-item-ingredient-qty");
  const unitInput = document.getElementById("new-item-ingredient-unit");

  const ingredientId = select.value;
  const ingredientName =
    select.options[select.selectedIndex]?.getAttribute("data-name") || "";
  const quantity = parseFloat(qtyInput.value);
  const unit = unitInput.value;

  if (!ingredientId) {
    showNotification("Please select an ingredient", "warning");
    return;
  }

  if (!quantity || quantity <= 0) {
    showNotification("Please enter a valid quantity", "warning");
    return;
  }

  // Initialize tempNewItemIngredients if not exists
  if (!window.tempNewItemIngredients) {
    window.tempNewItemIngredients = [];
  }

  // Check if already added
  if (
    window.tempNewItemIngredients.find(
      (i) => i.inventory_item_id == ingredientId,
    )
  ) {
    showNotification("This ingredient is already added", "warning");
    return;
  }

  window.tempNewItemIngredients.push({
    inventory_item_id: parseInt(ingredientId),
    inventory_name: ingredientName,
    quantity: quantity,
    unit: unit,
  });

  // Clear inputs
  select.value = "";
  qtyInput.value = "";
  unitInput.value = "";

  // Refresh display
  renderTempIngredients();

  // Hide empty message
  const emptyMsg = document.querySelector(
    "#new-item-ingredients-list .empty-ingredients",
  );
  if (emptyMsg) emptyMsg.style.display = "none";
}

// Render temporary ingredients list
function renderTempIngredients() {
  const container = document.getElementById("new-item-ingredients-list");
  if (!container) return;

  if (
    !window.tempNewItemIngredients ||
    window.tempNewItemIngredients.length === 0
  ) {
    container.innerHTML =
      '<div class="empty-ingredients" style="text-align: center; padding: 10px; color: #95a5a6;">No ingredients added yet. Click "Add Ingredient" below.</div>';
    return;
  }

  let html = '<div style="display: flex; flex-direction: column; gap: 5px;">';
  window.tempNewItemIngredients.forEach((ing, index) => {
    html += `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px; background: white; border-radius: 4px; border: 1px solid #e0e0e0;">
                <span><strong>${escapeHtml(ing.inventory_name)}</strong> - ${ing.quantity} ${ing.unit}</span>
                <button type="button" class="btn-sm btn-danger" onclick="removeTempIngredient(${index})" style="padding: 2px 8px;">
                    <i class="fas fa-times"></i>
                </button>
            </div>
        `;
  });
  html += "</div>";
  container.innerHTML = html;
}

// Remove temporary ingredient
function removeTempIngredient(index) {
  if (window.tempNewItemIngredients) {
    window.tempNewItemIngredients.splice(index, 1);
    renderTempIngredients();
  }
}

// Add menu item with recipe
async function addMenuItemWithRecipe() {
  const name = document.getElementById("new-menu-name").value.trim();
  const price = parseFloat(document.getElementById("new-menu-price").value);
  const category = document.getElementById("new-menu-category").value;

  if (!name) {
    showNotification("Please enter item name", "error");
    return;
  }

  if (isNaN(price) || price <= 0) {
    showNotification("Please enter a valid price", "error");
    return;
  }

  const addBtn = document.querySelector("#menu-management-modal .btn-primary");
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  addBtn.disabled = true;

  try {
    const response = await fetch("/api/menu-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, price, category }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || "Failed to create menu item");
    }

    const menuItemId = data.id;

    // Add ingredients if any
    if (
      window.tempNewItemIngredients &&
      window.tempNewItemIngredients.length > 0
    ) {
      for (const ing of window.tempNewItemIngredients) {
        try {
          await fetch(`/api/menu-items/${menuItemId}/ingredients`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              inventory_item_id: ing.inventory_item_id,
              quantity: ing.quantity,
              unit: ing.unit,
            }),
          });
        } catch (ingError) {
          console.warn(
            `Error adding ingredient ${ing.inventory_name}:`,
            ingError,
          );
        }
      }
    }

    // Clear form
    document.getElementById("new-menu-name").value = "";
    document.getElementById("new-menu-price").value = "";
    document.getElementById("new-menu-category").value = "Mains";
    window.tempNewItemIngredients = [];
    renderTempIngredients();

    // Refresh menu
    await loadMenuItems();
    renderMenu();

    // Update modal display
    if (
      document.getElementById("menu-management-modal").style.display === "flex"
    ) {
      await loadMenuItemsForDisplay();
    }

    showNotification(`✅ Menu item "${name}" added successfully!`, "success");
  } catch (error) {
    console.error("Error adding menu item:", error);
    showNotification(error.message || "Failed to add menu item", "error");
  } finally {
    addBtn.innerHTML = originalText;
    addBtn.disabled = false;
  }
}

// Show quick add ingredient modal
function showQuickAddIngredientModal() {
  document.getElementById("quick-ingredient-name").value = "";
  document.getElementById("quick-ingredient-unit").value = "kg";
  document.getElementById("quick-ingredient-cost").value = "";
  document.getElementById("quick-ingredient-stock").value = "0";
  document.getElementById("quick-ingredient-reorder").value = "10";
  document.getElementById("quick-add-ingredient-modal").style.display = "flex";
}

function closeQuickAddIngredientModal() {
  document.getElementById("quick-add-ingredient-modal").style.display = "none";
}

// Save quick ingredient
async function saveQuickIngredient() {
  const name = document.getElementById("quick-ingredient-name").value.trim();
  const unit = document.getElementById("quick-ingredient-unit").value;
  const cost = parseFloat(
    document.getElementById("quick-ingredient-cost").value,
  );
  const stock =
    parseFloat(document.getElementById("quick-ingredient-stock").value) || 0;
  const reorder =
    parseInt(document.getElementById("quick-ingredient-reorder").value) || 10;

  if (!name) {
    showNotification("Please enter ingredient name", "error");
    return;
  }

  if (isNaN(cost) || cost <= 0) {
    showNotification("Please enter a valid cost", "error");
    return;
  }

  const saveBtn = document.querySelector(
    "#quick-add-ingredient-modal .btn-primary",
  );
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, unit, reorder, cost, stock }),
    });

    const data = await response.json();

    if (data.success) {
      closeQuickAddIngredientModal();

      // Refresh inventory and dropdowns
      await loadInventory();
      await loadAvailableIngredients();
      await loadIngredientsForRecipeDropdown();

      showNotification(`Ingredient "${name}" added!`, "success");
    } else {
      throw new Error(data.error || "Failed to save ingredient");
    }
  } catch (error) {
    console.error("Error saving ingredient:", error);
    showNotification(error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Update loadMenuItemsForDisplay to show recipe status
function displayMenuItems(items) {
  const list = document.getElementById("menu-items-list");
  if (!list) return;

  if (!items || items.length === 0) {
    list.innerHTML =
      '<div class="loading" style="text-align: center; padding: 30px; color: #7f8c8d;">No menu items yet. Add your first item above.</div>';
    return;
  }

  let html = '<div style="display: flex; flex-direction: column; gap: 10px;">';

  items.forEach((item) => {
    const safeName = escapeHtml(item.name);
    const safeCategory = escapeHtml(item.category);
    const safePrice = escapeHtml(formatPrice(item.price));

    // Get recipe status
    const hasRecipe = item.ingredient_count > 0;
    const recipeBadge = hasRecipe
      ? '<span class="badge-success" style="margin-left: 8px;"><i class="fas fa-check"></i> Recipe Ready</span>'
      : '<span class="badge-warning" style="margin-left: 8px;"><i class="fas fa-exclamation-triangle"></i> No Recipe</span>';

    html += `<div style="display: flex; justify-content: space-between; align-items: center; padding: 15px; background: white; border: 1px solid #e0e0e0; border-radius: 8px;" data-item-id="${item.id}">`;
    html += '<div style="display: flex; align-items: center; gap: 15px;">';
    html +=
      '<div style="width: 40px; height: 40px; background: #e8f5e9; border-radius: 8px; display: flex; align-items: center; justify-content: center;">';
    html +=
      '<i class="fas fa-utensils" style="color: #27ae60; font-size: 20px;"></i>';
    html += "</div>";
    html += "<div>";
    html += `<div style="font-weight: 600; font-size: 16px; color: #2c3e50;">${safeName}${recipeBadge}</div>`;
    html += '<div style="display: flex; gap: 10px; margin-top: 4px;">';
    html += `<span style="background: #e3f2fd; color: #1976d2; padding: 2px 8px; border-radius: 12px; font-size: 12px;">${safeCategory}</span>`;
    if (hasRecipe) {
      html += `<span style="color: #7f8c8d; font-size: 12px;"><i class="fas fa-list-ul"></i> ${item.ingredient_count} ingredients</span>`;
    }
    html += "</div>";
    html += "</div>";
    html += "</div>";
    html += '<div style="display: flex; align-items: center; gap: 20px;">';
    html += `<span style="font-weight: bold; color: #27ae60; font-size: 20px;">${safePrice}</span>`;
    html += `<button class="btn-sm btn-info" onclick="manageRecipe(${item.id}, '${safeName}')" title="Manage Recipe">`;
    html += '<i class="fas fa-list-ul"></i> Recipe';
    html += "</button>";
    html += `<button class="delete-menu-item-btn" data-item-id="${item.id}" data-item-name="${safeName}" style="padding: 8px 12px; background: #ffebee; color: #e74c3c; border: 1px solid #ffcdd2; border-radius: 4px; cursor: pointer;">`;
    html += '<i class="fas fa-trash"></i>';
    html += "</button>";
    html += "</div>";
    html += "</div>";
  });

  html += "</div>";
  list.innerHTML = safeHtml(html);

  // Attach event listeners
  const deleteButtons = list.querySelectorAll(".delete-menu-item-btn");
  deleteButtons.forEach((btn) => {
    btn.removeEventListener("click", handleDeleteClick);
    btn.addEventListener("click", handleDeleteClick);
  });
}

// Manage recipe for existing menu item
window.manageRecipe = async function (menuItemId, itemName) {
  console.log("🔧 Opening recipe management for:", itemName, "ID:", menuItemId);

  if (!menuItemId) {
    showNotification("Invalid menu item", "error");
    return;
  }

  // Store the current menu item ID globally
  window.currentEditingRecipeItemId = menuItemId;

  // Remove existing modal if present
  const existingModal = document.getElementById("recipe-management-modal");
  if (existingModal) {
    existingModal.remove();
  }

  // Create modal dynamically
  const modal = document.createElement("div");
  modal.id = "recipe-management-modal";
  modal.className = "modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.style.display = "flex";

  modal.innerHTML = `
    <div class="modal-content" style="max-width: 650px;">
      <div class="modal-header modal-header-brown">
        <h3><i class="fas fa-list-ul"></i> Manage Recipe: <span id="recipe-item-name-display">${escapeHtml(itemName)}</span></h3>
        <button class="close" onclick="window.closeRecipeManagementModal()">&times;</button>
      </div>
      <div class="modal-body">
        <div style="font-size: 14px; color: #7f8c8d; margin-bottom: 15px;">
          <i class="fas fa-tag"></i> Item ID: ${menuItemId}
        </div>
        
        <h4 style="margin-bottom: 10px;"><i class="fas fa-utensils"></i> Current Ingredients</h4>
        <div id="current-recipe-ingredients" style="margin-bottom: 20px; max-height: 300px; overflow-y: auto; border: 1px solid #e0e0e0; border-radius: 8px; padding: 10px; background: #fafafa;">
          <div style="text-align: center; padding: 20px; color: #95a5a6;">
            <i class="fas fa-spinner fa-spin"></i> Loading ingredients...
          </div>
        </div>
        
        <div style="border-top: 1px solid #e0e0e0; margin: 15px 0;"></div>
        
        <h4 style="margin-bottom: 10px;"><i class="fas fa-plus-circle"></i> Add Ingredient</h4>
        <div style="display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap;">
          <div style="flex: 2; min-width: 180px;">
            <label style="font-size: 12px; display: block; margin-bottom: 5px;">Ingredient</label>
            <select id="recipe-ingredient-select" class="form-control" style="font-size: 13px;">
              <option value="">-- Select ingredient --</option>
            </select>
          </div>
          <div style="flex: 1; min-width: 100px;">
            <label style="font-size: 12px; display: block; margin-bottom: 5px;">Quantity</label>
            <input type="number" id="recipe-ingredient-qty" class="form-control" step="0.01" min="0.01" placeholder="0.00" style="font-size: 13px;">
          </div>
          <div style="flex: 0.8; min-width: 80px;">
            <label style="font-size: 12px; display: block; margin-bottom: 5px;">Unit</label>
            <input type="text" id="recipe-ingredient-unit" class="form-control" placeholder="Unit" readonly style="font-size: 13px;">
          </div>
          <div>
            <button class="btn btn-primary" onclick="window.addIngredientToRecipe()" style="padding: 8px 16px; white-space: nowrap;">
              <i class="fas fa-plus"></i> Add
            </button>
          </div>
        </div>
        
        <div style="margin-top: 10px;">
          <button class="btn-sm btn-secondary" onclick="window.showQuickAddIngredientModalForRecipe()">
            <i class="fas fa-box"></i> Quick Add New Ingredient
          </button>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="window.closeRecipeManagementModal()">
          <i class="fas fa-times"></i> Close
        </button>
        <button class="btn btn-success" onclick="window.refreshRecipeIngredients()">
          <i class="fas fa-sync-alt"></i> Refresh
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Add event listener to close when clicking backdrop
  modal.addEventListener("click", function (e) {
    if (e.target === modal) {
      window.closeRecipeManagementModal();
    }
  });

  // Load current ingredients
  await window.loadRecipeIngredients(menuItemId);

  // Load available ingredients for dropdown
  await window.loadIngredientsForRecipeDropdown();

  // Set up change event for ingredient select
  setTimeout(() => {
    const ingredientSelect = document.getElementById(
      "recipe-ingredient-select",
    );
    if (ingredientSelect) {
      ingredientSelect.addEventListener("change", function () {
        const selected = this.options[this.selectedIndex];
        const unit = selected.getAttribute("data-unit") || "";
        const unitInput = document.getElementById("recipe-ingredient-unit");
        if (unitInput) {
          unitInput.value = unit;
        }
      });
    }
  }, 300);
};

// Show recipe management modal
async function showRecipeManagementModal(menuItemId, itemName) {
  // Create modal if it doesn't exist
  let modal = document.getElementById("recipe-management-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "recipe-management-modal";
    modal.className = "modal";
    modal.innerHTML = `
            <div class="modal-content" style="max-width: 600px;">
                <div class="modal-header modal-header-brown">
                    <h3 id="recipe-modal-title"><i class="fas fa-list-ul"></i> Manage Recipe</h3>
                    <button class="close" onclick="closeRecipeManagementModal()">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="recipe-item-name" style="font-size: 18px; font-weight: bold; margin-bottom: 15px;"></div>
                    
                    <h4>Current Ingredients</h4>
                    <div id="current-recipe-ingredients" style="margin-bottom: 20px;">
                        <div class="loading">Loading ingredients...</div>
                    </div>
                    
                    <div style="border-top: 1px solid #e0e0e0; margin: 15px 0;"></div>
                    
                    <h4>Add Ingredient</h4>
                    <div class="add-ingredient-row" style="display: flex; gap: 10px; align-items: flex-end;">
                        <div class="form-group" style="flex: 2; margin: 0;">
                            <select id="recipe-ingredient-select" class="form-control">
                                <option value="">-- Select ingredient --</option>
                            </select>
                        </div>
                        <div class="form-group" style="flex: 1; margin: 0;">
                            <input type="number" id="recipe-ingredient-qty" class="form-control" step="0.01" min="0.01" placeholder="Quantity">
                        </div>
                        <div class="form-group" style="flex: 0.8; margin: 0;">
                            <input type="text" id="recipe-ingredient-unit" class="form-control" placeholder="Unit" readonly>
                        </div>
                        <button class="btn-sm btn-primary" onclick="addIngredientToRecipe(${menuItemId})">
                            <i class="fas fa-plus"></i> Add
                        </button>
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="closeRecipeManagementModal()">Close</button>
                </div>
            </div>
        `;
    document.body.appendChild(modal);
  }

  document.getElementById("recipe-item-name").textContent = itemName;
  document.getElementById("recipe-management-modal").style.display = "flex";

  // Load current ingredients
  await loadRecipeIngredients(menuItemId);

  // Load available ingredients for dropdown
  await loadIngredientsForRecipeDropdown(menuItemId);
}

// Close recipe management modal
window.closeRecipeManagementModal = function () {
  const modal = document.getElementById("recipe-management-modal");
  if (modal) {
    modal.style.display = "none";
    modal.remove();
  }
  window.currentEditingRecipeItemId = null;
};

// Quick add ingredient for recipe modal
window.showQuickAddIngredientModalForRecipe = function () {
  window.closeRecipeManagementModal();

  document.getElementById("quick-ingredient-name").value = "";
  document.getElementById("quick-ingredient-unit").value = "kg";
  document.getElementById("quick-ingredient-cost").value = "";
  document.getElementById("quick-ingredient-stock").value = "0";
  document.getElementById("quick-ingredient-reorder").value = "10";
  document.getElementById("quick-add-ingredient-modal").style.display = "flex";

  window.afterQuickAddCallback = async function () {
    if (window.currentEditingRecipeItemId) {
      const menuItem = menuItems.find(
        (i) => i.id === window.currentEditingRecipeItemId,
      );
      if (menuItem) {
        await window.manageRecipe(
          window.currentEditingRecipeItemId,
          menuItem.name,
        );
      }
    }
  };
};

// Override saveQuickIngredient to call callback
const originalSaveQuickIngredientGlobal = window.saveQuickIngredient;
window.saveQuickIngredient = async function () {
  const name = document.getElementById("quick-ingredient-name").value.trim();
  const unit = document.getElementById("quick-ingredient-unit").value;
  const cost = parseFloat(
    document.getElementById("quick-ingredient-cost").value,
  );
  const stock =
    parseFloat(document.getElementById("quick-ingredient-stock").value) || 0;
  const reorder =
    parseInt(document.getElementById("quick-ingredient-reorder").value) || 10;

  if (!name) {
    showNotification("Please enter ingredient name", "error");
    return;
  }

  if (isNaN(cost) || cost <= 0) {
    showNotification("Please enter a valid cost", "error");
    return;
  }

  const saveBtn = document.querySelector(
    "#quick-add-ingredient-modal .btn-primary",
  );
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, unit, reorder, cost, stock }),
    });

    const data = await response.json();

    if (data.success) {
      window.closeQuickAddIngredientModal();

      await loadInventory();

      if (window.currentEditingRecipeItemId) {
        await window.loadIngredientsForRecipeDropdown();
      }

      setTimeout(() => {
        const select = document.getElementById("recipe-ingredient-select");
        if (select) {
          const options = Array.from(select.options);
          const newOption = options.find((opt) => opt.text.includes(name));
          if (newOption) {
            newOption.selected = true;
            const event = new Event("change");
            select.dispatchEvent(event);
          }
        }
      }, 500);

      showNotification(`Ingredient "${name}" added!`, "success");

      if (window.afterQuickAddCallback) {
        window.afterQuickAddCallback();
        window.afterQuickAddCallback = null;
      }
    } else {
      throw new Error(data.error || "Failed to save ingredient");
    }
  } catch (error) {
    console.error("Error saving ingredient:", error);
    showNotification(error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
};

// Load recipe ingredients for display
window.loadRecipeIngredients = async function (menuItemId) {
  try {
    const response = await fetch(`/api/menu-items/${menuItemId}/ingredients`, {
      credentials: "include",
    });
    const data = await response.json();

    const container = document.getElementById("current-recipe-ingredients");
    if (!container) {
      console.warn("⚠️ Current recipe ingredients container not found");
      return;
    }

    if (!data.ingredients || data.ingredients.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 20px; color: #95a5a6;">
          <i class="fas fa-info-circle" style="font-size: 24px; margin-bottom: 10px; display: block;"></i>
          No ingredients added yet. Add ingredients below.
        </div>
      `;
      return;
    }

    let html =
      '<div style="display: flex; flex-direction: column; gap: 10px;">';
    for (const ing of data.ingredients) {
      const lowStockWarning =
        ing.current_stock < ing.quantity
          ? '<span style="background: #ffebee; color: #e74c3c; padding: 2px 8px; border-radius: 12px; font-size: 11px; margin-left: 10px;"><i class="fas fa-exclamation-triangle"></i> Low Stock!</span>'
          : "";

      html += `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px; background: white; border-radius: 8px; border-left: 4px solid #27ae60; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
          <div>
            <strong style="font-size: 14px;">${escapeHtml(ing.inventory_name)}</strong>
            <span style="color: #2c3e50; margin-left: 10px; background: #ecf0f1; padding: 2px 8px; border-radius: 12px;">${ing.quantity} ${escapeHtml(ing.unit)}</span>
            ${lowStockWarning}
            <div style="font-size: 11px; color: #7f8c8d; margin-top: 4px;">
              <i class="fas fa-boxes"></i> Current stock: ${ing.current_stock || 0} ${escapeHtml(ing.inventory_unit || "")}
              ${ing.cost ? ` | <i class="fas fa-money-bill-wave"></i> Cost: ${formatPrice(ing.cost)}/${escapeHtml(ing.inventory_unit || "")}` : ""}
            </div>
          </div>
          <button class="btn-sm btn-danger" onclick="window.removeRecipeIngredient(${ing.id})" style="padding: 6px 12px;" title="Remove ingredient">
            <i class="fas fa-trash"></i> Remove
          </button>
        </div>
      `;
    }
    html += "</div>";
    container.innerHTML = html;
  } catch (error) {
    console.error("Error loading recipe ingredients:", error);
    const container = document.getElementById("current-recipe-ingredients");
    if (container) {
      container.innerHTML = `
        <div style="color: #e74c3c; padding: 20px; text-align: center;">
          <i class="fas fa-exclamation-triangle"></i> Failed to load ingredients. Please try again.
        </div>
      `;
    }
  }
};

// Load available ingredients for the dropdown
window.loadIngredientsForRecipeDropdown = async function () {
  try {
    const response = await fetch("/api/inventory/available-for-recipe", {
      credentials: "include",
    });
    const data = await response.json();

    const select = document.getElementById("recipe-ingredient-select");
    if (!select) {
      console.warn("⚠️ Recipe ingredient select not found in DOM");
      return;
    }

    if (data.success && data.items && data.items.length > 0) {
      let options = '<option value="">-- Select an ingredient --</option>';
      for (const item of data.items) {
        const stockStatus =
          item.stock <= 0
            ? " (OUT OF STOCK)"
            : item.stock <= item.reorder
              ? " (LOW STOCK)"
              : "";
        options += `<option value="${item.id}" data-unit="${escapeHtml(item.unit)}" data-name="${escapeHtml(item.name)}" data-stock="${item.stock}">
          ${escapeHtml(item.name)} - ${item.stock} ${escapeHtml(item.unit)} available${stockStatus}
        </option>`;
      }
      select.innerHTML = options;
    } else {
      select.innerHTML =
        '<option value="">No ingredients available - Add ingredients first</option>';
    }
  } catch (error) {
    console.error("Error loading ingredients for dropdown:", error);
    const select = document.getElementById("recipe-ingredient-select");
    if (select) {
      select.innerHTML = '<option value="">Error loading ingredients</option>';
    }
  }
};

// Add ingredient to recipe
window.addIngredientToRecipe = async function () {
  const menuItemId = window.currentEditingRecipeItemId;
  if (!menuItemId) {
    showNotification("No menu item selected", "error");
    return;
  }

  const select = document.getElementById("recipe-ingredient-select");
  const qtyInput = document.getElementById("recipe-ingredient-qty");
  const unitInput = document.getElementById("recipe-ingredient-unit");

  if (!select || !qtyInput || !unitInput) {
    showNotification("Form elements not found. Please try again.", "error");
    return;
  }

  const inventoryItemId = select.value;
  const quantity = parseFloat(qtyInput.value);
  const unit = unitInput.value;

  if (!inventoryItemId) {
    showNotification("Please select an ingredient", "warning");
    return;
  }

  if (!quantity || quantity <= 0 || isNaN(quantity)) {
    showNotification(
      "Please enter a valid quantity (greater than 0)",
      "warning",
    );
    return;
  }

  if (!unit) {
    showNotification("Please select an ingredient to set the unit", "warning");
    return;
  }

  // Show loading state
  const addBtn = document.querySelector(
    "#recipe-management-modal .btn-primary",
  );
  let originalText = "";
  if (addBtn) {
    originalText = addBtn.innerHTML;
    addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Adding...';
    addBtn.disabled = true;
  }

  try {
    const response = await fetch(`/api/menu-items/${menuItemId}/ingredients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        inventory_item_id: parseInt(inventoryItemId),
        quantity: quantity,
        unit: unit,
      }),
    });

    const data = await response.json();

    if (data.success) {
      // Clear inputs
      select.value = "";
      qtyInput.value = "";
      unitInput.value = "";

      // Reload ingredients display
      await window.loadRecipeIngredients(menuItemId);

      // Refresh menu items to update ingredient count
      await loadMenuItems();

      // Update menu management display if open
      if (
        document.getElementById("menu-management-modal").style.display ===
        "flex"
      ) {
        await loadMenuItemsForDisplay();
      }

      showNotification("✅ Ingredient added successfully!", "success");
    } else {
      throw new Error(data.error || "Failed to add ingredient");
    }
  } catch (error) {
    console.error("Error adding ingredient:", error);
    showNotification(
      "❌ " + (error.message || "Failed to add ingredient"),
      "error",
    );
  } finally {
    if (addBtn) {
      addBtn.innerHTML = originalText;
      addBtn.disabled = false;
    }
  }
};

// Remove ingredient from recipe
window.removeRecipeIngredient = async function (ingredientId) {
  if (
    !confirm(
      "Remove this ingredient from the recipe? This action cannot be undone.",
    )
  ) {
    return;
  }

  const menuItemId = window.currentEditingRecipeItemId;
  if (!menuItemId) {
    showNotification("No menu item selected", "error");
    return;
  }

  try {
    const response = await fetch(`/api/recipe-ingredients/${ingredientId}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      // Reload ingredients display
      await window.loadRecipeIngredients(menuItemId);

      // Refresh menu items
      await loadMenuItems();

      // Update menu management display if open
      if (
        document.getElementById("menu-management-modal").style.display ===
        "flex"
      ) {
        await loadMenuItemsForDisplay();
      }

      showNotification("✅ Ingredient removed from recipe", "success");
    } else {
      throw new Error(data.error || "Failed to remove ingredient");
    }
  } catch (error) {
    console.error("Error removing ingredient:", error);
    showNotification(
      "❌ " + (error.message || "Failed to remove ingredient"),
      "error",
    );
  }
};

// Refresh recipe ingredients
window.refreshRecipeIngredients = async function () {
  if (window.currentEditingRecipeItemId) {
    await window.loadRecipeIngredients(window.currentEditingRecipeItemId);
    showNotification("Ingredients refreshed", "success");
  }
};

// Update openMenuManagement to load ingredients
const originalOpenMenuManagement = window.openMenuManagement;
window.openMenuManagement = function () {
  if (originalOpenMenuManagement) originalOpenMenuManagement();
  window.tempNewItemIngredients = [];
  renderTempIngredients();
  loadAvailableIngredients();
};

// Make functions globally available
window.addIngredientToNewItem = addIngredientToNewItem;
window.removeTempIngredient = removeTempIngredient;
window.addMenuItemWithRecipe = addMenuItemWithRecipe;
window.manageRecipe = manageRecipe;
window.closeRecipeManagementModal = closeRecipeManagementModal;
window.addIngredientToRecipe = addIngredientToRecipe;
window.removeRecipeIngredient = removeRecipeIngredient;
window.refreshRecipeIngredients = refreshRecipeIngredients;
window.showQuickAddIngredientModalForRecipe =
  showQuickAddIngredientModalForRecipe;
window.loadRecipeIngredients = loadRecipeIngredients;
window.loadIngredientsForRecipeDropdown = loadIngredientsForRecipeDropdown;
window.showQuickAddIngredientModal = showQuickAddIngredientModal;
window.closeQuickAddIngredientModal = closeQuickAddIngredientModal;
window.saveQuickIngredient = saveQuickIngredient;
window.updateInventoryStats = updateInventoryStats;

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
        background: white;
        border-radius: 8px;
        box-shadow: 0 5px 15px rgba(0,0,0,0.2);
        z-index: ${Z_LAYERS.TOAST};
        animation: slideIn 0.3s;
        border-left: 4px solid ${type === "success" ? "#27ae60" : type === "error" ? "#e74c3c" : type === "warning" ? "#f39c12" : "#3498db"};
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
        background: #ffebee;
        color: #e74c3c;
        border: 1px solid #ffcdd2;
        padding: 5px 10px;
        border-radius: 4px;
        cursor: pointer;
    }
    
    .delete-btn:hover {
        background: #e74c3c;
        color: white;
    }
    
    .action-buttons {
        display: flex;
        gap: 5px;
    }
    
    .warning-icon {
        color: #e74c3c;
        margin-right: 5px;
        font-size: 14px;
    }
    
    .inventory-suggestions {
        margin-bottom: 20px;
        padding: 15px;
        background: #e8f4fd;
        border-radius: 8px;
        border-left: 4px solid #3498db;
    }
    
    .alert {
        border-radius: 8px;
        margin-bottom: 10px;
        overflow: hidden;
    }
    
    .alert-danger {
        background-color: #fee;
        border-left: 4px solid #e74c3c;
    }
    
    .alert-warning {
        background-color: #fff3e0;
        border-left: 4px solid #f39c12;
    }
    
    .alert-success {
        background-color: #e8f5e9;
        border-left: 4px solid #27ae60;
        padding: 15px;
        border-radius: 8px;
    }
    
    .alert-info {
        background-color: #e3f2fd;
        border-left: 4px solid #3498db;
        padding: 15px;
        border-radius: 8px;
    }
    
    /* Customer Management Styles */
    .badge-gold {
        background: #f1c40f;
        color: #2c3e50;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
    
    .badge-silver {
        background: #bdc3c7;
        color: #2c3e50;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
    
    .badge-bronze {
        background: #cd7f32;
        color: white;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
    
    /* Security Styles */
    .session-indicator {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        background: #f8f9fa;
        border-radius: 20px;
        font-size: 13px;
        color: var(--primary);
        border: 1px solid #e0e0e0;
    }
    
    .session-indicator.warning {
        background: #fff3e0;
        color: #f57c00;
        border-color: #f39c12;
        animation: pulse 2s infinite;
    }
    
    .session-indicator.danger {
        background: #ffebee;
        color: #e74c3c;
        border-color: #e74c3c;
        animation: pulse 1s infinite;
    }
    
    .change-pin-btn {
        background: none;
        border: none;
        color: white;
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
        background: #f8f9fa;
        padding: 10px;
        text-align: left;
        font-weight: 600;
        color: var(--dark);
        border-bottom: 2px solid var(--secondary);
    }
    
    .audit-log-table td {
        padding: 8px 10px;
        border-bottom: 1px solid #eee;
    }
    
    .audit-log-table tr:hover {
        background: #f5f5f5;
    }
    
    .log-action {
        font-weight: 600;
        padding: 3px 8px;
        border-radius: 4px;
        display: inline-block;
    }
    
    .log-action.login { background: #e3f2fd; color: #1976d2; }
    .log-action.logout { background: #ffebee; color: #e74c3c; }
    .log-action.timeout { background: #fff3e0; color: #f57c00; }
    .log-action.create { background: #e8f5e9; color: #388e3c; }
    .log-action.update { background: #fff3e0; color: #f57c00; }
    .log-action.delete { background: #ffebee; color: #e74c3c; }
    .log-action.payment { background: #e8f5e9; color: #27ae60; }
    .log-action.lockout { background: #ffebee; color: #e74c3c; }
    .log-action.pin_change { background: #e3f2fd; color: #1976d2; }
    .log-action.export { background: #f3e5f5; color: #9c27b0; }
    .log-action.clear { background: #ffebee; color: #e74c3c; }
    
    /* Report Styles */
    .reports-dashboard {
        display: flex;
        flex-direction: column;
        gap: 20px;
    }
    
    .report-filters {
        background: white;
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
        border: 1px solid #ddd;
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
        background: white;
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
        background: white;
        border-radius: 12px;
        padding: 15px;
        box-shadow: 0 2px 5px rgba(0,0,0,0.05);
        border-left: 4px solid var(--secondary);
    }
    
    .stat-card-detailed.primary { border-left-color: var(--primary); }
    .stat-card-detailed.success { border-left-color: var(--success); }
    .stat-card-detailed.warning { border-left-color: var(--warning); }
    .stat-card-detailed.danger { border-left-color: var(--danger); }
    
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
        border: 1px solid #ddd;
        background: white;
        border-radius: 6px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        transition: all 0.3s;
    }
    
    .export-btn:hover {
        background: #f8f9fa;
        border-color: var(--secondary);
    }
    
    .export-btn.pdf { color: #e74c3c; }
    .export-btn.excel { color: #27ae60; }
    .export-btn.csv { color: #3498db; }
    .export-btn.print { color: #2c3e50; }
    
    .data-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 14px;
    }
    
    .data-table th {
        background: #f8f9fa;
        padding: 12px;
        text-align: left;
        font-weight: 600;
        color: var(--dark);
        border-bottom: 2px solid var(--secondary);
    }
    
    .data-table td {
        padding: 10px 12px;
        border-bottom: 1px solid #eee;
    }
    
    .data-table tr:hover {
        background: #f5f5f5;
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
        border: 1px solid #ddd;
        background: white;
        border-radius: 4px;
        cursor: pointer;
    }
    
    .pagination button.active {
        background: var(--primary);
        color: white;
        border-color: var(--primary);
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
        background: #f8f9fa;
        border-radius: 20px;
        font-size: 12px;
        border: 1px solid #e0e0e0;
    }
    
    .printer-status.connected, .scanner-status.connected {
        background: #e8f5e9;
        color: #27ae60;
        border-color: #27ae60;
    }
    
    .printer-status.disconnected, .scanner-status.disconnected {
        background: #ffebee;
        color: #e74c3c;
        border-color: #e74c3c;
    }
    
    .barcode-input-container {
        display: flex;
        gap: 10px;
        margin-bottom: 20px;
    }
    
    .barcode-input {
        flex: 1;
        padding: 12px;
        border: 2px solid #3498db;
        border-radius: 8px;
        font-size: 16px;
        letter-spacing: 2px;
    }
    
    .barcode-input:focus {
        outline: none;
        box-shadow: 0 0 0 3px rgba(52,152,219,0.3);
    }
    
    .scanner-mode-badge {
        background: #3498db;
        color: white;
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
        border: 1px solid #ddd;
        background: white;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        transition: all 0.3s;
    }
    
    .lang-btn.active {
        background: var(--primary);
        color: white;
        border-color: var(--primary);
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
                <div class="modal-header modal-header-info">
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
// INITIALIZE ALL MODAL EVENT LISTENERS
// =============================================
// This ensures all modals work correctly after page load

document.addEventListener("DOMContentLoaded", function () {
  console.log("✓ Initializing modal event listeners...");

  // Close modals when clicking outside of modal content
  document.addEventListener("click", function (event) {
    if (event.target.classList.contains("modal")) {
      // Only close if clicking on the modal backdrop, not modal content
      event.target.style.display = "none";
    }
  });

  // Add escape key handler to close any open modal
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      // Find and close the currently open modal
      const modals = document.querySelectorAll(".modal");
      modals.forEach((modal) => {
        if (modal.style.display === "flex") {
          modal.style.display = "none";
        }
      });
    }
  });

  console.log("✓ Modal event listeners initialized successfully");
});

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
  document.getElementById("section-color").value = "#3498db";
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
  document.getElementById("section-color").value = section.color || "#3498db";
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
  const sectionColor = selectedOption?.getAttribute("data-color") || "#3498db";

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
        statusColor = "#ffebee";
        statusIcon =
          '<i class="fas fa-circle" style="color: #e74c3c; font-size: 10px;"></i>';
        break;
      case "reserved":
        statusColor = "#fff3e0";
        statusIcon =
          '<i class="fas fa-circle" style="color: #f39c12; font-size: 10px;"></i>';
        break;
      case "cleaning":
        statusColor = "#e3f2fd";
        statusIcon =
          '<i class="fas fa-broom" style="color: #3498db; font-size: 12px;"></i>';
        break;
      default: // available
        statusColor = sectionColor;
        statusIcon =
          '<i class="fas fa-circle" style="color: #27ae60; font-size: 10px;"></i>';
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
        color: table.section_color || "#3498db",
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
          <span style="font-size: 12px; color: #7f8c8d;">(${sortedTables.length} tables)</span>
        </div>
        <div class="tables-overview-grid-inner" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 12px;">
    `;

    for (const table of sortedTables) {
      // Determine status class and styling
      const statusClass = table.status;
      const statusText =
        table.status.charAt(0).toUpperCase() + table.status.slice(1);

      // Set background color based on status
      let bgColor = "#e8f5e9"; // default available
      let borderColor = section.color;

      switch (table.status) {
        case "occupied":
          bgColor = "#ffebee";
          borderColor = "#e74c3c";
          break;
        case "reserved":
          bgColor = "#fff3e0";
          borderColor = "#f39c12";
          break;
        case "cleaning":
          bgColor = "#e3f2fd";
          borderColor = "#3498db";
          break;
        default: // available
          bgColor = "#e8f5e9";
          borderColor = "#27ae60";
          break;
      }

      // Status icon
      let statusIcon = "";
      switch (table.status) {
        case "occupied":
          statusIcon =
            '<i class="fas fa-circle" style="color: #e74c3c; font-size: 10px;"></i>';
          break;
        case "reserved":
          statusIcon =
            '<i class="fas fa-circle" style="color: #f39c12; font-size: 10px;"></i>';
          break;
        case "cleaning":
          statusIcon =
            '<i class="fas fa-broom" style="color: #3498db; font-size: 12px;"></i>';
          break;
        default:
          statusIcon =
            '<i class="fas fa-circle" style="color: #27ae60; font-size: 10px;"></i>';
          break;
      }

      html += `
        <div class="table-card-small ${statusClass}" 
             onclick="showTableDetails(${table.id})" 
             style="cursor: pointer; background: ${bgColor}; border: 2px solid ${borderColor}; border-radius: 10px; padding: 12px 8px; text-align: center; transition: all 0.2s ease;">
          <div class="table-number-small" style="font-size: 20px; font-weight: bold; color: #2c3e50;">${escapeHtml(table.table_number)}</div>
          <div class="table-capacity-small" style="font-size: 11px; color: #7f8c8d; margin-top: 5px;">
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
    const sectionColor = section?.color || "#3498db";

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
            <div class="occupied-table-card" style="display: flex; justify-content: space-between; align-items: center; padding: 15px; background: white; border-left: 5px solid ${sectionColor}; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                <div>
                    <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 5px;">
                        <span style="font-size: 20px; font-weight: bold; color: #e74c3c;">🔴</span>
                        <span style="font-size: 18px; font-weight: bold;">Table ${escapeHtml(table.table_number)}</span>
                        <span style="font-size: 12px; background: ${sectionColor}20; color: ${sectionColor}; padding: 2px 8px; border-radius: 12px;">${escapeHtml(section?.name || "No Section")}</span>
                    </div>
                    <div style="font-size: 13px; color: #7f8c8d;">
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
      manageBtn.style.background = "#e74c3c";
      manageBtn.style.borderColor = "#e74c3c";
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

// =============================================
// LOYALTY POINTS REDEMPTION FUNCTIONS
// =============================================

// Conversion rate: 100 points = KSh 50
const POINTS_TO_KSH_RATIO = 0.5;

// Toggle points redemption UI visibility
function togglePointsRedemption() {
  const checkbox = document.getElementById("use-points-checkbox");
  const controls = document.getElementById("points-redeem-controls");

  if (checkbox && controls) {
    controls.style.display = checkbox.checked ? "block" : "none";

    if (!checkbox.checked) {
      // Reset redemption when unchecked
      pointsRedeemed = 0;
      pointsUsed = 0;
      updatePaymentTotalsAfterRedemption();
    } else {
      // Pre-fill with max redeemable points
      const maxPoints = Math.floor(customerAvailablePoints / 100) * 100;
      const pointsInput = document.getElementById("points-to-redeem-input");
      if (pointsInput && maxPoints >= MIN_POINTS_REDEEM) {
        pointsInput.value = Math.min(maxPoints, 1000); // Default to 1000 points or max
        calculatePointsDiscount();
      }
    }
  }
}

// Calculate discount from points input
function calculatePointsDiscount() {
  const pointsInput = document.getElementById("points-to-redeem-input");
  let points = parseInt(pointsInput.value) || 0;

  // Validate points
  if (points < MIN_POINTS_REDEEM && points > 0) {
    showNotification(
      `Minimum points to redeem is ${MIN_POINTS_REDEEM}`,
      "warning",
    );
    points = 0;
    pointsInput.value = 0;
  }

  // Round down to nearest 100
  points = Math.floor(points / 100) * 100;

  if (points > customerAvailablePoints) {
    showNotification(
      `You only have ${customerAvailablePoints} points available`,
      "warning",
    );
    points = Math.floor(customerAvailablePoints / 100) * 100;
    pointsInput.value = points;
  }

  const discountAmount = points * POINTS_TO_KSH_RATIO;
  const previewDiv = document.getElementById("points-discount-preview");
  if (previewDiv) {
    previewDiv.textContent = formatPrice(discountAmount);
    previewDiv.style.color = discountAmount > 0 ? "#27ae60" : "#7f8c8d";
  }

  return { points, discountAmount };
}

// Apply points discount to order
function applyPointsDiscount() {
  const checkbox = document.getElementById("use-points-checkbox");

  if (!checkbox || !checkbox.checked) {
    showNotification('Please check "Use points for discount" first', "warning");
    return;
  }

  const { points, discountAmount } = calculatePointsDiscount();

  if (points < MIN_POINTS_REDEEM && points > 0) {
    showNotification(
      `Minimum redemption is ${MIN_POINTS_REDEEM} points`,
      "warning",
    );
    return;
  }

  if (points <= 0) {
    showNotification(
      "Please enter a valid number of points to redeem",
      "warning",
    );
    return;
  }

  // Validate against current total (don't discount more than the total)
  const currentTotalKES = parsePriceToKES(
    document.getElementById("payment-total").textContent,
  );
  if (discountAmount >= currentTotalKES) {
    const maxPoints =
      Math.floor(currentTotalKES / POINTS_TO_KSH_RATIO / 100) * 100;
    showNotification(
      `Discount cannot exceed order total. Maximum ${maxPoints} points can be used.`,
      "warning",
    );
    document.getElementById("points-to-redeem-input").value = maxPoints;
    calculatePointsDiscount();
    return;
  }

  pointsRedeemed = discountAmount;
  pointsUsed = points;

  // Update the payment modal display
  updatePaymentTotalsAfterRedemption();

  showNotification(
    `✅ ${points} points redeemed for ${formatPrice(discountAmount)} discount!`,
    "success",
  );
}

// Remove points discount
function removePointsDiscount() {
  const checkbox = document.getElementById("use-points-checkbox");
  if (checkbox) {
    checkbox.checked = false;
  }
  pointsRedeemed = 0;
  pointsUsed = 0;
  updatePaymentTotalsAfterRedemption();

  const controls = document.getElementById("points-redeem-controls");
  if (controls) controls.style.display = "none";

  showNotification("Points discount removed", "info");
}

// Update payment modal totals with redemption
function updatePaymentTotalsAfterRedemption() {
  // Get current values
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return roundToPrecision(sum + price, 2);
  }, 0);

  // DYNAMIC VAT CALCULATION
  const vatRate = getCurrentVATRate();
  const vatAmount = calculateDynamicVATAmount(subtotalKES);
  const taxableAmount = calculateDynamicTaxableAmount(subtotalKES);

  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = roundToPrecision(taxableAmount * discountRate, 2);
  const afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - loyaltyDiscountKES,
    2,
  );

  // Apply points redemption discount after loyalty discount (on taxable amount)
  const afterPointsDiscount = Math.max(
    0,
    afterLoyaltyDiscount - pointsRedeemed,
  );
  const totalKES = roundToPrecision(afterPointsDiscount + vatAmount, 2);

  // Update display
  const paymentTotal = document.getElementById("payment-total");
  if (paymentTotal) paymentTotal.textContent = formatPrice(totalKES);

  // Update VAT display (should remain the same regardless of discounts)
  const paymentTax = document.getElementById("payment-tax");
  if (paymentTax) paymentTax.textContent = formatPrice(vatAmount);

  // Update taxable amount display
  let taxableRow = document.getElementById("payment-taxable-row");
  if (!taxableRow) {
    const taxRow = document.getElementById("payment-tax")?.parentElement;
    if (taxRow) {
      taxableRow = document.createElement("div");
      taxableRow.id = "payment-taxable-row";
      taxableRow.className = "payment-row";
      taxableRow.style.fontSize = "11px";
      taxableRow.style.color = "#7f8c8d";
      taxRow.insertAdjacentElement("beforebegin", taxableRow);
    }
  }
  if (taxableRow) {
    taxableRow.innerHTML = `
            <span><i class="fas fa-receipt"></i> Taxable Amount (before ${vatRate}% VAT):</span>
            <span>${formatPrice(taxableAmount)}</span>
        `;
    taxableRow.style.display = "flex";
  }

  // Update loyalty discount display
  const discountRow = document.getElementById("payment-discount-row");
  const discountSpan = document.getElementById("payment-discount");
  if (discountRow && discountSpan) {
    if (loyaltyDiscountKES > 0) {
      discountRow.style.display = "flex";
      discountSpan.textContent = "-" + formatPrice(loyaltyDiscountKES);
    } else {
      discountRow.style.display = "none";
    }
  }

  // Add points redemption row to payment summary
  let pointsRow = document.getElementById("payment-points-redemption-row");
  if (pointsRedeemed > 0) {
    if (!pointsRow) {
      if (discountRow) {
        pointsRow = document.createElement("div");
        pointsRow.id = "payment-points-redemption-row";
        pointsRow.className = "payment-row";
        pointsRow.style.color = "#27ae60";
        pointsRow.style.fontSize = "13px";
        discountRow.insertAdjacentElement("afterend", pointsRow);
      }
    }
    if (pointsRow) {
      pointsRow.innerHTML = `
                <span><i class="fas fa-star" style="color: #f39c12;"></i> Points Redeemed:</span>
                <span>-${formatPrice(pointsRedeemed)} (${pointsUsed} pts)</span>
            `;
      pointsRow.style.display = "flex";
    }
  } else if (pointsRow) {
    pointsRow.style.display = "none";
  }

  // Update points remaining display in the modal
  const remainingPoints = Math.max(0, customerAvailablePoints - pointsUsed);
  const pointsRemainingSpan = document.getElementById("points-remaining-after");
  if (pointsRemainingSpan) {
    pointsRemainingSpan.textContent = remainingPoints;
  }

  // Update customer points value display (based on taxable amount conversion)
  const pointsValueSpan = document.getElementById("payment-points-value");
  if (pointsValueSpan && customerAvailablePoints > 0) {
    const pointsKSHValue = roundToPrecision(customerAvailablePoints * 0.5, 2);
    pointsValueSpan.textContent = formatPrice(pointsKSHValue);
  }

  // Update conversion info with current rate
  const conversionInfo = document.querySelector(".points-conversion-info");
  if (conversionInfo) {
    conversionInfo.innerHTML = `<i class="fas fa-info-circle"></i> 100 loyalty points = KSh 50 off your food subtotal (before ${vatRate}% VAT)`;
  }
}

// Update payment modal with VAT-compliant customer points display
function updatePaymentModalCustomerPoints() {
  if (!selectedCustomer) return;

  customerAvailablePoints = selectedCustomer.loyaltyPoints || 0;
  const vatRate = getCurrentVATRate();

  const availableSpan = document.getElementById("payment-available-points");
  const valueSpan = document.getElementById("payment-points-value");
  const redemptionSection = document.getElementById(
    "points-redemption-section",
  );

  if (availableSpan) availableSpan.textContent = customerAvailablePoints;

  // Points value based on taxable amount conversion (100 points = KSh 50 off taxable amount)
  const pointsValue = customerAvailablePoints * 0.5;
  if (valueSpan) valueSpan.textContent = formatPrice(pointsValue);

  // Update conversion info text with current VAT rate
  const conversionInfo = document.querySelector(".points-conversion-info");
  if (conversionInfo) {
    conversionInfo.innerHTML = `<i class="fas fa-info-circle"></i> 100 loyalty points = KSh 50 off your food subtotal (before ${vatRate}% VAT)`;
  }

  // Update the points value description
  const pointsValueDesc = document.querySelector(".points-value-description");
  if (pointsValueDesc) {
    pointsValueDesc.innerHTML = `Save ${formatPrice(pointsValue)} on your next order (applies to food subtotal before ${vatRate}% VAT)`;
  }

  // Show redemption section only if customer has enough points
  const MIN_POINTS_REDEEM = 100;
  if (redemptionSection) {
    redemptionSection.style.display =
      customerAvailablePoints >= MIN_POINTS_REDEEM ? "block" : "none";
  }

  // Reset redemption state
  pointsRedeemed = 0;
  pointsUsed = 0;
  const checkbox = document.getElementById("use-points-checkbox");
  if (checkbox) checkbox.checked = false;

  const controls = document.getElementById("points-redeem-controls");
  if (controls) controls.style.display = "none";

  const pointsInput = document.getElementById("points-to-redeem-input");
  if (pointsInput) pointsInput.value = "";
}

// Get customer available points (called when customer is selected)
function updateCustomerPointsDisplay(customer) {
  if (!customer) return;

  customerAvailablePoints = customer.loyaltyPoints || 0;

  const availableSpan = document.getElementById("payment-available-points");
  const valueSpan = document.getElementById("payment-points-value");
  const redemptionSection = document.getElementById(
    "points-redemption-section",
  );

  if (availableSpan) availableSpan.textContent = customerAvailablePoints;
  if (valueSpan)
    valueSpan.textContent = formatPrice(
      customerAvailablePoints * POINTS_TO_KSH_RATIO,
    );

  // Show redemption section only if customer has enough points
  if (redemptionSection) {
    redemptionSection.style.display =
      customerAvailablePoints >= MIN_POINTS_REDEEM ? "block" : "none";
  }

  // Reset redemption state
  pointsRedeemed = 0;
  pointsUsed = 0;
  const checkbox = document.getElementById("use-points-checkbox");
  if (checkbox) checkbox.checked = false;

  const controls = document.getElementById("points-redeem-controls");
  if (controls) controls.style.display = "none";

  const pointsInput = document.getElementById("points-to-redeem-input");
  if (pointsInput) pointsInput.value = "";
}

// =============================================
// CASH DRAWER INTEGRATION
// =============================================

let cashDrawer = {
  type: "none",
  connected: false,
  device: null,
  port: null,
  writer: null,
};

let drawerSettings = {
  type: "none",
  comPort: "COM1",
  baudRate: 9600,
  ip: "",
  port: 80,
  apiEndpoint: "/open",
  autoOpen: true,
  openOnlyOnChange: false,
};

// Load drawer settings
function loadDrawerSettings() {
  const saved = localStorage.getItem("drawerSettings");
  if (saved) {
    try {
      const settings = JSON.parse(saved);
      drawerSettings = { ...drawerSettings, ...settings };

      // Update UI
      const drawerTypeSelect = document.getElementById("drawer-type");
      if (drawerTypeSelect) drawerTypeSelect.value = drawerSettings.type;

      document.getElementById("auto-open-drawer").checked =
        drawerSettings.autoOpen;
      document.getElementById("open-drawer-only-on-change").checked =
        drawerSettings.openOnlyOnChange;

      document.getElementById("drawer-com-port").value = drawerSettings.comPort;
      document.getElementById("drawer-baud-rate").value =
        drawerSettings.baudRate;
      document.getElementById("drawer-ip").value = drawerSettings.ip;
      document.getElementById("drawer-port").value = drawerSettings.port;
      document.getElementById("drawer-api-endpoint").value =
        drawerSettings.apiEndpoint;

      updateDrawerSettings();
    } catch (e) {
      console.error("Failed to load drawer settings:", e);
    }
  }
}

// Save drawer settings
function saveDrawerSettings() {
  drawerSettings.type = document.getElementById("drawer-type").value;
  drawerSettings.autoOpen = document.getElementById("auto-open-drawer").checked;
  drawerSettings.openOnlyOnChange = document.getElementById(
    "open-drawer-only-on-change",
  ).checked;
  drawerSettings.comPort = document.getElementById("drawer-com-port").value;
  drawerSettings.baudRate = parseInt(
    document.getElementById("drawer-baud-rate").value,
  );
  drawerSettings.ip = document.getElementById("drawer-ip").value;
  drawerSettings.port = parseInt(document.getElementById("drawer-port").value);
  drawerSettings.apiEndpoint = document.getElementById(
    "drawer-api-endpoint",
  ).value;

  localStorage.setItem("drawerSettings", JSON.stringify(drawerSettings));

  updateDrawerStatusDisplay();
  console.log("✅ Drawer settings saved");
}

// Update drawer settings UI based on type
function updateDrawerSettings() {
  const type = document.getElementById("drawer-type").value;

  document.getElementById("drawer-usb-settings").style.display =
    type === "usb" ? "block" : "none";
  document.getElementById("drawer-serial-settings").style.display =
    type === "serial" ? "block" : "none";
  document.getElementById("drawer-network-settings").style.display =
    type === "network" ? "block" : "none";
  document.getElementById("drawer-printer-settings").style.display =
    type === "printer" ? "block" : "none";

  if (type !== "usb") {
    updateDrawerStatusDisplay();
  }
}

// Update drawer status display in UI
function updateDrawerStatusDisplay() {
  const statusDiv = document.getElementById("usb-drawer-status");
  if (!statusDiv) return;

  if (cashDrawer.connected) {
    statusDiv.className = "drawer-status connected";
    statusDiv.innerHTML =
      '<i class="fas fa-circle"></i> Connected - Drawer ready';
    document.getElementById("connect-usb-drawer-btn").style.display = "none";
    document.getElementById("disconnect-usb-drawer-btn").style.display =
      "inline-block";
  } else {
    statusDiv.className = "drawer-status disconnected";
    statusDiv.innerHTML =
      '<i class="fas fa-circle"></i> Not connected - Click "Connect USB Drawer"';
    document.getElementById("connect-usb-drawer-btn").style.display =
      "inline-block";
    document.getElementById("disconnect-usb-drawer-btn").style.display = "none";
  }
}

// Connect USB Cash Drawer via WebUSB
async function connectUSBDrawer() {
  if (!("usb" in navigator)) {
    showNotification(
      "WebUSB not supported. Please use Chrome/Edge with HTTPS.",
      "error",
    );
    return false;
  }

  try {
    // Common cash drawer vendor IDs
    const DRAWER_VENDORS = [
      0x0416, // POSIFLEX
      0x0aa6, // Epson
      0x04b8, // Seiko
      0x067b, // Prolific
      0x0403, // FTDI
      0x10c4, // Silicon Labs
      0x1a86, // QinHeng
      0x0a5c, // Broadcom
      0x046d, // Logitech (some combo devices)
      0x0bda, // Realtek
    ];

    const device = await navigator.usb.requestDevice({
      filters: DRAWER_VENDORS.map((vid) => ({ vendorId: vid })),
    });

    await device.open();

    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    await device.claimInterface(0);

    cashDrawer.device = device;
    cashDrawer.connected = true;
    cashDrawer.type = "usb";

    updateDrawerStatusDisplay();

    // Save connection info
    localStorage.setItem("drawerConnected", "true");
    localStorage.setItem("drawerVendorId", device.vendorId);
    localStorage.setItem("drawerProductId", device.productId);

    showNotification("✅ Cash drawer connected successfully!", "success");

    // Test the drawer
    setTimeout(() => testCashDrawer(), 1000);

    return true;
  } catch (error) {
    console.error("Failed to connect cash drawer:", error);
    showNotification(
      "Failed to connect cash drawer: " + error.message,
      "error",
    );
    return false;
  }
}

// Disconnect USB Cash Drawer
async function disconnectUSBDrawer() {
  if (cashDrawer.device && cashDrawer.device.opened) {
    try {
      await cashDrawer.device.close();
    } catch (error) {
      console.error("Error disconnecting drawer:", error);
    }
  }

  cashDrawer.device = null;
  cashDrawer.connected = false;

  updateDrawerStatusDisplay();
  localStorage.setItem("drawerConnected", "false");

  showNotification("Cash drawer disconnected", "info");
}

// Open the cash drawer
async function openCashDrawer() {
  if (!drawerSettings.autoOpen) {
    console.log("Auto-open drawer disabled in settings");
    return false;
  }

  console.log("💰 Attempting to open cash drawer...");

  switch (drawerSettings.type) {
    case "usb":
      return await openUSBDrawer();
    case "serial":
      return await openSerialDrawer();
    case "network":
      return await openNetworkDrawer();
    case "printer":
      return await openDrawerViaPrinter();
    default:
      console.log("No cash drawer configured");
      return false;
  }
}

// Open USB drawer
async function openUSBDrawer() {
  if (!cashDrawer.connected || !cashDrawer.device) {
    // Try to reconnect
    await autoReconnectDrawer();
    if (!cashDrawer.connected) {
      console.warn("USB drawer not connected");
      return false;
    }
  }

  try {
    // Send drawer open command (typically 0x1B 0x70 0x00 0x19 0xFA)
    const openCommand = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);

    const result = await cashDrawer.device.transferOut(1, openCommand);

    if (result.status === "ok") {
      console.log("✅ Cash drawer opened successfully (USB)");
      return true;
    } else {
      throw new Error("Transfer failed");
    }
  } catch (error) {
    console.error("Failed to open USB drawer:", error);
    return false;
  }
}

// Open Serial/COM drawer
async function openSerialDrawer() {
  try {
    if (!("serial" in navigator)) {
      console.warn("Web Serial API not supported");
      return false;
    }

    // If not connected, try to connect
    if (!cashDrawer.port) {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: drawerSettings.baudRate });
      cashDrawer.port = port;
      cashDrawer.writer = port.writable.getWriter();
    }

    // Send drawer open command
    const openCommand = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);
    await cashDrawer.writer.write(openCommand);

    console.log("✅ Cash drawer opened successfully (Serial)");
    return true;
  } catch (error) {
    console.error("Failed to open serial drawer:", error);
    return false;
  }
}

// Open Network/Ethernet drawer
async function openNetworkDrawer() {
  if (!drawerSettings.ip) {
    console.warn("No IP address configured for network drawer");
    return false;
  }

  try {
    const url = `http://${drawerSettings.ip}:${drawerSettings.port}${drawerSettings.apiEndpoint}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "open" }),
    });

    if (response.ok) {
      console.log("✅ Cash drawer opened successfully (Network)");
      return true;
    } else {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch (error) {
    console.error("Failed to open network drawer:", error);

    // Fallback: try raw TCP socket (requires additional setup)
    return false;
  }
}

// Open drawer via printer (ESC/POS)
async function openDrawerViaPrinter() {
  try {
    // If we have a printer connection, send ESC/POS drawer kick command
    if (window.printerConnection) {
      // ESC/POS command for drawer kick (pin #2)
      const drawerCommand = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);
      await window.printerConnection.write(drawerCommand);
      console.log("✅ Cash drawer opened via printer");
      return true;
    }

    // Alternative: Print a dummy receipt with drawer open command
    const printWindow = window.open("", "_blank", "width=1,height=1");
    if (printWindow) {
      printWindow.document.write('<div style="font-family: monospace;">');
      printWindow.document.write(
        String.fromCharCode(0x1b) +
          "p" +
          String.fromCharCode(0x00) +
          String.fromCharCode(0x19) +
          String.fromCharCode(0xfa),
      );
      printWindow.document.write("</div>");
      printWindow.document.close();
      printWindow.print();
      setTimeout(() => printWindow.close(), 500);
      return true;
    }

    return false;
  } catch (error) {
    console.error("Failed to open drawer via printer:", error);
    return false;
  }
}

// Auto-reconnect drawer on page load
async function autoReconnectDrawer() {
  const wasConnected = localStorage.getItem("drawerConnected") === "true";
  const drawerType = drawerSettings.type;

  if (!wasConnected) return;

  if (drawerType === "usb" && "usb" in navigator) {
    try {
      const devices = await navigator.usb.getDevices();
      const savedVid = parseInt(localStorage.getItem("drawerVendorId"), 10);
      const savedPid = parseInt(localStorage.getItem("drawerProductId"), 10);

      const savedDevice = devices.find(
        (d) => d.vendorId === savedVid && d.productId === savedPid,
      );

      if (savedDevice) {
        await savedDevice.open();
        if (savedDevice.configuration === null) {
          await savedDevice.selectConfiguration(1);
        }
        await savedDevice.claimInterface(0);

        cashDrawer.device = savedDevice;
        cashDrawer.connected = true;
        cashDrawer.type = "usb";

        updateDrawerStatusDisplay();
        console.log("✅ Cash drawer auto-reconnected");
      }
    } catch (error) {
      console.error("Auto-reconnect failed:", error);
    }
  }
}

// Test cash drawer
async function testCashDrawer() {
  showNotification("Testing cash drawer...", "info");

  const success = await openCashDrawer();

  if (success) {
    showNotification("✅ Cash drawer opened successfully!", "success");
    addAuditLog(
      currentUser?.name,
      "DRAWER_TEST",
      "Cash drawer test successful",
    );
  } else {
    showNotification(
      "❌ Cash drawer test failed. Check connection and settings.",
      "error",
    );
    addAuditLog(currentUser?.name, "DRAWER_TEST", "Cash drawer test failed");
  }
}

// Trigger drawer open on cash payment (called from completePayment)
async function triggerCashDrawerOnPayment(order) {
  // Check if payment method is cash
  if (order.paymentMethod !== "cash") {
    console.log("Not a cash payment, skipping drawer open");
    return false;
  }

  // Check if auto-open is enabled
  if (!drawerSettings.autoOpen) {
    console.log("Auto-open drawer disabled in settings");
    return false;
  }

  // Check if we should only open on change
  if (drawerSettings.openOnlyOnChange) {
    const changeDue = order.change || 0;
    if (changeDue <= 0) {
      console.log(
        "Exact amount paid, no change due. Drawer not opened (settings: open only on change)",
      );
      return false;
    }
    console.log(`Change due: ${formatPrice(changeDue)} - opening drawer`);
  }

  // Open the drawer
  const success = await openCashDrawer();

  if (success) {
    addAuditLog(
      currentUser?.name,
      "DRAWER_OPEN",
      `Drawer opened for order #${order.id} - Cash payment ${formatPrice(order.total)}`,
    );
  } else {
    addAuditLog(
      currentUser?.name,
      "DRAWER_FAIL",
      `Failed to open drawer for order #${order.id}`,
    );
  }

  return success;
}

// Add drawer indicator to top bar
function addDrawerIndicator() {
  const topBarActions = document.querySelector(".top-bar-actions");
  if (!topBarActions) return;

  // Check if indicator already exists
  if (document.getElementById("drawer-indicator")) return;

  const drawerIndicator = document.createElement("div");
  drawerIndicator.id = "drawer-indicator";
  drawerIndicator.className = "cash-drawer-indicator";
  drawerIndicator.innerHTML = `
        <i class="fas fa-cash-register"></i>
        <span>Drawer: <span id="drawer-status-text">${drawerSettings.type !== "none" ? "Ready" : "Not Configured"}</span></span>
    `;

  if (drawerSettings.type !== "none") {
    drawerIndicator.classList.add("connected");
  }

  topBarActions.insertBefore(drawerIndicator, topBarActions.firstChild);
}

// Update drawer indicator
function updateDrawerIndicator() {
  const statusText = document.getElementById("drawer-status-text");
  const indicator = document.getElementById("drawer-indicator");

  if (!statusText) return;

  if (drawerSettings.type === "none") {
    statusText.textContent = "Not Configured";
    if (indicator) indicator.classList.remove("connected");
  } else if (drawerSettings.type === "usb" && !cashDrawer.connected) {
    statusText.textContent = "Disconnected";
    if (indicator) indicator.classList.remove("connected");
  } else {
    statusText.textContent = "Ready";
    if (indicator) indicator.classList.add("connected");
  }
}

// Override saveHardwareSettings to include drawer settings
const originalSaveHardwareSettingsForDrawer = window.saveHardwareSettings;
window.saveHardwareSettings = function () {
  if (originalSaveHardwareSettingsForDrawer) {
    originalSaveHardwareSettingsForDrawer();
  }
  saveDrawerSettings();
  updateDrawerIndicator();
  showNotification("Hardware and drawer settings saved", "success");
};

// Override openHardwareSettings to load drawer settings
const originalOpenHardwareSettingsForDrawer = window.openHardwareSettings;
window.openHardwareSettings = function () {
  if (originalOpenHardwareSettingsForDrawer) {
    originalOpenHardwareSettingsForDrawer();
  }
  loadDrawerSettings();
  updateDrawerSettings();
};

// Initialize drawer on page load
document.addEventListener("DOMContentLoaded", function () {
  loadDrawerSettings();
  setTimeout(autoReconnectDrawer, 2000);
  setTimeout(addDrawerIndicator, 1000);
});

// =============================================
// ENHANCED REPORT FUNCTIONS
// =============================================

// Generate report based on selected type
async function generateReport() {
  const type = document.getElementById("report-type")?.value || "sales";
  const startDate = document.getElementById("start-date")?.value;
  const endDate = document.getElementById("end-date")?.value;
  const groupBy = document.getElementById("group-by")?.value || "day";

  if (!startDate || !endDate) {
    showNotification("Please select date range", "warning");
    return;
  }

  showNotification(`Generating ${type} report...`, "info");

  try {
    let reportData;

    switch (type) {
      case "sales":
        reportData = await generateSalesReport(startDate, endDate, groupBy);
        break;
      case "inventory":
        reportData = await generateInventoryReport(startDate, endDate);
        break;
      case "customers":
        reportData = await generateCustomerReport(startDate, endDate);
        break;
      case "staff":
        reportData = await generateStaffReport(startDate, endDate);
        break;
      case "financial":
        reportData = await generateFinancialReport(startDate, endDate);
        break;
      default:
        reportData = await generateSalesReport(startDate, endDate, groupBy);
    }

    renderReport(type, reportData);
  } catch (error) {
    console.error("Error generating report:", error);
    showNotification("Error generating report", "error");
  }
}

// Generate Sales Report
async function generateSalesReport(startDate, endDate, groupBy) {
  const salesData = await getSalesData();

  const start = new Date(startDate);
  const end = new Date(endDate);
  end.setHours(23, 59, 59, 999);

  const filtered = salesData.filter((sale) => {
    if (!sale.timestamp) return false;
    const saleDate = new Date(sale.timestamp);
    return saleDate >= start && saleDate <= end;
  });

  const groupedData = groupSalesByPeriod(filtered, groupBy);

  const totalSales = filtered.reduce((sum, sale) => sum + (sale.total || 0), 0);
  const totalOrders = filtered.length;
  const avgOrderValue = totalOrders > 0 ? totalSales / totalOrders : 0;
  const categoryRevenue = calculateCategoryRevenue(filtered);
  const productRevenue = calculateProductRevenueFromMenu(filtered);

  return {
    type: "sales",
    summary: {
      total_sales: totalSales,
      total_orders: totalOrders,
      avg_order_value: avgOrderValue,
      unique_customers: new Set(
        filtered.map((s) => s.customer?.id).filter(Boolean),
      ).size,
    },
    grouped_data: groupedData,
    category_revenue: categoryRevenue,
    product_revenue: productRevenue,
    raw_data: filtered,
  };
}

// Generate Inventory Report
async function generateInventoryReport(startDate, endDate) {
  try {
    const response = await fetch(
      `/api/reports/inventory?start_date=${startDate}&end_date=${endDate}`,
      {
        credentials: "include",
      },
    );
    const data = await response.json();

    if (data.success) {
      return {
        type: "inventory",
        summary: data.report.summary,
        current_inventory: data.report.current_inventory,
        transactions: data.report.transactions,
      };
    }
    throw new Error(data.error);
  } catch (error) {
    console.error("Error fetching inventory report:", error);
    // Fallback to local calculation
    return generateInventoryReportLocal(startDate, endDate);
  }
}

// Generate Customer Report
async function generateCustomerReport(startDate, endDate) {
  try {
    const response = await fetch(
      `/api/reports/customers?start_date=${startDate}&end_date=${endDate}`,
      {
        credentials: "include",
      },
    );
    const data = await response.json();

    if (data.success) {
      return {
        type: "customers",
        summary: data.report.summary,
        customers: data.report.customers,
        period_purchases: data.report.period_purchases,
      };
    }
    throw new Error(data.error);
  } catch (error) {
    console.error("Error fetching customer report:", error);
    // Fallback to local calculation
    return generateCustomerReportLocal(startDate, endDate);
  }
}

// Generate Staff Report
async function generateStaffReport(startDate, endDate) {
  try {
    const response = await fetch(
      `/api/reports/staff?start_date=${startDate}&end_date=${endDate}`,
      {
        credentials: "include",
      },
    );
    const data = await response.json();

    if (data.success) {
      return {
        type: "staff",
        summary: data.report.summary,
        staff_performance: data.report.staff_performance,
        hourly_breakdown: data.report.hourly_breakdown,
      };
    }
    throw new Error(data.error);
  } catch (error) {
    console.error("Error fetching staff report:", error);
    return {
      type: "staff",
      summary: {
        total_staff: 0,
        total_orders: 0,
        total_sales: 0,
        total_tips: 0,
        avg_sales_per_staff: 0,
      },
      staff_performance: [],
      hourly_breakdown: [],
    };
  }
}

// Generate Financial Report
async function generateFinancialReport(startDate, endDate) {
  try {
    const response = await fetch(
      `/api/reports/financial?start_date=${startDate}&end_date=${endDate}`,
      {
        credentials: "include",
      },
    );
    const data = await response.json();

    if (data.success) {
      return {
        type: "financial",
        summary: data.report.summary,
        daily_breakdown: data.report.daily_breakdown,
        payment_breakdown: data.report.payment_breakdown,
      };
    }
    throw new Error(data.error);
  } catch (error) {
    console.error("Error fetching financial report:", error);
    return {
      type: "financial",
      summary: {
        total_revenue: 0,
        total_tips: 0,
        total_cogs: 0,
        gross_profit: 0,
        profit_margin: 0,
        total_orders: 0,
        avg_daily_revenue: 0,
      },
      daily_breakdown: [],
      payment_breakdown: [],
    };
  }
}

// Fallback local inventory report
function generateInventoryReportLocal(startDate, endDate) {
  const lowStock = inventoryItems.filter(
    (item) => item.stock > 0 && item.stock <= item.reorder,
  ).length;
  const outOfStock = inventoryItems.filter((item) => item.stock <= 0).length;
  const totalValue = calculateTotalInventoryValue();

  return {
    type: "inventory",
    summary: {
      total_value: totalValue,
      total_items: inventoryItems.length,
      low_stock_count: lowStock,
      out_of_stock_count: outOfStock,
      total_received: 0,
      total_sold: 0,
    },
    current_inventory: inventoryItems,
    transactions: inventoryTransactions.slice(0, 100),
  };
}

// Fallback local customer report
function generateCustomerReportLocal(startDate, endDate) {
  const goldCount = customers.filter(
    (c) => (c.loyaltyPoints || 0) >= 1000,
  ).length;
  const silverCount = customers.filter(
    (c) => (c.loyaltyPoints || 0) >= 500 && (c.loyaltyPoints || 0) < 1000,
  ).length;
  const bronzeCount = customers.filter(
    (c) => (c.loyaltyPoints || 0) < 500,
  ).length;
  const totalPoints = customers.reduce(
    (sum, c) => sum + (c.loyaltyPoints || 0),
    0,
  );
  const totalSpent = customers.reduce((sum, c) => sum + (c.totalSpent || 0), 0);

  return {
    type: "customers",
    summary: {
      total_customers: customers.length,
      gold_count: goldCount,
      silver_count: silverCount,
      bronze_count: bronzeCount,
      total_loyalty_points: totalPoints,
      total_customer_spent: totalSpent,
      avg_spent_per_customer: customers.length
        ? totalSpent / customers.length
        : 0,
    },
    customers: customers,
    period_purchases: [],
  };
}

// Main render function for all report types
function renderReport(type, reportData) {
  // Render summary stats
  renderReportStatsByType(type, reportData.summary);

  // Render charts based on report type
  if (type === "sales") {
    renderReportCharts(reportData.category_revenue, reportData.product_revenue);
  } else if (type === "inventory") {
    renderInventoryReportCharts(reportData);
  } else if (type === "customers") {
    renderCustomerReportCharts(reportData);
  } else if (type === "staff") {
    renderStaffReportCharts(reportData);
  } else if (type === "financial") {
    renderFinancialReportCharts(reportData);
  }

  // Render data table
  renderReportTableByType(type, reportData);
}

// Render stats based on report type
function renderReportStatsByType(type, summary) {
  const statsDiv = document.getElementById("report-stats");
  if (!statsDiv) return;

  let html = "";

  if (type === "sales") {
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">Total Sales</div>
        <div class="stat-value">${formatPrice(summary.total_sales)}</div>
        <div class="stat-trend">${summary.total_orders} orders</div>
      </div>
      <div class="stat-card-detailed success">
        <div class="stat-label">Total Orders</div>
        <div class="stat-value">${summary.total_orders}</div>
        <div class="stat-trend">${formatPrice(summary.avg_order_value)} avg</div>
      </div>
      <div class="stat-card-detailed warning">
        <div class="stat-label">Avg Order Value</div>
        <div class="stat-value">${formatPrice(summary.avg_order_value)}</div>
        <div class="stat-trend">per order</div>
      </div>
      <div class="stat-card-detailed info">
        <div class="stat-label">Unique Customers</div>
        <div class="stat-value">${summary.unique_customers || 0}</div>
        <div class="stat-trend">this period</div>
      </div>
    `;
  } else if (type === "inventory") {
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">Total Inventory Value</div>
        <div class="stat-value">${formatPrice(summary.total_value)}</div>
        <div class="stat-trend">${summary.total_items} items</div>
      </div>
      <div class="stat-card-detailed warning">
        <div class="stat-label">Low Stock Alert</div>
        <div class="stat-value">${summary.low_stock_count}</div>
        <div class="stat-trend">items low</div>
      </div>
      <div class="stat-card-detailed danger">
        <div class="stat-label">Out of Stock</div>
        <div class="stat-value">${summary.out_of_stock_count}</div>
        <div class="stat-trend">items</div>
      </div>
      <div class="stat-card-detailed success">
        <div class="stat-label">Stock Movement</div>
        <div class="stat-value"> ${summary.total_received} /  ${summary.total_sold}</div>
        <div class="stat-trend">received / sold</div>
      </div>
    `;
  } else if (type === "customers") {
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">Total Customers</div>
        <div class="stat-value">${summary.total_customers}</div>
        <div class="stat-trend"><i class="fas fa-users" style="color: #3498db; margin-right: 4px;"></i> registered</div>
      </div>
      <div class="stat-card-detailed gold">
        <div class="stat-label">Gold Tier</div>
        <div class="stat-value">${summary.gold_count}</div>
        <div class="stat-trend"><i class="fas fa-crown" style="color: #f1c40f; margin-right: 4px;"></i> 1000+ points</div>
      </div>
      <div class="stat-card-detailed silver">
        <div class="stat-label">Silver Tier</div>
        <div class="stat-value">${summary.silver_count}</div>
        <div class="stat-trend"><i class="fas fa-medal" style="color: #bdc3c7; margin-right: 4px;"></i> 500-999 points</div>
      </div>
        <div class="stat-card-detailed bronze">
        <div class="stat-label">Bronze Tier</div>
        <div class="stat-value">${summary.bronze_count}</div>
        <div class="stat-trend"><i class="fas fa-medal" style="color: #cd7f32; margin-right: 4px;"></i> 0-499 points</div>
      </div>
      <div class="stat-card-detailed">
        <div class="stat-label">Total Points Issued</div>
        <div class="stat-value">${summary.total_loyalty_points.toLocaleString()}</div>
        <div class="stat-trend"><i class="fas fa-star" style="color: #f39c12; margin-right: 4px;"></i> loyalty points</div>
      </div>
      <div class="stat-card-detailed">
        <div class="stat-label">Customer Lifetime Value</div>
        <div class="stat-value">${formatPrice(summary.avg_spent_per_customer)}</div>
        <div class="stat-trend"><i class="fas fa-chart-line" style="color: #27ae60; margin-right: 4px;"></i> average per customer</div>
      </div>
    `;
  } else if (type === "staff") {
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">Total Sales</div>
        <div class="stat-value">${formatPrice(summary.total_sales)}</div>
        <div class="stat-trend">all staff</div>
      </div>
      <div class="stat-card-detailed success">
        <div class="stat-label">Total Orders</div>
        <div class="stat-value">${summary.total_orders}</div>
        <div class="stat-trend">processed</div>
      </div>
      <div class="stat-card-detailed warning">
        <div class="stat-label">Total Tips</div>
        <div class="stat-value">${formatPrice(summary.total_tips)}</div>
        <div class="stat-trend">collected</div>
      </div>
      <div class="stat-card-detailed info">
        <div class="stat-label">Active Staff</div>
        <div class="stat-value">${summary.total_staff}</div>
        <div class="stat-trend">team members</div>
      </div>
    `;
  } else if (type === "financial") {
    const profitColor = summary.gross_profit >= 0 ? "success" : "danger";
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">Total Revenue</div>
        <div class="stat-value">${formatPrice(summary.total_revenue)}</div>
        <div class="stat-trend">${summary.total_orders} orders</div>
      </div>
      <div class="stat-card-detailed warning">
        <div class="stat-label">Cost of Goods Sold</div>
        <div class="stat-value">${formatPrice(summary.total_cogs)}</div>
        <div class="stat-trend">inventory cost</div>
      </div>
      <div class="stat-card-detailed ${profitColor}">
        <div class="stat-label">Gross Profit</div>
        <div class="stat-value">${formatPrice(summary.gross_profit)}</div>
        <div class="stat-trend">margin: ${summary.profit_margin}%</div>
      </div>
      <div class="stat-card-detailed info">
        <div class="stat-label">Total Tips</div>
        <div class="stat-value">${formatPrice(summary.total_tips)}</div>
        <div class="stat-trend">collected</div>
      </div>
    `;
  }

  statsDiv.innerHTML = html;
}

// Render Inventory Report Charts
function renderInventoryReportCharts(reportData) {
  const categoryCtx = document.getElementById("revenueChart")?.getContext("2d");
  const productsCtx = document
    .getElementById("productsChart")
    ?.getContext("2d");

  if (!categoryCtx && !productsCtx) {
    console.warn("Chart canvases not found");
    return;
  }

  if (categoryCtx) {
    // Destroy existing chart
    if (reportCharts?.revenue) {
      reportCharts.revenue.destroy();
    }

    // Stock status distribution
    const stockStatus = {
      "In Stock": 0,
      "Low Stock": 0,
      "Out of Stock": 0,
    };

    reportData.current_inventory?.forEach((item) => {
      const stock = parseFloat(item.stock) || 0;
      const reorder = parseFloat(item.reorder) || 0;

      if (stock <= 0) {
        stockStatus["Out of Stock"]++;
      } else if (stock <= reorder) {
        stockStatus["Low Stock"]++;
      } else {
        stockStatus["In Stock"]++;
      }
    });

    reportCharts.revenue = new Chart(categoryCtx, {
      type: "doughnut",
      data: {
        labels: Object.keys(stockStatus),
        datasets: [
          {
            data: Object.values(stockStatus),
            backgroundColor: ["#27ae60", "#f39c12", "#e74c3c"],
            borderWidth: 0,
            hoverOffset: 10,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: {
            display: true,
            text: "Stock Status Distribution",
            font: { size: 14, weight: "bold" },
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                const percentage =
                  total > 0 ? ((context.raw / total) * 100).toFixed(1) : 0;
                return `${context.label}: ${context.raw} items (${percentage}%)`;
              },
            },
          },
          legend: {
            position: "bottom",
            labels: { boxWidth: 12, padding: 15 },
          },
        },
      },
    });
  }

  if (productsCtx) {
    // Destroy existing chart
    if (reportCharts?.products) {
      reportCharts.products.destroy();
    }

    // Top inventory items by value
    const topValueItems = [...(reportData.current_inventory || [])]
      .sort((a, b) => {
        const valueA = (parseFloat(a.stock) || 0) * (parseFloat(a.cost) || 0);
        const valueB = (parseFloat(b.stock) || 0) * (parseFloat(b.cost) || 0);
        return valueB - valueA;
      })
      .slice(0, 5);

    reportCharts.products = new Chart(productsCtx, {
      type: "bar",
      data: {
        labels: topValueItems.map((i) =>
          i.name.length > 20 ? i.name.substring(0, 20) + "..." : i.name,
        ),
        datasets: [
          {
            label: "Inventory Value (KSh)",
            data: topValueItems.map(
              (i) => (parseFloat(i.stock) || 0) * (parseFloat(i.cost) || 0),
            ),
            backgroundColor: "#3498db",
            borderRadius: 6,
            barPercentage: 0.7,
            categoryPercentage: 0.8,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: {
            display: true,
            text: "Top Inventory Items by Value",
            font: { size: 14, weight: "bold" },
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                return `Value: ${formatPrice(context.raw)}`;
              },
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            title: {
              display: true,
              text: "Value (KSh)",
            },
            ticks: {
              callback: function (value) {
                return formatPrice(value);
              },
            },
          },
          x: {
            ticks: {
              autoSkip: false,
              maxRotation: 45,
              minRotation: 45,
            },
          },
        },
      },
    });
  }
}

// Render Customers Chart
function renderCustomerReportCharts(reportData) {
  const categoryCtx = document.getElementById("revenueChart")?.getContext("2d");
  const productsCtx = document
    .getElementById("productsChart")
    ?.getContext("2d");

  if (categoryCtx) {
    if (reportCharts?.revenue) reportCharts.revenue.destroy();

    const tierData = {
      Gold: reportData.summary?.gold_count || 0,
      Silver: reportData.summary?.silver_count || 0,
      Bronze: reportData.summary?.bronze_count || 0,
    };

    reportCharts.revenue = new Chart(categoryCtx, {
      type: "pie",
      data: {
        labels: Object.keys(tierData),
        datasets: [
          {
            data: Object.values(tierData),
            backgroundColor: ["#f1c40f", "#bdc3c7", "#cd7f32"],
            borderWidth: 0,
            hoverOffset: 10,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: {
            display: true,
            text: "Customer Tier Distribution",
            font: { size: 14, weight: "bold" },
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                const percentage =
                  total > 0 ? ((context.raw / total) * 100).toFixed(1) : 0;
                return `${context.label}: ${context.raw} customers (${percentage}%)`;
              },
            },
          },
        },
      },
    });
  }

  if (productsCtx) {
    if (reportCharts?.products) reportCharts.products.destroy();

    const topCustomers = [...(reportData.customers || [])]
      .sort((a, b) => (b.total_spent || 0) - (a.total_spent || 0))
      .slice(0, 5);

    reportCharts.products = new Chart(productsCtx, {
      type: "bar",
      data: {
        labels: topCustomers.map((c) =>
          c.name.length > 15 ? c.name.substring(0, 15) + "..." : c.name,
        ),
        datasets: [
          {
            label: "Total Spent",
            data: topCustomers.map((c) => c.total_spent || 0),
            backgroundColor: "#f39c12",
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: {
            display: true,
            text: "Top Customers by Spending",
            font: { size: 14, weight: "bold" },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: function (value) {
                return formatPrice(value);
              },
            },
          },
        },
      },
    });
  }
}

// Render Staff Report Charts
function renderStaffReportCharts(reportData) {
  const categoryCtx = document.getElementById("revenueChart")?.getContext("2d");
  const productsCtx = document
    .getElementById("productsChart")
    ?.getContext("2d");

  if (categoryCtx) {
    if (reportCharts?.revenue) reportCharts.revenue.destroy();

    const staffSales = reportData.staff_performance.map((s) => ({
      name: s.staff,
      sales: s.total_sales || 0,
    }));

    reportCharts.revenue = new Chart(categoryCtx, {
      type: "bar",
      data: {
        labels: staffSales.map((s) => s.name),
        datasets: [
          {
            label: "Sales (KSh)",
            data: staffSales.map((s) => s.sales),
            backgroundColor: "#3498db",
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { title: { display: true, text: "Staff Sales Performance" } },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => formatPrice(v) } },
        },
      },
    });
  }

  if (productsCtx) {
    if (reportCharts?.products) reportCharts.products.destroy();

    const staffOrders = reportData.staff_performance.map((s) => ({
      name: s.staff,
      orders: s.order_count || 0,
    }));

    reportCharts.products = new Chart(productsCtx, {
      type: "bar",
      data: {
        labels: staffOrders.map((s) => s.name),
        datasets: [
          {
            label: "Orders Processed",
            data: staffOrders.map((s) => s.orders),
            backgroundColor: "#27ae60",
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { title: { display: true, text: "Staff Order Volume" } },
      },
    });
  }
}

// Render Financial Report Charts
function renderFinancialReportCharts(reportData) {
  const categoryCtx = document.getElementById("revenueChart")?.getContext("2d");
  const productsCtx = document
    .getElementById("productsChart")
    ?.getContext("2d");

  if (categoryCtx) {
    if (reportCharts?.revenue) reportCharts.revenue.destroy();

    const paymentData = {};
    reportData.payment_breakdown.forEach((p) => {
      paymentData[p.payment_method] = p.total_amount || 0;
    });

    reportCharts.revenue = new Chart(categoryCtx, {
      type: "pie",
      data: {
        labels: Object.keys(paymentData),
        datasets: [
          {
            data: Object.values(paymentData),
            backgroundColor: ["#3498db", "#27ae60", "#f39c12", "#e74c3c"],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: { display: true, text: "Payment Method Distribution" },
        },
      },
    });
  }

  if (productsCtx) {
    if (reportCharts?.products) reportCharts.products.destroy();

    const dailyRevenue = reportData.daily_breakdown.map((d) => ({
      date: d.sale_date,
      revenue: d.total_revenue || 0,
    }));

    reportCharts.products = new Chart(productsCtx, {
      type: "line",
      data: {
        labels: dailyRevenue.map((d) => d.date),
        datasets: [
          {
            label: "Daily Revenue",
            data: dailyRevenue.map((d) => d.revenue),
            borderColor: "#e74c3c",
            backgroundColor: "rgba(231, 76, 60, 0.1)",
            tension: 0.4,
            fill: true,
            pointBackgroundColor: "#e74c3c",
            pointBorderColor: "#fff",
            pointBorderWidth: 2,
            pointRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { title: { display: true, text: "Daily Revenue Trend" } },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => formatPrice(v) } },
        },
      },
    });
  }
}

// Render table based on report type
function renderReportTableByType(type, reportData) {
  const tableBody = document.getElementById("report-table-body");
  const tableHeader = document.getElementById("report-table-header");

  if (!tableBody) return;

  if (type === "sales") {
    tableHeader.innerHTML = `
      <tr>
        <th>Date</th>
        <th>Order #</th>
        <th>Customer</th>
        <th class="text-center">Items</th>
        <th class="text-right">Total</th>
        <th>Payment</th>
      </tr>
    `;

    if (!reportData.raw_data || reportData.raw_data.length === 0) {
      tableBody.innerHTML =
        '<tr><td colspan="6" class="loading">No data to display</td></tr>';
      return;
    }

    let html = "";
    reportData.raw_data.slice(0, 50).forEach((sale) => {
      html += `
        <tr>
          <td>${escapeHtml(sale.date || new Date(sale.timestamp).toLocaleDateString())}</td>
          <td>#${sale.id || sale.order_id || "N/A"}</td>
          <td>${escapeHtml(sale.customer?.name || "Walk-in")}</td>
          <td class="text-center">${Array.isArray(sale.items) ? sale.items.length : 0}</td>
          <td class="text-right">${formatPrice(sale.total || 0)}</td>
          <td>${escapeHtml(sale.paymentMethod || "Cash")}</td>
        </tr>
      `;
    });
    tableBody.innerHTML = html;
  } else if (type === "inventory") {
    tableHeader.innerHTML = `
      <tr>
        <th>Item Name</th>
        <th class="text-right">Stock</th>
        <th>Unit</th>
        <th class="text-right">Cost/Unit</th>
        <th class="text-right">Total Value</th>
        <th>Status</th>
      </tr>
    `;

    if (
      !reportData.current_inventory ||
      reportData.current_inventory.length === 0
    ) {
      tableBody.innerHTML =
        '<tr><td colspan="6" class="loading">No inventory data</td></tr>';
      return;
    }

    let html = "";
    reportData.current_inventory.forEach((item) => {
      const statusClass =
        item.stock_status === "in_stock"
          ? "badge-success"
          : item.stock_status === "low_stock"
            ? "badge-warning"
            : "badge-danger";
      const statusText =
        item.stock_status === "in_stock"
          ? "In Stock"
          : item.stock_status === "low_stock"
            ? "Low Stock"
            : "Out of Stock";

      html += `
        <tr>
          <td><strong>${escapeHtml(item.name)}</strong></td>
          <td class="text-right">${item.stock}</td>
          <td>${escapeHtml(item.unit)}</td>
          <td class="text-right">${formatPrice(item.cost || 0)}</td>
          <td class="text-right">${formatPrice(item.total_value || 0)}</td>
          <td><span class="${statusClass}">${statusText}</span></td>
        </tr>
      `;
    });
    tableBody.innerHTML = html;
  } else if (type === "customers") {
    tableHeader.innerHTML = `
      <tr>
        <th>Customer Name</th>
        <th>Phone</th>
        <th>Tier</th>
        <th class="text-right">Points</th>
        <th class="text-right">Total Spent</th>
        <th class="text-center">Visits</th>
      </tr>
    `;

    if (!reportData.customers || reportData.customers.length === 0) {
      tableBody.innerHTML =
        '<tr><td colspan="6" class="loading">No customer data</td></tr>';
      return;
    }

    let html = "";
    reportData.customers.slice(0, 50).forEach((customer) => {
      const tierClass =
        customer.tier === "Gold"
          ? "gold"
          : customer.tier === "Silver"
            ? "silver"
            : "bronze";
      html += `
        <tr>
          <td><strong>${escapeHtml(customer.name)}</strong></td>
          <td>${escapeHtml(customer.phone || "-")}</td>
          <td><span class="tier-badge ${tierClass}">${customer.tier}</span></td>
          <td class="text-right">${(customer.loyalty_points || 0).toLocaleString()}</td>
          <td class="text-right">${formatPrice(customer.total_spent || 0)}</td>
          <td class="text-center">${customer.visit_count || 0}</td>
        </tr>
      `;
    });
    tableBody.innerHTML = html;
  } else if (type === "staff") {
    tableHeader.innerHTML = `
      <tr>
        <th>Staff Name</th>
        <th class="text-center">Orders</th>
        <th class="text-right">Total Sales</th>
        <th class="text-right">Avg Order</th>
        <th class="text-right">Tips</th>
        <th class="text-center">Unique Customers</th>
      </tr>
    `;

    if (
      !reportData.staff_performance ||
      reportData.staff_performance.length === 0
    ) {
      tableBody.innerHTML =
        '<tr><td colspan="6" class="loading">No staff data</td></tr>';
      return;
    }

    let html = "";
    reportData.staff_performance.forEach((staff) => {
      html += `
        <tr>
          <td><strong>${escapeHtml(staff.staff)}</strong></td>
          <td class="text-center">${staff.order_count || 0}</td>
          <td class="text-right">${formatPrice(staff.total_sales || 0)}</td>
          <td class="text-right">${formatPrice(staff.avg_order_value || 0)}</td>
          <td class="text-right">${formatPrice(staff.total_tips || 0)}</td>
          <td class="text-center">${staff.unique_customers || 0}</td>
        </tr>
      `;
    });
    tableBody.innerHTML = html;
  } else if (type === "financial") {
    tableHeader.innerHTML = `
      <tr>
        <th>Date</th>
        <th class="text-center">Orders</th>
        <th class="text-right">Revenue</th>
        <th class="text-right">Tips</th>
        <th class="text-right">Food Revenue</th>
      </tr>
    `;

    if (
      !reportData.daily_breakdown ||
      reportData.daily_breakdown.length === 0
    ) {
      tableBody.innerHTML =
        '<tr><td colspan="5" class="loading">No financial data</td></tr>';
      return;
    }

    let html = "";
    reportData.daily_breakdown.forEach((day) => {
      html += `
        <tr>
          <td>${escapeHtml(day.sale_date)}</td>
          <td class="text-center">${day.order_count || 0}</td>
          <td class="text-right">${formatPrice(day.total_revenue || 0)}</td>
          <td class="text-right">${formatPrice(day.total_tips || 0)}</td>
          <td class="text-right">${formatPrice(day.food_revenue || 0)}</td>
        </tr>
      `;
    });
    tableBody.innerHTML = html;
  }
}

// =============================================
// ENHANCED CLV AND CUSTOMER ANALYTICS
// =============================================

let clvTrendsChart = null;
let currentCLVAnalytics = null;

// Load CLV Analytics
async function loadCLVAnalytics() {
  const period = document.getElementById("clv-period-select")?.value || "all";

  showNotification("Loading customer analytics...", "info");

  try {
    const response = await fetch(`/api/customers/analytics?period=${period}`, {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success) {
      currentCLVAnalytics = data.analytics;
      updateCLVStatsDisplay(data.analytics.summary);
      renderCLVTrendsChart(data.analytics.monthly_trends);
      updateTierBreakdown(data.analytics.summary);
    } else {
      // Fallback to local calculation if API fails
      loadCLVAnalyticsLocal();
    }
  } catch (error) {
    console.error("Error loading CLV analytics:", error);
    loadCLVAnalyticsLocal();
  }
}

// Local fallback for CLV analytics
function loadCLVAnalyticsLocal() {
  console.log("📊 Loading CLV analytics from local data...");

  if (!customers || customers.length === 0) {
    console.log("No customers data available for CLV analytics");
    showNotification("No customer data available for analytics", "warning");
    return;
  }

  const totalCustomers = customers.length;
  const totalSpent = customers.reduce((sum, c) => sum + (c.totalSpent || 0), 0);
  const avgCLV = totalSpent / totalCustomers;

  // Calculate tier breakdown
  const goldCustomers = customers.filter((c) => (c.loyaltyPoints || 0) >= 1000);
  const silverCustomers = customers.filter(
    (c) => (c.loyaltyPoints || 0) >= 500 && (c.loyaltyPoints || 0) < 1000,
  );
  const bronzeCustomers = customers.filter((c) => (c.loyaltyPoints || 0) < 500);

  const goldAvgCLV =
    goldCustomers.reduce((sum, c) => sum + (c.totalSpent || 0), 0) /
    (goldCustomers.length || 1);
  const silverAvgCLV =
    silverCustomers.reduce((sum, c) => sum + (c.totalSpent || 0), 0) /
    (silverCustomers.length || 1);
  const bronzeAvgCLV =
    bronzeCustomers.reduce((sum, c) => sum + (c.totalSpent || 0), 0) /
    (bronzeCustomers.length || 1);

  // Calculate average order value
  const totalOrders = customers.reduce(
    (sum, c) => sum + (c.visitCount || 0),
    0,
  );
  const avgOrderValue = totalOrders > 0 ? totalSpent / totalOrders : 0;

  // Calculate purchase frequency (days between visits)
  let totalDaysBetween = 0;
  let frequencyCount = 0;

  customers.forEach((customer) => {
    if (customer.visitCount && customer.visitCount > 1 && customer.createdAt) {
      const memberDays = Math.max(
        1,
        Math.floor(
          (new Date() - new Date(customer.createdAt)) / (1000 * 60 * 60 * 24),
        ),
      );
      const frequency = memberDays / customer.visitCount;
      if (frequency > 0 && frequency < 365) {
        totalDaysBetween += frequency;
        frequencyCount++;
      }
    }
  });

  const avgFrequency =
    frequencyCount > 0 ? totalDaysBetween / frequencyCount : 0;

  // Calculate churn risk (customers inactive for >60 days)
  const now = new Date();
  let highRiskCount = 0;
  let mediumRiskCount = 0;

  customers.forEach((customer) => {
    if (customer.lastVisitDate) {
      const daysSinceLast = Math.floor(
        (now - new Date(customer.lastVisitDate)) / (1000 * 60 * 60 * 24),
      );
      if (daysSinceLast > 90) highRiskCount++;
      else if (daysSinceLast > 60) mediumRiskCount++;
    }
  });

  // Calculate CLV tier benchmarks
  const clvPercentiles = {
    top10: calculatePercentile(
      customers.map((c) => c.totalSpent || 0),
      90,
    ),
    top25: calculatePercentile(
      customers.map((c) => c.totalSpent || 0),
      75,
    ),
    median: calculatePercentile(
      customers.map((c) => c.totalSpent || 0),
      50,
    ),
  };

  // Build summary object
  const summary = {
    total_customers: totalCustomers,
    total_lifetime_value: totalSpent,
    avg_clv: avgCLV,
    profit_based_clv: avgCLV * 0.65, // Estimate 65% profit margin
    profit_margin: 65,
    predicted_clv: avgCLV * 1.1, // 10% growth prediction
    gold_clv: goldAvgCLV,
    silver_clv: silverAvgCLV,
    bronze_clv: bronzeAvgCLV,
    avg_order_value: avgOrderValue,
    avg_visit_frequency: avgFrequency,
    high_risk_customers: highRiskCount,
    medium_risk_customers: mediumRiskCount,
    clv_percentiles: clvPercentiles,
  };

  // Update UI with local data
  updateCLVStatsDisplay(summary);
  updateTierBreakdown(summary);

  // Update CLV insights section
  updateCLVInsights(
    summary,
    goldCustomers.length,
    silverCustomers.length,
    bronzeCustomers.length,
  );

  console.log("✅ CLV analytics loaded from local data:", summary);
  return summary;
}

// Helper function for percentile calculation
function calculatePercentile(values, percentile) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.ceil((percentile / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(index, sorted.length - 1))];
}

// Update CLV insights UI
function updateCLVInsights(summary, goldCount, silverCount, bronzeCount) {
  const insightsContainer = document.getElementById("clv-insights");
  if (!insightsContainer) return;

  const insights = [];

  // High-value customer insight
  if (summary.gold_clv > summary.avg_clv * 1.5) {
    insights.push(
      `💎 Gold tier customers spend ${((summary.gold_clv / summary.avg_clv - 1) * 100).toFixed(0)}% more than average`,
    );
  }

  // Churn risk insight
  if (summary.high_risk_customers > 0) {
    insights.push(
      `⚠️ ${summary.high_risk_customers} customers at high churn risk - consider re-engagement campaign`,
    );
  }

  // Growth opportunity
  if (bronzeCount > goldCount + silverCount) {
    insights.push(
      `📈 ${bronzeCount} bronze tier customers - upgrade potential of ${formatPrice((summary.gold_clv - summary.bronze_clv) * bronzeCount)}`,
    );
  }

  // Frequency insight
  if (summary.avg_visit_frequency > 0 && summary.avg_visit_frequency < 14) {
    insights.push(
      `🔥 Customers visit every ${Math.round(summary.avg_visit_frequency)} days on average`,
    );
  } else if (summary.avg_visit_frequency > 60) {
    insights.push(
      `📅 Low visit frequency (every ${Math.round(summary.avg_visit_frequency)} days) - consider loyalty program`,
    );
  }

  // CLV growth
  if (summary.predicted_clv > summary.avg_clv) {
    insights.push(
      `📊 Projected CLV growth: ${formatPrice(summary.predicted_clv - summary.avg_clv)} per customer`,
    );
  }

  insightsContainer.innerHTML = `
    <div style="display: flex; flex-direction: column; gap: 8px;">
      ${insights.map((insight) => `<div class="insight-item" style="padding: 8px; background: #f8f9fa; border-radius: 6px; border-left: 3px solid #3498db;">${insight}</div>`).join("")}
      ${insights.length === 0 ? '<div style="color: #95a5a6; text-align: center;">Add more customer data to see insights</div>' : ""}
    </div>
  `;
}

// Update CLV stats display
function updateCLVStatsDisplay(summary) {
  const avgClvEl = document.getElementById("avg-clv-value");
  const profitClvEl = document.getElementById("profit-clv-value");
  const predictedClvEl = document.getElementById("predicted-clv-value");
  const totalCustomersEl = document.getElementById("total-customers-value");
  const profitMarginEl = document.getElementById("profit-margin");
  const avgTrendEl = document.getElementById("avg-clv-trend");

  if (avgClvEl) avgClvEl.textContent = formatPrice(summary.avg_clv || 0);
  if (profitClvEl)
    profitClvEl.textContent = formatPrice(summary.profit_based_clv || 0);
  if (predictedClvEl)
    predictedClvEl.textContent = formatPrice(summary.predicted_clv || 0);
  if (totalCustomersEl)
    totalCustomersEl.textContent = summary.total_customers || 0;
  if (profitMarginEl)
    profitMarginEl.textContent = `margin: ${summary.profit_margin || 0}%`;

  // Add trend indicator
  if (avgTrendEl && summary.avg_clv && summary.predicted_clv) {
    const growth = (
      ((summary.predicted_clv - summary.avg_clv) / summary.avg_clv) *
      100
    ).toFixed(1);
    if (growth > 0) {
      avgTrendEl.innerHTML = `<span style="color: #27ae60;">↑ ${growth}% predicted growth</span>`;
    } else if (growth < 0) {
      avgTrendEl.innerHTML = `<span style="color: #e74c3c;">↓ ${Math.abs(growth)}% projected decline</span>`;
    } else {
      avgTrendEl.innerHTML = `per customer`;
    }
  }
}

// Update tier breakdown display
function updateTierBreakdown(summary) {
  const goldClvEl = document.getElementById("gold-clv");
  const silverClvEl = document.getElementById("silver-clv");
  const bronzeClvEl = document.getElementById("bronze-clv");
  const goldCountEl = document.getElementById("gold-count");
  const silverCountEl = document.getElementById("silver-count");
  const bronzeCountEl = document.getElementById("bronze-count");

  if (goldClvEl) goldClvEl.textContent = formatPrice(summary.gold_clv || 0);
  if (silverClvEl)
    silverClvEl.textContent = formatPrice(summary.silver_clv || 0);
  if (bronzeClvEl)
    bronzeClvEl.textContent = formatPrice(summary.bronze_clv || 0);

  // Calculate counts from customers array
  if (customers) {
    const goldCount = customers.filter(
      (c) => (c.loyaltyPoints || 0) >= 1000,
    ).length;
    const silverCount = customers.filter(
      (c) => (c.loyaltyPoints || 0) >= 500 && (c.loyaltyPoints || 0) < 1000,
    ).length;
    const bronzeCount = customers.filter(
      (c) => (c.loyaltyPoints || 0) < 500,
    ).length;

    if (goldCountEl) goldCountEl.textContent = `${goldCount} customers`;
    if (silverCountEl) silverCountEl.textContent = `${silverCount} customers`;
    if (bronzeCountEl) bronzeCountEl.textContent = `${bronzeCount} customers`;
  }
}

// Render CLV trends chart
function renderCLVTrendsChart(monthlyTrends) {
  const canvas = document.getElementById("clv-trends-chart");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  if (clvTrendsChart) {
    clvTrendsChart.destroy();
  }

  if (!monthlyTrends || monthlyTrends.length === 0) {
    // Generate sample data for demo
    monthlyTrends = generateSampleTrends();
  }

  const labels = monthlyTrends
    .map((t) => {
      const date = new Date(t.month);
      return date.toLocaleDateString("default", {
        month: "short",
        year: "numeric",
      });
    })
    .reverse();

  const revenueData = monthlyTrends
    .map((t) => t.monthly_revenue || 0)
    .reverse();
  const customerData = monthlyTrends
    .map((t) => t.unique_customers || 0)
    .reverse();
  const avgOrderData = monthlyTrends
    .map((t) => t.avg_order_value || 0)
    .reverse();

  clvTrendsChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Monthly Revenue",
          data: revenueData,
          borderColor: "#3498db",
          backgroundColor: "rgba(52, 152, 219, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: "y",
          pointBackgroundColor: "#3498db",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
        {
          label: "Unique Customers",
          data: customerData,
          borderColor: "#27ae60",
          backgroundColor: "rgba(39, 174, 96, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: "y1",
          pointBackgroundColor: "#27ae60",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
        {
          label: "Avg Order Value",
          data: avgOrderData,
          borderColor: "#f39c12",
          backgroundColor: "rgba(243, 156, 18, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: "y",
          pointBackgroundColor: "#f39c12",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
          borderDash: [5, 5],
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: function (context) {
              let label = context.dataset.label || "";
              let value = context.raw;
              if (context.dataset.label === "Monthly Revenue") {
                return `${label}: ${formatPrice(value)}`;
              }
              return `${label}: ${value.toLocaleString()}`;
            },
          },
        },
        legend: {
          position: "top",
          labels: { usePointStyle: true, boxWidth: 10 },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: "Revenue (KSh)", color: "#3498db" },
          ticks: { callback: (v) => formatPrice(v) },
        },
        y1: {
          beginAtZero: true,
          position: "right",
          title: { display: true, text: "Customer Count", color: "#27ae60" },
          grid: { drawOnChartArea: false },
        },
      },
    },
  });
}

// Generate sample trends for demo
function generateSampleTrends() {
  const trends = [];
  const today = new Date();

  for (let i = 11; i >= 0; i--) {
    const date = new Date(today);
    date.setMonth(date.getMonth() - i);

    trends.push({
      month: date.toISOString(),
      unique_customers: Math.floor(Math.random() * 50) + 20,
      monthly_revenue: Math.random() * 50000 + 20000,
      avg_order_value: Math.random() * 800 + 300,
      order_count: Math.floor(Math.random() * 100) + 30,
    });
  }

  return trends;
}

// Render customer CLV modal with data
function renderCustomerCLVModal(customer, historyData) {
  const container = document.getElementById("customer-clv-content");
  if (!container) return;

  const tier = getCustomerTier(customer.loyaltyPoints || 0);
  const tierClass =
    tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
  const avgOrderValue =
    customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

  // Generate CLV progression chart
  const clvHistory = historyData.clv_history || [];

  let chartHtml = "";
  if (clvHistory.length > 0) {
    chartHtml = `
            <div style="margin: 20px 0;">
                <h4>CLV Progression</h4>
                <div style="height: 250px;">
                    <canvas id="customer-clv-progression-chart"></canvas>
                </div>
            </div>
        `;
  }

  container.innerHTML = `
        <div class="customer-clv-header" style="text-align: center; margin-bottom: 20px;">
            <h3>${escapeHtml(customer.name)}</h3>
            <span class="tier-badge ${tierClass}" style="font-size: 16px; padding: 6px 16px;">${tier} Tier</span>
        </div>
        
        <div class="clv-stats-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 25px;">
            <div class="stat-card" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border-radius: 12px; padding: 15px; text-align: center;">
                <div class="stat-label" style="font-size: 12px; opacity: 0.9;">Customer Lifetime Value</div>
                <div class="stat-value" style="font-size: 32px; font-weight: bold;">${formatPrice(customer.totalSpent || 0)}</div>
                <div class="stat-trend" style="font-size: 11px;">total spent</div>
            </div>
            <div class="stat-card" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; border-radius: 12px; padding: 15px; text-align: center;">
                <div class="stat-label" style="font-size: 12px; opacity: 0.9;">Average Order Value</div>
                <div class="stat-value" style="font-size: 32px; font-weight: bold;">${formatPrice(avgOrderValue)}</div>
                <div class="stat-trend" style="font-size: 11px;">per visit</div>
            </div>
            <div class="stat-card" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%); color: white; border-radius: 12px; padding: 15px; text-align: center;">
                <div class="stat-label" style="font-size: 12px; opacity: 0.9;">Visit Count</div>
                <div class="stat-value" style="font-size: 32px; font-weight: bold;">${customer.visitCount || 0}</div>
                <div class="stat-trend" style="font-size: 11px;">total visits</div>
            </div>
            <div class="stat-card" style="background: linear-gradient(135deg, #fa709a 0%, #fee140 100%); color: white; border-radius: 12px; padding: 15px; text-align: center;">
                <div class="stat-label" style="font-size: 12px; opacity: 0.9;">Loyalty Points</div>
                <div class="stat-value" style="font-size: 32px; font-weight: bold;">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                <div class="stat-trend" style="font-size: 11px;">points earned</div>
            </div>
        </div>
        
        <div class="customer-info" style="background: #f8f9fa; border-radius: 12px; padding: 15px; margin-bottom: 20px;">
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 10px;">
                <div><strong><i class="fas fa-phone"></i> Phone:</strong> ${escapeHtml(customer.phone || "N/A")}</div>
                <div><strong><i class="fas fa-envelope"></i> Email:</strong> ${escapeHtml(customer.email || "N/A")}</div>
                <div><strong><i class="fas fa-calendar"></i> Member Since:</strong> ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</div>
                <div><strong><i class="fas fa-tag"></i> Customer ID:</strong> #${customer.id}</div>
            </div>
        </div>
        
        ${chartHtml}
        
        <div class="purchase-history" style="margin-top: 20px;">
            <h4>Purchase History</h4>
            <div style="overflow-x: auto; max-height: 300px;">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Amount</th>
                            <th>Running CLV</th>
                        </tr>
                    </thead>
                    <tbody id="customer-purchase-history">
                        ${renderPurchaseHistoryRows(historyData.purchases || [])}
                    </tbody>
                </table>
            </div>
        </div>
    `;

  document.getElementById("customer-clv-modal").style.display = "flex";

  // Render CLV progression chart if data exists
  if (clvHistory.length > 0) {
    setTimeout(() => {
      renderCustomerCLVProgressionChart(clvHistory);
    }, 100);
  }
}

// Render purchase history rows
function renderPurchaseHistoryRows(purchases) {
  if (!purchases || purchases.length === 0) {
    return '<tr class="empty-row"><td colspan="3" class="loading">No purchase history available</td></tr>';
  }

  let html = "";
  purchases.forEach((purchase) => {
    html += `
            <tr>
                <td>${new Date(purchase.purchase_date).toLocaleDateString()}</td>
                <td class="text-right">${formatPrice(purchase.amount)}</td>
                <td class="text-right">${formatPrice(purchase.running_total)}</td>
            </tr>
        `;
  });

  return html;
}

// Render customer CLV progression chart
function renderCustomerCLVProgressionChart(clvHistory) {
  const canvas = document.getElementById("customer-clv-progression-chart");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  // Destroy existing chart if any
  if (window.customerClvChart) {
    window.customerClvChart.destroy();
  }

  const labels = clvHistory.map((h) => new Date(h.date).toLocaleDateString());
  const data = clvHistory.map((h) => h.clv);

  window.customerClvChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Customer Lifetime Value",
          data: data,
          borderColor: "#3498db",
          backgroundColor: "rgba(52, 152, 219, 0.1)",
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#3498db",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 5,
          pointHoverRadius: 7,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        tooltip: {
          callbacks: {
            label: function (context) {
              return `CLV: ${formatPrice(context.raw)}`;
            },
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: "CLV (KSh)" },
          ticks: { callback: (v) => formatPrice(v) },
        },
      },
    },
  });
}

// Export CLV chart as image
function exportCLVChart() {
  const canvas = document.getElementById("clv-trends-chart");
  if (!canvas) {
    showNotification("No chart data available", "warning");
    return;
  }

  const link = document.createElement("a");
  link.download = `clv-trends-${new Date().toISOString().split("T")[0]}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();

  showNotification("Chart exported successfully", "success");
}

// Export customer data with CLV metrics
function exportCustomerData() {
  if (!customers || customers.length === 0) {
    showNotification("No customer data to export", "warning");
    return;
  }

  // Prepare CSV data
  const headers = [
    "Name",
    "Phone",
    "Email",
    "Loyalty Points",
    "Tier",
    "Total Spent (CLV)",
    "Avg Order Value",
    "Visit Count",
    "Member Since",
  ];
  const csvRows = [headers.join(",")];

  customers.forEach((customer) => {
    const tier = getCustomerTier(customer.loyaltyPoints || 0);
    const avgOrderValue =
      customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

    const row = [
      `"${customer.name || ""}"`,
      `"${customer.phone || ""}"`,
      `"${customer.email || ""}"`,
      customer.loyaltyPoints || 0,
      tier,
      customer.totalSpent || 0,
      avgOrderValue.toFixed(2),
      customer.visitCount || 0,
      new Date(customer.createdAt || customer.created_at).toLocaleDateString(),
    ];
    csvRows.push(row.join(","));
  });

  const csvString = csvRows.join("\n");
  const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `customer-clv-report-${new Date().toISOString().split("T")[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);

  showNotification("Customer data exported successfully", "success");
}

// Override editCustomer to ensure the customer edit modal is brought forward
const originalEditCustomer = window.editCustomer;
window.editCustomer = function (customerId) {
  if (originalEditCustomer) {
    originalEditCustomer(customerId);
  }

  const customerModal = document.getElementById("customer-modal");
  if (customerModal) {
    bringModalToFront(customerModal);
  }
};

// Initialize CLV analytics when customer management modal opens
const originalOpenCustomerManagement = window.openCustomerManagement;
window.openCustomerManagement = function () {
  if (originalOpenCustomerManagement) originalOpenCustomerManagement();
  setTimeout(() => {
    loadCLVAnalytics();
  }, 500);
};

// =============================================
// CUSTOMER LIFETIME VALUE (CLV) ANALYTICS
// =============================================

// Show Customer CLV Analytics Modal
async function showCustomerCLVDetails(customerId) {
  console.log("📊 Opening CLV analytics for customer:", customerId);

  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  // Show modal first with loading state
  const modal = document.getElementById("customer-clv-modal");
  if (modal) {
    modal.style.display = "flex";
  }

  const contentDiv = document.getElementById("customer-clv-content");
  if (contentDiv) {
    contentDiv.innerHTML = `
            <div style="text-align: center; padding: 40px;">
                <i class="fas fa-spinner fa-spin" style="font-size: 32px; color: #3498db;"></i>
                <p style="margin-top: 15px;">Loading customer analytics...</p>
            </div>
        `;
  }

  try {
    // Try to fetch from API first
    const response = await fetch(`/api/customers/${customerId}/clv-history`, {
      credentials: "include",
    });

    if (response.ok) {
      const data = await response.json();
      if (data.success) {
        renderCustomerCLVModalWithData(customer, data);
        return;
      }
    }
    throw new Error("API not available");
  } catch (error) {
    console.log("Using local data for CLV analytics:", error);
    // Fallback to local data
    renderCustomerCLVModalLocal(customer);
  }
}

// Render CLV Modal with Local Data (No API Required)
function renderCustomerCLVModalLocal(customer) {
  console.log("📊 Rendering CLV modal for:", customer.name);
  console.log("📊 Customer raw data:", customer);

  const contentDiv = document.getElementById("customer-clv-content");
  if (!contentDiv) return;

  const tier = getCustomerTier(customer.loyaltyPoints || 0);
  const tierClass =
    tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";

  // Ensure totalSpent is a proper number (not formatted with currency symbol)
  let totalSpent = customer.totalSpent;
  if (typeof totalSpent === "string") {
    // Remove currency symbols and commas
    const numericMatch = totalSpent.match(/[\d.]+/);
    if (numericMatch) {
      totalSpent = parseFloat(numericMatch[0]);
    } else {
      totalSpent = 0;
    }
  }
  totalSpent = parseFloat(totalSpent) || 0;

  const avgOrderValue =
    customer.visitCount > 0 ? totalSpent / customer.visitCount : 0;
  const pointsToNextTier =
    tier === "Gold"
      ? 0
      : tier === "Silver"
        ? 1000 - (customer.loyaltyPoints || 0)
        : 500 - (customer.loyaltyPoints || 0);
  const amountToNextTier = pointsToNextTier * 100;

  // Get purchase history from sales data - pass both name and ID
  const purchaseHistory = getCustomerPurchaseHistory(
    customer.name,
    customer.id,
  );

  console.log(`💰 Total spent for ${customer.name}: KSh ${totalSpent}`);
  console.log(`📊 Purchase history entries: ${purchaseHistory.length}`);
  console.log(
    `📊 Running CLV: ${purchaseHistory.map((p) => p.running_clv).join(", ")}`,
  );

  // Calculate CLV progression
  const clvProgression = calculateCLVProgression(purchaseHistory);

  // Generate insights
  const insights = generateCustomerInsights(
    customer,
    avgOrderValue,
    pointsToNextTier,
    amountToNextTier,
  );

  contentDiv.innerHTML = `
        <div class="customer-clv-header" style="text-align: center; margin-bottom: 25px;">
            <div class="customer-avatar" style="width: 70px; height: 70px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 15px;">
                <i class="fas fa-user" style="font-size: 32px; color: white;"></i>
            </div>
            <h2 style="margin: 0 0 5px 0;">${escapeHtml(customer.name)}</h2>
            <div>
                <span class="tier-badge ${tierClass}" style="font-size: 14px; padding: 6px 16px;">${tier} Tier</span>
            </div>
        </div>
        
        <!-- CLV Stats Grid -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 25px;">
            <div class="clv-stat-card" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                <div style="font-size: 12px; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-chart-line"></i> Customer Lifetime Value
                </div>
                <div style="font-size: 28px; font-weight: bold;">${formatPrice(totalSpent)}</div>
                <div style="font-size: 11px; margin-top: 5px;">total lifetime spend</div>
            </div>
            
            <div class="clv-stat-card" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                <div style="font-size: 12px; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-shopping-bag"></i> Average Order Value
                </div>
                <div style="font-size: 28px; font-weight: bold;">${formatPrice(avgOrderValue)}</div>
                <div style="font-size: 11px; margin-top: 5px;">per transaction</div>
            </div>
            
            <div class="clv-stat-card" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                <div style="font-size: 12px; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-calendar-check"></i> Total Visits
                </div>
                <div style="font-size: 28px; font-weight: bold;">${customer.visitCount || 0}</div>
                <div style="font-size: 11px; margin-top: 5px;">times visited</div>
            </div>
            
            <div class="clv-stat-card" style="background: linear-gradient(135deg, #fa709a 0%, #fee140 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                <div style="font-size: 12px; opacity: 0.9; margin-bottom: 8px;">
                    <i class="fas fa-star"></i> Loyalty Points
                </div>
                <div style="font-size: 28px; font-weight: bold;">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                <div style="font-size: 11px; margin-top: 5px;">points earned</div>
            </div>
        </div>
        
        <!-- Customer Info -->
        <div style="background: #f8f9fa; border-radius: 12px; padding: 20px; margin-bottom: 25px;">
            <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                <i class="fas fa-info-circle"></i> Customer Information
            </h4>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 12px;">
                <div><strong><i class="fas fa-phone"></i> Phone:</strong> ${escapeHtml(customer.phone || "Not provided")}</div>
                <div><strong><i class="fas fa-envelope"></i> Email:</strong> ${escapeHtml(customer.email || "Not provided")}</div>
                <div><strong><i class="fas fa-calendar"></i> Member Since:</strong> ${customer.createdAt ? new Date(customer.createdAt).toLocaleDateString() : "Unknown"}</div>
                <div><strong><i class="fas fa-tag"></i> Customer ID:</strong> #${customer.id}</div>
            </div>
        </div>
        
        <!-- CLV Progression Chart -->
        ${
          clvProgression && clvProgression.length > 0
            ? `
        <div style="background: white; border-radius: 12px; padding: 20px; margin-bottom: 25px; border: 1px solid #e9ecef;">
            <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                <i class="fas fa-chart-line"></i> CLV Progression Over Time
            </h4>
            <div style="height: 300px;">
                <canvas id="clv-progression-chart"></canvas>
            </div>
        </div>
        `
            : ""
        }
        
        <!-- Purchase History -->
        <div style="background: white; border-radius: 12px; padding: 20px; margin-bottom: 25px; border: 1px solid #e9ecef;">
            <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                <i class="fas fa-history"></i> Purchase History
            </h4>
            <div style="overflow-x: auto; max-height: 300px;">
                <table style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background: #f8f9fa;">
                            <th style="padding: 10px; text-align: left;">Date</th>
                            <th style="padding: 10px; text-align: right;">Amount</th>
                            <th style="padding: 10px; text-align: right;">Running CLV</th>
                        </table>
                    </thead>
                    <tbody id="purchase-history-body">
                        ${renderPurchaseHistoryRows(purchaseHistory)}
                    </tbody>
                </table>
            </div>
        </div>
        
        <!-- CLV Insights -->
        <div style="background: #e8f5e9; border-radius: 12px; padding: 20px; border-left: 4px solid #27ae60;">
            <h4 style="margin: 0 0 10px 0; color: #2c3e50;">
                <i class="fas fa-lightbulb"></i> CLV Insights & Recommendations
            </h4>
            <ul style="margin: 0; padding-left: 20px;">
                ${insights.map((insight) => `<li style="margin-bottom: 8px;">${insight}</li>`).join("")}
            </ul>
        </div>
    `;

  // Render the chart after DOM is updated
  if (clvProgression && clvProgression.length > 0) {
    setTimeout(() => {
      renderCLVProgressionChart(clvProgression);
    }, 200);
  }
}

// Get customer purchase history from sales data
function getCustomerPurchaseHistory(customerName, customerId) {
  const salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");

  console.log("🔍 Searching for purchase history:", {
    customerName,
    customerId,
  });
  console.log("📊 Total sales records:", salesData.length);

  // Log sample to debug
  if (salesData.length > 0) {
    console.log("📋 Sample sale record:", salesData[0]);
  }

  // Filter by BOTH name and ID to be safe
  const customerSales = salesData.filter((sale) => {
    // Check by customer_name
    if (sale.customer_name && sale.customer_name === customerName) {
      return true;
    }
    // Check by customer object name
    if (sale.customer && sale.customer.name === customerName) {
      return true;
    }
    // Check by customer_id
    if (sale.customer_id && sale.customer_id === customerId) {
      return true;
    }
    // Check by customer object id
    if (sale.customer && sale.customer.id === customerId) {
      return true;
    }
    return false;
  });

  console.log(`✅ Found ${customerSales.length} purchases for ${customerName}`);

  // Sort by date
  customerSales.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  let runningTotal = 0;
  const history = [];

  customerSales.forEach((sale) => {
    // Get amount - ensure it's a number, not a formatted string
    let amount = sale.total;

    // If amount is a string (e.g., "KSh 638.00"), parse it
    if (typeof amount === "string") {
      // Remove currency symbols and commas
      const numericMatch = amount.match(/[\d.]+/);
      if (numericMatch) {
        amount = parseFloat(numericMatch[0]);
      } else {
        amount = 0;
      }
    }

    // Convert to number
    amount = parseFloat(amount) || 0;
    runningTotal += amount;

    history.push({
      date: sale.timestamp || sale.date,
      amount: amount,
      running_clv: runningTotal,
    });
  });

  console.log(
    `CLV progression: ${history.map((h) => h.running_clv).join(" → ")}`,
  );

  return history;
}

// Calculate CLV progression for chart
function calculateCLVProgression(purchaseHistory) {
  if (!purchaseHistory || purchaseHistory.length === 0) {
    // Generate sample data for demo
    return generateSampleCLVData();
  }

  return purchaseHistory.map((p) => ({
    date: p.date,
    clv: p.running_clv,
  }));
}

// Generate sample CLV data for demo (when no purchases exist)
function generateSampleCLVData() {
  const data = [];
  const today = new Date();
  let clv = 0;

  for (let i = 5; i >= 0; i--) {
    const date = new Date(today);
    date.setMonth(date.getMonth() - i);
    clv += Math.random() * 500 + 100;
    data.push({
      date: date.toISOString(),
      clv: clv,
    });
  }

  return data;
}

// Render CLV progression chart
function renderCLVProgressionChart(clvProgression) {
  const canvas = document.getElementById("clv-progression-chart");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  // Destroy existing chart if any
  if (window.clvChart) {
    window.clvChart.destroy();
  }

  if (!clvProgression || clvProgression.length === 0) {
    clvProgression = generateSampleCLVData();
  }

  const labels = clvProgression.map((p) => {
    const date = new Date(p.date);
    return date.toLocaleDateString("default", {
      month: "short",
      day: "numeric",
    });
  });

  const data = clvProgression.map((p) => p.clv);

  window.clvChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Customer Lifetime Value (KSh)",
          data: data,
          borderColor: "#3498db",
          backgroundColor: "rgba(52, 152, 219, 0.1)",
          borderWidth: 3,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#3498db",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 5,
          pointHoverRadius: 7,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        tooltip: {
          callbacks: {
            label: function (context) {
              return `CLV: ${formatPrice(context.raw)}`;
            },
          },
        },
        legend: {
          position: "top",
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: "Customer Lifetime Value (KSh)",
          },
          ticks: {
            callback: function (value) {
              return formatPrice(value);
            },
          },
        },
        x: {
          title: {
            display: true,
            text: "Purchase Date",
          },
        },
      },
    },
  });
}

// Generate customer insights
function generateCustomerInsights(
  customer,
  avgOrderValue,
  pointsToNextTier,
  amountToNextTier,
) {
  const insights = [];

  // Tier progression insight
  if (pointsToNextTier > 0) {
    insights.push(
      `<i class="fas fa-money-bill-wave" style="color: #27ae60; margin-right: 5px;"></i> Spend ${formatPrice(amountToNextTier)} more to reach ${pointsToNextTier <= 500 ? "Silver" : "Gold"} tier and unlock higher discounts!`,
    );
  } else {
    insights.push(
      `<i class="fas fa-trophy" style="color: #f1c40f; margin-right: 5px;"></i> Congratulations! You've reached Gold tier with maximum 10% discount on all orders!`,
    );
  }

  // Points insight
  const pointsToNextReward = 100 - (customer.loyaltyPoints % 100);
  if (pointsToNextReward < 100 && pointsToNextReward > 0) {
    insights.push(
      `<i class="fas fa-star"></i> Earn ${pointsToNextReward} more points to redeem ${formatPrice(pointsToNextReward * 0.5)} off your next order!`,
    );
  }

  // Frequency insight
  if (customer.visitCount > 0) {
    const avgDaysBetween =
      30 /
      (customer.visitCount /
        ((new Date() - new Date(customer.createdAt)) /
          (1000 * 60 * 60 * 24 * 30)));
    if (avgDaysBetween < 14) {
      insights.push(
        `🔥 You're a frequent customer! Visit us ${Math.round(30 / avgDaysBetween)}x per month.`,
      );
    } else if (avgDaysBetween > 60) {
      insights.push(
        `📅 We miss you! It's been a while since your last visit. Come back for a special treat!`,
      );
    }
  }

  // Average order value insight
  if (avgOrderValue > 1000) {
    insights.push(
      `💎 You're a high-value customer with average orders over ${formatPrice(1000)}!`,
    );
  } else if (avgOrderValue < 200 && customer.visitCount > 3) {
    insights.push(
      `🍽️ Consider trying our premium items to earn points faster!`,
    );
  }

  return insights;
}

// Render purchase history rows
function renderPurchaseHistoryRows(purchaseHistory) {
  if (!purchaseHistory || purchaseHistory.length === 0) {
    return `
            <tr class="empty-row">
                <td colspan="3" style="text-align: center; padding: 30px; color: #95a5a6;">
                    <span>No purchase history available</span>
                </td>
            </tr>
        `;
  }

  let html = "";
  purchaseHistory.forEach((purchase) => {
    // Ensure amount is a number
    let amount = purchase.amount;
    if (typeof amount === "string") {
      const numericMatch = amount.match(/[\d.]+/);
      amount = numericMatch ? parseFloat(numericMatch[0]) : 0;
    }
    amount = parseFloat(amount) || 0;

    let runningClv = purchase.running_clv;
    if (typeof runningClv === "string") {
      const numericMatch = runningClv.match(/[\d.]+/);
      runningClv = numericMatch ? parseFloat(numericMatch[0]) : 0;
    }
    runningClv = parseFloat(runningClv) || 0;

    const date = purchase.date ? new Date(purchase.date) : new Date();

    html += `
            <tr>
                <td style="padding: 8px 10px;">${date.toLocaleDateString()} ${date.toLocaleTimeString()}</td>
                <td style="padding: 8px 10px; text-align: right;">${formatPrice(amount)}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: bold;">${formatPrice(runningClv)}</td>
            </tr>
        `;
  });

  return html;
}

// Close CLV modal
function closeCustomerCLVModal() {
  const modal = document.getElementById("customer-clv-modal");
  if (modal) {
    modal.style.display = "none";
  }
}

// Print CLV report
function printCustomerCLVReport() {
  const content = document.getElementById("customer-clv-content");
  if (!content) return;

  const printWindow = window.open("", "_blank", "width=800,height=600");
  if (!printWindow) {
    showNotification("Please allow pop-ups for this site", "warning");
    return;
  }

  printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Customer Lifetime Value Report</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 40px; }
                h1 { color: #2c3e50; border-bottom: 2px solid #3498db; padding-bottom: 10px; }
                .stats-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 15px; margin: 20px 0; }
                .stat-card { background: #f8f9fa; padding: 15px; border-radius: 8px; text-align: center; }
                .stat-value { font-size: 24px; font-weight: bold; color: #2c3e50; }
                table { width: 100%; border-collapse: collapse; margin: 20px 0; }
                th, td { padding: 10px; border: 1px solid #ddd; text-align: left; }
                th { background: #34495e; color: white; }
                .text-right { text-align: right; }
                .footer { margin-top: 40px; text-align: center; color: #7f8c8d; font-size: 12px; }
                @media print {
                    body { margin: 20px; }
                    button { display: none; }
                }
            </style>
        </head>
        <body>
            <h1>Customer Lifetime Value Report</h1>
            <div class="stats-grid">
                ${document.querySelector(".clv-stats-grid")?.innerHTML || ""}
            </div>
            <div class="customer-info">
                ${document.querySelector(".customer-info")?.innerHTML || ""}
            </div>
            <div class="purchase-history">
                ${document.querySelector(".purchase-history")?.innerHTML || ""}
            </div>
            <div class="footer">
                Generated on: ${new Date().toLocaleString()}
                <br>
                ${document.querySelector(".restaurant-name")?.textContent || "Restaurant POS"}
            </div>
        </body>
        </html>
    `);
  printWindow.document.close();
  printWindow.print();
}

// Render CLV modal with API data (if available)
function renderCustomerCLVModalWithData(customer, apiData) {
  // Similar to renderCustomerCLVModalLocal but using API data
  renderCustomerCLVModalLocal(customer);
}

// Helper function to get customer tier
function getCustomerTier(points) {
  if (points >= 1000) return "Gold";
  if (points >= 500) return "Silver";
  return "Bronze";
}

// =============================================
// PRECISION HELPERS FOR INVENTORY CALCULATIONS
// =============================================

function roundToPrecision(value, decimals = 2) {
  if (value === null || value === undefined) return 0;
  let num = typeof value === "number" ? value : parseFloat(value);
  if (isNaN(num)) return 0;
  return Math.round(num * Math.pow(10, decimals)) / Math.pow(10, decimals);
}

function formatStock(stock, unit) {
  let rounded = roundToPrecision(stock, 3);
  // For display, show appropriate decimals based on unit
  if (unit === "kg" || unit === "liter" || unit === "g" || unit === "ml") {
    return rounded.toFixed(2);
  }
  return Math.round(rounded).toString();
}

function formatPriceWithPrecision(priceInKES) {
  // Ensure price is a number with proper rounding
  let numericPrice = parseFloat(priceInKES);
  if (isNaN(numericPrice)) numericPrice = 0;

  const convertedValue = numericPrice * exchangeRate;
  return `${currencySymbol} ${convertedValue.toFixed(2)}`;
}

// Override the existing formatPrice to use precision
const originalFormatPrice = window.formatPrice;
window.formatPrice = function (priceInKES) {
  return formatPriceWithPrecision(priceInKES);
};

// =============================================
// ENHANCED PERMISSION SYSTEM
// =============================================

// Permission store for current user
let currentUserPermissions = {};
let currentUserRole = null;

// Initialize permissions after login
function initPermissions(user) {
  currentUserRole = user.role;
  currentUserPermissions = user.permissions_granular || {};

  // Apply UI permissions
  applyGranularPermissions();
}

// Check if user has a specific permission
function hasPermission(permissionString) {
  if (currentUserRole === "admin") return true;
  return currentUserPermissions[permissionString] === true;
}

// Check if user has any of the listed permissions
function hasAnyPermission(...permissions) {
  if (currentUserRole === "admin") return true;
  return permissions.some((perm) => currentUserPermissions[perm] === true);
}

// Check if user has all listed permissions
function hasAllPermissions(...permissions) {
  if (currentUserRole === "admin") return true;
  return permissions.every((perm) => currentUserPermissions[perm] === true);
}

// Apply granular permissions to UI elements
function applyGranularPermissions() {
  // Hide/show elements based on permissions
  const permissionElements = document.querySelectorAll("[data-permission]");

  permissionElements.forEach((el) => {
    const requiredPerm = el.getAttribute("data-permission");
    const requiredAny = el.getAttribute("data-permission-any");
    const requiredAll = el.getAttribute("data-permission-all");

    let hasAccess = false;

    if (requiredPerm) {
      hasAccess = hasPermission(requiredPerm);
    } else if (requiredAny) {
      const perms = requiredAny.split(",");
      hasAccess = hasAnyPermission(...perms);
    } else if (requiredAll) {
      const perms = requiredAll.split(",");
      hasAccess = hasAllPermissions(...perms);
    }

    if (!hasAccess) {
      el.style.display = "none";
      el.setAttribute("aria-hidden", "true");
    } else {
      el.style.display = "";
      el.setAttribute("aria-hidden", "false");
    }
  });

  // Apply to buttons with permission attributes
  const permissionButtons = document.querySelectorAll("[data-permission-btn]");
  permissionButtons.forEach((btn) => {
    const requiredPerm = btn.getAttribute("data-permission-btn");
    if (!hasPermission(requiredPerm)) {
      btn.disabled = true;
      btn.title = "You don't have permission for this action";
    }
  });

  console.log("✅ Granular permissions applied");
}

// Update POS UI based on permissions
function updatePOSPermissions() {
  // Discount button visibility
  const discountBtn = document.querySelector("#apply-discount-btn");
  if (discountBtn && !hasPermission("pos.apply_discount")) {
    discountBtn.style.display = "none";
  }

  // Void transaction button
  const voidBtn = document.querySelector("#void-transaction-btn");
  if (voidBtn && !hasPermission("pos.void_transaction")) {
    voidBtn.style.display = "none";
  }

  // Customer management in POS
  const addCustomerBtn = document.querySelector("#add-customer-pos-btn");
  if (addCustomerBtn && !hasPermission("customers.create")) {
    addCustomerBtn.style.display = "none";
  }

  // Edit customer in POS
  const editCustomerBtn = document.querySelector("#edit-customer-pos-btn");
  if (editCustomerBtn && !hasPermission("customers.edit")) {
    editCustomerBtn.style.display = "none";
  }
}

// Update Kitchen UI based on permissions
function updateKitchenPermissions() {
  // Status update buttons
  const startPreparingBtns = document.querySelectorAll(".start-preparing-btn");
  if (!hasPermission("kitchen.update_status")) {
    startPreparingBtns.forEach((btn) => (btn.disabled = true));
  }

  // Add notes button
  const addNotesBtn = document.querySelector("#add-notes-btn");
  if (addNotesBtn && !hasPermission("kitchen.add_notes")) {
    addNotesBtn.style.display = "none";
  }
}

// Update Inventory UI based on permissions
function updateInventoryPermissions() {
  // Add item button
  const addItemBtn = document.querySelector("#add-item-btn");
  if (addItemBtn && !hasPermission("inventory.add")) {
    addItemBtn.style.display = "none";
  }

  // Edit buttons
  const editBtns = document.querySelectorAll(".edit-inventory-btn");
  if (!hasPermission("inventory.edit")) {
    editBtns.forEach((btn) => (btn.style.display = "none"));
  }

  // Delete buttons
  const deleteBtns = document.querySelectorAll(".delete-inventory-btn");
  if (!hasPermission("inventory.delete")) {
    deleteBtns.forEach((btn) => (btn.style.display = "none"));
  }

  // Receive stock button
  const receiveBtn = document.querySelector("#receive-stock-btn");
  if (receiveBtn && !hasPermission("inventory.receive")) {
    receiveBtn.style.display = "none";
  }

  // Adjust stock button
  const adjustBtn = document.querySelector("#adjust-stock-btn");
  if (adjustBtn && !hasPermission("inventory.adjust")) {
    adjustBtn.style.display = "none";
  }
}

// Update Reports UI based on permissions
function updateReportsPermissions() {
  // Different report tabs
  const salesReportTab = document.querySelector("#sales-report-tab");
  if (salesReportTab && !hasPermission("reports.view_sales")) {
    salesReportTab.style.display = "none";
  }

  const inventoryReportTab = document.querySelector("#inventory-report-tab");
  if (inventoryReportTab && !hasPermission("reports.view_inventory")) {
    inventoryReportTab.style.display = "none";
  }

  const customerReportTab = document.querySelector("#customer-report-tab");
  if (customerReportTab && !hasPermission("reports.view_customers")) {
    customerReportTab.style.display = "none";
  }

  const staffReportTab = document.querySelector("#staff-report-tab");
  if (staffReportTab && !hasPermission("reports.view_staff")) {
    staffReportTab.style.display = "none";
  }

  const financialReportTab = document.querySelector("#financial-report-tab");
  if (financialReportTab && !hasPermission("reports.view_financial")) {
    financialReportTab.style.display = "none";
  }

  // Export buttons
  const exportBtns = document.querySelectorAll(".export-report-btn");
  if (!hasPermission("reports.export")) {
    exportBtns.forEach((btn) => (btn.style.display = "none"));
  }
}

// Override login function to include granular permissions
const originalLoginGranular = window.login;
window.login = async function () {
  await originalLoginGranular();

  if (currentUser) {
    // Load granular permissions
    try {
      const response = await fetch("/api/auth/permissions", {
        credentials: "include",
      });
      const data = await response.json();
      if (data.success) {
        currentUser.permissions_granular = data.permissions;
        currentUser.role_template = data.role_template;
        initPermissions(currentUser);
      }
    } catch (error) {
      console.error("Failed to load granular permissions:", error);
    }
  }
};

// =============================================
// GRANULAR PERMISSIONS MANAGEMENT
// =============================================

// Global variable to store current editing user ID
let currentEditingPermissionsUserId = null;

// Open granular permissions modal
async function editGranularPermissions(userId) {
  // Check if user has permission to assign permissions
  if (
    !hasPermission("users.assign_permissions") &&
    currentUser?.role !== "admin"
  ) {
    showNotification(
      "You do not have permission to edit user permissions",
      "error",
    );
    return;
  }

  // Store the user ID for later use
  currentEditingPermissionsUserId = userId;

  try {
    // Show loading indicator
    showNotification("Loading permissions...", "info");

    // Fetch current permissions from API
    const response = await fetch(`/api/users/${userId}/permissions`, {
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || "Failed to load permissions");
    }

    // Get user info
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new Error("User not found");
    }

    // Open the permissions modal
    openGranularPermissionsModal(user, data.permissions || {});
  } catch (error) {
    console.error("Error loading permissions:", error);
    showNotification("Error loading permissions: " + error.message, "error");
  }
}

// Open the granular permissions modal UI
function openGranularPermissionsModal(user, currentPermissions) {
  // Remove existing modal if present
  const existingModal = document.getElementById("granular-permission-modal");
  if (existingModal) {
    existingModal.remove();
  }

  // Define permission categories with human-readable labels
  const permissionCategories = {
    pos: {
      name: "Point of Sale",
      icon: "fa-cash-register",
      permissions: {
        "pos.view_menu": "View menu items",
        "pos.add_to_cart": "Add items to cart",
        "pos.process_payment": "Process payments",
        "pos.void_transaction": "Void transactions",
        "pos.apply_discount": "Apply discounts",
        "pos.manage_customers": "Manage customers in POS",
        "pos.view_orders": "View order history",
        "pos.print_receipt": "Print receipts",
      },
    },
    kitchen: {
      name: "Kitchen Display",
      icon: "fa-kitchen-set",
      permissions: {
        "kitchen.view_orders": "View kitchen orders",
        "kitchen.update_status": "Update order status",
        "kitchen.print_tickets": "Print kitchen tickets",
        "kitchen.add_notes": "Add order notes",
      },
    },
    inventory: {
      name: "Inventory Management",
      icon: "fa-boxes",
      permissions: {
        "inventory.view": "View inventory",
        "inventory.add": "Add inventory items",
        "inventory.edit": "Edit inventory items",
        "inventory.delete": "Delete inventory items",
        "inventory.receive": "Receive stock",
        "inventory.adjust": "Adjust stock levels",
        "inventory.view_transactions": "View inventory transactions",
        "inventory.export": "Export inventory data",
        "inventory.set_reorder": "Set reorder levels",
      },
    },
    reports: {
      name: "Reports",
      icon: "fa-chart-line",
      permissions: {
        "reports.view_sales": "View sales reports",
        "reports.view_inventory": "View inventory reports",
        "reports.view_customers": "View customer reports",
        "reports.view_staff": "View staff performance",
        "reports.view_financial": "View financial reports",
        "reports.export": "Export reports",
        "reports.print": "Print reports",
        "reports.view_clv": "View CLV analytics",
      },
    },
    settings: {
      name: "System Settings",
      icon: "fa-cog",
      permissions: {
        "settings.restaurant": "Edit restaurant info",
        "settings.tax": "Configure tax rates",
        "settings.currency": "Configure currency",
        "settings.hardware": "Configure hardware",
        "settings.language": "Change language settings",
        "settings.security": "Edit security settings",
        "settings.backup": "Backup/restore data",
      },
    },
    users: {
      name: "User Management",
      icon: "fa-users",
      permissions: {
        "users.view": "View users",
        "users.create": "Create users",
        "users.edit": "Edit users",
        "users.delete": "Delete users",
        "users.reset_pin": "Reset user PINs",
        "users.assign_permissions": "Assign granular permissions",
        "users.manage_branch_access": "Manage branch access",
      },
    },
    menu: {
      name: "Menu Management",
      icon: "fa-utensils",
      permissions: {
        "menu.view": "View menu items",
        "menu.create": "Add menu items",
        "menu.edit": "Edit menu items",
        "menu.delete": "Delete menu items",
        "menu.manage_recipes": "Manage recipe ingredients",
      },
    },
    customers: {
      name: "Customer Management",
      icon: "fa-user-friends",
      permissions: {
        "customers.view": "View customers",
        "customers.create": "Add customers",
        "customers.edit": "Edit customers",
        "customers.delete": "Delete customers",
        "customers.manage_points": "Adjust loyalty points",
        "customers.view_clv": "View CLV analytics",
        "customers.export": "Export customer data",
      },
    },
    branches: {
      name: "Branch Management",
      icon: "fa-code-branch",
      permissions: {
        "branches.view": "View branches",
        "branches.create": "Create branches",
        "branches.edit": "Edit branches",
        "branches.delete": "Delete branches",
        "branches.switch": "Switch between branches",
        "branches.view_all": "View all branches data",
      },
    },
    tables: {
      name: "Table Management",
      icon: "fa-chair",
      permissions: {
        "tables.view": "View tables",
        "tables.create": "Add tables",
        "tables.edit": "Edit tables",
        "tables.delete": "Delete tables",
        "tables.manage_status": "Change table status",
      },
    },
  };

  // Build the modal HTML
  let modalHtml = `
        <div id="granular-permission-modal" class="modal" style="display: flex;">
            <div class="modal-content" style="max-width: 800px; max-height: 85vh; overflow-y: auto;">
                <div class="modal-header modal-header-purple">
                    <h3><i class="fas fa-lock"></i> Granular Permissions: ${escapeHtml(user.name)}</h3>
                    <button class="close" onclick="closeGranularPermissionsModal()">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="role-presets" style="background: #f8f9fa; border-radius: 8px; padding: 15px; margin-bottom: 20px;">
                        <h4 style="margin: 0 0 10px 0;"><i class="fas fa-bolt"></i> Quick Role Presets</h4>
                        <p style="font-size: 12px; color: #7f8c8d; margin-bottom: 10px;">Click a preset to quickly assign all permissions for that role:</p>
                        <div style="display: flex; flex-wrap: wrap; gap: 10px;">
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('admin')" style="background: #e74c3c; color: white;">Admin (Full Access)</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('manager')" style="background: #f39c12; color: white;">Manager</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('supervisor')" style="background: #9b59b6; color: white;">Supervisor</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('cashier')" style="background: #3498db; color: white;">Cashier</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('cashier_senior')" style="background: #2980b9; color: white;">Senior Cashier</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('cook')" style="background: #27ae60; color: white;">Cook</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('chef')" style="background: #1e8449; color: white;">Chef</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('waiter')" style="background: #e67e22; color: white;">Waiter</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('stock_manager')" style="background: #16a085; color: white;">Stock Manager</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('accountant')" style="background: #7f8c8d; color: white;">Accountant</button>
                        </div>
                    </div>
                    
                    <div style="margin-bottom: 15px;">
                        <label style="display: flex; align-items: center; gap: 10px;">
                            <input type="checkbox" id="select-all-permissions" onchange="toggleAllPermissions(this.checked)">
                            <strong><i class="fas fa-check-double"></i> Select All Permissions</strong>
                        </label>
                    </div>
                    
                    <div class="permissions-grid" style="display: flex; flex-direction: column; gap: 15px;">
    `;

  // Generate permission sections
  for (const [categoryKey, category] of Object.entries(permissionCategories)) {
    modalHtml += `
            <div class="permission-category" style="border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
                <div class="category-header" style="display: flex; align-items: center; padding: 12px 15px; background: #f8f9fa; cursor: pointer;" onclick="toggleCategorySection('${categoryKey}')">
                    <i class="fas fa-chevron-right" style="transition: transform 0.2s; width: 20px;"></i>
                    <i class="fas ${category.icon}" style="width: 30px; color: #3498db;"></i>
                    <strong style="flex: 1;">${category.name}</strong>
                    <label class="category-select-all" style="display: flex; align-items: center; gap: 5px; font-size: 12px;">
                        <input type="checkbox" onchange="toggleCategoryPermissions('${categoryKey}', this.checked)">
                        Select All
                    </label>
                </div>
                <div class="category-perms" id="category-${categoryKey}" style="display: none; padding: 15px; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px;">
        `;

    for (const [permKey, permLabel] of Object.entries(category.permissions)) {
      const isChecked =
        currentPermissions && currentPermissions[permKey] === true;
      modalHtml += `
                <label class="permission-item" style="display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 4px; cursor: pointer; transition: background 0.2s;">
                    <input type="checkbox" data-perm="${permKey}" ${isChecked ? "checked" : ""} style="width: 16px; height: 16px;">
                    <span style="flex: 1; font-size: 13px;">${permLabel}</span>
                    <code style="font-size: 10px; color: #95a5a6; background: #f1f3f5; padding: 2px 4px; border-radius: 3px;">${permKey}</code>
                </label>
            `;
    }

    modalHtml += `
                </div>
            </div>
        `;
  }

  modalHtml += `
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="closeGranularPermissionsModal()">Cancel</button>
                    <button class="btn btn-primary" onclick="saveGranularPermissions()">Save Permissions</button>
                </div>
            </div>
        </div>
    `;

  // Add modal to DOM
  document.body.insertAdjacentHTML("beforeend", modalHtml);

  // Add hover effect to permission items
  setTimeout(() => {
    document.querySelectorAll(".permission-item").forEach((item) => {
      item.addEventListener("mouseenter", () => {
        item.style.backgroundColor = "#e8f4fd";
      });
      item.addEventListener("mouseleave", () => {
        item.style.backgroundColor = "";
      });
    });
  }, 100);
}

// Toggle category section visibility
function toggleCategorySection(categoryKey) {
  const permsDiv = document.getElementById(`category-${categoryKey}`);
  const header = permsDiv.previousElementSibling;
  const icon = header.querySelector(".fa-chevron-right");

  if (permsDiv.style.display === "none") {
    permsDiv.style.display = "grid";
    icon.style.transform = "rotate(90deg)";
  } else {
    permsDiv.style.display = "none";
    icon.style.transform = "rotate(0deg)";
  }
}

// Toggle all permissions in a category
function toggleCategoryPermissions(categoryKey, checked) {
  const permsDiv = document.getElementById(`category-${categoryKey}`);
  const checkboxes = permsDiv.querySelectorAll('input[type="checkbox"]');
  checkboxes.forEach((cb) => (cb.checked = checked));
}

// Toggle all permissions across all categories
function toggleAllPermissions(checked) {
  const allCheckboxes = document.querySelectorAll(
    '#granular-permission-modal input[type="checkbox"][data-perm]',
  );
  allCheckboxes.forEach((cb) => (cb.checked = checked));

  // Also update category select-all checkboxes
  document.querySelectorAll(".category-select-all input").forEach((cb) => {
    cb.checked = checked;
  });
}

// Apply role preset to permissions
function applyRolePresetToPermissions(role) {
  // Define preset permissions for each role
  const rolePresets = {
    // Admin: All permissions true
    admin: "all",

    // Manager: Full operational access
    manager: {
      "pos.view_menu": true,
      "pos.add_to_cart": true,
      "pos.process_payment": true,
      "pos.void_transaction": true,
      "pos.apply_discount": true,
      "pos.manage_customers": true,
      "pos.view_orders": true,
      "pos.print_receipt": true,
      "kitchen.view_orders": true,
      "kitchen.update_status": true,
      "kitchen.print_tickets": true,
      "kitchen.add_notes": true,
      "inventory.view": true,
      "inventory.add": true,
      "inventory.edit": true,
      "inventory.receive": true,
      "inventory.adjust": true,
      "inventory.view_transactions": true,
      "inventory.export": true,
      "inventory.set_reorder": true,
      "reports.view_sales": true,
      "reports.view_inventory": true,
      "reports.view_customers": true,
      "reports.view_staff": true,
      "reports.view_financial": true,
      "reports.export": true,
      "reports.print": true,
      "reports.view_clv": true,
      "settings.restaurant": true,
      "settings.tax": true,
      "settings.currency": true,
      "settings.language": true,
      "menu.view": true,
      "menu.create": true,
      "menu.edit": true,
      "menu.manage_recipes": true,
      "customers.view": true,
      "customers.create": true,
      "customers.edit": true,
      "customers.manage_points": true,
      "customers.view_clv": true,
      "customers.export": true,
      "branches.view": true,
      "branches.switch": true,
      "branches.view_all": true,
      "tables.view": true,
      "tables.manage_status": true,
    },

    // Supervisor: Oversee operations
    supervisor: {
      "pos.view_menu": true,
      "pos.add_to_cart": true,
      "pos.process_payment": true,
      "pos.void_transaction": true,
      "pos.apply_discount": true,
      "pos.manage_customers": true,
      "pos.view_orders": true,
      "pos.print_receipt": true,
      "kitchen.view_orders": true,
      "kitchen.update_status": true,
      "inventory.view": true,
      "inventory.view_transactions": true,
      "reports.view_sales": true,
      "reports.view_customers": true,
      "reports.view_staff": true,
      "reports.print": true,
      "menu.view": true,
      "customers.view": true,
      "customers.create": true,
      "customers.edit": true,
      "branches.view": true,
      "branches.switch": true,
      "tables.view": true,
      "tables.manage_status": true,
    },

    // Cashier: POS only
    cashier: {
      "pos.view_menu": true,
      "pos.add_to_cart": true,
      "pos.process_payment": true,
      "pos.manage_customers": true,
      "pos.view_orders": true,
      "pos.print_receipt": true,
      "menu.view": true,
      "customers.view": true,
      "customers.create": true,
      "tables.view": true,
    },

    // Senior Cashier: POS with void and discount
    cashier_senior: {
      "pos.view_menu": true,
      "pos.add_to_cart": true,
      "pos.process_payment": true,
      "pos.void_transaction": true,
      "pos.apply_discount": true,
      "pos.manage_customers": true,
      "pos.view_orders": true,
      "pos.print_receipt": true,
      "menu.view": true,
      "customers.view": true,
      "customers.create": true,
      "customers.edit": true,
      "tables.view": true,
      "tables.manage_status": true,
    },

    // Cook: Kitchen only
    cook: {
      "kitchen.view_orders": true,
      "kitchen.update_status": true,
      "kitchen.print_tickets": true,
    },

    // Chef: Kitchen with inventory view
    chef: {
      "kitchen.view_orders": true,
      "kitchen.update_status": true,
      "kitchen.print_tickets": true,
      "kitchen.add_notes": true,
      "inventory.view": true,
      "inventory.view_transactions": true,
      "menu.view": true,
      "menu.create": true,
      "menu.edit": true,
      "menu.manage_recipes": true,
    },

    // Waiter: POS and tables
    waiter: {
      "pos.view_menu": true,
      "pos.add_to_cart": true,
      "pos.process_payment": true,
      "pos.manage_customers": true,
      "pos.print_receipt": true,
      "customers.view": true,
      "customers.create": true,
      "tables.view": true,
      "tables.manage_status": true,
    },

    // Stock Manager: Full inventory control
    stock_manager: {
      "inventory.view": true,
      "inventory.add": true,
      "inventory.edit": true,
      "inventory.receive": true,
      "inventory.adjust": true,
      "inventory.view_transactions": true,
      "inventory.export": true,
      "inventory.set_reorder": true,
      "reports.view_inventory": true,
      "menu.view": true,
      "menu.manage_recipes": true,
    },

    // Accountant: Financial reports
    accountant: {
      "pos.view_orders": true,
      "reports.view_sales": true,
      "reports.view_customers": true,
      "reports.view_financial": true,
      "reports.export": true,
      "reports.print": true,
      "reports.view_clv": true,
      "customers.view": true,
      "customers.view_clv": true,
      "customers.export": true,
    },
  };

  const preset = rolePresets[role];
  if (!preset) return;

  if (preset === "all") {
    // Check all permissions
    const allCheckboxes = document.querySelectorAll(
      '#granular-permission-modal input[type="checkbox"][data-perm]',
    );
    allCheckboxes.forEach((cb) => (cb.checked = true));
    document
      .querySelectorAll(".category-select-all input")
      .forEach((cb) => (cb.checked = true));
    document.getElementById("select-all-permissions").checked = true;
  } else {
    // Uncheck all first
    const allCheckboxes = document.querySelectorAll(
      '#granular-permission-modal input[type="checkbox"][data-perm]',
    );
    allCheckboxes.forEach((cb) => (cb.checked = false));

    // Check preset permissions
    for (const [permKey, value] of Object.entries(preset)) {
      const checkbox = document.querySelector(
        `#granular-permission-modal input[data-perm="${permKey}"]`,
      );
      if (checkbox && value) {
        checkbox.checked = true;
      }
    }

    // Update select-all checkboxes
    const categories = [
      "pos",
      "kitchen",
      "inventory",
      "reports",
      "settings",
      "users",
      "menu",
      "customers",
      "branches",
      "tables",
    ];
    for (const category of categories) {
      const permsDiv = document.getElementById(`category-${category}`);
      if (permsDiv) {
        const checkboxes = permsDiv.querySelectorAll('input[type="checkbox"]');
        const allChecked = Array.from(checkboxes).every((cb) => cb.checked);
        const selectAllCb = document
          .querySelector(`#category-${category}`)
          .parentElement.querySelector(".category-select-all input");
        if (selectAllCb) selectAllCb.checked = allChecked;
      }
    }
  }

  showNotification(
    `${role.charAt(0).toUpperCase() + role.slice(1).replace("_", " ")} preset applied`,
    "success",
  );
}

// Save granular permissions
async function saveGranularPermissions() {
  if (!currentEditingPermissionsUserId) {
    showNotification("No user selected", "error");
    return;
  }

  // Collect all permission checkboxes
  const permissions = {};
  const checkboxes = document.querySelectorAll(
    '#granular-permission-modal input[type="checkbox"][data-perm]',
  );

  checkboxes.forEach((cb) => {
    const permKey = cb.getAttribute("data-perm");
    permissions[permKey] = cb.checked;
  });

  // Show loading on save button
  const saveBtn = document.querySelector(
    "#granular-permission-modal .btn-primary",
  );
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch(
      `/api/users/${currentEditingPermissionsUserId}/permissions`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ permissions }),
      },
    );

    const data = await response.json();

    if (data.success) {
      closeGranularPermissionsModal();
      showNotification("Permissions updated successfully!", "success");

      // Reload users to refresh the list
      await loadUsers();
      if (
        document.getElementById("user-management-modal").style.display ===
        "flex"
      ) {
        renderUsersList(users);
      }
    } else {
      showNotification(data.error || "Failed to update permissions", "error");
    }
  } catch (error) {
    console.error("Error saving permissions:", error);
    showNotification("Error saving permissions: " + error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Close granular permissions modal
function closeGranularPermissionsModal() {
  const modal = document.getElementById("granular-permission-modal");
  if (modal) {
    modal.remove();
  }
  currentEditingPermissionsUserId = null;
}

// =============================================
// MODAL CLOSURE ON OUTSIDE CLICK
// =============================================
// Close modals when clicking outside
document.addEventListener("click", function (event) {
  if (event.target.classList.contains("modal")) {
    // Only close this specific modal, not all modals
    event.target.style.display = "none";
  }
});

// Escape key closes only the topmost modal
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape") {
    // Find all open modals and close only the topmost (last one opened)
    const openModals = Array.from(document.querySelectorAll(".modal")).filter(
      (modal) => modal.style.display === "flex",
    );
    if (openModals.length > 0) {
      // Close the topmost modal (last in the array)
      openModals[openModals.length - 1].style.display = "none";
    }
  }
});

// =============================================
// TABLE SELECTION MODAL FUNCTIONS
// =============================================

let selectedOrderType = null;
let selectedSectionId = null;
let selectedTableId = null;
let selectedTableNumber = null;

// Open table selection modal (called from Process Payment button)
function openTableSelectionModal() {
  if (cart.length === 0) {
    showNotification("Cart is empty. Please add items first.", "error");
    return;
  }

  // Reset selections
  selectedOrderType = null;
  selectedSectionId = null;
  selectedTableId = null;
  selectedTableNumber = null;

  // Reset UI
  document
    .querySelectorAll(".order-type-btn")
    .forEach((btn) => btn.classList.remove("active"));
  document.getElementById("dinein-section").style.display = "none";
  document.getElementById("selected-order-info").style.display = "none";
  document.getElementById("confirm-selection-btn").disabled = true;

  // Update order preview
  updateOrderPreviewInModal();

  // Load sections for dine-in
  loadSectionsForSelection();

  // Show modal
  document.getElementById("table-selection-modal").style.display = "flex";
}

// Close table selection modal
window.closeTableSelectionModal = function () {
  const modal = document.getElementById("table-selection-modal");
  if (modal) {
    modal.style.display = "none";
    // Remove any backdrop if exists
    const backdrops = document.querySelectorAll(".modal-backdrop");
    backdrops.forEach((backdrop) => backdrop.remove());
  }
  // Reset selections when closing without confirming
  selectedOrderType = null;
  selectedSectionId = null;
  selectedTableId = null;
  selectedTableNumber = null;
};

// Select order type (Dine In, Takeout, Delivery)
function selectOrderType(type) {
  console.log(`🔵 Order type selected: ${type}`);
  selectedOrderType = type;

  // Update UI
  document.querySelectorAll(".order-type-btn").forEach((btn) => {
    btn.classList.remove("active");
  });

  const btnId = type === "dine-in" ? "order-type-dinein" : `order-type-${type}`;
  const activeBtn = document.getElementById(btnId);
  if (activeBtn) activeBtn.classList.add("active");

  // Show/hide dine-in section
  const dineinSection = document.getElementById("dinein-section");
  if (dineinSection) {
    dineinSection.style.display = type === "dine-in" ? "block" : "none";
  }

  // Reset table selection for dine-in
  if (type === "dine-in") {
    selectedSectionId = null;
    selectedTableId = null;
    selectedTableNumber = null;

    const sectionSelect = document.getElementById("table-selection-section");
    if (sectionSelect) sectionSelect.value = "";

    const tablesGrid = document.getElementById("tables-selection-grid");
    if (tablesGrid)
      tablesGrid.innerHTML =
        '<div class="loading">Select a section first</div>';

    document.getElementById("confirm-selection-btn").disabled = true;
  } else {
    // For takeout/delivery, enable confirm button directly
    document.getElementById("confirm-selection-btn").disabled = false;
  }

  // Update selected info display
  updateSelectedInfoDisplay();
}

// Load sections for table selection
async function loadSectionsForSelection() {
  try {
    console.log("🔵 Loading sections for table selection...");

    const response = await fetch("/api/table-sections", {
      credentials: "include",
    });
    const data = await response.json();

    const sectionSelect = document.getElementById("table-selection-section");
    if (!sectionSelect) {
      console.error("❌ Section select element not found");
      return;
    }

    if (data.success && data.sections && data.sections.length > 0) {
      let options = '<option value="">-- Select Section --</option>';
      data.sections.forEach((section) => {
        options += `<option value="${section.id}" data-color="${section.color}" data-name="${section.name}">${escapeHtml(section.name)}</option>`;
      });
      sectionSelect.innerHTML = options;
      sectionSelect.disabled = false;
      console.log(`✅ Loaded ${data.sections.length} sections`);
    } else {
      sectionSelect.innerHTML =
        '<option value="">No sections available. Please add sections in Settings.</option>';
      sectionSelect.disabled = true;
      console.warn("⚠️ No sections found");
    }
  } catch (error) {
    console.error("Error loading sections:", error);
    const sectionSelect = document.getElementById("table-selection-section");
    if (sectionSelect) {
      sectionSelect.innerHTML =
        '<option value="">Error loading sections</option>';
      sectionSelect.disabled = true;
    }
  }
}

// Load tables for selected section
async function loadTablesForSelection() {
  // Inject styles dynamically to ensure horizontal layout
  const style = document.createElement("style");
  style.textContent = `
    .tables-horizontal-grid {
      display: flex !important;
      flex-direction: row !important;
      flex-wrap: wrap !important;
      gap: 15px !important;
      justify-content: flex-start !important;
      align-items: stretch !important;
      padding: 10px 0;
    }
    .table-select-card {
      display: flex !important;
      flex-direction: column !important;
      width: 100px !important;
      min-width: 90px !important;
      padding: 15px 10px !important;
      border-radius: 12px !important;
      text-align: center !important;
      border: 2px solid #ddd !important;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1) !important;
      cursor: pointer !important;
      transition: all 0.2s ease !important;
    }
    .table-select-card:hover:not([disabled]) {
      transform: translateY(-3px) !important;
      box-shadow: 0 5px 15px rgba(0, 0, 0, 0.15) !important;
    }
    .table-select-card.selected {
      border-color: #3498db !important;
      background: #e3f2fd !important;
      transform: scale(1.02) !important;
    }
    .table-card-number {
      font-size: 24px !important;
      font-weight: bold !important;
      color: #2c3e50 !important;
      margin-bottom: 8px !important;
    }
    .table-card-capacity {
      font-size: 11px !important;
      color: #7f8c8d !important;
      margin-bottom: 8px !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 4px !important;
    }
    .table-card-status {
      font-size: 11px !important;
      padding: 4px 8px !important;
      border-radius: 20px !important;
      font-weight: 500 !important;
      background: rgba(0, 0, 0, 0.05) !important;
    }
    .table-select-card.table-available {
      border-color: #27ae60 !important;
    }
    .table-select-card.table-occupied {
      border-color: #e74c3c !important;
      opacity: 0.6 !important;
      cursor: not-allowed !important;
    }
    .table-select-card.table-reserved {
      border-color: #f39c12 !important;
    }
    .table-select-card.table-cleaning {
      border-color: #3498db !important;
    }
    @media (max-width: 600px) {
      .table-select-card {
        width: 80px !important;
        min-width: 70px !important;
        padding: 10px 5px !important;
      }
      .table-card-number {
        font-size: 18px !important;
      }
    }
  `;
  document.head.appendChild(style);

  const sectionSelect = document.getElementById("table-selection-section");
  const sectionId = sectionSelect ? sectionSelect.value : null;

  if (!sectionId) {
    const tablesGrid = document.getElementById("tables-selection-grid");
    if (tablesGrid)
      tablesGrid.innerHTML =
        '<div class="loading">Select a section first</div>';
    selectedSectionId = null;
    return;
  }

  selectedSectionId = parseInt(sectionId);
  console.log(`🔵 Loading tables for section: ${selectedSectionId}`);

  try {
    const response = await fetch("/api/restaurant-tables", {
      credentials: "include",
    });
    const data = await response.json();

    const tablesGrid = document.getElementById("tables-selection-grid");
    if (!tablesGrid) return;

    if (data.success && data.tables) {
      const sectionTables = data.tables.filter(
        (t) => t.section_id == sectionId && t.is_active !== false,
      );

      if (sectionTables.length === 0) {
        tablesGrid.innerHTML =
          '<div class="loading">No tables in this section. Please add tables in Settings.</div>';
        return;
      }

      let html = '<div class="tables-horizontal-grid">';

      sectionTables.forEach((table) => {
        const isOccupied = table.status === "occupied";
        const isReserved = table.status === "reserved";
        const isCleaning = table.status === "cleaning";

        let statusClass = "table-available";
        let statusText = "Available";
        let statusIcon = "🟢";
        let bgColor = "#e8f5e9";

        if (isOccupied) {
          statusClass = "table-occupied";
          statusText = "Occupied";
          statusIcon = "🔴";
          bgColor = "#ffebee";
        } else if (isReserved) {
          statusClass = "table-reserved";
          statusText = "Reserved";
          statusIcon = "🟡";
          bgColor = "#fff3e0";
        } else if (isCleaning) {
          statusClass = "table-cleaning";
          statusText = "Cleaning";
          statusIcon = "🧹";
          bgColor = "#e3f2fd";
        }

        const isSelected = selectedTableId === table.id;
        const selectedClass = isSelected ? "selected" : "";

        html += `
          <div class="table-select-card ${statusClass} ${selectedClass}" 
            data-table-id="${table.id}" 
            data-table-number="${table.table_number}"
            data-status="${table.status}"
            style="background: ${bgColor}; cursor: ${isOccupied ? "not-allowed" : "pointer"};"
            onclick="${isOccupied ? "" : `selectTableForOrder(${table.id}, '${table.table_number}')`}">
            <div class="table-card-number">${escapeHtml(table.table_number)}</div>
            <div class="table-card-capacity"><i class="fas fa-users"></i> ${table.capacity}</div>
            <div class="table-card-status">${statusIcon} ${statusText}</div>
          </div>
        `;
      });
      html += "</div>";

      tablesGrid.innerHTML = html;
      console.log(
        `✅ Loaded ${sectionTables.length} tables in horizontal layout`,
      );
    } else {
      tablesGrid.innerHTML = '<div class="loading">No tables available</div>';
    }
  } catch (error) {
    console.error("Error loading tables:", error);
    const tablesGrid = document.getElementById("tables-selection-grid");
    if (tablesGrid)
      tablesGrid.innerHTML = '<div class="loading">Error loading tables</div>';
  }
}

// Select a table for the order
// Select a table for the order
function selectTableForOrder(tableId, tableNumber) {
  console.log(`🔵 Table selected: ${tableId} - ${tableNumber}`);

  // Check if table is occupied using the card element
  const tableCard = document.querySelector(
    `.table-select-card[data-table-id="${tableId}"]`,
  );

  if (!tableCard) {
    console.error(`Table card not found for ID: ${tableId}`);
    showNotification("Error selecting table. Please try again.", "error");
    return;
  }

  const status =
    tableCard.getAttribute("data-status") ||
    (tableCard.classList.contains("table-occupied")
      ? "occupied"
      : tableCard.classList.contains("table-reserved")
        ? "reserved"
        : tableCard.classList.contains("table-cleaning")
          ? "cleaning"
          : "available");

  if (status === "occupied") {
    showNotification(
      `Table ${tableNumber} is currently occupied. Please select another table.`,
      "warning",
    );
    return;
  }

  if (status === "reserved") {
    if (
      !confirm(`Table ${tableNumber} is reserved. Do you still want to use it?`)
    ) {
      return;
    }
  }

  if (status === "cleaning") {
    showNotification(
      `Table ${tableNumber} is being cleaned. Please wait a moment or select another table.`,
      "warning",
    );
    return;
  }

  selectedTableId = parseInt(tableId);
  selectedTableNumber = tableNumber;

  // Update UI - remove selected class from all, add to selected
  document.querySelectorAll(".table-select-card").forEach((card) => {
    card.classList.remove("selected");
    card.style.border = "2px solid #ddd";
  });

  tableCard.classList.add("selected");
  tableCard.style.border = "3px solid #3498db";

  // Enable confirm button
  const confirmBtn = document.getElementById("confirm-selection-btn");
  if (confirmBtn) confirmBtn.disabled = false;

  // Update selected info display
  updateSelectedInfoDisplay();

  showNotification(`Table ${tableNumber} selected`, "success");
}

// Update the selected info display
function updateSelectedInfoDisplay() {
  const selectedInfo = document.getElementById("selected-order-info");
  const infoText = document.getElementById("selected-info-text");

  if (!selectedInfo || !infoText) return;

  if (selectedOrderType === "dine-in" && selectedTableId) {
    infoText.innerHTML = `<i class="fas fa-chair"></i> Dine In - Table ${escapeHtml(selectedTableNumber)}`;
    selectedInfo.style.display = "flex";
  } else if (selectedOrderType === "takeout") {
    infoText.innerHTML = `<i class="fas fa-bag-shopping"></i> Takeout`;
    selectedInfo.style.display = "flex";
  } else if (selectedOrderType === "delivery") {
    infoText.innerHTML = `<i class="fas fa-truck"></i> Delivery`;
    selectedInfo.style.display = "flex";
  } else {
    selectedInfo.style.display = "none";
  }
}

// Reset table selection (to change selection)
function resetTableSelection() {
  // Reset selections
  selectedOrderType = null;
  selectedSectionId = null;
  selectedTableId = null;
  selectedTableNumber = null;

  // Reset UI
  document.querySelectorAll(".order-type-btn").forEach((btn) => {
    btn.classList.remove("active");
  });

  const dineinSection = document.getElementById("dinein-section");
  if (dineinSection) dineinSection.style.display = "none";

  const selectedInfo = document.getElementById("selected-order-info");
  if (selectedInfo) selectedInfo.style.display = "none";

  const confirmBtn = document.getElementById("confirm-selection-btn");
  if (confirmBtn) confirmBtn.disabled = true;

  // Reset section select
  const sectionSelect = document.getElementById("table-selection-section");
  if (sectionSelect) sectionSelect.value = "";

  // Reset tables grid
  const tablesGrid = document.getElementById("tables-selection-grid");
  if (tablesGrid) {
    tablesGrid.innerHTML = '<div class="loading">Select a section first</div>';
  }
}

// Update order preview in the modal
function updateOrderPreviewInModal() {
  // Calculate totals
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return sum + price;
  }, 0);

  const taxRate = parseFloat(
    document.getElementById("tax-rate-display")?.textContent || "16.0",
  );
  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = subtotalKES * discountRate;
  const afterDiscount = subtotalKES - loyaltyDiscountKES;
  const vatFraction = taxRate / (100 + taxRate);
  const taxKES = afterDiscount * vatFraction;
  const totalKES = afterDiscount + taxKES;

  // Group items for display
  const itemMap = new Map();
  cart.forEach((item) => {
    const key = item.name;
    const price = parseFloat(item.price) || 0;

    if (itemMap.has(key)) {
      const existing = itemMap.get(key);
      existing.quantity += 1;
    } else {
      itemMap.set(key, { name: item.name, price: price, quantity: 1 });
    }
  });

  let itemsHtml = "";
  itemMap.forEach((item) => {
    itemsHtml += `
            <div style="display: flex; justify-content: space-between; font-size: 12px; padding: 4px 0;">
                <span>${escapeHtml(item.name)} ${item.quantity > 1 ? `(x${item.quantity})` : ""}</span>
                <span>${formatPrice(item.price * item.quantity)}</span>
            </div>
        `;
  });

  const previewItems = document.getElementById("preview-items");
  if (previewItems) {
    previewItems.innerHTML =
      itemsHtml || '<div style="color: #95a5a6;">No items</div>';
  }

  const previewSubtotal = document.getElementById("preview-subtotal");
  if (previewSubtotal) previewSubtotal.textContent = formatPrice(subtotalKES);

  const previewTaxRate = document.getElementById("preview-tax-rate");
  if (previewTaxRate) previewTaxRate.textContent = taxRate;

  const previewTax = document.getElementById("preview-tax");
  if (previewTax) previewTax.textContent = formatPrice(taxKES);

  const previewTotal = document.getElementById("preview-total");
  if (previewTotal) previewTotal.textContent = formatPrice(totalKES);

  // Show/hide discount row
  const discountRow = document.getElementById("preview-discount-row");
  const previewDiscount = document.getElementById("preview-discount");
  if (discountRow && previewDiscount) {
    if (loyaltyDiscountKES > 0) {
      discountRow.style.display = "flex";
      previewDiscount.textContent = "-" + formatPrice(loyaltyDiscountKES);
    } else {
      discountRow.style.display = "none";
    }
  }
}

async function confirmTableSelection() {
  console.log("🔵 confirmTableSelection called");
  console.log("Selected order type:", selectedOrderType);
  console.log("Selected table ID:", selectedTableId);
  console.log("Selected table number:", selectedTableNumber);

  if (selectedOrderType === "dine-in" && !selectedTableId) {
    showNotification("Please select a table", "warning");
    return;
  }

  if (!selectedOrderType) {
    showNotification("Please select Dine In, Takeout, or Delivery", "warning");
    return;
  }

  // For dine-in, verify the table is still available (not occupied)
  if (selectedOrderType === "dine-in" && selectedTableId) {
    try {
      const response = await fetch("/api/restaurant-tables", {
        credentials: "include",
      });
      const data = await response.json();

      if (data.success && data.tables) {
        const selectedTable = data.tables.find((t) => t.id == selectedTableId);
        if (selectedTable && selectedTable.status === "occupied") {
          showNotification(
            `Table ${selectedTableNumber} has become occupied. Please select another table.`,
            "error",
          );
          // Reset selection
          selectedTableId = null;
          selectedTableNumber = null;
          document.querySelectorAll(".table-select-card").forEach((card) => {
            card.classList.remove("selected");
          });
          document.getElementById("confirm-selection-btn").disabled = true;
          return;
        }
      }
    } catch (error) {
      console.error("Error verifying table status:", error);
      // Continue anyway - we'll handle it on the server side
    }
  }

  // Set the table select dropdown in the main POS
  const tableSelect = document.getElementById("table-select");
  const sectionSelect = document.getElementById("table-section-select");

  if (selectedOrderType === "dine-in" && selectedTableId) {
    const table = restaurantTables.find((t) => t.id === selectedTableId);
    if (table) {
      if (sectionSelect) sectionSelect.value = table.section_id;
      if (tableSelect) {
        tableSelect.value = selectedTableId;
        if (typeof onTableSelect === "function") onTableSelect();
      }
    }
  } else if (selectedOrderType === "takeout") {
    if (tableSelect) tableSelect.value = "takeout";
  } else if (selectedOrderType === "delivery") {
    if (tableSelect) tableSelect.value = "delivery";
  }

  // Close the table selection modal
  closeTableSelectionModal();

  // Now open the payment modal
  tipAmount = 0;
  currentPaymentMethod = "cash";
  updatePaymentModal();

  const paymentModal = document.getElementById("payment-modal");
  if (paymentModal) {
    paymentModal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(paymentModal);
  }
}

// =============================================
// CUSTOMER 360° PROFILE FUNCTIONS
// =============================================

// Global storage for customer 360 data
let currentCustomer360Data = null;

// Open Customer 360° Profile
async function openCustomer360(customerId) {
  console.log("🔍 Opening Customer 360° profile for ID:", customerId);

  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  document.body.classList.add("modal-open");

  const modal = document.getElementById("customer-360-modal");
  const content = document.getElementById("customer-360-content");

  if (!modal || !content) {
    console.error("Customer 360 modal elements not found");
    showNotification("Error loading customer profile", "error");
    return;
  }

  // IMPORTANT: Set z-index and display BEFORE loading content
  modal.style.zIndex = String(Z_LAYERS.MODAL_BASE);
  modal.style.display = "flex";

  // Prevent modal from closing when clicking inside content
  const modalContent = modal.querySelector(".modal-content");
  if (modalContent) {
    modalContent.addEventListener("click", function (e) {
      e.stopPropagation();
    });
  }

  content.innerHTML = `
        <div style="text-align: center; padding: 60px;">
            <i class="fas fa-spinner fa-spin" style="font-size: 48px; color: #3498db;"></i>
            <p style="margin-top: 20px;">Loading customer profile...</p>
        </div>
    `;

  try {
    const [
      preferences,
      communications,
      feedback,
      notes,
      churnRisk,
      clvHistory,
      purchases,
      segmentInfo,
    ] = await Promise.all([
      fetchCustomerPreferences(customerId),
      fetchCustomerCommunications(customerId),
      fetchCustomerFeedback(customerId),
      fetchCustomerNotes(customerId),
      fetchCustomerChurnRisk(customerId),
      fetchCustomerCLVHistory(customerId),
      fetchCustomerPurchaseHistory(customerId),
      fetchCustomerSegmentInfo(customerId),
    ]);

    currentCustomer360Data = {
      customer,
      preferences,
      communications,
      feedback,
      notes,
      churnRisk,
      clvHistory,
      purchases,
      segmentInfo,
    };

    renderEnhancedCustomer360Profile(currentCustomer360Data);
  } catch (error) {
    console.error("Error loading customer 360 data:", error);
    content.innerHTML = `
            <div style="text-align: center; padding: 60px;">
                <i class="fas fa-exclamation-triangle" style="font-size: 48px; color: #e74c3c;"></i>
                <p style="margin-top: 20px;">Error loading customer profile. Please try again.</p>
                <button class="btn btn-primary" onclick="openCustomer360(${customerId})">Retry</button>
            </div>
        `;
  }
}

// Close Customer 360 Modal
function closeCustomer360Modal() {
  const modal = document.getElementById("customer-360-modal");
  if (modal) {
    modal.style.display = "none";
  }
  currentCustomer360Data = null;
  // Remove body class to restore scrolling
  document.body.classList.remove("modal-open");
}

// Fetch customer purchase history
async function fetchCustomerPurchaseHistory(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/purchases`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.purchases : [];
  } catch (error) {
    console.error("Error fetching purchases:", error);
    return [];
  }
}

// Fetch customer preferences
async function fetchCustomerPreferences(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/preferences`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.preferences : {};
  } catch (error) {
    console.error("Error fetching preferences:", error);
    return {};
  }
}

// Fetch customer CLV history
async function fetchCustomerCLVHistory(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/clv-history`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.clv_history : [];
  } catch (error) {
    console.error("Error fetching CLV history:", error);
    return [];
  }
}

// Fetch customer segment info
async function fetchCustomerSegmentInfo(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/segment`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.segment : null;
  } catch (error) {
    console.error("Error fetching segment info:", error);
    return null;
  }
}

// Fetch customer communications
async function fetchCustomerCommunications(customerId) {
  try {
    const response = await fetch(
      `/api/customers/${customerId}/communications`,
      {
        credentials: "include",
      },
    );
    const data = await response.json();
    return data.success ? data.communications : [];
  } catch (error) {
    console.error("Error fetching communications:", error);
    return [];
  }
}

// Fetch customer feedback
async function fetchCustomerFeedback(customerId) {
  try {
    // Try to get from API first
    const response = await fetch(`/api/customers/${customerId}/feedback`, {
      credentials: "include",
    });
    const data = await response.json();
    if (data.success && data.feedback) {
      return data.feedback;
    }
  } catch (error) {
    console.error("Error fetching feedback:", error);
  }

  // Fallback to local
  const saved = localStorage.getItem(`customer_feedback_${customerId}`);
  return saved ? JSON.parse(saved) : [];
}

// Fetch customer notes
async function fetchCustomerNotes(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/notes`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.notes : [];
  } catch (error) {
    console.error("Error fetching notes:", error);
    const saved = localStorage.getItem(`customer_notes_${customerId}`);
    return saved ? JSON.parse(saved) : [];
  }
}

// Fetch customer churn risk
async function fetchCustomerChurnRisk(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/churn-risk`, {
      credentials: "include",
    });
    const data = await response.json();
    if (data.success) {
      return data.churn_risk;
    }
  } catch (error) {
    console.error("Error fetching churn risk:", error);
  }

  // Calculate locally
  return calculateChurnRisk(customerId);
}

// Calculate churn risk locally
function calculateChurnRisk(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) return null;

  const salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");
  const customerSales = salesData.filter(
    (sale) =>
      sale.customer_name === customer.name ||
      sale.customer?.name === customer.name,
  );

  if (customerSales.length === 0) {
    return {
      risk_score: 0,
      risk_level: "low",
      days_since_last_visit: null,
      avg_visit_frequency: 0,
      recommendations: "New customer - encourage first return visit",
    };
  }

  // Sort by date
  customerSales.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const lastVisit = new Date(customerSales[0].timestamp);
  const today = new Date();
  const daysSinceLastVisit = Math.floor(
    (today - lastVisit) / (1000 * 60 * 60 * 24),
  );

  // Calculate average frequency
  if (customerSales.length >= 2) {
    const oldest = new Date(customerSales[customerSales.length - 1].timestamp);
    const totalDays = Math.floor((today - oldest) / (1000 * 60 * 60 * 24));
    const avgFrequency = totalDays / customerSales.length;

    let riskScore = 0;
    let riskLevel = "low";
    let recommendations = "";

    if (daysSinceLastVisit > avgFrequency * 2) {
      riskScore = Math.min(
        100,
        Math.floor((daysSinceLastVisit / avgFrequency) * 30),
      );
      if (riskScore > 70) {
        riskLevel = "high";
        recommendations = "Send re-engagement offer with discount";
      } else if (riskScore > 40) {
        riskLevel = "medium";
        recommendations = "Send personalized email with new menu items";
      } else {
        riskLevel = "low";
        recommendations = "Continue regular engagement";
      }
    } else {
      riskScore = Math.max(0, 30 - Math.floor(daysSinceLastVisit / 7) * 5);
      recommendations = "Customer is active - maintain good service";
    }

    return {
      risk_score: riskScore,
      risk_level: riskLevel,
      days_since_last_visit: daysSinceLastVisit,
      avg_visit_frequency: Math.round(avgFrequency),
      recommendations: recommendations,
    };
  }

  return {
    risk_score:
      daysSinceLastVisit > 60 ? 50 : daysSinceLastVisit > 30 ? 30 : 10,
    risk_level:
      daysSinceLastVisit > 60
        ? "medium"
        : daysSinceLastVisit > 30
          ? "low"
          : "low",
    days_since_last_visit: daysSinceLastVisit,
    avg_visit_frequency: 0,
    recommendations:
      daysSinceLastVisit > 30
        ? "Send welcome back offer"
        : "Regular customer - keep engaged",
  };
}

// Render Customer 360° Profile
function renderCustomer360Profile(data) {
  const {
    customer,
    preferences,
    communications,
    feedback,
    notes,
    churnRisk,
    purchaseHistory,
  } = data;

  const content = document.getElementById("customer-360-content");
  if (!content) return;

  const tier = getCustomerTier(customer.loyaltyPoints || 0);
  const tierClass =
    tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
  const avgOrderValue =
    customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

  // Calculate satisfaction score from feedback
  const satisfactionScore =
    feedback.length > 0
      ? (
          feedback.reduce((sum, f) => sum + (f.rating || 0), 0) /
          feedback.length
        ).toFixed(1)
      : "No ratings";

  // Get risk color
  const riskColor =
    churnRisk?.risk_level === "high"
      ? "#e74c3c"
      : churnRisk?.risk_level === "medium"
        ? "#f39c12"
        : "#27ae60";

  content.innerHTML = `
        <div class="customer-360-container">
            <!-- Header Section -->
            <div class="customer-360-header" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 25px; border-radius: 12px; margin-bottom: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px;">
                    <div style="display: flex; align-items: center; gap: 20px;">
                        <div class="customer-avatar" style="width: 80px; height: 80px; background: rgba(255,255,255,0.2); border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                            <i class="fas fa-user" style="font-size: 40px;"></i>
                        </div>
                        <div>
                            <h2 style="margin: 0 0 5px 0;">${escapeHtml(customer.name)}</h2>
                            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                                <span class="tier-badge ${tierClass}" style="padding: 4px 12px;">${tier} Tier</span>
                                <span><i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "N/A")}</span>
                                <span><i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "N/A")}</span>
                                <span><i class="fas fa-calendar"></i> Member since: ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <button class="btn btn-sm btn-light" onclick="showAddCustomerNote(${customer.id})" style="background: white; color: #667eea;">
                            <i class="fas fa-sticky-note"></i> Add Note
                        </button>
                        <button class="btn btn-sm btn-light" onclick="showCustomerFeedbackModal(${customer.id})" style="background: white; color: #667eea;">
                            <i class="fas fa-star"></i> Add Feedback
                        </button>
                        <button class="btn btn-sm btn-light" onclick="openCustomerEditModal(${customer.id})" style="background: white; color: #667eea;">
                          <i class="fas fa-edit"></i> Edit Profile
                        </button>
                    </div>
                </div>
            </div>
            
            <!-- Stats Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 20px;">
                <div class="stat-card" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);">
                    <div class="stat-value" style="font-size: 28px;">${formatPrice(customer.totalSpent || 0)}</div>
                    <div class="stat-label">Lifetime Value</div>
                </div>
                <div class="stat-card" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);">
                    <div class="stat-value" style="font-size: 28px;">${customer.visitCount || 0}</div>
                    <div class="stat-label">Total Visits</div>
                </div>
                <div class="stat-card" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);">
                    <div class="stat-value" style="font-size: 28px;">${formatPrice(avgOrderValue)}</div>
                    <div class="stat-label">Avg Order Value</div>
                </div>
                <div class="stat-card" style="background: linear-gradient(135deg, #fa709a 0%, #fee140 100%);">
                    <div class="stat-value" style="font-size: 28px;">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                    <div class="stat-label">Loyalty Points</div>
                </div>
                <div class="stat-card" style="background: ${riskColor}80;">
                    <div class="stat-value" style="font-size: 24px;">${churnRisk?.risk_level || "Unknown"}</div>
                    <div class="stat-label">Churn Risk</div>
                    ${churnRisk?.days_since_last_visit ? `<small>Last visit: ${churnRisk.days_since_last_visit} days ago</small>` : ""}
                </div>
                <div class="stat-card" style="background: linear-gradient(135deg, #f39c12 0%, #e67e22 100%);">
                    <div class="stat-value" style="font-size: 28px;">${feedback.length}</div>
                    <div class="stat-label">Reviews</div>
                    <small>Satisfaction: ${satisfactionScore}/5 <i class="fas fa-star"></i></small>
                </div>
            </div>
            
            <!-- Three Column Layout -->
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px;">
                <!-- Column 1: Preferences & Notes -->
                <div style="background: white; border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                    <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                        <i class="fas fa-user-cog"></i> Preferences
                    </h4>
                    <div class="preferences-section" style="display: flex; flex-direction: column; gap: 10px; font-size: 13px;">
                        <p><strong><i class="fas fa-utensils"></i> Favorite Items:</strong> ${preferences?.favorite_items?.length ? preferences.favorite_items.map((i) => `<span class="badge-info">${escapeHtml(i)}</span>`).join(" ") : "Not specified"}</p>
                        <p><strong><i class="fas fa-tag"></i> Favorite Category:</strong> ${preferences?.favorite_category || "Not specified"}</p>
                        <p><strong><i class="fas fa-wheelchair"></i> Dietary Restrictions:</strong> ${preferences?.dietary_restrictions || "None"}</p>
                        <p><strong><i class="fas fa-chair"></i> Seating Preference:</strong> ${preferences?.seating_preference || "Not specified"}</p>
                        <p><strong><i class="fas fa-credit-card"></i> Preferred Payment:</strong> ${preferences?.preferred_payment_method || "Not specified"}</p>
                        <p><strong><i class="fas fa-envelope"></i> Newsletter Opt-in:</strong> ${preferences?.newsletter_opt_in ? "Yes ✅" : "No ❌"}</p>
                        <p><strong><i class="fas fa-comment-dots"></i> Special Notes:</strong> ${preferences?.special_notes || "None"}</p>
                    </div>
                    
                    ${
                      notes && notes.length > 0
                        ? `
                    <div style="margin-top: 20px;">
                        <h4 style="margin: 0 0 10px 0; color: #2c3e50;">
                            <i class="fas fa-sticky-note"></i> Staff Notes (${notes.length})
                        </h4>
                        <div style="max-height: 200px; overflow-y: auto;">
                            ${notes
                              .map(
                                (n) => `
                                <div style="background: #f8f9fa; padding: 10px; margin-bottom: 8px; border-radius: 8px; border-left: 3px solid #3498db;">
                                    <div style="font-size: 12px; color: #7f8c8d;">
                                        <i class="fas fa-user"></i> ${escapeHtml(n.staff_name)} • ${new Date(n.visit_date).toLocaleDateString()}
                                        <span class="badge-secondary" style="font-size: 10px;">${escapeHtml(n.category || "general")}</span>
                                    </div>
                                    <p style="margin: 5px 0 0 0; font-size: 13px;">${escapeHtml(n.note)}</p>
                                </div>
                            `,
                              )
                              .join("")}
                        </div>
                    </div>
                    `
                        : '<p style="margin-top: 15px; color: #95a5a6;"><i class="fas fa-info-circle"></i> No staff notes yet</p>'
                    }
                </div>
                
                <!-- Column 2: Purchase History & Preferences -->
                <div style="background: white; border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                    <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                        <i class="fas fa-history"></i> Recent Purchases
                    </h4>
                    <div style="max-height: 300px; overflow-y: auto;">
                        ${
                          purchaseHistory && purchaseHistory.length > 0
                            ? `
                            <table style="width: 100%; font-size: 12px;">
                                <thead>
                                    <tr style="background: #f8f9fa;">
                                        <th style="padding: 8px; text-align: left;">Date</th>
                                        <th style="padding: 8px; text-align: right;">Amount</th>
                                        <th style="padding: 8px; text-align: right;">Running CLV</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${purchaseHistory
                                      .map(
                                        (p) => `
                                        <tr>
                                            <td style="padding: 6px 8px;">${new Date(p.date).toLocaleDateString()}</td>
                                            <td style="padding: 6px 8px; text-align: right;">${formatPrice(p.amount)}</td>
                                            <td style="padding: 6px 8px; text-align: right; font-weight: bold;">${formatPrice(p.running_clv)}</td>
                                        </tr>
                                    `,
                                      )
                                      .join("")}
                                </tbody>
                            </table>
                        `
                            : '<p style="color: #95a5a6;">No purchase history</p>'
                        }
                    </div>
                    
                    ${
                      churnRisk
                        ? `
                    <div style="margin-top: 15px; padding: 10px; background: ${riskColor}10; border-radius: 8px; border-left: 3px solid ${riskColor};">
                        <h5 style="margin: 0 0 5px 0;"><i class="fas fa-chart-line"></i> Churn Risk Analysis</h5>
                        <p style="font-size: 12px; margin: 0;"><strong>Risk Score:</strong> ${churnRisk.risk_score || 0}%</p>
                        <p style="font-size: 12px; margin: 5px 0;"><strong>Recommendation:</strong> ${churnRisk.recommendations || "Monitor customer activity"}</p>
                    </div>
                    `
                        : ""
                    }
                </div>
                
                <!-- Column 3: Feedback & Communications -->
                <div style="background: white; border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                    <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                        <i class="fas fa-star"></i> Customer Feedback
                    </h4>
                    <div style="max-height: 200px; overflow-y: auto;">
                        ${
                          feedback && feedback.length > 0
                            ? feedback
                                .map(
                                  (f) => `
                            <div style="background: #f8f9fa; padding: 10px; margin-bottom: 8px; border-radius: 8px;">
                                <div style="display: flex; justify-content: space-between;">
                                    <span style="color: #f39c12;">${"★".repeat(f.rating)}${"☆".repeat(5 - f.rating)}</span>
                                    <span style="font-size: 11px; color: #95a5a6;">${new Date(f.created_at).toLocaleDateString()}</span>
                                </div>
                                <p style="margin: 5px 0 0 0; font-size: 12px;">${escapeHtml(f.comment || "No comment")}</p>
                                <small style="color: #7f8c8d;">Category: ${escapeHtml(f.category || "overall")}</small>
                            </div>
                        `,
                                )
                                .join("")
                            : '<p style="color: #95a5a6;">No feedback yet</p>'
                        }
                    </div>
                    
                    <h4 style="margin: 20px 0 10px 0; color: #2c3e50;">
                        <i class="fas fa-bell"></i> Recent Communications
                    </h4>
                    <div style="max-height: 150px; overflow-y: auto;">
                        ${
                          communications && communications.length > 0
                            ? communications
                                .slice(0, 5)
                                .map(
                                  (c) => `
                            <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px; border-bottom: 1px solid #eee;">
                                <div>
                                    <i class="fas ${c.type === "email" ? "fa-envelope" : c.type === "sms" ? "fa-sms" : "fa-bell"}"></i>
                                    <span style="font-size: 12px;">${escapeHtml(c.subject || c.type)}</span>
                                </div>
                                <div>
                                    <span class="badge-${c.status === "opened" ? "success" : "secondary"}" style="font-size: 10px;">${c.status}</span>
                                    <span style="font-size: 11px; margin-left: 8px;">${new Date(c.sent_at).toLocaleDateString()}</span>
                                </div>
                            </div>
                        `,
                                )
                                .join("")
                            : '<p style="color: #95a5a6;">No communication history</p>'
                        }
                    </div>
                </div>
            </div>
            
            <!-- Churn Risk Chart -->
            <div style="margin-top: 20px; background: white; border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                <h4 style="margin: 0 0 15px 0; color: #2c3e50;">
                    <i class="fas fa-chart-line"></i> Customer Lifetime Value (CLV) Progression
                </h4>
                <div style="height: 250px;">
                    <canvas id="customer-360-clv-chart"></canvas>
                </div>
            </div>
        </div>
    `;

  // Render CLV progression chart
  if (purchaseHistory && purchaseHistory.length > 0) {
    renderCustomer360CLVChart(purchaseHistory);
  }

  // Add styles for the modal
  addCustomer360Styles();
}

// Render CLV chart for 360 profile
function renderEnhancedCustomer360Profile(data) {
  const {
    customer,
    preferences,
    communications,
    feedback,
    notes,
    churnRisk,
    clvHistory,
    purchases,
    segmentInfo,
  } = data;

  const content = document.getElementById("customer-360-content");
  if (!content) return;

  const tier = getCustomerTier(customer.loyaltyPoints || 0);
  const tierClass =
    tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
  const avgOrderValue =
    customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

  // Calculate satisfaction score
  const satisfactionScore =
    feedback.length > 0
      ? (
          feedback.reduce((sum, f) => sum + (f.rating || 0), 0) /
          feedback.length
        ).toFixed(1)
      : "No ratings";

  const riskColor =
    churnRisk?.risk_level === "high"
      ? "#e74c3c"
      : churnRisk?.risk_level === "medium"
        ? "#f39c12"
        : "#27ae60";

  // Tier icon based on tier
  const tierIcon =
    tier === "Gold"
      ? '<i class="fas fa-trophy" style="color: #f1c40f;"></i>'
      : tier === "Silver"
        ? '<i class="fas fa-medal" style="color: #bdc3c7;"></i>'
        : '<i class="fas fa-medal" style="color: #cd7f32;"></i>';

  content.innerHTML = `
        <div class="customer-360-container" onclick="event.stopPropagation()">
            <!-- Header -->
            <div class="customer-360-header" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 25px; border-radius: 12px; margin-bottom: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px;">
                    <div style="display: flex; align-items: center; gap: 20px;">
                        <div class="customer-avatar" style="width: 80px; height: 80px; background: rgba(255,255,255,0.2); border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                            <i class="fas fa-user" style="font-size: 40px;"></i>
                        </div>
                        <div>
                            <h2 style="margin: 0 0 5px 0;">${escapeHtml(customer.name)}</h2>
                            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                                <span class="tier-badge ${tierClass}" style="padding: 4px 12px;">${tierIcon} ${tier} Tier</span>
                                <span><i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "N/A")}</span>
                                <span><i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "N/A")}</span>
                                <span><i class="fas fa-calendar-alt"></i> Member since: ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <button class="btn btn-sm btn-light" onclick="showAddCustomerNote(${customer.id}); event.stopPropagation();" style="background: white; color: #667eea;">
                            <i class="fas fa-sticky-note"></i> Add Note
                        </button>
                        <button class="btn btn-sm btn-light" onclick="showCustomerFeedbackModal(${customer.id}); event.stopPropagation();" style="background: white; color: #667eea;">
                            <i class="fas fa-star"></i> Add Feedback
                        </button>
                        <button class="btn btn-sm btn-light" onclick="openCustomerEditModal(${customer.id}); event.stopPropagation();" style="background: white; color: #667eea;">
                            <i class="fas fa-edit"></i> Edit Profile
                        </button>
                    </div>
                </div>
            </div>
            
            <!-- Tab Navigation -->
            <div class="tab-navigation" onclick="event.stopPropagation()">
                <button class="tab-btn-360 active" data-tab="overview" onclick="switch360Tab('overview', event)">
                    <i class="fas fa-chart-pie"></i> Overview
                </button>
                <button class="tab-btn-360" data-tab="purchases" onclick="switch360Tab('purchases', event)">
                    <i class="fas fa-shopping-cart"></i> Purchase History
                </button>
                <button class="tab-btn-360" data-tab="preferences" onclick="switch360Tab('preferences', event)">
                    <i class="fas fa-heart"></i> Preferences
                </button>
                <button class="tab-btn-360" data-tab="feedback" onclick="switch360Tab('feedback', event)">
                    <i class="fas fa-star"></i> Feedback
                </button>
                <button class="tab-btn-360" data-tab="notes" onclick="switch360Tab('notes', event)">
                    <i class="fas fa-sticky-note"></i> Staff Notes
                </button>
                <button class="tab-btn-360" data-tab="analytics" onclick="switch360Tab('analytics', event)">
                    <i class="fas fa-chart-line"></i> CLV Analytics
                </button>
            </div>
            
            <!-- Tab: Overview -->
            <div id="tab-overview" class="customer-360-tab active" onclick="event.stopPropagation()">
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 20px;">
                    <div class="clv-stat-card" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                        <div style="font-size: 12px; opacity: 0.9;"><i class="fas fa-chart-line"></i> Lifetime Value</div>
                        <div style="font-size: 28px; font-weight: bold;">${formatPrice(customer.totalSpent || 0)}</div>
                    </div>
                    <div class="clv-stat-card" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                        <div style="font-size: 12px; opacity: 0.9;"><i class="fas fa-calendar-check"></i> Total Visits</div>
                        <div style="font-size: 28px; font-weight: bold;">${customer.visitCount || 0}</div>
                    </div>
                    <div class="clv-stat-card" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                        <div style="font-size: 12px; opacity: 0.9;"><i class="fas fa-chart-simple"></i> Avg Order Value</div>
                        <div style="font-size: 28px; font-weight: bold;">${formatPrice(avgOrderValue)}</div>
                    </div>
                    <div class="clv-stat-card" style="background: linear-gradient(135deg, #fa709a 0%, #fee140 100%); color: white; border-radius: 12px; padding: 20px; text-align: center;">
                        <div style="font-size: 12px; opacity: 0.9;"><i class="fas fa-star"></i> Loyalty Points</div>
                        <div style="font-size: 28px; font-weight: bold;">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                    </div>
                </div>
                
                <!-- Customer Info -->
                <div style="background: #f8f9fa; border-radius: 12px; padding: 15px; margin-bottom: 20px;">
                    <h4 style="margin: 0 0 10px 0;"><i class="fas fa-info-circle"></i> Customer Information</h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 10px;">
                        <div><strong><i class="fas fa-phone"></i> Phone:</strong> ${escapeHtml(customer.phone || "Not provided")}</div>
                        <div><strong><i class="fas fa-envelope"></i> Email:</strong> ${escapeHtml(customer.email || "Not provided")}</div>
                        <div><strong><i class="fas fa-birthday-cake"></i> Birthday:</strong> ${customer.birthday ? new Date(customer.birthday).toLocaleDateString() : "Not provided"}</div>
                        <div><strong><i class="fas fa-calendar-alt"></i> Member Since:</strong> ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</div>
                        <div><strong><i class="fas fa-tag"></i> Customer ID:</strong> #${customer.id}</div>
                        <div><strong><i class="fas fa-chart-line"></i> Customer Tier:</strong> ${tier}</div>
                    </div>
                </div>
                
                <!-- Churn Risk -->
                <div style="background: ${riskColor}15; border-radius: 12px; padding: 15px; border-left: 4px solid ${riskColor}; margin-bottom: 20px;">
                    <h4 style="margin: 0 0 10px 0;"><i class="fas fa-chart-line"></i> Churn Risk Analysis</h4>
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;">
                        <div>
                            <strong>Risk Level:</strong> <span style="color: ${riskColor};">${churnRisk?.risk_level || "Low"}</span>
                            <span style="margin-left: 15px;"><strong>Score:</strong> ${churnRisk?.risk_score || 0}%</span>
                            ${churnRisk?.days_since_last_visit ? `<span style="margin-left: 15px;"><strong>Last visit:</strong> ${churnRisk.days_since_last_visit} days ago</span>` : ""}
                        </div>
                        <div class="recommendations" style="margin-top: 10px; font-size: 13px;">
                            <i class="fas fa-lightbulb"></i> ${churnRisk?.recommendations || "Customer is active - maintain good service"}
                        </div>
                    </div>
                </div>
            </div>
            
            <!-- Tab: Purchase History -->
            <div id="tab-purchases" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="overflow-x: auto; max-height: 400px;">
                    <table class="data-table" style="width: 100%; border-collapse: collapse;">
                        <thead>
                            <tr style="background: #f8f9fa;">
                                <th style="padding: 10px; text-align: left;"><i class="fas fa-calendar"></i> Date</th>
                                <th style="padding: 10px; text-align: right;"><i class="fas fa-money-bill-wave"></i> Amount</th>
                                <th style="padding: 10px; text-align: center;"><i class="fas fa-receipt"></i> Items</th>
                                <th style="padding: 10px; text-align: center;"><i class="fas fa-credit-card"></i> Payment</th>
                                <th style="padding: 10px; text-align: right;"><i class="fas fa-chart-line"></i> Running CLV</th>
                            </table>
                        </thead>
                        <tbody id="purchase-history-table">
                            ${renderPurchaseHistoryTable(purchases, clvHistory)}
                        </tbody>
                    </table>
                </div>
            </div>
            
            <!-- Tab: Preferences -->
            <div id="tab-preferences" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="background: white; border-radius: 12px; padding: 20px;">
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px;">
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-heart"></i> Favorite Items</h4>
                            <div id="fav-items-list">
                                ${
                                  preferences.favorite_items &&
                                  preferences.favorite_items.length
                                    ? preferences.favorite_items
                                        .map(
                                          (i) =>
                                            `<span class="badge-info" style="display: inline-block; background: #e3f2fd; color: #1976d2; padding: 4px 10px; border-radius: 12px; margin: 2px;"><i class="fas fa-utensils"></i> ${escapeHtml(i)}</span>`,
                                        )
                                        .join(" ")
                                    : '<p style="color: #95a5a6;"><i class="fas fa-info-circle"></i> No favorite items recorded</p>'
                                }
                            </div>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-tag"></i> Favorite Category</h4>
                            <p>${preferences.favorite_category ? `<i class="fas fa-utensils"></i> ${escapeHtml(preferences.favorite_category)}` : '<span style="color: #95a5a6;"><i class="fas fa-info-circle"></i> Not specified</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-wheelchair"></i> Dietary Restrictions</h4>
                            <p>${preferences.dietary_restrictions ? `<i class="fas fa-exclamation-triangle" style="color: #e74c3c;"></i> ${escapeHtml(preferences.dietary_restrictions)}` : '<span style="color: #95a5a6;"><i class="fas fa-check-circle"></i> None</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-chair"></i> Seating Preference</h4>
                            <p>${preferences.seating_preference ? `<i class="fas fa-chair"></i> ${escapeHtml(preferences.seating_preference)}` : '<span style="color: #95a5a6;"><i class="fas fa-info-circle"></i> Not specified</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-credit-card"></i> Preferred Payment</h4>
                            <p>${preferences.preferred_payment_method ? `<i class="fas fa-credit-card"></i> ${escapeHtml(preferences.preferred_payment_method)}` : '<span style="color: #95a5a6;"><i class="fas fa-info-circle"></i> Not specified</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-envelope"></i> Newsletter Opt-in</h4>
                            <p>${preferences.newsletter_opt_in ? '<i class="fas fa-check-circle" style="color: #27ae60;"></i> Yes' : '<i class="fas fa-times-circle" style="color: #e74c3c;"></i> No'}</p>
                        </div>
                    </div>
                    <div style="margin-top: 20px;">
                        <h4 style="margin: 0 0 10px 0;"><i class="fas fa-comment-dots"></i> Special Notes</h4>
                        <p>${preferences.special_notes ? `<i class="fas fa-sticky-note"></i> ${escapeHtml(preferences.special_notes)}` : '<span style="color: #95a5a6;"><i class="fas fa-info-circle"></i> No special notes</span>'}</p>
                    </div>
                </div>
            </div>
            
            <!-- Tab: Feedback -->
            <div id="tab-feedback" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="max-height: 400px; overflow-y: auto;">
                    ${renderFeedbackList(feedback)}
                </div>
            </div>
            
            <!-- Tab: Staff Notes -->
            <div id="tab-notes" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="margin-bottom: 15px;">
                    <button class="btn btn-primary btn-sm" onclick="showAddCustomerNote(${customer.id}); event.stopPropagation();">
                        <i class="fas fa-plus"></i> Add Note
                    </button>
                </div>
                <div style="max-height: 400px; overflow-y: auto;">
                    ${renderStaffNotesList(notes)}
                </div>
            </div>
            
            <!-- Tab: CLV Analytics -->
            <div id="tab-analytics" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="height: 300px; margin-bottom: 20px;">
                    <canvas id="clv-progression-chart-360"></canvas>
                </div>
                <div class="clv-insights" style="background: #e8f5e9; border-radius: 12px; padding: 15px;">
                    <h4 style="margin: 0 0 10px 0;"><i class="fas fa-lightbulb" style="color: #f39c12; margin-right: 10px;"></i> CLV Insights</h4>
                    <ul style="margin: 0; padding-left: 0; list-style: none;">
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-chart-line" style="color: #27ae60; width: 22px;"></i>
                            <strong>Total lifetime value:</strong> ${formatPrice(customer.totalSpent || 0)}
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-chart-simple" style="color: #3498db; width: 22px;"></i>
                            <strong>Average order value:</strong> ${formatPrice(avgOrderValue)}
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            ${
                              (customer.loyaltyPoints || 0) >= 1000
                                ? '<i class="fas fa-trophy" style="color: #f1c40f; width: 22px;"></i> Gold tier customer - 10% discount on all orders'
                                : (customer.loyaltyPoints || 0) >= 500
                                  ? '<i class="fas fa-medal" style="color: #bdc3c7; width: 22px;"></i> Silver tier - 5% discount on all orders'
                                  : '<i class="fas fa-medal" style="color: #cd7f32; width: 22px;"></i> Bronze tier - Keep spending to unlock discounts!'
                            }
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-bullseye" style="color: #e74c3c; width: 22px;"></i>
                            ${calculateNextTierMessage(customer.loyaltyPoints || 0)}
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-star" style="color: #f1c40f; width: 22px;"></i>
                            Customer satisfaction: ${satisfactionScore}/5 stars
                            ${satisfactionScore !== "No ratings" ? `<span style="margin-left: 5px;">${"★".repeat(Math.floor(parseFloat(satisfactionScore)))}${"☆".repeat(5 - Math.floor(parseFloat(satisfactionScore)))}</span>` : ""}
                        </li>
                    </ul>
                </div>
            </div>
        </div>
    `;

  // Render CLV chart if data exists
  if (clvHistory && clvHistory.length > 0) {
    setTimeout(() => {
      renderCustomer360CLVChartEnhanced(clvHistory);
    }, 200);
  }
}

// Helper function for next tier message
function calculateNextTierMessage(points) {
  if (points < 500) {
    const needed = 500 - points;
    const spendNeeded = needed * 100;
    return `<i class="fas fa-rocket"></i> ${needed} more points to reach Silver tier (5% discount) - Spend about ${formatPrice(spendNeeded)} more!`;
  } else if (points < 1000) {
    const needed = 1000 - points;
    const spendNeeded = needed * 100;
    return `<i class="fas fa-rocket"></i> ${needed} more points to reach Gold tier (10% discount) - Spend about ${formatPrice(spendNeeded)} more!`;
  }
  return '<i class="fas fa-trophy" style="color: #f1c40f;"></i> You\'ve reached the highest tier! Enjoy 10% off on all orders.';
}

function renderPurchaseHistoryTable(purchases, clvHistory) {
  if (!purchases || purchases.length === 0) {
    return '<tr class="empty-row"><td colspan="5" style="text-align: center; padding: 40px; color: #95a5a6;">No purchase history available</td></tr>';
  }

  // Create a map of purchase dates to CLV values
  const clvMap = {};
  if (clvHistory && clvHistory.length > 0) {
    clvHistory.forEach((item) => {
      const date = new Date(item.date).toLocaleDateString();
      clvMap[date] = item.clv;
    });
  }

  let html = "";
  purchases.forEach((p) => {
    const purchaseDate = new Date(
      p.purchase_date || p.date,
    ).toLocaleDateString();
    const runningClv = clvMap[purchaseDate] || p.running_clv || 0;
    html += `
            <tr>
                <td style="padding: 10px;">${purchaseDate}</td>
                <td style="padding: 10px; text-align: right; font-weight: bold;">${formatPrice(p.amount)}</td>
                <td style="padding: 10px; text-align: center;">${p.item_count || p.items?.length || "N/A"}</td>
                <td style="padding: 10px; text-align: center;">${p.payment_method || "Cash"}</td>
                <td style="padding: 10px; text-align: right; color: #27ae60;">${formatPrice(runningClv)}</td>
            </tr>
        `;
  });
  return html;
}

function renderFeedbackList(feedback) {
  if (!feedback || feedback.length === 0) {
    return '<div style="text-align: center; padding: 40px; color: #95a5a6;">No feedback recorded</div>';
  }

  let html = "";
  feedback.forEach((f) => {
    const stars = "★".repeat(f.rating) + "☆".repeat(5 - f.rating);
    html += `
            <div class="feedback-item" style="background: #f8f9fa; padding: 12px; margin-bottom: 10px; border-radius: 8px; border-left: 4px solid ${f.rating >= 4 ? "#27ae60" : f.rating <= 2 ? "#e74c3c" : "#f39c12"};">
                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                    <span style="color: #f39c12; font-size: 14px;">${stars}</span>
                    <span style="font-size: 11px; color: #7f8c8d;">${new Date(f.created_at).toLocaleDateString()}</span>
                </div>
                <p style="margin: 5px 0; font-size: 13px;">${escapeHtml(f.comment || "No comment")}</p>
                <small style="color: #95a5a6;">Category: ${escapeHtml(f.category || "general")}</small>
                ${f.response ? `<div style="margin-top: 8px; padding: 8px; background: #e8f5e9; border-radius: 6px;"><strong>Response:</strong> ${escapeHtml(f.response)}</div>` : ""}
            </div>
        `;
  });
  return html;
}

function renderStaffNotesList(notes) {
  if (!notes || notes.length === 0) {
    return '<div style="text-align: center; padding: 40px; color: #95a5a6;">No staff notes yet. Click "Add Note" to create one.</div>';
  }

  let html = "";
  notes.forEach((note) => {
    const categoryIcon =
      note.category === "allergy"
        ? "⚠️"
        : note.category === "special_occasion"
          ? "🎂"
          : note.category === "preference"
            ? "❤️"
            : note.category === "complaint"
              ? "💬"
              : "📝";

    const categoryClass =
      note.category === "allergy"
        ? "allergy"
        : note.category === "special_occasion"
          ? "special_occasion"
          : "";

    html += `
            <div class="note-item" style="background: #f8f9fa; padding: 12px; margin-bottom: 10px; border-radius: 8px; border-left: 3px solid ${note.category === "allergy" ? "#e74c3c" : note.category === "special_occasion" ? "#f1c40f" : "#3498db"};">
                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                    <span><i class="fas fa-user"></i> ${escapeHtml(note.staff_name || "Staff")}</span>
                    <span style="font-size: 11px; color: #7f8c8d;">${new Date(note.visit_date || note.created_at).toLocaleDateString()}</span>
                </div>
                <div style="margin-top: 8px; font-size: 13px;">
                    ${categoryIcon} ${escapeHtml(note.note)}
                </div>
                ${note.category ? `<small style="color: #95a5a6; margin-top: 5px; display: block;">Category: ${escapeHtml(note.category)}</small>` : ""}
            </div>
        `;
  });
  return html;
}

function renderCustomer360CLVChartEnhanced(clvHistory) {
  const canvas = document.getElementById("clv-progression-chart-360");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  if (window.clvChart360) {
    window.clvChart360.destroy();
  }

  const labels = clvHistory.map((h) => new Date(h.date).toLocaleDateString());
  const data = clvHistory.map((h) => h.clv);

  window.clvChart360 = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Customer Lifetime Value (KSh)",
          data: data,
          borderColor: "#3498db",
          backgroundColor: "rgba(52, 152, 219, 0.1)",
          borderWidth: 3,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#3498db",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 5,
          pointHoverRadius: 7,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        tooltip: {
          callbacks: {
            label: (context) => `CLV: ${formatPrice(context.raw)}`,
          },
        },
        legend: {
          position: "top",
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: "Customer Lifetime Value (KSh)",
          },
          ticks: {
            callback: (v) => formatPrice(v),
          },
        },
        x: {
          title: {
            display: true,
            text: "Purchase Date",
          },
        },
      },
    },
  });
}

function switch360Tab(tabName, event) {
  // Prevent event bubbling to parent modal
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }

  console.log("Switching to tab:", tabName);

  // Update tab buttons
  document.querySelectorAll(".tab-btn-360").forEach((btn) => {
    btn.classList.remove("active");
  });

  const activeBtn = document.querySelector(
    `.tab-btn-360[data-tab="${tabName}"]`,
  );
  if (activeBtn) {
    activeBtn.classList.add("active");
  }

  // Update tab content
  document.querySelectorAll(".customer-360-tab").forEach((tab) => {
    tab.classList.remove("active");
  });

  const activeTab = document.getElementById(`tab-${tabName}`);
  if (activeTab) {
    activeTab.classList.add("active");
  }
}

// Show add customer note modal
function showAddCustomerNote(customerId) {
  // First, ensure any open modals are properly layered
  const noteModal = document.getElementById("customer-note-modal");
  if (noteModal) {
    noteModal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(noteModal);
  }

  document.getElementById("note-customer-id").value = customerId;
  document.getElementById("customer-note-text").value = "";
  document.getElementById("customer-note-category").value = "general";
}

function closeCustomerNoteModal() {
  const modal = document.getElementById("customer-note-modal");
  if (modal) {
    modal.style.display = "none";
  }
}

// Save customer note
async function saveCustomerNote() {
  const customerId = document.getElementById("note-customer-id").value;
  const note = document.getElementById("customer-note-text").value.trim();
  const category = document.getElementById("customer-note-category").value;

  if (!note) {
    showNotification("Please enter a note", "error");
    return;
  }

  const staffName = currentUser?.name || "System";

  // Save to API
  try {
    const response = await fetch(`/api/customers/${customerId}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        note: note,
        category: category,
        staff_name: staffName,
      }),
    });

    const data = await response.json();
    if (data.success) {
      closeCustomerNoteModal();
      showNotification("Note added successfully", "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    // Fallback to localStorage
    const newNote = {
      id: Date.now(),
      customer_id: parseInt(customerId),
      staff_name: staffName,
      note: note,
      category: category,
      visit_date: new Date().toISOString(),
    };
    const existingNotes = JSON.parse(
      localStorage.getItem(`customer_notes_${customerId}`) || "[]",
    );
    existingNotes.unshift(newNote);
    localStorage.setItem(
      `customer_notes_${customerId}`,
      JSON.stringify(existingNotes),
    );
    closeCustomerNoteModal();
    showNotification("Note saved locally", "warning");
  }

  // Refresh the 360 modal if open
  if (
    currentCustomer360Data &&
    currentCustomer360Data.customer.id === parseInt(customerId)
  ) {
    await openCustomer360(parseInt(customerId));
  }
}

// Show customer feedback modal
function showCustomerFeedbackModal(customerId) {
  // First, ensure any open modals are properly layered
  const feedbackModal = document.getElementById("customer-feedback-modal");
  if (feedbackModal) {
    feedbackModal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(feedbackModal);
  }

  document.getElementById("feedback-customer-id").value = customerId;
  document.getElementById("feedback-order-id").value = "";
  document.getElementById("feedback-rating").value = "0";
  document.getElementById("feedback-comment").value = "";
  document.getElementById("feedback-category").value = "overall";

  // Reset star ratings
  const stars = document.querySelectorAll(
    "#customer-feedback-modal .rating-input i",
  );
  if (stars) {
    stars.forEach((star) => {
      star.className = "far fa-star";
      star.style.color = "#bdc3c7";
    });
  }
}

function closeCustomerFeedbackModal() {
  const modal = document.getElementById("customer-feedback-modal");
  if (modal) {
    modal.style.display = "none";
  }
}

// Set rating for feedback
function setRating(rating) {
  document.getElementById("feedback-rating").value = rating;

  document
    .querySelectorAll("#customer-feedback-modal .rating-input i")
    .forEach((star, index) => {
      if (index < rating) {
        star.className = "fas fa-star";
        star.style.color = "#f1c40f";
      } else {
        star.className = "far fa-star";
        star.style.color = "#bdc3c7";
      }
    });
}

// Save customer feedback
async function saveCustomerFeedback() {
  const customerId = document.getElementById("feedback-customer-id").value;
  const rating = parseInt(document.getElementById("feedback-rating").value);
  const comment = document.getElementById("feedback-comment").value.trim();
  const category = document.getElementById("feedback-category").value;
  const orderId = document.getElementById("feedback-order-id").value;

  if (rating === 0) {
    showNotification("Please select a rating", "error");
    return;
  }

  const newFeedback = {
    id: Date.now(),
    customer_id: parseInt(customerId),
    order_id: orderId || null,
    rating: rating,
    comment: comment,
    category: category,
    created_at: new Date().toISOString(),
  };

  // Save to localStorage
  const existingFeedback = JSON.parse(
    localStorage.getItem(`customer_feedback_${customerId}`) || "[]",
  );
  existingFeedback.unshift(newFeedback);
  localStorage.setItem(
    `customer_feedback_${customerId}`,
    JSON.stringify(existingFeedback),
  );

  closeCustomerFeedbackModal();
  showNotification("Thank you for your feedback!", "success");

  // Refresh the 360 modal if open
  if (
    currentCustomer360Data &&
    currentCustomer360Data.customer.id === parseInt(customerId)
  ) {
    await openCustomer360(parseInt(customerId));
  }
}

// Export Customer 360 report
function exportCustomer360Report() {
  if (!currentCustomer360Data) return;

  const { customer, preferences, feedback, notes, churnRisk, purchaseHistory } =
    currentCustomer360Data;

  const report = {
    exportDate: new Date().toISOString(),
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      totalSpent: customer.totalSpent,
      loyaltyPoints: customer.loyaltyPoints,
      visitCount: customer.visitCount,
      memberSince: customer.createdAt || customer.created_at,
    },
    preferences: preferences,
    feedback: feedback,
    staffNotes: notes,
    churnRisk: churnRisk,
    purchaseHistory: purchaseHistory,
    summary: {
      avgOrderValue:
        customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0,
      tier: getCustomerTier(customer.loyaltyPoints || 0),
      satisfactionScore:
        feedback.length > 0
          ? (
              feedback.reduce((sum, f) => sum + (f.rating || 0), 0) /
              feedback.length
            ).toFixed(1)
          : "No ratings",
    },
  };

  const blob = new Blob([JSON.stringify(report, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `customer-360-${customer.name.replace(/\s/g, "_")}-${new Date().toISOString().split("T")[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);

  showNotification("Customer 360 report exported", "success");
}

// Print Customer 360 report
function printCustomer360Report() {
  const content = document.getElementById("customer-360-content");
  if (!content) return;

  const printWindow = window.open("", "_blank", "width=1000,height=800");
  if (!printWindow) {
    showNotification("Please allow pop-ups for this site", "warning");
    return;
  }

  printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Customer 360° Report</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 40px; }
                h1 { color: #2c3e50; border-bottom: 2px solid #3498db; padding-bottom: 10px; }
                .header { text-align: center; margin-bottom: 30px; }
                .section { margin-bottom: 30px; page-break-inside: avoid; }
                .section h2 { background: #f8f9fa; padding: 10px; border-left: 4px solid #3498db; }
                table { width: 100%; border-collapse: collapse; margin: 10px 0; }
                th, td { padding: 8px; border: 1px solid #ddd; text-align: left; }
                th { background: #34495e; color: white; }
                .footer { margin-top: 40px; text-align: center; color: #7f8c8d; font-size: 12px; }
                @media print {
                    body { margin: 20px; }
                    button { display: none; }
                }
            </style>
        </head>
        <body>
            <div class="header">
                <h1>Customer 360° Profile Report</h1>
                <p>Generated on: ${new Date().toLocaleString()}</p>
            </div>
            <div class="section">
                ${content.innerHTML}
            </div>
            <div class="footer">
                <p>${document.getElementById("restaurant-name-display")?.textContent || "Restaurant POS"}</p>
                <p>Customer 360° Profile - Complete Customer View</p>
            </div>
        </body>
        </html>
    `);
  printWindow.document.close();
  printWindow.print();
}

// Add CSS for customer 360
function addCustomer360Styles() {
  if (document.getElementById("customer-360-styles")) return;

  const style = document.createElement("style");
  style.id = "customer-360-styles";
  style.textContent = `
        .customer-360-header {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        }
        .customer-360-container .stat-card {
            background: white;
            border-radius: 12px;
            padding: 15px;
            text-align: center;
            box-shadow: 0 2px 8px rgba(0,0,0,0.08);
        }
        .customer-360-container .badge-info {
            background: #e3f2fd;
            color: #1976d2;
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
            display: inline-block;
            margin: 2px;
        }
        .customer-360-container .badge-secondary {
            background: #ecf0f1;
            color: #7f8c8d;
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
        }
        .customer-360-container .badge-success {
            background: #e8f5e9;
            color: #27ae60;
        }
        .rating-input i {
            cursor: pointer;
            transition: all 0.2s;
        }
        .rating-input i:hover {
            transform: scale(1.2);
        }
    `;
  document.head.appendChild(style);
}

// Update the customer management table to include 360° button
function updateCustomersTableWith360() {
  // Override the renderCustomersTable function to add 360 button
  const originalRender = window.renderCustomersTable;
  window.renderCustomersTable = function () {
    originalRender();

    // Add 360 button to each row
    setTimeout(() => {
      const rows = document.querySelectorAll("#customers-table-body tr");
      rows.forEach((row) => {
        const actionsCell = row.querySelector(".action-buttons");
        if (actionsCell && !actionsCell.querySelector(".customer-360-btn")) {
          const customerLink = row.querySelector(
            "td:first-child .customer-name",
          );
          if (customerLink) {
            // Try to extract customer ID from onclick or data attribute
            const editBtn = actionsCell.querySelector(".btn-primary");
            if (editBtn) {
              const onclickAttr = editBtn.getAttribute("onclick");
              const match = onclickAttr?.match(/editCustomer\((\d+)\)/);
              if (match) {
                const customerId = match[1];
                const btn360 = document.createElement("button");
                btn360.className = "btn-sm btn-info customer-360-btn";
                btn360.setAttribute("data-customer-id", customerId);
                btn360.setAttribute(
                  "onclick",
                  `openCustomer360(${customerId})`,
                );
                btn360.innerHTML = '<i class="fas fa-chart-pie"></i> 360°';
                btn360.title = "View Complete Customer Profile";
                actionsCell.insertBefore(btn360, editBtn.nextSibling);
              }
            }
          }
        }
      });
    }, 100);
  };
}

// Call this after DOM loads
document.addEventListener("DOMContentLoaded", function () {
  setTimeout(updateCustomersTableWith360, 1000);
});

// =============================================
// MODAL STACKING MANAGEMENT
// =============================================

// Track open modals
let openModals = [];

function openModalWithStack(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;

  modal.style.display = "flex";
  // Layer above whatever is already open (single source of truth: bringModalToFront)
  bringModalToFront(modal);

  // Add to stack
  openModals.push(modalId);

  // Prevent body scroll
  document.body.style.overflow = "hidden";

  console.log(`📂 Modal opened: ${modalId} (z-index: ${modal.style.zIndex})`);
}

function closeModalWithStack(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.style.display = "none";
  }

  // Remove from stack
  const index = openModals.indexOf(modalId);
  if (index !== -1) {
    openModals.splice(index, 1);
  }

  // Restore body scroll if no modals left
  if (openModals.length === 0) {
    document.body.style.overflow = "";
  }

  console.log(`📂 Modal closed: ${modalId}`);
}

// Override all modal open functions to use stacking
function initModalStacking() {
  // Override generic modal open functions
  const modalTriggers = document.querySelectorAll(
    "[onclick*='Modal'], [data-modal-open]",
  );

  // Add escape key handler for stacked modals
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && openModals.length > 0) {
      const topModal = openModals[openModals.length - 1];
      const modalElement = document.getElementById(topModal);
      if (modalElement) {
        modalElement.style.display = "none";
        openModals.pop();
      }
      if (openModals.length === 0) {
        document.body.style.overflow = "";
      }
    }
  });

  // Handle clicks outside modal content
  document.addEventListener("click", function (event) {
    if (event.target.classList.contains("modal") && openModals.length > 0) {
      const topModalId = openModals[openModals.length - 1];
      if (event.target.id === topModalId) {
        closeModalWithStack(topModalId);
      }
    }
  });
}

// Call init on DOM load
document.addEventListener("DOMContentLoaded", function () {
  initModalStacking();
});

function openCustomerEditModal(customerId) {
  // Find the customer
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  // Populate the edit form
  document.getElementById("customer-id").value = customer.id;
  document.getElementById("customer-name").value = customer.name || "";
  document.getElementById("customer-phone").value = customer.phone || "";
  document.getElementById("customer-email").value = customer.email || "";
  document.getElementById("customer-birthday").value = customer.birthday || "";
  document.getElementById("customer-points").value =
    customer.loyaltyPoints || 0;
  document.getElementById("loyalty-points-group").style.display = "block";
  document.getElementById("customer-modal-title").textContent = "Edit Customer";

  // Get the customer modal
  const modal = document.getElementById("customer-modal");
  if (modal) {
    // Layer on top of the 360 modal
    modal.style.display = "flex";
    bringModalToFront(modal);

    // Add a class to identify this modal came from 360 view
    modal.setAttribute("data-from-360", "true");
  }

  // Prevent any user modal from opening
  const userModal = document.getElementById("user-management-modal");
  const editUserModal = document.getElementById("edit-user-modal");
  if (userModal && userModal.style.display === "flex") {
    userModal.style.display = "none";
  }
  if (editUserModal && editUserModal.style.display === "flex") {
    editUserModal.style.display = "none";
  }
}

// Also update the closeCustomerModal function to handle returning to 360
const originalCloseCustomerModal = window.closeCustomerModal;
window.closeCustomerModal = function () {
  const modal = document.getElementById("customer-modal");
  const from360 = modal?.getAttribute("data-from-360") === "true";

  if (modal) {
    modal.style.display = "none";
    modal.removeAttribute("data-from-360");
  }

  // If this came from 360 modal, keep the 360 modal open
  // Don't call any other close functions

  // Clear form
  document.getElementById("customer-id").value = "";
  document.getElementById("customer-name").value = "";
  document.getElementById("customer-phone").value = "";
  document.getElementById("customer-email").value = "";
  document.getElementById("customer-birthday").value = "";
  document.getElementById("customer-points").value = "0";
  document.getElementById("loyalty-points-group").style.display = "none";
};

// =============================================
// CUSTOMER NOTES PANEL - POS INTEGRATION
// =============================================

// Toggle customer notes panel when customer is selected
function toggleCustomerNotesPanel() {
  const panel = document.getElementById("customer-notes-panel");
  if (panel) {
    if (panel.style.display === "none" || panel.style.display === "") {
      panel.style.display = "block";
    } else {
      panel.style.display = "none";
    }
  }
}

function showNotesPanel() {
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "block";
}

function hideNotesPanel() {
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "none";
}

// Load customer notes and preferences when customer is selected
async function loadCustomerNotesAndPreferences(customerId) {
  try {
    // Fetch customer preferences
    const prefResponse = await fetch(
      `/api/customers/${customerId}/preferences`,
      {
        credentials: "include",
      },
    );
    const prefData = await prefResponse.json();

    // Fetch recent notes
    const notesResponse = await fetch(`/api/customers/${customerId}/notes`, {
      credentials: "include",
    });
    const notesData = await notesResponse.json();

    // Fetch feedback/warnings
    const feedbackResponse = await fetch(
      `/api/customers/${customerId}/feedback`,
      {
        credentials: "include",
      },
    );
    const feedbackData = await feedbackResponse.json();

    renderCustomerNotesPanel(
      customerId,
      prefData.preferences || {},
      notesData.notes || [],
      feedbackData.feedback || [],
    );
  } catch (error) {
    console.error("Error loading customer notes:", error);
    // Try localStorage fallback
    loadLocalCustomerNotes(customerId);
  }
}

// Load from localStorage fallback
function loadLocalCustomerNotes(customerId) {
  const preferences = JSON.parse(
    localStorage.getItem(`customer_preferences_${customerId}`) || "{}",
  );
  const notes = JSON.parse(
    localStorage.getItem(`customer_notes_${customerId}`) || "[]",
  );
  const feedback = JSON.parse(
    localStorage.getItem(`customer_feedback_${customerId}`) || "[]",
  );

  renderCustomerNotesPanel(customerId, preferences, notes, feedback);
}

// Render the customer notes panel
function renderCustomerNotesPanel(customerId, preferences, notes, feedback) {
  const warningsContainer = document.getElementById("customer-warnings");
  const preferencesContainer = document.getElementById("customer-preferences");
  const notesList = document.getElementById("recent-notes-list");

  // Show panel
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "block";

  // Render Warnings (Allergies, Dietary Restrictions)
  let warningsHtml = "";
  if (preferences.dietary_restrictions) {
    warningsHtml += `
            <div class="warning-item">
                <i class="fas fa-exclamation-triangle"></i>
                <span><strong>Dietary:</strong> ${escapeHtml(preferences.dietary_restrictions)}</span>
            </div>
        `;
  }

  // Check feedback for negative patterns
  const negativeFeedback = feedback.filter((f) => f.rating <= 2);
  if (negativeFeedback.length > 0) {
    warningsHtml += `
            <div class="warning-item">
                <i class="fas fa-frown"></i>
                <span><strong>Recent complaints:</strong> ${negativeFeedback.length} low ratings</span>
            </div>
        `;
  }

  // Check for allergies
  if (preferences.allergies) {
    warningsHtml += `
            <div class="warning-item">
                <i class="fas fa-allergies"></i>
                <span><strong>Allergies:</strong> ${escapeHtml(preferences.allergies)}</span>
            </div>
        `;
  }

  warningsContainer.innerHTML =
    warningsHtml ||
    '<div class="warning-item" style="opacity: 0.6;"><i class="fas fa-check-circle"></i> No active warnings</div>';

  // Render Preferences
  let preferencesHtml = "";

  if (preferences.favorite_items && preferences.favorite_items.length > 0) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-heart"></i>
                <span><strong>Favorites:</strong> ${preferences.favorite_items.slice(0, 3).map(escapeHtml).join(", ")}</span>
            </div>
        `;
  }

  if (preferences.favorite_category) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-utensils"></i>
                <span><strong>Loves:</strong> ${escapeHtml(preferences.favorite_category)}</span>
            </div>
        `;
  }

  if (preferences.seating_preference) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-chair"></i>
                <span><strong>Seating:</strong> ${escapeHtml(preferences.seating_preference)}</span>
            </div>
        `;
  }

  if (preferences.special_notes) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-comment-dots"></i>
                <span><strong>Special:</strong> ${escapeHtml(preferences.special_notes)}</span>
            </div>
        `;
  }

  preferencesContainer.innerHTML =
    preferencesHtml ||
    '<div class="preference-item" style="opacity: 0.6;"><i class="fas fa-info-circle"></i> No special preferences</div>';

  // Render Recent Notes
  let notesHtml = "";
  const recentNotes = notes.slice(0, 5);

  if (recentNotes.length === 0) {
    notesHtml =
      '<div style="text-align: center; padding: 15px; color: #95a5a6;">No notes yet. Add a note above.</div>';
  } else {
    recentNotes.forEach((note) => {
      const categoryClass =
        note.category === "allergy"
          ? "allergy"
          : note.category === "special_occasion"
            ? "special_occasion"
            : "";

      const categoryIcon =
        note.category === "allergy"
          ? "⚠️"
          : note.category === "special_occasion"
            ? "🎂"
            : note.category === "preference"
              ? "❤️"
              : note.category === "complaint"
                ? "💬"
                : "📝";

      notesHtml += `
                <div class="recent-note-item ${categoryClass}">
                    <div class="note-meta">
                        <span><i class="fas fa-user"></i> ${escapeHtml(note.staff_name || "Staff")}</span>
                        <span>${new Date(note.visit_date || note.created_at).toLocaleDateString()}</span>
                    </div>
                    <div class="note-text">
                        ${categoryIcon} ${escapeHtml(note.note)}
                    </div>
                </div>
            `;
    });
  }

  notesList.innerHTML = notesHtml;
}

// Save quick note from POS panel
async function saveQuickCustomerNote() {
  if (!selectedCustomer) {
    showNotification("No customer selected", "warning");
    return;
  }

  const noteText = document.getElementById("quick-note-text").value.trim();
  const category = document.getElementById("quick-note-category").value;

  if (!noteText) {
    showNotification("Please enter a note", "error");
    return;
  }

  const staffName = currentUser?.name || "System";

  try {
    const response = await fetch(
      `/api/customers/${selectedCustomer.id}/notes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          note: noteText,
          category: category,
          staff_name: staffName,
        }),
      },
    );

    const data = await response.json();

    if (data.success) {
      // Clear input
      document.getElementById("quick-note-text").value = "";

      // Reload notes
      await loadCustomerNotesAndPreferences(selectedCustomer.id);

      showNotification("Note added successfully", "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    console.error("Error saving note:", error);

    // Fallback to localStorage
    const existingNotes = JSON.parse(
      localStorage.getItem(`customer_notes_${selectedCustomer.id}`) || "[]",
    );
    const newNote = {
      id: Date.now(),
      customer_id: selectedCustomer.id,
      staff_name: staffName,
      note: noteText,
      category: category,
      visit_date: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    existingNotes.unshift(newNote);
    localStorage.setItem(
      `customer_notes_${selectedCustomer.id}`,
      JSON.stringify(existingNotes),
    );

    document.getElementById("quick-note-text").value = "";
    loadLocalCustomerNotes(selectedCustomer.id);
    showNotification("Note saved locally", "warning");
  }
}

// Quick add note (called from panel)
function addQuickCustomerNote() {
  document.getElementById("quick-note-text").focus();
}

// Open customer 360 from POS
function openCustomer360FromPOS() {
  if (selectedCustomer) {
    openCustomer360(selectedCustomer.id);
  } else {
    showNotification("No customer selected", "warning");
  }
}

// Update selectCustomer to load notes
const enhancedSelectCustomer = window.selectCustomer;
window.selectCustomer = function (customerId) {
  enhancedSelectCustomer(customerId);

  if (selectedCustomer) {
    // Load notes and preferences asynchronously
    setTimeout(() => {
      loadCustomerNotesAndPreferences(selectedCustomer.id);
    }, 100);
  }
};

// Update removeCustomer to hide notes panel
const originalRemoveCustomer = window.removeCustomer;
window.removeCustomer = function () {
  originalRemoveCustomer();

  // Hide notes panel
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "none";
};

// Display loyalty tier info in cart
function updateLoyaltyTierDisplay() {
  if (!selectedCustomer) return;

  const points = selectedCustomer.loyaltyPoints || 0;
  const tier = getCustomerTier(points);
  const discount = calculateLoyaltyDiscount() * 100;

  const tierDisplayHtml = `
        <div class="loyalty-tier-badge" style="display: flex; align-items: center; gap: 8px; padding: 5px 10px; background: #f8f9fa; border-radius: 20px; margin-top: 5px;">
            <span class="tier-badge ${tier.toLowerCase()}">${tier}</span>
            <span style="font-size: 12px;">${discount}% off this order</span>
            <span style="font-size: 11px; color: #7f8c8d;">(${points} pts)</span>
        </div>
    `;

  const existingBadge = document.querySelector(".loyalty-tier-badge");
  if (existingBadge) existingBadge.remove();

  const customerSection = document.querySelector(".customer-section");
  if (customerSection) {
    customerSection.insertAdjacentHTML("beforeend", tierDisplayHtml);
  }
}

// =============================================
// SIDEBAR TOGGLE
// =============================================

(function initSidebarToggle() {
  document.addEventListener("DOMContentLoaded", function () {
    const sidebar = document.getElementById("main-sidebar");
    const toggleBtn = document.getElementById("sidebar-toggle-btn");
    const toggleIcon = toggleBtn ? toggleBtn.querySelector("i") : null;

    if (!sidebar || !toggleBtn) {
      console.warn("Sidebar or toggle button not found");
      return;
    }

    console.log("✅ Initializing sidebar toggle...");

    // Load saved state
    const isCollapsed = localStorage.getItem("sidebarCollapsed") === "true";

    // Function to update icon based on collapsed state
    function updateIcon(collapsed) {
      if (!toggleIcon) return;

      if (collapsed) {
        // Sidebar is collapsed - chevron should point RIGHT (to expand)
        toggleIcon.classList.remove("fa-chevron-left");
        toggleIcon.classList.add("fa-chevron-right");
        console.log("Icon changed to fa-chevron-right (collapsed)");
      } else {
        // Sidebar is expanded - chevron should point LEFT (to collapse)
        toggleIcon.classList.remove("fa-chevron-right");
        toggleIcon.classList.add("fa-chevron-left");
        console.log("Icon changed to fa-chevron-left (expanded)");
      }
    }

    // Apply initial state
    if (isCollapsed) {
      sidebar.classList.add("collapsed");
      updateIcon(true);
    } else {
      sidebar.classList.remove("collapsed");
      updateIcon(false);
    }

    // Toggle click handler
    toggleBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();

      console.log(
        "Toggle button clicked - before toggle, collapsed:",
        sidebar.classList.contains("collapsed"),
      );

      sidebar.classList.toggle("collapsed");
      const nowCollapsed = sidebar.classList.contains("collapsed");

      console.log("Sidebar now:", nowCollapsed ? "collapsed" : "expanded");

      // Update the icon based on new state
      updateIcon(nowCollapsed);

      // Save state
      localStorage.setItem("sidebarCollapsed", nowCollapsed);

      // Force window resize event to let charts adjust
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));

        // If on overview tab, refresh charts
        const overviewTab = document.getElementById("overview-tab");
        if (overviewTab && overviewTab.classList.contains("active")) {
          if (typeof updateCharts === "function") {
            updateCharts();
          }
          if (typeof renderTablesOverview === "function") {
            renderTablesOverview();
          }
        }
      }, 300);
    });

    // Keyboard shortcut: Ctrl/Cmd + B
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "b") {
        e.preventDefault();
        toggleBtn.click();
      }
    });

    console.log("✅ Sidebar toggle initialized successfully");
  });
})();

// ============================================
// MOBILE SIDEBAR FUNCTIONS
// ============================================
function toggleMobileSidebar() {
  const sidebar = document.getElementById("main-sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  if (!sidebar || !overlay) return;

  const isOpen = sidebar.classList.contains("mobile-open");
  if (isOpen) {
    sidebar.classList.remove("mobile-open");
    overlay.classList.remove("active");
    document.body.style.overflow = "";
  } else {
    sidebar.classList.add("mobile-open");
    overlay.classList.add("active");
    document.body.style.overflow = "hidden";
  }
}

function closeMobileSidebar() {
  const sidebar = document.getElementById("main-sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  if (!sidebar || !overlay) return;

  sidebar.classList.remove("mobile-open");
  overlay.classList.remove("active");
  document.body.style.overflow = "";
}

// Close mobile sidebar when a nav item is clicked
document.addEventListener("click", function (e) {
  if (e.target.closest(".nav-item")) {
    if (window.innerWidth <= 768) {
      closeMobileSidebar();
    }
  }
});

// Close mobile sidebar on escape key
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    closeMobileSidebar();
  }
});

// =============================================
// KENYA VAT COMPLIANT TAX CALCULATIONS
// =============================================
function calculateVATAmount(priceInKES) {
  const vatRate = parseFloat(
    document.getElementById("tax-rate-display")?.textContent || "16",
  );
  const vatFraction = vatRate / (100 + vatRate);
  return roundToPrecision(priceInKES * vatFraction, 2);
}

function calculateTaxableAmount(priceInKES) {
  const vatAmount = calculateVATAmount(priceInKES);
  return roundToPrecision(priceInKES - vatAmount, 2);
}

function calculateTotalAfterDiscount(subtotalKES, discountRate) {
  const vatAmount = calculateVATAmount(subtotalKES);
  const taxableAmount = subtotalKES - vatAmount;
  const discountAmount = roundToPrecision(taxableAmount * discountRate, 2);
  const afterDiscount = roundToPrecision(
    taxableAmount - discountAmount + vatAmount,
    2,
  );
  return {
    subtotal: subtotalKES,
    vatAmount: vatAmount,
    taxableAmount: taxableAmount,
    discountAmount: discountAmount,
    total: afterDiscount,
  };
}

function calculateTotalAfterAllDiscounts(
  subtotalKES,
  discountRate,
  pointsRedeemed = 0,
) {
  const vatAmount = calculateVATAmount(subtotalKES);
  const taxableAmount = subtotalKES - vatAmount;

  // Apply loyalty discount to taxable amount
  let afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - taxableAmount * discountRate,
    2,
  );

  // Apply points redemption to taxable amount only
  let afterPointsRedemption = Math.max(
    0,
    afterLoyaltyDiscount - pointsRedeemed,
  );

  // Add back the original VAT (hasn't changed)
  const total = roundToPrecision(afterPointsRedemption + vatAmount, 2);

  return {
    subtotal: subtotalKES,
    vatAmount: vatAmount,
    taxableAmount: taxableAmount,
    loyaltyDiscountAmount: roundToPrecision(taxableAmount * discountRate, 2),
    pointsDiscountAmount: pointsRedeemed,
    total: total,
  };
}

// =============================================
// DYNAMIC VAT CALCULATION (Reads from settings)
// =============================================

function getCurrentVATRate() {
  const rateElement = document.getElementById("tax-rate-display");
  let rate = 16.0; // Default

  if (rateElement) {
    const rateValue = parseFloat(rateElement.textContent);
    if (!isNaN(rateValue) && rateValue > 0) {
      rate = rateValue;
    }
  }

  // Also check if rate was changed via settings modal
  const taxSettingsInput = document.getElementById("tax-rate");
  if (taxSettingsInput && taxSettingsInput.value) {
    const settingsRate = parseFloat(taxSettingsInput.value);
    if (!isNaN(settingsRate) && settingsRate > 0) {
      rate = settingsRate;
    }
  }

  return rate;
}

function calculateDynamicVATAmount(priceInKES) {
  const vatRate = getCurrentVATRate();
  const vatFraction = vatRate / (100 + vatRate);
  return roundToPrecision(priceInKES * vatFraction, 2);
}

function calculateDynamicTaxableAmount(priceInKES) {
  const vatAmount = calculateDynamicVATAmount(priceInKES);
  return roundToPrecision(priceInKES - vatAmount, 2);
}

function refreshAllVATDisplays() {
  const vatRate = getCurrentVATRate();
  console.log(`🔄 Refreshing all displays with new VAT rate: ${vatRate}%`);

  // Update the tax rate display element
  const taxDisplay = document.getElementById("tax-rate-display");
  if (taxDisplay) {
    taxDisplay.textContent = vatRate;
  }

  // Update cart if there are items
  if (cart && cart.length > 0) {
    updateCartTotals();
  }

  // Update payment modal if open
  const paymentModal = document.getElementById("payment-modal");
  if (paymentModal && paymentModal.style.display === "flex") {
    updatePaymentModal();
  }

  // Update any open reports
  const reportsTab = document.getElementById("reports-tab");
  if (reportsTab && reportsTab.classList.contains("active")) {
    if (typeof generateReport === "function") {
      generateReport();
    }
  }

  // Update points conversion info everywhere
  const conversionInfos = document.querySelectorAll(".points-conversion-info");
  conversionInfos.forEach((info) => {
    info.innerHTML = `<i class="fas fa-info-circle"></i> 100 loyalty points = KSh 50 off your food subtotal (before ${vatRate}% VAT)`;
  });

  // Update taxable amount displays
  const taxableRows = document.querySelectorAll("[id$='-taxable-row']");
  if (cart.length > 0) {
    const subtotal = cart.reduce(
      (sum, item) => sum + (parseFloat(item.price) || 0),
      0,
    );
    const taxableAmount = calculateDynamicTaxableAmount(subtotal);
    taxableRows.forEach((row) => {
      const span = row.querySelector("span:last-child");
      if (span) span.textContent = formatPrice(taxableAmount);
    });
  }

  showNotification(`VAT rate updated to ${vatRate}%`, "info");
}

// Export for use in tax settings
window.refreshAllVATDisplays = refreshAllVATDisplays;

// Add event listener for tax rate changes in the settings modal
document.addEventListener("DOMContentLoaded", function () {
  // Monitor the tax rate input for changes
  const taxRateInput = document.getElementById("tax-rate");
  if (taxRateInput) {
    taxRateInput.addEventListener("change", function () {
      const newRate = parseFloat(this.value);
      if (!isNaN(newRate) && newRate > 0) {
        // Preview the change in the display
        const previewDisplay = document.getElementById("tax-rate-display");
        if (previewDisplay) {
          previewDisplay.textContent = newRate;
        }
        // Update any open carts/modals
        if (cart && cart.length > 0) {
          updateCartTotals();
        }
      }
    });
  }
});

// =============================================
// TABLE RESERVATION AND ORDER SESSION MANAGEMENT
// =============================================

let currentOrderSession = null;
let reservationKeepAliveInterval = null;
let currentReservationId = null;

/**
 * Generate a unique idempotency key for payment
 */
function generateIdempotencyKey() {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 15);
  const userId = currentUser?.id || "anonymous";
  return `${userId}_${timestamp}_${random}`;
}

/**
 * Reserve a table at the start of order building
 */
async function reserveTable(tableId, orderType) {
  if (orderType === "takeout" || orderType === "delivery") {
    return { success: true, orderType };
  }

  if (!tableId) {
    showNotification("Please select a table first", "warning");
    return { success: false };
  }

  // Generate order session ID
  currentOrderSession = `order_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  try {
    const response = await fetch(`/api/restaurant-tables/${tableId}/reserve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        order_session_id: currentOrderSession,
      }),
    });

    const data = await response.json();

    if (data.success) {
      currentReservationId = data.reservation_id;

      // Start keep-alive interval (every 12 minutes, since reservation lasts 15)
      if (reservationKeepAliveInterval) {
        clearInterval(reservationKeepAliveInterval);
      }

      reservationKeepAliveInterval = setInterval(
        async () => {
          await extendTableReservation(tableId, data.reservation_id);
        },
        12 * 60 * 1000,
      ); // 12 minutes

      showNotification(`Table reserved for 15 minutes`, "success");
      return {
        success: true,
        reservation_id: data.reservation_id,
        order_session_id: currentOrderSession,
      };
    } else {
      showNotification(data.error || "Could not reserve table", "error");
      return { success: false };
    }
  } catch (error) {
    console.error("Table reservation error:", error);
    showNotification("Error reserving table", "error");
    return { success: false };
  }
}

/**
 * Extend table reservation (keep-alive)
 */
async function extendTableReservation(tableId, reservationId) {
  if (!tableId || !reservationId) return;

  try {
    const response = await fetch(
      "/api/restaurant-tables/reservation/keep-alive",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          table_id: tableId,
          reservation_id: reservationId,
          order_session_id: currentOrderSession,
        }),
      },
    );

    const data = await response.json();

    if (!data.success && data.extended === false) {
      console.warn("Reservation extension failed, may expire soon");
    }
  } catch (error) {
    console.error("Keep-alive error:", error);
  }
}

/**
 * Release table reservation (on cancel or completion)
 */
async function releaseTableReservation(tableId, reservationId) {
  if (!tableId || !reservationId) return;

  if (reservationKeepAliveInterval) {
    clearInterval(reservationKeepAliveInterval);
    reservationKeepAliveInterval = null;
  }

  try {
    await fetch("/api/restaurant-tables/reservation/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        table_id: tableId,
        reservation_id: reservationId,
      }),
    });
  } catch (error) {
    console.error("Release reservation error:", error);
  }

  currentReservationId = null;
  currentOrderSession = null;
}

/**
 * Updated processPayment that reserves table first
 */
window.processPayment = function () {
  if (!currentUser) {
    showNotification(__("Please Login"), "error");
    return;
  }

  if (cart.length === 0) {
    showNotification(__("Cart is Empty"), "error");
    return;
  }

  // Validate cart items against menu
  const invalidItems = cart.filter((cartItem) => {
    return !menuItems.some(
      (menuItem) =>
        menuItem.id === cartItem.id || menuItem.name === cartItem.name,
    );
  });

  if (invalidItems.length > 0) {
    const itemNames = invalidItems.map((i) => i.name).join(", ");
    showNotification(
      `The following items are no longer available: ${itemNames}. Please remove them from your cart.`,
      "warning",
    );
    return;
  }

  // Check inventory
  const outOfStockItems = checkCartAgainstInventory();
  if (outOfStockItems.length > 0) {
    const items = outOfStockItems.join(", ");
    if (
      !confirm(
        __("Warning: Out of Stock") +
          ": " +
          items +
          "\n\n" +
          __("Continue Anyway"),
      )
    ) {
      return;
    }
  }

  // Reset selection state
  selectedOrderType = null;
  selectedSectionId = null;
  selectedTableId = null;
  selectedTableNumber = null;

  // Reset UI in modal
  const orderTypeBtns = document.querySelectorAll(".order-type-btn");
  if (orderTypeBtns) {
    orderTypeBtns.forEach((btn) => btn.classList.remove("active"));
  }

  const dineinSection = document.getElementById("dinein-section");
  if (dineinSection) dineinSection.style.display = "none";

  const selectedInfo = document.getElementById("selected-order-info");
  if (selectedInfo) selectedInfo.style.display = "none";

  const confirmBtn = document.getElementById("confirm-selection-btn");
  if (confirmBtn) confirmBtn.disabled = true;

  // Reset section dropdown
  const sectionSelect = document.getElementById("table-selection-section");
  if (sectionSelect) sectionSelect.value = "";

  const tablesGrid = document.getElementById("tables-selection-grid");
  if (tablesGrid)
    tablesGrid.innerHTML = '<div class="loading">Select a section first</div>';

  // Update order preview
  updateOrderPreviewInModal();

  // Load sections for table selection
  loadSectionsForSelection();

  // IMPORTANT: Show the table selection modal
  const modal = document.getElementById("table-selection-modal");
  if (modal) {
    modal.style.display = "flex";
    bringModalToFront(modal);
    console.log("✅ Table selection modal opened");
  } else {
    console.error("❌ Table selection modal not found in DOM");
    showNotification("Error: Table selection not available", "error");
  }
};

/**
 * Updated completePayment with idempotency and table confirmation
 */
const originalCompletePayment = window.completePayment;
window.completePayment = async function () {
  // Validate cart first
  if (cart.length === 0) {
    showNotification("Cart is empty", "error");
    return;
  }

  const submitBtn = document.getElementById("submit-payment-btn");
  if (submitBtn && submitBtn.disabled) {
    showNotification("Payment already in progress", "warning");
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML =
      '<i class="fas fa-spinner fa-spin"></i> Processing...';
  }

  // Get payment data
  const tableSelect = document.getElementById("table-select");
  const tableValue = tableSelect?.value || "1";
  const selectedOption = tableSelect?.options[tableSelect.selectedIndex];
  const tableNumber = selectedOption?.getAttribute("data-number");

  // Determine if this is dine-in with a real table ID
  let actualTableId = null;
  let tableDisplay = tableValue;

  if (
    tableValue !== "takeout" &&
    tableValue !== "delivery" &&
    !isNaN(parseInt(tableValue))
  ) {
    actualTableId = parseInt(tableValue);
    tableDisplay = tableNumber || tableValue;
  }

  // Calculate totals
  const subtotalKES = cart.reduce(
    (sum, item) => sum + (parseFloat(item.price) || 0),
    0,
  );
  const taxRate = parseFloat(
    document.getElementById("tax-rate-display")?.textContent || "16.0",
  );
  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = subtotalKES * discountRate;
  const vatFraction = taxRate / (100 + taxRate);
  const taxKES = (subtotalKES - loyaltyDiscountKES) * vatFraction;
  const totalKES = subtotalKES - loyaltyDiscountKES + taxKES + tipAmount;

  // Get points redemption info
  let pointsUsed = 0;
  let pointsRedeemedValue = 0;
  const usePointsCheckbox = document.getElementById("use-points-checkbox");
  if (usePointsCheckbox && usePointsCheckbox.checked && selectedCustomer) {
    pointsUsed =
      parseInt(document.getElementById("points-to-redeem-input")?.value) || 0;
    pointsRedeemedValue = pointsUsed * 0.5;
  }

  // Generate idempotency key (use saved or generate new)
  let idempotencyKey = localStorage.getItem("pendingPaymentKey");
  if (!idempotencyKey) {
    idempotencyKey = generateIdempotencyKey();
    localStorage.setItem("pendingPaymentKey", idempotencyKey);
  }

  // Build order object
  const order = {
    idempotencyKey: idempotencyKey,
    order_session_id: window.pendingReservation?.order_session_id || null,
    items: cart.map((item) => ({
      id: item.id,
      name: item.name,
      price: parseFloat(item.price) || 0,
      category: item.category,
    })),
    subtotal: subtotalKES,
    total: totalKES,
    tip: tipAmount,
    discount: loyaltyDiscountKES,
    paymentMethod: currentPaymentMethod,
    table: tableDisplay,
    table_id: actualTableId,
    reservation_id: window.pendingReservation?.reservation_id || null,
    staff: currentUser?.name,
    timestamp: new Date().toLocaleString(),
  };

  // Add customer info if selected
  if (selectedCustomer) {
    const pointsEarned = Math.floor(subtotalKES / 100);
    order.customer = {
      id: selectedCustomer.id,
      name: selectedCustomer.name,
      pointsEarned: pointsEarned,
      pointsUsed: pointsUsed,
    };
  }

  // Add cash payment details
  if (currentPaymentMethod === "cash") {
    const amountTendered = document.getElementById("amount-tendered");
    if (amountTendered) {
      const tenderedValue = parseFloat(amountTendered.value) || 0;
      order.tendered = tenderedValue;
      order.change = tenderedValue - totalKES;
    }
  }

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
      },
      credentials: "include",
      body: JSON.stringify(order),
    });

    const data = await response.json();

    if (data.success) {
      // Clear pending data
      localStorage.removeItem("pendingPaymentKey");

      // Close payment modal
      closePaymentModal();

      // Release reservation (payment succeeded, table will be occupied)
      if (window.pendingReservation?.reservation_id) {
        // Don't release - it will be converted to occupied
        if (reservationKeepAliveInterval) {
          clearInterval(reservationKeepAliveInterval);
          reservationKeepAliveInterval = null;
        }
      }

      // Print receipt
      setTimeout(() => {
        if (hardwareSettings.printer.autoPrintReceipt) {
          printReceipt(order);
        } else {
          printReceipt(order);
        }
      }, 500);

      // Add to kitchen
      addOrderToKitchen(order);

      // Clear cart
      clearCart();

      // Reset points redemption
      pointsRedeemed = 0;
      pointsUsed = 0;
      const pointsCheckbox = document.getElementById("use-points-checkbox");
      if (pointsCheckbox) pointsCheckbox.checked = false;

      // Refresh data
      await refreshData();

      // Update table display
      if (actualTableId) {
        await loadTables();
        renderTablesOverview();
      }

      // Show success message
      let successMsg = `✅ Payment successful! ${formatPrice(totalKES)} paid. Order #${data.order_id}`;
      if (order.customer?.pointsEarned > 0) {
        successMsg += ` You earned ${order.customer.pointsEarned} points!`;
      }
      showNotification(successMsg, "success");

      // Reset pending reservation
      window.pendingReservation = null;
      currentReservationId = null;
      currentOrderSession = null;
    } else {
      // Handle error - release reservation if needed
      if (window.pendingReservation?.reservation_id) {
        await releaseTableReservation(
          window.pendingReservation.table_id,
          window.pendingReservation.reservation_id,
        );
        window.pendingReservation = null;
      }

      if (data.error && data.error.includes("already processed")) {
        showNotification("This payment has already been processed.", "info");
        closePaymentModal();
        clearCart();
      } else {
        showNotification(
          data.error || "Payment failed. Please try again.",
          "error",
        );
      }
    }
  } catch (error) {
    console.error("Payment error:", error);

    // Don't release reservation on network error - keep it reserved
    showNotification(
      "Network error. Please check connection and try again.",
      "error",
    );
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML =
        '<i class="fas fa-credit-card"></i> Complete Payment';
    }

    // Clear idempotency key after some time (if successful, already cleared)
    setTimeout(() => {
      if (localStorage.getItem("pendingPaymentKey")) {
        // Keep it for retry
      }
    }, 5000);
  }
};

/**
 * Modified confirmTableSelection to include table locking
 */
window.confirmTableSelection = function () {
  console.log("confirmTableSelection called");

  if (selectedOrderType === "dine-in" && !selectedTableId) {
    showNotification("Please select a table", "warning");
    return;
  }

  if (!selectedOrderType) {
    showNotification("Please select Dine In, Takeout, or Delivery", "warning");
    return;
  }

  // Set the table select dropdown in the main POS
  const tableSelect = document.getElementById("table-select");
  const sectionSelect = document.getElementById("table-section-select");

  if (selectedOrderType === "dine-in" && selectedTableId) {
    const table = restaurantTables.find((t) => t.id === selectedTableId);
    if (table) {
      if (sectionSelect) sectionSelect.value = table.section_id;
      if (tableSelect) {
        tableSelect.value = selectedTableId;
        if (typeof onTableSelect === "function") onTableSelect();
      }
    }
  } else if (selectedOrderType === "takeout") {
    if (tableSelect) tableSelect.value = "takeout";
  } else if (selectedOrderType === "delivery") {
    if (tableSelect) tableSelect.value = "delivery";
  }

  // Close the table selection modal
  closeTableSelectionModal();

  // NOW open the payment modal directly (DON'T call processPayment again!)
  tipAmount = 0;
  currentPaymentMethod = "cash";
  updatePaymentModal();

  const paymentModal = document.getElementById("payment-modal");
  if (paymentModal) {
    paymentModal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(paymentModal);
    console.log("✅ Payment modal opened directly");
  }
};

/**
 * Add cleanup on page unload
 */
window.addEventListener("beforeunload", () => {
  if (currentReservationId && window.pendingReservation?.table_id) {
    // Use sendBeacon for reliable cleanup
    const data = JSON.stringify({
      table_id: window.pendingReservation.table_id,
      reservation_id: currentReservationId,
    });
    navigator.sendBeacon("/api/restaurant-tables/reservation/release", data);
  }
});

// Export new functions to window for HTML onclick handlers
window.reserveTable = reserveTable;
window.extendTableReservation = extendTableReservation;
window.releaseTableReservation = releaseTableReservation;
window.generateIdempotencyKey = generateIdempotencyKey;
window.confirmTableSelection = confirmTableSelection;

// =============================================
// OFFLINE SYNC WITH CONFLICT RESOLUTION
// =============================================

class OfflineSyncManager {
  constructor() {
    this.syncQueue = [];
    this.conflictResolver = null;
    this.loadQueue();
    this.startPeriodicSync();
  }

  loadQueue() {
    const saved = localStorage.getItem("offline_sync_queue");
    if (saved) {
      this.syncQueue = JSON.parse(saved);
    }
  }

  saveQueue() {
    localStorage.setItem("offline_sync_queue", JSON.stringify(this.syncQueue));
    this.updateSyncStatus();
  }

  addToQueue(operation, data, idempotencyKey = null) {
    const item = {
      id: Date.now() + "_" + Math.random().toString(36).substr(2, 9),
      operation: operation,
      data: data,
      idempotencyKey: idempotencyKey || this.generateIdempotencyKey(),
      timestamp: new Date().toISOString(),
      retryCount: 0,
      status: "pending",
    };
    this.syncQueue.push(item);
    this.saveQueue();
    this.attemptSync();
    return item.id;
  }

  generateIdempotencyKey() {
    return (
      "offline_" + Date.now() + "_" + Math.random().toString(36).substr(2, 16)
    );
  }

  async attemptSync() {
    if (!navigator.onLine) return;
    if (this.isSyncing) return;

    this.isSyncing = true;

    for (let i = 0; i < this.syncQueue.length; i++) {
      const item = this.syncQueue[i];
      if (item.status !== "pending") continue;

      try {
        const response = await this.executeOperation(item);

        if (response.conflict) {
          // Handle conflict with user resolution
          await this.resolveConflict(item, response);
        } else if (response.success) {
          item.status = "completed";
          item.completedAt = new Date().toISOString();
          this.showNotification("Sync completed for " + item.operation);
        } else {
          item.retryCount++;
          if (item.retryCount >= 3) {
            item.status = "failed";
            this.showNotification("Failed to sync " + item.operation, "error");
          }
        }
      } catch (error) {
        console.error("Sync error:", error);
        item.retryCount++;
        if (item.retryCount >= 3) {
          item.status = "failed";
        }
      }

      this.saveQueue();
    }

    // Clean up completed items older than 7 days
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    this.syncQueue = this.syncQueue.filter((item) => {
      if (item.status === "completed") {
        return new Date(item.completedAt).getTime() > sevenDaysAgo;
      }
      return item.status !== "completed";
    });

    this.isSyncing = false;
    this.saveQueue();
  }

  async executeOperation(item) {
    const headers = {
      "Content-Type": "application/json",
      "X-Idempotency-Key": item.idempotencyKey,
    };

    switch (item.operation) {
      case "create_order":
        const response = await fetch("/api/orders", {
          method: "POST",
          headers: headers,
          body: JSON.stringify(item.data),
        });
        const result = await response.json();

        // Check for conflict
        if (
          response.status === 409 ||
          (result.conflict && result.existing_order_id)
        ) {
          return {
            conflict: true,
            existing_order_id: result.existing_order_id,
            server_data: result.server_data,
          };
        }
        return result;

      case "update_inventory":
        return await fetch("/api/inventory/" + item.data.id + "/receive", {
          method: "POST",
          headers: headers,
          body: JSON.stringify(item.data),
        }).then((r) => r.json());

      case "add_customer":
        return await fetch("/api/customers", {
          method: "POST",
          headers: headers,
          body: JSON.stringify(item.data),
        }).then((r) => r.json());

      default:
        return { success: false, error: "Unknown operation" };
    }
  }

  async resolveConflict(item, conflictResponse) {
    // Show conflict resolution dialog
    const userChoice = await this.showConflictDialog(item, conflictResponse);

    if (userChoice === "keep_local") {
      // Force sync with force flag
      const response = await fetch("/api/orders/force", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Force-Sync": "true",
        },
        body: JSON.stringify({
          ...item.data,
          idempotencyKey: item.idempotencyKey,
          forceOverwrite: true,
        }),
      });
      const result = await response.json();
      if (result.success) {
        item.status = "completed";
        this.showNotification("Local order preserved and synced");
      }
    } else if (userChoice === "use_server") {
      // Accept server version
      item.status = "completed";
      this.showNotification("Using server version, local order discarded");

      // Update local state with server data
      if (conflictResponse.server_data) {
        this.updateLocalState(conflictResponse.server_data);
      }
    } else if (userChoice === "create_new") {
      // Create as new order with different ID
      item.data.forceNew = true;
      delete item.idempotencyKey;
      const response = await this.executeOperation({
        ...item,
        idempotencyKey: this.generateIdempotencyKey(),
      });
      if (response.success) {
        item.status = "completed";
        this.showNotification("Created as new order");
      }
    }

    this.saveQueue();
  }

  showConflictDialog(item, conflictResponse) {
    return new Promise((resolve) => {
      const modal = document.createElement("div");
      modal.className = "modal";
      modal.style.display = "flex";
      modal.innerHTML = `
                <div class="modal-content" style="max-width: 500px;">
                    <div class="modal-header modal-header-warning">
                        <h3><i class="fas fa-exclamation-triangle"></i> Sync Conflict Detected</h3>
                        <button class="close" onclick="this.closest('.modal').remove()">&times;</button>
                    </div>
                    <div class="modal-body">
                        <p>This order appears to have already been processed on the server.</p>
                        <div style="background: #f8f9fa; padding: 10px; margin: 10px 0; border-radius: 5px;">
                            <strong>Local Order:</strong> Order #${item.data.orderNumber || "Unknown"}<br>
                            <strong>Server Order:</strong> Order #${conflictResponse.existing_order_id}
                        </div>
                        <p>How would you like to proceed?</p>
                        <div style="display: flex; flex-direction: column; gap: 10px;">
                            <button class="btn btn-warning" onclick="resolveConflict('keep_local')">
                                <i class="fas fa-save"></i> Keep Local Order (overwrite server)
                            </button>
                            <button class="btn btn-secondary" onclick="resolveConflict('use_server')">
                                <i class="fas fa-cloud-download-alt"></i> Use Server Order (discard local)
                            </button>
                            <button class="btn btn-primary" onclick="resolveConflict('create_new')">
                                <i class="fas fa-plus"></i> Create as New Order
                            </button>
                        </div>
                    </div>
                </div>
            `;

      document.body.appendChild(modal);

      window.resolveConflict = (choice) => {
        modal.remove();
        delete window.resolveConflict;
        resolve(choice);
      };

      // Close on escape
      const handleEscape = (e) => {
        if (e.key === "Escape") {
          modal.remove();
          document.removeEventListener("keydown", handleEscape);
          resolve("use_server");
        }
      };
      document.addEventListener("keydown", handleEscape);
    });
  }

  updateLocalState(serverData) {
    // Update cart if needed
    if (serverData.cart && window.updateCartFromServer) {
      window.updateCartFromServer(serverData.cart);
    }

    // Show notification
    this.showNotification("Local state updated from server", "info");
  }

  showNotification(message, type = "success") {
    // Use existing toast system
    if (typeof showToast === "function") {
      showToast(message, type);
    } else {
      alert(message);
    }
  }

  updateSyncStatus() {
    const pendingCount = this.syncQueue.filter(
      (i) => i.status === "pending",
    ).length;
    const statusElement = document.getElementById("sync-status");
    const countElement = document.getElementById("sync-count");

    if (statusElement && countElement) {
      if (pendingCount > 0) {
        statusElement.style.display = "flex";
        countElement.textContent = pendingCount;
      } else {
        statusElement.style.display = "none";
      }
    }
  }

  startPeriodicSync() {
    setInterval(() => {
      if (navigator.onLine) {
        this.attemptSync();
      }
    }, 30000); // Every 30 seconds
  }
}

// Initialize offline sync manager
const offlineSync = new OfflineSyncManager();
async function deleteSection(sectionId, sectionName, tableCount) {
  if (tableCount === 0) {
    // Normal delete for empty section
    const userConfirmed = await showConfirmDialog(
      "Delete Section",
      `Are you sure you want to delete "${sectionName}"?`,
      { confirmText: "Delete", dangerous: true },
    );

    if (!userConfirmed) return;

    const response = await fetch(`/api/table-sections/${sectionId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
    });

    const result = await response.json();
    if (result.success) {
      showNotification(`Section "${sectionName}" deleted`, "success");
      loadSections();
      loadTables();
    } else {
      showNotification(result.error, "error");
    }
    return;
  }

  // Show cascade warning with table count
  const userConfirmed = await showConfirmDialog(
    `Cannot Delete "${sectionName}"`,
    `This section has ${tableCount} table(s).\n\n` +
      `⚠️ WARNING: Deleting this section will ALSO delete ALL ${tableCount} tables in it.\n\n` +
      `This action cannot be undone.\n\n` +
      `Type "CONFIRM" below to proceed.`,
    {
      confirmText: "Delete Section & All Tables",
      cancelText: "Cancel",
      dangerous: true,
      requireConfirmationText: "CONFIRM",
    },
  );

  if (!userConfirmed) return;

  // Show loading state
  const deleteBtn = document.querySelector(
    `button[onclick*="deleteSection(${sectionId}"]`,
  );
  const originalText = deleteBtn?.innerHTML;
  if (deleteBtn) {
    deleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    deleteBtn.disabled = true;
  }

  try {
    // Get confirmation token from server response on first attempt
    let confirmationToken = null;
    let attempt = 0;
    let response;

    while (attempt < 2) {
      response = await fetch(`/api/table-sections/${sectionId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          cascade: true,
          confirmation_token: confirmationToken,
        }),
      });

      const result = await response.json();

      if (result.success) {
        showNotification(
          `Section "${sectionName}" and ${tableCount} table(s) deleted`,
          "success",
        );
        loadSections();
        loadTables();
        return;
      }

      if (result.confirmation_required && result.confirmation_token) {
        // Show confirmation dialog with the token
        const confirmed = await showConfirmDialog(
          "Confirm Cascade Delete",
          `⚠️ FINAL WARNING: This will delete ${result.table_count} tables permanently.\n\n` +
            `Type "${result.confirmation_token}" to confirm:`,
          {
            confirmText: "Delete Permanently",
            cancelText: "Cancel",
            dangerous: true,
            inputPlaceholder: "Enter confirmation code",
            requireExactMatch: result.confirmation_token,
          },
        );

        if (confirmed && confirmed.value === result.confirmation_token) {
          confirmationToken = result.confirmation_token;
          attempt++;
          continue;
        } else {
          showNotification(
            "Deletion cancelled - incorrect confirmation code",
            "warning",
          );
          return;
        }
      } else {
        showNotification(result.error || "Failed to delete section", "error");
        return;
      }
    }

    showNotification("Maximum attempts exceeded. Please try again.", "error");
  } catch (error) {
    console.error("Error deleting section:", error);
    showNotification("Error deleting section: " + error.message, "error");
  } finally {
    if (deleteBtn) {
      deleteBtn.innerHTML = originalText;
      deleteBtn.disabled = false;
    }
  }
}

// Helper confirmation dialog
function showConfirmDialog(title, message, options = {}) {
  return new Promise((resolve) => {
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.style.display = "flex";

    let inputHtml = "";
    if (options.inputPlaceholder) {
      inputHtml = `
                <div class="form-group" style="margin: 15px 0;">
                    <input type="text" id="confirm-input" class="form-control" 
                           placeholder="${escapeHtml(options.inputPlaceholder)}" 
                           autocomplete="off">
                </div>
            `;
    }

    modal.innerHTML = `
            <div class="modal-content" style="max-width: 450px;">
                <div class="modal-header ${options.dangerous ? "modal-header-red" : "modal-header-warning"}">
                    <h3>${escapeHtml(title)}</h3>
                    <button class="close" onclick="this.closest('.modal').remove()">&times;</button>
                </div>
                <div class="modal-body">
                    <p style="white-space: pre-line;">${escapeHtml(message)}</p>
                    ${inputHtml}
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" id="confirm-cancel-btn">${options.cancelText || "Cancel"}</button>
                    <button class="btn ${options.dangerous ? "btn-danger" : "btn-primary"}" id="confirm-ok-btn">${options.confirmText || "OK"}</button>
                </div>
            </div>
        `;

    document.body.appendChild(modal);

    const input = modal.querySelector("#confirm-input");
    const okBtn = document.getElementById("confirm-ok-btn");
    const cancelBtn = document.getElementById("confirm-cancel-btn");

    const checkConfirmation = () => {
      if (options.requireExactMatch && input) {
        const isValid = input.value === options.requireExactMatch;
        okBtn.disabled = !isValid;
        if (isValid) {
          okBtn.style.opacity = "1";
        } else {
          okBtn.style.opacity = "0.5";
        }
      }
    };

    if (input) {
      input.addEventListener("input", checkConfirmation);
      setTimeout(() => input.focus(), 100);
      checkConfirmation();
    }

    okBtn.onclick = () => {
      const value = input ? input.value : null;
      modal.remove();
      resolve(value ? { confirmed: true, value: value } : true);
    };

    cancelBtn.onclick = () => {
      modal.remove();
      resolve(false);
    };

    const handleEscape = (e) => {
      if (e.key === "Escape") {
        modal.remove();
        document.removeEventListener("keydown", handleEscape);
        resolve(false);
      }
    };
    document.addEventListener("keydown", handleEscape);
  });
}

// =============================================
// M-PESA INTEGRATION - COMPLETE
// =============================================

let currentMpesaConfig = null;
let mpesaAvailable = false;
let currentCheckoutRequestId = null;
let mpesaPollingInterval = null;
let mpesaPaymentCompleting = false; // Guard against double-complete race

// =============================================
// SETTINGS MODAL FUNCTIONS
// =============================================

async function openMpesaSettingsModal() {
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  // Reset to the Basic tab every time the modal opens
  switchMpesaTab("basic");

  document.getElementById("mpesa-settings-modal").style.display = "flex";
  await loadMpesaConfig();
}

function closeMpesaSettingsModal() {
  document.getElementById("mpesa-settings-modal").style.display = "none";
}

// Tab switching - standalone function callable from onclick
function switchMpesaTab(tabId) {
  // Update button active states
  document.querySelectorAll(".mpesa-tabs .tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === tabId);
  });
  // Show/hide tab panes
  document
    .querySelectorAll("#mpesa-settings-modal .tab-pane")
    .forEach((pane) => {
      pane.style.display = "none";
    });
  const target = document.getElementById(`tab-${tabId}`);
  if (target) target.style.display = "block";
}

async function loadMpesaConfig() {
  try {
    const response = await fetch("/api/mpesa/config", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success && data.config) {
      currentMpesaConfig = data.config;
      console.log(
        "✅ M-Pesa config loaded. Has credentials:",
        data.config.consumer_key_set,
      );

      // Populate form
      document.getElementById("mpesa-business-name").value =
        data.config.business_name || "";
      document.getElementById("mpesa-shortcode").value =
        data.config.shortcode || "";
      document.getElementById("mpesa-till-number").value =
        data.config.till_number || "";
      document.getElementById("mpesa-min-amount").value =
        data.config.min_amount || 1;
      document.getElementById("mpesa-max-amount").value =
        data.config.max_amount || 150000;
      document.getElementById("mpesa-callback-url").value =
        data.config.callback_url || "";
      // Load ngrok URL from settings JSONB
      const settings = data.config.settings || {};
      document.getElementById("mpesa-ngrok-url").value = settings.ngrok_url || "";
      document.getElementById("mpesa-is-active").checked =
        data.config.is_active !== false;

      // IMPORTANT: Clear credential fields for security (don't show them)
      // The user will need to re-enter them if they want to change them
      document.getElementById("mpesa-consumer-key").value = "";
      document.getElementById("mpesa-consumer-secret").value = "";
      document.getElementById("mpesa-passkey").value = "";

      // Add a note that credentials are already configured
      const credentialNote = document.createElement("div");
      credentialNote.id = "credential-status-note";
      credentialNote.className = "alert alert-info";
      credentialNote.style.marginTop = "10px";
      credentialNote.style.fontSize = "12px";
      credentialNote.innerHTML = `
        <i class="fas fa-lock"></i> 
        API credentials are already configured and encrypted. 
        Leave credential fields blank to keep existing credentials, 
        or enter new values to update them.
      `;

      // Remove existing note if present
      const existingNote = document.getElementById("credential-status-note");
      if (existingNote) existingNote.remove();

      // Add note after the passkey field
      const passkeyField = document.getElementById("mpesa-passkey");
      if (passkeyField && data.config.consumer_key_set) {
        passkeyField.insertAdjacentElement("afterend", credentialNote);
      }

      // Set environment
      if (data.config.environment === "production") {
        document.querySelector(
          'input[name="environment"][value="production"]',
        ).checked = true;
      } else {
        document.querySelector(
          'input[name="environment"][value="sandbox"]',
        ).checked = true;
      }

      // Set payment method
      if (data.config.payment_method === "till") {
        document.querySelector(
          'input[name="payment_method"][value="till"]',
        ).checked = true;
        togglePaymentMethodFields("till");
      } else {
        document.querySelector(
          'input[name="payment_method"][value="paybill"]',
        ).checked = true;
        togglePaymentMethodFields("paybill");
      }

      // Show delete button
      document.getElementById("delete-mpesa-btn").style.display =
        "inline-block";

      // Update status badge
      updateMpesaStatusBadge(true);
    } else {
      clearMpesaForm();
      document.getElementById("delete-mpesa-btn").style.display = "none";
      updateMpesaStatusBadge(false);

      // Remove credential note if exists
      const existingNote = document.getElementById("credential-status-note");
      if (existingNote) existingNote.remove();
    }

    // Set suggested callback URL
    if (data.suggested_callback_url) {
      document.getElementById("suggested-callback-url").textContent =
        data.suggested_callback_url;
    }
  } catch (error) {
    console.error("Error loading M-Pesa config:", error);
    showNotification("Failed to load configuration", "error");
  }
}
function clearMpesaForm() {
  document.getElementById("mpesa-business-name").value = "";
  document.getElementById("mpesa-shortcode").value = "";
  document.getElementById("mpesa-till-number").value = "";
  document.getElementById("mpesa-consumer-key").value = "";
  document.getElementById("mpesa-consumer-secret").value = "";
  document.getElementById("mpesa-passkey").value = "";
  document.getElementById("mpesa-min-amount").value = "1";
  document.getElementById("mpesa-max-amount").value = "150000";
  document.getElementById("mpesa-callback-url").value = "";
  document.getElementById("mpesa-ngrok-url").value = "";
  document.getElementById("mpesa-is-active").checked = true;
  document.querySelector('input[name="environment"][value="sandbox"]').checked =
    true;
  document.querySelector(
    'input[name="payment_method"][value="paybill"]',
  ).checked = true;
  togglePaymentMethodFields("paybill");
}

function togglePaymentMethodFields(method) {
  const shortcodeLabel = document.getElementById("shortcode-label");
  const shortcodeHint = document.getElementById("shortcode-hint");
  const tillFields = document.getElementById("till-fields");

  if (method === "till") {
    shortcodeLabel.innerHTML = '<i class="fas fa-hashtag"></i> Till Number';
    shortcodeHint.innerHTML = "Your Till number from Safaricom";
    if (tillFields) tillFields.style.display = "block";
  } else {
    shortcodeLabel.innerHTML = '<i class="fas fa-hashtag"></i> Paybill Number';
    shortcodeHint.innerHTML =
      "Your Paybill number from Safaricom (e.g., 174379)";
    if (tillFields) tillFields.style.display = "none";
  }
}

async function saveMpesaConfig() {
  const config = {
    business_name: document.getElementById("mpesa-business-name").value.trim(),
    shortcode: document.getElementById("mpesa-shortcode").value.trim(),
    till_number: document.getElementById("mpesa-till-number").value.trim(),
    environment: document.querySelector('input[name="environment"]:checked')
      .value,
    payment_method: document.querySelector(
      'input[name="payment_method"]:checked',
    ).value,
    min_amount:
      parseFloat(document.getElementById("mpesa-min-amount").value) || 1,
    max_amount:
      parseFloat(document.getElementById("mpesa-max-amount").value) || 150000,
    callback_url: document.getElementById("mpesa-callback-url").value.trim(),
    is_active: document.getElementById("mpesa-is-active").checked,
    settings: {
      ngrok_url: document.getElementById("mpesa-ngrok-url").value.trim(),
    },
  };

  // CRITICAL FIX: Only include credentials if they were entered
  // Otherwise, preserve existing values (don't overwrite with empty)
  const consumerKey = document
    .getElementById("mpesa-consumer-key")
    .value.trim();
  const consumerSecret = document.getElementById("mpesa-consumer-secret").value;
  const passkey = document.getElementById("mpesa-passkey").value;

  if (consumerKey) {
    config.consumer_key = consumerKey;
  } else if (currentMpesaConfig && currentMpesaConfig.consumer_key_set) {
    // Keep existing credentials - send a flag instead of overwriting
    config.preserve_credentials = true;
  }

  if (consumerSecret) {
    config.consumer_secret = consumerSecret;
  }

  if (passkey) {
    config.passkey = passkey;
  }

  // Validation
  if (!config.shortcode) {
    showNotification("Please enter your Paybill/Till number", "error");
    return;
  }

  // Validate till number when payment method is till
  if (config.payment_method === "till" && !config.till_number) {
    showNotification("Please enter your Till number", "error");
    return;
  }

  // Only require credentials on first setup
  const hasExistingCredentials =
    currentMpesaConfig && currentMpesaConfig.consumer_key_set;
  if (
    !hasExistingCredentials &&
    (!config.consumer_key || !config.consumer_secret || !config.passkey)
  ) {
    if (!config.preserve_credentials) {
      showNotification(
        "Please enter all API credentials for first-time setup",
        "error",
      );
      return;
    }
  }

  const saveBtn = document.querySelector("#mpesa-settings-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/mpesa/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(config),
    });

    const data = await response.json();

    if (data.success) {
      showNotification("M-Pesa configuration saved successfully!", "success");
      closeMpesaSettingsModal();
      updateMpesaStatusBadge(true);
      await checkMpesaStatus();

      // Clear the credential fields from the form for security
      document.getElementById("mpesa-consumer-key").value = "";
      document.getElementById("mpesa-consumer-secret").value = "";
      document.getElementById("mpesa-passkey").value = "";
    } else {
      showNotification(data.error || "Failed to save configuration", "error");
    }
  } catch (error) {
    console.error("Save error:", error);
    showNotification("Network error. Please try again.", "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

async function testMpesaConfig() {
  const testPhone = prompt("Enter test phone number:", "254708374149");
  const testAmount = prompt("Enter test amount (KSh):", "10");

  if (!testPhone || !testAmount) return;

  // Only include form values that were actually entered.
  // Empty fields are omitted so the backend falls back to stored DB credentials.
  const config = {
    business_name: document.getElementById("mpesa-business-name").value.trim(),
    shortcode: document.getElementById("mpesa-shortcode").value.trim(),
    till_number: document.getElementById("mpesa-till-number").value.trim(),
    environment: document.querySelector('input[name="environment"]:checked')
      .value,
    payment_method: document.querySelector(
      'input[name="payment_method"]:checked',
    ).value,
    min_amount:
      parseFloat(document.getElementById("mpesa-min-amount").value) || 1,
    max_amount:
      parseFloat(document.getElementById("mpesa-max-amount").value) || 150000,
    callback_url: document.getElementById("mpesa-callback-url").value.trim(),
    is_active: document.getElementById("mpesa-is-active").checked,
  };

  // Only send credentials the user explicitly typed (don't send empty strings)
  const consumerKey = document.getElementById("mpesa-consumer-key").value.trim();
  const consumerSecret = document.getElementById("mpesa-consumer-secret").value;
  const passkey = document.getElementById("mpesa-passkey").value;
  if (consumerKey) config.consumer_key = consumerKey;
  if (consumerSecret) config.consumer_secret = consumerSecret;
  if (passkey) config.passkey = passkey;

  if (!config.shortcode) {
    showNotification(
      "Please enter your Paybill/Till number before testing.",
      "error",
    );
    return;
  }

  // Only require credentials if there are no stored credentials in the DB
  const hasStoredCredentials =
    currentMpesaConfig && currentMpesaConfig.consumer_key_set;
  if (
    !hasStoredCredentials &&
    (!config.consumer_key || !config.consumer_secret || !config.passkey)
  ) {
    showNotification(
      "Please enter your M-Pesa API credentials before testing.",
      "error",
    );
    return;
  }

  const testBtn = document.getElementById("test-mpesa-btn");
  const originalText = testBtn.innerHTML;
  testBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Testing...';
  testBtn.disabled = true;

  try {
    const response = await fetch("/api/mpesa/config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        test_phone: testPhone,
        test_amount: parseFloat(testAmount),
        config,
      }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const errMsg = data?.error || `Server error (${response.status})`;
      showNotification(errMsg, "error");
      return;
    }

    if (data.success) {
      showNotification(data.message, "success");

      const statusDiv = document.getElementById("mpesa-config-status");
      statusDiv.style.display = "block";
      statusDiv.className = "alert alert-success";
      statusDiv.innerHTML = `
                <i class="fas fa-check-circle"></i> 
                Test STK push sent to ${testPhone}! Check your phone.
                <br><small>Request ID: ${data.checkout_request_id}</small>
            `;

      setTimeout(() => {
        statusDiv.style.display = "none";
      }, 10000);
    } else {
      showNotification(data.error || "Test failed", "error");
    }
  } catch (error) {
    showNotification("Test failed: " + error.message, "error");
  } finally {
    testBtn.innerHTML = originalText;
    testBtn.disabled = false;
  }
}

async function deleteMpesaConfig() {
  if (
    !confirm(
      "Are you sure you want to delete your M-Pesa configuration? This will disable M-Pesa payments.",
    )
  ) {
    return;
  }

  const deleteBtn = document.getElementById("delete-mpesa-btn");
  const originalText = deleteBtn.innerHTML;
  deleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
  deleteBtn.disabled = true;

  try {
    const response = await fetch("/api/mpesa/config/delete", {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      showNotification("M-Pesa configuration deleted", "success");
      clearMpesaForm();
      document.getElementById("delete-mpesa-btn").style.display = "none";
      updateMpesaStatusBadge(false);
      await checkMpesaStatus();
    } else {
      showNotification(data.error || "Delete failed", "error");
    }
  } catch (error) {
    showNotification("Delete failed: " + error.message, "error");
  } finally {
    deleteBtn.innerHTML = originalText;
    deleteBtn.disabled = false;
  }
}

function updateMpesaStatusBadge(isConfigured) {
  const badgeDiv = document.getElementById("mpesa-status-badge");
  if (!badgeDiv) return;

  if (isConfigured) {
    badgeDiv.innerHTML = `
            <div class="alert alert-success" style="padding: 8px; margin: 0; font-size: 12px;">
                <i class="fas fa-check-circle"></i> M-Pesa is configured and ready
            </div>
        `;
  } else {
    badgeDiv.innerHTML = `
            <div class="alert alert-warning" style="padding: 8px; margin: 0; font-size: 12px;">
                <i class="fas fa-exclamation-triangle"></i> M-Pesa not configured. Click to set up.
            </div>
        `;
  }
}

function copyCallbackUrl() {
  const url = document.getElementById("suggested-callback-url").textContent;
  navigator.clipboard.writeText(url);
  showNotification("Callback URL copied to clipboard", "success");
}

function updateCallbackFromNgrok() {
  const ngrokUrl = document.getElementById("mpesa-ngrok-url").value.trim();
  const callbackInput = document.getElementById("mpesa-callback-url");
  const suggestedEl = document.getElementById("suggested-callback-url");

  if (ngrokUrl) {
    const callback = `${ngrokUrl}/api/mpesa/callback`;
    // Auto-fill only if empty or was example.com placeholder
    if (!callbackInput.value || callbackInput.value.includes("example.com")) {
      callbackInput.value = callback;
    }
    if (suggestedEl) suggestedEl.textContent = callback;
  }
}

async function detectNgrok() {
  const input = document.getElementById("mpesa-ngrok-url");
  const origPlaceholder = input.placeholder;
  input.placeholder = "Detecting...";

  try {
    const response = await fetch("/api/ngrok/detect", { credentials: "include" });
    const data = await response.json();

    if (data.success && data.ngrok_url) {
      input.value = data.ngrok_url;
      showNotification(`ngrok detected: ${data.ngrok_url}`, "success");
      // Auto-fill callback URL
      const callbackInput = document.getElementById("mpesa-callback-url");
      if (!callbackInput.value || callbackInput.value.includes("example.com")) {
        callbackInput.value = `${data.ngrok_url}/api/mpesa/callback`;
      }
    } else {
      showNotification(data.error || "ngrok not detected. Start it with: ngrok http 5001", "warning");
    }
  } catch (e) {
    showNotification("Cannot reach ngrok. Make sure it's running: ngrok http 5001", "warning");
  } finally {
    input.placeholder = origPlaceholder;
  }
}

// =============================================
// M-PESA PAYMENT FLOW FUNCTIONS
// =============================================

async function checkMpesaStatus() {
  try {
    const response = await fetch("/api/mpesa/status", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success && data.is_configured && data.is_active) {
      mpesaAvailable = true;
      const mpesaBtn = document.getElementById("method-mpesa");
      if (mpesaBtn) {
        mpesaBtn.style.display = "flex";
        mpesaBtn.disabled = false;
      }

      // Update payment info
      const paymentInfo = document.getElementById("mpesa-payment-details");
      if (paymentInfo) {
        const method = data.payment_method === "till" ? "Till" : "Paybill";
        paymentInfo.innerHTML = `Payment will be sent to ${method} number <strong>${data.shortcode}</strong>`;
      }

      return true;
    } else {
      mpesaAvailable = false;
      const mpesaBtn = document.getElementById("method-mpesa");
      if (mpesaBtn) {
        mpesaBtn.style.display = "none";
      }
      return false;
    }
  } catch (error) {
    console.error("Failed to check M-Pesa status:", error);
    return false;
  }
}

function selectPaymentMethod(method) {
  currentPaymentMethod = method;

  // Update UI
  document.querySelectorAll(".payment-method-btn").forEach((btn) => {
    btn.classList.remove("active");
  });
  document.getElementById(`method-${method}`)?.classList.add("active");

  // Hide all payment fields
  document.getElementById("cash-payment-fields").style.display = "none";
  document.getElementById("card-payment-fields").style.display = "none";
  document.getElementById("gift-payment-fields").style.display = "none";
  document.getElementById("mpesa-payment-fields").style.display = "none";

  // Show selected payment fields
  if (method === "cash") {
    document.getElementById("cash-payment-fields").style.display = "block";
  } else if (method === "card") {
    document.getElementById("card-payment-fields").style.display = "block";
  } else if (method === "gift") {
    document.getElementById("gift-payment-fields").style.display = "block";
  } else if (method === "mpesa") {
    document.getElementById("mpesa-payment-fields").style.display = "block";
    // Pre-fill phone number if customer is selected
    if (selectedCustomer && selectedCustomer.phone) {
      document.getElementById("mpesa-phone").value = selectedCustomer.phone;
    }
  }
}

async function initiateMpesaPayment() {
  const phoneInput = document.getElementById("mpesa-phone");
  const amountDisplay = document.getElementById("payment-total");

  const phoneNumber = phoneInput?.value;
  const amount = parsePriceToKES(amountDisplay?.textContent || "0");

  if (!phoneNumber) {
    showNotification("Please enter customer phone number", "warning");
    return;
  }

  // Validate Kenyan phone number (accept 07xx, 2547xx, +2547xx)
  const phoneRegex = /^(\+?254|0)[17]\d{8}$/;
  if (!phoneRegex.test(phoneNumber)) {
    showNotification(
      "Enter valid Kenyan phone number (e.g., 0712345678, 254712345678, or +254712345678)",
      "error",
    );
    return;
  }

  // Show loading state
  const payBtn = document.getElementById("mpesa-pay-btn");
  const originalText = payBtn.innerHTML;
  payBtn.innerHTML =
    '<i class="fas fa-spinner fa-spin"></i> Sending request...';
  payBtn.disabled = true;

  // Show status
  const statusDiv = document.getElementById("mpesa-payment-status");
  statusDiv.style.display = "block";
  statusDiv.className = "alert alert-info";
  statusDiv.innerHTML =
    '<i class="fas fa-spinner fa-spin"></i> Sending payment request...';

  try {
    const response = await fetch("/api/mpesa/stk-push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        amount: amount,
        phone_number: phoneNumber,
        // The real sale doesn't exist yet — it gets linked to this
        // transaction server-side via checkout_request_id (see completePayment).
        order_id: null,
        account_reference: `ORDER-${Date.now()}`,
      }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const errMsg = data?.error || `Server error (${response.status})`;
      showNotification(errMsg, "error");
      statusDiv.className = "alert alert-danger";
      statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${errMsg}`;
      payBtn.innerHTML = originalText;
      payBtn.disabled = false;
      return;
    }

    if (data.success) {
      currentCheckoutRequestId = data.checkout_request_id;

      statusDiv.className = "alert alert-success";
      statusDiv.innerHTML = `
                <i class="fas fa-check-circle"></i> 
                Payment request sent! Please check ${phoneNumber} and enter your M-Pesa PIN.
                <br><small>Waiting for confirmation...</small>
            `;

      showNotification(
        "STK Push sent! Check your phone and enter PIN.",
        "success",
      );

      // Start polling for payment status
      startMpesaPolling(currentCheckoutRequestId);
    } else {
      statusDiv.className = "alert alert-danger";
      statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${data.error}`;
      showNotification(data.error, "error");
      payBtn.innerHTML = originalText;
      payBtn.disabled = false;
    }
  } catch (error) {
    console.error("STK Push error:", error);
    statusDiv.className = "alert alert-danger";
    statusDiv.innerHTML =
      '<i class="fas fa-exclamation-triangle"></i> Network error. Please try again.';
    showNotification("Network error. Please try again.", "error");
    payBtn.innerHTML = originalText;
    payBtn.disabled = false;
  }
}

function startMpesaPolling(checkoutRequestId) {
  let attempts = 0;
  const maxAttempts = 30; // 30 seconds max

  if (mpesaPollingInterval) {
    clearInterval(mpesaPollingInterval);
  }

  mpesaPollingInterval = setInterval(async () => {
    attempts++;

    try {
      const response = await fetch("/api/mpesa/query-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ checkout_request_id: checkoutRequestId }),
      });

      const data = await response.json();

      if (data.success) {
        if (data.status === "completed") {
          clearInterval(mpesaPollingInterval);
          mpesaPollingInterval = null;

          const statusDiv = document.getElementById("mpesa-payment-status");
          statusDiv.className = "alert alert-success";
          statusDiv.innerHTML = `
                        <i class="fas fa-check-circle"></i> 
                        ✅ Payment successful! Receipt: ${data.receipt_number || "N/A"}
                    `;

          showNotification("✅ Payment successful!", "success");

          // Complete the order
          setTimeout(() => {
            completePaymentAfterMpesa();
          }, 1500);
        } else if (data.status === "failed") {
          clearInterval(mpesaPollingInterval);
          mpesaPollingInterval = null;

          const statusDiv = document.getElementById("mpesa-payment-status");
          statusDiv.className = "alert alert-danger";
          statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> Payment failed: ${data.result_desc}`;

          showNotification("Payment failed. Please try again.", "error");

          // Re-enable pay button
          const payBtn = document.getElementById("mpesa-pay-btn");
          payBtn.innerHTML =
            '<i class="fas fa-paper-plane"></i> Send Payment Request';
          payBtn.disabled = false;
        }
      }

      if (attempts >= maxAttempts) {
        clearInterval(mpesaPollingInterval);
        mpesaPollingInterval = null;

        const statusDiv = document.getElementById("mpesa-payment-status");
        statusDiv.className = "alert alert-warning";
        statusDiv.innerHTML =
          '<i class="fas fa-clock"></i> Payment pending. You will receive confirmation shortly.';

        // Re-enable the pay button so the user can retry
        const payBtn = document.getElementById("mpesa-pay-btn");
        if (payBtn) {
          payBtn.innerHTML =
            '<i class="fas fa-paper-plane"></i> Send Payment Request';
          payBtn.disabled = false;
        }
      }
    } catch (error) {
      console.error("Polling error:", error);
    }
  }, 3000);
}

function completePaymentAfterMpesa() {
  // Guard: prevent double-fire from polling + WebSocket racing
  if (mpesaPaymentCompleting) return;
  mpesaPaymentCompleting = true;

  // Payment confirmed via M-Pesa callback/polling — record the sale through
  // the normal checkout flow (/api/orders) so the sale record, inventory,
  // loyalty points, receipt printing, and kitchen display are all handled.
  // (Previously NO sale record was created for M-Pesa payments.)
  currentPaymentMethod = "mpesa";

  showNotification(
    "🎉 Payment confirmed! Recording your order...",
    "success",
  );

  completePayment();

  // Reset M-Pesa state
  currentCheckoutRequestId = null;
  const payBtn = document.getElementById("mpesa-pay-btn");
  if (payBtn) {
    payBtn.innerHTML =
      '<i class="fas fa-paper-plane"></i> Send Payment Request';
    payBtn.disabled = false;
  }

  // Allow future payments after a short delay
  setTimeout(() => {
    mpesaPaymentCompleting = false;
  }, 3000);
}

// =============================================
// WEBSOCKET REAL-TIME UPDATES
// =============================================

function initMpesaWebSocket() {
  if (socket) {
    socket.on("payment_success", (data) => {
      if (currentCheckoutRequestId === data.checkout_request_id) {
        const statusDiv = document.getElementById("mpesa-payment-status");
        if (statusDiv) {
          statusDiv.className = "alert alert-success";
          statusDiv.innerHTML = `
                        <i class="fas fa-check-circle"></i> 
                        ✅ Payment received! Receipt: ${data.receipt_number}
                    `;
        }
        showNotification(
          `✅ Payment of ${formatPrice(data.amount)} received!`,
          "success",
        );
        completePaymentAfterMpesa();
      }
    });

    socket.on("payment_failed", (data) => {
      if (currentCheckoutRequestId === data.checkout_request_id) {
        const statusDiv = document.getElementById("mpesa-payment-status");
        if (statusDiv) {
          statusDiv.className = "alert alert-danger";
          statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> Payment failed: ${data.error}`;
        }
        showNotification(`Payment failed: ${data.error}`, "error");

        const payBtn = document.getElementById("mpesa-pay-btn");
        if (payBtn) {
          payBtn.innerHTML =
            '<i class="fas fa-paper-plane"></i> Send Payment Request';
          payBtn.disabled = false;
        }
      }
    });

    socket.on("payment_pending", (data) => {
      console.log("Payment pending:", data);
    });
  }
}

// =============================================
// INITIALIZATION
// =============================================

// Override payment modal open to check M-Pesa status
const originalOpenPaymentModal = window.openPaymentModal || function () {};
window.openPaymentModal = function () {
  originalOpenPaymentModal();
  checkMpesaStatus();
};

// Call after login
const originalLoginForMpesa = window.login;
window.login = async function () {
  await originalLoginForMpesa();
  if (currentUser) {
    await checkMpesaStatus();
    initMpesaWebSocket();
  }
};

function checkWebSocketHealth() {
  if (socket && socketConnected) {
    // Send a ping to verify connection is alive
    socket.emit("ping", { timestamp: Date.now() });

    // Set timeout to detect stale connection
    const timeout = setTimeout(() => {
      if (!socketConnected) {
        console.warn("WebSocket appears stale, reconnecting...");
        reconnectWebSocket();
      }
    }, 5000);

    socket.once("pong", () => {
      clearTimeout(timeout);
    });
  }
}

// Run every 30 seconds
setInterval(checkWebSocketHealth, 30000);

let reconnectAttempts = 0;
let reconnectTimeout = null;

function reconnectWebSocket() {
  if (reconnectTimeout) clearTimeout(reconnectTimeout);

  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);

  reconnectTimeout = setTimeout(() => {
    console.log(
      `Attempting WebSocket reconnect (attempt ${reconnectAttempts + 1})`,
    );
    disconnectWebSocket();
    initWebSocket();
    reconnectAttempts++;
  }, delay);
}

// Note: socket.on('disconnect') and socket.on('connect') handlers
// are registered inside initWebSocket() after the socket is created.
// These duplicate top-level handlers were removed to fix
// "Cannot read properties of null (reading 'on')" crash on load.


