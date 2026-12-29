// =============================================
// RESTAURANT SETTINGS FUNCTIONS
// =============================================

async function openRestaurantSettings() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access Denied"), "error");
    return;
  }

  // Kept outside the try: the checkbox at the end needs it in both paths.
  let stationSetting = false;

  try {
    const response = await fetch(`${API_BASE}/api/restaurant/info`, {
      credentials: "include",
    });
    const info = await response.json();
    stationSetting = info.show_station_on_receipt === true;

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
    stationSetting = info.show_station_on_receipt === true;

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

  // A single-station branch never sees the receipt station setting: with one
  // station the label adds nothing, so v1 behaviour stays as it is.
  const stationBox = document.getElementById("settings-show-station-on-receipt");
  if (stationBox) stationBox.checked = stationSetting;
  refreshStationReceiptSetting();

  document.getElementById("restaurant-settings-modal").style.display = "flex";
}

/**
 * Show the receipt station checkbox only when the branch has more than one
 * active station. Network trouble keeps it hidden (the safe v1 behaviour).
 */
async function refreshStationReceiptSetting() {
  const group = document.getElementById("settings-station-receipt-group");
  if (!group) return;
  let activeCount = 0;
  try {
    const response = await fetch("/api/kitchen-stations", {
      credentials: "include",
    });
    const data = await response.json();
    activeCount = (data.stations || []).filter((s) => s.is_active).length;
  } catch (error) {
    activeCount = 0;
  }
  group.style.display = activeCount > 1 ? "" : "none";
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

  const stationGroup = document.getElementById("settings-station-receipt-group");
  const stationBox = document.getElementById("settings-show-station-on-receipt");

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

  // Only send the key when the checkbox is on screen, so a single-station
  // branch keeps whatever it had and the old payload stays valid.
  if (stationGroup && stationGroup.style.display !== "none" && stationBox) {
    info.show_station_on_receipt = stationBox.checked === true;
  }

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
      console.log("Restaurant settings saved to DATABASE");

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

// The system square symbol stands in for the fork/spoon icon when no logo is
// uploaded. It is a default, not an override: an uploaded logo replaces it, and
// removing the logo brings it back.
const SYSTEM_LOGO_SRC = "/static/restaurant-pos-square-symbol.png";

function systemLogoHtml() {
  return `<img src="${SYSTEM_LOGO_SRC}" alt="" class="sidebar-logo-img">`;
}

function systemLoginLogoHtml() {
  return `<img src="${SYSTEM_LOGO_SRC}" alt="Restaurant POS" class="login-logo-img">`;
}

function updateLogoDisplay(logoData) {
  // Update sidebar logo
  const sidebarLogo = document.getElementById("sidebar-logo");
  if (sidebarLogo) {
    if (logoData) {
      sidebarLogo.innerHTML = `<img src="${logoData}" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">`;
    } else {
      sidebarLogo.innerHTML = systemLogoHtml();
    }
  }

  // Update login screen logo
  const loginLogo = document.querySelector(".login-logo");
  if (loginLogo) {
    if (logoData) {
      loginLogo.innerHTML = `<img src="${logoData}" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
    } else {
      loginLogo.innerHTML = systemLoginLogoHtml();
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

    console.log("Restaurant info loaded:", info.name);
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
  console.log("Opening menu management");

  const modal = document.getElementById("menu-management-modal");
  if (!modal) {
    console.error("Menu modal not found");
    showNotification("Error: Menu modal not found", "error");
    return;
  }

  modal.style.display = "flex";

  // Load fresh menu items for display
  loadMenuItemsForDisplay();

  // Fill the station selector from the branch stations.
  if (typeof loadStationsForMenuManagement === "function") {
    loadStationsForMenuManagement();
  }

  // Refresh in the background so station chips match the database; the cached
  // rows stay visible until the answer arrives.
  refreshMenuItemsForManagement();
};

function refreshMenuItemsForManagement() {
  fetch("/api/menu-items", {
    credentials: "include",
    headers: { "Cache-Control": "no-cache" },
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!data || !data.success) return;
      menuItems = data.items || [];
      try {
        localStorage.setItem("menuItems", JSON.stringify(menuItems));
      } catch (e) {
        /* storage can be full or blocked; the list still renders */
      }
      displayMenuItems(menuItems);
    })
    .catch(() => {
      /* keep the cached rows when the refresh fails */
    });
}

window.closeMenuManagementModal = function () {
  console.log("Closing menu management");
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
  console.log("Loading menu items for display");

  const list = document.getElementById("menu-items-list");
  if (!list) {
    console.error("Menu items list element not found");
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
      console.log("Menu items loaded from API:", data);
      if (data.items && data.items.length > 0) {
        displayMenuItems(data.items);
        menuItems = data.items;
        localStorage.setItem("menuItems", JSON.stringify(data.items));
      } else if (data.success === false) {
        console.log("API returned error, using localStorage");
      } else {
        // An empty menu is a real answer, so show the placeholder instead of
        // leaving "Loading menu items..." on screen forever.
        menuItems = [];
        localStorage.setItem("menuItems", JSON.stringify([]));
        displayMenuItems([]);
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
      '<div class="empty-state">No menu items yet. Add your first item above.</div>';
    return;
  }

  let html = '<div style="display: flex; flex-direction: column; gap: 10px;">';

  items.forEach((item) => {
    const safeName = escapeHtml(item.name);
    const safeCategory = escapeHtml(item.category);

    // Sizes: the row shows the lowest–highest active size price instead of the
    // single item price, and a neutral count badge. Every size switched off
    // reads as unavailable, the same way the till tile does.
    const allVariants = Array.isArray(item.variants) ? item.variants : [];
    const activeVariants = allVariants.filter((variant) => variant.is_active);
    const hasVariants = allVariants.length > 0;
    const allVariantsOff = hasVariants && activeVariants.length === 0;
    const variantBadge = hasVariants
      ? `<span class="menu-variant-badge" title="This item sells in ${allVariants.length} sizes"><i class="fas fa-layer-group"></i> ${escapeHtml(
          __("variantsCount").replace("{count}", allVariants.length),
        )}</span>`
      : "";
    const safePrice = allVariantsOff
      ? `<span class="menu-variant-unavailable">${escapeHtml(__("Unavailable"))}</span>`
      : hasVariants
        ? escapeHtml(menuVariantRangeText(activeVariants))
        : escapeHtml(formatPrice(item.price));

    // Get recipe status
    const hasRecipe = item.ingredient_count > 0;
    const recipeBadge = hasRecipe
      ? '<span class="badge-success"><i class="fas fa-check"></i> Recipe Ready</span>'
      : '<span class="badge-warning"><i class="fas fa-exclamation-triangle"></i> No Recipe</span>';

    // A combo is an item that owns part rows. It has no recipe of its own, so
    // the recipe badge says nothing useful: a neutral part count replaces it.
    const isCombo = !!item.has_components;
    const comboParts = Array.isArray(item.components) ? item.components : [];
    const comboBadge = isCombo
      ? `<span class="menu-combo-badge" title="This item is a combo"><i class="fas fa-box-open"></i> ${escapeHtml(
          __("combo"),
        )} \u00b7 ${escapeHtml(
          __(comboParts.length === 1 ? "comboPartOne" : "comboPartsCount").replace(
            "{count}",
            comboParts.length,
          ),
        )}</span>`
      : "";

    // Two lines inside one row: the name with its badges, then the meta chips.
    // The price and the four buttons sit in one group, so nothing clips.
    html += `<div class="menu-item-row" data-item-id="${item.id}">`;
    html += '<div class="menu-item-main">';
    html += '<div class="menu-item-icon"><i class="fas fa-utensils"></i></div>';
    html += '<div class="menu-item-text">';
    html += '<div class="menu-item-title">';
    html += `<span class="menu-item-name">${safeName}</span>`;
    if (!isCombo) html += recipeBadge;
    html += variantBadge;
    html += comboBadge;
    html += "</div>";
    html += '<div class="menu-item-meta">';
    html += `<span class="menu-item-category">${safeCategory}</span>`;
    // Neutral chip per routed station (one in the first version).
    (item.stations || []).forEach((station) => {
      html += `<span class="menu-station-chip" title="Kitchen station"><i class="fas fa-fire"></i> ${escapeHtml(station.name)}</span>`;
    });
    if (hasRecipe) {
      html += `<span class="menu-item-ingredients"><i class="fas fa-list-ul"></i> ${item.ingredient_count} ingredients</span>`;
    }
    html += "</div>";
    html += "</div>";
    html += "</div>";
    html += '<div class="menu-item-row-side">';
    html += allVariantsOff
      ? `<span class="menu-item-price menu-item-price--off">${safePrice}</span>`
      : `<span class="menu-item-price">${safePrice}</span>`;
    html += '<div class="menu-item-row-actions">';
    html += `<button class="btn-sm btn-secondary menu-variants-btn" data-variants-item-id="${item.id}" data-variants-item-name="${safeName}" title="Add or change the sizes of this item">`;
    html += '<i class="fas fa-layer-group"></i> <span data-i18n="variants">Variants</span>';
    html += "</button>";
    html += `<button class="btn-sm btn-secondary menu-components-btn" data-components-item-id="${item.id}" data-components-item-name="${safeName}" title="Choose the parts of this combo" aria-label="Choose the parts of ${safeName}">`;
    html += `<i class="fas fa-box-open"></i> <span data-i18n="comboParts">${escapeHtml(__("comboParts"))}</span>`;
    html += "</button>";
    html += `<button class="btn-sm btn-secondary menu-stations-btn" data-stations-item-id="${item.id}" data-stations-item-name="${safeName}" title="Choose the station that prepares this item">`;
    html += '<i class="fas fa-fire"></i> Stations';
    html += "</button>";
    // A combo has no recipe of its own: its parts carry theirs.
    if (!isCombo) {
      html += `<button class="btn-sm btn-info recipe-menu-item-btn" data-recipe-item-id="${item.id}" data-recipe-item-name="${safeName}" title="Manage Recipe">`;
      html += '<i class="fas fa-list-ul"></i> Recipe';
      html += "</button>";
    }
    html += `<button class="delete-menu-item-btn" data-delete-item-id="${item.id}" data-item-name="${safeName}" aria-label="Delete ${safeName}">`;
    html += '<i class="fas fa-trash"></i>';
    html += "</button>";
    html += "</div>";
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
  const recipeButtons = list.querySelectorAll(".recipe-menu-item-btn");
  recipeButtons.forEach((btn) => {
    btn.removeEventListener("click", handleRecipeClick);
    btn.addEventListener("click", handleRecipeClick);
  });
  const stationButtons = list.querySelectorAll(".menu-stations-btn");
  stationButtons.forEach((btn) => {
    btn.removeEventListener("click", handleMenuItemStationsClick);
    btn.addEventListener("click", handleMenuItemStationsClick);
  });
  const variantButtons = list.querySelectorAll(".menu-variants-btn");
  variantButtons.forEach((btn) => {
    btn.removeEventListener("click", handleMenuItemVariantsButtonClick);
    btn.addEventListener("click", handleMenuItemVariantsButtonClick);
  });
  const componentButtons = list.querySelectorAll(".menu-components-btn");
  componentButtons.forEach((btn) => {
    btn.removeEventListener("click", handleMenuItemComponentsButtonClick);
    btn.addEventListener("click", handleMenuItemComponentsButtonClick);
  });
}

// Lowest–highest price of the active sizes, e.g. "KSh 500 – 1,800".
function menuVariantRangeText(variants) {
  const prices = (variants || [])
    .map((variant) => Number(variant.price))
    .filter((price) => isFinite(price));
  if (!prices.length) return "";
  const number = (value) =>
    value.toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? `KSh ${number(low)}` : `KSh ${number(low)} – ${number(high)}`;
}

function handleMenuItemVariantsButtonClick(event) {
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget;
  const itemId = button.getAttribute("data-variants-item-id");
  const itemName = button.getAttribute("data-variants-item-name");
  if (itemId) openMenuItemVariants(parseInt(itemId, 10), itemName);
}

// Separate handler for the Stations button on a menu item row
function handleMenuItemStationsClick(event) {
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget;
  const itemId = button.getAttribute("data-stations-item-id");
  const itemName = button.getAttribute("data-stations-item-name");
  if (itemId && typeof openMenuItemStations === "function") {
    openMenuItemStations(parseInt(itemId), itemName);
  }
}

// Separate handler function for recipe clicks
function handleRecipeClick(event) {
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget;
  const itemId = button.getAttribute("data-recipe-item-id");
  const itemName = button.getAttribute("data-recipe-item-name");

  if (itemId) {
    window.manageRecipe(parseInt(itemId), itemName);
  }
}

// Separate handler function for delete clicks
function handleDeleteClick(event) {
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget;
  const itemId = button.getAttribute("data-delete-item-id");
  const itemName = button.getAttribute("data-item-name");

  if (itemId) {
    console.log("Delete button clicked for item ID:", itemId);
    // Call the delete function
    deleteMenuItem(parseInt(itemId));
  }
}

// ===== Menu item combo parts editor =====
// Shared by the Add New Menu Item form (scope "new") and the Parts dialog
// (scope "dialog"). A part is a plain menu item of this branch: a combo cannot
// contain another combo, and the API checks the same rules again.
const MAX_MENU_COMPONENTS = 20;
// True while the Variants dialog edits a combo: the multiplier is fixed at 1.
let menuItemVariantsComboMode = false;

function componentScopeContainers(scope) {
  const isDialog = scope === "dialog";
  return {
    rows: document.getElementById(isDialog ? "menu-item-components-rows" : "new-item-components-rows"),
    empty: document.getElementById(isDialog ? "menu-item-components-empty" : "new-item-components-empty"),
    summary: document.getElementById(isDialog ? "menu-item-components-summary" : "new-item-components-summary"),
  };
}

// Items that may be a part: plain items of this branch. A combo is never a
// part of another combo.
function componentCandidates(scope) {
  const ownId = scope === "dialog"
    ? Number(document.getElementById("menu-item-components-id").value)
    : null;
  return (Array.isArray(menuItems) ? menuItems : []).filter(
    (item) =>
      !item.has_components &&
      !(Array.isArray(item.components) && item.components.length) &&
      Number(item.id) !== ownId,
  );
}

function readComponentRows(scope) {
  const { rows: container } = componentScopeContainers(scope);
  if (!container) return [];
  return [...container.querySelectorAll("[data-component-row]")].map((rowEl) => {
    const item = rowEl.querySelector('[data-component-field="item"]');
    const quantity = rowEl.querySelector('[data-component-field="quantity"]');
    return {
      component_item_id: item && item.value ? Number(item.value) : null,
      quantity: quantity ? quantity.value.trim() : "1",
    };
  });
}

// Same rules and wording as the server (_clean_components), checked here first.
function validateComponentRows(rows) {
  if (rows.length > MAX_MENU_COMPONENTS) {
    return `Too many components (maximum ${MAX_MENU_COMPONENTS})`;
  }
  // A bundle of one item is not a combo. An empty list is allowed: it turns
  // the item back into a plain item.
  if (rows.length === 1) {
    return __("comboMinParts");
  }
  const seen = new Set();
  for (const row of rows) {
    if (!row.component_item_id) return "Choose a part item for every row";
    if (seen.has(row.component_item_id)) return "A component can appear only once";
    seen.add(row.component_item_id);
    const quantity = Number(row.quantity);
    if (row.quantity === "" || !isFinite(quantity) || quantity <= 0) {
      return "Component quantity must be greater than zero";
    }
    if (quantity > 99) return "Component quantity must be 99 or less";
  }
  return null;
}

function componentRowHtml(row, scope) {
  const candidates = componentCandidates(scope);
  const selected = row.component_item_id ? Number(row.component_item_id) : null;
  const options = ['<option value="">-- Select item --</option>'].concat(
    candidates.map((item) => {
      const chosen = selected === Number(item.id) ? " selected" : "";
      return `<option value="${item.id}"${chosen}>${escapeHtml(item.name)}</option>`;
    }),
  ).join("");
  const quantity = row.quantity === undefined || row.quantity === null || row.quantity === ""
    ? "1"
    : escapeHtml(String(row.quantity));
  return `
    <div class="variant-editor-row combo-part-row" data-component-row data-component-scope="${scope}">
      <div class="variant-editor-fields">
        <label class="variant-editor-field variant-editor-field--name">
          <span class="variant-editor-label">${escapeHtml(__("partItem"))}</span>
          <select class="form-control" data-component-field="item" aria-label="${escapeHtml(__("partItem"))}">${options}</select>
        </label>
        <label class="variant-editor-field variant-editor-field--price">
          <span class="variant-editor-label">${escapeHtml(__("partQuantity"))}</span>
          <input type="number" class="form-control" data-component-field="quantity" step="0.001" min="0.001" max="99" value="${quantity}" aria-label="${escapeHtml(__("partQuantity"))}">
        </label>
      </div>
      <div class="variant-editor-row-side">
        <div class="variant-editor-order">
          <button type="button" class="btn-sm btn-secondary" data-component-action="up" aria-label="${escapeHtml(__("variantMoveUp"))}" title="${escapeHtml(__("variantMoveUp"))}"><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="btn-sm btn-secondary" data-component-action="down" aria-label="${escapeHtml(__("variantMoveDown"))}" title="${escapeHtml(__("variantMoveDown"))}"><i class="fas fa-arrow-down"></i></button>
          <button type="button" class="btn-sm btn-secondary" data-component-action="remove" aria-label="${escapeHtml(__("comboRemovePart"))}" title="${escapeHtml(__("comboRemovePart"))}"><i class="fas fa-trash"></i></button>
        </div>
      </div>
    </div>`;
}

// The a-la-carte sum is a hint only: nothing here is ever priced or charged.
function updateComponentSummary(scope) {
  const { summary } = componentScopeContainers(scope);
  if (!summary) return;
  const rows = readComponentRows(scope);
  if (!rows.length) {
    summary.textContent = "";
    return;
  }
  let partsTotal = 0;
  rows.forEach((row) => {
    const item = (Array.isArray(menuItems) ? menuItems : []).find(
      (entry) => Number(entry.id) === Number(row.component_item_id),
    );
    const price = item ? Number(item.price) || 0 : 0;
    partsTotal += price * (Number(row.quantity) || 0);
  });
  const priceField = scope === "dialog"
    ? document.getElementById("menu-item-combo-price")
    : document.getElementById("new-menu-price");
  const comboPrice = priceField ? Number(priceField.value) : 0;
  let text = __("comboPartsCost")
    .replace("{parts}", formatPrice(partsTotal))
    .replace("{price}", formatPrice(isFinite(comboPrice) ? comboPrice : 0));
  const saving = partsTotal - (isFinite(comboPrice) ? comboPrice : 0);
  if (saving > 0.001) {
    text += " " + __("comboSaving").replace("{saving}", formatPrice(saving));
  }
  summary.textContent = text;
}

function renderComponentRows(scope, rows) {
  const { rows: container, empty } = componentScopeContainers(scope);
  if (!container) return;
  const list = Array.isArray(rows) ? rows : [];
  container.innerHTML = list.map((row) => componentRowHtml(row, scope)).join("");
  container.style.display = list.length ? "" : "none";
  if (empty) empty.style.display = list.length ? "none" : "";
  updateComponentSummary(scope);

  if (!container.dataset.componentWired) {
    container.dataset.componentWired = "1";
    container.addEventListener("click", handleComponentRowClick);
    container.addEventListener("change", (event) => {
      const field = event.target && event.target.getAttribute("data-component-field");
      if (field === "item") updateComponentSummary(scope);
    });
    container.addEventListener("input", (event) => {
      const field = event.target && event.target.getAttribute("data-component-field");
      if (field === "quantity") updateComponentSummary(scope);
    });
    // Each editor prices the combo in its own price field; typing there moves
    // the a-la-carte hint with it.
    const priceField = document.getElementById(
      scope === "new" ? "new-menu-price" : "menu-item-combo-price",
    );
    if (priceField && !priceField.dataset.componentWired) {
      priceField.dataset.componentWired = "1";
      priceField.addEventListener("input", () => updateComponentSummary(scope));
    }
  }
}

// One click handler for up / down / remove inside either parts editor.
function handleComponentRowClick(event) {
  const button = event.target.closest("[data-component-action]");
  if (!button) return;
  event.preventDefault();
  const rowEl = button.closest("[data-component-row]");
  if (!rowEl) return;
  const scope = rowEl.getAttribute("data-component-scope") || "dialog";
  const action = button.getAttribute("data-component-action");
  const rows = readComponentRows(scope);
  const index = [...rowEl.parentElement.querySelectorAll("[data-component-row]")].indexOf(rowEl);
  if (index < 0) return;
  if (action === "remove") {
    rows.splice(index, 1);
  } else if (action === "up" && index > 0) {
    [rows[index - 1], rows[index]] = [rows[index], rows[index - 1]];
  } else if (action === "down" && index < rows.length - 1) {
    [rows[index + 1], rows[index]] = [rows[index], rows[index + 1]];
  } else {
    return;
  }
  renderComponentRows(scope, rows);
}

function addComponentRowToScope(scope) {
  const existing = readComponentRows(scope);
  if (existing.length >= MAX_MENU_COMPONENTS) {
    showNotification(`Too many components (maximum ${MAX_MENU_COMPONENTS})`, "error");
    return;
  }
  existing.push({ component_item_id: null, quantity: "1" });
  renderComponentRows(scope, existing);
  const { rows: container } = componentScopeContainers(scope);
  const last = container && container.querySelector("[data-component-row]:last-child [data-component-field='item']");
  if (last) last.focus();
}

function addNewItemComponentRow() {
  addComponentRowToScope("new");
}

function addMenuItemComponentRow() {
  addComponentRowToScope("dialog");
}

function readNewItemComponents() {
  return readComponentRows("new");
}

function clearNewItemComponents() {
  renderComponentRows("new", []);
}

async function openMenuItemComponents(itemId, itemName) {
  const item = (Array.isArray(menuItems) ? menuItems : []).find(
    (entry) => Number(entry.id) === Number(itemId),
  );
  const nameLabel = document.getElementById("menu-item-components-name");
  if (nameLabel) nameLabel.textContent = itemName || item?.name || "";
  document.getElementById("menu-item-components-id").value = itemId;
  const priceField = document.getElementById("menu-item-combo-price");
  if (priceField) priceField.value = item ? Number(item.price) || 0 : 0;

  // An item with active sizes takes its price from the lowest size, so the
  // field is locked and points at the Sizes dialog instead of failing on save.
  const lockedBySizes = !!(item && activeMenuItemVariants(item).length);
  setComboPriceLocked(lockedBySizes);

  // The API spells the fields differently from the editor rows.
  const savedRows = ((item && item.components) || []).map((row) => ({
    component_item_id: row.component_item_id,
    quantity: row.quantity,
  }));
  renderComponentRows("dialog", savedRows);
  ModalManager.open("menu-item-components-modal");
}

function setComboPriceLocked(locked) {
  const priceField = document.getElementById("menu-item-combo-price");
  if (!priceField) return;
  priceField.readOnly = !!locked;
  priceField.setAttribute("aria-readonly", locked ? "true" : "false");
  const hint = document.getElementById("menu-item-combo-price-hint");
  if (hint) {
    hint.textContent = locked
      ? __("comboPriceSizesHint")
      : __("comboPriceHint");
  }
  updateComponentSummary("dialog");
}

function closeMenuItemComponentsModal() {
  ModalManager.close("menu-item-components-modal");
}

async function saveMenuItemComponents() {
  const itemId = document.getElementById("menu-item-components-id").value;
  if (!itemId) return;
  const rows = readComponentRows("dialog");
  const error = validateComponentRows(rows);
  if (error) {
    showNotification(error, "error");
    return;
  }

  const payload = rows.map((row) => ({
    component_item_id: Number(row.component_item_id),
    quantity: Number(row.quantity),
  }));

  // The price goes in the same request as the parts, so one Save writes both.
  const priceField = document.getElementById("menu-item-combo-price");
  const priceLocked = !!(priceField && priceField.readOnly);
  let price = null;
  if (priceField && !priceLocked) {
    price = Number(priceField.value);
    if (!isFinite(price) || price <= 0) {
      showNotification("Enter a combo price above zero", "error");
      priceField.focus();
      return;
    }
  }

  const button = document.getElementById("save-menu-item-components-btn");
  const original = button ? button.innerHTML : "";
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  }
  try {
    const response = await fetch(`/api/menu-items/${itemId}/components`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(
        price === null ? { components: payload } : { components: payload, price },
      ),
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not save the parts");
    }

    // Update the cached row so the badge, the price and the Parts button agree
    // without a reload, then refresh the list, the POS grid and localStorage.
    if (Array.isArray(menuItems)) {
      const item = menuItems.find((entry) => Number(entry.id) === Number(itemId));
      if (item) {
        item.components = data.components || [];
        item.has_components = !!data.has_components;
        if (data.price !== undefined && data.price !== null) {
          item.price = data.price;
        }
        if (typeof displayMenuItems === "function") displayMenuItems(menuItems);
        try {
          localStorage.setItem("menuItems", JSON.stringify(menuItems));
        } catch (e) {
          /* storage can be full or blocked; the list is already updated */
        }
      }
    }

    // The till reads the same cached list, so redraw its grid now: the Combo
    // chip and the new price appear without a reload.
    if (typeof renderMenu === "function") renderMenu();

    closeMenuItemComponentsModal();
    showNotification("Combo parts saved", "success");
  } catch (error) {
    showNotification(error.message, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = original;
    }
  }
}

function handleMenuItemComponentsButtonClick(event) {
  event.preventDefault();
  const button = event.currentTarget;
  const itemId = button.getAttribute("data-components-item-id");
  const itemName = button.getAttribute("data-components-item-name");
  if (itemId) openMenuItemComponents(parseInt(itemId, 10), itemName);
}

window.openMenuItemComponents = openMenuItemComponents;
window.closeMenuItemComponentsModal = closeMenuItemComponentsModal;
window.saveMenuItemComponents = saveMenuItemComponents;
window.addMenuItemComponentRow = addMenuItemComponentRow;
window.addNewItemComponentRow = addNewItemComponentRow;

// ===== Menu item sizes (variants) editor =====
// Shared by the Add New Menu Item form (scope "new") and the Variants dialog
// (scope "dialog"). The API validates the same rules; we check them here first
// so the manager gets the message without a round trip.
const MAX_MENU_VARIANTS = 20;
// Recipe rows of the item open in the Variants dialog: { quantity, unit, inventory_name }.
let menuItemVariantsRecipeRows = [];

function variantNumber(value) {
  const n = Number(value);
  if (!isFinite(n)) return "";
  return String(Math.round(n * 1000) / 1000);
}

function variantScopeContainers(scope) {
  const isDialog = scope === "dialog";
  return {
    rows: document.getElementById(isDialog ? "menu-item-variants-rows" : "new-item-variants-rows"),
    empty: document.getElementById(isDialog ? "menu-item-variants-empty" : "new-item-variants-empty"),
  };
}

function variantRecipeRows(scope) {
  if (scope === "dialog") return menuItemVariantsRecipeRows || [];
  const list = Array.isArray(window.tempNewItemIngredients) ? window.tempNewItemIngredients : [];
  return list.map((row) => ({
    quantity: Number(row.quantity) || 0,
    unit: row.unit || row.inventory_unit || "",
    inventory_name: row.inventory_name || "",
  }));
}

// Hint under the multiplier field: the factor in the units the manager typed.
function variantHintFor(scope, multiplier) {
  const rows = variantRecipeRows(scope);
  const m = Number(multiplier);
  if (!rows.length) {
    return { text: __("variantNoRecipeHint"), warning: false };
  }
  if (isFinite(m) && m > 10) {
    return {
      text: __("variantMultiplierWarning").replace("{multiplier}", variantNumber(m)),
      warning: true,
    };
  }
  const first = rows[0];
  const base = `${variantNumber(first.quantity)} ${first.unit}`.trim();
  const amount = `${variantNumber((Number(first.quantity) || 0) * (isFinite(m) ? m : 0))} ${first.unit} ${first.inventory_name}`
    .replace(/\s+/g, " ")
    .trim();
  let text = __("usesRecipeHint")
    .replace("{multiplier}", variantNumber(m))
    .replace("{recipe}", base)
    .replace("{amount}", amount);
  if (rows.length > 1) {
    text += " " + __("variantMoreRows").replace("{count}", rows.length - 1);
  }
  return { text, warning: false };
}

function variantEditorRowHtml(row, scope) {
  const name = escapeHtml(row.name || "");
  const price = row.price === null || row.price === undefined ? "" : escapeHtml(String(row.price));
  // A combo has no recipe of its own, so a size only changes the price: the
  // multiplier is fixed at 1 and the API rejects anything else.
  const comboRow = scope === "dialog" && menuItemVariantsComboMode;
  const multiplier = comboRow
    ? "1"
    : row.multiplier === null || row.multiplier === undefined
      ? "1"
      : escapeHtml(String(row.multiplier));
  const multiplierAttrs = comboRow
    ? ` readonly aria-readonly="true" aria-label="${escapeHtml(__("variantMultiplier"))}" title="${escapeHtml(__("comboSizeMultiplier"))}"`
    : ` title="${escapeHtml(__("variantMultiplierHelp"))}"`;
  const idAttr = row.id ? ` data-variant-id="${escapeHtml(String(row.id))}"` : "";
  const active = row.active !== undefined ? row.active : row.is_active;
  const checked = active === false ? "" : " checked";
  return `
    <div class="variant-editor-row" data-variant-row data-variant-scope="${scope}"${idAttr}>
      <div class="variant-editor-fields">
        <label class="variant-editor-field variant-editor-field--name">
          <span class="variant-editor-label">${__("variantName")}</span>
          <input type="text" class="form-control" data-variant-field="name" maxlength="80" placeholder="e.g. Small" value="${name}">
        </label>
        <label class="variant-editor-field variant-editor-field--price">
          <span class="variant-editor-label">${__("variantPrice")}</span>
          <input type="number" class="form-control" data-variant-field="price" step="0.01" min="0" placeholder="e.g. 500" value="${price}">
        </label>
        <label class="variant-editor-field variant-editor-field--multiplier">
          <span class="variant-editor-label">${__("variantMultiplier")}</span>
          <input type="number" class="form-control" data-variant-field="multiplier" step="0.001" min="0.001" value="${multiplier}"${multiplierAttrs}>
        </label>
      </div>
      <div class="variant-editor-row-side">
        <label class="variant-editor-active">
          <input type="checkbox" data-variant-field="active"${checked}>
          <span>${__("variantActive")}</span>
        </label>
        <div class="variant-editor-order">
          <button type="button" class="btn-sm btn-secondary" data-variant-action="up" aria-label="${escapeHtml(__("variantMoveUp"))}" title="${escapeHtml(__("variantMoveUp"))}"><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="btn-sm btn-secondary" data-variant-action="down" aria-label="${escapeHtml(__("variantMoveDown"))}" title="${escapeHtml(__("variantMoveDown"))}"><i class="fas fa-arrow-down"></i></button>
          <button type="button" class="btn-sm btn-secondary" data-variant-action="remove" aria-label="${escapeHtml(__("variantRemove"))}" title="${escapeHtml(__("variantRemove"))}"><i class="fas fa-trash"></i></button>
        </div>
      </div>
      <div class="variant-editor-hint" data-variant-hint></div>
    </div>`;
}

function renderVariantRows(scope, rows) {
  const { rows: container, empty } = variantScopeContainers(scope);
  if (!container) return;
  const list = Array.isArray(rows) ? rows : [];
  container.innerHTML = list.map((row) => variantEditorRowHtml(row, scope)).join("");
  container.style.display = list.length ? "" : "none";
  if (empty) empty.style.display = list.length ? "none" : "";
  updateVariantHints(scope);

  if (!container.dataset.variantWired) {
    container.dataset.variantWired = "1";
    container.addEventListener("click", handleMenuItemVariantsClick);
    // Typing a factor updates its own hint line, nothing else.
    container.addEventListener("input", (event) => {
      const input = event.target;
      if (!input || input.getAttribute("data-variant-field") !== "multiplier") return;
      const rowEl = input.closest("[data-variant-row]");
      const hint = rowEl && rowEl.querySelector("[data-variant-hint]");
      if (!hint) return;
      const result = variantHintFor(scope, input.value);
      hint.textContent = result.text;
      hint.classList.toggle("is-warning", !!result.warning);
    });
  }
}

function updateVariantHints(scope) {
  const { rows: container } = variantScopeContainers(scope);
  if (!container) return;
  if (scope === "dialog" && menuItemVariantsComboMode) {
    // The size does not touch the parts, so a recipe hint would be wrong.
    container.querySelectorAll("[data-variant-row]").forEach((rowEl) => {
      const hint = rowEl.querySelector("[data-variant-hint]");
      if (hint) {
        hint.textContent = __("comboSizeHint");
        hint.classList.remove("is-warning");
      }
    });
    return;
  }
  container.querySelectorAll("[data-variant-row]").forEach((rowEl) => {
    const input = rowEl.querySelector('[data-variant-field="multiplier"]');
    const hint = rowEl.querySelector("[data-variant-hint]");
    if (!hint) return;
    const result = variantHintFor(scope, input ? input.value : 1);
    hint.textContent = result.text;
    hint.classList.toggle("is-warning", !!result.warning);
  });
}

// Read the visible rows as the API expects them. Numbers stay raw strings here;
// validateVariantRows() reports the bad ones with the API wording.
function readVariantRows(scope) {
  const { rows: container } = variantScopeContainers(scope);
  if (!container) return [];
  return [...container.querySelectorAll("[data-variant-row]")].map((rowEl) => {
    const field = (name) => rowEl.querySelector(`[data-variant-field="${name}"]`);
    const active = field("active");
    return {
      id: rowEl.getAttribute("data-variant-id") || null,
      name: (field("name")?.value || "").trim(),
      price: (field("price")?.value || "").trim(),
      multiplier: (field("multiplier")?.value || "").trim(),
      is_active: active ? active.checked : true,
    };
  });
}

// Same checks and messages as the server (_clean_variants). Returns an error
// text or null when the list is fine.
function validateVariantRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (rows.length > MAX_MENU_VARIANTS) {
    return `Too many sizes (maximum ${MAX_MENU_VARIANTS})`;
  }
  const seen = new Set();
  for (const row of rows) {
    if (!row.name) return "Size name is required";
    if (row.name.length > 80) return "Size name is too long (maximum 80 characters)";
    const key = row.name.toLowerCase();
    if (seen.has(key)) return "A size with this name already exists";
    seen.add(key);

    const price = Number(row.price);
    if (row.price === "" || !isFinite(price) || price < 0) {
      return "Size price: Price must be a number of zero or more";
    }
    const multiplier = Number(row.multiplier === "" ? 1 : row.multiplier);
    if (row.multiplier !== "" && !isFinite(multiplier)) {
      return "Size multiplier must be a number";
    }
    if (multiplier <= 0) return "Size multiplier must be greater than zero";
  }
  return null;
}

function addVariantRowToScope(scope) {
  const existing = readVariantRows(scope);
  if (existing.length >= MAX_MENU_VARIANTS) {
    showNotification(`Too many sizes (maximum ${MAX_MENU_VARIANTS})`, "error");
    return;
  }
  existing.push({ id: null, name: "", price: "", multiplier: "1", is_active: true });
  renderVariantRows(scope, existing);
  const { rows: container } = variantScopeContainers(scope);
  const last = container && container.querySelector("[data-variant-row]:last-child [data-variant-field='name']");
  if (last) last.focus();
}

function addNewItemVariantRow() {
  addVariantRowToScope("new");
}

function addMenuItemVariantRow() {
  addVariantRowToScope("dialog");
}

// One click handler for up / down / remove inside either editor.
function handleMenuItemVariantsClick(event) {
  const button = event.target.closest("[data-variant-action]");
  if (!button) return;
  event.preventDefault();
  const rowEl = button.closest("[data-variant-row]");
  if (!rowEl) return;
  const scope = rowEl.getAttribute("data-variant-scope") || "dialog";
  const action = button.getAttribute("data-variant-action");
  const rows = readVariantRows(scope);
  const index = [...rowEl.parentElement.querySelectorAll("[data-variant-row]")].indexOf(rowEl);
  if (index < 0) return;

  if (action === "remove") {
    rows.splice(index, 1);
  } else if (action === "up" && index > 0) {
    [rows[index - 1], rows[index]] = [rows[index], rows[index - 1]];
  } else if (action === "down" && index < rows.length - 1) {
    [rows[index + 1], rows[index]] = [rows[index], rows[index + 1]];
  } else {
    return;
  }
  renderVariantRows(scope, rows);
}

function readNewItemVariants() {
  return readVariantRows("new");
}

function clearNewItemVariants() {
  renderVariantRows("new", []);
}

// Lowest positive price of the active sizes, or null when there is none.
function lowestVariantPrice() {
  const prices = readNewItemVariants()
    .filter((row) => row.is_active && Number(row.price) > 0)
    .map((row) => Number(row.price));
  return prices.length ? Math.min(...prices) : null;
}

async function openMenuItemVariants(itemId, itemName) {
  const item = (typeof menuItems !== "undefined" ? menuItems : []).find(
    (entry) => Number(entry.id) === Number(itemId),
  );
  const nameLabel = document.getElementById("menu-item-variants-name");
  if (nameLabel) nameLabel.textContent = itemName || item?.name || "";
  document.getElementById("menu-item-variants-id").value = itemId;
  menuItemVariantsRecipeRows = [];

  // The API spells the fields differently from the editor rows.
  const savedRows = ((item && item.variants) || []).map((variant) => ({
    id: variant.id,
    name: variant.name,
    price: variant.price,
    multiplier: variant.recipe_multiplier === undefined ? 1 : variant.recipe_multiplier,
    active: variant.is_active !== false,
  }));
  menuItemVariantsComboMode = !!(item && item.has_components);
  const comboHint = document.getElementById("menu-item-variants-combo-hint");
  if (comboHint) comboHint.style.display = menuItemVariantsComboMode ? "" : "none";
  renderVariantRows("dialog", savedRows);
  ModalManager.open("menu-item-variants-modal");

  // Load the recipe rows for the hint. Failure is fine: the hint says
  // "No recipe yet", which is also true when the request fails.
  try {
    const response = await fetch(`/api/menu-items/${itemId}/ingredients`, {
      credentials: "include",
    });
    const data = await response.json();
    if (data && data.success && Array.isArray(data.ingredients)) {
      menuItemVariantsRecipeRows = data.ingredients.map((row) => ({
        quantity: Number(row.quantity) || 0,
        unit: row.unit || row.inventory_unit || "",
        inventory_name: row.inventory_name || "",
      }));
      updateVariantHints("dialog");
    }
  } catch (error) {
    console.warn("Could not load the recipe for the size hint:", error);
  }
}

function closeMenuItemVariantsModal() {
  ModalManager.close("menu-item-variants-modal");
}

async function saveMenuItemVariants() {
  const itemId = document.getElementById("menu-item-variants-id").value;
  if (!itemId) return;
  const rows = readVariantRows("dialog");
  const error = validateVariantRows(rows);
  if (error) {
    showNotification(error, "error");
    return;
  }

  const payload = rows.map((row) => ({
    ...(row.id ? { id: Number(row.id) } : {}),
    name: row.name,
    price: Number(row.price),
    recipe_multiplier: menuItemVariantsComboMode
      ? 1
      : row.multiplier === "" ? 1 : Number(row.multiplier),
    is_active: row.is_active,
  }));

  const button = document.getElementById("save-menu-item-variants-btn");
  const original = button ? button.innerHTML : "";
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  }
  try {
    const response = await fetch(`/api/menu-items/${itemId}/variants`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ variants: payload }),
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not save the sizes");
    }

    // Update the cached row so the badge and price range change without a reload.
    if (typeof menuItems !== "undefined" && Array.isArray(menuItems)) {
      const item = menuItems.find((entry) => Number(entry.id) === Number(itemId));
      if (item) {
        item.variants = data.variants || [];
        if (data.price !== undefined && data.price !== null) item.price = data.price;
        if (typeof displayMenuItems === "function") displayMenuItems(menuItems);
        try {
          localStorage.setItem("menuItems", JSON.stringify(menuItems));
        } catch (e) {
          /* storage can be full or blocked; the list is already updated */
        }
      }
    }

    // Redraw the till grid too, so a new "From" price shows without a reload.
    if (typeof renderMenu === "function") renderMenu();

    closeMenuItemVariantsModal();
    showNotification("Sizes saved", "success");
  } catch (error) {
    showNotification(error.message, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = original;
    }
  }
}

// The modal buttons and the ESC map use these by name.
window.openMenuItemVariants = openMenuItemVariants;
window.closeMenuItemVariantsModal = closeMenuItemVariantsModal;
window.saveMenuItemVariants = saveMenuItemVariants;
window.addMenuItemVariantRow = addMenuItemVariantRow;
window.addNewItemVariantRow = addNewItemVariantRow;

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
      console.log("Menu item saved to DATABASE");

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
              '<div class="empty-state">No menu items yet. Add your first item above.</div>';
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
  const deleteBtn = document.querySelector(`button.delete-menu-item-btn[data-delete-item-id="${itemId}"]`);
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
      console.log("Menu item deleted from database");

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
              '<div class="empty-state">No menu items yet. Add your first item above.</div>';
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
                '<div class="empty-state">No menu items yet. Add your first item above.</div>';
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
      `Synced ${totalSynced} items (${totalFailed} failed)`,
      "success",
    );
  } else if (totalFailed > 0) {
    showNotification(`Sync failed for ${totalFailed} items`, "warning");
  } else {
    showNotification("No items to sync", "info");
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
      console.log("Tax rate saved to DATABASE");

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
                    <div id="restore-summary" style="background: var(--color-surface-subtle); padding: 15px; border-radius: 8px;"></div>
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
                <p style="color: var(--color-danger); margin-top: 15px; font-weight: bold;">
                    This will replace ALL current data!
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
      "WARNING: This will overwrite ALL current data. Are you ABSOLUTELY sure?",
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
        "System restored successfully! Page will reload...",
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

  console.log("Data restored to localStorage");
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
        `Data restored via API: ${results.filter((r) => r.status === "fulfilled").length}/${promises.length} operations successful`,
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
  console.log("loadAllData called");

  // First, ensure permissions are applied
  if (currentUser) {
    console.log("Applying permissions for user:", currentUser.name);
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

  console.log(`switchTab called for: ${tabName}`);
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
      console.log(`User has ${requiredPerm} permission = true`);
    }
    // Special role overrides
    else if (tabName === "kitchen" && currentUser?.role === "cook") {
      hasAccess = true;
      console.log(`Cook role grants kitchen access`);
    } else if (
      tabName === "pos" &&
      (currentUser?.role === "cashier" ||
        currentUser?.role === "waiter" ||
        currentUser?.role === "bartender")
    ) {
      hasAccess = true;
      console.log(`${currentUser?.role} role grants POS access`);
    } else {
      hasAccess = false;
      console.log(`User does NOT have ${requiredPerm} permission`);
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
    console.log(`Activated tab content: ${tabName}-tab`);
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

  console.log(`Switched to tab: ${tabName}`);
  return true;
}

// Auto-sync when tab becomes visible again
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    const dashboard = document.getElementById("dashboard");
    if (dashboard && dashboard.style.display === "block") {
      console.log("Tab visible - auto-syncing...");
      autoSyncAllData();
    }
  }
});

