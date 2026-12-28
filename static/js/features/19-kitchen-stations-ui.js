// =============================================
// KITCHEN STATIONS (Settings -> Manage Stations)
// =============================================
//
// The settings screen lists the branch's kitchen stations. Stations route
// menu items to the place that prepares them; Step 5 wires orders to them.
// Rules mirrored from the API:
//   - the default station cannot be deleted or deactivated
//   - an inactive station cannot be made default
//   - a station in use by menu items or open tickets cannot be deleted;
//     the API message carries the counts

let kitchenStationsCache = [];

function canManageKitchenStations() {
  return Boolean(
    currentUser?.role === "admin" ||
      (hasPermission("settings.kitchen_stations") && hasPermission("settings")),
  );
}

function findKitchenStation(id) {
  return kitchenStationsCache.find((s) => Number(s.id) === Number(id));
}

async function openKitchenStationsModal() {
  if (!canManageKitchenStations()) {
    showNotification("Access denied", "error");
    return;
  }
  ModalManager.open("kitchen-stations-modal");
  await loadKitchenStations();
}

function closeKitchenStationsModal() {
  ModalManager.close("kitchen-stations-modal");
}

async function loadKitchenStations() {
  const container = document.getElementById("kitchen-stations-list");
  if (container) {
    container.innerHTML =
      '<div class="empty-state empty-state--compact">Loading stations...</div>';
  }
  try {
    const response = await fetch("/api/kitchen-stations", {
      credentials: "include",
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not load stations");
    }
    kitchenStationsCache = data.stations || [];
    renderKitchenStationsList();
  } catch (error) {
    if (container) {
      container.innerHTML =
        '<div class="empty-state empty-state--compact">' +
        escapeHtml(error.message || "Could not load stations") +
        "</div>";
    }
  }
  return kitchenStationsCache;
}

function renderKitchenStationsList() {
  const container = document.getElementById("kitchen-stations-list");
  if (!container) return;

  if (!kitchenStationsCache.length) {
    container.innerHTML =
      '<div class="empty-state empty-state--compact">' +
      '<i class="fas fa-fire"></i>' +
      "<p>No stations yet. Add the first station below; it becomes the default.</p>" +
      "</div>";
    return;
  }

  let html = "";
  for (const station of kitchenStationsCache) {
    const id = Number(station.id);
    const count = Number(station.item_count || 0);
    const itemLabel = count === 1 ? "1 menu item" : count + " menu items";
    const defaultBadge = station.is_default
      ? '<span class="badge-success"><i class="fas fa-star"></i> Default</span>'
      : "";
    const inactiveBadge = station.is_active
      ? ""
      : '<span class="badge-info">Inactive</span>';

    const defaultButton =
      !station.is_default && station.is_active
        ? '<button class="btn-sm btn-secondary" onclick="makeKitchenStationDefault(' +
          id +
          ')"><i class="fas fa-star"></i> Make default</button>'
        : "";

    const deleteButton = station.is_default
      ? '<button class="btn-sm btn-danger" disabled title="Set another station as default first"><i class="fas fa-trash"></i> Delete</button>'
      : '<button class="btn-sm btn-danger" onclick="askDeleteKitchenStation(' +
        id +
        ')"><i class="fas fa-trash"></i> Delete</button>';

    html +=
      '<div class="kitchen-station-row" data-station-id="' +
      id +
      '">' +
      '<div class="kitchen-station-info">' +
      '<div class="kitchen-station-name">' +
      escapeHtml(station.name || "Unnamed station") +
      ' <span class="kitchen-station-code">' +
      escapeHtml(station.code || "") +
      "</span> " +
      defaultBadge +
      " " +
      inactiveBadge +
      "</div>" +
      '<div class="kitchen-station-meta">' +
      itemLabel +
      "</div>" +
      "</div>" +
      '<div class="kitchen-station-actions">' +
      '<button class="btn-sm btn-secondary" onclick="openEditKitchenStation(' +
      id +
      ')"><i class="fas fa-edit"></i> Edit</button>' +
      defaultButton +
      deleteButton +
      "</div>" +
      "</div>";
  }
  container.innerHTML = html;
}

async function createKitchenStation() {
  const nameInput = document.getElementById("new-kitchen-station-name");
  const codeInput = document.getElementById("new-kitchen-station-code");
  const orderInput = document.getElementById("new-kitchen-station-order");
  const name = (nameInput?.value || "").trim();
  const code = (codeInput?.value || "").trim().toUpperCase();
  const sortOrder = parseInt(orderInput?.value, 10) || 0;

  if (!name) {
    showNotification("Enter a station name", "error");
    return;
  }
  if (!/^[A-Z0-9-]{2,20}$/.test(code)) {
    showNotification("Code must be 2-20 letters, digits or dashes", "error");
    return;
  }

  const button = document.getElementById("add-kitchen-station-btn");
  const original = button ? button.innerHTML : "";
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Adding...';
  }
  try {
    const response = await fetch("/api/kitchen-stations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, code, sort_order: sortOrder }),
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not add the station");
    }
    if (nameInput) nameInput.value = "";
    if (codeInput) codeInput.value = "";
    if (orderInput) orderInput.value = "0";
    await loadKitchenStations();
    if (typeof addAuditLog === "function") {
      addAuditLog(currentUser?.name, "CREATE", `Added kitchen station: ${name}`);
    }
    showNotification(`Station "${name}" added`, "success");
  } catch (error) {
    showNotification(error.message, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = original;
    }
  }
}

function openEditKitchenStation(id) {
  const station = findKitchenStation(id);
  if (!station) {
    showNotification("Station not found", "error");
    return;
  }
  document.getElementById("edit-kitchen-station-id").value = station.id;
  document.getElementById("edit-kitchen-station-name").value = station.name || "";
  document.getElementById("edit-kitchen-station-code").value = station.code || "";
  document.getElementById("edit-kitchen-station-order").value =
    station.sort_order ?? 0;
  const activeBox = document.getElementById("edit-kitchen-station-active");
  activeBox.checked = Boolean(station.is_active);
  activeBox.disabled = Boolean(station.is_default);
  ModalManager.open("edit-kitchen-station-modal");
}

function closeEditKitchenStationModal() {
  ModalManager.close("edit-kitchen-station-modal");
}

async function saveKitchenStation() {
  const id = document.getElementById("edit-kitchen-station-id").value;
  const name = document.getElementById("edit-kitchen-station-name").value.trim();
  const code = document
    .getElementById("edit-kitchen-station-code")
    .value.trim()
    .toUpperCase();
  const sortOrder =
    parseInt(document.getElementById("edit-kitchen-station-order").value, 10) || 0;
  const activeBox = document.getElementById("edit-kitchen-station-active");

  if (!name) {
    showNotification("Enter a station name", "error");
    return;
  }
  if (!/^[A-Z0-9-]{2,20}$/.test(code)) {
    showNotification("Code must be 2-20 letters, digits or dashes", "error");
    return;
  }

  const payload = { name, code, sort_order: sortOrder };
  if (!activeBox.disabled) payload.is_active = activeBox.checked;

  const button = document.getElementById("save-kitchen-station-btn");
  const original = button ? button.innerHTML : "";
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  }
  try {
    const response = await fetch(`/api/kitchen-stations/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not save the station");
    }
    await loadKitchenStations();
    closeEditKitchenStationModal();
    showNotification("Station updated", "success");
  } catch (error) {
    showNotification(error.message, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = original;
    }
  }
}

async function makeKitchenStationDefault(id) {
  const station = findKitchenStation(id);
  if (!station) return;
  try {
    const response = await fetch(`/api/kitchen-stations/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ is_default: true }),
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not set the default station");
    }
    await loadKitchenStations();
    showNotification(`"${station.name}" is now the default station`, "success");
  } catch (error) {
    showNotification(error.message, "error");
  }
}

function askDeleteKitchenStation(id) {
  const station = findKitchenStation(id);
  if (!station) return;
  if (station.is_default) {
    showNotification("Set another station as default first", "error");
    return;
  }
  itemToDelete = id;
  deleteCallback = confirmDeleteKitchenStation;
  const message = document.getElementById("delete-message");
  if (message) {
    message.textContent = `Delete kitchen station "${station.name}"?`;
  }
  ModalManager.open("delete-confirm-modal");
}

// =============================================
// MENU ITEM -> STATION MAPPING (Menu Management)
// =============================================
//
// The first version routes each item to one station. The add form and the
// Stations dialog both use a single-choice select, and PUT rejects more than
// one id as well.

let menuStationsCache = null;

async function fetchMenuStations(force = false) {
  if (menuStationsCache && !force) return menuStationsCache;
  try {
    const response = await fetch("/api/kitchen-stations", { credentials: "include" });
    const data = await response.json();
    if (!data.success) throw new Error(data.error || "Could not load stations");
    menuStationsCache = (data.stations || []).filter((s) => s.is_active);
  } catch (error) {
    menuStationsCache = [];
  }
  return menuStationsCache;
}

function fillStationSelect(select, stations, selectedId) {
  if (!select) return;
  if (!stations.length) {
    select.innerHTML = '<option value="">No stations</option>';
    return;
  }
  select.innerHTML = stations
    .map((station) => {
      const selected = Number(station.id) === Number(selectedId) ? " selected" : "";
      return `<option value="${station.id}"${selected}>${escapeHtml(station.name)} (${escapeHtml(station.code)})</option>`;
    })
    .join("");
}

async function loadStationsForMenuManagement() {
  const stations = await fetchMenuStations(true);
  populateNewMenuItemStationSelect(stations);
}

function populateNewMenuItemStationSelect(stations) {
  const select = document.getElementById("new-menu-station");
  if (!select) return;
  const list = stations || menuStationsCache || [];
  // New items default to the branch default station.
  const defaultStation = list.find((s) => s.is_default) || list[0];
  fillStationSelect(select, list, defaultStation ? defaultStation.id : null);
}

async function openMenuItemStations(itemId, itemName) {
  const stations = await fetchMenuStations();
  if (!stations.length) {
    showNotification("Add a kitchen station first", "error");
    return;
  }
  const item = (typeof menuItems !== "undefined" ? menuItems : []).find(
    (entry) => Number(entry.id) === Number(itemId),
  );
  const current = item && item.stations && item.stations[0];

  document.getElementById("menu-item-stations-id").value = itemId;
  const nameLabel = document.getElementById("menu-item-stations-name");
  if (nameLabel) nameLabel.textContent = itemName || item?.name || "Menu item";
  fillStationSelect(
    document.getElementById("menu-item-station-select"),
    stations,
    current ? current.id : (stations.find((s) => s.is_default) || stations[0]).id,
  );
  // A combo has no station of its own: its parts keep theirs.
  const comboHint = document.getElementById("menu-item-stations-combo-hint");
  if (comboHint) comboHint.style.display = item && item.has_components ? "" : "none";
  ModalManager.open("menu-item-stations-modal");
}

function closeMenuItemStationsModal() {
  ModalManager.close("menu-item-stations-modal");
}

async function saveMenuItemStations() {
  const itemId = document.getElementById("menu-item-stations-id").value;
  const select = document.getElementById("menu-item-station-select");
  const stationId = select ? parseInt(select.value, 10) : NaN;
  if (!itemId) return;
  if (!stationId) {
    showNotification("Choose a station", "error");
    return;
  }

  const button = document.getElementById("save-menu-item-stations-btn");
  const original = button ? button.innerHTML : "";
  if (button) {
    button.disabled = true;
    button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  }
  try {
    const response = await fetch(`/api/menu-items/${itemId}/stations`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ station_ids: [stationId] }),
    });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || "Could not save the station");
    }

    // Update the cached row so the chip changes without a full reload.
    if (typeof menuItems !== "undefined" && Array.isArray(menuItems)) {
      const item = menuItems.find((entry) => Number(entry.id) === Number(itemId));
      if (item) {
        item.stations = data.stations || [];
        if (typeof displayMenuItems === "function") displayMenuItems(menuItems);
        try {
          localStorage.setItem("menuItems", JSON.stringify(menuItems));
        } catch (e) {
          /* storage can be full or blocked; the list is already updated */
        }
      }
    }

    closeMenuItemStationsModal();
    showNotification("Item station saved", "success");
  } catch (error) {
    showNotification(error.message, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = original;
    }
  }
}

async function confirmDeleteKitchenStation() {
  const station = findKitchenStation(itemToDelete);
  if (!station) return;
  try {
    const response = await fetch(`/api/kitchen-stations/${station.id}`, {
      method: "DELETE",
      credentials: "include",
    });
    const data = await response.json();
    if (!data.success) {
      // The API message carries the item and open-ticket counts.
      showNotification(data.error || "Could not delete the station", "error");
      return;
    }
    await loadKitchenStations();
    if (typeof addAuditLog === "function") {
      addAuditLog(currentUser?.name, "DELETE", `Deleted kitchen station: ${station.name}`);
    }
    showNotification(`Station "${station.name}" deleted`, "success");
  } catch (error) {
    showNotification("Could not delete the station", "error");
  }
}
