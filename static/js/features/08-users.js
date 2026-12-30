// =============================================
// PERMISSIONS MANAGEMENT
// =============================================

function applyPermissions() {
  console.log("applyPermissions CALLED");
  console.log("currentUser:", currentUser);

  if (!currentUser) {
    console.warn("applyPermissions: currentUser is null!");
    return;
  }

  // Ensure permissions object exists with defaults
  if (!currentUser.permissions) {
    console.warn("User permissions not defined, creating defaults");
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
    console.warn("No tabs visible! Forcing overview tab to be visible.");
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

  console.log("Permissions applied:", {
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
          console.log(`Switching to first visible tab: ${match[1]}`);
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
  console.log(`hasPermission called with: "${permission}"`);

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
let userFormStations = [];

// Branch active stations for the Default station selects in the user forms.
function populateDefaultStationSelects() {
  const options =
    '<option value="" data-i18n="noneAllStations">' +
    __("None (All stations)") +
    "</option>" +
    userFormStations
      .filter((station) => station.is_active)
      .map(
        (station) =>
          '<option value="' +
          escapeHtml(String(station.id)) +
          '">' +
          escapeHtml(station.name || station.code) +
          "</option>",
      )
      .join("");
  ["new-user-default-station", "edit-user-default-station"].forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;
    const previous = select.value;
    select.innerHTML = options;
    if (previous) select.value = previous;
  });
}

async function loadUserFormStations() {
  try {
    const response = await fetch("/api/kitchen-stations", {
      credentials: "include",
    });
    const data = await response.json();
    userFormStations = data.success ? data.stations || [] : [];
  } catch (error) {
    userFormStations = [];
  }
  populateDefaultStationSelects();
}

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
      console.log(`Loaded ${users.length} users from API`);
      return users;
    } else {
      throw new Error("API returned no users");
    }
  } catch (error) {
    console.error("API failed, using localStorage:", error);
    const saved = localStorage.getItem("users");
    if (saved) {
      users = JSON.parse(saved);
      console.log(`Loaded ${users.length} users from localStorage`);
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

  // Populate branch selects and the Default station select
  populateBranchSelects();
  await loadUserFormStations();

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
  const newDefaultStation = document.getElementById(
    "new-user-default-station",
  );
  if (newDefaultStation) newDefaultStation.value = "";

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

  const defaultStationValue = (selectId) => {
    const select = document.getElementById(selectId);
    const value = select ? select.value : "";
    return value ? parseInt(value, 10) : null;
  };

  // CRITICAL: Create user object WITHOUT an 'id' field
  // Let the database generate the ID
  const newUser = {
    name: name,
    pin: pin,
    email: document.getElementById("new-user-email")?.value || "",
    role: role,
    permissions: permissions,
    // 'staff' is a UI-only label; the API only accepts role templates.
    role_template: getTemplateNameFromRole(role),
    default_station_id: defaultStationValue("new-user-default-station"),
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
      console.log(`User saved to DATABASE with ID: ${data.id}`);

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
      // Matches the manager template in app/permissions.py, which grants the
      // settings and users categories. tests/test_authz_matrix.py keeps the two
      // in step: a preview that understates real access is a security illusion.
      return {
        pos: true,
        kitchen: true,
        inventory: true,
        reports: true,
        settings: true,
        manageUsers: true,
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

  // Default KDS station: empty means All stations.
  const defaultStationSelect = document.getElementById(
    "edit-user-default-station",
  );
  if (defaultStationSelect) {
    const stationId = user.default_station_id;
    defaultStationSelect.value = stationId ? String(stationId) : "";
  }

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

  const defaultStationSelect = document.getElementById(
    "edit-user-default-station",
  );
  const defaultStationId = defaultStationSelect && defaultStationSelect.value
    ? parseInt(defaultStationSelect.value, 10)
    : null;

  // Build update data
  const updateData = {
    name: name,
    role_template: roleTemplate,
    default_station_id: defaultStationId,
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
            border-bottom: 1px solid var(--color-border);
            transition: background 0.2s;
        }
        
        .user-item:hover {
            background: var(--color-surface-subtle);
        }
        
        .user-item.current-user {
            background: var(--color-success-soft);
            border-left: 4px solid var(--color-success);
        }
        
        .user-item-info {
            display: flex;
            align-items: center;
            gap: 15px;
            flex: 1;
        }
        
        .user-item-avatar i {
            font-size: 40px;
            color: var(--color-muted);
        }
        
        .user-item.current-user .user-item-avatar i {
            color: var(--color-success);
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
            background: var(--color-success);
            color: var(--color-surface);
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
            background: var(--color-danger-soft);
            color: var(--color-danger);
        }
        
        .user-item-role.role-warning {
            background: var(--color-warning-soft);
            color: var(--color-warning);
        }
        
        .user-item-role.role-success {
            background: var(--color-success-soft);
            color: var(--color-success);
        }
        
        .user-item-role.role-info {
            background: var(--color-primary-soft);
            color: var(--color-primary);
        }
        
        .user-item-pin, .user-item-created {
            color: var(--color-muted);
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
            background: var(--color-success-soft);
            color: var(--color-success);
        }
        
        .branch-badge.no-branch {
            background: var(--color-danger-soft);
            color: var(--color-danger);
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
            background: var(--color-primary-soft);
            border-radius: 6px;
        }
        
        .branch-tag {
            background: var(--color-surface);
            padding: 4px 10px;
            border-radius: 16px;
            font-size: 12px;
            border: 1px solid var(--color-primary);
            color: var(--color-primary);
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        
        .branch-tag i {
            font-size: 10px;
            color: var(--color-danger);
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
            border: 1px solid var(--color-border);
            border-radius: 6px;
            font-size: 13px;
        }
        
        .branch-multi-select option {
            padding: 8px;
        }
        
        .branch-multi-select option:checked {
            background: var(--color-primary);
            color: var(--color-surface);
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
            background: var(--color-surface);
            border: 1px solid var(--color-border);
            border-radius: 6px;
        }
        
        .permission-checkbox-item:hover {
            background: var(--color-primary-soft);
            border-color: var(--color-primary);
        }
        
        .permission-checkbox-item input[type="checkbox"] {
            width: 18px;
            height: 18px;
            margin-right: 10px;
            accent-color: var(--color-primary);
        }
        
        .permission-checkbox-item label {
            flex: 1;
            cursor: pointer;
            font-size: 14px;
            color: var(--color-text-strong);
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
            background: var(--color-danger);
            color: var(--color-surface);
        }
        
        .role-preset-badge.manager {
            background: var(--color-warning);
            color: var(--color-surface);
        }
        
        .role-preset-badge.cook {
            background: var(--color-success);
            color: var(--color-surface);
        }
        
        .role-preset-badge.staff {
            background: var(--color-primary);
            color: var(--color-surface);
        }
        
        .role-preset-badge:hover {
            transform: translateY(-2px);
            box-shadow: 0 2px 8px rgba(0,0,0,0.2);
        }
        
        .permission-preview {
            padding: 8px;
            background: var(--color-surface-subtle);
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
            background: var(--color-primary-soft);
            color: var(--color-primary);
        }
        
        .permission-badge.kitchen {
            background: var(--color-warning-soft);
            color: var(--color-warning);
        }
        
        .permission-badge.inventory {
            background: var(--color-success-soft);
            color: var(--color-success-strong);
        }
        
        .permission-badge.reports {
            background: var(--color-surface-muted);
            color: var(--color-text);
        }
        
        .permission-badge.admin {
            background: var(--color-surface-muted);
            color: var(--color-muted);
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

