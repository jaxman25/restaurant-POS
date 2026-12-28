// =============================================
// INVENTORY FUNCTIONS
// =============================================

function updateInventoryFromOrder(order) {
  if (!inventoryItems || inventoryItems.length === 0) return;

  order.items.forEach((item) => {
    const inventoryItem = inventoryItems.find(
      (i) => i.name && i.name.toLowerCase() === item.name.toLowerCase(),
    );

    if (inventoryItem) {
      const oldStock = inventoryItem.stock;
      inventoryItem.stock = Math.max(0, inventoryItem.stock - 1);

      if (inventoryItem.stock <= 0) {
        inventoryItem.status = "out";
      } else if (inventoryItem.stock <= inventoryItem.reorder) {
        inventoryItem.status = "low";
      } else {
        inventoryItem.status = "ok";
      }
    }
  });

  localStorage.setItem("inventoryItems", JSON.stringify(inventoryItems));
  renderInventory(inventoryItems);
  updateLowStockAlerts();
}

function saveInventoryTransaction(item, quantity, type, orderId) {
  const transaction = {
    id: Date.now() + Math.random(),
    itemId: item.id,
    itemName: item.name,
    quantity: quantity,
    type: type,
    orderId: orderId,
    timestamp: new Date().toLocaleString(),
    staff: currentUser ? currentUser.name : "System",
  };

  inventoryTransactions.unshift(transaction);

  if (inventoryTransactions.length > 100) {
    inventoryTransactions = inventoryTransactions.slice(0, 100);
  }

  localStorage.setItem(
    "inventoryTransactions",
    JSON.stringify(inventoryTransactions),
  );
}

// =============================================
// SALES DATA FUNCTIONS
// =============================================

async function getSalesData(period = "all") {
  try {
    const url = `/api/sales?period=${encodeURIComponent(period)}`;
    const response = await fetch(url, {
      credentials: "include",
    });

    if (response.ok) {
      const data = await response.json();
      if (data.sales && data.sales.length > 0) {
        const normalizedSales = data.sales.map((sale) => {
          let saleDate = sale.date;
          let saleTimestamp = sale.timestamp;
          let saleHour = sale.hour;

          // Debug: Log each sale's items
          console.log("Sale items:", sale.items);

          // Parse the timestamp properly if it's a string
          if (saleTimestamp && typeof saleTimestamp === "string") {
            try {
              const timestamp = new Date(saleTimestamp);
              if (!saleDate) {
                saleDate = timestamp.toISOString().split("T")[0];
              }
              if (!saleHour) {
                saleHour = timestamp.getHours();
              }
            } catch (e) {
              console.warn("Failed to parse timestamp:", saleTimestamp);
            }
          }

          let items = sale.items;
          if (items && typeof items === "string") {
            try {
              items = JSON.parse(items);
            } catch (e) {
              items = [];
            }
          }
          if (!items) items = [];

          return {
            ...sale,
            total: parseFloat(sale.total) || 0,
            tip: parseFloat(sale.tip) || 0,
            tendered: parseFloat(sale.tendered) || 0,
            change: parseFloat(sale.change) || 0,
            date: saleDate,
            hour: saleHour,
            timestamp: saleTimestamp || new Date().toISOString(),
            items: items,
          };
        });
        console.log(`Loaded ${normalizedSales.length} sales records from API`);
        console.log("Sample sale from API:", normalizedSales[0]);
        console.log("Sample sale items from API:", normalizedSales[0]?.items);
        return normalizedSales;
      }
    }
  } catch (error) {
    console.error("Failed to load sales data from API:", error);
  }

  // Fallback to localStorage
  const localData = JSON.parse(localStorage.getItem("dailySales") || "[]");
  console.log(`Loaded ${localData.length} sales records from localStorage`);

  let normalizedLocal = localData.map((sale) => {
    let saleDate = sale.date;
    let saleHour = sale.hour;

    if (sale.timestamp && !saleDate) {
      try {
        const timestamp = new Date(sale.timestamp);
        saleDate = timestamp.toISOString().split("T")[0];
        if (!saleHour) saleHour = timestamp.getHours();
      } catch (e) {}
    }

    let items = sale.items;
    if (items && typeof items === "string") {
      try {
        items = JSON.parse(items);
      } catch (e) {
        items = [];
      }
    }
    if (!items) items = [];

    return {
      ...sale,
      total: parseFloat(sale.total) || 0,
      tip: parseFloat(sale.tip) || 0,
      tendered: parseFloat(sale.tendered) || 0,
      change: parseFloat(sale.change) || 0,
      date: saleDate,
      hour: saleHour,
      timestamp: sale.timestamp || new Date().toISOString(),
      items: items,
    };
  });

  if (["today", "yesterday", "week", "month"].includes(period)) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    normalizedLocal = normalizedLocal.filter((sale) => {
      const saleDate = sale.date
        ? new Date(sale.date)
        : new Date(sale.timestamp);
      if (isNaN(saleDate.getTime())) return false;
      const normalizedSaleDate = new Date(
        saleDate.getFullYear(),
        saleDate.getMonth(),
        saleDate.getDate(),
      );
      if (period === "today") {
        return normalizedSaleDate.getTime() === today.getTime();
      }
      if (period === "yesterday") {
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);
        return normalizedSaleDate.getTime() === yesterday.getTime();
      }
      if (period === "week") {
        const weekAgo = new Date(today);
        weekAgo.setDate(today.getDate() - 7);
        return normalizedSaleDate.getTime() >= weekAgo.getTime();
      }
      if (period === "month") {
        const monthAgo = new Date(today);
        monthAgo.setDate(today.getDate() - 30);
        return normalizedSaleDate.getTime() >= monthAgo.getTime();
      }
      return true;
    });
  }

  console.log("Sample sale from localStorage:", normalizedLocal[0]);
  return normalizedLocal;
}

function saveOrderToSalesHistory(order) {
  let salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");

  order.timestamp = new Date().toISOString();
  order.date = new Date().toLocaleDateString();
  order.hour = new Date().getHours();

  if (!order.items) {
    order.items = [];
  }

  salesData.push(order);

  if (salesData.length > 1000) {
    salesData = salesData.slice(-1000);
  }

  localStorage.setItem("dailySales", JSON.stringify(salesData));

  setTimeout(() => {
    updateDashboardMetrics();
    updateTopItems();
    updateCharts();
  }, 100);
}

// =============================================
// MANUAL REFRESH FUNCTION
// =============================================

async function refreshDashboard() {
  console.log("Manual refresh triggered...");
  showNotification("Refreshing data...", "info");

  const success = await autoSyncAllData();

  if (success) {
    showNotification("Data refreshed successfully", "success");
  } else {
    showNotification("Refresh failed. Using cached data.", "warning");
  }
}

// =============================================
// CHART FUNCTIONS
// =============================================

function updateCharts() {
  console.log("Updating charts...");

  // Make sure charts are initialized
  if (!hourlyChart || !categoryChart) {
    initializeCharts();
  }

  // Small delay to ensure DOM is ready
  setTimeout(() => {
    try {
      if (hourlyChart) {
        updateHourlyChart();
      }
      if (categoryChart) {
        updateCategoryChart();
      }
    } catch (error) {
      console.error("Error updating charts:", error);
    }
  }, 200);
}

// Local calendar date key (YYYY-MM-DD) so filters do not shift across UTC.
function localDateKey(value) {
  const date = value ? new Date(value) : new Date();
  if (isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatHourLabel(hour) {
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

function updateHourlyChart() {
  const canvas = document.getElementById("hourlyChart");
  if (!canvas) {
    console.error("Hourly chart canvas not found");
    return;
  }

  if (!hourlyChart) {
    console.log("Hourly chart not initialized, initializing now...");
    initializeCharts();
    if (!hourlyChart) return;
  }

  const period = document.getElementById("hourly-period")?.value || "today";

  console.log("Updating hourly chart for period:", period);

  getSalesData(period)
    .then((salesData) => {
      if (!salesData || salesData.length === 0) {
        console.log("No sales data available for hourly chart");
        const emptyData = new Array(14).fill(0);
        hourlyChart.data.datasets[0].data = emptyData;
        hourlyChart.data.datasets[0].label = "No Sales Data";
        hourlyChart.update();
        return;
      }

      const now = new Date();
      let filteredSales = [];
      let chartLabel = "";

      if (period === "today") {
        const todayKey = localDateKey(now);

        console.log(`Filtering for today (local): ${todayKey}`);

        filteredSales = salesData.filter(
          (sale) => localDateKey(sale.date || sale.timestamp) === todayKey,
        );
        chartLabel = "Today";
        console.log(`Found ${filteredSales.length} sales for today`);
      } else if (period === "yesterday") {
        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayKey = localDateKey(yesterday);

        filteredSales = salesData.filter(
          (sale) => localDateKey(sale.date || sale.timestamp) === yesterdayKey,
        );
        chartLabel = "Yesterday";
        console.log(`Found ${filteredSales.length} sales for yesterday`);
      } else if (period === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);

        filteredSales = salesData.filter((sale) => {
          if (!sale.timestamp) return false;
          try {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
          } catch (e) {
            return false;
          }
        });
        chartLabel = "This Week";
        console.log(`Found ${filteredSales.length} sales for this week`);
      } else {
        filteredSales = salesData;
        chartLabel = "All Time";
      }

      // Create hourly data for the full day (0-23) so no sale is skipped.
      const hourLabels = [];
      const hourValues = [];
      for (let hour = 0; hour <= 23; hour++) {
        hourLabels.push(formatHourLabel(hour));
        hourValues.push(0);
      }

      // Fill in data
      filteredSales.forEach((sale) => {
        let saleHour = sale.hour;

        // If hour not stored, try to extract from timestamp
        if (
          saleHour === null ||
          saleHour === undefined ||
          saleHour === "" ||
          isNaN(Number(saleHour))
        ) {
          saleHour = undefined;
          if (sale.timestamp) {
            try {
              const date = new Date(sale.timestamp);
              saleHour = date.getHours();
            } catch (e) {
              console.warn("Could not parse timestamp:", sale.timestamp);
            }
          }
        }

        // Also try from timestamp_string if available
        if (saleHour === undefined && sale.timestamp_string) {
          try {
            const date = new Date(sale.timestamp_string);
            saleHour = date.getHours();
          } catch (e) {}
        }

        saleHour = Number(saleHour);
        if (Number.isFinite(saleHour) && saleHour >= 0 && saleHour <= 23) {
          const amount = parseFloat(sale.total) || 0;
          hourValues[Math.trunc(saleHour)] += amount;
          console.log(`Added ${formatPrice(amount)} to hour ${saleHour}:00`);
        } else if (saleHour !== undefined) {
          console.log(`Skipped hour ${saleHour} (outside 0-23 range)`);
        }
      });

      // Log hourly totals for debugging
      console.log(
        "Hourly totals:",
        hourLabels
          .map((label, i) => `${label}: ${formatPrice(hourValues[i])}`)
          .join(", "),
      );

      // Update chart
      hourlyChart.data.labels = hourLabels;
      hourlyChart.data.datasets[0].data = hourValues;
      hourlyChart.data.datasets[0].label = `Sales (${chartLabel})`;
      hourlyChart.update();

      console.log("Hourly chart updated successfully");
    })
    .catch((error) => {
      console.error("Error loading sales data for hourly chart:", error);
      hourlyChart.data.datasets[0].label = "Error Loading Data";
      hourlyChart.update();
    });
}

function updateHourlyChartWithLocalData(salesData, period) {
  if (!hourlyChart) {
    console.error("Hourly chart not initialized");
    return;
  }

  const now = new Date();
  let filteredSales = [];
  let chartLabel = "";

  if (period === "today") {
    const todayStr = now.toLocaleDateString();
    filteredSales = salesData.filter((sale) => {
      const saleDate =
        sale.date || new Date(sale.timestamp).toLocaleDateString();
      return saleDate === todayStr;
    });
    chartLabel = "Today";
    console.log(`Local data: Found ${filteredSales.length} sales for today`);
  } else if (period === "yesterday") {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toLocaleDateString();
    filteredSales = salesData.filter((sale) => {
      const saleDate =
        sale.date || new Date(sale.timestamp).toLocaleDateString();
      return saleDate === yesterdayStr;
    });
    chartLabel = "Yesterday";
  } else {
    filteredSales = salesData;
    chartLabel = period === "week" ? "This Week" : "All Time";
  }

  const hourLabels = [];
  const hourValues = [];
  for (let hour = 0; hour <= 23; hour++) {
    hourLabels.push(formatHourLabel(hour));
    hourValues.push(0);
  }

  filteredSales.forEach((sale) => {
    let saleHour = sale.hour;
    if (
      saleHour === null ||
      saleHour === undefined ||
      saleHour === "" ||
      isNaN(Number(saleHour))
    ) {
      if (sale.timestamp) {
        const date = new Date(sale.timestamp);
        saleHour = date.getHours();
      }
    }
    saleHour = Number(saleHour);
    if (Number.isFinite(saleHour) && saleHour >= 0 && saleHour <= 23) {
      hourValues[Math.trunc(saleHour)] += parseFloat(sale.total) || 0;
    }
  });

  hourlyChart.data.labels = hourLabels;
  hourlyChart.data.datasets[0].data = hourValues;
  hourlyChart.data.datasets[0].label = `Sales (${chartLabel})`;
  hourlyChart.update();
}

function updateCategoryChart() {
  const canvas = document.getElementById("categoryChart");
  if (!canvas) {
    console.error("Category chart canvas not found");
    return;
  }

  if (!categoryChart) {
    console.log("Category chart not initialized, initializing now...");
    initializeCharts();
    if (!categoryChart) return;
  }

  const period = document.getElementById("category-period")?.value || "today";

  console.log("Updating category chart for period:", period);

  getSalesData(period)
    .then((salesData) => {
      if (!salesData || salesData.length === 0) {
        console.log("No sales data available for category chart");
        categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
        categoryChart.options.plugins.title.text =
          "Sales by Category - No Data";
        categoryChart.update();
        return;
      }

      const categories = ["Mains", "Drinks", "Appetizers", "Sides", "Desserts"];
      const categoryRevenue = [0, 0, 0, 0, 0];

      // Get menu items to map categories - ensure we have fresh data
      let menuItemsList = menuItems;
      if (!menuItemsList || menuItemsList.length === 0) {
        try {
          menuItemsList = JSON.parse(localStorage.getItem("menuItems") || "[]");
        } catch (e) {
          menuItemsList = [];
        }
      }

      const itemCategoryMap = {};
      menuItemsList.forEach((item) => {
        if (item && item.name) {
          itemCategoryMap[item.name.toLowerCase().trim()] =
            item.category || "Appetizers";
        }
      });

      console.log(
        "Category map built from menu items:",
        Object.keys(itemCategoryMap).slice(0, 5),
      );

      // Filter by period
      const now = new Date();
      let filteredSales = [];
      let chartTitle = "";

      if (period === "today") {
        const todayKey = localDateKey(now);

        console.log(`Filtering category chart for today (local): ${todayKey}`);

        filteredSales = salesData.filter(
          (sale) => localDateKey(sale.date || sale.timestamp) === todayKey,
        );
        chartTitle = "Sales by Category - Today";
        console.log(
          `Found ${filteredSales.length} sales for today's category chart`,
        );
      } else if (period === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);

        filteredSales = salesData.filter((sale) => {
          if (!sale.timestamp) return false;
          try {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
          } catch (e) {
            return false;
          }
        });
        chartTitle = "Sales by Category - This Week";
        console.log(
          `Found ${filteredSales.length} sales for this week's category chart`,
        );
      } else {
        filteredSales = salesData;
        chartTitle = "Sales by Category - All Time";
      }

      // Log sample of filtered sales for debugging
      if (filteredSales.length > 0) {
        console.log(
          "Sample filtered sale for category chart:",
          filteredSales[0],
        );
        console.log("Sample sale items:", filteredSales[0].items);
      } else {
        console.log("No filtered sales for category chart");
        categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
        categoryChart.options.plugins.title.text =
          "Sales by Category - No Data for Selected Period";
        categoryChart.update();
        return;
      }

      // Calculate revenue by category
      let totalProcessed = 0;

      filteredSales.forEach((sale, saleIndex) => {
        if (sale.items) {
          let items = sale.items;
          if (typeof items === "string") {
            try {
              items = JSON.parse(items);
            } catch (e) {
              console.warn(`Failed to parse items for sale ${saleIndex}:`, e);
              return;
            }
          }

          if (Array.isArray(items) && items.length > 0) {
            console.log(
              `Processing ${items.length} items from sale ${saleIndex}`,
            );

            items.forEach((item) => {
              const itemName = (item.name || "").toLowerCase().trim();
              const price = parseFloat(item.price) || 0;
              const quantity = parseInt(item.quantity, 10) || 1;
              const lineTotal = roundToPrecision(price * quantity, 2);

              if (price === 0) {
                console.warn(`Item ${item.name} has zero price, skipping`);
                return;
              }

              totalProcessed += lineTotal;

              const normalizeCategory = (value) => {
                if (!value) return "";
                const wanted = String(value).trim().toLowerCase();
                return (
                  categories.find((c) => c.toLowerCase() === wanted) || ""
                );
              };

              // Prefer the category stored on the sale line item, then the menu
              // map, then the name-based fallback.
              let category = normalizeCategory(item.category);
              if (!category) {
                category = normalizeCategory(itemCategoryMap[itemName]);
              }

              if (!category) {
                // Auto-categorize based on name - expanded matching
                const lowerName = itemName;
                if (
                  lowerName.includes("beer") ||
                  lowerName.includes("soda") ||
                  lowerName.includes("juice") ||
                  lowerName.includes("chai") ||
                  lowerName.includes("water") ||
                  lowerName.includes("coke") ||
                  lowerName.includes("fanta") ||
                  lowerName.includes("sprite") ||
                  lowerName.includes("tea") ||
                  lowerName.includes("coffee") ||
                  lowerName.includes("smoothie") ||
                  lowerName.includes("milk")
                ) {
                  category = "Drinks";
                } else if (
                  lowerName.includes("choma") ||
                  lowerName.includes("biryani") ||
                  lowerName.includes("tilapia") ||
                  lowerName.includes("steak") ||
                  lowerName.includes("beef") ||
                  lowerName.includes("chicken") ||
                  lowerName.includes("kuku") ||
                  lowerName.includes("fish") ||
                  lowerName.includes("pilau") ||
                  lowerName.includes("curry") ||
                  lowerName.includes("stew") ||
                  lowerName.includes("roast")
                ) {
                  category = "Mains";
                } else if (
                  lowerName.includes("ugali") ||
                  lowerName.includes("sukuma") ||
                  lowerName.includes("kachumbari") ||
                  lowerName.includes("rice") ||
                  lowerName.includes("chapati") ||
                  lowerName.includes("mandazi") ||
                  lowerName.includes("fries") ||
                  lowerName.includes("chips") ||
                  lowerName.includes("mchicha") ||
                  lowerName.includes("nyama") ||
                  lowerName.includes("salad")
                ) {
                  category = "Sides";
                } else if (
                  lowerName.includes("samosa") ||
                  lowerName.includes("bhajia") ||
                  lowerName.includes("egg roll") ||
                  lowerName.includes("spring roll") ||
                  lowerName.includes("kebab")
                ) {
                  category = "Appetizers";
                } else {
                  // Default to Appetizers for unknown
                  category = "Appetizers";
                }
                console.log(`Auto-categorized "${item.name}" as ${category}`);
              }

              const categoryIndex = categories.indexOf(category);
              if (categoryIndex !== -1) {
                categoryRevenue[categoryIndex] += lineTotal;
                console.log(
                  `Added ${formatPrice(lineTotal)} to ${category} (Total now: ${formatPrice(categoryRevenue[categoryIndex])})`,
                );
              } else {
                // Default to Appetizers (index 2)
                categoryRevenue[2] += lineTotal;
                console.log(
                  `Added ${formatPrice(lineTotal)} to Appetizers (default) for category: ${category}`,
                );
              }
            });
          }
        }
      });

      console.log(
        "Total processed revenue for category chart:",
        formatPrice(totalProcessed),
      );
      console.log(
        "Final Category Revenue:",
        categories
          .map((cat, i) => `${cat}: ${formatPrice(categoryRevenue[i])}`)
          .join(", "),
      );

      const totalRevenue = categoryRevenue.reduce((a, b) => a + b, 0);
      const finalTitle =
        totalRevenue > 0 ? chartTitle : "Sales by Category - No Data";

      // Update chart
      categoryChart.data.datasets[0].data = categoryRevenue;
      categoryChart.options.plugins.title.text = finalTitle;
      categoryChart.update();

      console.log(
        "Category chart updated successfully, total revenue:",
        formatPrice(totalRevenue),
      );
    })
    .catch((error) => {
      console.error("Error loading sales data for category chart:", error);
      categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
      categoryChart.options.plugins.title.text = "Error Loading Data";
      categoryChart.update();
    });
}

// =============================================
// BRANCH MANAGEMENT FUNCTIONS
// =============================================
let branches = [];
let currentBranch = null;

// LOAD BRANCHES FROM API/LOCALSTORAGE
async function loadBranches() {
  const requestStarted = performance.now();
  console.log("Loading branches...");

  try {
    const response = await fetch("/api/branches", {
      credentials: "include",
    });
    const data = await response.json();
    console.log(
      `⏱/api/branches responded in ${Math.round(performance.now() - requestStarted)} ms`,
    );

    if (data.success) {
      branches = data.branches || [];
      console.log(`Loaded ${branches.length} branches from API`);

      // Find current branch from session
      currentBranch =
        branches.find((b) => b.is_current) ||
        branches.find((b) => b.is_default) ||
        (branches.length > 0 ? branches[0] : null);

      // Save to localStorage as backup
      localStorage.setItem("branches", JSON.stringify(branches));
      if (currentBranch) {
        localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
      }

      // Update ALL UI components immediately
      updateBranchSelector();
      renderViewBranchesList();
      updateBranchPermissions();

      console.log(`Current branch: ${currentBranch?.name || "None"}`);
    } else {
      console.error("Failed to load branches:", data.error);
      loadBranchesFromLocal();
    }
  } catch (error) {
    console.error("Error loading branches:", error);
    loadBranchesFromLocal();
  }

  return branches;
}

// FALLBACK: LOAD BRANCHES FROM LOCALSTORAGE
function loadBranchesFromLocal() {
  console.log("Loading branches from localStorage fallback");

  const saved = localStorage.getItem("branches");
  if (saved) {
    try {
      branches = JSON.parse(saved);
      const savedCurrent = localStorage.getItem("currentBranch");
      currentBranch = savedCurrent
        ? JSON.parse(savedCurrent)
        : branches.find((b) => b.is_default) || branches[0] || null;

      console.log(`Loaded ${branches.length} branches from localStorage`);

      // Ensure each branch has required fields
      branches = branches.map((b) => ({
        ...b,
        is_current: currentBranch && b.id === currentBranch.id,
        is_default: b.is_default || false,
      }));

      // Update UI components
      updateBranchSelector();
      renderViewBranchesList();
      updateBranchPermissions();

      // Update sync status
      if (typeof updateSyncStatus === "function") {
        updateSyncStatus();
      }
    } catch (e) {
      console.error("Error parsing branches from localStorage:", e);
      branches = [];
      currentBranch = null;
      initializeDefaultBranch();
    }
  } else {
    console.log("ℹNo branches found in localStorage");
    initializeDefaultBranch();
  }
}

// Helper function to initialize default branch when none exists
function initializeDefaultBranch() {
  console.log("Creating default branch...");

  const defaultBranch = {
    id: 1,
    name: "Main Branch",
    code: "MAIN-001",
    address: "",
    phone: "",
    email: "",
    manager: currentUser?.name || "Admin",
    is_default: true,
    is_current: true,
    created_at: new Date().toISOString(),
    settings: {},
  };

  branches = [defaultBranch];
  currentBranch = defaultBranch;

  localStorage.setItem("branches", JSON.stringify(branches));
  localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
  localStorage.setItem("lastSelectedBranch", defaultBranch.id);

  updateBranchSelector();
  renderViewBranchesList();
  updateBranchPermissions();
}

// SAVE BRANCHES TO LOCALSTORAGE
function saveBranchesToLocal() {
  localStorage.setItem("branches", JSON.stringify(branches));
  if (currentBranch) {
    localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
  }
  console.log("Branches saved to localStorage");
}

async function saveEditBranch() {
  const branchId = document.getElementById("edit-branch-id").value;
  const name = document.getElementById("edit-branch-name").value.trim();
  const code = document
    .getElementById("edit-branch-code")
    .value.trim()
    .toUpperCase();
  const address = document.getElementById("edit-branch-address").value.trim();
  const phone = document.getElementById("edit-branch-phone").value.trim();
  const email = document.getElementById("edit-branch-email").value.trim();
  const manager = document.getElementById("edit-branch-manager").value.trim();
  const isDefault = document.getElementById("edit-branch-is-default").checked;

  if (!name) {
    showNotification("Branch name is required", "error");
    return;
  }

  if (!code) {
    showNotification("Branch code is required", "error");
    return;
  }

  // Show loading state
  const saveBtn = document.querySelector("#edit-branch-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch(`/api/branches/${branchId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: name,
        code: code,
        address: address,
        phone: phone,
        email: email,
        manager: manager,
        is_default: isDefault,
      }),
    });

    // Check if response is OK
    if (!response.ok) {
      const text = await response.text();
      console.error("Response error:", text);
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    // Parse JSON response
    const data = await response.json();
    console.log("Update response:", data);

    if (data.success) {
      // Reload branches
      await loadBranches();

      // Close modal
      closeEditBranchModal();

      // Refresh all UI components
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();

      showNotification("Branch updated successfully", "success");

      // Log audit
      if (typeof addAuditLog === "function") {
        addAuditLog(currentUser?.name, "UPDATE", `Updated branch: ${name}`);
      }
    } else {
      showNotification(data.error || "Failed to update branch", "error");
    }
  } catch (error) {
    console.error("Error updating branch:", error);
    showNotification("Error updating branch: " + error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// UPDATE BRANCH SELECTOR IN HEADER - WITH PERMISSIONS & PERSISTENCE

function updateBranchSelector() {
  const selector = document.getElementById("branch-selector");
  const container = document.getElementById("branch-selector-container");

  if (!selector) {
    console.warn("Branch selector element not found");
    return;
  }

  // Always show the container if we have branches
  if (container) {
    container.style.display = "flex";
  }

  // If no branches, try to load from localStorage or create default
  if (!branches || branches.length === 0) {
    // Check localStorage for cached branch
    const cachedBranches = localStorage.getItem("branches");
    if (cachedBranches) {
      try {
        branches = JSON.parse(cachedBranches);
      } catch (e) {
        branches = [];
      }
    }

    // If still no branches, show loading
    if (!branches || branches.length === 0) {
      selector.innerHTML = '<option value="">Loading branches...</option>';
      return;
    }
  }

  // CHECK USER PERMISSIONS
  const canViewAllBranches =
    currentUser?.branchPermissions?.viewAllBranches ||
    currentUser?.role === "admin";
  const canSwitchBranch =
    currentUser?.branchPermissions?.canSwitchBranch ||
    currentUser?.role === "admin" ||
    currentUser?.role === "manager";

  // Get user's assigned branches
  const assignedBranches =
    currentUser?.branchPermissions?.assignedBranches || [];

  // Filter branches based on user permissions
  let visibleBranches = branches;
  if (!canViewAllBranches && assignedBranches.length > 0) {
    visibleBranches = branches.filter((b) =>
      assignedBranches.includes(b.id.toString()),
    );
  }

  // HIDE SELECTOR IF USER CAN'T VIEW/ACCESS BRANCHES
  if (!visibleBranches || visibleBranches.length === 0) {
    if (container) container.style.display = "none";
    selector.innerHTML = '<option value="">No Branches Available</option>';
    return;
  }

  // DETERMINE WHICH BRANCH SHOULD BE SELECTED
  let selectedBranchId = null;

  // Priority 1: Current branch from session (already logged in)
  if (currentBranch && visibleBranches.some((b) => b.id === currentBranch.id)) {
    selectedBranchId = currentBranch.id;
  }

  // Priority 2: Last selected branch from localStorage (previous login)
  if (!selectedBranchId) {
    const lastBranchId = localStorage.getItem("lastSelectedBranch");
    if (lastBranchId && visibleBranches.some((b) => b.id == lastBranchId)) {
      selectedBranchId = parseInt(lastBranchId);
    }
  }

  // Priority 3: Default branch
  if (!selectedBranchId) {
    const defaultBranch = visibleBranches.find((b) => b.is_default);
    if (defaultBranch) {
      selectedBranchId = defaultBranch.id;
    }
  }

  // Priority 4: First available branch
  if (!selectedBranchId && visibleBranches.length > 0) {
    selectedBranchId = visibleBranches[0].id;
  }

  // BUILD SELECTOR OPTIONS
  let options = "";

  // Add all visible branches
  visibleBranches.forEach((branch) => {
    const isSelected = branch.id === selectedBranchId;
    const defaultStar = branch.is_default ? " (default)" : "";
    const selected = isSelected ? "selected" : "";
    const disabled = !canSwitchBranch ? "disabled" : "";

    // Use the branch name directly - it should already be the restaurant name from setup
    const displayName = branch.name || "Branch";

    options += `<option value="${branch.id}" ${selected} ${disabled}>${escapeHtml(displayName)}${defaultStar}</option>`;
  });

  selector.innerHTML = options;

  // UPDATE CURRENT BRANCH IF NEEDED
  if (selectedBranchId) {
    const newCurrentBranch = branches.find((b) => b.id === selectedBranchId);
    if (!currentBranch || currentBranch.id !== selectedBranchId) {
      currentBranch = newCurrentBranch;
      localStorage.setItem("lastSelectedBranch", selectedBranchId);
      console.log(`Current branch set to: ${currentBranch?.name}`);
    }
  }

  // SHOW/HIDE CONTAINER
  if (container) {
    container.style.display = "flex";
  }

  console.log(
    `Branch selector updated: ${visibleBranches.length} branches, selected: ${currentBranch?.name}`,
  );
}

// HANDLE BRANCH CHANGE - WITH PERMISSION CHECK AND DATA RELOAD
async function handleBranchChange(branchId) {
  if (!branchId) return;

  // VERIFY USER HAS PERMISSION TO SWITCH
  const canSwitchBranch =
    currentUser?.branchPermissions?.canSwitchBranch ||
    currentUser?.role === "admin" ||
    currentUser?.role === "manager";

  if (!canSwitchBranch) {
    showNotification("You do not have permission to switch branches", "error");
    // Reset selector to previous value
    if (currentBranch) {
      document.getElementById("branch-selector").value = currentBranch.id;
    }
    return;
  }

  const selectedBranch = branches.find((b) => b.id == branchId);
  if (!selectedBranch) return;

  // VERIFY USER HAS ACCESS TO THIS BRANCH
  const canViewAllBranches =
    currentUser?.branchPermissions?.viewAllBranches ||
    currentUser?.role === "admin";
  const assignedBranches =
    currentUser?.branchPermissions?.assignedBranches || [];

  if (!canViewAllBranches && assignedBranches.length > 0) {
    if (!assignedBranches.includes(branchId.toString())) {
      showNotification("You do not have access to this branch", "error");
      if (currentBranch) {
        document.getElementById("branch-selector").value = currentBranch.id;
      }
      return;
    }
  }

  // Don't switch if already on this branch
  if (currentBranch && currentBranch.id == branchId) {
    console.log(`ℹAlready on ${selectedBranch.name} branch`);
    return;
  }

  console.log(
    `Switching to branch: ${selectedBranch.name} (ID: ${branchId})`,
  );
  showNotification(`Switching to ${selectedBranch.name} branch...`, "info");

  // Show loading indicator on branch selector
  const selector = document.getElementById("branch-selector");
  const originalDisabled = selector.disabled;
  selector.disabled = true;

  try {
    // FIXED: Don't send JSON body - the endpoint only needs the URL parameter
    const response = await fetch(`/api/branches/${branchId}/switch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      // IMPORTANT: Don't send body - branch_id is in URL
    });

    // Check if response is OK
    if (!response.ok) {
      // Try to parse error
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {
        // Couldn't parse JSON error
      }
      throw new Error(errorMessage);
    }

    const data = await response.json();

    if (data.success) {
      // Update current branch
      currentBranch = data.branch;

      // Save to localStorage for next login
      localStorage.setItem("lastSelectedBranch", branchId);
      localStorage.setItem("currentBranch", JSON.stringify(currentBranch));

      // Update branches array with new current status
      branches = branches.map((b) => ({
        ...b,
        is_current: b.id == branchId,
      }));

      // Save to localStorage
      saveBranchesToLocal();

      // Update all UI components
      updateBranchSelector();
      renderViewBranchesList();
      updateBranchPermissions();

      console.log(`Switched to branch: ${currentBranch.name}`);
      showNotification(
        `Switched to ${currentBranch.name} branch`,
        "success",
      );

      // CRITICAL: Reload ALL branch-specific data
      await reloadBranchData();

      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name,
          "BRANCH_SWITCH",
          `Switched to branch: ${currentBranch.name}`,
        );
      }
    } else {
      console.error("API error:", data.error);
      showNotification(data.error || "Failed to switch branch", "error");
      // Reset selector to previous value
      if (currentBranch) {
        document.getElementById("branch-selector").value = currentBranch.id;
      }
    }
  } catch (error) {
    console.error("Error switching branch:", error);
    showNotification("Error switching branch: " + error.message, "error");
    if (currentBranch) {
      document.getElementById("branch-selector").value = currentBranch.id;
    }
  } finally {
    selector.disabled = originalDisabled;
  }
}

// Reload all branch-specific data
async function reloadBranchData() {
  console.log(
    "Reloading branch-specific data for branch:",
    currentBranch?.id,
  );
  showNotification(`Loading ${currentBranch?.name} branch data...`, "info");

  // Store current tab before reload
  const currentActiveTab = sessionStorage.getItem("currentTab") || "overview";

  // Also check which nav item is active as fallback
  let activeTabName = currentActiveTab;
  const activeNavItem = document.querySelector(".nav-item.active");
  if (activeNavItem) {
    const onclickAttr = activeNavItem.getAttribute("onclick");
    if (onclickAttr) {
      const match = onclickAttr.match(/'([^']+)'/);
      if (match && match[1]) {
        activeTabName = match[1];
      }
    }
  }

  console.log(`Current active tab before reload: ${activeTabName}`);

  // Don't switch tabs during reload - maintain current position

  try {
    // Show loading indicators on all potential content areas
    const menuGrid = document.getElementById("menu-grid");
    if (menuGrid)
      menuGrid.innerHTML =
        '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Loading menu...</div>';

    const inventoryBody = document.getElementById("inventory-body");
    if (inventoryBody)
      inventoryBody.innerHTML =
        '<tr><td colspan="5" class="loading">Loading inventory...</td></tr>';

    const kitchenOrders = document.getElementById("kitchen-orders");
    if (kitchenOrders)
      kitchenOrders.innerHTML = '<div class="loading">Loading orders...</div>';

    // Reload tables and sections for the new branch FIRST
    await loadSections();
    await loadTables();

    // Reload all data in parallel
    await Promise.all([
      loadMenuItems(),
      loadInventory(),
      refreshCustomers(),
      loadSavedKitchenOrders(),
      updateDashboardMetrics(),
    ]);

    // Update charts and UI
    updateCharts();
    updateLowStockAlerts();
    updateTopItems();

    // Force refresh table overview
    renderTablesOverview();

    // CRITICAL: Restore the active tab after data reload
    // Small delay to ensure DOM is ready
    setTimeout(() => {
      // Validate that the stored tab is still accessible (permissions may have changed)
      let targetTab = activeTabName;

      // Check if user still has permission for this tab
      const permissionMap = {
        inventory: "inventory",
        reports: "reports",
        settings: "settings",
        kitchen: "kitchen",
        pos: "pos",
      };

      if (
        permissionMap[targetTab] &&
        !hasPermission(permissionMap[targetTab])
      ) {
        // User lost permission, switch to overview or pos
        targetTab = currentUser?.role === "cook" ? "kitchen" : "overview";
        console.log(
          `Permission lost for ${activeTabName}, switching to ${targetTab}`,
        );
      }

      // Special case for overview and cooks
      if (targetTab === "overview" && currentUser?.role === "cook") {
        targetTab = "kitchen";
      }

      // Switch to the preserved tab (without event to avoid double-triggering)
      const navItem = Array.from(document.querySelectorAll(".nav-item")).find(
        (item) => {
          const onclick = item.getAttribute("onclick");
          return onclick && onclick.includes(`'${targetTab}'`);
        },
      );

      if (navItem && navItem.style.display !== "none") {
        switchTab(targetTab);
        console.log(`Restored tab: ${targetTab}`);
      } else {
        // Fallback to first available tab
        const firstVisibleNav = Array.from(
          document.querySelectorAll(".nav-item"),
        ).find((item) => item.style.display === "flex");
        if (firstVisibleNav) {
          const fallbackTab = firstVisibleNav
            .getAttribute("onclick")
            ?.match(/'([^']+)'/)?.[1];
          if (fallbackTab) {
            switchTab(fallbackTab);
            console.log(`Fallback to tab: ${fallbackTab}`);
          }
        }
      }
    }, 200);

    // Refresh current cart (clear it since prices/menu might change)
    if (cart.length > 0) {
      if (
        confirm("Branch changed. Your current cart will be cleared. Continue?")
      ) {
        clearCart();
      }
    }

    console.log("Branch data reloaded successfully");
    showNotification(
      `Now viewing ${currentBranch?.name} branch data`,
      "success",
    );
  } catch (error) {
    console.error("Error reloading branch data:", error);
    showNotification(
      "Error loading branch data. Please refresh the page.",
      "error",
    );
  }
}

// UPDATE BRANCH PERMISSIONS IN USER MANAGEMENT
function updateBranchPermissions() {
  console.log("Updating branch permissions in user management");

  // Update new user modal branch select
  const newUserSelect = document.getElementById("new-user-assigned-branches");
  if (newUserSelect) {
    updateBranchSelect(newUserSelect, "new");
  }

  // Update edit user modal branch select
  const editUserSelect = document.getElementById("edit-user-assigned-branches");
  if (editUserSelect) {
    updateBranchSelect(editUserSelect, "edit");
  }
}

// UPDATE INDIVIDUAL BRANCH SELECT
function updateBranchSelect(selectElement, type) {
  if (!selectElement) return;

  if (!branches || branches.length === 0) {
    selectElement.innerHTML = '<option value="">No branches available</option>';
    selectElement.disabled = true;
    return;
  }

  // Save currently selected values
  const selectedValues = Array.from(selectElement.selectedOptions).map(
    (opt) => opt.value,
  );

  // Build new options
  let options = "";
  branches.forEach((branch) => {
    const selected = selectedValues.includes(branch.id.toString())
      ? "selected"
      : "";
    options += `<option value="${branch.id}" ${selected}>${escapeHtml(branch.name)} (${escapeHtml(branch.code)})</option>`;
  });

  selectElement.innerHTML = options;
  selectElement.disabled = false;

  // Update the selected branches display
  if (type) {
    updateSelectedBranchesDisplay(type);
  }

  console.log(`Branch select updated with ${branches.length} options`);
}

// SHOW VIEW BRANCHES MODAL
function showViewBranchesModal() {
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  const clickedAt = performance.now();
  console.log("Opening view branches modal");

  const modal = document.getElementById("view-branches-modal");
  const container = document.getElementById("view-branches-list");
  if (!modal) return;

  // Open the dialog first. It used to wait for /api/branches, so a slow or
  // queued request (the app runs one worker) kept the screen blank for seconds.
  // Cached branches show at once; otherwise show a loading row and fill it when
  // the request returns.
  if (container && (!branches || branches.length === 0)) {
    container.innerHTML = `
      <div class="empty-state" id="view-branches-loading">
        <i class="fas fa-spinner fa-spin"></i>
        <p>Loading branches...</p>
      </div>
    `;
  } else {
    renderViewBranchesList();
  }
  modal.style.display = "flex";
  console.log(
    `⏱View branches modal shown ${Math.round(performance.now() - clickedAt)} ms after the click`,
  );

  loadBranches().then(() => {
    renderViewBranchesList();
    console.log(
      `⏱View branches list filled ${Math.round(performance.now() - clickedAt)} ms after the click`,
    );
  });
}

// CLOSE VIEW BRANCHES MODAL
function closeViewBranchesModal() {
  document.getElementById("view-branches-modal").style.display = "none";
}

// RENDER BRANCHES LIST IN VIEW MODAL

function renderViewBranchesList() {
  const container = document.getElementById("view-branches-list");
  if (!container) {
    console.warn("View branches list container not found");
    return;
  }

  const modal = document.getElementById("view-branches-modal");
  const isModalOpen = modal && modal.style.display === "flex";

  if (!branches || branches.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="fas fa-store"></i>
        <p>No branches found. Click "Add New Branch" to create one.</p>
      </div>
    `;
    return;
  }

  let html = "";
  branches.forEach((branch) => {
    const isCurrent = currentBranch && currentBranch.id === branch.id;
    const defaultBadge = branch.is_default
      ? '<span class="badge-success"><i class="fas fa-star"></i> Default</span>'
      : "";
    const currentBadge = isCurrent
      ? '<span class="badge-info"><i class="fas fa-check-circle"></i> Current</span>'
      : "";
    const currentClass = isCurrent ? "current" : "";

    // Format address properly
    const addressDisplay = branch.address || "<em>No address provided</em>";
    const phoneDisplay = branch.phone ? branch.phone : "<em>No phone</em>";
    const emailDisplay = branch.email ? branch.email : "";
    const managerDisplay = branch.manager
      ? `Manager: ${escapeHtml(branch.manager)}`
      : "";

    // Format created date
    const createdDate = branch.created_at
      ? new Date(branch.created_at).toLocaleDateString("en-GB")
      : "";

    html += `
      <div class="branch-item ${currentClass}" id="branch-item-${branch.id}">
        <div class="branch-info">
          <div class="branch-header">
            <strong class="branch-name">${escapeHtml(branch.name || "Unnamed Branch")}</strong>
            <span class="branch-code">${escapeHtml(branch.code || "NO-CODE")}</span>
            ${defaultBadge}
            ${currentBadge}
          </div>
          <div class="branch-details">
            <div class="detail-row"><i class="fas fa-map-marker-alt"></i> ${escapeHtml(addressDisplay)}</div>
            <div class="detail-row"><i class="fas fa-phone"></i> ${escapeHtml(phoneDisplay)}</div>
            ${emailDisplay ? `<div class="detail-row"><i class="fas fa-envelope"></i> ${escapeHtml(emailDisplay)}</div>` : ""}
            ${managerDisplay ? `<div class="detail-row"><i class="fas fa-user-tie"></i> ${escapeHtml(managerDisplay)}</div>` : ""}
            ${createdDate ? `<div class="detail-row"><i class="fas fa-calendar"></i> Created: ${createdDate}</div>` : ""}
          </div>
        </div>
        <div class="branch-actions">
          ${
            !isCurrent
              ? `
            <button class="btn-sm btn-primary" onclick="switchBranchInView(${branch.id})" title="Switch to this branch">
              <i class="fas fa-code-branch"></i> Switch
            </button>
          `
              : `
            <span class="current-branch-indicator">
              <i class="fas fa-check-circle"></i> Currently Active
            </span>
          `
          }
          ${
            !branch.is_default
              ? `
            <button class="btn-sm btn-success" onclick="setDefaultBranch(${branch.id})" title="Set as Default">
              <i class="fas fa-star"></i>
            </button>
          `
              : ""
          }
          <button class="btn-sm btn-warning" onclick="editBranch(${branch.id})" title="Edit Branch">
            <i class="fas fa-edit"></i>
          </button>
          ${
            !branch.is_default && !isCurrent
              ? `
            <button class="btn-sm btn-danger" onclick="deleteBranch(${branch.id})" title="Delete Branch">
              <i class="fas fa-trash"></i>
            </button>
          `
              : ""
          }
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

// SWITCH BRANCH FROM VIEW MODAL
async function switchBranchInView(branchId) {
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return;

  if (currentBranch && currentBranch.id === branchId) {
    showNotification(`Already on ${branch.name} branch`, "info");
    return;
  }

  console.log(`Switching to branch: ${branch.name} from view modal`);

  // Find and disable the button
  const buttons = document.querySelectorAll(
    `button[onclick="switchBranchInView(${branchId})"]`,
  );
  let switchBtn = null;
  let originalText = "";

  if (buttons.length > 0) {
    switchBtn = buttons[0];
    originalText = switchBtn.innerHTML;
    switchBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Switching...';
    switchBtn.disabled = true;
  }

  try {
    // FIXED: Don't send JSON body
    const response = await fetch(`/api/branches/${branchId}/switch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      // IMPORTANT: Don't send body
    });

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {}
      throw new Error(errorMessage);
    }

    const data = await response.json();

    if (data.success) {
      // Update current branch
      currentBranch = data.branch;

      // Update all branches list with new current status
      branches = branches.map((b) => ({
        ...b,
        is_current: b.id === branchId,
      }));

      // Save to localStorage
      saveBranchesToLocal();

      // IMMEDIATELY UPDATE ALL UI COMPONENTS
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();

      console.log(`Switched to branch: ${branch.name}`);
      showNotification(`Switched to ${branch.name} branch`, "success");

      // Reload branch-specific data
      await reloadBranchData();

      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name,
          "BRANCH_SWITCH",
          `Switched to branch: ${branch.name}`,
        );
      }
    } else {
      showNotification(data.error || "Failed to switch branch", "error");
    }
  } catch (error) {
    console.error("Error switching branch:", error);

    // OFFLINE FALLBACK - still switch locally
    currentBranch = branch;
    branches = branches.map((b) => ({
      ...b,
      is_current: b.id === branchId,
    }));

    saveBranchesToLocal();

    renderViewBranchesList();
    updateBranchSelector();
    updateBranchPermissions();

    showNotification(
      `Switched to ${branch.name} branch (offline mode)`,
      "warning",
    );

    if (typeof addAuditLog === "function") {
      addAuditLog(
        currentUser?.name,
        "BRANCH_SWITCH",
        `Switched to branch: ${branch.name} (offline mode)`,
      );
    }
  } finally {
    // Restore button
    if (switchBtn) {
      switchBtn.innerHTML = originalText;
      switchBtn.disabled = false;
    }
  }
}

// SHOW ADD BRANCH MODAL
function showAddBranchModal() {
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  console.log("Opening add branch modal");

  // Clear form
  document.getElementById("branch-name").value = "";
  document.getElementById("branch-code").value = "";
  document.getElementById("branch-address").value = "";
  document.getElementById("branch-phone").value = "";
  document.getElementById("branch-email").value = "";
  document.getElementById("branch-manager").value = "";
  document.getElementById("branch-is-default").checked = false;

  document.getElementById("add-branch-modal").style.display = "flex";
}

// CLOSE ADD BRANCH MODAL
function closeAddBranchModal() {
  document.getElementById("add-branch-modal").style.display = "none";
}

// SHOW ADD BRANCH FROM VIEW MODAL
function showAddBranchFromViewModal() {
  showAddBranchModal();
  const addBranchModal = document.getElementById("add-branch-modal");
  if (addBranchModal) {
    bringModalToFront(addBranchModal);
  }
}

// SAVE NEW BRANCH
async function saveNewBranch() {
  const name = document.getElementById("branch-name").value.trim();
  const code = document
    .getElementById("branch-code")
    .value.trim()
    .toUpperCase();
  const address = document.getElementById("branch-address").value.trim();
  const phone = document.getElementById("branch-phone").value.trim();
  const email = document.getElementById("branch-email").value.trim();
  const manager = document.getElementById("branch-manager").value.trim();
  const isDefault = document.getElementById("branch-is-default").checked;

  if (!name) {
    showNotification("Branch name is required", "error");
    return;
  }

  if (!code) {
    showNotification("Branch code is required", "error");
    return;
  }

  console.log(`Creating new branch: ${name} (${code})`);

  const branchData = {
    name,
    code,
    address,
    phone,
    email,
    manager,
    is_default: isDefault,
  };

  // Show loading on button
  const saveBtn = document.querySelector("#add-branch-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/branches", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify(branchData),
    });

    const data = await response.json();

    if (data.success) {
      // Reload all branches
      await loadBranches();

      closeAddBranchModal();

      // UI already updated by loadBranches()
      console.log(`Branch added successfully: ${name}`);
      showNotification("Branch added successfully", "success");

      if (typeof addAuditLog === "function") {
        addAuditLog(currentUser?.name, "CREATE", `Added branch: ${name}`);
      }
    } else {
      showNotification(data.error || "Failed to add branch", "error");
    }
  } catch (error) {
    console.error("Error adding branch:", error);

    // OFFLINE FALLBACK
    const newBranch = {
      id: Date.now(),
      ...branchData,
      is_current: false,
      created_at: new Date().toISOString(),
    };

    if (isDefault) {
      branches.forEach((b) => (b.is_default = false));
    }

    branches.push(newBranch);
    saveBranchesToLocal();

    // If this is the first branch, set it as current
    if (branches.length === 1) {
      currentBranch = newBranch;
      newBranch.is_current = true;
    }

    closeAddBranchModal();

    // IMMEDIATELY UPDATE ALL UI COMPONENTS
    updateBranchSelector();
    renderViewBranchesList();
    updateBranchPermissions();

    showNotification("Branch added successfully (offline mode)", "success");

    if (typeof addAuditLog === "function") {
      addAuditLog(
        currentUser?.name,
        "CREATE",
        `Added branch: ${name} (offline mode)`,
      );
    }
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// REFRESH VIEW BRANCHES
function refreshViewBranches() {
  console.log("Refreshing branches view");
  loadBranches().then(() => {
    showNotification("Branches refreshed", "success");
  });
}

// SET DEFAULT BRANCH
async function setDefaultBranch(branchId) {
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return;

  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  console.log(`Setting default branch: ${branch.name}`);

  try {
    const response = await fetch(`/api/branches/${branchId}/set-default`, {
      method: "POST",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      await loadBranches(); // This will update all UI

      showNotification(`${branch.name} set as default branch`, "success");

      if (typeof addAuditLog === "function") {
        addAuditLog(
          currentUser?.name,
          "UPDATE",
          `Set default branch: ${branch.name}`,
        );
      }
    } else {
      showNotification(data.error || "Failed to set default branch", "error");
    }
  } catch (error) {
    console.error("Error setting default branch:", error);

    // OFFLINE FALLBACK
    branches.forEach((b) => {
      b.is_default = b.id === branchId;
    });
    saveBranchesToLocal();

    // IMMEDIATELY UPDATE ALL UI COMPONENTS
    updateBranchSelector();
    renderViewBranchesList();

    showNotification(
      `${branch.name} set as default branch (offline mode)`,
      "success",
    );

    if (typeof addAuditLog === "function") {
      addAuditLog(
        currentUser?.name,
        "UPDATE",
        `Set default branch: ${branch.name} (offline mode)`,
      );
    }
  }
}

// INITIALIZE BRANCHES ON LOGIN
async function initBranches() {
  console.log("Initializing branches...");
  await loadBranches();

  if (!branches || branches.length === 0) {
    console.log("No branches found, creating default branch...");

    // Get restaurant info to create default branch
    let restaurantName = "Main Branch";
    let restaurantAddress = "";
    let restaurantPhone = "";
    let restaurantEmail = "";

    try {
      const restaurantInfo = await getRestaurantInfo();
      if (restaurantInfo && restaurantInfo.name) {
        restaurantName = restaurantInfo.name;
        restaurantAddress = restaurantInfo.address || "";
        restaurantPhone = restaurantInfo.phone || "";
      }
    } catch (e) {
      console.log("Could not load restaurant info, using defaults");
    }

    // Create default branch
    const defaultBranch = {
      name: restaurantName,
      code: "MAIN-001",
      address: restaurantAddress,
      phone: restaurantPhone,
      email: restaurantEmail || "",
      manager: currentUser?.name || "Admin",
      is_default: true,
      is_current: true,
      created_at: new Date().toISOString(),
    };

    try {
      // Try to save to API first
      const response = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(defaultBranch),
      });

      const data = await response.json();

      if (data.success) {
        defaultBranch.id = data.id;
        branches = [defaultBranch];
        currentBranch = defaultBranch;
        localStorage.setItem("branches", JSON.stringify(branches));
        localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
        localStorage.setItem("lastSelectedBranch", defaultBranch.id);
        console.log(`Default branch created: ${defaultBranch.name}`);
      } else {
        throw new Error(data.error || "API failed");
      }
    } catch (error) {
      console.error(
        "API branch creation failed, using localStorage fallback:",
        error,
      );
      // Fallback to localStorage only
      defaultBranch.id = Date.now();
      branches = [defaultBranch];
      currentBranch = defaultBranch;
      localStorage.setItem("branches", JSON.stringify(branches));
      localStorage.setItem("currentBranch", JSON.stringify(currentBranch));
      localStorage.setItem("lastSelectedBranch", defaultBranch.id);
      console.log(
        `Default branch created in localStorage: ${defaultBranch.name}`,
      );
    }

    // Update UI
    updateBranchSelector();
    renderViewBranchesList();

    console.log("Branch initialization complete with default branch");
    return;
  }

  console.log(`Found ${branches.length} existing branches`);

  const branchIdFromSession = currentBranch?.id;
  const lastBranchId = localStorage.getItem("lastSelectedBranch");

  let targetBranch = null;

  // Priority 1: Branch from session (backend sets this on login)
  if (branchIdFromSession) {
    targetBranch = branches.find((b) => b.id == branchIdFromSession);
    if (targetBranch) {
      console.log(`Restoring branch from session: ${targetBranch.name}`);
    }
  }

  // Priority 2: Last selected branch from localStorage
  if (!targetBranch && lastBranchId) {
    targetBranch = branches.find((b) => b.id == lastBranchId);
    if (targetBranch) {
      console.log(`Restoring last selected branch: ${targetBranch.name}`);
    }
  }

  // Priority 3: Default branch
  if (!targetBranch) {
    targetBranch = branches.find((b) => b.is_default);
    if (targetBranch) {
      console.log(`Using default branch: ${targetBranch.name}`);
    }
  }

  // Priority 4: First branch
  if (!targetBranch && branches.length > 0) {
    targetBranch = branches[0];
    console.log(`Using first available branch: ${targetBranch.name}`);
  }

  if (targetBranch) {
    currentBranch = targetBranch;
    localStorage.setItem("lastSelectedBranch", targetBranch.id);
    localStorage.setItem("currentBranch", JSON.stringify(currentBranch));

    // Update UI
    updateBranchSelector();
    renderViewBranchesList();

    // Reload branch-specific data
    await reloadBranchData();
  }

  console.log(
    "Branch initialization complete. Current branch:",
    currentBranch?.name,
  );
}

// Edit branch function
function editBranch(branchId) {
  console.log("Editing branch:", branchId);

  // Check permission
  if (!hasPermission("settings") && currentUser?.role !== "admin") {
    showNotification("Access denied", "error");
    return;
  }

  const branch = branches.find((b) => b.id === branchId);
  if (!branch) {
    showNotification("Branch not found", "error");
    return;
  }

  console.log("Branch data:", branch);

  // Get form elements
  const idField = document.getElementById("edit-branch-id");
  const nameField = document.getElementById("edit-branch-name");
  const codeField = document.getElementById("edit-branch-code");
  const addressField = document.getElementById("edit-branch-address");
  const phoneField = document.getElementById("edit-branch-phone");
  const emailField = document.getElementById("edit-branch-email");
  const managerField = document.getElementById("edit-branch-manager");
  const defaultField = document.getElementById("edit-branch-is-default");

  // Verify all elements exist
  if (
    !idField ||
    !nameField ||
    !codeField ||
    !addressField ||
    !phoneField ||
    !emailField ||
    !managerField ||
    !defaultField
  ) {
    console.error("Edit branch modal elements not found in DOM");
    showNotification("Edit form not ready. Please refresh the page.", "error");
    return;
  }

  // Populate form
  idField.value = branch.id;
  nameField.value = branch.name || "";
  codeField.value = branch.code || "";
  addressField.value = branch.address || "";
  phoneField.value = branch.phone || "";
  emailField.value = branch.email || "";
  managerField.value = branch.manager || "";
  defaultField.checked = branch.is_default || false;

  // IMPORTANT: Don't close the view branches modal, just open edit modal on top
  document.getElementById("edit-branch-modal").style.display = "flex";
}

// Close edit branch modal
function closeEditBranchModal() {
  const modal = document.getElementById("edit-branch-modal");
  if (modal) {
    modal.style.display = "none";
  }
  // Clear form fields
  const idField = document.getElementById("edit-branch-id");
  const nameField = document.getElementById("edit-branch-name");
  const codeField = document.getElementById("edit-branch-code");
  const addressField = document.getElementById("edit-branch-address");
  const phoneField = document.getElementById("edit-branch-phone");
  const emailField = document.getElementById("edit-branch-email");
  const managerField = document.getElementById("edit-branch-manager");
  const defaultField = document.getElementById("edit-branch-is-default");

  if (idField) idField.value = "";
  if (nameField) nameField.value = "";
  if (codeField) codeField.value = "";
  if (addressField) addressField.value = "";
  if (phoneField) phoneField.value = "";
  if (emailField) emailField.value = "";
  if (managerField) managerField.value = "";
  if (defaultField) defaultField.checked = false;
}

// Save edited branch
async function saveEditBranch() {
  const branchId = document.getElementById("edit-branch-id").value;
  const name = document.getElementById("edit-branch-name").value.trim();
  const code = document
    .getElementById("edit-branch-code")
    .value.trim()
    .toUpperCase();
  const address = document.getElementById("edit-branch-address").value.trim();
  const phone = document.getElementById("edit-branch-phone").value.trim();
  const email = document.getElementById("edit-branch-email").value.trim();
  const manager = document.getElementById("edit-branch-manager").value.trim();
  const isDefault = document.getElementById("edit-branch-is-default").checked;

  // Validate inputs
  if (!name) {
    showNotification("Branch name is required", "error");
    return;
  }

  if (!code) {
    showNotification("Branch code is required", "error");
    return;
  }

  // Validate code format (alphanumeric, uppercase, with optional hyphen)
  const codeRegex = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
  if (!codeRegex.test(code)) {
    showNotification(
      "Branch code must contain only uppercase letters, numbers, and hyphens",
      "error",
    );
    return;
  }

  // Validate phone if provided
  if (phone && !/^[0-9+\-\s()]+$/.test(phone)) {
    showNotification("Please enter a valid phone number", "error");
    return;
  }

  // Validate email if provided
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showNotification("Please enter a valid email address", "error");
    return;
  }

  // Show loading state
  const saveBtn = document.querySelector("#edit-branch-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch(`/api/branches/${branchId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: name,
        code: code,
        address: address,
        phone: phone,
        email: email,
        manager: manager,
        is_default: isDefault,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("Response error:", text);
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();

    if (data.success) {
      await loadBranches();
      closeEditBranchModal();
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();
      showNotification("Branch updated successfully", "success");
    } else {
      showNotification(data.error || "Failed to update branch", "error");
    }
  } catch (error) {
    console.error("Error updating branch:", error);
    showNotification("Error updating branch. Please try again.", "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Delete branch function
async function deleteBranch(branchId) {
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return;

  if (
    !confirm(
      `Are you sure you want to delete "${branch.name}"? This action cannot be undone.`,
    )
  ) {
    return;
  }

  // Don't allow deleting the only branch
  if (branches.length <= 1) {
    showNotification("Cannot delete the only branch", "error");
    return;
  }

  // Check if it's the current branch
  if (currentBranch && currentBranch.id === branchId) {
    showNotification(
      "Cannot delete the current active branch. Switch to another branch first.",
      "error",
    );
    return;
  }

  try {
    const response = await fetch(`/api/branches/${branchId}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      await loadBranches();
      renderViewBranchesList();
      updateBranchSelector();
      updateBranchPermissions();
      showNotification(
        `Branch "${branch.name}" deleted successfully`,
        "success",
      );
    } else {
      showNotification(data.error || "Failed to delete branch", "error");
    }
  } catch (error) {
    console.error("Error deleting branch:", error);
    showNotification("Error deleting branch", "error");
  }
}

// =============================================
// RECIPE INGREDIENT MANAGEMENT
// =============================================

// Temporary storage for ingredients being added to new menu item
let tempNewItemIngredients = [];

// Temporary storage for ingredients being added to new menu item
window.tempNewItemIngredients = [];

// Load ingredients for menu item selection
async function loadAvailableIngredients() {
  try {
    const response = await fetch("/api/inventory/available-for-recipe", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success) {
      const select = document.getElementById("new-item-ingredient-select");
      if (select) {
        let options = '<option value="">-- Select ingredient --</option>';
        data.items.forEach((item) => {
          options += `<option value="${item.id}" data-unit="${item.unit}" data-name="${item.name}">${escapeHtml(item.name)} (${item.stock} ${item.unit} available)</option>`;
        });
        select.innerHTML = options;
      }
    }
  } catch (error) {
    console.error("Error loading ingredients:", error);
  }
}

// Update unit field when ingredient is selected
document.addEventListener("DOMContentLoaded", function () {
  const ingredientSelect = document.getElementById(
    "new-item-ingredient-select",
  );
  if (ingredientSelect) {
    ingredientSelect.addEventListener("change", function () {
      const selected = this.options[this.selectedIndex];
      const unit = selected.getAttribute("data-unit") || "";
      document.getElementById("new-item-ingredient-unit").value = unit;
    });
  }
});

// Add ingredient to new menu item (temporary)
function addIngredientToNewItem() {
  const select = document.getElementById("new-item-ingredient-select");
  const qtyInput = document.getElementById("new-item-ingredient-qty");
  const unitInput = document.getElementById("new-item-ingredient-unit");

  const ingredientId = select.value;
  const ingredientName =
    select.options[select.selectedIndex]?.getAttribute("data-name") || "";
  const quantity = parseFloat(qtyInput.value);
  const unit = unitInput.value;

  if (!ingredientId) {
    showNotification("Please select an ingredient", "warning");
    return;
  }

  if (!quantity || quantity <= 0) {
    showNotification("Please enter a valid quantity", "warning");
    return;
  }

  // Initialize tempNewItemIngredients if not exists
  if (!window.tempNewItemIngredients) {
    window.tempNewItemIngredients = [];
  }

  // Check if already added
  if (
    window.tempNewItemIngredients.find(
      (i) => i.inventory_item_id == ingredientId,
    )
  ) {
    showNotification("This ingredient is already added", "warning");
    return;
  }

  window.tempNewItemIngredients.push({
    inventory_item_id: parseInt(ingredientId),
    inventory_name: ingredientName,
    quantity: quantity,
    unit: unit,
  });

  // Clear inputs
  select.value = "";
  qtyInput.value = "";
  unitInput.value = "";

  // Refresh display
  renderTempIngredients();

  // Hide empty message
  const emptyMsg = document.querySelector(
    "#new-item-ingredients-list .empty-ingredients",
  );
  if (emptyMsg) emptyMsg.style.display = "none";
}

// Render temporary ingredients list
function renderTempIngredients() {
  const container = document.getElementById("new-item-ingredients-list");
  if (!container) return;

  if (
    !window.tempNewItemIngredients ||
    window.tempNewItemIngredients.length === 0
  ) {
    container.innerHTML =
      '<div class="empty-ingredients empty-state empty-state--compact">No ingredients added yet. Click "Add Ingredient" below.</div>';
    return;
  }

  let html = '<div style="display: flex; flex-direction: column; gap: 5px;">';
  window.tempNewItemIngredients.forEach((ing, index) => {
    html += `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px; background: var(--color-surface); border-radius: 4px; border: 1px solid var(--color-border);">
                <span><strong>${escapeHtml(ing.inventory_name)}</strong> - ${ing.quantity} ${ing.unit}</span>
                <button type="button" class="btn-sm btn-danger" onclick="removeTempIngredient(${index})" style="padding: 2px 8px;">
                    <i class="fas fa-times"></i>
                </button>
            </div>
        `;
  });
  html += "</div>";
  container.innerHTML = html;
}

// Remove temporary ingredient
function removeTempIngredient(index) {
  if (window.tempNewItemIngredients) {
    window.tempNewItemIngredients.splice(index, 1);
    renderTempIngredients();
  }
}

// Add menu item with recipe
async function addMenuItemWithRecipe() {
  const name = document.getElementById("new-menu-name").value.trim();
  const price = parseFloat(document.getElementById("new-menu-price").value);
  const category = document.getElementById("new-menu-category").value;

  if (!name) {
    showNotification("Please enter item name", "error");
    return;
  }

  // Sizes are optional. With sizes the item price comes from the lowest size,
  // so the price field above may stay empty.
  const variantRows = typeof readNewItemVariants === "function" ? readNewItemVariants() : [];
  if (variantRows.length > 0) {
    const variantError = validateVariantRows(variantRows);
    if (variantError) {
      showNotification(variantError, "error");
      return;
    }
  }

  let finalPrice = price;
  if (variantRows.length > 0) {
    if (isNaN(finalPrice) || finalPrice <= 0) {
      finalPrice = lowestVariantPrice();
      if (finalPrice === null) {
        showNotification("Please enter a price for at least one size", "error");
        return;
      }
    }
  } else if (isNaN(finalPrice) || finalPrice <= 0) {
    showNotification("Please enter a valid price", "error");
    return;
  }

  // Combo parts are optional. A combo is sold at one price, and its sizes may
  // change the price only, so a part forces the size multiplier to stay 1.
  const componentRows = typeof readNewItemComponents === "function" ? readNewItemComponents() : [];
  if (componentRows.length > 0) {
    const componentError = validateComponentRows(componentRows);
    if (componentError) {
      showNotification(componentError, "error");
      return;
    }
    const badMultiplier = variantRows.some((row) => {
      const multiplier = row.multiplier === "" ? 1 : Number(row.multiplier);
      return multiplier !== 1;
    });
    if (badMultiplier) {
      showNotification(__("comboSizeMultiplier"), "error");
      return;
    }
  }

  const stationSelect = document.getElementById("new-menu-station");
  const stationId = stationSelect && stationSelect.value ? parseInt(stationSelect.value, 10) : null;

  const addBtn = document.querySelector("#menu-management-modal .btn-primary");
  const originalText = addBtn.innerHTML;
  addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  addBtn.disabled = true;

  try {
    const payload = { name, price: finalPrice, category };
    if (stationId) payload.station_ids = [stationId];
    if (variantRows.length > 0) {
      payload.variants = variantRows.map((row) => ({
        name: row.name,
        price: Number(row.price),
        recipe_multiplier: componentRows.length > 0
          ? 1
          : row.multiplier === "" ? 1 : Number(row.multiplier),
        is_active: row.is_active,
      }));
    }
    if (componentRows.length > 0) {
      payload.components = componentRows.map((row) => ({
        component_item_id: Number(row.component_item_id),
        quantity: Number(row.quantity),
      }));
    }

    const response = await fetch("/api/menu-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || "Failed to create menu item");
    }

    const menuItemId = data.id;

    // Add ingredients if any
    if (
      window.tempNewItemIngredients &&
      window.tempNewItemIngredients.length > 0
    ) {
      for (const ing of window.tempNewItemIngredients) {
        try {
          await fetch(`/api/menu-items/${menuItemId}/ingredients`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              inventory_item_id: ing.inventory_item_id,
              quantity: ing.quantity,
              unit: ing.unit,
            }),
          });
        } catch (ingError) {
          console.warn(
            `Error adding ingredient ${ing.inventory_name}:`,
            ingError,
          );
        }
      }
    }

    // Clear form
    document.getElementById("new-menu-name").value = "";
    document.getElementById("new-menu-price").value = "";
    document.getElementById("new-menu-category").value = "Mains";
    if (typeof clearNewItemVariants === "function") clearNewItemVariants();
    if (typeof clearNewItemComponents === "function") clearNewItemComponents();
    window.tempNewItemIngredients = [];
    renderTempIngredients();
    if (typeof populateNewMenuItemStationSelect === "function") {
      populateNewMenuItemStationSelect();
    }

    // Refresh menu
    await loadMenuItems();
    renderMenu();

    // Update modal display
    if (
      document.getElementById("menu-management-modal").style.display === "flex"
    ) {
      await loadMenuItemsForDisplay();
    }

    showNotification(`Menu item "${name}" added successfully!`, "success");
  } catch (error) {
    console.error("Error adding menu item:", error);
    showNotification(error.message || "Failed to add menu item", "error");
  } finally {
    addBtn.innerHTML = originalText;
    addBtn.disabled = false;
  }
}

// Start Quick Add with empty fields and open it through the shared modal
// manager, so it stacks above the modal it was launched from instead of
// replacing it.
function openQuickAddIngredientModal() {
  document.getElementById("quick-ingredient-name").value = "";
  document.getElementById("quick-ingredient-unit").value = "kg";
  document.getElementById("quick-ingredient-cost").value = "";
  document.getElementById("quick-ingredient-stock").value = "0";
  document.getElementById("quick-ingredient-reorder").value = "10";

  const modal = document.getElementById("quick-add-ingredient-modal");
  if (!modal) return;
  if (typeof ModalManager !== "undefined") {
    ModalManager.open("quick-add-ingredient-modal");
  } else {
    modal.style.display = "flex";
  }
}

// Show quick add ingredient modal
function showQuickAddIngredientModal() {
  openQuickAddIngredientModal();
}

function closeQuickAddIngredientModal() {
  const modal = document.getElementById("quick-add-ingredient-modal");
  if (!modal) return;
  // Closing through the manager hands the top back to the parent modal.
  if (
    typeof ModalManager !== "undefined" &&
    ModalManager.isOpen("quick-add-ingredient-modal")
  ) {
    ModalManager.close("quick-add-ingredient-modal");
    return;
  }
  modal.style.display = "none";
}

// Save quick ingredient
async function saveQuickIngredient() {
  const name = document.getElementById("quick-ingredient-name").value.trim();
  const unit = document.getElementById("quick-ingredient-unit").value;
  const cost = parseFloat(
    document.getElementById("quick-ingredient-cost").value,
  );
  const stock =
    parseFloat(document.getElementById("quick-ingredient-stock").value) || 0;
  const reorder =
    parseInt(document.getElementById("quick-ingredient-reorder").value) || 10;

  if (!name) {
    showNotification("Please enter ingredient name", "error");
    return;
  }

  if (isNaN(cost) || cost <= 0) {
    showNotification("Please enter a valid cost", "error");
    return;
  }

  const saveBtn = document.querySelector(
    "#quick-add-ingredient-modal .btn-primary",
  );
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, unit, reorder, cost, stock }),
    });

    const data = await response.json();

    if (data.success) {
      closeQuickAddIngredientModal();

      // Refresh inventory and dropdowns
      await loadInventory();
      await loadAvailableIngredients();
      await loadIngredientsForRecipeDropdown();

      showNotification(`Ingredient "${name}" added!`, "success");
    } else {
      throw new Error(data.error || "Failed to save ingredient");
    }
  } catch (error) {
    console.error("Error saving ingredient:", error);
    showNotification(error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Manage recipe for existing menu item
window.manageRecipe = async function (menuItemId, itemName) {
  console.log("Opening recipe management for:", itemName, "ID:", menuItemId);

  if (!menuItemId) {
    showNotification("Invalid menu item", "error");
    return;
  }

  // Store the current menu item ID globally
  window.currentEditingRecipeItemId = menuItemId;

  // Remove existing modal if present
  const existingModal = document.getElementById("recipe-management-modal");
  if (existingModal) {
    if (ModalManager.isOpen("recipe-management-modal")) {
      ModalManager.close("recipe-management-modal");
    }
    existingModal.remove();
  }

  // Create modal dynamically
  const modal = document.createElement("div");
  modal.id = "recipe-management-modal";
  modal.className = "modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");

  modal.innerHTML = `
    <div class="modal-content" style="max-width: 650px;">
      <div class="modal-header modal-header-brown">
        <h3><i class="fas fa-list-ul"></i> Manage Recipe: <span id="recipe-item-name-display">${escapeHtml(itemName)}</span></h3>
        <button class="close" onclick="window.closeRecipeManagementModal()">&times;</button>
      </div>
      <div class="modal-body">
        <div style="font-size: 14px; color: var(--color-muted); margin-bottom: 15px;">
          <i class="fas fa-tag"></i> Item ID: ${menuItemId}
        </div>
        
        <h4 style="margin-bottom: 10px;"><i class="fas fa-utensils"></i> Current Ingredients</h4>
        <div id="current-recipe-ingredients" style="margin-bottom: 20px; max-height: 300px; overflow-y: auto; border: 1px solid var(--color-border); border-radius: 8px; padding: 10px; background: var(--color-surface-subtle);">
          <div style="text-align: center; padding: 20px; color: var(--color-muted);">
            <i class="fas fa-spinner fa-spin"></i> Loading ingredients...
          </div>
        </div>
        
        <div style="border-top: 1px solid var(--color-border); margin: 15px 0;"></div>
        
        <h4 style="margin-bottom: 10px;"><i class="fas fa-plus-circle"></i> Add Ingredient</h4>
        <div style="display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap;">
          <div style="flex: 2; min-width: 180px;">
            <label style="font-size: 12px; display: block; margin-bottom: 5px;">Ingredient</label>
            <select id="recipe-ingredient-select" class="form-control" style="font-size: 13px;">
              <option value="">-- Select ingredient --</option>
            </select>
          </div>
          <div style="flex: 1; min-width: 100px;">
            <label style="font-size: 12px; display: block; margin-bottom: 5px;">Quantity</label>
            <input type="number" id="recipe-ingredient-qty" class="form-control" step="0.01" min="0.01" placeholder="0.00" style="font-size: 13px;">
          </div>
          <div style="flex: 0.8; min-width: 80px;">
            <label style="font-size: 12px; display: block; margin-bottom: 5px;">Unit</label>
            <input type="text" id="recipe-ingredient-unit" class="form-control" placeholder="Unit" readonly style="font-size: 13px;">
          </div>
          <div>
            <button class="btn btn-primary" onclick="window.addIngredientToRecipe()" style="padding: 8px 16px; white-space: nowrap;">
              <i class="fas fa-plus"></i> Add
            </button>
          </div>
        </div>
        
        <div style="margin-top: 10px;">
          <button class="btn-sm btn-secondary" onclick="window.showQuickAddIngredientModalForRecipe()">
            <i class="fas fa-box"></i> Quick Add New Ingredient
          </button>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="window.closeRecipeManagementModal()">
          <i class="fas fa-times"></i> Close
        </button>
        <button class="btn btn-success" onclick="window.refreshRecipeIngredients()">
          <i class="fas fa-sync-alt"></i> Refresh
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Open through the modal manager so it stacks above the Menu Management
  // modal it was launched from and receives focus.
  ModalManager.open("recipe-management-modal");

  // Add event listener to close when clicking backdrop
  modal.addEventListener("click", function (e) {
    if (e.target === modal) {
      window.closeRecipeManagementModal();
    }
  });

  // Load current ingredients
  await window.loadRecipeIngredients(menuItemId);

  // Load available ingredients for dropdown
  await window.loadIngredientsForRecipeDropdown();

  // Set up change event for ingredient select
  setTimeout(() => {
    const ingredientSelect = document.getElementById(
      "recipe-ingredient-select",
    );
    if (ingredientSelect) {
      ingredientSelect.addEventListener("change", function () {
        const selected = this.options[this.selectedIndex];
        const unit = selected.getAttribute("data-unit") || "";
        const unitInput = document.getElementById("recipe-ingredient-unit");
        if (unitInput) {
          unitInput.value = unit;
        }
      });
    }
  }, 300);
};

// Close recipe management modal
window.closeRecipeManagementModal = function () {
  if (ModalManager.isOpen("recipe-management-modal")) {
    ModalManager.close("recipe-management-modal");
  }
  const modal = document.getElementById("recipe-management-modal");
  if (modal) {
    modal.style.display = "none";
    modal.remove();
  }
  window.currentEditingRecipeItemId = null;
};

// Quick add ingredient for recipe modal
window.showQuickAddIngredientModalForRecipe = function () {
  // The recipe modal stays open: Quick Add is its child in the modal stack, so
  // closing Quick Add goes back to the same recipe modal, not a rebuilt one.
  const menuItemId = window.currentEditingRecipeItemId;

  openQuickAddIngredientModal();

  window.afterQuickAddCallback = async function () {
    if (!menuItemId) return;
    // Refresh the list behind Quick Add. The dropdown was reloaded and the new
    // ingredient selected by saveQuickIngredient already.
    if (typeof window.loadRecipeIngredients === "function") {
      await window.loadRecipeIngredients(menuItemId);
    }
  };
};

// Override saveQuickIngredient to call callback
const originalSaveQuickIngredientGlobal = window.saveQuickIngredient;
window.saveQuickIngredient = async function () {
  const name = document.getElementById("quick-ingredient-name").value.trim();
  const unit = document.getElementById("quick-ingredient-unit").value;
  const cost = parseFloat(
    document.getElementById("quick-ingredient-cost").value,
  );
  const stock =
    parseFloat(document.getElementById("quick-ingredient-stock").value) || 0;
  const reorder =
    parseInt(document.getElementById("quick-ingredient-reorder").value) || 10;

  if (!name) {
    showNotification("Please enter ingredient name", "error");
    return;
  }

  if (isNaN(cost) || cost <= 0) {
    showNotification("Please enter a valid cost", "error");
    return;
  }

  const saveBtn = document.querySelector(
    "#quick-add-ingredient-modal .btn-primary",
  );
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name, unit, reorder, cost, stock }),
    });

    const data = await response.json();

    if (data.success) {
      window.closeQuickAddIngredientModal();

      await loadInventory();

      if (window.currentEditingRecipeItemId) {
        await window.loadIngredientsForRecipeDropdown();
      }

      setTimeout(() => {
        const select = document.getElementById("recipe-ingredient-select");
        if (select) {
          const options = Array.from(select.options);
          const newOption = options.find((opt) => opt.text.includes(name));
          if (newOption) {
            newOption.selected = true;
            const event = new Event("change");
            select.dispatchEvent(event);
          }
        }
      }, 500);

      showNotification(`Ingredient "${name}" added!`, "success");

      if (window.afterQuickAddCallback) {
        window.afterQuickAddCallback();
        window.afterQuickAddCallback = null;
      }
    } else {
      throw new Error(data.error || "Failed to save ingredient");
    }
  } catch (error) {
    console.error("Error saving ingredient:", error);
    showNotification(error.message, "error");
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
};

// Load recipe ingredients for display
window.loadRecipeIngredients = async function (menuItemId) {
  try {
    const response = await fetch(`/api/menu-items/${menuItemId}/ingredients`, {
      credentials: "include",
    });
    const data = await response.json();

    const container = document.getElementById("current-recipe-ingredients");
    if (!container) {
      console.warn("Current recipe ingredients container not found");
      return;
    }

    if (!data.ingredients || data.ingredients.length === 0) {
      container.innerHTML = `
        <div class="empty-state empty-state--compact">
          <i class="fas fa-info-circle" style="font-size: 24px; margin-bottom: 10px; display: block;"></i>
          No ingredients added yet. Add ingredients below.
        </div>
      `;
      return;
    }

    let html =
      '<div style="display: flex; flex-direction: column; gap: 10px;">';
    for (const ing of data.ingredients) {
      const lowStockWarning =
        ing.current_stock < ing.quantity
          ? '<span style="background: var(--color-danger-soft); color: var(--color-danger); padding: 2px 8px; border-radius: 12px; font-size: 11px; margin-left: 10px;"><i class="fas fa-exclamation-triangle"></i> Low Stock!</span>'
          : "";

      html += `
        <div data-recipe-ingredient-row="${ing.id}" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 12px; background: var(--color-surface); border-radius: 8px; border-left: 4px solid var(--color-success); box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
          <div>
            <strong style="font-size: 14px;">${escapeHtml(ing.inventory_name)}</strong>
            <span style="color: var(--color-text-strong); margin-left: 10px; background: var(--color-border); padding: 2px 8px; border-radius: 12px;">${ing.quantity} ${escapeHtml(ing.unit)}</span>
            ${lowStockWarning}
            <div style="font-size: 11px; color: var(--color-muted); margin-top: 4px;">
              <i class="fas fa-boxes"></i> Current stock: ${ing.current_stock || 0} ${escapeHtml(ing.inventory_unit || "")}
              ${ing.cost ? ` | <i class="fas fa-money-bill-wave"></i> Cost: ${formatPrice(ing.cost)}/${escapeHtml(ing.inventory_unit || "")}` : ""}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
            <input type="number" id="recipe-qty-input-${ing.id}" class="form-control recipe-qty-input" data-recipe-ingredient-id="${ing.id}" value="${ing.quantity}" step="0.01" min="0.01" aria-label="Quantity for ${escapeHtml(ing.inventory_name)}" style="width: 90px; font-size: 13px; padding: 4px 6px;">
            <span style="color: var(--color-text-strong); font-size: 13px;">${escapeHtml(ing.unit)}</span>
            <button class="btn-sm btn-success recipe-qty-save-btn" data-save-recipe-id="${ing.id}" onclick="window.updateRecipeIngredientQuantity(${ing.id})" style="padding: 4px 10px;" title="Save quantity">
              <i class="fas fa-save"></i> Save
            </button>
          </div>
          <button class="btn-sm btn-danger" onclick="window.removeRecipeIngredient(${ing.id})" style="padding: 6px 12px;" title="Remove ingredient">
            <i class="fas fa-trash"></i> Remove
          </button>
        </div>
      `;
    }
    html += "</div>";
    container.innerHTML = html;
  } catch (error) {
    console.error("Error loading recipe ingredients:", error);
    const container = document.getElementById("current-recipe-ingredients");
    if (container) {
      container.innerHTML = `
        <div style="color: var(--color-danger); padding: 20px; text-align: center;">
          <i class="fas fa-exclamation-triangle"></i> Failed to load ingredients. Please try again.
        </div>
      `;
    }
  }
};

// Update the quantity of an existing recipe ingredient
window.updateRecipeIngredientQuantity = async function (ingredientId) {
  const input = document.getElementById(`recipe-qty-input-${ingredientId}`);
  if (!input) {
    showNotification("Quantity field not found. Please refresh and try again.", "error");
    return;
  }

  const quantity = parseFloat(input.value);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    showNotification("Please enter a valid quantity (greater than 0)", "warning");
    return;
  }

  const saveBtn = document.querySelector(
    `.recipe-qty-save-btn[data-save-recipe-id="${ingredientId}"]`,
  );
  let originalText = "";
  if (saveBtn) {
    originalText = saveBtn.innerHTML;
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
    saveBtn.disabled = true;
  }

  try {
    const response = await fetch(`/api/recipe-ingredients/${ingredientId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ quantity: quantity }),
    });
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || "Failed to update quantity");
    }

    showNotification("Quantity updated!", "success");

    const menuItemId = window.currentEditingRecipeItemId;
    if (menuItemId) {
      await window.loadRecipeIngredients(menuItemId);
    }
  } catch (error) {
    console.error("Error updating recipe ingredient quantity:", error);
    showNotification(
      "" + (error.message || "Failed to update quantity"),
      "error",
    );
  } finally {
    if (saveBtn) {
      saveBtn.innerHTML = originalText;
      saveBtn.disabled = false;
    }
  }
};

// Load available ingredients for the dropdown
window.loadIngredientsForRecipeDropdown = async function () {
  try {
    const response = await fetch("/api/inventory/available-for-recipe", {
      credentials: "include",
    });
    const data = await response.json();

    const select = document.getElementById("recipe-ingredient-select");
    if (!select) {
      console.warn("Recipe ingredient select not found in DOM");
      return;
    }

    if (data.success && data.items && data.items.length > 0) {
      let options = '<option value="">-- Select an ingredient --</option>';
      for (const item of data.items) {
        const stockStatus =
          item.stock <= 0
            ? " (OUT OF STOCK)"
            : item.stock <= item.reorder
              ? " (LOW STOCK)"
              : "";
        options += `<option value="${item.id}" data-unit="${escapeHtml(item.unit)}" data-name="${escapeHtml(item.name)}" data-stock="${item.stock}">
          ${escapeHtml(item.name)} - ${item.stock} ${escapeHtml(item.unit)} available${stockStatus}
        </option>`;
      }
      select.innerHTML = options;
    } else {
      select.innerHTML =
        '<option value="">No ingredients available - Add ingredients first</option>';
    }
  } catch (error) {
    console.error("Error loading ingredients for dropdown:", error);
    const select = document.getElementById("recipe-ingredient-select");
    if (select) {
      select.innerHTML = '<option value="">Error loading ingredients</option>';
    }
  }
};

// Add ingredient to recipe
window.addIngredientToRecipe = async function () {
  const menuItemId = window.currentEditingRecipeItemId;
  if (!menuItemId) {
    showNotification("No menu item selected", "error");
    return;
  }

  const select = document.getElementById("recipe-ingredient-select");
  const qtyInput = document.getElementById("recipe-ingredient-qty");
  const unitInput = document.getElementById("recipe-ingredient-unit");

  if (!select || !qtyInput || !unitInput) {
    showNotification("Form elements not found. Please try again.", "error");
    return;
  }

  const inventoryItemId = select.value;
  const quantity = parseFloat(qtyInput.value);
  const unit = unitInput.value;

  if (!inventoryItemId) {
    showNotification("Please select an ingredient", "warning");
    return;
  }

  if (!quantity || quantity <= 0 || isNaN(quantity)) {
    showNotification(
      "Please enter a valid quantity (greater than 0)",
      "warning",
    );
    return;
  }

  if (!unit) {
    showNotification("Please select an ingredient to set the unit", "warning");
    return;
  }

  // Show loading state
  const addBtn = document.querySelector(
    "#recipe-management-modal .btn-primary",
  );
  let originalText = "";
  if (addBtn) {
    originalText = addBtn.innerHTML;
    addBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Adding...';
    addBtn.disabled = true;
  }

  try {
    const response = await fetch(`/api/menu-items/${menuItemId}/ingredients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        inventory_item_id: parseInt(inventoryItemId),
        quantity: quantity,
        unit: unit,
      }),
    });

    const data = await response.json();

    if (data.success) {
      // Clear inputs
      select.value = "";
      qtyInput.value = "";
      unitInput.value = "";

      // Reload ingredients display
      await window.loadRecipeIngredients(menuItemId);

      // Refresh menu items to update ingredient count
      await loadMenuItems();

      // Update menu management display if open
      if (
        document.getElementById("menu-management-modal").style.display ===
        "flex"
      ) {
        await loadMenuItemsForDisplay();
      }

      showNotification("Ingredient added successfully!", "success");
    } else {
      throw new Error(data.error || "Failed to add ingredient");
    }
  } catch (error) {
    console.error("Error adding ingredient:", error);
    showNotification(
      "" + (error.message || "Failed to add ingredient"),
      "error",
    );
  } finally {
    if (addBtn) {
      addBtn.innerHTML = originalText;
      addBtn.disabled = false;
    }
  }
};

// Remove ingredient from recipe
window.removeRecipeIngredient = async function (ingredientId) {
  if (
    !confirm(
      "Remove this ingredient from the recipe? This action cannot be undone.",
    )
  ) {
    return;
  }

  const menuItemId = window.currentEditingRecipeItemId;
  if (!menuItemId) {
    showNotification("No menu item selected", "error");
    return;
  }

  try {
    const response = await fetch(`/api/recipe-ingredients/${ingredientId}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (data.success) {
      // Reload ingredients display
      await window.loadRecipeIngredients(menuItemId);

      // Refresh menu items
      await loadMenuItems();

      // Update menu management display if open
      if (
        document.getElementById("menu-management-modal").style.display ===
        "flex"
      ) {
        await loadMenuItemsForDisplay();
      }

      showNotification("Ingredient removed from recipe", "success");
    } else {
      throw new Error(data.error || "Failed to remove ingredient");
    }
  } catch (error) {
    console.error("Error removing ingredient:", error);
    showNotification(
      "" + (error.message || "Failed to remove ingredient"),
      "error",
    );
  }
};

// Refresh recipe ingredients
window.refreshRecipeIngredients = async function () {
  if (window.currentEditingRecipeItemId) {
    await window.loadRecipeIngredients(window.currentEditingRecipeItemId);
    showNotification("Ingredients refreshed", "success");
  }
};

// Update openMenuManagement to load ingredients
const originalOpenMenuManagement = window.openMenuManagement;
window.openMenuManagement = function () {
  if (originalOpenMenuManagement) originalOpenMenuManagement();
  window.tempNewItemIngredients = [];
  renderTempIngredients();
  loadAvailableIngredients();
};

// Make functions globally available
window.addIngredientToNewItem = addIngredientToNewItem;
window.removeTempIngredient = removeTempIngredient;
window.addMenuItemWithRecipe = addMenuItemWithRecipe;
window.manageRecipe = manageRecipe;
window.closeRecipeManagementModal = closeRecipeManagementModal;
window.addIngredientToRecipe = addIngredientToRecipe;
window.removeRecipeIngredient = removeRecipeIngredient;
window.refreshRecipeIngredients = refreshRecipeIngredients;
window.showQuickAddIngredientModalForRecipe =
  showQuickAddIngredientModalForRecipe;
window.loadRecipeIngredients = loadRecipeIngredients;
window.loadIngredientsForRecipeDropdown = loadIngredientsForRecipeDropdown;
window.showQuickAddIngredientModal = showQuickAddIngredientModal;
window.closeQuickAddIngredientModal = closeQuickAddIngredientModal;
window.saveQuickIngredient = saveQuickIngredient;
window.updateInventoryStats = updateInventoryStats;

