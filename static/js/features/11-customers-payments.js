// =============================================
// CUSTOMER MANAGEMENT FUNCTIONS
// =============================================

// Load customers from localStorage (fallback)
function loadCustomers() {
  const saved = localStorage.getItem("customers");
  customers = saved ? JSON.parse(saved) : [];
  console.log("Customers loaded from localStorage:", customers.length);
  return customers;
}

// Refresh customers from database
async function refreshCustomers() {
  try {
    const response = await fetch("/api/customers", {
      credentials: "include",
    });
    const data = await response.json();

    if (data.success && data.customers) {
      // Map database field names to frontend field names
      customers = data.customers.map((customer) => ({
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        birthday: customer.birthday,
        loyaltyPoints: customer.loyalty_points || 0, // Map snake_case to camelCase
        lifetimePoints: customer.lifetime_points || 0, // Tier is from lifetime points
        totalSpent: customer.total_spent || 0, // Map snake_case to camelCase
        visitCount: customer.visit_count || 0, // Map snake_case to camelCase
        createdAt: customer.created_at,
        updatedAt: customer.updated_at,
      }));
      localStorage.setItem("customers", JSON.stringify(customers));
      console.log(`Loaded ${customers.length} customers from database`);
      return customers;
    } else {
      console.log("No customers from API, using localStorage");
      throw new Error("Failed to load customers");
    }
  } catch (error) {
    console.error("Failed to load customers from API:", error);
    const saved = localStorage.getItem("customers");
    customers = saved ? JSON.parse(saved) : [];
    console.log(`Using cached customers: ${customers.length} customers`);
    return customers;
  }
}

// Save customers to localStorage
function saveCustomers() {
  localStorage.setItem("customers", JSON.stringify(customers));
}

// Open customer management modal (from settings)
function openCustomerManagement() {
  if (!hasPermission("settings") && currentUser.role !== "admin") {
    showNotification(__("Access Denied"), "error");
    return;
  }

  renderCustomersTable();
  document.getElementById("customer-management-modal").style.display = "flex";
}

function closeCustomerManagementModal() {
  document.getElementById("customer-management-modal").style.display = "none";
}

// Render customers table in management modal
function renderCustomersTable() {
  const tbody = document.getElementById("customers-table-body");
  if (!tbody) return;

  if (!customers || customers.length === 0) {
    tbody.innerHTML = `
    <tr>
      <td colspan="8" class="empty-state-cell">
        <div class="simple-empty-state">
          <div class="simple-empty-icon">
            <i class="fas fa-user-friends"></i>
          </div>
          <div class="simple-empty-title">No customers added yet</div>
          <div class="simple-empty-text">Add your first customer to start tracking loyalty points and purchase history</div>
          <button class="btn btn-primary" onclick="showAddCustomerModal()">
            <i class="fas fa-plus"></i> Add Customer
          </button>
        </div>
      </td>
    </tr>
  `;

    // Update stats
    document.getElementById("total-customers-stat").textContent = "0";
    document.getElementById("gold-stat-count").textContent = "0";
    document.getElementById("silver-stat-count").textContent = "0";
    document.getElementById("bronze-stat-count").textContent = "0";
    return;
  }

  let html = "";
  let goldCount = 0;
  let silverCount = 0;
  let bronzeCount = 0;

  customers.forEach((customer) => {
    const tier = getCustomerTier(customer.loyaltyPoints || 0);
    const tierClass =
      tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
    const avgOrderValue =
      customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

    // Count tiers
    if (tier === "Gold") goldCount++;
    else if (tier === "Silver") silverCount++;
    else bronzeCount++;

    const tierDisplay =
      tier === "Gold"
        ? '<i class="fas fa-crown" style="color: var(--color-warning); margin-right: 5px;"></i> Gold'
        : tier === "Silver"
          ? '<i class="fas fa-medal" style="color: var(--color-muted); margin-right: 5px;"></i> Silver'
          : '<i class="fas fa-medal" style="color: var(--color-warning); margin-right: 5px;"></i> Bronze';

    // Format birthday if exists
    const birthdayHtml = customer.birthday
      ? `
        <div class="contact-birthday">
            <i class="fas fa-birthday-cake" style="color: var(--color-danger); margin-right: 5px;"></i> ${new Date(customer.birthday).toLocaleDateString()}
        </div>
    `
      : "";

    html += `
            <tr onclick="showCustomerCLVDetails(${customer.id})" style="cursor: pointer;">
                <td style="padding: 16px;">
                    <div class="customer-name-cell">
                        <div class="customer-name">${escapeHtml(customer.name || "Unknown")}</div>
                        <div class="customer-phone-small">
                            <i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "No phone")}
                        </div>
                    </div>
                </td>
                <td style="padding: 16px;">
                    <div class="contact-cell">
                        <div class="contact-email">
                            <i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "No email")}
                        </div>
                        ${birthdayHtml}
                    </div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="points-cell">${(customer.loyaltyPoints || 0).toLocaleString()} pts</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <span class="tier-badge ${tierClass}">${tierDisplay}</span>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="total-spent-cell">${formatPrice(customer.totalSpent || 0)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="visits-cell">${customer.visitCount || 0}</div>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="avg-order-cell">${formatPrice(avgOrderValue)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="action-buttons" onclick="event.stopPropagation()">
                        <button class="btn-sm btn-primary" onclick="editCustomer(${customer.id})" title="Edit Customer">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-sm btn-info" onclick="showCustomerCLVDetails(${customer.id})" title="View Analytics">
                            <i class="fas fa-chart-line"></i>
                        </button>
                        <button class="btn-sm btn-danger" onclick="deleteCustomer(${customer.id})" title="Delete Customer">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
  });

  tbody.innerHTML = html;

  // Update footer stats
  document.getElementById("total-customers-stat").textContent =
    customers.length;
  document.getElementById("gold-stat-count").textContent = goldCount;
  document.getElementById("silver-stat-count").textContent = silverCount;
  document.getElementById("bronze-stat-count").textContent = bronzeCount;
}

// Show customer details (simple view)
function showCustomerDetails(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) return;

  // Optional: Show a quick tooltip or navigate to edit
  // For now, we'll just show the CLV details
  showCustomerCLVDetails(customerId);
}

// Search customers in management modal
function searchManagementCustomers() {
  const searchTerm =
    document
      .getElementById("customer-management-search")
      ?.value.toLowerCase()
      .trim() || "";
  const tbody = document.getElementById("customers-table-body");

  if (!tbody) return;

  if (!searchTerm) {
    renderCustomersTable();
    return;
  }

  const filtered = customers.filter(
    (c) =>
      (c.name && c.name.toLowerCase().includes(searchTerm)) ||
      (c.phone && c.phone.toLowerCase().includes(searchTerm)) ||
      (c.email && c.email.toLowerCase().includes(searchTerm)),
  );

  if (filtered.length === 0) {
    tbody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align: center; padding: 60px 20px; color: var(--color-muted);">
                    <i class="fas fa-search" style="font-size: 48px; margin-bottom: 15px; display: block; opacity: 0.5;"></i>
                    No customers found matching "${escapeHtml(searchTerm)}"
                </td>
            </tr>
        `;
    return;
  }

  // Render filtered results
  let html = "";
  let goldCount = 0;
  let silverCount = 0;
  let bronzeCount = 0;

  filtered.forEach((customer) => {
    const tier = getCustomerTier(customer.loyaltyPoints || 0);
    const tierClass =
      tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
    const avgOrderValue =
      customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

    if (tier === "Gold") goldCount++;
    else if (tier === "Silver") silverCount++;
    else bronzeCount++;

    const tierDisplay =
      tier === "Gold"
        ? '<i class="fas fa-crown tier-icon gold"></i> Gold'
        : tier === "Silver"
          ? '<i class="fas fa-medal tier-icon silver"></i> Silver'
          : '<i class="fas fa-medal tier-icon bronze"></i> Bronze';

    // Format birthday if exists
    const birthdayHtml = customer.birthday
      ? `
        <div class="contact-birthday">
            <i class="fas fa-birthday-cake birthday-icon"></i> ${new Date(customer.birthday).toLocaleDateString()}
        </div>
    `
      : "";

    html += `
            <tr onclick="showCustomerDetails(${customer.id})" style="cursor: pointer;">
                <td style="padding: 16px;">
                    <div class="customer-name-cell">
                        <div class="customer-name">${escapeHtml(customer.name || "Unknown")}</div>
                        <div class="customer-phone-small">
                            <i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "No phone")}
                        </div>
                    </div>
                </td>
                <td style="padding: 16px;">
                    <div class="contact-cell">
                        <div class="contact-email">
                            <i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "No email")}
                        </div>
                        ${birthdayHtml}
                    </div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="points-cell">${(customer.loyaltyPoints || 0).toLocaleString()} pts</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <span class="tier-badge ${tierClass}">${tierDisplay}</span>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="total-spent-cell">${formatPrice(customer.totalSpent || 0)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="visits-cell">${customer.visitCount || 0}</div>
                </td>
                <td style="padding: 16px; text-align: right;">
                    <div class="avg-order-cell">${formatPrice(avgOrderValue)}</div>
                </td>
                <td style="padding: 16px; text-align: center;">
                    <div class="action-buttons" onclick="event.stopPropagation()">
                        <button class="btn-sm btn-primary" onclick="editCustomer(${customer.id})" title="Edit Customer">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-sm btn-info" onclick="showCustomerCLVDetails(${customer.id})" title="View Analytics">
                            <i class="fas fa-chart-line"></i>
                        </button>
                        <button class="btn-sm btn-danger" onclick="deleteCustomer(${customer.id})" title="Delete Customer">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
  });

  tbody.innerHTML = html;

  // Update stats for filtered view
  document.getElementById("total-customers-stat").textContent = filtered.length;
  document.getElementById("gold-stat-count").textContent = goldCount;
  document.getElementById("silver-stat-count").textContent = silverCount;
  document.getElementById("bronze-stat-count").textContent = bronzeCount;
}

// Show add customer modal
function showAddCustomerModal() {
  // Reset form
  document.getElementById("customer-id").value = "";
  document.getElementById("customer-name").value = "";
  document.getElementById("customer-phone").value = "";
  document.getElementById("customer-email").value = "";
  document.getElementById("customer-birthday").value = "";
  document.getElementById("customer-points").value = "0";
  document.getElementById("loyalty-points-group").style.display = "none";
  document.getElementById("customer-modal-title").textContent =
    "Add New Customer";

  // Show the modal
  const modal = document.getElementById("customer-modal");
  if (modal) {
    modal.style.display = "flex";
    bringModalToFront(modal);
  }

  // Remove any CLV button if present
  const clvButton = document.getElementById("view-clv-btn");
  if (clvButton) {
    clvButton.remove();
  }

  const modalFooter = document.querySelector("#customer-modal .modal-footer");
  if (modalFooter) {
    const footerClvBtn = modalFooter.querySelector(".btn-info");
    if (footerClvBtn && footerClvBtn.innerHTML.includes("CLV")) {
      footerClvBtn.remove();
    }
  }
}

// Edit customer
function editCustomer(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  // Populate the edit form
  document.getElementById("customer-id").value = customer.id;
  document.getElementById("customer-name").value = customer.name || "";
  document.getElementById("customer-phone").value = customer.phone || "";
  document.getElementById("customer-email").value = customer.email || "";
  document.getElementById("customer-birthday").value = customer.birthday || "";
  document.getElementById("customer-points").value =
    customer.loyaltyPoints || 0;
  document.getElementById("loyalty-points-group").style.display = "block";
  document.getElementById("customer-modal-title").textContent = "Edit Customer";

  // Open the modal
  const modal = document.getElementById("customer-modal");
  if (modal) {
    modal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(modal);
  }
}

// Close customer modal
function closeCustomerModal() {
  document.getElementById("customer-modal").style.display = "none";
}

// Save customer (add or edit)
async function saveCustomer() {
  const id = document.getElementById("customer-id").value;
  const name = document.getElementById("customer-name").value.trim();
  const phone = document.getElementById("customer-phone").value.trim();
  const email = document.getElementById("customer-email").value.trim();
  const birthday = document.getElementById("customer-birthday").value;
  const points =
    parseInt(document.getElementById("customer-points").value) || 0;

  // Get current branch ID from session or global variable
  const branchId = currentBranch
    ? currentBranch.id
    : window.currentBranchId || null;

  if (!name) {
    showNotification("Please enter customer name", "error");
    return;
  }

  if (!branchId) {
    showNotification("No branch selected. Please refresh the page.", "error");
    return;
  }

  // Prepare birthday - send null if empty, otherwise send the date
  let birthdayValue = null;
  if (birthday && birthday.trim() !== "") {
    birthdayValue = birthday;
  }

  const customerData = {
    name: name,
    phone: phone || null,
    email: email || null,
    birthday: birthdayValue,
    loyaltyPoints: points,
    branch_id: branchId, // ADD THIS LINE - include branch_id
  };

  const saveBtn = document.querySelector("#customer-modal .btn-primary");
  const originalText = saveBtn.innerHTML;
  saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  saveBtn.disabled = true;

  try {
    let response;

    if (id) {
      // Update existing customer
      response = await fetch(`/api/customers/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(customerData),
      });
    } else {
      // Create new customer
      response = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(customerData),
      });
    }

    const data = await response.json();

    if (data.success) {
      console.log("Customer saved to DATABASE");

      closeCustomerModal();

      // Refresh the customers array from database
      await refreshCustomers();

      // If the customer management modal is open, refresh its display
      const managementModal = document.getElementById(
        "customer-management-modal",
      );
      if (managementModal && managementModal.style.display === "flex") {
        renderCustomersTable();
      }

      // If the POS customer picker is open, refresh its results.
      if (
        typeof ModalManager !== "undefined" &&
        ModalManager.isOpen("pos-customer-modal")
      ) {
        searchCustomers();
      }

      showNotification(
        `Customer ${id ? "updated" : "added"} successfully!`,
        "success",
      );
    } else {
      throw new Error(data.error || "Failed to save customer");
    }
  } catch (error) {
    console.error("Database save failed:", error);
    showNotification(
      error.message || "Failed to save customer. Please try again.",
      "error",
    );
  } finally {
    saveBtn.innerHTML = originalText;
    saveBtn.disabled = false;
  }
}

// Delete customer
function deleteCustomer(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  itemToDelete = customerId;
  deleteCallback = confirmDeleteCustomer;
  document.getElementById("delete-message").textContent =
    `Are you sure you want to delete "${customer.name}"?`;
  document.getElementById("delete-confirm-modal").style.display = "flex";
}

// Confirm delete customer - WITH DATABASE SYNC
function confirmDeleteCustomer() {
  const deletedCustomer = customers.find((c) => c.id === itemToDelete);

  if (!deletedCustomer) {
    showNotification("Customer not found", "error");
    closeDeleteModal();
    return;
  }

  // Show loading state on delete button
  const deleteBtn = document.querySelector("#delete-confirm-modal .btn-danger");
  const originalText = deleteBtn ? deleteBtn.innerHTML : "Delete";
  if (deleteBtn) {
    deleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    deleteBtn.disabled = true;
  }

  // Try API first
  fetch(`/api/customers/${itemToDelete}`, {
    method: "DELETE",
    credentials: "include",
  })
    .then((response) => response.json())
    .then((data) => {
      if (data.success) {
        // Remove from local array
        customers = customers.filter((c) => c.id !== itemToDelete);
        saveCustomers();

        // If this customer was selected in POS, clear selection
        if (selectedCustomer && selectedCustomer.id === itemToDelete) {
          selectedCustomer = null;
          hideCustomerSelection();
          updateCartTotals();
        }

        // Close customer view/edit modal if it was open for this customer
        const customerModal = document.getElementById("customer-modal");
        if (customerModal && customerModal.style.display === "flex") {
          closeCustomerModal();
        }

        // Update UI if management modal is open
        if (
          document.getElementById("customer-management-modal").style.display ===
          "flex"
        ) {
          renderCustomersTable();
        }

        // Update POS customer search if open
        if (
          typeof ModalManager !== "undefined" &&
          ModalManager.isOpen("pos-customer-modal")
        ) {
          searchCustomers();
        }

        addAuditLog(
          currentUser.name,
          "DELETE",
          `Deleted customer: ${deletedCustomer.name}`,
        );
        showNotification(
          `Customer "${escapeHtml(deletedCustomer.name)}" deleted successfully`,
          "success",
        );
      } else {
        showNotification(data.error || "Failed to delete customer", "error");
      }
    })
    .catch((error) => {
      console.error("API delete failed:", error);

      if (
        confirm(
          "Server error. Delete locally only? (Will sync when connection returns)",
        )
      ) {
        // Remove from local arrays
        customers = customers.filter((c) => c.id !== itemToDelete);
        saveCustomers();
        addToPendingSync("delete", "customer", {
          id: itemToDelete,
          name: deletedCustomer.name,
        });

        // If this customer was selected in POS, clear selection
        if (selectedCustomer && selectedCustomer.id === itemToDelete) {
          selectedCustomer = null;
          hideCustomerSelection();
          updateCartTotals();
        }

        // Close customer view/edit modal if it was open for this customer
        const customerModal = document.getElementById("customer-modal");
        if (customerModal && customerModal.style.display === "flex") {
          closeCustomerModal();
        }

        // Update UI if management modal is open
        if (
          document.getElementById("customer-management-modal").style.display ===
          "flex"
        ) {
          renderCustomersTable();
        }

        // Update POS customer search if open
        if (
          typeof ModalManager !== "undefined" &&
          ModalManager.isOpen("pos-customer-modal")
        ) {
          searchCustomers();
        }

        addAuditLog(
          currentUser.name,
          "DELETE",
          `Deleted customer: ${deletedCustomer.name} (offline mode - pending sync)`,
        );
        showNotification(
          `Customer "${deletedCustomer.name}" deleted locally. Will sync when connection returns.`,
          "warning",
        );
      }
    })
    .finally(() => {
      // Restore button
      if (deleteBtn) {
        deleteBtn.innerHTML = originalText;
        deleteBtn.disabled = false;
      }
      closeDeleteModal();
    });
}

// Open the POS customer selection modal (Add Customer control).
// The search used to expand inline in the Current Order panel and push the
// cart down; the modal keeps the panel layout fixed.
function openPosCustomerModal() {
  const modal = document.getElementById("pos-customer-modal");
  if (!modal) return;

  // Show the already-attached customer (if any) at the top of the modal.
  const selectedBadge = document.getElementById("selected-customer-badge");
  if (selectedBadge) {
    selectedBadge.style.display = selectedCustomer ? "flex" : "none";
  }
  const loyaltyBenefits = document.getElementById("loyalty-benefits");
  if (loyaltyBenefits) {
    loyaltyBenefits.style.display = selectedCustomer ? "block" : "none";
  }
  const notesPanel = document.getElementById("customer-notes-panel");
  if (notesPanel && !selectedCustomer) {
    notesPanel.style.display = "none";
  }

  if (typeof ModalManager !== "undefined") {
    ModalManager.open("pos-customer-modal");
  } else {
    modal.style.display = "flex";
  }

  const searchInput = document.getElementById("customer-search");
  if (searchInput) searchInput.value = "";

  // Load and display customers
  if (customers.length === 0) {
    refreshCustomers().then(() => {
      searchCustomers();
    });
  } else {
    searchCustomers();
  }

  if (searchInput) {
    setTimeout(() => searchInput.focus(), 0);
  }
}

function closePosCustomerModal() {
  if (
    typeof ModalManager !== "undefined" &&
    ModalManager.isOpen("pos-customer-modal")
  ) {
    ModalManager.close("pos-customer-modal");
    return;
  }
  const modal = document.getElementById("pos-customer-modal");
  if (modal) modal.style.display = "none";
}

// Kept for the existing onclick handler: Add Customer now opens a modal.
function toggleCustomerSearch() {
  openPosCustomerModal();
}
// Search customers in POS
function searchCustomers() {
  const searchTerm = document
    .getElementById("customer-search")
    .value.toLowerCase();
  const resultsDiv = document.getElementById("customer-search-results");

  console.log(
    "Searching customers - Term:",
    searchTerm,
    "Total customers:",
    customers.length,
  );

  if (!resultsDiv) {
    console.error("Results div not found!");
    return;
  }

  if (!customers || customers.length === 0) {
    resultsDiv.innerHTML = safeHtml(
      '<div class="empty-state">No customers found. Click "New Customer" to add one.</div>',
    );
    return;
  }

  let filteredCustomers = [];

  if (!searchTerm) {
    // Show recent customers (last 5 added)
    filteredCustomers = [...customers]
      .sort((a, b) => {
        const dateA = a.updatedAt ? new Date(a.updatedAt) : new Date(0);
        const dateB = b.updatedAt ? new Date(b.updatedAt) : new Date(0);
        return dateB - dateA;
      })
      .slice(0, 5);
  } else {
    // Filter customers by search term
    filteredCustomers = customers
      .filter(
        (c) =>
          (c.name && c.name.toLowerCase().includes(searchTerm)) ||
          (c.phone && c.phone.toLowerCase().includes(searchTerm)),
      )
      .slice(0, 10);
  }

  console.log("Found customers to display:", filteredCustomers.length);

  if (filteredCustomers.length === 0) {
    resultsDiv.innerHTML = safeHtml(
      '<div class="empty-state">No customers found. <a href="#" onclick="showAddCustomerModal(); return false;">Add New Customer</a>?</div>',
    );
    return;
  }

  // Build HTML with proper onclick handlers
  let html = "";
  filteredCustomers.forEach((customer) => {
    // Use a data attribute instead of inline onclick for better debugging
    html += `<div class="customer-result-item" data-customer-id="${customer.id}" style="cursor: pointer;">`;
    html += '<div class="customer-result-info">';
    html +=
      '<span class="customer-result-name">' +
      escapeHtml(customer.name) +
      "</span>";
    html +=
      '<span class="customer-result-phone">' +
      escapeHtml(customer.phone || "No Phone") +
      "</span>";
    html += "</div>";
    html +=
      '<div class="customer-result-points">' +
      escapeHtml(customer.loyaltyPoints || 0) +
      " pts</div>";
    html += "</div>";
  });

  resultsDiv.innerHTML = safeHtml(html);

  // Add click event listeners to each result item
  const resultItems = resultsDiv.querySelectorAll(".customer-result-item");
  console.log("Found result items:", resultItems.length);

  resultItems.forEach((item) => {
    const customerId = item.getAttribute("data-customer-id");
    console.log("Adding click listener for customer ID:", customerId);

    // Remove any existing listeners
    const newItem = item.cloneNode(true);
    item.parentNode.replaceChild(newItem, item);

    // Add new click listener
    newItem.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      const id = this.getAttribute("data-customer-id");
      console.log("Customer clicked! ID:", id);
      selectCustomer(id);
    });

    // Add hover effect
    newItem.style.cursor = "pointer";
    newItem.onmouseover = function () {
      this.style.backgroundColor = "var(--color-primary-soft)";
    };
    newItem.onmouseout = function () {
      if (!this.classList.contains("selected")) this.style.backgroundColor = "";
    };
  });

  markSelectedCustomerRow();
}

// Mark the attached customer's row so the picker shows a clear Selected state.
function markSelectedCustomerRow(customerId) {
  const id = customerId != null
    ? String(customerId)
    : selectedCustomer
      ? String(selectedCustomer.id)
      : null;
  const resultsDiv = document.getElementById("customer-search-results");
  if (!resultsDiv) return;
  resultsDiv.querySelectorAll(".customer-result-item").forEach((row) => {
    const isSelected = id !== null && row.getAttribute("data-customer-id") === id;
    row.classList.toggle("selected", isSelected);
    row.setAttribute("aria-selected", isSelected ? "true" : "false");
    if (isSelected) {
      row.style.backgroundColor = "";
    }
  });
}

function forceShowCustomerSearch() {
  console.log("Force showing customer search");
  openPosCustomerModal();
}

// Override the toggle function for debugging
const originalToggle = window.toggleCustomerSearch;
window.toggleCustomerSearch = function () {
  console.log("Toggle Customer Search clicked");
  originalToggle();
};

// Select a customer for the current order
function selectCustomer(customerId) {
  console.log("selectCustomer called with ID:", customerId);
  console.log("Current customers array:", customers);

  // Ensure customerId is a number
  const id = parseInt(customerId);

  const customer = customers.find((c) => c.id === id);
  console.log("Found customer:", customer);

  if (!customer) {
    console.error("Customer not found for ID:", id);
    showNotification("Customer not found", "error");
    return;
  }

  console.log("Customer selected:", customer);

  selectedCustomer = customer;

  // Update UI elements
  const searchArea = document.getElementById("customer-search-area");
  const selectedBadge = document.getElementById("selected-customer-badge");
  const selectedNameDisplay = document.getElementById(
    "selected-customer-name-display",
  );
  const selectedPhoneDisplay = document.getElementById(
    "selected-customer-phone-display",
  );
  const selectedPointsDisplay = document.getElementById(
    "selected-customer-points-display",
  );
  const loyaltyBenefits = document.getElementById("loyalty-benefits");
  const selectedCustomerNameSpan = document.getElementById(
    "selected-customer-name",
  );

  console.log("UI Elements found:", {
    searchArea: !!searchArea,
    selectedBadge: !!selectedBadge,
    selectedNameDisplay: !!selectedNameDisplay,
    selectedPhoneDisplay: !!selectedPhoneDisplay,
    selectedPointsDisplay: !!selectedPointsDisplay,
    loyaltyBenefits: !!loyaltyBenefits,
  });

  // The attached name goes inside the fixed-height Add Customer control.
  // Show the removable chip in the modal only (not in the cart area).
  if (selectedBadge) {
    selectedBadge.style.display = "flex";
  }

  // Update customer info
  if (selectedNameDisplay) {
    selectedNameDisplay.textContent = escapeHtml(customer.name);
    console.log("Updated name:", customer.name);
  }

  if (selectedPhoneDisplay) {
    selectedPhoneDisplay.textContent = customer.phone || "No Phone";
    console.log("Updated phone:", customer.phone);
  }

  if (selectedPointsDisplay) {
    selectedPointsDisplay.textContent = (customer.loyaltyPoints || 0) + " pts";
    console.log("Updated points:", customer.loyaltyPoints);
  }

  if (selectedCustomerNameSpan) {
    // Compact label: "Add Customer · Mercy", so the fixed button never grows.
    const firstName = String(customer.name || "").trim().split(/\s+/)[0];
    selectedCustomerNameSpan.textContent = firstName ? " · " + escapeHtml(firstName) : "";
    selectedCustomerNameSpan.style.display = "inline";
    console.log("Updated selected name span");
  }

  // Show loyalty benefits
  if (loyaltyBenefits) {
    loyaltyBenefits.style.display = "block";
    console.log("Showing loyalty benefits");
  }

  // Update cart totals with discount
  console.log("Updating cart totals...");
  updateCartTotals();

  // Update payment modal if open
  if (
    document.getElementById("payment-modal") &&
    document.getElementById("payment-modal").style.display === "flex"
  ) {
    updatePaymentModal();
    console.log("Updated payment modal");
  }

  // Force a cart render to show discount
  renderCart();

  // Keep the picker open: the customer details show inside the modal and the
  // Done button closes it. The Current Order panel never reflows.
  markSelectedCustomerRow(customer.id);

  showNotification(`Customer selected: ${customer.name}`, "success");
}

// Remove selected customer
function removeCustomer() {
  console.log("Removing selected customer");

  selectedCustomer = null;

  // Update UI
  const selectedBadge = document.getElementById("selected-customer-badge");
  const loyaltyBenefits = document.getElementById("loyalty-benefits");
  const selectedCustomerNameSpan = document.getElementById(
    "selected-customer-name",
  );

  if (selectedBadge) selectedBadge.style.display = "none";
  if (loyaltyBenefits) loyaltyBenefits.style.display = "none";
  if (selectedCustomerNameSpan) {
    selectedCustomerNameSpan.textContent = "";
    selectedCustomerNameSpan.style.display = "none";
  }

  // Update cart totals (removes discount)
  updateCartTotals();

  markSelectedCustomerRow(null);

  showNotification("Customer removed", "info");
}

// Hide customer selection UI
function hideCustomerSelection() {
  const badge = document.getElementById("selected-customer-badge");
  const benefits = document.getElementById("loyalty-benefits");
  const panel = document.getElementById("customer-notes-panel");
  if (badge) badge.style.display = "none";
  if (benefits) benefits.style.display = "none";
  if (panel) panel.style.display = "none";
}

// Update customer points after purchase
function updateCustomerPoints(customerId, pointsEarned, totalSpentKES) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) return;

  customer.loyaltyPoints = (customer.loyaltyPoints || 0) + pointsEarned;
  customer.totalSpent = (customer.totalSpent || 0) + totalSpentKES;
  customer.visitCount = (customer.visitCount || 0) + 1;
  customer.updatedAt = new Date().toISOString();

  saveCustomers();
}

// =============================================
// PAYMENT FUNCTIONS
// =============================================

function processPayment() {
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

  tipAmount = 0;
  currentPaymentMethod = "cash";

  updatePaymentModal();

  ModalManager.open("payment-modal", { closeOnBackdrop: false });
}

function checkCartAgainstInventory() {
  const outOfStock = [];

  cart.forEach((item) => {
    // A size line is not an inventory item. The server checks the recipe, so
    // guessing here would warn about a size that shares an ingredient's name.
    if (item.variant_id) return;

    const inventoryItem = inventoryItems.find(
      (inv) => inv.name && inv.name.toLowerCase() === item.name.toLowerCase(),
    );

    if (inventoryItem && inventoryItem.stock <= 0) {
      if (!outOfStock.includes(item.name)) {
        outOfStock.push(item.name);
      }
    }
  });

  return outOfStock;
}

function updatePaymentModal() {
  // Calculate subtotal from cart items
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return roundToPrecision(sum + price, 2);
  }, 0);

  // DYNAMIC VAT CALCULATION
  const vatRate = getCurrentVATRate();
  const vatAmount = calculateDynamicVATAmount(subtotalKES);
  const taxableAmount = calculateDynamicTaxableAmount(subtotalKES);

  // Calculate loyalty discount (applies to taxable amount only)
  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountAmount = roundToPrecision(
    taxableAmount * discountRate,
    2,
  );
  const afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - loyaltyDiscountAmount,
    2,
  );

  // Apply points redemption (applies to taxable amount after loyalty discount)
  const afterPointsRedemption = Math.max(
    0,
    afterLoyaltyDiscount - pointsRedeemed,
  );
  const totalKES = roundToPrecision(
    afterPointsRedemption + vatAmount + tipAmount,
    2,
  );

  // Preview only: earn on the food amount actually paid after the tier
  // discount and the points discount.
  const pointsToEarn = Math.floor(
    Math.max(0, roundToPrecision(taxableAmount - loyaltyDiscountAmount - pointsRedeemed, 2)) / 100,
  );

  // Update summary displays
  document.getElementById("payment-subtotal").textContent =
    formatPrice(subtotalKES);

  // Show/hide taxable amount row
  let taxableRow = document.getElementById("payment-taxable-row");
  if (!taxableRow) {
    const taxRow = document.getElementById("payment-tax")?.parentElement;
    if (taxRow) {
      taxableRow = document.createElement("div");
      taxableRow.id = "payment-taxable-row";
      taxableRow.className = "payment-row";
      taxableRow.style.fontSize = "11px";
      taxableRow.style.color = "var(--color-muted)";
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

  // Show/hide loyalty discount row
  const discountRow = document.getElementById("payment-discount-row");
  if (loyaltyDiscountAmount > 0) {
    if (discountRow) {
      discountRow.style.display = "flex";
      document.getElementById("payment-discount").textContent =
        "-" + formatPrice(loyaltyDiscountAmount);
    }
  } else if (discountRow) {
    discountRow.style.display = "none";
  }

  // Show/hide points redemption row
  let pointsRow = document.getElementById("payment-points-redemption-row");
  if (pointsRedeemed > 0) {
    if (!pointsRow) {
      pointsRow = document.createElement("div");
      pointsRow.id = "payment-points-redemption-row";
      pointsRow.className = "payment-row";
      pointsRow.style.color = "var(--color-success)";
      pointsRow.style.fontSize = "13px";
      if (discountRow) {
        discountRow.insertAdjacentElement("afterend", pointsRow);
      } else {
        const taxRow = document.getElementById("payment-tax")?.parentElement;
        if (taxRow) taxRow.insertAdjacentElement("beforebegin", pointsRow);
      }
    }
    pointsRow.innerHTML = `
            <span><i class="fas fa-star" style="color: var(--color-warning);"></i> Points Redeemed:</span>
            <span>-${formatPrice(pointsRedeemed)} (${pointsUsed} pts)</span>
        `;
    pointsRow.style.display = "flex";
  } else if (pointsRow) {
    pointsRow.style.display = "none";
  }

  // Update VAT display with rate
  const paymentTax = document.getElementById("payment-tax");
  if (paymentTax) {
    paymentTax.textContent = formatPrice(vatAmount);
    // Add tooltip or small text showing the rate
    paymentTax.title = `VAT at ${vatRate}%`;
  }

  // Update total display
  document.getElementById("payment-total").textContent = formatPrice(totalKES);

  // Show/hide points to earn row
  const pointsRowEarn = document.getElementById("payment-points-row");
  if (selectedCustomer && pointsToEarn > 0) {
    if (pointsRowEarn) {
      pointsRowEarn.style.display = "flex";
      document.getElementById("payment-points").textContent = pointsToEarn;
    }
  } else if (pointsRowEarn) {
    pointsRowEarn.style.display = "none";
  }

  // Show customer info in payment modal
  const customerInfo = document.getElementById("payment-customer-info");
  if (selectedCustomer) {
    if (customerInfo) {
      customerInfo.style.display = "block";
      document.getElementById("payment-customer-name").textContent = escapeHtml(
        selectedCustomer.name,
      );
      document.getElementById("payment-customer-points").textContent =
        (selectedCustomer.loyaltyPoints || 0) + " pts";

      const tierPoints =
        selectedCustomer.lifetimePoints ?? selectedCustomer.loyaltyPoints ?? 0;
      const tier = getCustomerTier(tierPoints);
      const discountPercent = discountRate * 100;
      document.getElementById("payment-customer-tier").innerHTML =
        `${tier} tier • ${discountPercent}% off <span style="font-size: 10px;">(taxable amount)</span>`;
    }
  } else if (customerInfo) {
    customerInfo.style.display = "none";
  }

  // Update points redemption section
  if (selectedCustomer) {
    const customerAvailablePoints = selectedCustomer.loyaltyPoints || 0;
    const availableSpan = document.getElementById("payment-available-points");
    const valueSpan = document.getElementById("payment-points-value");
    const redemptionSection = document.getElementById(
      "points-redemption-section",
    );

    // Points value based on taxable amount conversion (100 points = KSh 50)
    const pointsValue = customerAvailablePoints * 0.5;

    if (availableSpan) availableSpan.textContent = customerAvailablePoints;
    if (valueSpan) valueSpan.textContent = formatPrice(pointsValue);

    // Update conversion info with current VAT rate
    const conversionInfo = document.querySelector(".points-conversion-info");
    if (conversionInfo) {
      conversionInfo.innerHTML = `<i class="fas fa-info-circle"></i> 100 loyalty points = KSh 50 off your food subtotal (before ${vatRate}% VAT)`;
    }

    const MIN_POINTS_REDEEM = 100;
    if (redemptionSection) {
      redemptionSection.style.display =
        customerAvailablePoints >= MIN_POINTS_REDEEM ? "block" : "none";
    }

    // Reset redemption state for new customer
    const checkbox = document.getElementById("use-points-checkbox");
    if (checkbox && !checkbox.checked) {
      pointsRedeemed = 0;
      pointsUsed = 0;
      const controlsDiv = document.getElementById("points-redeem-controls");
      if (controlsDiv) controlsDiv.style.display = "none";
      const pointsInput = document.getElementById("points-to-redeem-input");
      if (pointsInput) pointsInput.value = "";
    }
  } else {
    // Hide redemption section if no customer selected
    const redemptionSection = document.getElementById(
      "points-redemption-section",
    );
    if (redemptionSection) redemptionSection.style.display = "none";
    pointsRedeemed = 0;
    pointsUsed = 0;
    const checkbox = document.getElementById("use-points-checkbox");
    if (checkbox) checkbox.checked = false;
  }

  // Display items grouped
  const itemsDiv = document.getElementById("payment-items");
  if (itemsDiv) {
    // Group identical lines for display. Two sizes of one item stay apart.
    const itemMap = new Map();
    cart.forEach((item) => {
      const key = `${item.id}-${item.variant_id || 0}`;
      const price = parseFloat(item.price) || 0;

      if (itemMap.has(key)) {
        const existing = itemMap.get(key);
        existing.quantity += 1;
        existing.total = roundToPrecision(existing.total + price, 2);
      } else {
        itemMap.set(key, {
          name: item.name,
          variant_name: item.variant_name || null,
          price: price,
          quantity: 1,
          total: price,
        });
      }
    });

    let html = "";
    itemMap.forEach((item) => {
      const itemVat = calculateDynamicVATAmount(item.total);
      const itemTaxable = calculateDynamicTaxableAmount(item.total);
      html += '<div class="payment-item" style="margin-bottom: 5px;">';
      html += `<div style="display: flex; justify-content: space-between;">`;
      html += `<span>${escapeHtml(orderLineLabel(item))}${item.quantity > 1 ? " (x" + item.quantity + ")" : ""}</span>`;
      html += `<span>${formatPrice(item.total)}</span>`;
      html += `</div>`;
      html += `<div style="font-size: 10px; color: var(--color-muted); margin-left: 15px;">`;
      html += `<span>VAT: ${formatPrice(itemVat)} | Taxable: ${formatPrice(itemTaxable)}</span>`;
      html += `</div>`;
      html += "</div>";
    });
    itemsDiv.innerHTML = html;
  }

  // Reset form fields
  const amountTendered = document.getElementById("amount-tendered");
  if (amountTendered) amountTendered.value = "";

  const changeAmount = document.getElementById("change-amount");
  if (changeAmount) changeAmount.value = formatPrice(0);

  // Clear card fields
  const cardNumber = document.getElementById("card-number");
  if (cardNumber) cardNumber.value = "";

  const cardExpiry = document.getElementById("card-expiry");
  if (cardExpiry) cardExpiry.value = "";

  const cardCvv = document.getElementById("card-cvv");
  if (cardCvv) cardCvv.value = "";

  // Clear gift card fields
  const giftCardNumber = document.getElementById("gift-card-number");
  if (giftCardNumber) giftCardNumber.value = "";

  // Hide custom tip field
  const customTipField = document.getElementById("custom-tip-field");
  if (customTipField) customTipField.style.display = "none";

  // Reset tip amount
  tipAmount = 0;
}

function selectPaymentMethod(method) {
  currentPaymentMethod = method;

  document.querySelectorAll(".payment-method-btn").forEach((btn) => {
    btn.classList.remove("active");
  });

  const methodBtn = document.getElementById(`method-${method}`);
  if (methodBtn) methodBtn.classList.add("active");

  const cashFields = document.getElementById("cash-payment-fields");
  const cardFields = document.getElementById("card-payment-fields");
  const giftFields = document.getElementById("gift-payment-fields");

  if (cashFields)
    cashFields.style.display = method === "cash" ? "block" : "none";
  if (cardFields)
    cardFields.style.display = method === "card" ? "block" : "none";
  if (giftFields)
    giftFields.style.display = method === "gift" ? "block" : "none";
}

function calculateChange() {
  const totalEl = document.getElementById("payment-total");
  if (!totalEl) return;

  const totalKES = parsePriceToKES(totalEl.textContent);
  const amountTendered = document.getElementById("amount-tendered");
  const tenderedDisplay = parseFloat(amountTendered?.value) || 0;

  // Convert tendered amount to KES for calculation
  const tenderedKES = tenderedDisplay / exchangeRate;
  const changeKES = tenderedKES - totalKES;

  const changeAmount = document.getElementById("change-amount");
  if (changeAmount) {
    changeAmount.value =
      changeKES > 0 ? formatPrice(changeKES * exchangeRate) : formatPrice(0);
  }
}

function addTip(percentage) {
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return sum + price;
  }, 0);

  const taxRate = parseFloat(
    document.getElementById("tax-rate-display")?.textContent || "16.0",
  );

  // Apply discount first
  const discountRate = calculateLoyaltyDiscount();
  const discountedSubtotalKES = subtotalKES - subtotalKES * discountRate;
  const vatFraction = taxRate / (100 + taxRate);
  const taxKES = discountedSubtotalKES * vatFraction;

  if (percentage === 0) {
    tipAmount = 0;
  } else {
    tipAmount = discountedSubtotalKES * (percentage / 100);
  }

  const newTotalKES = discountedSubtotalKES + taxKES + tipAmount;
  document.getElementById("payment-total").textContent =
    formatPrice(newTotalKES);
  document.getElementById("custom-tip-field").style.display = "none";
}

function customTip() {
  document.getElementById("custom-tip-field").style.display = "block";
}

function applyCustomTip() {
  const customTipDisplay =
    parseFloat(document.getElementById("custom-tip-amount").value) || 0;

  if (customTipDisplay > 0) {
    const subtotalKES = cart.reduce((sum, item) => {
      const price = parseFloat(item.price) || 0;
      return sum + price;
    }, 0);

    const taxRate = parseFloat(
      document.getElementById("tax-rate-display")?.textContent || "16.0",
    );

    // Apply discount first
    const discountRate = calculateLoyaltyDiscount();
    const discountedSubtotalKES = subtotalKES - subtotalKES * discountRate;
    const vatFraction = taxRate / (100 + taxRate);
  const taxKES = discountedSubtotalKES * vatFraction;

    // Convert tip to KES
    tipAmount = customTipDisplay / exchangeRate;

    const newTotalKES = discountedSubtotalKES + taxKES + tipAmount;
    document.getElementById("payment-total").textContent =
      formatPrice(newTotalKES);
  }
}

function validatePayment() {
  if (currentPaymentMethod === "cash") {
    const totalEl = document.getElementById("payment-total");
    const amountTendered = document.getElementById("amount-tendered");

    if (!totalEl || !amountTendered) return false;

    const totalKES = parsePriceToKES(totalEl.textContent);
    const tenderedDisplay = parseFloat(amountTendered.value) || 0;
    const tenderedKES = tenderedDisplay / exchangeRate;

    if (tenderedKES < totalKES - 0.01) {
      // Allow small rounding error
      showNotification(__("Insufficient Amount"), "warning");
      return false;
    }
  } else if (currentPaymentMethod === "card") {
    const cardNumber = document.getElementById("card-number");
    const expiry = document.getElementById("card-expiry");
    const cvv = document.getElementById("card-cvv");

    if (!cardNumber || !expiry || !cvv) return false;

    const cardNum = cardNumber.value.replace(/\s/g, "");

    if (cardNum.length < 15 || cardNum.length > 16) {
      showNotification(__("Invalid Card Number"), "warning");
      return false;
    }

    if (!expiry.value.match(/^\d{2}\/\d{2}$/)) {
      showNotification(__("Invalid Expiry Date"), "warning");
      return false;
    }

    if (cvv.value.length < 3 || cvv.value.length > 4) {
      showNotification(__("Invalid CVV"), "warning");
      return false;
    }
  } else if (currentPaymentMethod === "gift") {
    const giftNumber = document.getElementById("gift-card-number");
    if (!giftNumber) return false;

    if (!giftNumber.value) {
      showNotification(__("Enter Gift Card Number"), "warning");
      return false;
    }
  }

  return true;
}

async function completePayment() {
  if (!validatePayment()) {
    return;
  }

  const tableSelect = document.getElementById("table-select");
  const table = tableSelect ? tableSelect.value : "1";

  // Get points redemption values
  const checkbox = document.getElementById("use-points-checkbox");
  const usePointsRedemption = checkbox && checkbox.checked;
  let pointsRedeemedValue = 0;
  let pointsUsedCount = 0;

  if (usePointsRedemption && selectedCustomer) {
    pointsRedeemedValue = pointsRedeemed;
    pointsUsedCount = pointsUsed;
  }

  // Calculate subtotal in KES (VAT-inclusive)
  const subtotalKES = cart.reduce((sum, item) => {
    const price = parseFloat(item.price) || 0;
    return sum + price;
  }, 0);

  // KENYA VAT COMPLIANT CALCULATIONS
  const vatRate = 16;
  const vatFraction = vatRate / (100 + vatRate); // 16/116
  const vatAmount = roundToPrecision(subtotalKES * vatFraction, 2);
  const taxableAmount = roundToPrecision(subtotalKES - vatAmount, 2);

  const discountRate = calculateLoyaltyDiscount();
  const loyaltyDiscountKES = roundToPrecision(taxableAmount * discountRate, 2);
  const afterLoyaltyDiscount = roundToPrecision(
    taxableAmount - loyaltyDiscountKES,
    2,
  );

  // Apply points redemption to taxable amount only
  const afterPointsRedemption = Math.max(
    0,
    afterLoyaltyDiscount - pointsRedeemedValue,
  );
  const totalKES = roundToPrecision(
    afterPointsRedemption + vatAmount + tipAmount,
    2,
  );

  // Points earned based on taxable amount (1 point per KSh 100)
  const pointsEarned = Math.floor(taxableAmount / 100);

  // Group items for inventory checking
  const itemQuantities = {};
  cart.forEach((item) => {
    const itemName = item.name;
    itemQuantities[itemName] = (itemQuantities[itemName] || 0) + 1;
  });

  const order = {
    id: Date.now(),
    table: table,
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
    discount: loyaltyDiscountKES,
    pointsRedemption: pointsRedeemedValue,
    pointsUsed: pointsUsedCount,
    total: totalKES,
    tip: tipAmount,
    paymentMethod: currentPaymentMethod,
    staff: currentUser ? currentUser.name : "unknown",
    timestamp: new Date().toLocaleString(),
    branch_id: currentBranch ? currentBranch.id : null,
    customer: selectedCustomer
      ? {
          id: selectedCustomer.id,
          name: selectedCustomer.name,
          pointsEarned: pointsEarned,
          pointsUsed: pointsUsedCount,
        }
      : null,
  };

  if (currentPaymentMethod === "cash") {
    const amountTendered = document.getElementById("amount-tendered");
    if (amountTendered) {
      const tenderedDisplay = parseFloat(amountTendered.value);
      const tenderedKES = tenderedDisplay / exchangeRate;
      const changeKES = tenderedKES - totalKES;
      order.tendered = tenderedKES;
      order.change = changeKES;
    }
  }

  // Link this sale to its M-Pesa transaction so the callback can mark it paid
  if (currentPaymentMethod === "mpesa" && currentCheckoutRequestId) {
    order.checkout_request_id = currentCheckoutRequestId;
  }

  const paymentBtn = document.querySelector("#payment-modal .btn-primary");
  const originalText = paymentBtn.innerHTML;
  paymentBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';
  paymentBtn.disabled = true;

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(order),
    });

    const data = await response.json();

    if (data.success) {
      console.log("Order saved successfully");

      // Check for inventory warnings
      if (
        data.warnings &&
        data.warnings.low_stock &&
        data.warnings.low_stock.length > 0
      ) {
        const lowStockItems = data.warnings.low_stock
          .map(
            (item) =>
              `${item.name} (${item.stock} left, reorder at ${item.reorder})`,
          )
          .join(", ");
        showNotification(`Low stock alert: ${lowStockItems}`, "warning");
      }

      // Update customer points if customer was selected
      if (selectedCustomer) {
        // Calculate new points: subtract used points, add earned points
        const newPoints =
          (selectedCustomer.loyaltyPoints || 0) -
          pointsUsedCount +
          pointsEarned;
        const newTotalSpent = (selectedCustomer.totalSpent || 0) + totalKES;
        const newVisitCount = (selectedCustomer.visitCount || 0) + 1;

        try {
          // Update via API
          const updateResponse = await fetch(
            `/api/customers/${selectedCustomer.id}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                loyaltyPoints: newPoints,
                totalSpent: newTotalSpent,
                visitCount: newVisitCount,
              }),
            },
          );

          const updateData = await updateResponse.json();

          if (updateData.success) {
            // Update local customer data
            const customerIndex = customers.findIndex(
              (c) => c.id === selectedCustomer.id,
            );
            if (customerIndex !== -1) {
              customers[customerIndex].loyaltyPoints = newPoints;
              customers[customerIndex].totalSpent = newTotalSpent;
              customers[customerIndex].visitCount = newVisitCount;
              saveCustomers();
            }

            // Show points redemption confirmation
            if (pointsUsedCount > 0) {
              showNotification(
                ` ${pointsUsedCount} points redeemed for ${formatPrice(pointsRedeemedValue)} discount! New balance: ${newPoints} points`,
                "success",
              );
            } else {
              console.log(
                `Customer points updated: +${pointsEarned} (Total: ${newPoints})`,
              );
            }
          } else {
            console.error("API returned error:", updateData.error);
          }
        } catch (error) {
          console.error("Failed to update customer points via API:", error);
          // Still update local data
          const customerIndex = customers.findIndex(
            (c) => c.id === selectedCustomer.id,
          );
          if (customerIndex !== -1) {
            customers[customerIndex].loyaltyPoints = newPoints;
            customers[customerIndex].totalSpent = newTotalSpent;
            customers[customerIndex].visitCount = newVisitCount;
            saveCustomers();
          }
          // Add to sync queue for later
          if (typeof addToPendingSync === "function") {
            addToPendingSync("update", "customer-points", {
              id: selectedCustomer.id,
              loyaltyPoints: newPoints,
              totalSpent: newTotalSpent,
              visitCount: newVisitCount,
            });
          }
        }
      }

      // Show points earned/used message
      if (selectedCustomer) {
        let message = "";
        if (pointsEarned > 0 && pointsUsedCount > 0) {
          message = `You earned ${pointsEarned} points and redeemed ${pointsUsedCount} points!`;
        } else if (pointsEarned > 0) {
          const newTier = getCustomerTier(
            (selectedCustomer.loyaltyPoints || 0) -
              pointsUsedCount +
              pointsEarned,
          );
          message = `You earned ${pointsEarned} loyalty points! Now at ${newTier} tier`;
        } else if (pointsUsedCount > 0) {
          message = ` ${pointsUsedCount} points redeemed for ${formatPrice(pointsRedeemedValue)} discount!`;
        }
        if (message) showNotification(message, "success");
      }

      closePaymentModal();

      // Print receipt
      if (
        hardwareSettings.printer.autoPrintReceipt &&
        hardwareSettings.printer.type !== "none"
      ) {
        setTimeout(() => printReceipt(order), 500);
      } else {
        setTimeout(() => printReceipt(order), 500);
      }

      addOrderToKitchen(order);
      clearCart();
      await refreshData();

      // Reset points redemption state
      pointsRedeemed = 0;
      pointsUsed = 0;
      const pointsCheckbox = document.getElementById("use-points-checkbox");
      if (pointsCheckbox) pointsCheckbox.checked = false;

      // Refresh inventory display if inventory tab is open
      if (
        document.getElementById("inventory-tab").classList.contains("active")
      ) {
        await loadInventory();
      }

      // Refresh low stock alerts on overview
      updateLowStockAlerts();

      // Trigger cash drawer on cash payment
      if (currentPaymentMethod === "cash") {
        setTimeout(async () => {
          const drawerOpened = await triggerCashDrawerOnPayment(order);
          if (drawerOpened) {
            console.log("Cash drawer opened successfully");
          } else {
            console.log("Cash drawer could not be opened");
          }
        }, 500);
      }

      // User-friendly success message
      let successMessage = `Payment successful! ${formatPrice(totalKES)} paid. Thank you!`;
      if (pointsEarned > 0 && selectedCustomer) {
        successMessage += ` You earned ${pointsEarned} loyalty points!`;
      }
      if (pointsUsedCount > 0 && selectedCustomer) {
        successMessage += ` You redeemed ${pointsUsedCount} points!`;
      }
      showNotification(successMessage, "success");

      addAuditLog(
        currentUser.name,
        "PAYMENT",
        `Processed payment of ${formatPrice(totalKES)} for order #${order.id}${
          pointsUsedCount > 0 ? ` (Redeemed ${pointsUsedCount} points)` : ""
        }`,
      );
    } else {
      // Handle specific error messages
      if (data.error && data.error.includes("Out of stock")) {
        showNotification(data.error, "error");
        if (data.out_of_stock && data.out_of_stock.length > 0) {
          const details = data.out_of_stock
            .map(
              (item) =>
                `${item.name}: need ${item.requested}, have ${item.available}`,
            )
            .join("\n");
          showNotification(`Cannot complete order:\n${details}`, "error");
        }
      } else if (data.error && data.error.includes("item")) {
        showNotification(
          "Unable to complete order. Please check that all items are properly added to the menu.",
          "error",
        );
      } else {
        showNotification(
          data.error || "Unable to process payment. Please try again.",
          "error",
        );
      }
    }
  } catch (error) {
    console.error("Payment processing error:", error);

    // User-friendly error message for offline/connection issues
    showNotification(
      "Unable to process payment. Your order has been saved locally and will be processed when connection is restored.",
      "warning",
    );

    // Save order locally as backup
    let salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");
    order.timestamp = new Date().toISOString();
    order.date = new Date().toLocaleDateString();
    order.hour = new Date().getHours();
    salesData.push(order);
    localStorage.setItem("dailySales", JSON.stringify(salesData));

    // Also save kitchen order locally
    let kitchenOrdersLocal = JSON.parse(
      localStorage.getItem("kitchenOrders") || "[]",
    );
    const kitchenOrder = {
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
    };
    kitchenOrdersLocal.unshift(kitchenOrder);
    localStorage.setItem("kitchenOrders", JSON.stringify(kitchenOrdersLocal));

    // Update customer points locally if customer was selected
    if (selectedCustomer) {
      const customer = customers.find((c) => c.id === selectedCustomer.id);
      if (customer) {
        customer.loyaltyPoints =
          (customer.loyaltyPoints || 0) - pointsUsedCount + pointsEarned;
        customer.totalSpent = (customer.totalSpent || 0) + totalKES;
        customer.visitCount = (customer.visitCount || 0) + 1;
        saveCustomers();
      }
    }

    closePaymentModal();
    clearCart();

    // Reset points redemption state
    pointsRedeemed = 0;
    pointsUsed = 0;
    const pointsCheckbox = document.getElementById("use-points-checkbox");
    if (pointsCheckbox) pointsCheckbox.checked = false;

    // Refresh UI from localStorage
    await refreshData();

    showNotification(
      "Order saved locally. It will sync when connection is restored.",
      "success",
    );

    // Queue for sync when connection returns
    addToPendingSync("create", "order", order);
  } finally {
    paymentBtn.innerHTML = originalText;
    paymentBtn.disabled = false;
  }
}

// ESC/POS Commands for Cash Drawer
const ESC_POS_COMMANDS = {
  // Drawer kick pulse (pin #2)
  DRAWER_KICK_PIN_2: new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]),
  // Drawer kick pulse (pin #5)
  DRAWER_KICK_PIN_5: new Uint8Array([0x1b, 0x70, 0x01, 0x19, 0xfa]),
  // Cash drawer status
  DRAWER_STATUS: new Uint8Array([0x1b, 0x73, 0x01]),
};

// Send raw ESC/POS command to printer
async function sendESCPOSCommand(command) {
  if (
    hardwareSettings.printer.type === "network" &&
    hardwareSettings.printer.ip
  ) {
    try {
      const socket = new WebSocket(`ws://${hardwareSettings.printer.ip}:9100`);
      socket.onopen = () => {
        socket.send(command);
        setTimeout(() => socket.close(), 500);
      };
      return true;
    } catch (error) {
      console.error("Failed to send ESC/POS command:", error);
      return false;
    }
  }
  return false;
}

function validateCartItems() {
  const invalidItems = [];

  for (const cartItem of cart) {
    // Check if item exists in menuItems
    const menuItem = menuItems.find(
      (mi) => mi.id === cartItem.id || mi.name === cartItem.name,
    );

    if (!menuItem) {
      invalidItems.push(cartItem.name);
    } else if (parseFloat(menuItem.price) !== parseFloat(cartItem.price)) {
      console.warn(
        `Price mismatch for ${cartItem.name}: Cart has ${cartItem.price}, Menu has ${menuItem.price}`,
      );
      // Optionally update the cart price
      cartItem.price = parseFloat(menuItem.price);
    }
  }

  if (invalidItems.length > 0) {
    showNotification(
      `The following items are no longer in the menu: ${invalidItems.join(", ")}. Please remove them and try again.`,
      "error",
    );
    return false;
  }

  return true;
}

function closePaymentModal() {
  if (ModalManager.isOpen("payment-modal")) {
    ModalManager.close("payment-modal");
  } else {
    const modal = document.getElementById("payment-modal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("show");
    }
  }
}

// =============================================
// RECEIPT PRINTING FUNCTIONS
// =============================================

// Get restaurant info
async function getRestaurantInfo() {
  try {
    // Try to fetch from API first
    const response = await fetch("/api/restaurant/info", {
      credentials: "include",
    });

    if (response.ok) {
      const info = await response.json();
      // Cache in localStorage for offline use
      localStorage.setItem("restaurantInfo", JSON.stringify(info));

      // Ensure receipt_footer has a default value
      if (!info.receipt_footer) {
        info.receipt_footer =
          "Thank you for dining with us! Please come again.";
      }

      return info;
    } else {
      throw new Error("API failed");
    }
  } catch (error) {
    console.error("Failed to load restaurant info from API:", error);
    // Fallback to localStorage
    const saved = localStorage.getItem("restaurantInfo");
    if (saved) {
      try {
        const info = JSON.parse(saved);
        if (!info.receipt_footer) {
          info.receipt_footer =
            "Thank you for dining with us! Please come again.";
        }
        return info;
      } catch (e) {
        console.error("Failed to parse saved restaurant info");
      }
    }
    // Return default info if nothing exists
    return {
      name: "Restaurant Name",
      address: "123 Main Street",
      city: "City",
      state: "ST",
      zip: "12345",
      phone: "(555) 123-4567",
      tax_rate: 16.0,
      logo: null,
      receipt_footer: "Thank you for dining with us! Please come again.",
    };
  }
}

// Load and cache restaurant info
async function loadRestaurantInfoWithCache() {
  try {
    const response = await fetch("/api/restaurant/info", {
      credentials: "include",
    });

    if (response.ok) {
      const text = await response.text();
      if (!text.trim().startsWith("<")) {
        const info = JSON.parse(text);
        restaurantInfoCache = info;
        localStorage.setItem("restaurantInfo", JSON.stringify(info));
        console.log("Restaurant info loaded from API");
        return info;
      }
    }
    throw new Error("API returned HTML");
  } catch (error) {
    console.error("Failed to load restaurant info from API:", error);
    // Fallback to localStorage
    const saved = localStorage.getItem("restaurantInfo");
    if (saved) {
      try {
        restaurantInfoCache = JSON.parse(saved);
        console.log("Restaurant info loaded from localStorage");
        return restaurantInfoCache;
      } catch (e) {
        console.error("Error parsing cached restaurant info:", e);
      }
    }
  }

  // Return default if nothing found
  restaurantInfoCache = {
    name: "Restaurant Name",
    address: "123 Main Street",
    city: "City",
    state: "ST",
    zip: "12345",
    phone: "(555) 123-4567",
    email: "",
    taxRate: 16,
    receiptFooter: "Thank you for dining with us!",
  };
  return restaurantInfoCache;
}

// Print receipt
async function printReceipt(order) {
  const restaurant = await getRestaurantInfo();

  // KENYA VAT COMPLIANT RECEIPT DISPLAY
  const vatRate = 16;
  const vatFraction = vatRate / (100 + vatRate);
  const vatAmount = roundToPrecision(order.subtotal * vatFraction, 2);
  const taxableAmount = roundToPrecision(order.subtotal - vatAmount, 2);
  const loyaltyDiscountOnTaxable = order.discount || 0;
  const pointsDiscount = order.pointsRedemption || 0;
  const afterDiscounts = roundToPrecision(
    taxableAmount - loyaltyDiscountOnTaxable - pointsDiscount,
    2,
  );
  const finalTotal = roundToPrecision(
    afterDiscounts + vatAmount + (order.tip || 0),
    2,
  );

  let tableDisplay = order.table;
  const orderTableLower = String(order.table || "").toLowerCase();
  if (orderTableLower === "takeout") {
    tableDisplay = __("takeout").toUpperCase();
  } else if (orderTableLower === "delivery") {
    tableDisplay = __("delivery").toUpperCase();
  } else {
    tableDisplay = __("table") + " " + order.table;
  }

  // The station comes from the sale line (stored when the sale was made). An
  // old order has none, so a reprint gains no label. The branch setting must
  // be on, and a line without a station prints as today.
  const showStation = restaurant.show_station_on_receipt === true;
  const itemMap = new Map();
  order.items.forEach((item) => {
    const stationName = showStation ? item.station_name || "" : "";
    const key = `${item.name}|${item.variant_name || ""}|${stationName}`;
    if (itemMap.has(key)) {
      const existing = itemMap.get(key);
      existing.quantity += 1;
    } else {
      itemMap.set(key, {
        name: item.name,
        variant_name: item.variant_name || null,
        price: item.price,
        quantity: 1,
        station_name: stationName,
      });
    }
  });

  const stationLabel = (name) =>
    name
      ? `<br><span style="font-size: 10px; color: var(--color-muted);">${escapeHtml(
          __("station"),
        )}: ${escapeHtml(String(name).slice(0, 12))}</span>`
      : "";

  let itemsHtml = "";
  itemMap.forEach((item) => {
    const itemVat = roundToPrecision(item.price * vatFraction, 2);
    const itemTaxable = roundToPrecision(item.price - itemVat, 2);
    itemsHtml += `<tr>
            <td style="text-align: left;">${escapeHtml(orderLineLabel(item))}${stationLabel(item.station_name)}</td>
            <td style="text-align: center;">${item.quantity}</td>
            <td style="text-align: right;">${formatPrice(item.price * item.quantity)}</td>
        </tr>`;
  });

  // Add customer info to receipt if available
  const customerHtml = order.customer
    ? `
        <div style="margin-bottom: 10px; padding: 5px; background: var(--color-warning); color: var(--color-text-strong); border-radius: 3px;">
            <p><strong>${__("Loyalty Customer")}:</strong> ${escapeHtml(order.customer.name)}</p>
            ${order.customer.pointsEarned > 0 ? `<p><strong><i class="fas fa-star"></i> ${__("Points Earned")}:</strong> +${order.customer.pointsEarned}</p>` : ""}
            ${order.customer.pointsUsed > 0 ? `<p><strong> ${__("Points Redeemed")}:</strong> -${order.customer.pointsUsed} points</p>` : ""}
        </div>
        `
    : "";

  // Format address properly
  const fullAddress = [
    restaurant.address,
    restaurant.city,
    restaurant.state,
    restaurant.zip,
  ]
    .filter((part) => part && part.trim() !== "")
    .join(", ");

  const receiptFooter =
    restaurant.receipt_footer ||
    "Thank you for dining with us! Please come again.";

  // Build points redemption section for receipt
  const pointsRedemptionHtml =
    order.pointsUsed > 0 && order.pointsRedemption > 0
      ? `
        <div style="display: flex; justify-content: space-between; color: var(--color-success); margin-top: 5px;">
            <span> Points Redeemed (${order.pointsUsed} pts):</span>
            <span>-${formatPrice(order.pointsRedemption)}</span>
        </div>
        `
      : "";

  // Build points earned section
  const pointsEarnedHtml =
    order.customer && order.customer.pointsEarned > 0
      ? `
        <div style="display: flex; justify-content: space-between; color: var(--color-warning); margin-top: 5px; border-top: 1px dashed var(--color-border); padding-top: 8px;">
            <span><i class="fas fa-star"></i> ${__("Points Earned")}:</span>
            <span>+${order.customer.pointsEarned} pts</span>
        </div>
        `
      : "";

  const receiptContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 24px;">${escapeHtml(restaurant.name || "Restaurant")}</h2>
                ${fullAddress ? `<p style="margin: 5px 0; font-size: 12px;">${escapeHtml(fullAddress)}</p>` : ""}
                ${restaurant.phone ? `<p style="margin: 5px 0; font-size: 12px;">${__("tel")}: ${escapeHtml(restaurant.phone)}</p>` : ""}
                <p style="margin: 5px 0; font-size: 11px;">VAT Registration: Included</p>
                <div style="border-top: 1px dashed var(--color-text-strong); margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>${__("Order Number")}:</strong> ${order.id}</p>
                <p><strong>${escapeHtml(tableDisplay)}</strong></p>
                <p><strong>${__("Server")}:</strong> ${escapeHtml(order.staff)}</p>
                <p><strong>${__("Date")}:</strong> ${order.timestamp}</p>
            </div>
            
            ${customerHtml}
            
            <div style="border-top: 1px dashed var(--color-text-strong); margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <table style="width: 100%; font-size: 14px;">
                    <thead>
                        <tr>
                            <th style="text-align: left;">${__("item")}</th>
                            <th style="text-align: center;">${__("qty")}</th>
                            <th style="text-align: right;">${__("price")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsHtml}
                    </tbody>
                </table>
            </div>
            
            <div style="border-top: 1px dashed var(--color-text-strong); margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <div style="display: flex; justify-content: space-between;">
                    <span>${__("Subtotal")} (VAT Incl.):</span>
                    <span>${formatPrice(order.subtotal)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--color-muted);">
                    <span>   VAT (16%):</span>
                    <span>${formatPrice(vatAmount)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--color-muted);">
                    <span>   Taxable Amount:</span>
                    <span>${formatPrice(taxableAmount)}</span>
                </div>
                ${
                  order.discount > 0
                    ? `
                <div style="display: flex; justify-content: space-between; color: var(--color-success);">
                    <span><i class="fas fa-trophy" style="color: var(--color-warning); margin-right: 5px;"></i> ${__("Tier Discount")}:</span>
                    <span>-${formatPrice(order.discount)}</span>
                </div>
                `
                    : ""
                }
                ${pointsRedemptionHtml}
                ${
                  order.tip > 0
                    ? `
                <div style="display: flex; justify-content: space-between;">
                    <span>${__("tip")}:</span>
                    <span>${formatPrice(order.tip)}</span>
                </div>
                `
                    : ""
                }
                <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 18px; margin-top: 10px; border-top: 1px solid var(--color-text-strong); padding-top: 10px;">
                    <span>${__("Total")}:</span>
                    <span>${formatPrice(finalTotal)}</span>
                </div>
                ${pointsEarnedHtml}
            </div>
            
            <div style="border-top: 1px dashed var(--color-text-strong); margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>${__("Payment Method")}:</strong> ${order.paymentMethod.toUpperCase()}</p>
                ${
                  order.tendered
                    ? `
                <p><strong>${__("Amount Tendered")}:</strong> ${formatPrice(order.tendered)}</p>
                <p><strong>${__("Change Due")}:</strong> ${formatPrice(order.change)}</p>
                `
                    : ""
                }
            </div>
            
            <div style="border-top: 1px dashed var(--color-text-strong); margin: 10px 0;"></div>
            
            <div style="text-align: center; font-size: 12px;">
                <p>${__("Thank You")}</p>
                <p>${escapeHtml(receiptFooter)}</p>
                <p style="font-size: 10px; color: var(--color-muted);">VAT (16%) included in menu prices</p>
                ${order.pointsUsed > 0 ? `<p style="color: var(--color-warning); margin-top: 8px;"> You saved ${formatPrice(order.pointsRedemption)} with loyalty points!</p>` : ""}
                ${order.customer && order.customer.pointsEarned > 0 ? `<p style="color: var(--color-success);"><i class="fas fa-star"></i> You earned ${order.customer.pointsEarned} loyalty points!</p>` : ""}
                <div style="margin-top: 10px;">******************</div>
            </div>
        </div>
    `;

  const printWindow = window.open("", "_blank", "width=400,height=600");
  if (printWindow) {
    printWindow.document.write(`
            <html>
                <head>
                    <title>${__("Receipt")} - ${__("Order Number")} ${order.id}</title>
                    <style>
                        /* Separate print document: repeat the palette. */
                        :root { --color-primary: #2563eb; --color-success: #16a34a; --color-danger: #dc2626; --color-warning: #d97706; --color-header: #f08a24; --color-sidebar: #1e293b; --color-sidebar-deep: #0f172a; --color-surface: #ffffff; --color-surface-page: #f8fafc; --color-surface-subtle: #fafbfc; --color-surface-muted: color-mix(in srgb, #e2e8f0 45%, #ffffff); --color-text: #1e293b; --color-text-strong: #0f172a; --color-muted: #64748b; --color-border: #e2e8f0; }
                        body { margin: 0; padding: 20px; font-family: 'Courier New', monospace; }
                        @media print {
                            body { margin: 0; padding: 0; }
                        }
                    </style>
                </head>
                <body>
                    ${receiptContent}
                    <script>
                        window.onload = function() {
                            setTimeout(function() {
                                window.print();
                                setTimeout(function() { window.close(); }, 500);
                            }, 100);
                        };
                    <\/script>
                </body>
            </html>
        `);
    printWindow.document.close();
  }
}

function enhanceRestaurantSettingsModal() {
  // Check if the receipt footer field already exists
  const modalBody = document.querySelector(
    "#restaurant-settings-modal .modal-body",
  );
  if (!modalBody) return;

  // Look for existing receipt footer field
  const existingFooter = document.getElementById("settings-receipt-footer");
  if (existingFooter) return;

  // Find the phone number field's parent to add the footer after it
  const phoneGroup = modalBody
    .querySelector("#settings-restaurant-phone")
    ?.closest(".form-group");
  if (phoneGroup) {
    const footerHtml = `
            <div class="form-group">
                <label>${__("Receipt Footer Message")}</label>
                <textarea id="settings-receipt-footer" rows="3" class="form-control" 
                    placeholder="${__("Thank you for dining with us!")}"></textarea>
                <small class="input-hint">${__("This message will appear at the bottom of receipts")}</small>
            </div>
        `;
    phoneGroup.insertAdjacentHTML("afterend", footerHtml);
  }
}

document.addEventListener("DOMContentLoaded", function () {
  // Enhance restaurant settings modal when settings tab becomes active
  const observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      if (
        mutation.target.id === "settings-tab" &&
        mutation.target.classList.contains("active")
      ) {
        setTimeout(enhanceRestaurantSettingsModal, 500);
      }
    });
  });

  const settingsTab = document.getElementById("settings-tab");
  if (settingsTab) {
    observer.observe(settingsTab, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  // Also load restaurant info on page load
  loadRestaurantInfoWithCache();
});

// Print kitchen ticket (called by the Kitchen Display card button and auto-print)
//
// Printing is a browser preview only: physical printer output is not verified.
// A station with its own printer_name prints there; a station with none uses
// the branch fallback printer. When the ticket has two or more stations and at
// least one printer is set, one preview opens per station, each with its
// station header and only its lines. With no printer at all, or with one
// station, the ticket prints once, exactly as before. This is a view of the
// same ticket: station_status and the derived status never change.
async function printKitchenTicket(order, customerNotes) {
  try {
    let normalized = order;
    if (typeof normalized === "string") {
      try {
        normalized = JSON.parse(normalized);
      } catch (e) {
        throw new Error("Invalid kitchen ticket data");
      }
    }
    if (!normalized || typeof normalized !== "object") {
      throw new Error("Missing kitchen ticket data");
    }
    let items = normalized.items;
    if (typeof items === "string") {
      try {
        items = JSON.parse(items);
      } catch (e) {
        items = [];
      }
    }
    if (!Array.isArray(items)) items = [];
    return await printKitchenTicketWithNotes(
      { ...normalized, items },
      customerNotes,
    );
  } catch (error) {
    console.error("Kitchen ticket print failed:", error);
    showNotification(
      "Could not print kitchen ticket: " +
        (error && error.message ? error.message : "unknown error"),
      "error",
    );
  }
}

window.printKitchenTicket = printKitchenTicket;

// Split the lines by station code. Returns null when a line has no station (an
// old ticket) or when every line belongs to the same station: those keep the
// old single-ticket behaviour.
function kitchenLinesByStation(items) {
  const map = new Map();
  for (const item of items || []) {
    if (!item) continue;
    const code = item.station_code || "";
    if (!code) return null;
    if (!map.has(code)) {
      map.set(code, {
        code,
        name: item.station_name || code,
        lines: [],
      });
    }
    map.get(code).lines.push(item);
  }
  if (map.size < 2) return null;
  return Array.from(map.values());
}

// The branch's stations and fallback printer, for the print routing only.
async function fetchKitchenPrinterConfig() {
  try {
    const response = await fetch("/api/kitchen-stations", {
      credentials: "include",
    });
    const data = await response.json();
    if (!data || !data.success) return null;
    return {
      stations: data.stations || [],
      fallback: String(data.fallback_printer || "").trim(),
    };
  } catch (error) {
    return null;
  }
}

// A station with no printer name uses the branch fallback printer.
function kitchenPrinterFor(station, fallback) {
  const name =
    station && station.printer_name ? String(station.printer_name).trim() : "";
  return name || String(fallback || "").trim();
}

// Print kitchen ticket
async function printKitchenTicketWithNotes(order, customerNotes) {
  const restaurant = await getRestaurantInfo();

  const rawTable = String(order.table || order.table_number || "").trim();
  const tableLower = rawTable.toLowerCase();
  let tableDisplay;
  if (tableLower === "takeout") {
    tableDisplay = "TAKEOUT";
  } else if (tableLower === "delivery") {
    tableDisplay = "DELIVERY";
  } else if (tableLower.startsWith("table ")) {
    tableDisplay = `DINE IN - ${rawTable}`;
  } else if (rawTable) {
    tableDisplay = `DINE IN - Table ${rawTable}`;
  } else {
    tableDisplay = "DINE IN";
  }

  let orderItems = order.items;
  if (typeof orderItems === "string") {
    try {
      orderItems = JSON.parse(orderItems);
    } catch (e) {
      orderItems = [];
    }
  }
  if (!Array.isArray(orderItems)) orderItems = [];

  // The parts to print. A station view passes order.station and keeps its
  // single station ticket; otherwise a multi-station ticket splits when at
  // least one printer (station printer or fallback) is configured.
  let parts = null;
  if (!order.station) {
    const groups = kitchenLinesByStation(orderItems);
    if (groups) {
      const config = await fetchKitchenPrinterConfig();
      if (config) {
        const resolved = groups.map((group) => {
          const station = config.stations.find((s) => s.code === group.code);
          return {
            stationName: (station && station.name) || group.name || group.code,
            printer: kitchenPrinterFor(station, config.fallback),
            lines: group.lines,
          };
        });
        if (resolved.some((part) => part.printer)) parts = resolved;
      }
    }
  }
  if (!parts) {
    parts = [
      {
        stationName: order.station || "",
        printer: order.printer || "",
        lines: orderItems,
      },
    ];
  }

  const orderLabel = order.order_number || order.orderNumber || order.id || "N/A";
  const staffName = order.staff || order.created_by || "unknown";
  const orderTime = order.time || new Date().toLocaleTimeString();
  const now = new Date();
  const dateStr = now.toLocaleDateString();

  // Add customer warnings to ticket
  const warningsHtml = customerNotes
    ? `
        <div style="background: var(--color-danger-soft); padding: 8px; margin: 10px 0; border-left: 4px solid var(--color-danger); border-radius: 4px;">
            <strong style="color: var(--color-danger);"><i class="fas fa-exclamation-triangle"></i> ${customerNotes}</strong>
        </div>
    `
    : "";

  for (const part of parts) {
    // Group items and keep their quantity. A size is its own line, and a
    // station keeps its own line too, so the cook never sees two portions as
    // one.
    const itemMap = new Map();
    part.lines.forEach((item) => {
      if (!item) return;
      const name = item.name || "Item";
      const variant_name = item.variant_name || null;
      const station_code = item.station_code || "";
      // A combo part keeps its own line, so the same dish sold plainly and
      // inside a combo never merges on paper.
      const combo_name = item.combo_name || null;
      const quantity = parseInt(item.quantity, 10) || 1;
      const key = `${name}|${variant_name || ""}|${station_code}|${combo_name || ""}`;
      if (itemMap.has(key)) {
        itemMap.get(key).quantity += quantity;
      } else {
        itemMap.set(key, { name, variant_name, quantity, combo_name });
      }
    });

    let itemsHtml = "";
    itemMap.forEach((item) => {
      itemsHtml += `<div style="font-size: 16px; margin-bottom: 8px;">
                        <strong>${item.quantity}x ${escapeHtml(orderLineLabel(item))}</strong>
                      </div>`;
    });

    const stationName = part.stationName || "";
    const printerName = part.printer || "";
    const timeStr = orderTime;

    const ticketContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 20px;"><i class="fas fa-fire"></i> KITCHEN TICKET</h2>
                <h3 style="margin: 5px 0; font-size: 16px;">${escapeHtml(restaurant.name || "Restaurant")}</h3>
                <div style="border-top: 2px solid var(--color-text-strong); margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>Order #:</strong> ${escapeHtml(String(orderLabel))}</p>
                <p><strong>${escapeHtml(tableDisplay)}</strong></p>
                <p><strong>Date:</strong> ${escapeHtml(dateStr)}</p>
                <p><strong>Time:</strong> ${escapeHtml(timeStr)}</p>
                <p><strong>Server:</strong> ${escapeHtml(staffName)}</p>
                ${stationName ? `<p><strong>Station:</strong> ${escapeHtml(stationName)}</p>` : ""}
                ${printerName ? `<p><strong>Printer:</strong> ${escapeHtml(printerName)}</p>` : ""}
            </div>
            
            ${warningsHtml}
            
            <div style="border-top: 1px dashed var(--color-text-strong); margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <h3 style="margin: 0 0 10px 0; font-size: 14px;">ITEMS TO PREPARE:</h3>
                ${itemsHtml}
            </div>
            
            <div style="border-top: 2px solid var(--color-text-strong); margin: 10px 0;"></div>
            
            <div style="text-align: center; font-size: 12px;">
                <p><i class="fas fa-fire" style="color: var(--color-danger);"></i> FIRE UP <i class="fas fa-fire" style="color: var(--color-danger);"></i></p>
                <p style="margin-top: 10px;">${escapeHtml(restaurant.name)}</p>
            </div>
        </div>
    `;

    const printWindow = window.open("", "_blank", "width=400,height=500");
    if (!printWindow) {
      showNotification(
        "Could not open the print window. Please allow pop-ups for this site.",
        "warning",
      );
      return;
    }
    {
      printWindow.document.write(`
            <html>
                <head>
                    <title>Kitchen Ticket - Order #${escapeHtml(String(orderLabel))}</title>
                    <style>
                        /* Separate print document: repeat the palette. */
                        :root { --color-primary: #2563eb; --color-success: #16a34a; --color-danger: #dc2626; --color-warning: #d97706; --color-header: #f08a24; --color-sidebar: #1e293b; --color-sidebar-deep: #0f172a; --color-surface: #ffffff; --color-surface-page: #f8fafc; --color-surface-subtle: #fafbfc; --color-surface-muted: color-mix(in srgb, #e2e8f0 45%, #ffffff); --color-text: #1e293b; --color-text-strong: #0f172a; --color-muted: #64748b; --color-border: #e2e8f0; }
                        body { margin: 0; padding: 20px; font-family: 'Courier New', monospace; }
                        @media print {
                            body { margin: 0; padding: 0; }
                        }
                    </style>
                </head>
                <body>
                    ${ticketContent}
                    <script>
                        window.onload = function() {
                            setTimeout(function() {
                                window.print();
                                setTimeout(function() { window.close(); }, 500);
                            }, 100);
                        };
                    <\/script>
                </body>
            </html>
        `);
      printWindow.document.close();
    }
  }
}
