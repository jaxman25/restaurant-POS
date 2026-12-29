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

    console.log("API unavailable - saving setup to localStorage only");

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
            icon: "/static/restaurant-pos-square-symbol.png",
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
  } else if (typeof systemLoginLogoHtml === "function") {
    loginLogo.innerHTML = systemLoginLogoHtml();
  } else {
    loginLogo.innerHTML =
      '<img src="/static/restaurant-pos-square-symbol.png" alt="Restaurant POS" class="login-logo-img">';
  }

  // Also update restaurant name if available
  const loginRestaurantName = document.getElementById("login-restaurant-name");
  if (loginRestaurantName && info.name) {
    loginRestaurantName.textContent = info.name;
  }
}

// Add this helper function to update sidebar logo. With no uploaded logo the
// rail shows the system square symbol, which a later upload replaces.
function updateSidebarLogo(info) {
  const sidebarLogo = document.getElementById("sidebar-logo");
  if (!sidebarLogo) return;

  if (info.logo) {
    sidebarLogo.innerHTML = `<img src="${info.logo}" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">`;
  } else if (typeof systemLogoHtml === "function") {
    sidebarLogo.innerHTML = systemLogoHtml();
  } else {
    sidebarLogo.innerHTML =
      '<img src="/static/restaurant-pos-square-symbol.png" alt="" class="sidebar-logo-img">';
  }
}

// LOGIN FUNCTION
async function login() {
  console.log("LOGIN FUNCTION STARTED");

  if (isLockedOut()) {
    clearPin();
    return;
  }

  if (currentPin.length < 6 || currentPin.length > 8) {
    showNotification(__("Enter 6-8 Digit PIN"), "error");
    return;
  }

  console.log("Sending login request for PIN:", currentPin.length, "digits");

  try {
    const response = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ pin: currentPin }),
    });

    console.log("Login response status:", response.status);

    const data = await response.json();
    console.log("Login response data:", data);

    if (data.success) {
      console.log("Login successful for user:", data.user.name);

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
      const staffName = document.getElementById("current-staff-name");
      if (staffName) staffName.textContent = currentUser.name;

      console.log("Calling applyPermissions...");
      // Apply permissions based on user role
      applyPermissions();

      // In normal use every script has loaded before the login screen shows.
      // A slow page can call login() sooner, so a helper from a later script is
      // used only when it is there.
      console.log("Loading restaurant info...");
      if (typeof loadRestaurantInfo === "function") await loadRestaurantInfo();

      console.log("Initializing branches...");
      if (typeof initBranches === "function") await initBranches();

      console.log("Showing dashboard...");
      document.getElementById("login-screen").style.display = "none";
      document.getElementById("dashboard").style.display = "block";

      restoreLastActiveTab();
      initSessionManagement();

      console.log("Loading all data...");
      if (typeof loadAllData === "function") await loadAllData();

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
          console.log("Testing hashed PIN - valid:", isValid);
        } else {
          // Plain text PIN (legacy or setup issue)
          isValid = currentPin === user.pin;
          console.log("Testing plain PIN - valid:", isValid);
        }

        if (isValid) {
          foundUser = user;
          break;
        }
      }

      if (foundUser) {
        console.log("Offline login successful for user:", foundUser.name);
        console.log("Used hashed comparison:", usedHashedComparison);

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
        const staffName = document.getElementById("current-staff-name");
        if (staffName) staffName.textContent = currentUser.name;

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
          `User ${currentUser.name} logged in offline at ${new Date().toLocaleString()}`,
        );
        console.log(
          "PIN format:",
          usedHashedComparison ? "Hashed " : "Plain Text ",
        );

        // Try to initialize WebSocket (will reconnect when online)
        setTimeout(() => {
          if (currentUser && navigator.onLine) {
            console.log(
              "Attempting WebSocket connection in offline mode...",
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
  console.log("Logging out...");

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
    console.log("Initializing WebSocket connection...");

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
      console.log(`WebSocket connected: ${socket.id}`);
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
          console.log("Joined kitchen room");
        }

        // Join POS room if user has POS permission or is staff/cashier/waiter
        const hasPOSAccess =
          hasPermission("pos") ||
          currentUser?.role === "staff" ||
          currentUser?.role === "cashier" ||
          currentUser?.role === "waiter";
        if (hasPOSAccess) {
          socket.emit("join_pos", {});
          console.log("Joined POS room");
        }
      }

      if (socketReconnectAttempts === 0) {
        showNotification("Real-time connection established", "success");
      }
    });

    socket.on("disconnect", (reason) => {
      console.log(`WebSocket disconnected: ${reason}`);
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
      console.log(`WebSocket reconnect attempt ${attemptNumber}`);
      socketReconnectAttempts = attemptNumber;
    });

    socket.on("reconnect", (attemptNumber) => {
      console.log(`WebSocket reconnected after ${attemptNumber} attempts`);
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
      console.log("New order received:", order);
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
            icon: "/static/restaurant-pos-square-symbol.png",
          });
        }
        showNotification(
          `New order #${order.order_id} from ${order.table}!`,
          "info",
        );
      }
    });

    // Handle inventory updates
    socket.on("inventory_updated", (data) => {
      console.log("Inventory update received:", data);
      if (
        document.getElementById("inventory-tab")?.classList.contains("active")
      ) {
        loadInventory();
      }
      updateLowStockAlerts();
    });

    // Handle order status changes
    socket.on("order_status_changed", (data) => {
      console.log("Order status changed:", data);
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
      console.log("Menu updated, refreshing...");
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
      console.log("Table status changed:", data);
      if (
        document.getElementById("overview-tab")?.classList.contains("active") ||
        document.getElementById("pos-tab")?.classList.contains("active")
      ) {
        loadTables();
      }
    });

    // Handle connected confirmation
    socket.on("connected", (data) => {
      console.log("Server confirmed connection:", data);
    });
  } catch (error) {
    console.error("Failed to initialize WebSocket:", error);
    socketConnected = false;
    webSocketInitialized = false;
  }
}

function disconnectWebSocket() {
  console.log("Disconnecting WebSocket...");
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

    // Handle number keys (0-9).
    // A numeric keypad digit reports e.key "0"-"9" as well, so this one
    // branch covers both the main row and the numpad. The e.code fallback
    // below runs only when e.key is not a digit (Num Lock off, where a numpad
    // key reports End or an arrow). Never run both: that adds two digits.
    const digitRegex = /^[0-9]$/;
    const numpadRegex = /^Numpad([0-9])$/;
    const numpadMatch = numpadRegex.exec(e.code || "");
    if (digitRegex.test(e.key) || numpadMatch) {
      e.preventDefault();
      addPin(digitRegex.test(e.key) ? Number(e.key) : Number(numpadMatch[1]));
      return;
    }

    // Handle Backspace or Delete (numpad Delete when Num Lock is on, and the
    // numpad decimal key which also clears a digit)
    if (
      e.key === "Backspace" ||
      e.key === "Delete" ||
      e.code === "NumpadDecimal" ||
      e.code === "NumpadDelete"
    ) {
      e.preventDefault();
      deletePin();
      return;
    }

    // Handle Escape or 'c' or 'C' to clear
    if (e.key === "Escape" || e.key === "c" || e.key === "C") {
      e.preventDefault();
      clearPin();
      return;
    }

    // Handle Enter to submit/login (numpad Enter sends e.key "Enter")
    if (e.key === "Enter" || e.code === "NumpadEnter") {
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

