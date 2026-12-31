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

  // Preview only: the redemption cannot be worth more than the food amount
  // after the tier discount (the server refuses a larger value).
  if (points > 0 && cart.length > 0) {
    const subtotalKES = cart.reduce((sum, item) => {
      const price = parseFloat(item.price) || 0;
      return roundToPrecision(sum + price, 2);
    }, 0);
    const taxableAmount = calculateDynamicTaxableAmount(subtotalKES);
    const afterTierDiscount = roundToPrecision(
      taxableAmount - roundToPrecision(taxableAmount * calculateLoyaltyDiscount(), 2),
      2,
    );
    const maxByFood =
      Math.floor(Math.floor(Math.max(0, afterTierDiscount) / POINTS_TO_KSH_RATIO) / 100) * 100;
    if (points > maxByFood) {
      points = maxByFood;
      pointsInput.value = points;
    }
  }

  const discountAmount = points * POINTS_TO_KSH_RATIO;
  const previewDiv = document.getElementById("points-discount-preview");
  if (previewDiv) {
    previewDiv.textContent = formatPrice(discountAmount);
    previewDiv.style.color = discountAmount > 0 ? "#16a34a" : "#64748b";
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
    `${points} points redeemed for ${formatPrice(discountAmount)} discount!`,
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
      taxableRow.style.color = "#64748b";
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
        pointsRow.style.color = "#16a34a";
        pointsRow.style.fontSize = "13px";
        discountRow.insertAdjacentElement("afterend", pointsRow);
      }
    }
    if (pointsRow) {
      pointsRow.innerHTML = `
                <span><i class="fas fa-star" style="color: var(--color-warning);"></i> Points Redeemed:</span>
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
  console.log("Drawer settings saved");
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

    showNotification("Cash drawer connected successfully!", "success");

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

  console.log("Attempting to open cash drawer...");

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
      console.log("Cash drawer opened successfully (USB)");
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

    console.log("Cash drawer opened successfully (Serial)");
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
      console.log("Cash drawer opened successfully (Network)");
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
      console.log("Cash drawer opened via printer");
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
        console.log("Cash drawer auto-reconnected");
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
    showNotification("Cash drawer opened successfully!", "success");
    addAuditLog(
      currentUser?.name,
      "DRAWER_TEST",
      "Cash drawer test successful",
    );
  } else {
    showNotification(
      "Cash drawer test failed. Check connection and settings.",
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
  // Ranked below the printer/scanner chips: a drawer that is not wired up is
  // rarely the thing a cashier is looking for at a glance.
  drawerIndicator.setAttribute("data-topbar-priority", "60");
  drawerIndicator.innerHTML = `
        <i class="fas fa-cash-register"></i>
        <span>Drawer: <span id="drawer-status-text">${drawerSettings.type !== "none" ? "Ready" : "Not Configured"}</span></span>
    `;

  if (drawerSettings.type !== "none") {
    drawerIndicator.classList.add("connected");
  }

  // The overflow button is a sibling of this row, not inside it, so the
  // drawer indicator joins the row at its natural position (after the chips).
  topBarActions.appendChild(drawerIndicator);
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
      case "kitchen_stations":
        reportData = await generateKitchenStationsReport(startDate, endDate);
        break;
      case "loyalty":
        reportData = await generateLoyaltyReport(startDate, endDate);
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

// Generate Kitchen Stations report (C2: per-station prep analytics)
async function generateKitchenStationsReport(startDate, endDate) {
  const response = await fetch(
    `/api/reports/kitchen-stations?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`,
    { credentials: "include" },
  );
  const data = await response.json();
  if (!data.success) throw new Error(data.error || "Kitchen stations report failed");
  return {
    type: "kitchen_stations",
    summary: data.report.summary,
    stations: data.report.stations || [],
    history_since: data.report.history_since,
    start_date: data.report.start_date,
    end_date: data.report.end_date,
  };
}

// Generate Loyalty report (ledger, issued vs redeemed by month, top customers)
async function generateLoyaltyReport(startDate, endDate) {
  const response = await fetch(
    `/api/reports/loyalty?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`,
    { credentials: "include" },
  );
  const data = await response.json();
  if (!data.success) throw new Error(data.error || "Loyalty report failed");
  return {
    type: "loyalty",
    summary: data.report.summary,
    by_month: data.report.by_month || [],
    top_customers: data.report.top_customers || [],
    ledger: data.report.ledger || [],
    start_date: data.report.start_date,
    end_date: data.report.end_date,
  };
}

// Seconds as mm:ss, for the kitchen stations table.
function formatReportDuration(seconds) {
  if (seconds === null || seconds === undefined) return "\u2014";
  const value = Number(seconds);
  if (!Number.isFinite(value)) return "\u2014";
  const total = Math.max(0, Math.round(value));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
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
    (c) => customerTierPoints(c) >= 1000,
  ).length;
  const silverCount = customers.filter(
    (c) => customerTierPoints(c) >= 500 && customerTierPoints(c) < 1000,
  ).length;
  const bronzeCount = customers.filter(
    (c) => customerTierPoints(c) < 500,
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
  } else if (type === "kitchen_stations") {
    renderKitchenStationsReportCharts(reportData);
  } else if (type === "loyalty") {
    renderLoyaltyReportCharts(reportData);
  }

  // Old tickets without station events are excluded; say where history starts.
  const historyNote = document.getElementById("report-station-history-note");
  if (historyNote) {
    if (type === "kitchen_stations" && reportData.history_since) {
      historyNote.textContent = __("noStationHistoryBefore").replace(
        "{date}",
        reportData.history_since,
      );
      historyNote.style.display = "";
    } else {
      historyNote.textContent = "";
      historyNote.style.display = "none";
    }
  }

  // Render data table
  renderReportTableByType(type, reportData);

  // Item Sales (sales only): one row per item and size, and the same rows go
  // into the export store. Other reports hide the card and clear the rows.
  if (typeof renderItemSalesTable === "function") {
    renderItemSalesTable(type === "sales" ? reportData.raw_data || [] : []);
  }

  // Combo Components (sales only): one row per combo part, under Item Sales.
  // A report with no combo sale keeps the card hidden.
  if (typeof renderComboComponentsTable === "function") {
    renderComboComponentsTable(type === "sales" ? reportData.raw_data || [] : []);
  }

  // Loyalty Top Customers (loyalty only): same rows go into the export store.
  if (typeof renderLoyaltyTopCustomersTable === "function") {
    renderLoyaltyTopCustomersTable(
      type === "loyalty" ? reportData.top_customers || [] : [],
    );
  }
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
        <div class="stat-trend"><i class="fas fa-users" style="color: var(--color-primary); margin-right: 4px;"></i> registered</div>
      </div>
      <div class="stat-card-detailed gold">
        <div class="stat-label">Gold Tier</div>
        <div class="stat-value">${summary.gold_count}</div>
        <div class="stat-trend"><i class="fas fa-crown" style="color: var(--color-warning); margin-right: 4px;"></i> 1000+ points</div>
      </div>
      <div class="stat-card-detailed silver">
        <div class="stat-label">Silver Tier</div>
        <div class="stat-value">${summary.silver_count}</div>
        <div class="stat-trend"><i class="fas fa-medal" style="color: var(--color-muted); margin-right: 4px;"></i> 500-999 points</div>
      </div>
        <div class="stat-card-detailed bronze">
        <div class="stat-label">Bronze Tier</div>
        <div class="stat-value">${summary.bronze_count}</div>
        <div class="stat-trend"><i class="fas fa-medal" style="color: var(--color-warning); margin-right: 4px;"></i> 0-499 points</div>
      </div>
      <div class="stat-card-detailed">
        <div class="stat-label">Total Points Issued</div>
        <div class="stat-value">${summary.total_loyalty_points.toLocaleString()}</div>
        <div class="stat-trend"><i class="fas fa-star" style="color: var(--color-warning); margin-right: 4px;"></i> loyalty points</div>
      </div>
      <div class="stat-card-detailed">
        <div class="stat-label">Customer Lifetime Value</div>
        <div class="stat-value">${formatPrice(summary.avg_spent_per_customer)}</div>
        <div class="stat-trend"><i class="fas fa-chart-line" style="color: var(--color-success); margin-right: 4px;"></i> average per customer</div>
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
  } else if (type === "kitchen_stations") {
    const under = summary.percent_under_5_min;
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">Tickets</div>
        <div class="stat-value">${summary.total_tickets || 0}</div>
        <div class="stat-trend">${summary.total_items || 0} items</div>
      </div>
      <div class="stat-card-detailed info">
        <div class="stat-label">Avg Wait</div>
        <div class="stat-value">${formatReportDuration(summary.avg_wait_seconds)}</div>
        <div class="stat-trend">order created to started</div>
      </div>
      <div class="stat-card-detailed warning">
        <div class="stat-label">Avg Prep</div>
        <div class="stat-value">${formatReportDuration(summary.avg_prep_seconds)}</div>
        <div class="stat-trend">started to ready</div>
      </div>
      <div class="stat-card-detailed success">
        <div class="stat-label">Ready Under 5 Min</div>
        <div class="stat-value">${under === null || under === undefined ? "\u2014" : under + "%"}</div>
        <div class="stat-trend">of finished preps</div>
      </div>
    `;
  } else if (type === "loyalty") {
    html = `
      <div class="stat-card-detailed primary">
        <div class="stat-label">${__("pointsIssued")}</div>
        <div class="stat-value">${(summary.points_issued || 0).toLocaleString()}</div>
        <div class="stat-trend">${summary.customers_earning || 0} customers earning</div>
      </div>
      <div class="stat-card-detailed warning">
        <div class="stat-label">${__("pointsRedeemed")}</div>
        <div class="stat-value">${(summary.points_redeemed || 0).toLocaleString()}</div>
        <div class="stat-trend">${summary.points_adjusted || 0} adjusted</div>
      </div>
      <div class="stat-card-detailed info">
        <div class="stat-label">${__("netChange")}</div>
        <div class="stat-value">${(summary.net_change || 0).toLocaleString()}</div>
        <div class="stat-trend">in this period</div>
      </div>
      <div class="stat-card-detailed success">
        <div class="stat-label">${__("outstandingPoints")}</div>
        <div class="stat-value">${(summary.outstanding_points || 0).toLocaleString()}</div>
        <div class="stat-trend">${formatPrice(summary.outstanding_liability || 0)} ${__("outstandingLiability")}</div>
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
            backgroundColor: ["#16a34a", "#d97706", "#dc2626"],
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
            backgroundColor: "#2563eb",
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
            backgroundColor: ["#d97706", "#64748b", "#1e293b"],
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
            backgroundColor: "#d97706",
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
            backgroundColor: "#2563eb",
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
            backgroundColor: "#16a34a",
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
            backgroundColor: ["#2563eb", "#16a34a", "#d97706", "#dc2626"],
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
            borderColor: "#dc2626",
            backgroundColor: "rgba(220, 38, 38, 0.1)",
            tension: 0.4,
            fill: true,
            pointBackgroundColor: "#dc2626",
            pointBorderColor: "var(--color-surface)",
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

// Render Kitchen Stations charts: average prep time and tickets per station.
// Uses the existing palette colours only.
function renderKitchenStationsReportCharts(reportData) {
  const stations = reportData.stations || [];
  const prepCtx = document.getElementById("revenueChart")?.getContext("2d");
  const ticketsCtx = document.getElementById("productsChart")?.getContext("2d");

  if (prepCtx) {
    if (reportCharts?.revenue) reportCharts.revenue.destroy();
    reportCharts.revenue = new Chart(prepCtx, {
      type: "bar",
      data: {
        labels: stations.map((s) => s.station_name || s.station_code),
        datasets: [
          {
            label: "Avg Prep (seconds)",
            data: stations.map((s) => s.avg_prep_seconds || 0),
            backgroundColor: "#2563eb",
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
            text: "Average Prep Time per Station",
            font: { size: 14, weight: "bold" },
          },
          tooltip: {
            callbacks: {
              label: (context) =>
                "Avg prep: " + formatReportDuration(context.raw),
            },
          },
        },
        scales: { y: { beginAtZero: true } },
      },
    });
  }

  if (ticketsCtx) {
    if (reportCharts?.products) reportCharts.products.destroy();
    reportCharts.products = new Chart(ticketsCtx, {
      type: "bar",
      data: {
        labels: stations.map((s) => s.station_name || s.station_code),
        datasets: [
          {
            label: "Tickets",
            data: stations.map((s) => s.tickets || 0),
            backgroundColor: "#16a34a",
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
            text: "Tickets per Station",
            font: { size: 14, weight: "bold" },
          },
        },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  }
}

// Render Loyalty charts: points issued vs redeemed per month and the points
// earned by the top customers. Uses the existing palette colours only.
function renderLoyaltyReportCharts(reportData) {
  const months = reportData.by_month || [];
  const top = reportData.top_customers || [];
  const issuedCtx = document.getElementById("revenueChart")?.getContext("2d");
  const topCtx = document.getElementById("productsChart")?.getContext("2d");

  if (issuedCtx) {
    if (reportCharts?.revenue) reportCharts.revenue.destroy();
    reportCharts.revenue = new Chart(issuedCtx, {
      type: "bar",
      data: {
        labels: months.map((m) => m.month),
        datasets: [
          {
            label: __("pointsIssued"),
            data: months.map((m) => m.issued || 0),
            backgroundColor: "#2563eb",
            borderRadius: 6,
          },
          {
            label: __("pointsRedeemed"),
            data: months.map((m) => m.redeemed || 0),
            backgroundColor: "#16a34a",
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
            text: "Points Issued vs Redeemed per Month",
            font: { size: 14, weight: "bold" },
          },
        },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  }

  if (topCtx) {
    if (reportCharts?.products) reportCharts.products.destroy();
    reportCharts.products = new Chart(topCtx, {
      type: "bar",
      data: {
        labels: top.map((c) => c.customer || ""),
        datasets: [
          {
            label: __("pointsEarned"),
            data: top.map((c) => c.points_earned || 0),
            backgroundColor: "#16a34a",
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
            text: "Points Earned by Top Customers",
            font: { size: 14, weight: "bold" },
          },
        },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  }
}

// Render table based on report type
function renderReportTableByType(type, report) {
  const tableBody = document.getElementById("report-table-body");
  const tableHeader = document.getElementById("report-table-header");

  if (!tableBody) return;

  // One source of truth: both the visible table and the exports read these
  // columns and rows. The table shows one page (20 rows); exports always get
  // the full row list.
  const renderRows = (columns, rows, emptyText) => {
    if (typeof setReportExportData === "function") {
      setReportExportData(type, columns, rows, emptyText);
    }

    if (tableHeader) {
      tableHeader.innerHTML = `<tr>${columns
        .map((col) => {
          const cls =
            col.align === "center"
              ? ' class="text-center"'
              : col.align === "right"
                ? ' class="text-right"'
                : "";
          return `<th${cls}>${escapeHtml(col.label)}</th>`;
        })
        .join("")}</tr>`;
    }

    // Draw page 1 of the new report, or the empty placeholder (no bar).
    if (typeof renderReportRowsPage === "function") {
      renderReportRowsPage();
      return;
    }

    if (!rows || rows.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="${columns.length}" class="empty-state-cell">${emptyText}</td></tr>`;
      return;
    }
  };

  if (type === "sales") {
    const columns = [
      { key: "date", label: "Date" },
      { key: "order", label: "Order #" },
      { key: "customer", label: "Customer" },
      { key: "items", label: "Items", align: "center" },
      { key: "total", label: "Total", align: "right", type: "price" },
      { key: "payment", label: "Payment" },
    ];
    const rows = (report.raw_data || []).map((sale) => ({
      date: sale.date || new Date(sale.timestamp).toLocaleDateString(),
      order: `#${sale.id || sale.order_id || "N/A"}`,
      customer: sale.customer?.name || "Walk-in",
      items: Array.isArray(sale.items) ? sale.items.length : 0,
      total: sale.total || 0,
      payment: sale.paymentMethod || "Cash",
    }));
    renderRows(columns, rows, "No data to display");
  } else if (type === "inventory") {
    const columns = [
      {
        key: "name",
        label: "Item Name",
        render: (value) => `<strong>${escapeHtml(value || "")}</strong>`,
      },
      { key: "stock", label: "Stock", align: "right" },
      { key: "unit", label: "Unit" },
      { key: "cost", label: "Cost/Unit", align: "right", type: "price" },
      {
        key: "total_value",
        label: "Total Value",
        align: "right",
        type: "price",
      },
      {
        key: "status",
        label: "Status",
        render: (value, row) =>
          `<span class="${row.statusClass}">${escapeHtml(value || "")}</span>`,
      },
    ];
    const rows = (report.current_inventory || []).map((item) => ({
      name: item.name,
      stock: item.stock,
      unit: item.unit,
      cost: item.cost || 0,
      total_value: item.total_value || 0,
      status:
        item.stock_status === "in_stock"
          ? "In Stock"
          : item.stock_status === "low_stock"
            ? "Low Stock"
            : "Out of Stock",
      statusClass:
        item.stock_status === "in_stock"
          ? "badge-success"
          : item.stock_status === "low_stock"
            ? "badge-warning"
            : "badge-danger",
    }));
    renderRows(columns, rows, "No inventory data");
  } else if (type === "customers") {
    const columns = [
      {
        key: "name",
        label: "Customer Name",
        render: (value) => `<strong>${escapeHtml(value || "")}</strong>`,
      },
      { key: "phone", label: "Phone" },
      {
        key: "tier",
        label: "Tier",
        render: (value, row) =>
          `<span class="tier-badge ${row.tierClass}">${escapeHtml(value || "")}</span>`,
      },
      { key: "points", label: "Points", align: "right" },
      {
        key: "total_spent",
        label: "Total Spent",
        align: "right",
        type: "price",
      },
      { key: "visits", label: "Visits", align: "center" },
    ];
    const rows = (report.customers || []).map((customer) => ({
      name: customer.name,
      phone: customer.phone || "-",
      tier: customer.tier,
      tierClass:
        customer.tier === "Gold"
          ? "gold"
          : customer.tier === "Silver"
            ? "silver"
            : "bronze",
      points: customer.loyalty_points || 0,
      total_spent: customer.total_spent || 0,
      visits: customer.visit_count || 0,
    }));
    renderRows(columns, rows, "No customer data");
  } else if (type === "staff") {
    const columns = [
      {
        key: "staff",
        label: "Staff Name",
        render: (value) => `<strong>${escapeHtml(value || "")}</strong>`,
      },
      { key: "orders", label: "Orders", align: "center" },
      {
        key: "total_sales",
        label: "Total Sales",
        align: "right",
        type: "price",
      },
      {
        key: "avg_order",
        label: "Avg Order",
        align: "right",
        type: "price",
      },
      { key: "tips", label: "Tips", align: "right", type: "price" },
      {
        key: "unique_customers",
        label: "Unique Customers",
        align: "center",
      },
    ];
    const rows = (report.staff_performance || []).map((staff) => ({
      staff: staff.staff,
      orders: staff.order_count || 0,
      total_sales: staff.total_sales || 0,
      avg_order: staff.avg_order_value || 0,
      tips: staff.total_tips || 0,
      unique_customers: staff.unique_customers || 0,
    }));
    renderRows(columns, rows, "No staff data");
  } else if (type === "financial") {
    const columns = [
      { key: "sale_date", label: "Date" },
      { key: "order_count", label: "Orders", align: "center" },
      {
        key: "total_revenue",
        label: "Revenue",
        align: "right",
        type: "price",
      },
      { key: "total_tips", label: "Tips", align: "right", type: "price" },
      {
        key: "food_revenue",
        label: "Food Revenue",
        align: "right",
        type: "price",
      },
    ];
    const rows = (report.daily_breakdown || []).map((day) => ({
      sale_date: day.sale_date,
      order_count: day.order_count || 0,
      total_revenue: day.total_revenue || 0,
      total_tips: day.total_tips || 0,
      food_revenue: day.food_revenue || 0,
    }));
    renderRows(columns, rows, "No financial data");
  } else if (type === "kitchen_stations") {
    const columns = [
      {
        key: "station",
        label: "Station",
        render: (value) => `<strong>${escapeHtml(value || "")}</strong>`,
      },
      { key: "tickets", label: "Tickets", align: "center" },
      { key: "items", label: "Items", align: "center" },
      { key: "avg_wait", label: "Avg wait", align: "right" },
      { key: "avg_prep", label: "Avg prep", align: "right" },
      { key: "ready_under_5", label: "Ready under 5 min", align: "right" },
    ];
    const rows = (report.stations || []).map((station) => ({
      station: station.station_name || station.station_code,
      tickets: station.tickets || 0,
      items: station.items || 0,
      avg_wait: formatReportDuration(station.avg_wait_seconds),
      avg_prep: formatReportDuration(station.avg_prep_seconds),
      ready_under_5:
        station.percent_under_5_min === null ||
        station.percent_under_5_min === undefined
          ? "\u2014"
          : station.percent_under_5_min + "%",
    }));
    renderRows(columns, rows, "No station history in this range");
  } else if (type === "loyalty") {
    const reasonLabels = {
      earned: __("reasonEarned"),
      redeemed: __("reasonRedeemed"),
      adjustment: __("reasonAdjustment"),
    };
    const columns = [
      { key: "date", label: __("pointsDate") },
      {
        key: "customer",
        label: __("customerColumn"),
        render: (value) => `<strong>${escapeHtml(value || "")}</strong>`,
      },
      { key: "reason", label: __("pointsReason") },
      { key: "points", label: __("pointsColumn"), align: "right" },
      { key: "sale", label: __("pointsSale") },
      { key: "staff", label: __("pointsStaff") },
      { key: "notes", label: __("pointsNotes") },
    ];
    const rows = (report.ledger || []).map((row) => ({
      date: row.date ? new Date(row.date).toLocaleString() : "",
      customer: row.customer || "",
      reason: reasonLabels[row.reason] || row.reason || "",
      points: row.points > 0 ? "+" + row.points : String(row.points ?? ""),
      sale: row.sale ? "#" + row.sale : "\u2014",
      staff: row.staff || "",
      notes: row.notes || "",
    }));
    renderRows(columns, rows, __("pointsHistoryEmpty"));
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
  console.log("Loading CLV analytics from local data...");

  if (!customers || customers.length === 0) {
    console.log("No customers data available for CLV analytics");
    showNotification("No customer data available for analytics", "warning");
    return;
  }

  const totalCustomers = customers.length;
  const totalSpent = customers.reduce((sum, c) => sum + (c.totalSpent || 0), 0);
  const avgCLV = totalSpent / totalCustomers;

  // Calculate tier breakdown
  const goldCustomers = customers.filter((c) => customerTierPoints(c) >= 1000);
  const silverCustomers = customers.filter(
    (c) => customerTierPoints(c) >= 500 && customerTierPoints(c) < 1000,
  );
  const bronzeCustomers = customers.filter((c) => customerTierPoints(c) < 500);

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

  console.log("CLV analytics loaded from local data:", summary);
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
      `Gold tier customers spend ${((summary.gold_clv / summary.avg_clv - 1) * 100).toFixed(0)}% more than average`,
    );
  }

  // Churn risk insight
  if (summary.high_risk_customers > 0) {
    insights.push(
      `${summary.high_risk_customers} customers at high churn risk - consider re-engagement campaign`,
    );
  }

  // Growth opportunity
  if (bronzeCount > goldCount + silverCount) {
    insights.push(
      `${bronzeCount} bronze tier customers - upgrade potential of ${formatPrice((summary.gold_clv - summary.bronze_clv) * bronzeCount)}`,
    );
  }

  // Frequency insight
  if (summary.avg_visit_frequency > 0 && summary.avg_visit_frequency < 14) {
    insights.push(
      `Customers visit every ${Math.round(summary.avg_visit_frequency)} days on average`,
    );
  } else if (summary.avg_visit_frequency > 60) {
    insights.push(
      `Low visit frequency (every ${Math.round(summary.avg_visit_frequency)} days) - consider loyalty program`,
    );
  }

  // CLV growth
  if (summary.predicted_clv > summary.avg_clv) {
    insights.push(
      `Projected CLV growth: ${formatPrice(summary.predicted_clv - summary.avg_clv)} per customer`,
    );
  }

  insightsContainer.innerHTML = `
    <div style="display: flex; flex-direction: column; gap: 8px;">
      ${insights.map((insight) => `<div class="insight-item" style="padding: 8px; background: var(--color-surface-subtle); border-radius: 6px; border-left: 3px solid var(--color-primary);">${insight}</div>`).join("")}
      ${insights.length === 0 ? '<div class="empty-state empty-state--compact">Add more customer data to see insights</div>' : ""}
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
      avgTrendEl.innerHTML = `<span style="color: var(--color-success);">↑ ${growth}% predicted growth</span>`;
    } else if (growth < 0) {
      avgTrendEl.innerHTML = `<span style="color: var(--color-danger);">↓ ${Math.abs(growth)}% projected decline</span>`;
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
      (c) => customerTierPoints(c) >= 1000,
    ).length;
    const silverCount = customers.filter(
      (c) => customerTierPoints(c) >= 500 && customerTierPoints(c) < 1000,
    ).length;
    const bronzeCount = customers.filter(
      (c) => customerTierPoints(c) < 500,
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
          borderColor: "#2563eb",
          backgroundColor: "rgba(37, 99, 235, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: "y",
          pointBackgroundColor: "#2563eb",
          pointBorderColor: "var(--color-surface)",
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
        {
          label: "Unique Customers",
          data: customerData,
          borderColor: "#16a34a",
          backgroundColor: "rgba(22, 163, 74, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: "y1",
          pointBackgroundColor: "#16a34a",
          pointBorderColor: "var(--color-surface)",
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6,
        },
        {
          label: "Avg Order Value",
          data: avgOrderData,
          borderColor: "#d97706",
          backgroundColor: "rgba(217, 119, 6, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: "y",
          pointBackgroundColor: "#d97706",
          pointBorderColor: "var(--color-surface)",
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
          title: { display: true, text: "Revenue (KSh)", color: "#2563eb" },
          ticks: { callback: (v) => formatPrice(v) },
        },
        y1: {
          beginAtZero: true,
          position: "right",
          title: { display: true, text: "Customer Count", color: "#16a34a" },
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

  const tier = getCustomerTier(customerTierPoints(customer));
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
            <div class="stat-card clv-stat-card clv-stat-card--primary">
                <div class="stat-label clv-stat-label">Customer Lifetime Value</div>
                <div class="stat-value clv-stat-value">${formatPrice(customer.totalSpent || 0)}</div>
                <div class="stat-trend clv-stat-sub">total spent</div>
            </div>
            <div class="stat-card clv-stat-card clv-stat-card--neutral">
                <div class="stat-label clv-stat-label">Average Order Value</div>
                <div class="stat-value clv-stat-value">${formatPrice(avgOrderValue)}</div>
                <div class="stat-trend clv-stat-sub">per visit</div>
            </div>
            <div class="stat-card clv-stat-card clv-stat-card--success">
                <div class="stat-label clv-stat-label">Visit Count</div>
                <div class="stat-value clv-stat-value">${customer.visitCount || 0}</div>
                <div class="stat-trend clv-stat-sub">total visits</div>
            </div>
            <div class="stat-card clv-stat-card clv-stat-card--warning">
                <div class="stat-label clv-stat-label">Loyalty Points</div>
                <div class="stat-value clv-stat-value">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                <div class="stat-trend clv-stat-sub">points earned</div>
            </div>
        </div>
        
        <div class="customer-info" style="background: var(--color-surface-subtle); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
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
    return '<tr><td colspan="3" class="empty-state-cell">No purchase history available</td></tr>';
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
          borderColor: "#2563eb",
          backgroundColor: "rgba(37, 99, 235, 0.1)",
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#2563eb",
          pointBorderColor: "var(--color-surface)",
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
    const tier = getCustomerTier(customerTierPoints(customer));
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
  console.log("Opening CLV analytics for customer:", customerId);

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
                <i class="fas fa-spinner fa-spin" style="font-size: 32px; color: var(--color-primary);"></i>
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
  console.log("Rendering CLV modal for:", customer.name);
  console.log("Customer raw data:", customer);

  const contentDiv = document.getElementById("customer-clv-content");
  if (!contentDiv) return;

  const tier = getCustomerTier(customerTierPoints(customer));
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
  const tierPoints = customerTierPoints(customer);
  const pointsToNextTier =
    tier === "Gold" ? 0 : tier === "Silver" ? 1000 - tierPoints : 500 - tierPoints;
  const amountToNextTier = pointsToNextTier * 100;

  // Get purchase history from sales data - pass both name and ID
  const purchaseHistory = getCustomerPurchaseHistory(
    customer.name,
    customer.id,
  );

  console.log(`Total spent for ${customer.name}: KSh ${totalSpent}`);
  console.log(`Purchase history entries: ${purchaseHistory.length}`);
  console.log(
    `Running CLV: ${purchaseHistory.map((p) => p.running_clv).join(", ")}`,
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
            <div class="customer-avatar" style="width: 70px; height: 70px; background: var(--color-primary); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 15px;">
                <i class="fas fa-user" style="font-size: 32px; color: var(--color-surface);"></i>
            </div>
            <h2 style="margin: 0 0 5px 0;">${escapeHtml(customer.name)}</h2>
            <div>
                <span class="tier-badge ${tierClass}" style="font-size: 14px; padding: 6px 16px;">${tier} Tier</span>
            </div>
        </div>
        
        <!-- CLV Stats Grid -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 25px;">
            <div class="clv-stat-card clv-stat-card--primary">
                <div class="clv-stat-label">
                    <i class="fas fa-chart-line clv-stat-icon"></i> Customer Lifetime Value
                </div>
                <div class="clv-stat-value">${formatPrice(totalSpent)}</div>
                <div class="clv-stat-sub">total lifetime spend</div>
            </div>
            
            <div class="clv-stat-card clv-stat-card--neutral">
                <div class="clv-stat-label">
                    <i class="fas fa-shopping-bag clv-stat-icon"></i> Average Order Value
                </div>
                <div class="clv-stat-value">${formatPrice(avgOrderValue)}</div>
                <div class="clv-stat-sub">per transaction</div>
            </div>
            
            <div class="clv-stat-card clv-stat-card--success">
                <div class="clv-stat-label">
                    <i class="fas fa-calendar-check clv-stat-icon"></i> Total Visits
                </div>
                <div class="clv-stat-value">${customer.visitCount || 0}</div>
                <div class="clv-stat-sub">times visited</div>
            </div>
            
            <div class="clv-stat-card clv-stat-card--warning">
                <div class="clv-stat-label">
                    <i class="fas fa-star clv-stat-icon"></i> Loyalty Points
                </div>
                <div class="clv-stat-value">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                <div class="clv-stat-sub">points earned</div>
            </div>
        </div>
        
        <!-- Customer Info -->
        <div style="background: var(--color-surface-subtle); border-radius: 12px; padding: 20px; margin-bottom: 25px;">
            <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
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
        <div style="background: var(--color-surface); border-radius: 12px; padding: 20px; margin-bottom: 25px; border: 1px solid var(--color-border);">
            <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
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
        <div style="background: var(--color-surface); border-radius: 12px; padding: 20px; margin-bottom: 25px; border: 1px solid var(--color-border);">
            <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
                <i class="fas fa-history"></i> Purchase History
            </h4>
            <div style="overflow-x: auto; max-height: 300px;">
                <table style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background: var(--color-surface-subtle);">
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
        <div style="background: var(--color-success-soft); border-radius: 12px; padding: 20px; border-left: 4px solid var(--color-success);">
            <h4 style="margin: 0 0 10px 0; color: var(--color-text-strong);">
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

  console.log("Searching for purchase history:", {
    customerName,
    customerId,
  });
  console.log("Total sales records:", salesData.length);

  // Log sample to debug
  if (salesData.length > 0) {
    console.log("Sample sale record:", salesData[0]);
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

  console.log(`Found ${customerSales.length} purchases for ${customerName}`);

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
          borderColor: "#2563eb",
          backgroundColor: "rgba(37, 99, 235, 0.1)",
          borderWidth: 3,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#2563eb",
          pointBorderColor: "var(--color-surface)",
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
      `<i class="fas fa-money-bill-wave" style="color: var(--color-success); margin-right: 5px;"></i> Spend ${formatPrice(amountToNextTier)} more to reach ${pointsToNextTier <= 500 ? "Silver" : "Gold"} tier and unlock higher discounts!`,
    );
  } else {
    insights.push(
      `<i class="fas fa-trophy" style="color: var(--color-warning); margin-right: 5px;"></i> Congratulations! You've reached Gold tier with maximum 10% discount on all orders!`,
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
        `You're a frequent customer! Visit us ${Math.round(30 / avgDaysBetween)}x per month.`,
      );
    } else if (avgDaysBetween > 60) {
      insights.push(
        `We miss you! It's been a while since your last visit. Come back for a special treat!`,
      );
    }
  }

  // Average order value insight
  if (avgOrderValue > 1000) {
    insights.push(
      `You're a high-value customer with average orders over ${formatPrice(1000)}!`,
    );
  } else if (avgOrderValue < 200 && customer.visitCount > 3) {
    insights.push(
      `Consider trying our premium items to earn points faster!`,
    );
  }

  return insights;
}

// Render purchase history rows
function renderPurchaseHistoryRows(purchaseHistory) {
  if (!purchaseHistory || purchaseHistory.length === 0) {
    return `
            <tr>
                <td colspan="3" class="empty-state-cell">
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
                /* Separate print document: repeat the palette. */
                :root { --color-primary: #2563eb; --color-success: #16a34a; --color-danger: #dc2626; --color-warning: #d97706; --color-header: #f08a24; --color-sidebar: #1e293b; --color-sidebar-deep: #0f172a; --color-surface: #ffffff; --color-surface-page: #f8fafc; --color-surface-subtle: #fafbfc; --color-surface-muted: color-mix(in srgb, #e2e8f0 45%, #ffffff); --color-text: #1e293b; --color-text-strong: #0f172a; --color-muted: #64748b; --color-border: #e2e8f0; }
                body { font-family: Arial, sans-serif; margin: 40px; }
                h1 { color: var(--color-text-strong); border-bottom: 2px solid var(--color-primary); padding-bottom: 10px; }
                .stats-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 15px; margin: 20px 0; }
                .stat-card { background: var(--color-surface-subtle); padding: 15px; border-radius: 8px; text-align: center; }
                .stat-value { font-size: 24px; font-weight: bold; color: var(--color-text-strong); }
                table { width: 100%; border-collapse: collapse; margin: 20px 0; }
                th, td { padding: 10px; border: 1px solid var(--color-border); text-align: left; }
                th { background: var(--color-sidebar); color: var(--color-surface); }
                .text-right { text-align: right; }
                .footer { margin-top: 40px; text-align: center; color: var(--color-muted); font-size: 12px; }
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

  console.log("Granular permissions applied");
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
                    <div class="role-presets" style="background: var(--color-surface-subtle); border-radius: 8px; padding: 15px; margin-bottom: 20px;">
                        <h4 style="margin: 0 0 10px 0;"><i class="fas fa-bolt"></i> Quick Role Presets</h4>
                        <p style="font-size: 12px; color: var(--color-muted); margin-bottom: 10px;">Click a preset to quickly assign all permissions for that role:</p>
                        <div style="display: flex; flex-wrap: wrap; gap: 10px;">
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('admin')" style="background: var(--color-danger); color: var(--color-surface);">Admin (Full Access)</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('manager')" style="background: var(--color-warning); color: var(--color-surface);">Manager</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('supervisor')" style="background: var(--color-muted); color: var(--color-surface);">Supervisor</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('cashier')" style="background: var(--color-primary); color: var(--color-surface);">Cashier</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('cashier_senior')" style="background: var(--color-primary-hover); color: var(--color-surface);">Senior Cashier</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('cook')" style="background: var(--color-success); color: var(--color-surface);">Cook</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('chef')" style="background: var(--color-success-strong); color: var(--color-surface);">Chef</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('waiter')" style="background: var(--color-warning); color: var(--color-surface);">Waiter</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('stock_manager')" style="background: var(--color-success); color: var(--color-surface);">Stock Manager</button>
                            <button class="btn-sm" onclick="applyRolePresetToPermissions('accountant')" style="background: var(--color-muted); color: var(--color-surface);">Accountant</button>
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
            <div class="permission-category" style="border: 1px solid var(--color-border); border-radius: 8px; overflow: hidden;">
                <div class="category-header" style="display: flex; align-items: center; padding: 12px 15px; background: var(--color-surface-subtle); cursor: pointer;" onclick="toggleCategorySection('${categoryKey}')">
                    <i class="fas fa-chevron-right" style="transition: transform 0.2s; width: 20px;"></i>
                    <i class="fas ${category.icon}" style="width: 30px; color: var(--color-primary);"></i>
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
                    <code style="font-size: 10px; color: var(--color-muted); background: var(--color-surface-muted); padding: 2px 4px; border-radius: 3px;">${permKey}</code>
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
        item.style.backgroundColor = "var(--color-primary-soft)";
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

  // Show modal through the shared modal manager (stacking, focus, backdrop)
  ModalManager.open("table-selection-modal");
}

// Close table selection modal
window.closeTableSelectionModal = function () {
  if (ModalManager.isOpen("table-selection-modal")) {
    ModalManager.close("table-selection-modal");
  } else {
    const modal = document.getElementById("table-selection-modal");
    if (modal) modal.style.display = "none";
  }
  // Reset selections when closing without confirming
  selectedOrderType = null;
  selectedSectionId = null;
  selectedTableId = null;
  selectedTableNumber = null;
};

// Select order type (Dine In, Takeout, Delivery)
function selectOrderType(type) {
  console.log(`Order type selected: ${type}`);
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
        '<div class="empty-state">Select a section first</div>';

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
    console.log("Loading sections for table selection...");

    const response = await fetch("/api/table-sections", {
      credentials: "include",
    });
    const data = await response.json();

    const sectionSelect = document.getElementById("table-selection-section");
    if (!sectionSelect) {
      console.error("Section select element not found");
      return;
    }

    if (data.success && data.sections && data.sections.length > 0) {
      let options = '<option value="">-- Select Section --</option>';
      data.sections.forEach((section) => {
        options += `<option value="${section.id}" data-color="${section.color}" data-name="${section.name}">${escapeHtml(section.name)}</option>`;
      });
      sectionSelect.innerHTML = options;
      sectionSelect.disabled = false;
      console.log(`Loaded ${data.sections.length} sections`);
    } else {
      sectionSelect.innerHTML =
        '<option value="">No sections available. Please add sections in Settings.</option>';
      sectionSelect.disabled = true;
      console.warn("No sections found");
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
  const sectionSelect = document.getElementById("table-selection-section");
  const sectionId = sectionSelect ? sectionSelect.value : null;

  if (!sectionId) {
    const tablesGrid = document.getElementById("tables-selection-grid");
    if (tablesGrid)
      tablesGrid.innerHTML =
        '<div class="empty-state">Select a section first</div>';
    selectedSectionId = null;
    return;
  }

  selectedSectionId = parseInt(sectionId);
  console.log(`Loading tables for section: ${selectedSectionId}`);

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
          '<div class="empty-state">No tables in this section. Please add tables in Settings.</div>';
        return;
      }

      let html = "";

      sectionTables.forEach((table) => {
        const isOccupied = table.status === "occupied";
        const isReserved = table.status === "reserved";
        const isCleaning = table.status === "cleaning";

        let statusClass = "table-available";
        let statusText = "Available";
        let statusIcon = "";
        let bgColor = "var(--color-success-soft)";

        if (isOccupied) {
          statusClass = "table-occupied";
          statusText = "Occupied";
          statusIcon = "";
          bgColor = "var(--color-danger-soft)";
        } else if (isReserved) {
          statusClass = "table-reserved";
          statusText = "Reserved";
          statusIcon = "";
          bgColor = "var(--color-warning-soft)";
        } else if (isCleaning) {
          statusClass = "table-cleaning";
          statusText = "Cleaning";
          statusIcon = "";
          bgColor = "var(--color-primary-soft)";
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

      tablesGrid.innerHTML = html;
      console.log(`Loaded ${sectionTables.length} tables in grid layout`);
    } else {
      tablesGrid.innerHTML = '<div class="empty-state">No tables available</div>';
    }
  } catch (error) {
    console.error("Error loading tables:", error);
    const tablesGrid = document.getElementById("tables-selection-grid");
    if (tablesGrid)
      tablesGrid.innerHTML = '<div class="empty-state">Error loading tables</div>';
  }
}

// Select a table for the order
// Select a table for the order
function selectTableForOrder(tableId, tableNumber) {
  console.log(`Table selected: ${tableId} - ${tableNumber}`);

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
  });

  tableCard.classList.add("selected");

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
    tablesGrid.innerHTML = '<div class="empty-state">Select a section first</div>';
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
  // Menu prices are VAT-inclusive. Tax is the VAT part inside the subtotal;
  // the total must match the cart, payment modal and receipt.
  const vatFraction = taxRate / (100 + taxRate);
  const taxKES = roundToPrecision(subtotalKES * vatFraction, 2);
  const taxableKES = roundToPrecision(subtotalKES - taxKES, 2);
  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = roundToPrecision(
    taxableKES * discountRate,
    2,
  );
  const totalKES = roundToPrecision(taxableKES - loyaltyDiscountKES + taxKES, 2);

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
      itemsHtml || '<div class="empty-state empty-state--compact">No items</div>';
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
  console.log("confirmTableSelection called");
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

  // Now open the payment modal through the shared modal manager
  tipAmount = 0;
  currentPaymentMethod = "cash";
  updatePaymentModal();

  ModalManager.open("payment-modal", { closeOnBackdrop: false });
}

