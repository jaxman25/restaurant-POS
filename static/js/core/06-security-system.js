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
    indicator.style.background = "var(--color-surface-subtle)";
    indicator.style.color = "var(--color-text-strong)";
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
    indicator.style.background = "var(--color-surface-subtle)";
    indicator.style.color = "var(--color-text-strong)";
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
        indicator.style.background = "var(--color-warning-soft)";
        indicator.style.color = "#d97706";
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
        indicator.style.background = "var(--color-danger-soft)";
        indicator.style.color = "#dc2626";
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
      timerDisplay.style.color = "#dc2626";
    } else {
      timerDisplay.style.color = "#d97706";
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
    indicator.style.background = "var(--color-surface-subtle)";
    indicator.style.color = "var(--color-text-strong)";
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
      '<tr><td colspan="5" class="empty-state-cell">' + __("noAuditLogs") + "</td></tr>";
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

  // Settings card label
  const currencyDisplay = document.getElementById("current-currency-display");
  if (currencyDisplay && currencySymbol && currencyCode) {
    currencyDisplay.textContent = `${currencySymbol} (${currencyCode})`;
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
          "12 AM",
          "1 AM",
          "2 AM",
          "3 AM",
          "4 AM",
          "5 AM",
          "6 AM",
          "7 AM",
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
          "10 PM",
          "11 PM",
        ],
        datasets: [
          {
            label: "Sales",
            data: new Array(24).fill(0),
            borderColor: "#2563eb",
            backgroundColor: "rgba(37, 99, 235, 0.1)",
            tension: 0.4,
            fill: true,
            pointBackgroundColor: "#2563eb",
            pointBorderColor: "var(--color-surface)",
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
              "#2563eb",
              "#16a34a",
              "#d97706",
              "#1e293b",
              "#64748b",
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

  // If we're on overview tab AND user is logged in, update charts immediately
  if (isOverviewActive && currentUser) {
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

