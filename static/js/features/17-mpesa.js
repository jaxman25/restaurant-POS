// =============================================
// M-PESA INTEGRATION - COMPLETE
// =============================================

let currentMpesaConfig = null;
let mpesaAvailable = false;
let currentCheckoutRequestId = null;
let mpesaPollingInterval = null;
let mpesaPaymentCompleting = false; // Guard against double-complete race
// Client-side wait before switching from "Waiting for confirmation..." to the
// "not received yet" state. The transaction stays pending in the database.
// Tests may set a smaller value.
let mpesaPendingTimeoutMs = 90 * 1000;
const MPESA_PENDING_TIMEOUT_MESSAGE =
  "Payment confirmation not received yet. If the customer entered their PIN, check M-Pesa Transactions before retrying — do not charge again.";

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
      document
        .querySelector("#payment-modal .payment-methods")
        ?.classList.add("has-mpesa");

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
      document
        .querySelector("#payment-modal .payment-methods")
        ?.classList.remove("has-mpesa");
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
    btn.setAttribute("aria-pressed", "false");
  });
  const selectedBtn = document.getElementById(`method-${method}`);
  selectedBtn?.classList.add("active");
  selectedBtn?.setAttribute("aria-pressed", "true");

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

// Never show raw connection/exception text to the cashier.
const MPESA_GENERIC_ERROR =
  "Payment request failed. Please check M-Pesa settings or try again.";

function friendlyMpesaError(message) {
  const raw = String(message || "").trim();
  if (!raw) return MPESA_GENERIC_ERROR;
  if (
    /HTTPSConnectionPool|Max retries|ResponseError|ConnectionError|Connection\s+refused|Traceback|urllib3|Name or service not known|timed out|Timeout/i.test(
      raw,
    )
  ) {
    return MPESA_GENERIC_ERROR;
  }
  return raw;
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
      const errMsg = friendlyMpesaError(data?.error);
      showNotification(errMsg, "error");
      statusDiv.className = "alert alert-danger";
      statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${escapeHtml(errMsg)}`;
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
      const errMsg = friendlyMpesaError(data?.error);
      statusDiv.className = "alert alert-danger";
      statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${escapeHtml(errMsg)}`;
      showNotification(errMsg, "error");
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

function stopMpesaPolling() {
  if (mpesaPollingInterval) {
    clearInterval(mpesaPollingInterval);
    mpesaPollingInterval = null;
  }
}

function markMpesaCompleted(data) {
  stopMpesaPolling();

  const statusDiv = document.getElementById("mpesa-payment-status");
  if (statusDiv) {
    statusDiv.className = "alert alert-success";
    statusDiv.innerHTML = `
      <i class="fas fa-check-circle"></i> 
      ✅ Payment successful! Receipt: ${escapeHtml(data.receipt_number || "N/A")}
    `;
  }

  showNotification("✅ Payment successful!", "success");

  // Complete the order
  setTimeout(() => {
    completePaymentAfterMpesa();
  }, 1500);
}

function markMpesaFailed(resultDesc) {
  stopMpesaPolling();

  const statusDiv = document.getElementById("mpesa-payment-status");
  if (statusDiv) {
    statusDiv.className = "alert alert-danger";
    statusDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> Payment failed: ${escapeHtml(friendlyMpesaError(resultDesc))}`;
  }

  showNotification("Payment failed. Please try again.", "error");

  // Re-enable pay button
  const payBtn = document.getElementById("mpesa-pay-btn");
  if (payBtn) {
    payBtn.innerHTML =
      '<i class="fas fa-paper-plane"></i> Send Payment Request';
    payBtn.disabled = false;
  }
}

function showMpesaPendingTimeout(checkoutRequestId) {
  stopMpesaPolling();

  const statusDiv = document.getElementById("mpesa-payment-status");
  if (statusDiv) {
    statusDiv.className = "alert alert-warning";
    statusDiv.innerHTML = `
      <i class="fas fa-clock"></i>
      <span>${MPESA_PENDING_TIMEOUT_MESSAGE}</span>
      <div style="margin-top: 10px;">
        <button type="button" class="btn btn-sm btn-secondary" id="mpesa-check-status-btn" onclick="checkMpesaPendingStatus('${escapeHtml(checkoutRequestId)}')">
          <i class="fas fa-sync-alt"></i> Check status
        </button>
      </div>
    `;
  }

  // Stop the spinner and keep the send button disabled so the cashier does
  // not start a second charge while this request is still pending.
  const payBtn = document.getElementById("mpesa-pay-btn");
  if (payBtn) {
    payBtn.innerHTML = '<i class="fas fa-clock"></i> Awaiting confirmation';
    payBtn.disabled = true;
  }
}

async function checkMpesaPendingStatus(checkoutRequestId) {
  const btn = document.getElementById("mpesa-check-status-btn");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Checking...';
  }

  try {
    const response = await fetch("/api/mpesa/query-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ checkout_request_id: checkoutRequestId }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok || !data || !data.success) {
      showNotification(friendlyMpesaError(data?.error), "error");
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-sync-alt"></i> Check status';
      }
      return;
    }

    if (data.status === "completed") {
      markMpesaCompleted(data);
    } else if (data.status === "failed") {
      markMpesaFailed(data.result_desc);
    } else {
      showNotification(
        "Payment is still pending. Ask the customer to check their phone.",
        "warning",
      );
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-sync-alt"></i> Check status';
      }
    }
  } catch (error) {
    console.error("Check status error:", error);
    showNotification(
      "Could not check payment status. Please try again.",
      "error",
    );
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-sync-alt"></i> Check status';
    }
  }
}

function startMpesaPolling(checkoutRequestId) {
  const startedAt = Date.now();
  const pollIntervalMs = 3000;

  stopMpesaPolling();

  mpesaPollingInterval = setInterval(async () => {
    if (Date.now() - startedAt >= mpesaPendingTimeoutMs) {
      showMpesaPendingTimeout(checkoutRequestId);
      return;
    }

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
          markMpesaCompleted(data);
          return;
        }
        if (data.status === "failed") {
          markMpesaFailed(data.result_desc);
          return;
        }
      }
    } catch (error) {
      console.error("Polling error:", error);
    }

    if (Date.now() - startedAt >= mpesaPendingTimeoutMs) {
      showMpesaPendingTimeout(checkoutRequestId);
    }
  }, pollIntervalMs);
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
  stopMpesaPolling();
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

        stopMpesaPolling();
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

