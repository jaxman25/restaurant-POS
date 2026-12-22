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
  const detail =
    (e && e.error && e.error.message) ||
    (e && e.message) ||
    "unknown error";
  console.error("Global error caught:", e.error || e);
  showNotification(
    "Error: " + detail + ". Please refresh the page.",
    "error",
  );
  return true; // Prevent default error handling
});

// Unhandled promise rejection handler
window.addEventListener("unhandledrejection", function (e) {
  const reason = e && e.reason;
  const detail =
    (reason && reason.message) || String(reason || "unknown error");
  console.error("Unhandled promise rejection:", reason);
  showNotification("Error: " + detail + ". Please try again.", "error");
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



// =============================================
// IMPROVED NOTIFICATION WITH AUTO-DISMISS
// =============================================

// =============================================
// Z-INDEX SCALE - mirrors --z-* tokens in /static/css/01-base-pos.css (:root). Keep in sync.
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
  // Highest z-index handed out. It only ever increases: computing it from the
  // stack length reused numbers after a middle modal closed, so the next modal
  // shared a level with one still open and which of the two won came down to
  // document order - the new modal could open behind the one it was launched
  // from.
  topZIndex: Z_LAYERS.MODAL_BASE,

  /**
   * Next z-index, strictly above every modal opened or raised so far.
   * @returns {number}
   */
  nextZIndex() {
    this.topZIndex = Math.max(this.topZIndex, this.baseZIndex) + 1;
    return this.topZIndex;
  },

  /**
   * Move keyboard focus into a modal so key presses reach the dialog.
   * @param {HTMLElement} modal
   */
  focusModal(modal) {
    if (!modal) return;
    const content = modal.querySelector(".modal-content") || modal;
    if (!content.hasAttribute("tabindex")) {
      content.setAttribute("tabindex", "-1");
    }
    try {
      content.focus({ preventScroll: true });
    } catch (e) {
      content.focus();
    }
  },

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

    const newZIndex = this.nextZIndex();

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

    // Refresh M-Pesa availability for the current branch when the payment modal opens.
    if (modalId === "payment-modal" && typeof checkMpesaStatus === "function") {
      checkMpesaStatus();
    }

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

    this.focusModal(modal);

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

    // Must be above the modal that is currently on top, not level with it:
    // this used base + length, which is exactly the top modal's own z-index.
    const newZIndex = this.nextZIndex();
    modalEntry.modal.style.zIndex = newZIndex;
    modalEntry.zIndex = newZIndex;

    // Move to end of stack (becomes topmost)
    const index = this.openModals.indexOf(modalEntry);
    if (index !== -1) {
      this.openModals.splice(index, 1);
      this.openModals.push(modalEntry);
    }

    this.focusModal(modalEntry.modal);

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
// UNIVERSAL MODAL DISPLAY INTERCEPTOR
// Ensures ANY modal shown via direct DOM manipulation is tracked
// and gets a proper z-index above all other open modals.
// =============================================

(function initModalInterceptor() {
  const trackIfShown = (el) => {
    if (!el || !el.classList || !el.classList.contains("modal")) return;
    if (!el.id) return;

    const display = el.style.display;
    const isShown = display === "flex" || display === "block";
    const isTracked = ModalManager.isOpen(el.id);

    if (isShown && !isTracked) {
      // Modal was shown via direct DOM — auto-track it with proper z-index
      const newZIndex = ModalManager.nextZIndex();
      el.style.zIndex = newZIndex;
      ModalManager.openModals.push({
        id: el.id,
        modal: el,
        zIndex: newZIndex,
        options: { closeOnBackdrop: true, onOpen: null, onClose: null },
        openedAt: Date.now(),
      });
      ModalManager.focusModal(el);
      console.log(`📂 Auto-tracked modal: ${el.id} (z-index: ${newZIndex})`);
    } else if (!isShown && isTracked) {
      // Modal was hidden via direct DOM — remove from stack
      const idx = ModalManager.openModals.findIndex((m) => m.id === el.id);
      if (idx !== -1) ModalManager.openModals.splice(idx, 1);
      console.log(`📂 Auto-untracked modal: ${el.id}`);
    }
  };

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes" && mutation.attributeName === "style") {
        trackIfShown(mutation.target);
      } else if (mutation.type === "childList") {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList && node.classList.contains("modal")) {
            trackIfShown(node);
          }
          if (node.querySelectorAll) {
            node.querySelectorAll(".modal").forEach(trackIfShown);
          }
        }
      }
    }
  });

  // Observe all current and future .modal elements for style changes and
  // dynamically appended modals that are already visible.
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
    childList: true,
    subtree: true,
  });

  console.log("✅ Modal display interceptor active");
})();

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
      // Modal visible but not tracked — close via DOM and let interceptor clean up
      e.target.style.display = "none";
    }
  }
});

