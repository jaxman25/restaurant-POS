// =============================================
// KDS STATION FILTER TABS
// =============================================
//
// The kitchen display can show one station at a time. The chosen station is
// kept in sessionStorage per branch, so a reload on the grill screen stays on
// the grill. A branch with one active station sees the old screen: no tabs.
//
// The map and the lines are keyed by station code, never by station id (the
// Step 2 contract used by the delete guard).

const KDS_ALL_STATIONS = "all";

let kdsStationsCache = [];
let kdsActiveStationCode = KDS_ALL_STATIONS;
// The branch fallback printer (branches.settings.fallback_printer).
let kdsFallbackPrinter = "";

function kdsStorageKey() {
  const branchId =
    (typeof currentBranch !== "undefined" && currentBranch && currentBranch.id) ||
    "default";
  return "kdsStation:" + branchId;
}

function activeKdsStations() {
  return kdsStationsCache.filter((station) => station.is_active);
}

function kdsStationCodeById(id) {
  return (
    kdsStationsCache.find((station) => Number(station.id) === Number(id)) || null
  );
}

// The user's bound KDS station id (users.default_station_id), or null.
function kdsUserDefaultStationId() {
  if (typeof currentUser === "undefined" || !currentUser) return null;
  const id = Number(currentUser.default_station_id);
  return id > 0 ? id : null;
}

// Pick the station tab on load. Precedence:
//   device choice -> user default -> first active station -> All
// The user default only seeds the device key when the device has no choice
// yet. With fewer than two active stations the old screen stays: no tabs, All
// lines. A binding to a deleted or inactive station falls through to the next
// step, never to a dangling code.
function kdsPickStationCode(stations) {
  const active = (stations || []).filter((station) => station.is_active);
  let saved = null;
  try {
    saved = sessionStorage.getItem(kdsStorageKey());
  } catch (error) {
    saved = null;
  }
  if (saved === KDS_ALL_STATIONS) return { code: KDS_ALL_STATIONS, seed: false };
  if (saved && active.some((station) => station.code === saved)) {
    return { code: saved, seed: false };
  }
  if (active.length < 2) return { code: KDS_ALL_STATIONS, seed: false };
  const defaultId = kdsUserDefaultStationId();
  if (defaultId) {
    const match = active.find((station) => Number(station.id) === defaultId);
    if (match) return { code: match.code, seed: true };
  }
  return { code: active[0].code, seed: true };
}

async function loadKdsStations() {
  try {
    const response = await fetch("/api/kitchen-stations", {
      credentials: "include",
    });
    const data = await response.json();
    kdsStationsCache = data.success ? data.stations || [] : [];
    kdsFallbackPrinter = data.success
      ? String(data.fallback_printer || "").trim()
      : "";
  } catch (error) {
    kdsStationsCache = [];
    kdsFallbackPrinter = "";
  }

  const pick = kdsPickStationCode(kdsStationsCache);
  kdsActiveStationCode = pick.code;
  if (pick.seed) {
    try {
      sessionStorage.setItem(kdsStorageKey(), kdsActiveStationCode);
    } catch (error) {
      /* storage can be blocked; the choice still applies to this page */
    }
  }
  return kdsStationsCache;
}

function kdsActiveStation() {
  if (kdsActiveStationCode === KDS_ALL_STATIONS) return null;
  return (
    activeKdsStations().find(
      (station) => station.code === kdsActiveStationCode,
    ) || null
  );
}

function kdsOrderLines(order) {
  let lines = order ? order.items : [];
  if (typeof lines === "string") {
    try {
      lines = JSON.parse(lines);
    } catch (error) {
      lines = [];
    }
  }
  return Array.isArray(lines) ? lines : [];
}

// The station group status for a ticket, or null when the station has no part
// in it. Old tickets have an empty map until the API fills the default group.
function kdsStationGroupStatus(order, code) {
  if (!code || !order) return null;
  const map = order.station_status || {};
  if (Object.prototype.hasOwnProperty.call(map, code)) return map[code];
  return kdsOrderLines(order).some((line) => line.station_code === code)
    ? "new"
    : null;
}

function kdsOrdersForView(orders) {
  const station = kdsActiveStation();
  if (!station) return orders || [];
  return (orders || []).filter(
    (order) => kdsStationGroupStatus(order, station.code) !== null,
  );
}

function kdsOrderViewStatus(order) {
  const station = kdsActiveStation();
  if (!station) return order.status;
  return kdsStationGroupStatus(order, station.code) || order.status;
}

function kdsStationReadySummary(order) {
  const map = (order && order.station_status) || {};
  const codes = Object.keys(map);
  const ready = codes.filter((code) =>
    KITCHEN_READY_STATUSES.includes(map[code]),
  ).length;
  return { ready, total: codes.length };
}

function renderKdsStationTabs() {
  const container = document.getElementById("kds-station-tabs");
  if (!container) return;

  const stations = activeKdsStations();
  if (stations.length < 2) {
    container.innerHTML = "";
    container.hidden = true;
    return;
  }

  if (!container.dataset.kdsBound) {
    container.addEventListener("click", (event) => {
      const button = event.target.closest("[data-kds-station]");
      if (button) setKdsStation(button.dataset.kdsStation);
    });
    container.dataset.kdsBound = "1";
  }

  container.hidden = false;
  const tabs = [{ code: KDS_ALL_STATIONS, name: __("All Stations") }].concat(
    stations,
  );
  container.innerHTML = tabs
    .map((station) => {
      const active = station.code === kdsActiveStationCode;
      return (
        '<button type="button" class="kds-station-tab' +
        (active ? " active" : "") +
        '" role="tab" aria-selected="' +
        (active ? "true" : "false") +
        '" data-kds-station="' +
        escapeHtml(station.code) +
        '">' +
        escapeHtml(station.name || station.code) +
        "</button>"
      );
    })
    .join("");
}

// Printer name for a station: its own printer, or the branch fallback.
function kdsPrinterNameForStation(station) {
  if (!station) return "";
  const fresh =
    kdsStationsCache.find((entry) => entry.code === station.code) || station;
  return String(fresh.printer_name || "").trim() || kdsFallbackPrinter;
}

// Tooltip for the print button so the cook knows where the paper goes.
// Mirrors the split rule in printKitchenTicketWithNotes: a station view prints
// on that station's printer (or fallback); the All view splits only when the
// ticket has two or more stations and a printer is set.
function kdsPrintButtonTitle(activeStation, lines) {
  const names = [];
  const add = (name) => {
    if (name && !names.includes(name)) names.push(name);
  };
  if (activeStation) {
    add(kdsPrinterNameForStation(activeStation));
  } else {
    const codes = [];
    for (const line of lines || []) {
      const code = line && line.station_code;
      if (code && !codes.includes(code)) codes.push(code);
    }
    if (codes.length >= 2) {
      const printers = codes.map((code) =>
        kdsPrinterNameForStation(
          kdsStationsCache.find((entry) => entry.code === code),
        ),
      );
      if (printers.some((name) => name)) printers.forEach(add);
    }
  }
  if (!names.length) return "";
  return __("printToPrinter").replace("{printer}", names.join(", "));
}

function setKdsStation(code) {
  const station = activeKdsStations().find((entry) => entry.code === code);
  kdsActiveStationCode = station ? station.code : KDS_ALL_STATIONS;
  try {
    sessionStorage.setItem(kdsStorageKey(), kdsActiveStationCode);
  } catch (error) {
    /* storage can be blocked; the choice still applies to this page */
  }
  renderKitchenOrders();
}
