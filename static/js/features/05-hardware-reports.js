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

  console.log(`Printer settings updated: ${type}`);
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

  console.log(`Scanner mode updated: ${mode}`);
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
            <div style="border-top: 1px dashed #0f172a; margin: 10px 0;"></div>
            <p><strong>Printer Test Page</strong></p>
            <p>Date: ${new Date().toLocaleString()}</p>
            <p>Printer Type: ${hardwareSettings.printer.type}</p>
            <p>Connection: ${hardwareSettings.printer.type === "network" ? hardwareSettings.printer.ip : "USB"}</p>
            <div style="border-top: 1px dashed #0f172a; margin: 10px 0;"></div>
            <p style="text-align: center;">Printer is working correctly!</p>
            <div style="border-top: 1px dashed #0f172a; margin: 10px 0;"></div>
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

    showNotification(`Scanner connected: ${device.productName}`, "success");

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
          console.log("Scanned:", barcode);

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
      barcodeInput.style.borderColor = "#16a34a";
      barcodeInput.style.backgroundColor = "var(--color-success-soft)";
      barcodeInput.placeholder = "Scanner ready - Scan barcode...";
    } else {
      barcodeInput.style.borderColor = "#dc2626";
      barcodeInput.style.backgroundColor = "var(--color-danger-soft)";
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
        `Scanner test successful! Scanned: ${event.detail}`,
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
            `Test successful! Scanned: ${barcodeInput.value}`,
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

const REPORT_PAGE_SIZE = 20;

let reportData = {
  currentPage: 1,
  pageSize: REPORT_PAGE_SIZE,
  totalPages: 1,
  // The full result set. The table draws one page of this list, but every
  // export reads all of it. Never replace this with the visible page slice.
  data: [],
  columns: [],
  emptyText: "No data to display",
  exportType: null,
  // The Item Sales block (item + size rows). Excel, CSV and PDF append it to
  // the detailed rows, so the export matches both tables on the screen.
  itemSales: null,
  // The Combo Components block (one row per combo part), appended after the
  // Item Sales block in every export.
  comboComponents: null,
  // The Loyalty Top Customers block (loyalty report only), appended last.
  loyaltyTopCustomers: null,
};

// Store exactly the rows and columns the Detailed Data table shows, so every
// export reads the same source as the screen. The optional fifth argument
// carries the Item Sales rows; leaving it out clears them for a new report.
function setReportExportData(type, columns, rows, emptyText, itemSales) {
  reportData.exportType = type || null;
  reportData.columns = Array.isArray(columns) ? columns : [];
  reportData.data = Array.isArray(rows) ? rows : [];
  reportData.emptyText = emptyText || "No data to display";
  setReportItemSalesData(itemSales);
  setReportLoyaltyTopData(null);
  reportData.totalPages = Math.max(
    1,
    Math.ceil(reportData.data.length / reportData.pageSize),
  );
  // A new report (new filters or a new type) always starts on page 1.
  reportData.currentPage = 1;
}

// The Item Sales table writes its rows here. They live in the same export
// store as the detailed rows, so Excel, CSV and PDF pick them up unchanged.
function setReportItemSalesData(itemSales) {
  reportData.itemSales =
    itemSales && Array.isArray(itemSales.columns) && itemSales.columns.length
      ? {
          title: itemSales.title || __("itemSales"),
          columns: itemSales.columns,
          rows: Array.isArray(itemSales.rows) ? itemSales.rows : [],
        }
      : null;
}

// The Combo Components table writes its rows here, next to the Item Sales
// block, so every export appends it after Item Sales without extra code.
function setReportComboComponentsData(comboComponents) {
  reportData.comboComponents =
    comboComponents &&
    Array.isArray(comboComponents.columns) &&
    comboComponents.columns.length
      ? {
          title: comboComponents.title || __("comboComponents"),
          columns: comboComponents.columns,
          rows: Array.isArray(comboComponents.rows)
            ? comboComponents.rows
            : [],
        }
      : null;
}

// The Loyalty Top Customers table writes its rows here, next to the other
// export blocks, so every export appends it without extra code.
function setReportLoyaltyTopData(topCustomers) {
  reportData.loyaltyTopCustomers =
    topCustomers &&
    Array.isArray(topCustomers.columns) &&
    topCustomers.columns.length
      ? {
          title: topCustomers.title || __("loyaltyTopCustomers"),
          columns: topCustomers.columns,
          rows: Array.isArray(topCustomers.rows) ? topCustomers.rows : [],
        }
      : null;
}

// The extra tables every export appends, in screen order: Item Sales first,
// then Combo Components, then Loyalty Top Customers. Excel, CSV and PDF all
// read this one list.
function reportExportBlocks() {
  return [
    reportData.itemSales,
    reportData.comboComponents,
    reportData.loyaltyTopCustomers,
  ].filter((block) => block && Array.isArray(block.rows) && block.rows.length);
}

// One row per item and size. totals and the charts stay per parent item.
const REPORT_ITEM_SALES_LIMIT = 20;
// One row per combo part. The list is short by nature, but the limit keeps a
// very busy menu honest.
const REPORT_COMBO_COMPONENTS_LIMIT = 20;

// A sale may carry items as an array or as a JSON string (older rows).
function reportSaleItems(sale) {
  const raw = sale && sale.items;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }
  return [];
}

function buildItemSalesRows(salesRows, limit = REPORT_ITEM_SALES_LIMIT) {
  const map = new Map();
  let grandTotal = 0;

  (salesRows || []).forEach((sale) => {
    reportSaleItems(sale).forEach((line) => {
      const name = (line && line.name ? String(line.name) : "").trim();
      if (!name) return;
      // Old sales have no variant_name; a simple item never has one.
      const variant = line.variant_name ? String(line.variant_name) : "—";
      const units = Number(line.quantity) || 1;
      const revenue = (Number(line.price) || 0) * units;
      const key = name + "\u0000" + variant;
      const entry = map.get(key) || { item: name, variant, units: 0, revenue: 0 };
      entry.units += units;
      entry.revenue += revenue;
      map.set(key, entry);
      grandTotal += revenue;
    });
  });

  const rows = [...map.values()]
    .sort(
      (a, b) =>
        b.revenue - a.revenue ||
        b.units - a.units ||
        a.item.localeCompare(b.item),
    )
    .slice(0, limit)
    .map((entry) => ({
      item: entry.item,
      variant: entry.variant,
      units: entry.units,
      revenue: entry.revenue,
      share:
        grandTotal > 0
          ? `${((entry.revenue / grandTotal) * 100).toFixed(1)}%`
          : "0.0%",
    }));

  const columns = [
    { key: "item", label: __("item") },
    { key: "variant", label: __("variant") },
    { key: "units", label: __("units"), align: "center" },
    { key: "revenue", label: __("revenue"), align: "right", type: "price" },
    { key: "share", label: __("shareOfSales"), align: "right" },
  ];

  return { title: __("itemSales"), columns, rows };
}

// A part quantity can be a fraction (1.5 portions), so a whole number prints
// without decimals and anything else keeps up to three.
function formatReportUnits(value) {
  const number = Number(value) || 0;
  return Number.isInteger(number) ? String(number) : number.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

// One row per combo part, built from sale.items[].combo_components.
// Units = how many combos x the part quantity; combos sold = how many combos
// sold with that part. No revenue: a combo is one sale at one price, so
// splitting that price across the parts would invent numbers.
function buildComboComponentRows(
  salesRows,
  limit = REPORT_COMBO_COMPONENTS_LIMIT,
) {
  const map = new Map();

  (salesRows || []).forEach((sale) => {
    reportSaleItems(sale).forEach((line) => {
      const combo = (line && line.name ? String(line.name) : "").trim();
      const parts =
        line && Array.isArray(line.combo_components) ? line.combo_components : [];
      // A plain line has no parts, so it never reaches this table.
      if (!combo || !parts.length) return;
      const combos = Number(line.quantity) || 1;

      parts.forEach((part) => {
        const name = (part && part.name ? String(part.name) : "").trim();
        if (!name) return;
        const partUnits = Number(part.quantity) || 0;
        const key = combo + "\u0000" + name;
        const entry = map.get(key) || {
          combo,
          component: name,
          units: 0,
          combos: 0,
        };
        entry.units += combos * partUnits;
        entry.combos += combos;
        map.set(key, entry);
      });
    });
  });

  const rows = [...map.values()]
    .sort(
      (a, b) =>
        b.combos - a.combos ||
        b.units - a.units ||
        a.combo.localeCompare(b.combo) ||
        a.component.localeCompare(b.component),
    )
    .slice(0, limit);

  const columns = [
    { key: "combo", label: __("combo") },
    { key: "component", label: __("component") },
    { key: "units", label: __("units"), align: "center" },
    { key: "combos", label: __("combosSold"), align: "center" },
  ];

  return { title: __("comboComponents"), columns, rows };
}

// Draw the Combo Components table and hand the same rows to the export store.
// The card stays hidden when no sale carries a combo.
function renderComboComponentsTable(salesRows) {
  const card = document.getElementById("combo-components-card");
  const body = document.getElementById("combo-components-body");
  if (!card || !body) return;

  const built = buildComboComponentRows(salesRows || []);
  setReportComboComponentsData(built.rows.length ? built : null);

  if (!built.rows.length) {
    card.style.display = "none";
    body.innerHTML = "";
    return;
  }

  card.style.display = "";
  body.innerHTML = built.rows
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.combo)}</td>
        <td>${escapeHtml(row.component)}</td>
        <td class="text-center">${escapeHtml(formatReportUnits(row.units))}</td>
        <td class="text-center">${row.combos}</td>
      </tr>`,
    )
    .join("");
}

// Draw the Item Sales table and hand the same rows to the export store.
function renderItemSalesTable(salesRows) {
  const card = document.getElementById("item-sales-card");
  const body = document.getElementById("item-sales-body");
  if (!card || !body) return;

  const built = buildItemSalesRows(salesRows || []);
  setReportItemSalesData(built.rows.length ? built : null);

  if (!built.rows.length) {
    card.style.display = "none";
    body.innerHTML = "";
    return;
  }

  card.style.display = "";
  body.innerHTML = built.rows
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.item)}</td>
        <td>${escapeHtml(row.variant)}</td>
        <td class="text-center">${row.units}</td>
        <td class="text-right">${escapeHtml(formatPrice(row.revenue))}</td>
        <td class="text-right">${escapeHtml(row.share)}</td>
      </tr>`,
    )
    .join("");
}

// Draw the Loyalty Top Customers table and hand the same rows to the export
// store. The card stays hidden for other report types.
function renderLoyaltyTopCustomersTable(topCustomers) {
  const card = document.getElementById("loyalty-top-customers-card");
  const body = document.getElementById("loyalty-top-customers-body");
  if (!card || !body) return;

  const tierLabels = {
    bronze: __("tierBronze"),
    silver: __("tierSilver"),
    gold: __("tierGold"),
  };
  const rows = (topCustomers || []).map((entry) => ({
    customer: entry.customer || "",
    tier: tierLabels[entry.tier] || entry.tier || "",
    lifetime_points: entry.lifetime_points || 0,
    points_earned: entry.points_earned || 0,
    points_redeemed: entry.points_redeemed || 0,
    spend: entry.spend || 0,
  }));
  const columns = [
    { key: "customer", label: __("customerColumn") },
    { key: "tier", label: __("tier") },
    { key: "lifetime_points", label: __("lifetimePoints"), align: "right" },
    { key: "points_earned", label: __("pointsEarned"), align: "right" },
    { key: "points_redeemed", label: __("pointsRedeemed"), align: "right" },
    { key: "spend", label: __("spendInRange"), align: "right", type: "price" },
  ];
  setReportLoyaltyTopData(
    rows.length ? { title: __("loyaltyTopCustomers"), columns, rows } : null,
  );

  if (!rows.length) {
    card.style.display = "none";
    body.innerHTML = "";
    return;
  }

  card.style.display = "";
  body.innerHTML = rows
    .map(
      (row) => `<tr>
        <td><strong>${escapeHtml(row.customer)}</strong></td>
        <td>${escapeHtml(row.tier)}</td>
        <td class="text-right">${row.lifetime_points}</td>
        <td class="text-right">${row.points_earned}</td>
        <td class="text-right">${row.points_redeemed}</td>
        <td class="text-right">${escapeHtml(formatPrice(row.spend))}</td>
      </tr>`,
    )
    .join("");
}

function reportExportColumns() {
  if (reportData.columns && reportData.columns.length) {
    return reportData.columns;
  }
  return [
    { key: "date", label: "Date" },
    { key: "order", label: "Order #" },
    { key: "customer", label: "Customer" },
    { key: "items", label: "Items", align: "center" },
    { key: "total", label: "Total", align: "right", type: "price" },
    { key: "payment", label: "Payment" },
  ];
}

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
  } else if (type === "kitchen_stations") {
    groupBy.innerHTML = `
            <option value="station" data-i18n="station">Station</option>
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
      '<tr><td colspan="4" class="empty-state-cell">No data to display</td></tr>';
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
                <i class="fas fa-chart-bar" style="font-size: 48px; color: var(--color-muted); margin-bottom: 15px;"></i>
                <h3 style="color: var(--color-muted); margin-bottom: 10px;">No Data Available</h3>
                <p style="color: var(--color-muted);">No sales data found for the selected period.</p>
                <p style="color: var(--color-muted); margin-top: 10px;">Complete some transactions to see reports here.</p>
            </div>
        `;
  }

  if (tableBody) {
    tableBody.innerHTML =
      '<tr><td colspan="6" class="empty-state-cell">No data to display</td></tr>';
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
              "#2563eb",
              "#16a34a",
              "#d97706",
              "#1e293b",
              "#64748b",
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
            backgroundColor: "#2563eb",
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

// Draw one page of the Detailed Data table from reportData.data.
// This is a view only: exports always use the full reportData.data list.
function renderReportRowsPage() {
  const tableBody = document.getElementById("report-table-body");
  if (!tableBody) return;

  const columns = reportExportColumns();
  const rows = reportData.data || [];

  if (rows.length === 0) {
    tableBody.innerHTML = `<tr><td colspan="${columns.length}" class="empty-state-cell">${escapeHtml(reportData.emptyText || "No data to display")}</td></tr>`;
    updateReportPagination();
    return;
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / reportData.pageSize));
  reportData.totalPages = totalPages;
  reportData.currentPage = Math.min(
    Math.max(1, reportData.currentPage),
    totalPages,
  );

  const startIdx = (reportData.currentPage - 1) * reportData.pageSize;
  const pageRows = rows.slice(startIdx, startIdx + reportData.pageSize);

  tableBody.innerHTML = pageRows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const cls =
            col.align === "center"
              ? ' class="text-center"'
              : col.align === "right"
                ? ' class="text-right"'
                : "";
          const value = row[col.key];
          const text =
            col.type === "price"
              ? formatPrice(Number(value) || 0)
              : value === null || value === undefined
                ? ""
                : String(value);
          const html = col.render ? col.render(value, row) : escapeHtml(text);
          return `<td${cls}>${html}</td>`;
        })
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  updateReportPagination();
}

// Page numbers to draw, with "..." gaps for long ranges: 1 2 … 8
function reportPageList(current, total) {
  if (total <= 5) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages = new Set([1, total]);
  for (let i = current - 1; i <= current + 1; i++) {
    if (i >= 1 && i <= total) pages.add(i);
  }

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const list = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) list.push("...");
    list.push(page);
  });
  return list;
}

// Render report table with real data (legacy path, kept for old callers)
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
      '<tr><td colspan="6" class="empty-state-cell">No data to display</td></tr>';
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
  if (!paginationDiv) return;

  const totalRows = (reportData.data || []).length;

  // No rows: keep the empty placeholder and show no pagination bar.
  if (totalRows === 0) {
    paginationDiv.innerHTML = "";
    paginationDiv.style.display = "none";
    return;
  }

  paginationDiv.style.display = "";

  const totalPages = Math.max(1, Math.ceil(totalRows / reportData.pageSize));
  reportData.totalPages = totalPages;
  reportData.currentPage = Math.min(
    Math.max(1, reportData.currentPage),
    totalPages,
  );

  const firstRow = (reportData.currentPage - 1) * reportData.pageSize + 1;
  const lastRow = Math.min(
    reportData.currentPage * reportData.pageSize,
    totalRows,
  );

  let html = `<span class="pagination-info">Showing ${firstRow}&ndash;${lastRow} of ${totalRows}</span>`;

  html += `<button type="button" class="pagination-step" onclick="goToReportPage(${reportData.currentPage - 1})" ${reportData.currentPage === 1 ? "disabled" : ""}><i class="fas fa-chevron-left" aria-hidden="true"></i> Previous</button>`;

  reportPageList(reportData.currentPage, totalPages).forEach((page) => {
    if (page === "...") {
      html += `<span class="pagination-ellipsis">…</span>`;
      return;
    }
    html += `<button type="button" onclick="goToReportPage(${page})" class="${page === reportData.currentPage ? "active" : ""}" ${page === reportData.currentPage ? 'aria-current="page"' : ""}>${page}</button>`;
  });

  html += `<button type="button" class="pagination-step" onclick="goToReportPage(${reportData.currentPage + 1})" ${reportData.currentPage === totalPages ? "disabled" : ""}>Next <i class="fas fa-chevron-right" aria-hidden="true"></i></button>`;

  paginationDiv.innerHTML = html;
}

// Go to page in report table
function goToReportPage(page) {
  if (page < 1 || page > reportData.totalPages) return;
  reportData.currentPage = page;
  renderReportRowsPage();
}

// A filter change starts a new view: go back to page 1.
function resetReportPageOnFilterChange() {
  reportData.currentPage = 1;
  if ((reportData.data || []).length > 0) renderReportRowsPage();
}

document.addEventListener("DOMContentLoaded", function () {
  ["report-type", "group-by", "start-date", "end-date"].forEach((id) => {
    const field = document.getElementById(id);
    if (field) field.addEventListener("change", resetReportPageOnFilterChange);
  });
});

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
                        /* The print window is a separate document: repeat the
                           palette so the shared variables resolve here. */
                        :root { --color-primary: #2563eb; --color-success: #16a34a; --color-danger: #dc2626; --color-warning: #d97706; --color-header: #f08a24; --color-sidebar: #1e293b; --color-sidebar-deep: #0f172a; --color-surface: #ffffff; --color-surface-page: #f8fafc; --color-surface-subtle: #fafbfc; --color-surface-muted: color-mix(in srgb, #e2e8f0 45%, #ffffff); --color-text: #1e293b; --color-text-strong: #0f172a; --color-muted: #64748b; --color-border: #e2e8f0; }
                        body {
                            font-family: Arial, sans-serif;
                            margin: 40px;
                            text-align: center;
                        }
                        h1 {
                            color: var(--color-text-strong);
                            border-bottom: 2px solid var(--color-primary);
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
                            border: 1px solid var(--color-border);
                            border-radius: 8px;
                            padding: 10px;
                        }
                        .info {
                            color: var(--color-muted);
                            margin: 20px 0;
                            font-size: 14px;
                        }
                        .footer {
                            margin-top: 40px;
                            color: var(--color-muted);
                            font-size: 12px;
                            border-top: 1px dashed var(--color-muted);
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
                        <button onclick="window.print()" style="padding: 10px 20px; background: var(--color-primary); color: var(--color-surface); border: none; border-radius: 4px; cursor: pointer; margin-right: 10px;">
                            <i class="fas fa-print"></i> Print Chart
                        </button>
                        <button onclick="window.close()" style="padding: 10px 20px; background: var(--color-danger); color: var(--color-surface); border: none; border-radius: 4px; cursor: pointer;">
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

// Export data in various formats.
// Exports are NOT page-scoped: they always write every row of the report
// (reportData.data), never just the page shown in the Detailed Data table.
function exportData(format) {
  const data = reportData.data || [];
  const columns = reportExportColumns();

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

  const cellText = (row, col) => {
    const value = row[col.key];
    if (col.type === "price") return formatPrice(Number(value) || 0);
    if (value === null || value === undefined) return "";
    return String(value);
  };
  const cellRaw = (row, col) => {
    const value = row[col.key];
    if (col.type === "price") return (Number(value) || 0).toFixed(2);
    if (value === null || value === undefined) return "";
    return String(value);
  };
  const csvEscape = (value) => `"${String(value).replace(/"/g, '""')}"`;
  const priceColumn = columns.find((col) => col.type === "price");
  const totalSum = priceColumn
    ? data.reduce(
        (sum, row) => sum + (Number(row[priceColumn.key]) || 0),
        0,
      )
    : 0;

  if (format === "csv") {
    try {
      // Convert to CSV using the same columns as the table
      const csvRows = [];
      csvRows.push(columns.map((col) => csvEscape(col.label)).join(","));

      data.forEach((row) => {
        const values = columns.map((col) =>
          col.type === "price"
            ? cellRaw(row, col)
            : csvEscape(cellRaw(row, col)),
        );
        csvRows.push(values.join(","));
      });

      // The extra tables go below, with the same rows as the screen: Item
      // Sales first, then Combo Components.
      reportExportBlocks().forEach((block) => {
        csvRows.push("");
        csvRows.push(csvEscape(block.title || __("itemSales")));
        csvRows.push(block.columns.map((col) => csvEscape(col.label)).join(","));
        block.rows.forEach((row) => {
          const values = block.columns.map((col) =>
            col.type === "price"
              ? cellRaw(row, col)
              : csvEscape(cellRaw(row, col)),
          );
          csvRows.push(values.join(","));
        });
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
      html += "td,th{padding:8px;border:1px solid var(--color-border);}";
      html += "th{background:var(--color-sidebar);color:white;font-weight:bold;}";
      html += "tr:nth-child(even){background:var(--color-surface-subtle);}";
      html += ".total-row{font-weight:bold;background:var(--color-border);}";
      html += "</style>";
      html += "</head><body>";
      html += "<h2>Sales Report</h2>";
      html += `<p>Period: ${startDate} to ${endDate}</p>`;
      html += `<p>Generated on: ${new Date().toLocaleString()}</p>`;
      html += '<table border="1" cellspacing="0" cellpadding="5">';
      html += "<thead><tr>";
      columns.forEach((col) => {
        const align =
          col.align === "right"
            ? ' align="right"'
            : col.align === "center"
              ? ' align="center"'
              : "";
        html += `<th${align}>${escapeHtml(col.label)}</th>`;
      });
      html += "</tr></thead>";
      html += "<tbody>";

      data.forEach((row) => {
        html += "<tr>";
        columns.forEach((col) => {
          const align =
            col.align === "right"
              ? ' align="right"'
              : col.align === "center"
                ? ' align="center"'
                : "";
          html += `<td${align}>${escapeHtml(cellText(row, col))}</td>`;
        });
        html += "</tr>";
      });

      // Add total row
      if (priceColumn) {
        const priceIdx = columns.indexOf(priceColumn);
        const before = priceIdx + 1;
        const after = columns.length - priceIdx - 1;
        html += `<tr class="total-row">`;
        html += `<td colspan="${before}" align="right"><strong>Total:</strong></td>`;
        html += `<td align="right"><strong>${formatPrice(totalSum)}</strong></td>`;
        for (let i = 0; i < after; i++) html += "<td></td>";
        html += "</tr>";
      }
      html += "</tbody>";

      html += "</table>";
      html += `<p><em>${data.length} rows total</em></p>`;

      // Extra tables: Item Sales (one row per item and size), then Combo
      // Components (one row per combo part).
      reportExportBlocks().forEach((block) => {
        html += `<h2>${escapeHtml(block.title || __("itemSales"))}</h2>`;
        html += '<table border="1" cellspacing="0" cellpadding="5"><thead><tr>';
        block.columns.forEach((col) => {
          const align =
            col.align === "right"
              ? ' align="right"'
              : col.align === "center"
                ? ' align="center"'
                : "";
          html += `<th${align}>${escapeHtml(col.label)}</th>`;
        });
        html += "</tr></thead><tbody>";
        block.rows.forEach((row) => {
          html += "<tr>";
          block.columns.forEach((col) => {
            const align =
              col.align === "right"
                ? ' align="right"'
                : col.align === "center"
                  ? ' align="center"'
                  : "";
            html += `<td${align}>${escapeHtml(cellText(row, col))}</td>`;
          });
          html += "</tr>";
        });
        html += "</tbody></table>";
        html += `<p><em>${block.rows.length} rows</em></p>`;
      });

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

        // Build rows with the same columns as the table
        let tableRows = "";
        data.forEach((row) => {
          tableRows += "<tr>";
          columns.forEach((col) => {
            const cls =
              col.align === "center"
                ? ' class="text-center"'
                : col.align === "right"
                  ? ' class="text-right"'
                  : "";
            tableRows += `<td${cls}>${escapeHtml(cellText(row, col))}</td>`;
          });
          tableRows += "</tr>";
        });

        const tableHeadHtml = columns
          .map((col) => {
            const cls =
              col.align === "center"
                ? ' class="text-center"'
                : col.align === "right"
                  ? ' class="text-right"'
                  : "";
            return `<th${cls}>${escapeHtml(col.label)}</th>`;
          })
          .join("");

        let totalRowHtml = "";
        if (priceColumn) {
          const priceIdx = columns.indexOf(priceColumn);
          const before = priceIdx + 1;
          const after = columns.length - priceIdx - 1;
          totalRowHtml =
            `<tr class="total-row"><td colspan="${before}" class="text-right"><strong>Grand Total:</strong></td>` +
            `<td class="text-right"><strong>${formatPrice(totalSum)}</strong></td>` +
            "<td></td>".repeat(after) +
            "</tr>";
        }

        // Extra tables for the printed report: Item Sales, then Combo
        // Components, with the same rows as the screen.
        let itemSalesHtml = "";
        reportExportBlocks().forEach((block) => {
          const head = block.columns
            .map((col) => {
              const cls =
                col.align === "center"
                  ? ' class="text-center"'
                  : col.align === "right"
                    ? ' class="text-right"'
                    : "";
              return `<th${cls}>${escapeHtml(col.label)}</th>`;
            })
            .join("");
          const body = block.rows
            .map((row) => {
              const cells = block.columns
                .map((col) => {
                  const cls =
                    col.align === "center"
                      ? ' class="text-center"'
                      : col.align === "right"
                        ? ' class="text-right"'
                        : "";
                  return `<td${cls}>${escapeHtml(cellText(row, col))}</td>`;
                })
                .join("");
              return `<tr>${cells}</tr>`;
            })
            .join("");
          itemSalesHtml += `
                        <h3>${escapeHtml(block.title || __("itemSales"))}</h3>
                        <table>
                            <thead><tr>${head}</tr></thead>
                            <tbody>${body}</tbody>
                        </table>`;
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
                            /* Separate print document: repeat the palette. */
                            :root { --color-primary: #2563eb; --color-success: #16a34a; --color-danger: #dc2626; --color-warning: #d97706; --color-header: #f08a24; --color-sidebar: #1e293b; --color-sidebar-deep: #0f172a; --color-surface: #ffffff; --color-surface-page: #f8fafc; --color-surface-subtle: #fafbfc; --color-surface-muted: color-mix(in srgb, #e2e8f0 45%, #ffffff); --color-text: #1e293b; --color-text-strong: #0f172a; --color-muted: #64748b; --color-border: #e2e8f0; }
                            body {
                                font-family: Arial, sans-serif;
                                margin: 40px;
                                color: var(--color-text-strong);
                            }
                            h1 {
                                color: var(--color-text-strong);
                                border-bottom: 2px solid var(--color-primary);
                                padding-bottom: 10px;
                            }
                            .restaurant-header {
                                text-align: center;
                                margin-bottom: 30px;
                                padding-bottom: 15px;
                                border-bottom: 1px solid var(--color-border);
                            }
                            .restaurant-name {
                                font-size: 24px;
                                font-weight: bold;
                                margin-bottom: 5px;
                                color: var(--color-text-strong);
                            }
                            .restaurant-address {
                                color: var(--color-muted);
                                font-size: 12px;
                                margin: 3px 0;
                            }
                            .header {
                                margin-bottom: 30px;
                                color: var(--color-muted);
                                line-height: 1.6;
                            }
                            .summary-cards {
                                display: flex;
                                gap: 20px;
                                margin-bottom: 30px;
                                flex-wrap: wrap;
                            }
                            .card {
                                background: var(--color-surface-subtle);
                                border-left: 4px solid var(--color-primary);
                                padding: 15px 20px;
                                border-radius: 8px;
                                min-width: 150px;
                            }
                            .card.primary { border-left-color: var(--color-primary); }
                            .card.success { border-left-color: var(--color-success); }
                            .card.warning { border-left-color: var(--color-warning); }
                            .card .label {
                                font-size: 12px;
                                color: var(--color-muted);
                                margin-bottom: 5px;
                            }
                            .card .value {
                                font-size: 24px;
                                font-weight: bold;
                                color: var(--color-text-strong);
                            }
                            table {
                                width: 100%;
                                border-collapse: collapse;
                                margin-top: 20px;
                                font-size: 14px;
                            }
                            th {
                                background: var(--color-sidebar);
                                color: var(--color-surface);
                                padding: 12px;
                                text-align: left;
                                font-weight: 600;
                            }
                            td {
                                padding: 10px 12px;
                                border-bottom: 1px solid var(--color-border);
                            }
                            tr:nth-child(even) {
                                background: var(--color-surface-subtle);
                            }
                            tr:hover {
                                background: var(--color-surface-muted);
                            }
                            .text-right {
                                text-align: right;
                            }
                            .text-center {
                                text-align: center;
                            }
                            .total-row {
                                font-weight: bold;
                                background: var(--color-border) !important;
                            }
                            .footer {
                                margin-top: 40px;
                                text-align: center;
                                color: var(--color-muted);
                                font-size: 12px;
                                border-top: 1px dashed var(--color-muted);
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
                                <tr>${tableHeadHtml}</tr>
                            </thead>
                            <tbody>
                                ${tableRows}
                                ${totalRowHtml}
                            </tbody>
                        </table>
                        ${itemSalesHtml}
                        
                        <div class="footer">
                            <p>${escapeHtml(restaurant.name || "Restaurant POS")}</p>
                            <p>${__("Thank you for dining with us!")}</p>
                            <p>${__("Please come again")}</p>
                        </div>
                        
                        <div class="no-print" style="text-align: center; margin-top: 30px;">
                            <button onclick="window.print()" style="padding: 10px 20px; background: var(--color-primary); color: var(--color-surface); border: none; border-radius: 4px; cursor: pointer; margin-right: 10px;">
                                <i class="fas fa-print"></i> Print Report
                            </button>
                            <button onclick="window.close()" style="padding: 10px 20px; background: var(--color-danger); color: var(--color-surface); border: none; border-radius: 4px; cursor: pointer;">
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

