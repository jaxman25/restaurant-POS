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
  console.log(`Refreshing all displays with new VAT rate: ${vatRate}%`);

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
    tablesGrid.innerHTML = '<div class="empty-state">Select a section first</div>';

  // Update order preview
  updateOrderPreviewInModal();

  // Load sections for table selection
  loadSectionsForSelection();

  // Show the table selection modal through the shared modal manager
  if (!ModalManager.open("table-selection-modal")) {
    console.error("Table selection modal not found in DOM");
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

  // Get payment data
  const tableSelect = document.getElementById("table-select");
  const tableValue = tableSelect ? String(tableSelect.value || "") : "";
  const selectedOption = tableSelect?.options[tableSelect.selectedIndex];
  const tableNumber = selectedOption?.getAttribute("data-number");

  // Takeout and Delivery need no table; only Dine In requires a table ID.
  const isTakeout = tableValue === "takeout";
  const isDelivery = tableValue === "delivery";
  let actualTableId = null;
  let tableDisplay = tableValue;

  if (isTakeout) {
    tableDisplay = "Takeout";
  } else if (isDelivery) {
    tableDisplay = "Delivery";
  } else {
    const parsedTableId = parseInt(tableValue, 10);
    if (!tableValue || isNaN(parsedTableId)) {
      showNotification("Please select a table for Dine In", "warning");
      return;
    }
    actualTableId = parsedTableId;
    tableDisplay = tableNumber || tableValue;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML =
      '<i class="fas fa-spinner fa-spin"></i> Processing...';
  }

  // Calculate totals (menu prices are VAT-inclusive)
  const subtotalKES = roundToPrecision(
    cart.reduce((sum, item) => sum + (parseFloat(item.price) || 0), 0),
    2,
  );
  const taxRate = parseFloat(
    document.getElementById("tax-rate-display")?.textContent || "16.0",
  );
  const vatFraction = taxRate / (100 + taxRate);
  const vatAmount = roundToPrecision(subtotalKES * vatFraction, 2);
  const taxableAmount = roundToPrecision(subtotalKES - vatAmount, 2);
  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = roundToPrecision(
    taxableAmount * discountRate,
    2,
  );

  const afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - loyaltyDiscountKES,
    2,
  );

  // Send a redemption the server will accept: a step of 100 points, not more
  // than the balance and not worth more than the food amount after the tier
  // discount. The server still validates and refuses bad values with a 400.
  let pointsUsed = 0;
  let pointsRedeemedValue = 0;
  const usePointsCheckbox = document.getElementById("use-points-checkbox");
  if (usePointsCheckbox && usePointsCheckbox.checked && selectedCustomer) {
    const step = 100;
    const requestedRaw =
      parseInt(document.getElementById("points-to-redeem-input")?.value, 10) || 0;
    const balance = Number(selectedCustomer.loyaltyPoints) || 0;
    const maxByBalance = Math.floor(balance / step) * step;
    const maxByFood =
      Math.floor(Math.floor(afterLoyaltyDiscount / 0.5) / step) * step;
    pointsUsed = Math.max(
      0,
      Math.min(Math.floor(requestedRaw / step) * step, maxByBalance, maxByFood),
    );
    if (pointsUsed < step) pointsUsed = 0;
    pointsRedeemedValue = pointsUsed * 0.5;
  }

  const afterPointsRedemption = Math.max(
    0,
    roundToPrecision(afterLoyaltyDiscount - pointsRedeemedValue, 2),
  );
  const totalKES = roundToPrecision(
    afterPointsRedemption + vatAmount + tipAmount,
    2,
  );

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
    items: cart.map((item) => {
      const line = {
        id: item.id,
        name: item.name,
        price: parseFloat(item.price) || 0,
        category: item.category,
      };
      if (item.variant_id) {
        line.variant_id = item.variant_id;
        line.variant_name = item.variant_name;
      }
      // Stored with the sale, so the receipt can name the station.
      if (item.station_name) {
        line.station_code = item.station_code;
        line.station_name = item.station_name;
      }
      return line;
    }),
    subtotal: subtotalKES,
    vat_amount: vatAmount,
    taxable_amount: taxableAmount,
    total: totalKES,
    tip: tipAmount,
    discount: loyaltyDiscountKES,
    pointsRedemption: pointsRedeemedValue,
    pointsUsed: pointsUsed,
    paymentMethod: currentPaymentMethod,
    table: tableDisplay,
    table_number: tableDisplay,
    table_id: actualTableId,
    reservation_id: window.pendingReservation?.reservation_id || null,
    staff: currentUser?.name,
    timestamp: new Date().toLocaleString(),
  };

  // Add customer info if selected. pointsEarned is a preview; the server
  // recomputes it on what the customer pays after both discounts.
  if (selectedCustomer) {
    const pointsEarned = Math.floor(afterPointsRedemption / 100);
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
      order.change = roundToPrecision(tenderedValue - totalKES, 2);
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
      // Use the real order number returned by the server (shown in the toast)
      order.id = data.order_id;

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
      let successMsg = `Payment successful! ${formatPrice(totalKES)} paid. Order #${data.order_id}`;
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
window.confirmTableSelection = async function () {
  console.log("confirmTableSelection called");

  if (selectedOrderType === "dine-in" && !selectedTableId) {
    showNotification("Please select a table", "warning");
    return;
  }

  if (!selectedOrderType) {
    showNotification("Please select Dine In, Takeout, or Delivery", "warning");
    return;
  }

  // Reserve the table atomically before opening payment. This moves the table
  // from available to reserved, so the order check accepts it and another till
  // cannot take the same table while this cashier is checking out.
  if (selectedOrderType === "dine-in" && selectedTableId) {
    const existing = window.pendingReservation;
    const alreadyReserved =
      existing &&
      existing.table_id === selectedTableId &&
      existing.reservation_id;

    if (!alreadyReserved) {
      if (existing?.reservation_id) {
        await releaseTableReservation(
          existing.table_id,
          existing.reservation_id,
        );
      }
      window.pendingReservation = null;

      const reservation = await reserveTable(
        selectedTableId,
        selectedOrderType,
      );
      if (!reservation.success) {
        // Table was taken by another till or could not be reserved.
        selectedTableId = null;
        selectedTableNumber = null;
        const confirmBtn = document.getElementById("confirm-selection-btn");
        if (confirmBtn) confirmBtn.disabled = true;
        const selectedInfo = document.getElementById("selected-order-info");
        if (selectedInfo) selectedInfo.style.display = "none";
        if (typeof loadTablesForSelection === "function") {
          await loadTablesForSelection();
        }
        return;
      }
      window.pendingReservation = {
        table_id: selectedTableId,
        reservation_id: reservation.reservation_id,
        order_session_id: reservation.order_session_id,
      };
    }
  } else if (window.pendingReservation?.reservation_id) {
    await releaseTableReservation(
      window.pendingReservation.table_id,
      window.pendingReservation.reservation_id,
    );
    window.pendingReservation = null;
  }

  // Set the table select dropdown in the main POS
  const tableSelect = document.getElementById("table-select");
  const sectionSelect = document.getElementById("table-section-select");

  if (selectedOrderType === "dine-in" && selectedTableId) {
    const table = restaurantTables.find((t) => t.id === selectedTableId);
    if (table) {
      if (sectionSelect) sectionSelect.value = table.section_id;
      if (tableSelect) {
        // The visible selector is the table modal, so the hidden legacy select
        // may only have its placeholder. Add the chosen table so checkout sends
        // the real table number (e.g. "001") to the kitchen ticket.
        if (selectedTableNumber) {
          let opt = [...tableSelect.options].find(
            (o) => String(o.value) === String(selectedTableId),
          );
          if (!opt) {
            opt = document.createElement("option");
            opt.value = selectedTableId;
            tableSelect.appendChild(opt);
          }
          opt.setAttribute("data-number", selectedTableNumber);
        }
        tableSelect.value = selectedTableId;
        if (typeof onTableSelect === "function") onTableSelect();
      }
    }
  } else if (selectedOrderType === "takeout") {
    if (tableSelect) {
      let opt = [...tableSelect.options].find(
        (o) => String(o.value) === "takeout",
      );
      if (!opt) {
        opt = document.createElement("option");
        opt.value = "takeout";
        opt.textContent = "Takeout";
        tableSelect.appendChild(opt);
      }
      tableSelect.value = "takeout";
    }
  } else if (selectedOrderType === "delivery") {
    if (tableSelect) {
      let opt = [...tableSelect.options].find(
        (o) => String(o.value) === "delivery",
      );
      if (!opt) {
        opt = document.createElement("option");
        opt.value = "delivery";
        opt.textContent = "Delivery";
        tableSelect.appendChild(opt);
      }
      tableSelect.value = "delivery";
    }
  }

  // Close the table selection modal
  closeTableSelectionModal();

  // NOW open the payment modal through the shared modal manager
  // (DON'T call processPayment again!)
  tipAmount = 0;
  currentPaymentMethod = "cash";
  updatePaymentModal();

  ModalManager.open("payment-modal", { closeOnBackdrop: false });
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
                    <div class="modal-header modal-header-orange">
                        <h3><i class="fas fa-exclamation-triangle"></i> Sync Conflict Detected</h3>
                        <button class="close" onclick="this.closest('.modal').remove()">&times;</button>
                    </div>
                    <div class="modal-body">
                        <p>This order appears to have already been processed on the server.</p>
                        <div style="background: var(--color-surface-subtle); padding: 10px; margin: 10px 0; border-radius: 5px;">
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
      `WARNING: Deleting this section will ALSO delete ALL ${tableCount} tables in it.\n\n` +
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
          `FINAL WARNING: This will delete ${result.table_count} tables permanently.\n\n` +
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
                <div class="modal-header ${options.dangerous ? "modal-header-red" : "modal-header-orange"}">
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

