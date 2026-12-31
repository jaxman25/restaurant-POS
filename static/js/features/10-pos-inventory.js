// =============================================
// MENU FUNCTIONS - FOR POS DISPLAY
// =============================================

async function loadMenuItems() {
  console.log("Loading menu items...");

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
      console.log(`Menu auto-synced: ${menuItems.length} items from API`);
      localStorage.setItem("menuItems", JSON.stringify(menuItems));
    } else {
      // Fallback to localStorage
      const saved = localStorage.getItem("menuItems");
      menuItems = saved ? JSON.parse(saved) : [];
      console.log(`Using cached menu: ${menuItems.length} items`);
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
          `Offline mode - using cached menu: ${menuItems.length} items`,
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

  if (currentFilter === "combos") {
    // A virtual filter: a combo keeps its normal category, so this chip is the
    // only way to see every combo at once. "All" still shows them too.
    filtered = filtered.filter((item) => !!item.has_components);
  } else if (currentFilter !== "all") {
    filtered = filtered.filter((item) => item.category === currentFilter);
  }

  if (searchTerm) {
    filtered = filtered.filter((item) =>
      item.name.toLowerCase().includes(searchTerm),
    );
  }

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div class="empty-state">' +
      escapeHtml(__("No Menu Items Found")) +
      "</div>";
    return;
  }

  let html = "";
  for (const item of filtered) {
    const variants = activeMenuItemVariants(item);
    const hasVariants = Array.isArray(item.variants) && item.variants.length > 0;
    // A tile with sizes opens the chooser. A plain item goes straight to the
    // cart, as before.
    const click = hasVariants
      ? "chooseMenuItem(" + item.id + ")"
      : "addToCart(" + item.id + ")";
    // tabindex lets the keyboard reach a tile and lets the chooser hand focus
    // back to the tile it came from.
    html +=
      '<div class="menu-item" tabindex="0" role="button" onclick="' +
      click +
      '">';
    html += '<div class="menu-item-name">' + escapeHtml(item.name) + "</div>";
    // A combo is a normal tile that says so. Its parts stay out of the till.
    if (item.has_components) {
      html += '<div class="menu-item-combo">' + escapeHtml(__("combo")) + "</div>";
    }
    if (variants.length) {
      html +=
        '<div class="price">' +
        escapeHtml(__("From")) +
        " " +
        escapeHtml(formatPrice(lowestVariantPrice(item))) +
        "</div>";
      html +=
        '<div class="menu-item-sizes">' +
        variants.length +
        " " +
        escapeHtml(__("sizes")) +
        "</div>";
    } else if (hasVariants) {
      html +=
        '<div class="price">' + escapeHtml(__("Unavailable")) + "</div>";
    } else {
      html +=
        '<div class="price">' + escapeHtml(formatPrice(item.price)) + "</div>";
    }
    html += "</div>";
  }

  grid.innerHTML = html;
}

// A focused menu tile opens on Enter or Space, like a button.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const tile =
    event.target && event.target.closest
      ? event.target.closest("#menu-grid .menu-item")
      : null;
  if (!tile) return;
  event.preventDefault();
  tile.click();
});

// =============================================
// MENU ITEM SIZES
// =============================================

/**
 * The sizes of one menu item that can be sold, in the manager's order.
 * Inactive sizes are kept in the menu payload for Menu Management, so the POS
 * filters them here.
 * @param {Object} item
 * @returns {Array}
 */
function activeMenuItemVariants(item) {
  const variants = (item && item.variants) || [];
  return variants
    .filter((variant) => variant && variant.is_active)
    .sort(
      (a, b) =>
        (parseInt(a.sort_order, 10) || 0) - (parseInt(b.sort_order, 10) || 0) ||
        (a.id || 0) - (b.id || 0),
    );
}

/**
 * The lowest active size price, used for the "From" price on the tile.
 * A zero price does not become the "From" price while a paid size exists.
 * @param {Object} item
 * @returns {number}
 */
function lowestVariantPrice(item) {
  const prices = activeMenuItemVariants(item).map(
    (variant) => parseFloat(variant.price) || 0,
  );
  const paid = prices.filter((price) => price > 0);
  if (paid.length) return Math.min(...paid);
  return prices.length ? Math.min(...prices) : 0;
}

/**
 * One label for a cart line, a receipt line and a kitchen line.
 * This is the only place that joins an item name and a size name.
 * @param {Object} line
 * @returns {string}
 */
function orderLineLabel(line) {
  if (!line) return "";
  const name = line.name || "";
  const label = line.variant_name ? name + " \u2014 " + line.variant_name : name;
  // A kitchen line made for a combo says which combo it belongs to. The combo
  // itself is never a kitchen line, and its sale line carries no combo_name,
  // so a receipt and a plain ticket read exactly as before.
  if (line.combo_name) {
    return label + " \u2014 " + __("inCombo").replace("{combo}", line.combo_name);
  }
  return label;
}

let variantChooserTrigger = null;

/**
 * A tap on a tile with sizes. A plain item goes to the cart directly.
 * @param {number} itemId
 */
function chooseMenuItem(itemId) {
  const item = menuItems.find((i) => i.id === itemId);
  if (!item) return;
  if (!Array.isArray(item.variants) || item.variants.length === 0) {
    addToCart(itemId);
    return;
  }
  openVariantChooser(item);
}

/**
 * Show the sizes of one item. The cashier always taps a size: the last choice
 * is never remembered.
 * @param {Object} item
 */
function openVariantChooser(item) {
  const list = document.getElementById("variant-options");
  const nameEl = document.getElementById("menu-variant-item-name");
  if (!list) return;

  variantChooserTrigger = document.activeElement;
  if (nameEl) nameEl.textContent = item.name;

  const variants = activeMenuItemVariants(item);
  if (!variants.length) {
    list.innerHTML =
      '<div class="variant-option-empty">' +
      escapeHtml(__("This item is unavailable")) +
      "</div>";
  } else {
    list.innerHTML = variants
      .map(
        (variant) =>
          '<button type="button" class="variant-option" onclick="addVariantToCart(' +
          item.id +
          ", " +
          variant.id +
          ')">' +
          '<span class="variant-option-name">' +
          escapeHtml(variant.name) +
          "</span>" +
          '<span class="variant-option-price">' +
          escapeHtml(formatPrice(variant.price)) +
          "</span>" +
          "</button>",
      )
      .join("");
  }

  ModalManager.open("menu-variant-modal", {
    onOpen: () => {
      const first = list.querySelector(".variant-option");
      if (first) setTimeout(() => first.focus(), 0);
    },
    onClose: restoreVariantChooserFocus,
  });
}

/** Give the keyboard back to the tile that opened the chooser. */
function restoreVariantChooserFocus() {
  const trigger = variantChooserTrigger;
  variantChooserTrigger = null;
  if (!trigger || typeof trigger.focus !== "function") return;
  try {
    trigger.focus({ preventScroll: true });
  } catch (e) {
    trigger.focus();
  }
}

/** Close the chooser from the X, the backdrop or Escape. */
function closeVariantChooser() {
  if (ModalManager.isOpen("menu-variant-modal")) {
    ModalManager.close("menu-variant-modal");
    return;
  }
  const modal = document.getElementById("menu-variant-modal");
  if (modal) modal.style.display = "none";
  restoreVariantChooserFocus();
}

/**
 * Carry the item's kitchen station on the cart line.
 * The receipt prints it when the branch setting is on. A combo is one line but
 * several stations (one per part), so it carries none.
 * @param {object} line
 * @param {object} item
 */
function addLineStation(line, item) {
  const station = (item.stations || [])[0];
  if (!station || item.has_components) return;
  line.station_code = station.code;
  line.station_name = station.name || station.code;
}

/**
 * Add one size to the cart and close the chooser.
 * @param {number} itemId
 * @param {number} variantId
 */
function addVariantToCart(itemId, variantId) {
  const item = menuItems.find((i) => i.id === itemId);
  if (!item) return;

  const variant = activeMenuItemVariants(item).find(
    (candidate) => candidate.id === variantId,
  );
  if (!variant) {
    showNotification(__("This item is unavailable"), "error");
    return;
  }

  const price = parseFloat(variant.price);
  if (isNaN(price) || price < 0) {
    showNotification(`Invalid price for ${item.name}`, "error");
    return;
  }

  const line = {
    id: item.id,
    name: item.name,
    price: price,
    category: item.category,
    variant_id: variant.id,
    variant_name: variant.name,
  };
  addLineStation(line, item);
  cart.push(line);

  closeVariantChooser();
  renderCart();
  document.getElementById("checkout-btn").disabled = false;
  showNotification(
    `${escapeHtml(orderLineLabel({ name: item.name, variant_name: variant.name }))} added to cart`,
    "success",
  );
}

// =============================================
// CART FUNCTIONS
// =============================================

const originalAddToCart = window.addToCart;
window.addToCart = function (itemId) {
  const item = menuItems.find((i) => i.id === itemId);
  if (item) {
    // An item with sizes is never sold at its parent price.
    if (activeMenuItemVariants(item).length) {
      openVariantChooser(item);
      return;
    }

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
    addLineStation(itemToAdd, item);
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

  // Group identical lines for display. Two sizes of one item are two lines.
  const itemMap = new Map();
  cart.forEach((item) => {
    const key = `${item.id}-${item.variant_id || 0}`;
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
        variant_id: item.variant_id || null,
        variant_name: item.variant_name || null,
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
      escapeHtml(orderLineLabel(item)) +
      (item.quantity > 1 ? " (x" + item.quantity + ")" : "") +
      "</div>";
    html += "</div>";
    html += '<div class="cart-item-price">' + formatPrice(itemTotal) + "</div>";
    html += '<div class="cart-item-actions">';
    html +=
      '<button onclick="removeFromCartByItemId(' +
      item.id +
      (item.variant_id ? ", " + item.variant_id : "") +
      ')"><i class="fas fa-trash"></i></button>';
    html += "</div>";
    html += "</div>";
  });

  cartDiv.innerHTML = html;
  updateCartTotals();
}

/**
 * Remove one cart line. The old call with only an item id removes a plain line,
 * so existing callers keep working. A size line needs both ids.
 * @param {number} itemId
 * @param {number} [variantId]
 */
function removeFromCartByItemId(itemId, variantId) {
  const hasVariant = variantId !== undefined && variantId !== null;
  const itemIndex = cart.findIndex((item) => {
    if (item.id !== itemId) return false;
    return hasVariant
      ? (item.variant_id || null) === variantId
      : !item.variant_id;
  });

  if (itemIndex !== -1) {
    const label = orderLineLabel(cart[itemIndex]);
    cart.splice(itemIndex, 1); // Remove the line
    renderCart();
    document.getElementById("checkout-btn").disabled = cart.length === 0;
    showNotification(`${label} removed from cart`, "info");
  }
}

function clearCart() {
  cart = [];
  selectedCustomer = null;
  hideCustomerSelection();
  renderCart();
  document.getElementById("checkout-btn").disabled = true;
}

// Calculate loyalty discount based on customer lifetime points
function calculateLoyaltyDiscount() {
  if (!selectedCustomer) return 0;

  const points = customerTierPoints(selectedCustomer);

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

// Tier is read from lifetime earned points, so redeeming never lowers it.
// Old cached customer rows have no lifetimePoints, so fall back to the balance.
function customerTierPoints(customer) {
  if (!customer) return 0;
  return customer.lifetimePoints ?? customer.loyaltyPoints ?? 0;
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

  // Preview only: the server earns on the food amount actually paid after
  // the tier discount and the points discount (1 point per KSh 100).
  const redeemedPreview =
    selectedCustomer && typeof pointsRedeemed === "number" ? pointsRedeemed : 0;
  const payableFood = Math.max(
    0,
    roundToPrecision(taxableAmount - loyaltyDiscount - redeemedPreview, 2),
  );
  const pointsEarned = Math.floor(payableFood / 100);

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
      taxableRow.style.color = "var(--color-muted)";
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
        `Inventory auto-synced: ${inventoryItems.length} items from API`,
      );
    } else {
      // Fallback to localStorage if API fails
      const saved = localStorage.getItem("inventoryItems");
      inventoryItems = saved ? JSON.parse(saved) : [];
      console.log(`Using cached inventory: ${inventoryItems.length} items`);
    }
  } catch (error) {
    console.error("Failed to load inventory from API:", error);
    // Fallback to localStorage
    const saved = localStorage.getItem("inventoryItems");
    inventoryItems = saved ? JSON.parse(saved) : [];
    console.log(
      `Offline mode - using cached inventory: ${inventoryItems.length} items`,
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
      '<tr><td colspan="5" class="empty-state-cell">' +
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
      suggestions.style.background = "var(--color-primary-soft)";
      suggestions.style.borderRadius = "8px";
      suggestions.style.borderLeft = "4px solid var(--color-primary)";
      modalBody.insertBefore(suggestions, modalBody.firstChild);
      suggestionsEl = suggestions;
    }
  }

  if (suggestionsEl) {
    // Case 1: No menu items exist at all
    if (currentMenuItems.length === 0) {
      suggestionsEl.innerHTML = `
        <h4 style="margin: 0 0 5px 0; color: var(--color-warning); font-size: 14px;">
          <i class="fas fa-info-circle"></i> No Menu Items Found
        </h4>
        <p style="margin: 0; color: var(--color-text-strong); font-size: 13px;">
          Add menu items first to see inventory suggestions.
        </p>
      `;
      suggestionsEl.style.display = "block";
      return;
    }

    // Case 2: There are menu items that need inventory/recipe tracking
    if (missingInventory.length > 0) {
      let html = `
        <h4 style="margin: 0 0 10px 0; color: var(--color-text-strong); font-size: 14px;">
          <i class="fas fa-lightbulb" style="color: var(--color-warning);"></i> 
          Suggested Items to Add to Inventory or Create Recipe
        </h4>
        <p style="margin: 0 0 10px 0; color: var(--color-text-strong); font-size: 13px;">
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
        <p style="margin-top: 10px; font-size: 12px; color: var(--color-muted);">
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
          <h4 style="margin: 0 0 5px 0; color: var(--color-success); font-size: 14px;">
            <i class="fas fa-check-circle"></i> All Items Tracked
          </h4>
          <p style="margin: 0; color: var(--color-text-strong); font-size: 13px;">
            All ${currentMenuItems.length} menu items have ${
              hasRecipes ? "recipes" : "inventory tracking"
            } set up. You can still add more inventory items if needed.
          </p>
        `;
      } else {
        suggestionsEl.innerHTML = `
          <h4 style="margin: 0 0 5px 0; color: var(--color-success); font-size: 14px;">
            <i class="fas fa-check-circle"></i> Setup Complete
          </h4>
          <p style="margin: 0; color: var(--color-text-strong); font-size: 13px;">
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

  console.log("Adding inventory item:", {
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
    console.log("Sending to API:", newItem);

    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(newItem),
    });

    console.log("Response status:", response.status);

    const data = await response.json();
    console.log("Response data:", data);

    if (data.success) {
      console.log("Inventory item saved to database:", data.id);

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
      showNotification(`${name} added to inventory!`, "success");
    } else {
      throw new Error(data.error || "Failed to save");
    }
  } catch (error) {
    console.error("Failed to add inventory item:", error);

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
      `${name} saved locally. Will sync when connection returns.`,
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
      showNotification(`Received ${quantity} of ${itemName}`, "success");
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
      `Attempting to delete inventory item: ${itemToDeleteNow} - ${deletedItemName}`,
    );

    const response = await fetch(`/api/inventory/${itemToDeleteNow}`, {
      method: "DELETE",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
    });

    console.log("Delete response status:", response.status);

    const data = await response.json();
    console.log("Delete response data:", data);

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
      let successMsg = `"${deletedItemName}" deleted successfully!`;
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
          `Cannot delete "${deletedItemName}" because it's used in recipes. Remove it from all recipes first.`,
          "error",
        );
      } else {
        showNotification(data.error || "Failed to delete item", "error");
      }
    }
  } catch (error) {
    console.error("Failed to delete inventory item via API:", error);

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
        `"${deletedItemName}" removed locally. Will sync when connection returns.`,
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
          `Loaded ${inventoryTransactions.length} transactions from API`,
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
      '<tr><td colspan="6" class="empty-state-cell">No transactions found</td></tr>';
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
        ? '<i class="fas fa-arrow-down" style="color: var(--color-success); margin-right: 5px;"></i>'
        : trans.type === "sold"
          ? '<i class="fas fa-arrow-up" style="color: var(--color-danger); margin-right: 5px;"></i>'
          : '<i class="fas fa-edit" style="color: var(--color-warning); margin-right: 5px;"></i>';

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

  // Active Tables uses the current branch's real tables, never a hardcoded total.
  if (typeof updateActiveTablesCount === "function") {
    updateActiveTablesCount();
  }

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
      '<tr><td colspan="3" class="empty-state-cell">No menu items</td></tr>';
    return;
  }

  if (!salesData || salesData.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="empty-state-cell">No sales data</td></tr>';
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
      '<tr><td colspan="3" class="empty-state-cell">No sales data</td></tr>';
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
        '<i class="fas fa-crown" style="color: var(--color-warning); margin-right: 5px;"></i> ';
    } else if (index === 1) {
      html +=
        '<i class="fas fa-medal" style="color: var(--color-muted); margin-right: 5px;"></i> ';
    } else if (index === 2) {
      html +=
        '<i class="fas fa-medal" style="color: var(--color-warning); margin-right: 5px;"></i> ';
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
      ? ' <i class="fas fa-tag" style="color: var(--color-primary);"></i> On Menu'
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
      '<i class="fas fa-exclamation-triangle" style="color: var(--color-danger);"></i>';
    html += '<div style="flex: 1;">';
    html += "<strong>" + escapeHtml(item.name || "Unnamed Item") + "</strong>";
    html +=
      '<span style="color: var(--color-muted); margin-left: 5px;">- Out of Stock!' +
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
    html += '<i class="fas fa-exclamation-circle" style="color: var(--color-warning);"></i>';
    html += '<div style="flex: 1;">';
    html += "<strong>" + escapeHtml(item.name || "Unnamed Item") + "</strong>";
    html +=
      '<span style="color: var(--color-muted); margin-left: 5px;">- Low Stock: ' +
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
    const response = await fetch(`${API_BASE}/api/kitchen-orders?with_timers=1`, {
      credentials: "include",
    });
    const data = await response.json();

    if (data.server_time) {
      const serverMs = Date.parse(data.server_time);
      kdsServerTimeOffsetMs = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
    }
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

  // The station tabs need the branch station list before the grid renders.
  await loadKdsStations();
  renderKitchenOrders();
}

function saveKitchenOrders() {
  localStorage.setItem("kitchenOrders", JSON.stringify(kitchenOrders));
}

// =============================================
// PREP TIMERS PER STATION (from station events)
// =============================================
// The timer only reads history; it never completes a ticket. The 5-minute
// auto-complete guard stays authoritative.
const KDS_TIMER_TICK_MS = 30000;
let kdsTimerInterval = null;
let kdsServerTimeOffsetMs = 0;

function kdsNowMs() {
  return Date.now() + kdsServerTimeOffsetMs;
}

function kdsParseTime(value) {
  if (!value) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

// Latest time of one of the named events for a station group, or null.
function kdsLatestEventTime(order, code, names) {
  const events = ((order && order.station_events) || {})[code];
  if (!Array.isArray(events)) return null;
  let latest = null;
  for (const entry of events) {
    if (!entry || !names.includes(entry.event)) continue;
    const at = kdsParseTime(entry.created_at);
    if (at === null) continue;
    if (latest === null || at > latest) latest = at;
  }
  return latest;
}

function kdsOrderStationCodes(order) {
  const codes = [];
  const map = (order && order.station_status) || {};
  Object.keys(map).forEach((code) => {
    if (!codes.includes(code)) codes.push(code);
  });
  for (const line of kdsOrderLines(order)) {
    if (line && line.station_code && !codes.includes(line.station_code)) {
      codes.push(line.station_code);
    }
  }
  return codes;
}

// waiting: from kitchen_orders.created_at while new.
// prep: from the started/reopened event while preparing.
// ready: frozen prep time from the ready event (ready time minus start).
// Old tickets without events: null, so no timer is shown, not an error.
function kdsStationTimerInfo(order, code, status) {
  if (!order || !code) return null;
  const groupStatus = status || kdsStationGroupStatus(order, code);
  if (groupStatus === "new") {
    const created = kdsParseTime(order.created_at);
    if (created === null) return null;
    return { kind: "waiting", frozen: false, baseMs: created, endMs: null, elapsedMs: kdsNowMs() - created };
  }
  const started = kdsLatestEventTime(order, code, ["started", "reopened"]);
  if (groupStatus === "preparing") {
    if (started === null) return null;
    return { kind: "prep", frozen: false, baseMs: started, endMs: null, elapsedMs: kdsNowMs() - started };
  }
  if (groupStatus === "ready") {
    const readyAt = kdsLatestEventTime(order, code, ["ready"]);
    if (readyAt === null) return null;
    const created = kdsParseTime(order.created_at);
    const base = started !== null ? started : (created !== null ? created : readyAt);
    return { kind: "prep", frozen: true, baseMs: base, endMs: readyAt, elapsedMs: Math.max(0, readyAt - base) };
  }
  return null;
}

function kdsFormatTimer(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
}

function kdsTimerLabel(kind, elapsedMs) {
  const word = kind === "waiting" ? __("kdsWaiting") : __("kdsPrep");
  return word + " " + kdsFormatTimer(elapsedMs);
}

function kdsTimersHtml(order, codes, activeStation) {
  // Single-station restaurants keep the old screen: no timer line by default.
  if (activeKdsStations().length < 2) return "";
  const parts = [];
  for (const code of codes || []) {
    const status = kdsStationGroupStatus(order, code) || (activeStation ? kdsOrderViewStatus(order) : order.status);
    const info = kdsStationTimerInfo(order, code, status);
    if (!info) continue;
    let prefix = "";
    if (!activeStation) {
      const station = kdsStationsCache.find((entry) => entry.code === code);
      const name = station ? station.name || station.code : code;
      prefix = name + " \u00b7 ";
    }
    parts.push(
      '<span class="kds-station-timer" data-kds-timer="' + escapeHtml(code) +
      '" data-timer-kind="' + info.kind +
      '" data-timer-frozen="' + (info.frozen ? "1" : "0") +
      '" data-timer-prefix="' + escapeHtml(prefix) +
      '" data-base-ms="' + info.baseMs + '"' +
      (info.frozen ? ' data-end-ms="' + info.endMs + '"' : "") +
      ">" + escapeHtml(prefix + kdsTimerLabel(info.kind, info.elapsedMs)) + "</span>"
    );
  }
  if (!parts.length) return "";
  return '<div class="kds-station-timers">' + parts.join("") + "</div>";
}

// Update the timer text in place; the 30 s tick and the timer tick share this.
function updateKdsTimers() {
  const now = kdsNowMs();
  document.querySelectorAll(".kds-station-timer").forEach((el) => {
    const kind = el.dataset.timerKind === "waiting" ? "waiting" : "prep";
    const baseMs = Number(el.dataset.baseMs);
    if (!Number.isFinite(baseMs)) return;
    const frozen = el.dataset.timerFrozen === "1";
    const endMs = Number(el.dataset.endMs);
    const elapsed = frozen && Number.isFinite(endMs) ? endMs - baseMs : now - baseMs;
    el.textContent = (el.dataset.timerPrefix || "") + kdsTimerLabel(kind, elapsed);
  });
}

function kdsStartTimerTick() {
  if (kdsTimerInterval !== null || document.hidden) return;
  kdsTimerInterval = setInterval(updateKdsTimers, KDS_TIMER_TICK_MS);
}

function kdsStopTimerTick() {
  if (kdsTimerInterval === null) return;
  clearInterval(kdsTimerInterval);
  kdsTimerInterval = null;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    kdsStopTimerTick();
  } else {
    updateKdsTimers();
    kdsStartTimerTick();
  }
});

// Render kitchen orders - UPDATED
function renderKitchenOrders() {
  const container = document.getElementById("kitchen-orders");
  if (!container) return;

  renderKdsStationTabs();
  kdsStartTimerTick();

  const activeStation = kdsActiveStation();
  const visibleOrders = kdsOrdersForView(kitchenOrders);

  if (!kitchenOrders || kitchenOrders.length === 0 || visibleOrders.length === 0) {
    container.innerHTML =
      '<div class="empty-state">' +
      escapeHtml(__("No Active Orders")) +
      "</div>";
    updateKitchenBadges();
    return;
  }

  const sortedOrders = [...visibleOrders].sort((a, b) => {
    const statusOrder = { new: 0, preparing: 1, ready: 2 };
    const statusA = statusOrder[kdsOrderViewStatus(a)] ?? 999;
    const statusB = statusOrder[kdsOrderViewStatus(b)] ?? 999;
    if (statusA !== statusB) return statusA - statusB;
    return new Date(`1970/01/01 ${b.time}`) - new Date(`1970/01/01 ${a.time}`);
  });

  updateKitchenBadges();

  let html = "";
  for (const order of sortedOrders) {
    const canUpdate = hasPermission("kitchen") || currentUser?.role === "cook";
    const viewStatus = kdsOrderViewStatus(order);

    let statusDisplay = viewStatus;
    if (viewStatus === "new")
      statusDisplay =
        '<i class="fas fa-bell" style="color: var(--color-muted); margin-right: 5px;"></i> ' +
        escapeHtml(__("New"));
    else if (viewStatus === "preparing")
      statusDisplay =
        '<i class="fas fa-fire" style="color: var(--color-warning); margin-right: 5px;"></i> ' +
        escapeHtml(__("Preparing"));
    else if (viewStatus === "ready")
      statusDisplay =
        '<i class="fas fa-check-circle" style="color: var(--color-success); margin-right: 5px;"></i> ' +
        escapeHtml(__("Ready"));

    const orderItems = kdsOrderLines(order);
    const lines = activeStation
      ? orderItems.filter((item) => item.station_code === activeStation.code)
      : orderItems;

    const tableText = String(order.table_number || "").trim();
    const tableLower = tableText.toLowerCase();
    const printOrder = {
      id: order.id,
      order_number: order.order_number || order.id,
      table:
        tableLower === "takeout"
          ? "takeout"
          : tableLower === "delivery"
            ? "delivery"
            : tableText.replace(/^Table\s+/i, ""),
      items: lines.map((item) => {
        const line = {
          name: item.name,
          quantity: parseInt(item.quantity, 10) || 1,
        };
        if (item.variant_name) line.variant_name = item.variant_name;
        if (item.station_code) line.station_code = item.station_code;
        // A station ticket for a combo keeps the combo tag on its own part.
        if (item.combo_name) line.combo_name = item.combo_name;
        return line;
      }),
      staff: order.created_by,
      time: order.time,
    };
    // A ticket printed from a station view carries a station header.
    if (activeStation) {
      printOrder.station = activeStation.name || activeStation.code;
    }

    const printOrderJson = JSON.stringify(printOrder).replace(/'/g, "\\'");

    html += '<div class="kitchen-order-card ' + escapeHtml(viewStatus) + '">';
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

    if (lines.length > 0) {
      for (const item of lines) {
        // The All view marks the station that cooks each line.
        const stationChip =
          !activeStation && item.station_code
            ? ' <span class="kds-station-chip">' +
              escapeHtml(item.station_name || item.station_code) +
              "</span>"
            : "";
        html +=
          '<div class="kitchen-order-item">' +
          (item.quantity || 1) +
          "x " +
          escapeHtml(orderLineLabel(item) || __("unknown")) +
          stationChip +
          "</div>";
      }
    } else {
      html +=
        '<div class="kitchen-order-item">' +
        escapeHtml(__("No Items")) +
        "</div>";
    }

    html += "</div>";

    if (viewStatus !== "completed" && viewStatus !== "done") {
      const timerCodes = activeStation
        ? [activeStation.code]
        : kdsOrderStationCodes(order);
      html += kdsTimersHtml(order, timerCodes, activeStation);
    }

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

    // The All view shows how many station groups are ready.
    const summary = kdsStationReadySummary(order);
    if (!activeStation && summary.total > 1) {
      html +=
        '<br><small class="kds-ready-summary"><i class="fas fa-list-check"></i> ' +
        escapeHtml(__("Ready")) +
        " " +
        summary.ready +
        "/" +
        summary.total +
        " " +
        escapeHtml(__("stations")) +
        "</small>";
    }
    html += "</div>";

    if (viewStatus !== "completed" && viewStatus !== "done") {
      html += '<div class="kitchen-order-actions">';
      if (canUpdate) {
        // A station view moves only its own group.
        const stationArg = activeStation ? ", " + activeStation.id : "";
        if (viewStatus === "new") {
          html +=
            '<button class="btn-secondary" onclick="updateOrderStatus(' +
            order.id +
            ", 'preparing'" +
            stationArg +
            ')">' +
            escapeHtml(__("Start Preparing")) +
            "</button>";
        } else if (viewStatus === "preparing") {
          html +=
            '<button class="btn-primary" onclick="updateOrderStatus(' +
            order.id +
            ", 'ready'" +
            stationArg +
            ')">' +
            escapeHtml(__("Mark Ready")) +
            "</button>";
        }
      }
      const printerTitle =
        typeof kdsPrintButtonTitle === "function"
          ? kdsPrintButtonTitle(activeStation, lines)
          : "";
      html +=
        "<button class=\"btn-info\" onclick='printKitchenTicket(" +
        printOrderJson +
        ")'" +
        (printerTitle ? ' title="' + escapeHtml(printerTitle) + '"' : "") +
        ' style="margin-left: 5px;">';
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
  // Counts follow the selected station view.
  const visibleOrders = kdsOrdersForView(kitchenOrders);
  const statusOf = (order) => kdsOrderViewStatus(order);
  const newCount = visibleOrders.filter((o) => statusOf(o) === "new").length;
  const preparingCount = visibleOrders.filter(
    (o) => statusOf(o) === "preparing",
  ).length;
  const readyCount = visibleOrders.filter((o) => statusOf(o) === "ready").length;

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

// =============================================
// STATION GROUPS AND THE AUTO-COMPLETE TIMER
// =============================================

const KITCHEN_READY_STATUSES = ["ready", "completed", "done"];
const KITCHEN_DONE_STATUSES = ["completed", "done"];

// The auto-complete delay. A dev-only query parameter on localhost shortens
// it so the timer path can be checked without a five-minute wait. Every
// other host keeps the 5-minute default.
const KDS_AUTO_COMPLETE_MS = 300000;

function kdsAutoCompleteDelayMs() {
  const host = window.location.hostname;
  const isLocal = host === "127.0.0.1" || host === "localhost" || host === "";
  const raw = new URLSearchParams(window.location.search).get(
    "kds_auto_complete_ms",
  );
  const value = Number(raw);
  if (
    isLocal &&
    raw !== null &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= KDS_AUTO_COMPLETE_MS
  ) {
    return value;
  }
  return KDS_AUTO_COMPLETE_MS;
}

// True only when every station group has finished preparing its part.
function allStationGroupsReady(order) {
  const groups = Object.values(order.station_status || {});
  if (groups.length === 0) return order.status === "ready";
  return groups.every((status) => KITCHEN_READY_STATUSES.includes(status));
}

// The timer completes a ticket only when all station groups are ready.
// A group that is still cooking keeps the ticket on screen.
async function completeOrderAfterTimeout(orderId) {
  const order = kitchenOrders.find((o) => o.id === orderId);
  if (!order || order.status !== "ready" || !allStationGroupsReady(order)) return;

  order.status = "completed";
  if (order.station_status) {
    Object.keys(order.station_status).forEach((code) => {
      order.station_status[code] = "completed";
    });
  }
  renderKitchenOrders();
  saveKitchenOrders();
  showNotification(`Order #${orderId} auto-completed`, "info");

  // Persist the completion; the timer used to change only the browser copy.
  try {
    await fetch(`${API_BASE}/api/kitchen-orders/${orderId}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ status: "completed" }),
    });
  } catch (error) {
    console.error("Failed to persist auto-complete:", error);
  }
}

// Update order status. A station view passes stationId: the API then moves
// only that station group and returns the derived ticket status.
async function updateOrderStatus(orderId, newStatus, stationId = null) {
  const orderIndex = kitchenOrders.findIndex((o) => o.id === orderId);
  if (orderIndex === -1) {
    showNotification(__("Order Not Found"), "error");
    return;
  }

  const order = kitchenOrders[orderIndex];
  const oldStatus = order.status;
  const station = stationId ? kdsStationCodeById(stationId) : null;
  if (station) {
    if (!order.station_status) order.station_status = {};
    order.station_status[station.code] = newStatus;
  } else {
    order.status = newStatus;
  }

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

  // If marked as ready, auto-complete after the timer delay, but only when
  // every station group is ready too.
  if (newStatus === "ready") {
    setTimeout(
      () => completeOrderAfterTimeout(orderId),
      kdsAutoCompleteDelayMs(),
    );
  }

  // Try to update via API
  try {
    let url = `${API_BASE}/api/kitchen-orders/${orderId}/status`;
    if (stationId) url += `?station_id=${encodeURIComponent(stationId)}`;
    const response = await fetch(url, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ status: newStatus }),
    });

    const data = await response.json();

    if (!data.success) {
      console.error("Failed to update order status via API:", data.error);
      return;
    }

    // The server derives the ticket status from its station groups. With a
    // single station this is the status we sent; with several it can be lower,
    // so keep the two in step.
    const current = kitchenOrders.find((o) => o.id === orderId);
    if (current) {
      if (data.station_status) current.station_status = data.station_status;
      if (data.station_events) current.station_events = data.station_events;
      if (data.status && data.status !== current.status) {
        current.status = data.status;
      }
      saveKitchenOrders();
      renderKitchenOrders();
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
          customerNotes = `ALLERGY WARNING: ${customerAllergies}`;
        }

        const preferenceNotes = notesData.notes.filter(
          (n) => n.category === "preference",
        );
        if (preferenceNotes.length > 0) {
          customerNotes +=
            (customerNotes ? " | " : "") +
            `Preferences: ${preferenceNotes.map((n) => n.note).join(", ")}`;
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
      String(order.table || "").toLowerCase() === "takeout"
        ? "Takeout"
        : String(order.table || "").toLowerCase() === "delivery"
          ? "Delivery"
          : `Table ${order.table}`,
    time: new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    status: "new",
    created_by: order.staff,
    items: order.items.map((item) => {
      const line = { name: item.name, quantity: 1 };
      if (item.variant_name) line.variant_name = item.variant_name;
      if (item.station_code) line.station_code = item.station_code;
      return line;
    }),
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
        `Cleared ${completedOrders.length} completed orders`,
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

