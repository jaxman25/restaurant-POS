// =============================================
// CUSTOMER 360° PROFILE FUNCTIONS
// =============================================

// Global storage for customer 360 data
let currentCustomer360Data = null;

// Open Customer 360° Profile
async function openCustomer360(customerId) {
  console.log("Opening Customer 360° profile for ID:", customerId);

  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }

  document.body.classList.add("modal-open");

  const modal = document.getElementById("customer-360-modal");
  const content = document.getElementById("customer-360-content");

  if (!modal || !content) {
    console.error("Customer 360 modal elements not found");
    showNotification("Error loading customer profile", "error");
    return;
  }

  // Open through the manager so the profile lands above the modal it was
  // launched from. This used to pin the z-index to the base layer (10000), the
  // bottom of the stack, so opening a profile from the customer list put it
  // behind the list.
  ModalManager.open("customer-360-modal");

  // Prevent modal from closing when clicking inside content
  const modalContent = modal.querySelector(".modal-content");
  if (modalContent) {
    modalContent.addEventListener("click", function (e) {
      e.stopPropagation();
    });
  }

  content.innerHTML = `
        <div style="text-align: center; padding: 60px;">
            <i class="fas fa-spinner fa-spin" style="font-size: 48px; color: var(--color-primary);"></i>
            <p style="margin-top: 20px;">Loading customer profile...</p>
        </div>
    `;

  try {
    const [
      preferences,
      communications,
      feedback,
      notes,
      churnRisk,
      clvHistory,
      purchases,
      segmentInfo,
      loyalty,
    ] = await Promise.all([
      fetchCustomerPreferences(customerId),
      fetchCustomerCommunications(customerId),
      fetchCustomerFeedback(customerId),
      fetchCustomerNotes(customerId),
      fetchCustomerChurnRisk(customerId),
      fetchCustomerCLVHistory(customerId),
      fetchCustomerPurchaseHistory(customerId),
      fetchCustomerSegmentInfo(customerId),
      fetchCustomerLoyalty(customerId),
    ]);

    currentCustomer360Data = {
      customer,
      preferences,
      communications,
      feedback,
      notes,
      churnRisk,
      clvHistory,
      purchases,
      segmentInfo,
      loyalty,
    };

    renderEnhancedCustomer360Profile(currentCustomer360Data);
  } catch (error) {
    console.error("Error loading customer 360 data:", error);
    content.innerHTML = `
            <div style="text-align: center; padding: 60px;">
                <i class="fas fa-exclamation-triangle" style="font-size: 48px; color: var(--color-danger);"></i>
                <p style="margin-top: 20px;">Error loading customer profile. Please try again.</p>
                <button class="btn btn-primary" onclick="openCustomer360(${customerId})">Retry</button>
            </div>
        `;
  }
}

// Close Customer 360 Modal
function closeCustomer360Modal() {
  // The manager hides it, untracks it, and only restores page scrolling when no
  // other modal is open; clearing modal-open here re-enabled scrolling behind
  // the customer list.
  ModalManager.close("customer-360-modal");
  currentCustomer360Data = null;
}

// Fetch customer purchase history
async function fetchCustomerPurchaseHistory(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/purchases`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.purchases : [];
  } catch (error) {
    console.error("Error fetching purchases:", error);
    return [];
  }
}

// Fetch customer preferences
async function fetchCustomerPreferences(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/preferences`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.preferences : {};
  } catch (error) {
    console.error("Error fetching preferences:", error);
    return {};
  }
}

// Fetch the points statement: balance, lifetime points, tier and ledger rows.
async function fetchCustomerLoyalty(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/loyalty`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data : null;
  } catch (error) {
    console.error("Error fetching loyalty statement:", error);
    return null;
  }
}

// Fetch customer CLV history
async function fetchCustomerCLVHistory(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/clv-history`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.clv_history : [];
  } catch (error) {
    console.error("Error fetching CLV history:", error);
    return [];
  }
}

// Fetch customer segment info
async function fetchCustomerSegmentInfo(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/segment`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.segment : null;
  } catch (error) {
    console.error("Error fetching segment info:", error);
    return null;
  }
}

// Fetch customer communications
async function fetchCustomerCommunications(customerId) {
  try {
    const response = await fetch(
      `/api/customers/${customerId}/communications`,
      {
        credentials: "include",
      },
    );
    const data = await response.json();
    return data.success ? data.communications : [];
  } catch (error) {
    console.error("Error fetching communications:", error);
    return [];
  }
}

// Fetch customer feedback
async function fetchCustomerFeedback(customerId) {
  try {
    // Try to get from API first
    const response = await fetch(`/api/customers/${customerId}/feedback`, {
      credentials: "include",
    });
    const data = await response.json();
    if (data.success && data.feedback) {
      return data.feedback;
    }
  } catch (error) {
    console.error("Error fetching feedback:", error);
  }

  // Fallback to local
  const saved = localStorage.getItem(`customer_feedback_${customerId}`);
  return saved ? JSON.parse(saved) : [];
}

// Fetch customer notes
async function fetchCustomerNotes(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/notes`, {
      credentials: "include",
    });
    const data = await response.json();
    return data.success ? data.notes : [];
  } catch (error) {
    console.error("Error fetching notes:", error);
    const saved = localStorage.getItem(`customer_notes_${customerId}`);
    return saved ? JSON.parse(saved) : [];
  }
}

// Fetch customer churn risk
async function fetchCustomerChurnRisk(customerId) {
  try {
    const response = await fetch(`/api/customers/${customerId}/churn-risk`, {
      credentials: "include",
    });
    const data = await response.json();
    if (data.success) {
      return data.churn_risk;
    }
  } catch (error) {
    console.error("Error fetching churn risk:", error);
  }

  // Calculate locally
  return calculateChurnRisk(customerId);
}

// Calculate churn risk locally
function calculateChurnRisk(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) return null;

  const salesData = JSON.parse(localStorage.getItem("dailySales") || "[]");
  const customerSales = salesData.filter(
    (sale) =>
      sale.customer_name === customer.name ||
      sale.customer?.name === customer.name,
  );

  if (customerSales.length === 0) {
    return {
      risk_score: 0,
      risk_level: "low",
      days_since_last_visit: null,
      avg_visit_frequency: 0,
      recommendations: "New customer - encourage first return visit",
    };
  }

  // Sort by date
  customerSales.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const lastVisit = new Date(customerSales[0].timestamp);
  const today = new Date();
  const daysSinceLastVisit = Math.floor(
    (today - lastVisit) / (1000 * 60 * 60 * 24),
  );

  // Calculate average frequency
  if (customerSales.length >= 2) {
    const oldest = new Date(customerSales[customerSales.length - 1].timestamp);
    const totalDays = Math.floor((today - oldest) / (1000 * 60 * 60 * 24));
    const avgFrequency = totalDays / customerSales.length;

    let riskScore = 0;
    let riskLevel = "low";
    let recommendations = "";

    if (daysSinceLastVisit > avgFrequency * 2) {
      riskScore = Math.min(
        100,
        Math.floor((daysSinceLastVisit / avgFrequency) * 30),
      );
      if (riskScore > 70) {
        riskLevel = "high";
        recommendations = "Send re-engagement offer with discount";
      } else if (riskScore > 40) {
        riskLevel = "medium";
        recommendations = "Send personalized email with new menu items";
      } else {
        riskLevel = "low";
        recommendations = "Continue regular engagement";
      }
    } else {
      riskScore = Math.max(0, 30 - Math.floor(daysSinceLastVisit / 7) * 5);
      recommendations = "Customer is active - maintain good service";
    }

    return {
      risk_score: riskScore,
      risk_level: riskLevel,
      days_since_last_visit: daysSinceLastVisit,
      avg_visit_frequency: Math.round(avgFrequency),
      recommendations: recommendations,
    };
  }

  return {
    risk_score:
      daysSinceLastVisit > 60 ? 50 : daysSinceLastVisit > 30 ? 30 : 10,
    risk_level:
      daysSinceLastVisit > 60
        ? "medium"
        : daysSinceLastVisit > 30
          ? "low"
          : "low",
    days_since_last_visit: daysSinceLastVisit,
    avg_visit_frequency: 0,
    recommendations:
      daysSinceLastVisit > 30
        ? "Send welcome back offer"
        : "Regular customer - keep engaged",
  };
}

// Render Customer 360° Profile
function renderCustomer360Profile(data) {
  const {
    customer,
    preferences,
    communications,
    feedback,
    notes,
    churnRisk,
    purchaseHistory,
  } = data;

  const content = document.getElementById("customer-360-content");
  if (!content) return;

  const tier = getCustomerTier(customerTierPoints(customer));
  const tierClass =
    tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
  const avgOrderValue =
    customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

  // Calculate satisfaction score from feedback
  const satisfactionScore =
    feedback.length > 0
      ? (
          feedback.reduce((sum, f) => sum + (f.rating || 0), 0) /
          feedback.length
        ).toFixed(1)
      : "No ratings";

  // Get risk color
  const riskColor =
    churnRisk?.risk_level === "high"
      ? "var(--color-danger)"
      : churnRisk?.risk_level === "medium"
        ? "var(--color-warning)"
        : "var(--color-success)";

  content.innerHTML = `
        <div class="customer-360-container">
            <!-- Header Section -->
            <div class="customer-360-header" style="background: var(--color-primary); color: var(--color-surface); padding: 25px; border-radius: 12px; margin-bottom: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px;">
                    <div style="display: flex; align-items: center; gap: 20px;">
                        <div class="customer-avatar" style="width: 80px; height: 80px; background: rgba(255,255,255,0.2); border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                            <i class="fas fa-user" style="font-size: 40px;"></i>
                        </div>
                        <div>
                            <h2 style="margin: 0 0 5px 0;">${escapeHtml(customer.name)}</h2>
                            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                                <span class="tier-badge ${tierClass}" style="padding: 4px 12px;">${tier} Tier</span>
                                <span><i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "N/A")}</span>
                                <span><i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "N/A")}</span>
                                <span><i class="fas fa-calendar"></i> Member since: ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <button class="btn btn-sm btn-light" onclick="showAddCustomerNote(${customer.id})" style="background: var(--color-surface); color: var(--color-primary);">
                            <i class="fas fa-sticky-note"></i> Add Note
                        </button>
                        <button class="btn btn-sm btn-light" onclick="showCustomerFeedbackModal(${customer.id})" style="background: var(--color-surface); color: var(--color-primary);">
                            <i class="fas fa-star"></i> Add Feedback
                        </button>
                        <button class="btn btn-sm btn-light" onclick="openCustomerEditModal(${customer.id})" style="background: var(--color-surface); color: var(--color-primary);">
                          <i class="fas fa-edit"></i> Edit Profile
                        </button>
                    </div>
                </div>
            </div>
            
            <!-- Stats Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 20px;">
                <div class="stat-card" style="background: var(--color-primary); color: var(--color-surface);">
                    <div class="stat-value" style="font-size: 28px;">${formatPrice(customer.totalSpent || 0)}</div>
                    <div class="stat-label">Lifetime Value</div>
                </div>
                <div class="stat-card" style="background: var(--color-surface-muted);">
                    <div class="stat-value" style="font-size: 28px;">${customer.visitCount || 0}</div>
                    <div class="stat-label">Total Visits</div>
                </div>
                <div class="stat-card" style="background: var(--color-success-soft);">
                    <div class="stat-value" style="font-size: 28px;">${formatPrice(avgOrderValue)}</div>
                    <div class="stat-label">Avg Order Value</div>
                </div>
                <div class="stat-card" style="background: var(--color-warning-soft);">
                    <div class="stat-value" style="font-size: 28px;">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                    <div class="stat-label">Loyalty Points</div>
                </div>
                <div class="stat-card" style="background: ${riskColor}80;">
                    <div class="stat-value" style="font-size: 24px;">${churnRisk?.risk_level || "Unknown"}</div>
                    <div class="stat-label">Churn Risk</div>
                    ${churnRisk?.days_since_last_visit ? `<small>Last visit: ${churnRisk.days_since_last_visit} days ago</small>` : ""}
                </div>
                <div class="stat-card" style="background: var(--color-header);">
                    <div class="stat-value" style="font-size: 28px;">${feedback.length}</div>
                    <div class="stat-label">Reviews</div>
                    <small>Satisfaction: ${satisfactionScore}/5 <i class="fas fa-star"></i></small>
                </div>
            </div>
            
            <!-- Three Column Layout -->
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px;">
                <!-- Column 1: Preferences & Notes -->
                <div style="background: var(--color-surface); border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                    <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
                        <i class="fas fa-user-cog"></i> Preferences
                    </h4>
                    <div class="preferences-section" style="display: flex; flex-direction: column; gap: 10px; font-size: 13px;">
                        <p><strong><i class="fas fa-utensils"></i> Favorite Items:</strong> ${preferences?.favorite_items?.length ? preferences.favorite_items.map((i) => `<span class="badge-info">${escapeHtml(i)}</span>`).join(" ") : "Not specified"}</p>
                        <p><strong><i class="fas fa-tag"></i> Favorite Category:</strong> ${preferences?.favorite_category || "Not specified"}</p>
                        <p><strong><i class="fas fa-wheelchair"></i> Dietary Restrictions:</strong> ${preferences?.dietary_restrictions || "None"}</p>
                        <p><strong><i class="fas fa-chair"></i> Seating Preference:</strong> ${preferences?.seating_preference || "Not specified"}</p>
                        <p><strong><i class="fas fa-credit-card"></i> Preferred Payment:</strong> ${preferences?.preferred_payment_method || "Not specified"}</p>
                        <p><strong><i class="fas fa-envelope"></i> Newsletter Opt-in:</strong> ${preferences?.newsletter_opt_in ? 'Yes <i class="fas fa-check-circle" style="color: var(--color-success);" aria-hidden="true"></i>' : 'No <i class="fas fa-times-circle" style="color: var(--color-danger);" aria-hidden="true"></i>'}</p>
                        <p><strong><i class="fas fa-comment-dots"></i> Special Notes:</strong> ${preferences?.special_notes || "None"}</p>
                    </div>
                    
                    ${
                      notes && notes.length > 0
                        ? `
                    <div style="margin-top: 20px;">
                        <h4 style="margin: 0 0 10px 0; color: var(--color-text-strong);">
                            <i class="fas fa-sticky-note"></i> Staff Notes (${notes.length})
                        </h4>
                        <div style="max-height: 200px; overflow-y: auto;">
                            ${notes
                              .map(
                                (n) => `
                                <div style="background: var(--color-surface-subtle); padding: 10px; margin-bottom: 8px; border-radius: 8px; border-left: 3px solid var(--color-primary);">
                                    <div style="font-size: 12px; color: var(--color-muted);">
                                        <i class="fas fa-user"></i> ${escapeHtml(n.staff_name)} • ${new Date(n.visit_date).toLocaleDateString()}
                                        <span class="badge-secondary" style="font-size: 10px;">${escapeHtml(n.category || "general")}</span>
                                    </div>
                                    <p style="margin: 5px 0 0 0; font-size: 13px;">${escapeHtml(n.note)}</p>
                                </div>
                            `,
                              )
                              .join("")}
                        </div>
                    </div>
                    `
                        : '<p style="margin-top: 15px; color: var(--color-muted);"><i class="fas fa-info-circle"></i> No staff notes yet</p>'
                    }
                </div>
                
                <!-- Column 2: Purchase History & Preferences -->
                <div style="background: var(--color-surface); border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                    <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
                        <i class="fas fa-history"></i> Recent Purchases
                    </h4>
                    <div style="max-height: 300px; overflow-y: auto;">
                        ${
                          purchaseHistory && purchaseHistory.length > 0
                            ? `
                            <table style="width: 100%; font-size: 12px;">
                                <thead>
                                    <tr style="background: var(--color-surface-subtle);">
                                        <th style="padding: 8px; text-align: left;">Date</th>
                                        <th style="padding: 8px; text-align: right;">Amount</th>
                                        <th style="padding: 8px; text-align: right;">Running CLV</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${purchaseHistory
                                      .map(
                                        (p) => `
                                        <tr>
                                            <td style="padding: 6px 8px;">${new Date(p.date).toLocaleDateString()}</td>
                                            <td style="padding: 6px 8px; text-align: right;">${formatPrice(p.amount)}</td>
                                            <td style="padding: 6px 8px; text-align: right; font-weight: bold;">${formatPrice(p.running_clv)}</td>
                                        </tr>
                                    `,
                                      )
                                      .join("")}
                                </tbody>
                            </table>
                        `
                            : '<p style="color: var(--color-muted);">No purchase history</p>'
                        }
                    </div>
                    
                    ${
                      churnRisk
                        ? `
                    <div style="margin-top: 15px; padding: 10px; background: ${riskColor}10; border-radius: 8px; border-left: 3px solid ${riskColor};">
                        <h5 style="margin: 0 0 5px 0;"><i class="fas fa-chart-line"></i> Churn Risk Analysis</h5>
                        <p style="font-size: 12px; margin: 0;"><strong>Risk Score:</strong> ${churnRisk.risk_score || 0}%</p>
                        <p style="font-size: 12px; margin: 5px 0;"><strong>Recommendation:</strong> ${churnRisk.recommendations || "Monitor customer activity"}</p>
                    </div>
                    `
                        : ""
                    }
                </div>
                
                <!-- Column 3: Feedback & Communications -->
                <div style="background: var(--color-surface); border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                    <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
                        <i class="fas fa-star"></i> Customer Feedback
                    </h4>
                    <div style="max-height: 200px; overflow-y: auto;">
                        ${
                          feedback && feedback.length > 0
                            ? feedback
                                .map(
                                  (f) => `
                            <div style="background: var(--color-surface-subtle); padding: 10px; margin-bottom: 8px; border-radius: 8px;">
                                <div style="display: flex; justify-content: space-between;">
                                    <span style="color: var(--color-warning);">${"".repeat(f.rating)}${"".repeat(5 - f.rating)}</span>
                                    <span style="font-size: 11px; color: var(--color-muted);">${new Date(f.created_at).toLocaleDateString()}</span>
                                </div>
                                <p style="margin: 5px 0 0 0; font-size: 12px;">${escapeHtml(f.comment || "No comment")}</p>
                                <small style="color: var(--color-muted);">Category: ${escapeHtml(f.category || "overall")}</small>
                            </div>
                        `,
                                )
                                .join("")
                            : '<p style="color: var(--color-muted);">No feedback yet</p>'
                        }
                    </div>
                    
                    <h4 style="margin: 20px 0 10px 0; color: var(--color-text-strong);">
                        <i class="fas fa-bell"></i> Recent Communications
                    </h4>
                    <div style="max-height: 150px; overflow-y: auto;">
                        ${
                          communications && communications.length > 0
                            ? communications
                                .slice(0, 5)
                                .map(
                                  (c) => `
                            <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px; border-bottom: 1px solid var(--color-border);">
                                <div>
                                    <i class="fas ${c.type === "email" ? "fa-envelope" : c.type === "sms" ? "fa-sms" : "fa-bell"}"></i>
                                    <span style="font-size: 12px;">${escapeHtml(c.subject || c.type)}</span>
                                </div>
                                <div>
                                    <span class="badge-${c.status === "opened" ? "success" : "secondary"}" style="font-size: 10px;">${c.status}</span>
                                    <span style="font-size: 11px; margin-left: 8px;">${new Date(c.sent_at).toLocaleDateString()}</span>
                                </div>
                            </div>
                        `,
                                )
                                .join("")
                            : '<p style="color: var(--color-muted);">No communication history</p>'
                        }
                    </div>
                </div>
            </div>
            
            <!-- Churn Risk Chart -->
            <div style="margin-top: 20px; background: var(--color-surface); border-radius: 12px; padding: 15px; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
                <h4 style="margin: 0 0 15px 0; color: var(--color-text-strong);">
                    <i class="fas fa-chart-line"></i> Customer Lifetime Value (CLV) Progression
                </h4>
                <div style="height: 250px;">
                    <canvas id="customer-360-clv-chart"></canvas>
                </div>
            </div>
        </div>
    `;

  // Render CLV progression chart
  if (purchaseHistory && purchaseHistory.length > 0) {
    renderCustomer360CLVChart(purchaseHistory);
  }

  // Add styles for the modal
  addCustomer360Styles();
}

// Render CLV chart for 360 profile
function renderEnhancedCustomer360Profile(data) {
  const {
    customer,
    preferences,
    communications,
    feedback,
    notes,
    churnRisk,
    clvHistory,
    purchases,
    segmentInfo,
    loyalty,
  } = data;

  const content = document.getElementById("customer-360-content");
  if (!content) return;

  const tier = getCustomerTier(customerTierPoints(customer));
  const tierClass =
    tier === "Gold" ? "gold" : tier === "Silver" ? "silver" : "bronze";
  const avgOrderValue =
    customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0;

  // Calculate satisfaction score
  const satisfactionScore =
    feedback.length > 0
      ? (
          feedback.reduce((sum, f) => sum + (f.rating || 0), 0) /
          feedback.length
        ).toFixed(1)
      : "No ratings";

  const riskColor =
    churnRisk?.risk_level === "high"
      ? "var(--color-danger)"
      : churnRisk?.risk_level === "medium"
        ? "var(--color-warning)"
        : "var(--color-success)";

  // Tier icon based on tier. The icon takes the badge text color: its own paler
  // color fell below 3:1 on the badge tint.
  const tierIcon =
    tier === "Gold" ? '<i class="fas fa-trophy"></i>' : '<i class="fas fa-medal"></i>';

  content.innerHTML = `
        <div class="customer-360-container" onclick="event.stopPropagation()">
            <!-- Header -->
            <div class="customer-360-header" style="background: var(--color-primary); color: var(--color-surface); padding: 25px; border-radius: 12px; margin-bottom: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px;">
                    <div style="display: flex; align-items: center; gap: 20px;">
                        <div class="customer-avatar" style="width: 80px; height: 80px; background: rgba(255,255,255,0.2); border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                            <i class="fas fa-user" style="font-size: 40px;"></i>
                        </div>
                        <div>
                            <h2 style="margin: 0 0 5px 0;">${escapeHtml(customer.name)}</h2>
                            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                                <span class="tier-badge ${tierClass}" style="padding: 4px 12px;">${tierIcon} ${tier} Tier</span>
                                <span><i class="fas fa-phone"></i> ${escapeHtml(customer.phone || "N/A")}</span>
                                <span><i class="fas fa-envelope"></i> ${escapeHtml(customer.email || "N/A")}</span>
                                <span><i class="fas fa-calendar-alt"></i> Member since: ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <button class="btn btn-sm btn-light" onclick="showAddCustomerNote(${customer.id}); event.stopPropagation();" style="background: var(--color-surface); color: var(--color-primary);">
                            <i class="fas fa-sticky-note"></i> Add Note
                        </button>
                        <button class="btn btn-sm btn-light" onclick="showCustomerFeedbackModal(${customer.id}); event.stopPropagation();" style="background: var(--color-surface); color: var(--color-primary);">
                            <i class="fas fa-star"></i> Add Feedback
                        </button>
                        <button class="btn btn-sm btn-light" onclick="openCustomerEditModal(${customer.id}); event.stopPropagation();" style="background: var(--color-surface); color: var(--color-primary);">
                            <i class="fas fa-edit"></i> Edit Profile
                        </button>
                    </div>
                </div>
            </div>
            
            <!-- Tab Navigation -->
            <div class="tab-navigation" onclick="event.stopPropagation()">
                <button class="tab-btn-360 active" data-tab="overview" onclick="switch360Tab('overview', event)">
                    <i class="fas fa-chart-pie"></i> Overview
                </button>
                <button class="tab-btn-360" data-tab="purchases" onclick="switch360Tab('purchases', event)">
                    <i class="fas fa-shopping-cart"></i> Purchase History
                </button>
                <button class="tab-btn-360" data-tab="preferences" onclick="switch360Tab('preferences', event)">
                    <i class="fas fa-heart"></i> Preferences
                </button>
                <button class="tab-btn-360" data-tab="feedback" onclick="switch360Tab('feedback', event)">
                    <i class="fas fa-star"></i> Feedback
                </button>
                <button class="tab-btn-360" data-tab="notes" onclick="switch360Tab('notes', event)">
                    <i class="fas fa-sticky-note"></i> Staff Notes
                </button>
                <button class="tab-btn-360" data-tab="analytics" onclick="switch360Tab('analytics', event)">
                    <i class="fas fa-chart-line"></i> CLV Analytics
                </button>
            </div>
            
            <!-- Tab: Overview -->
            <div id="tab-overview" class="customer-360-tab active" onclick="event.stopPropagation()">
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-bottom: 20px;">
                    <div class="clv-stat-card clv-stat-card--primary">
                        <div class="clv-stat-label"><i class="fas fa-chart-line clv-stat-icon"></i> Lifetime Value</div>
                        <div class="clv-stat-value">${formatPrice(customer.totalSpent || 0)}</div>
                    </div>
                    <div class="clv-stat-card clv-stat-card--neutral">
                        <div class="clv-stat-label"><i class="fas fa-calendar-check clv-stat-icon"></i> Total Visits</div>
                        <div class="clv-stat-value">${customer.visitCount || 0}</div>
                    </div>
                    <div class="clv-stat-card clv-stat-card--success">
                        <div class="clv-stat-label"><i class="fas fa-chart-simple clv-stat-icon"></i> Avg Order Value</div>
                        <div class="clv-stat-value">${formatPrice(avgOrderValue)}</div>
                    </div>
                    <div class="clv-stat-card clv-stat-card--warning">
                        <div class="clv-stat-label"><i class="fas fa-star clv-stat-icon"></i> ${__("loyaltyPoints")}</div>
                        <div class="clv-stat-value" id="overview-loyalty-points">${(customer.loyaltyPoints || 0).toLocaleString()}</div>
                    </div>
                </div>
                
                <!-- Customer Info -->
                <div style="background: var(--color-surface-subtle); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
                    <h4 style="margin: 0 0 10px 0;"><i class="fas fa-info-circle"></i> Customer Information</h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 10px;">
                        <div><strong><i class="fas fa-phone"></i> Phone:</strong> ${escapeHtml(customer.phone || "Not provided")}</div>
                        <div><strong><i class="fas fa-envelope"></i> Email:</strong> ${escapeHtml(customer.email || "Not provided")}</div>
                        <div><strong><i class="fas fa-birthday-cake"></i> Birthday:</strong> ${customer.birthday ? new Date(customer.birthday).toLocaleDateString() : "Not provided"}</div>
                        <div><strong><i class="fas fa-calendar-alt"></i> Member Since:</strong> ${new Date(customer.createdAt || customer.created_at).toLocaleDateString()}</div>
                        <div><strong><i class="fas fa-tag"></i> Customer ID:</strong> #${customer.id}</div>
                        <div><strong><i class="fas fa-chart-line"></i> Customer Tier:</strong> ${tier}</div>
                    </div>
                </div>
                
                <!-- Points Statement -->
                <div id="customer-loyalty-statement" style="background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
                    ${renderLoyaltyStatement(loyalty)}
                </div>

                <!-- Churn Risk -->
                <div style="background: ${riskColor}15; border-radius: 12px; padding: 15px; border-left: 4px solid ${riskColor}; margin-bottom: 20px;">
                    <h4 style="margin: 0 0 10px 0;"><i class="fas fa-chart-line"></i> ${__("churnRiskTitle")}</h4>
                    ${
                      churnRisk
                        ? `<div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;">
                        <div>
                            <strong>${__("riskLevelLabel")}:</strong> <span style="color: ${riskColor};">${__(churnRisk.risk_level === "high" ? "riskHigh" : churnRisk.risk_level === "medium" ? "riskMedium" : "riskLow")}</span>
                            <span style="margin-left: 15px;"><strong>${__("riskScoreLabel")}:</strong> ${churnRisk.risk_score || 0}%</span>
                            <span style="margin-left: 15px;"><strong>${__("daysSinceLastVisit")}:</strong> ${churnRisk.days_since_last_visit ?? 0}</span>
                        </div>
                        <div class="recommendations" style="margin-top: 10px; font-size: 13px;">
                            <i class="fas fa-lightbulb"></i> <strong>${__("recommendationsLabel")}:</strong> ${escapeHtml(churnRisk.recommendations || "")}
                        </div>
                    </div>`
                        : `<p style="margin: 0; color: var(--color-muted);">${__("noSalesYet")}</p>`
                    }
                </div>
            </div>
            
            <!-- Tab: Purchase History -->
            <div id="tab-purchases" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="overflow-x: auto; max-height: 400px;">
                    <table class="data-table" style="width: 100%; border-collapse: collapse;">
                        <thead>
                            <tr style="background: var(--color-surface-subtle);">
                                <th style="padding: 10px; text-align: left;"><i class="fas fa-calendar"></i> Date</th>
                                <th style="padding: 10px; text-align: right;"><i class="fas fa-money-bill-wave"></i> Amount</th>
                                <th style="padding: 10px; text-align: center;"><i class="fas fa-receipt"></i> Items</th>
                                <th style="padding: 10px; text-align: center;"><i class="fas fa-credit-card"></i> Payment</th>
                                <th style="padding: 10px; text-align: right;"><i class="fas fa-chart-line"></i> Running CLV</th>
                            </tr>
                        </thead>
                        <tbody id="purchase-history-table">
                            ${renderPurchaseHistoryTable(purchases, clvHistory)}
                        </tbody>
                    </table>
                </div>
            </div>
            
            <!-- Tab: Preferences -->
            <div id="tab-preferences" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="background: var(--color-surface); border-radius: 12px; padding: 20px;">
                    ${
                      hasPermission("customers.edit")
                        ? `<div style="display: flex; justify-content: flex-end; margin-bottom: 15px;">
                        <button class="btn btn-primary btn-sm" onclick="openCustomerPreferencesModal(${customer.id}); event.stopPropagation();">
                            <i class="fas fa-edit"></i> ${__("editPreferences")}
                        </button>
                    </div>`
                        : ""
                    }
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px;">
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-heart"></i> Favorite Items</h4>
                            <div id="fav-items-list">
                                ${
                                  preferences.favorite_items &&
                                  preferences.favorite_items.length
                                    ? preferences.favorite_items
                                        .map(
                                          (i) =>
                                            `<span class="badge-info" style="display: inline-block; background: var(--color-primary-soft); color: var(--color-primary); padding: 4px 10px; border-radius: 12px; margin: 2px;"><i class="fas fa-utensils"></i> ${escapeHtml(i)}</span>`,
                                        )
                                        .join(" ")
                                    : '<p style="color: var(--color-muted);"><i class="fas fa-info-circle"></i> No favorite items recorded</p>'
                                }
                            </div>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-tag"></i> Favorite Category</h4>
                            <p>${preferences.favorite_category ? `<i class="fas fa-utensils"></i> ${escapeHtml(preferences.favorite_category)}` : '<span style="color: var(--color-muted);"><i class="fas fa-info-circle"></i> Not specified</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-wheelchair"></i> Dietary Restrictions</h4>
                            <p>${preferences.dietary_restrictions ? `<i class="fas fa-exclamation-triangle" style="color: var(--color-danger);"></i> ${escapeHtml(preferences.dietary_restrictions)}` : '<span style="color: var(--color-muted);"><i class="fas fa-check-circle"></i> None</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-chair"></i> Seating Preference</h4>
                            <p>${preferences.seating_preference ? `<i class="fas fa-chair"></i> ${escapeHtml(preferences.seating_preference)}` : '<span style="color: var(--color-muted);"><i class="fas fa-info-circle"></i> Not specified</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-credit-card"></i> Preferred Payment</h4>
                            <p>${preferences.preferred_payment_method ? `<i class="fas fa-credit-card"></i> ${escapeHtml(preferences.preferred_payment_method)}` : '<span style="color: var(--color-muted);"><i class="fas fa-info-circle"></i> Not specified</span>'}</p>
                        </div>
                        <div>
                            <h4 style="margin: 0 0 10px 0;"><i class="fas fa-envelope"></i> Newsletter Opt-in</h4>
                            <p>${preferences.newsletter_opt_in ? '<i class="fas fa-check-circle" style="color: var(--color-success);"></i> Yes' : '<i class="fas fa-times-circle" style="color: var(--color-danger);"></i> No'}</p>
                        </div>
                    </div>
                    <div style="margin-top: 20px;">
                        <h4 style="margin: 0 0 10px 0;"><i class="fas fa-comment-dots"></i> Special Notes</h4>
                        <p>${preferences.special_notes ? `<i class="fas fa-sticky-note"></i> ${escapeHtml(preferences.special_notes)}` : '<span style="color: var(--color-muted);"><i class="fas fa-info-circle"></i> No special notes</span>'}</p>
                    </div>
                </div>
            </div>
            
            <!-- Tab: Feedback -->
            <div id="tab-feedback" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="max-height: 400px; overflow-y: auto;">
                    ${renderFeedbackList(feedback)}
                </div>
            </div>
            
            <!-- Tab: Staff Notes -->
            <div id="tab-notes" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="margin-bottom: 15px;">
                    <button class="btn btn-primary btn-sm" onclick="showAddCustomerNote(${customer.id}); event.stopPropagation();">
                        <i class="fas fa-plus"></i> Add Note
                    </button>
                </div>
                <div style="max-height: 400px; overflow-y: auto;">
                    ${renderStaffNotesList(notes)}
                </div>
            </div>
            
            <!-- Tab: CLV Analytics -->
            <div id="tab-analytics" class="customer-360-tab" onclick="event.stopPropagation()">
                <div style="height: 300px; margin-bottom: 20px;">
                    <canvas id="clv-progression-chart-360"></canvas>
                </div>
                <div class="clv-insights" style="background: var(--color-success-soft); border-radius: 12px; padding: 15px;">
                    <h4 style="margin: 0 0 10px 0;"><i class="fas fa-lightbulb" style="color: var(--color-warning); margin-right: 10px;"></i> CLV Insights</h4>
                    <ul style="margin: 0; padding-left: 0; list-style: none;">
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-chart-line" style="color: var(--color-success); width: 22px;"></i>
                            <strong>Total lifetime value:</strong> ${formatPrice(customer.totalSpent || 0)}
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-chart-simple" style="color: var(--color-primary); width: 22px;"></i>
                            <strong>Average order value:</strong> ${formatPrice(avgOrderValue)}
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            ${
                              customerTierPoints(customer) >= 1000
                                ? '<i class="fas fa-trophy" style="color: var(--color-warning); width: 22px;"></i> Gold tier customer - 10% discount on all orders'
                                : customerTierPoints(customer) >= 500
                                  ? '<i class="fas fa-medal" style="color: var(--color-muted); width: 22px;"></i> Silver tier - 5% discount on all orders'
                                  : '<i class="fas fa-medal" style="color: var(--color-warning); width: 22px;"></i> Bronze tier - Keep spending to unlock discounts!'
                            }
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-bullseye" style="color: var(--color-danger); width: 22px;"></i>
                            ${calculateNextTierMessage(customerTierPoints(customer))}
                        </li>
                        <li style="margin-bottom: 10px; display: flex; align-items: center; gap: 10px;">
                            <i class="fas fa-star" style="color: var(--color-warning); width: 22px;"></i>
                            Customer satisfaction: ${satisfactionScore}/5 stars
                            ${satisfactionScore !== "No ratings" ? `<span style="margin-left: 5px;">${"".repeat(Math.floor(parseFloat(satisfactionScore)))}${"".repeat(5 - Math.floor(parseFloat(satisfactionScore)))}</span>` : ""}
                        </li>
                    </ul>
                </div>
            </div>
        </div>
    `;

  // Render CLV chart if data exists
  if (clvHistory && clvHistory.length > 0) {
    setTimeout(() => {
      renderCustomer360CLVChartEnhanced(clvHistory);
    }, 200);
  }
}

// Points statement block: totals plus the last 10 ledger rows.
function renderLoyaltyStatement(loyalty) {
  const heading = `<h4 style="margin: 0 0 10px 0;"><i class="fas fa-coins"></i> ${__("pointsStatement")}</h4>`;
  if (!loyalty) {
    return (
      heading +
      `<p style="margin: 0; color: var(--color-muted);">${__("pointsHistoryEmpty")}</p>`
    );
  }

  const tierLabels = {
    bronze: __("tierBronze"),
    silver: __("tierSilver"),
    gold: __("tierGold"),
  };
  const tierLabel = tierLabels[loyalty.tier] || loyalty.tier;
  const nextTierLabel = loyalty.next_tier
    ? `<div><strong>${__("nextTier")}:</strong> ${__("pointsToNextTier")
        .replace("{points}", String(loyalty.points_to_next_tier ?? 0))
        .replace("{tier}", tierLabels[loyalty.next_tier] || loyalty.next_tier)}</div>`
    : `<div><strong>${__("nextTier")}:</strong> ${__("highestTier")}</div>`;

  const reasonLabels = {
    earned: __("reasonEarned"),
    redeemed: __("reasonRedeemed"),
    adjustment: __("reasonAdjustment"),
  };
  const rows = (loyalty.transactions || []).slice(0, 10);
  const rowsHtml = rows.length
    ? rows
        .map((row) => {
          const delta = Number(row.delta) || 0;
          const sign = delta > 0 ? "+" : "";
          return `<tr>
            <td style="padding: 8px;">${row.date ? new Date(row.date).toLocaleString() : ""}</td>
            <td style="padding: 8px; text-align: right; font-weight: bold; color: ${delta < 0 ? "var(--color-danger)" : "var(--color-success)"};">${sign}${delta}</td>
            <td style="padding: 8px;">${escapeHtml(reasonLabels[row.reason] || row.reason || "")}</td>
            <td style="padding: 8px;">${row.order_id ? "#" + escapeHtml(String(row.order_id)) : "\u2014"}</td>
            <td style="padding: 8px;">${escapeHtml(row.staff || "")}</td>
            <td style="padding: 8px;">${escapeHtml(row.notes || "")}</td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="6" style="padding: 10px; color: var(--color-muted);">${__("pointsHistoryEmpty")}</td></tr>`;

  return `
    ${heading}
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 12px; font-size: 14px;">
        <div><strong>${__("pointsBalance")}:</strong> ${(loyalty.balance ?? 0).toLocaleString()}</div>
        <div><strong>${__("lifetimePoints")}:</strong> ${(loyalty.lifetime_points ?? 0).toLocaleString()}</div>
        <div><strong>${__("loyaltyTierLabel")}:</strong> ${escapeHtml(tierLabel)}</div>
        ${nextTierLabel}
    </div>
    <div style="overflow-x: auto;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead>
                <tr style="background: var(--color-surface-subtle);">
                    <th style="padding: 8px; text-align: left;">${__("pointsDate")}</th>
                    <th style="padding: 8px; text-align: right;">${__("pointsChange")}</th>
                    <th style="padding: 8px; text-align: left;">${__("pointsReason")}</th>
                    <th style="padding: 8px; text-align: left;">${__("pointsSale")}</th>
                    <th style="padding: 8px; text-align: left;">${__("pointsStaff")}</th>
                    <th style="padding: 8px; text-align: left;">${__("pointsNotes")}</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
        </table>
    </div>
  `;
}

// Re-read the loyalty statement and update an open 360 profile.
async function refreshCustomerLoyalty(customerId) {
  const loyalty = await fetchCustomerLoyalty(customerId);
  if (!loyalty) return;

  const customer = customers.find((c) => c.id === customerId);
  if (customer) {
    customer.loyaltyPoints = loyalty.balance;
    customer.lifetimePoints = loyalty.lifetime_points;
    saveCustomers();
  }

  if (currentCustomer360Data && currentCustomer360Data.customer.id === customerId) {
    currentCustomer360Data.loyalty = loyalty;
    currentCustomer360Data.customer.loyaltyPoints = loyalty.balance;
    currentCustomer360Data.customer.lifetimePoints = loyalty.lifetime_points;
    const block = document.getElementById("customer-loyalty-statement");
    if (block) block.innerHTML = renderLoyaltyStatement(loyalty);
    const pointsEl = document.getElementById("overview-loyalty-points");
    if (pointsEl) pointsEl.textContent = (loyalty.balance || 0).toLocaleString();
  }
}

// Adjust points dialog (opened from Customer Management).
function openPointsAdjustModal(customerId) {
  if (!hasPermission("customers.manage_points")) {
    showNotification("Access Denied", "error");
    return;
  }
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }
  document.getElementById("adjust-customer-id").value = customer.id;
  document.getElementById("adjust-customer-name").textContent = customer.name || "";
  document.getElementById("adjust-current-balance").value =
    (customer.loyaltyPoints || 0).toLocaleString() + " pts";
  document.getElementById("adjust-points-input").value = "";
  document.getElementById("adjust-points-note").value = "";
  clearPointsAdjustError();
  ModalManager.open("customer-points-adjust-modal");
}

function closePointsAdjustModal() {
  ModalManager.close("customer-points-adjust-modal");
}

function showPointsAdjustError(message) {
  const el = document.getElementById("adjust-points-error");
  if (!el) return;
  el.textContent = message;
  el.style.display = "block";
}

function clearPointsAdjustError() {
  const el = document.getElementById("adjust-points-error");
  if (!el) return;
  el.textContent = "";
  el.style.display = "none";
}

async function savePointsAdjustment() {
  const customerId = parseInt(
    document.getElementById("adjust-customer-id").value,
    10,
  );
  const raw = document.getElementById("adjust-points-input").value.trim();
  const note = document.getElementById("adjust-points-note").value.trim();

  if (!/^[+-]?\d+$/.test(raw)) {
    showPointsAdjustError(__("adjustDeltaRequired"));
    return;
  }
  const delta = parseInt(raw, 10);
  if (delta === 0) {
    showPointsAdjustError(__("adjustDeltaRequired"));
    return;
  }
  if (!note) {
    showPointsAdjustError(__("adjustNoteRequired"));
    return;
  }
  const customer = customers.find((c) => c.id === customerId);
  if (customer && (Number(customer.loyaltyPoints) || 0) + delta < 0) {
    showPointsAdjustError(__("adjustWouldBeNegative"));
    return;
  }

  const saveBtn = document.querySelector(
    "#customer-points-adjust-modal .btn-primary",
  );
  const originalText = saveBtn ? saveBtn.innerHTML : "";
  if (saveBtn) {
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    saveBtn.disabled = true;
  }

  try {
    const response = await fetch(`/api/customers/${customerId}/points-adjust`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ points: delta, notes: note }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      showPointsAdjustError(data.error || __("adjustFailed"));
      return;
    }
    closePointsAdjustModal();
    showNotification(__("pointsAdjusted"), "success");
    await refreshCustomerLoyalty(customerId);
    if (typeof refreshCustomers === "function") {
      await refreshCustomers();
      renderCustomersTable();
    }
  } catch (error) {
    console.error("Error adjusting points:", error);
    showPointsAdjustError(__("adjustFailed"));
  } finally {
    if (saveBtn) {
      saveBtn.innerHTML = originalText;
      saveBtn.disabled = false;
    }
  }
}

// Preferences edit dialog (opened from the 360 Preferences tab).
function openCustomerPreferencesModal(customerId) {
  const customer = customers.find((c) => c.id === customerId);
  if (!customer) {
    showNotification("Customer not found", "error");
    return;
  }
  const preferences =
    (currentCustomer360Data &&
      currentCustomer360Data.customer.id === customerId &&
      currentCustomer360Data.preferences) ||
    {};
  const items = Array.isArray(preferences.favorite_items)
    ? preferences.favorite_items
    : [];

  document.getElementById("pref-customer-id").value = customerId;
  document.getElementById("pref-favorite-items").value = items.join(", ");
  document.getElementById("pref-favorite-category").value =
    preferences.favorite_category || "";
  document.getElementById("pref-dietary-restrictions").value =
    preferences.dietary_restrictions || "";
  document.getElementById("pref-seating-preference").value =
    preferences.seating_preference || "";
  document.getElementById("pref-table-preference").value =
    preferences.table_preference || "";
  document.getElementById("pref-newsletter-opt-in").checked = !!preferences.newsletter_opt_in;
  document.getElementById("pref-sms-opt-in").checked = !!preferences.sms_opt_in;
  document.getElementById("pref-special-notes").value = preferences.special_notes || "";
  document.getElementById("pref-preferred-payment").value =
    preferences.preferred_payment_method || "";
  document.getElementById("pref-language").value = preferences.language || "en";
  clearPreferencesError();
  ModalManager.open("customer-preferences-modal");
}

function closeCustomerPreferencesModal() {
  ModalManager.close("customer-preferences-modal");
}

function showPreferencesError(message) {
  const el = document.getElementById("pref-error");
  if (!el) return;
  el.textContent = message;
  el.style.display = "block";
}

function clearPreferencesError() {
  const el = document.getElementById("pref-error");
  if (!el) return;
  el.textContent = "";
  el.style.display = "none";
}

async function saveCustomerPreferences() {
  const customerId = parseInt(
    document.getElementById("pref-customer-id").value,
    10,
  );
  const payload = {
    favorite_items: document
      .getElementById("pref-favorite-items")
      .value.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    favorite_category: document
      .getElementById("pref-favorite-category")
      .value.trim(),
    dietary_restrictions: document
      .getElementById("pref-dietary-restrictions")
      .value.trim(),
    seating_preference: document
      .getElementById("pref-seating-preference")
      .value.trim(),
    table_preference: document
      .getElementById("pref-table-preference")
      .value.trim(),
    newsletter_opt_in: document.getElementById("pref-newsletter-opt-in").checked,
    sms_opt_in: document.getElementById("pref-sms-opt-in").checked,
    special_notes: document.getElementById("pref-special-notes").value.trim(),
    preferred_payment_method: document
      .getElementById("pref-preferred-payment")
      .value.trim(),
    language: document.getElementById("pref-language").value || "en",
  };

  const saveBtn = document.querySelector(
    "#customer-preferences-modal .btn-primary",
  );
  const originalText = saveBtn ? saveBtn.innerHTML : "";
  if (saveBtn) {
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    saveBtn.disabled = true;
  }

  try {
    const response = await fetch(`/api/customers/${customerId}/preferences`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      showPreferencesError(data.error || __("preferencesSaveFailed"));
      return;
    }
    closeCustomerPreferencesModal();
    showNotification(__("preferencesSaved"), "success");
    if (
      currentCustomer360Data &&
      currentCustomer360Data.customer.id === customerId
    ) {
      currentCustomer360Data.preferences = data.preferences || payload;
      renderEnhancedCustomer360Profile(currentCustomer360Data);
      switch360Tab("preferences");
    }
  } catch (error) {
    console.error("Error saving preferences:", error);
    showPreferencesError(__("preferencesSaveFailed"));
  } finally {
    if (saveBtn) {
      saveBtn.innerHTML = originalText;
      saveBtn.disabled = false;
    }
  }
}

// Helper function for next tier message
function calculateNextTierMessage(points) {
  if (points < 500) {
    const needed = 500 - points;
    const spendNeeded = needed * 100;
    return `<i class="fas fa-rocket"></i> ${needed} more points to reach Silver tier (5% discount) - Spend about ${formatPrice(spendNeeded)} more!`;
  } else if (points < 1000) {
    const needed = 1000 - points;
    const spendNeeded = needed * 100;
    return `<i class="fas fa-rocket"></i> ${needed} more points to reach Gold tier (10% discount) - Spend about ${formatPrice(spendNeeded)} more!`;
  }
  return '<i class="fas fa-trophy" style="color: var(--color-warning);"></i> You\'ve reached the highest tier! Enjoy 10% off on all orders.';
}

function renderPurchaseHistoryTable(purchases, clvHistory) {
  if (!purchases || purchases.length === 0) {
    return '<tr><td colspan="5" class="empty-state-cell">No purchase history available</td></tr>';
  }

  // Create a map of purchase dates to CLV values
  const clvMap = {};
  if (clvHistory && clvHistory.length > 0) {
    clvHistory.forEach((item) => {
      const date = new Date(item.date).toLocaleDateString();
      clvMap[date] = item.clv;
    });
  }

  let html = "";
  purchases.forEach((p) => {
    const purchaseDate = new Date(
      p.purchase_date || p.date,
    ).toLocaleDateString();
    const runningClv = clvMap[purchaseDate] || p.running_clv || 0;
    html += `
            <tr>
                <td style="padding: 10px;">${purchaseDate}</td>
                <td style="padding: 10px; text-align: right; font-weight: bold;">${formatPrice(p.amount)}</td>
                <td style="padding: 10px; text-align: center;">${p.item_count || p.items?.length || "N/A"}</td>
                <td style="padding: 10px; text-align: center;">${p.payment_method || "Cash"}</td>
                <td style="padding: 10px; text-align: right; color: var(--color-success);">${formatPrice(runningClv)}</td>
            </tr>
        `;
  });
  return html;
}

function renderFeedbackList(feedback) {
  if (!feedback || feedback.length === 0) {
    return '<div class="empty-state">No feedback recorded</div>';
  }

  let html = "";
  feedback.forEach((f) => {
    const stars = "".repeat(f.rating) + "".repeat(5 - f.rating);
    html += `
            <div class="feedback-item" style="background: var(--color-surface-subtle); padding: 12px; margin-bottom: 10px; border-radius: 8px; border-left: 4px solid ${f.rating >= 4 ? "var(--color-success)" : f.rating <= 2 ? "var(--color-danger)" : "var(--color-warning)"};">
                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                    <span style="color: var(--color-warning); font-size: 14px;">${stars}</span>
                    <span style="font-size: 11px; color: var(--color-muted);">${new Date(f.created_at).toLocaleDateString()}</span>
                </div>
                <p style="margin: 5px 0; font-size: 13px;">${escapeHtml(f.comment || "No comment")}</p>
                <small style="color: var(--color-muted);">Category: ${escapeHtml(f.category || "general")}</small>
                ${f.response ? `<div style="margin-top: 8px; padding: 8px; background: var(--color-success-soft); border-radius: 6px;"><strong>Response:</strong> ${escapeHtml(f.response)}</div>` : ""}
            </div>
        `;
  });
  return html;
}

function renderStaffNotesList(notes) {
  if (!notes || notes.length === 0) {
    return '<div class="empty-state">No staff notes yet. Click "Add Note" to create one.</div>';
  }

  let html = "";
  notes.forEach((note) => {
    const categoryIcon =
      note.category === "allergy"
        ? ""
        : note.category === "special_occasion"
          ? ""
          : note.category === "preference"
            ? ""
            : note.category === "complaint"
              ? ""
              : "";

    const categoryClass =
      note.category === "allergy"
        ? "allergy"
        : note.category === "special_occasion"
          ? "special_occasion"
          : "";

    html += `
            <div class="note-item" style="background: var(--color-surface-subtle); padding: 12px; margin-bottom: 10px; border-radius: 8px; border-left: 3px solid ${note.category === "allergy" ? "var(--color-danger)" : note.category === "special_occasion" ? "var(--color-warning)" : "var(--color-primary)"};">
                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                    <span><i class="fas fa-user"></i> ${escapeHtml(note.staff_name || "Staff")}</span>
                    <span style="font-size: 11px; color: var(--color-muted);">${new Date(note.visit_date || note.created_at).toLocaleDateString()}</span>
                </div>
                <div style="margin-top: 8px; font-size: 13px;">
                    ${categoryIcon} ${escapeHtml(note.note)}
                </div>
                ${note.category ? `<small style="color: var(--color-muted); margin-top: 5px; display: block;">Category: ${escapeHtml(note.category)}</small>` : ""}
            </div>
        `;
  });
  return html;
}

function renderCustomer360CLVChartEnhanced(clvHistory) {
  const canvas = document.getElementById("clv-progression-chart-360");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  if (window.clvChart360) {
    window.clvChart360.destroy();
  }

  const labels = clvHistory.map((h) => new Date(h.date).toLocaleDateString());
  const data = clvHistory.map((h) => h.clv);

  window.clvChart360 = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Customer Lifetime Value (KSh)",
          data: data,
          borderColor: "var(--color-primary)",
          backgroundColor: "rgba(37, 99, 235, 0.1)",
          borderWidth: 3,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "var(--color-primary)",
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
            label: (context) => `CLV: ${formatPrice(context.raw)}`,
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
            callback: (v) => formatPrice(v),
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

function switch360Tab(tabName, event) {
  // Prevent event bubbling to parent modal
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }

  console.log("Switching to tab:", tabName);

  // Update tab buttons
  document.querySelectorAll(".tab-btn-360").forEach((btn) => {
    btn.classList.remove("active");
  });

  const activeBtn = document.querySelector(
    `.tab-btn-360[data-tab="${tabName}"]`,
  );
  if (activeBtn) {
    activeBtn.classList.add("active");
  }

  // Update tab content
  document.querySelectorAll(".customer-360-tab").forEach((tab) => {
    tab.classList.remove("active");
  });

  const activeTab = document.getElementById(`tab-${tabName}`);
  if (activeTab) {
    activeTab.classList.add("active");
  }
}

// Show add customer note modal
function showAddCustomerNote(customerId) {
  // First, ensure any open modals are properly layered
  const noteModal = document.getElementById("customer-note-modal");
  if (noteModal) {
    noteModal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(noteModal);
  }

  document.getElementById("note-customer-id").value = customerId;
  document.getElementById("customer-note-text").value = "";
  document.getElementById("customer-note-category").value = "general";
}

function closeCustomerNoteModal() {
  const modal = document.getElementById("customer-note-modal");
  if (modal) {
    modal.style.display = "none";
  }
}

// Save customer note
async function saveCustomerNote() {
  const customerId = document.getElementById("note-customer-id").value;
  const note = document.getElementById("customer-note-text").value.trim();
  const category = document.getElementById("customer-note-category").value;

  if (!note) {
    showNotification("Please enter a note", "error");
    return;
  }

  const staffName = currentUser?.name || "System";

  // Save to API
  try {
    const response = await fetch(`/api/customers/${customerId}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        note: note,
        category: category,
        staff_name: staffName,
      }),
    });

    const data = await response.json();
    if (data.success) {
      closeCustomerNoteModal();
      showNotification("Note added successfully", "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    // Fallback to localStorage
    const newNote = {
      id: Date.now(),
      customer_id: parseInt(customerId),
      staff_name: staffName,
      note: note,
      category: category,
      visit_date: new Date().toISOString(),
    };
    const existingNotes = JSON.parse(
      localStorage.getItem(`customer_notes_${customerId}`) || "[]",
    );
    existingNotes.unshift(newNote);
    localStorage.setItem(
      `customer_notes_${customerId}`,
      JSON.stringify(existingNotes),
    );
    closeCustomerNoteModal();
    showNotification("Note saved locally", "warning");
  }

  // Refresh the 360 modal if open
  if (
    currentCustomer360Data &&
    currentCustomer360Data.customer.id === parseInt(customerId)
  ) {
    await openCustomer360(parseInt(customerId));
  }
}

// Show customer feedback modal
function showCustomerFeedbackModal(customerId) {
  // First, ensure any open modals are properly layered
  const feedbackModal = document.getElementById("customer-feedback-modal");
  if (feedbackModal) {
    feedbackModal.style.display = "flex";
    // Layer above any currently open modals
    bringModalToFront(feedbackModal);
  }

  document.getElementById("feedback-customer-id").value = customerId;
  document.getElementById("feedback-order-id").value = "";
  document.getElementById("feedback-rating").value = "0";
  document.getElementById("feedback-comment").value = "";
  document.getElementById("feedback-category").value = "overall";

  // Reset star ratings
  const stars = document.querySelectorAll(
    "#customer-feedback-modal .rating-input i",
  );
  if (stars) {
    stars.forEach((star) => {
      star.className = "far fa-star";
      star.style.color = "var(--color-muted)";
    });
  }
}

function closeCustomerFeedbackModal() {
  const modal = document.getElementById("customer-feedback-modal");
  if (modal) {
    modal.style.display = "none";
  }
}

// Set rating for feedback
function setRating(rating) {
  document.getElementById("feedback-rating").value = rating;

  document
    .querySelectorAll("#customer-feedback-modal .rating-input i")
    .forEach((star, index) => {
      if (index < rating) {
        star.className = "fas fa-star";
        star.style.color = "var(--color-warning)";
      } else {
        star.className = "far fa-star";
        star.style.color = "var(--color-muted)";
      }
    });
}

// Save customer feedback
async function saveCustomerFeedback() {
  const customerId = document.getElementById("feedback-customer-id").value;
  const rating = parseInt(document.getElementById("feedback-rating").value);
  const comment = document.getElementById("feedback-comment").value.trim();
  const category = document.getElementById("feedback-category").value;
  const orderId = document.getElementById("feedback-order-id").value;

  if (rating === 0) {
    showNotification("Please select a rating", "error");
    return;
  }

  const feedbackData = {
    rating: rating,
    comment: comment,
    category: category,
    order_id: orderId || null,
  };

  // Try saving to API first, fall back to localStorage
  try {
    const response = await fetch(`/api/customers/${customerId}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(feedbackData),
    });
    const data = await response.json();
    if (data.success) {
      console.log(`\u2705 Feedback saved to database for customer ${customerId}`);
    } else {
      throw new Error(data.error || "API save failed");
    }
  } catch (error) {
    console.error("API save failed, falling back to localStorage:", error);
    // Fallback: save to localStorage
    const newFeedback = {
      id: Date.now(),
      customer_id: parseInt(customerId),
      ...feedbackData,
      created_at: new Date().toISOString(),
    };
    const existingFeedback = JSON.parse(
      localStorage.getItem(`customer_feedback_${customerId}`) || "[]",
    );
    existingFeedback.unshift(newFeedback);
    localStorage.setItem(
      `customer_feedback_${customerId}`,
      JSON.stringify(existingFeedback),
    );
  }

  closeCustomerFeedbackModal();
  showNotification("Thank you for your feedback!", "success");

  // Refresh the 360 modal if open
  if (
    currentCustomer360Data &&
    currentCustomer360Data.customer.id === parseInt(customerId)
  ) {
    await openCustomer360(parseInt(customerId));
  }
}

// Export Customer 360 report
function exportCustomer360Report() {
  if (!currentCustomer360Data) return;

  const { customer, preferences, feedback, notes, churnRisk, purchaseHistory } =
    currentCustomer360Data;

  const report = {
    exportDate: new Date().toISOString(),
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      totalSpent: customer.totalSpent,
      loyaltyPoints: customer.loyaltyPoints,
      lifetimePoints: customer.lifetimePoints,
      visitCount: customer.visitCount,
      memberSince: customer.createdAt || customer.created_at,
    },
    preferences: preferences,
    feedback: feedback,
    staffNotes: notes,
    churnRisk: churnRisk,
    purchaseHistory: purchaseHistory,
    summary: {
      avgOrderValue:
        customer.visitCount > 0 ? customer.totalSpent / customer.visitCount : 0,
      tier: getCustomerTier(customerTierPoints(customer)),
      satisfactionScore:
        feedback.length > 0
          ? (
              feedback.reduce((sum, f) => sum + (f.rating || 0), 0) /
              feedback.length
            ).toFixed(1)
          : "No ratings",
    },
  };

  const blob = new Blob([JSON.stringify(report, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `customer-360-${customer.name.replace(/\s/g, "_")}-${new Date().toISOString().split("T")[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);

  showNotification("Customer 360 report exported", "success");
}

// Print Customer 360 report
function printCustomer360Report() {
  const content = document.getElementById("customer-360-content");
  if (!content) return;

  const printWindow = window.open("", "_blank", "width=1000,height=800");
  if (!printWindow) {
    showNotification("Please allow pop-ups for this site", "warning");
    return;
  }

  printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Customer 360° Report</title>
            <style>
                /* Separate print document: repeat the palette. */
                :root { --color-primary: #2563eb; --color-success: #16a34a; --color-danger: #dc2626; --color-warning: #d97706; --color-header: #f08a24; --color-sidebar: #1e293b; --color-sidebar-deep: #0f172a; --color-surface: #ffffff; --color-surface-page: #f8fafc; --color-surface-subtle: #fafbfc; --color-surface-muted: color-mix(in srgb, #e2e8f0 45%, #ffffff); --color-text: #1e293b; --color-text-strong: #0f172a; --color-muted: #64748b; --color-border: #e2e8f0; }
                body { font-family: Arial, sans-serif; margin: 40px; }
                h1 { color: var(--color-text-strong); border-bottom: 2px solid var(--color-primary); padding-bottom: 10px; }
                .header { text-align: center; margin-bottom: 30px; }
                .section { margin-bottom: 30px; page-break-inside: avoid; }
                .section h2 { background: var(--color-surface-subtle); padding: 10px; border-left: 4px solid var(--color-primary); }
                table { width: 100%; border-collapse: collapse; margin: 10px 0; }
                th, td { padding: 8px; border: 1px solid var(--color-border); text-align: left; }
                th { background: var(--color-sidebar); color: var(--color-surface); }
                .footer { margin-top: 40px; text-align: center; color: var(--color-muted); font-size: 12px; }
                @media print {
                    body { margin: 20px; }
                    button { display: none; }
                }
            </style>
        </head>
        <body>
            <div class="header">
                <h1>Customer 360° Profile Report</h1>
                <p>Generated on: ${new Date().toLocaleString()}</p>
            </div>
            <div class="section">
                ${content.innerHTML}
            </div>
            <div class="footer">
                <p>${document.getElementById("restaurant-name-display")?.textContent || "Restaurant POS"}</p>
                <p>Customer 360° Profile - Complete Customer View</p>
            </div>
        </body>
        </html>
    `);
  printWindow.document.close();
  printWindow.print();
}

// Add CSS for customer 360
function addCustomer360Styles() {
  if (document.getElementById("customer-360-styles")) return;

  const style = document.createElement("style");
  style.id = "customer-360-styles";
  style.textContent = `
        .customer-360-header {
            background: var(--color-primary);
        }
        .customer-360-container .stat-card {
            background: var(--color-surface);
            border-radius: 12px;
            padding: 15px;
            text-align: center;
            box-shadow: 0 2px 8px rgba(0,0,0,0.08);
        }
        .customer-360-container .badge-info {
            background: var(--color-primary-soft);
            color: var(--color-primary);
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
            display: inline-block;
            margin: 2px;
        }
        .customer-360-container .badge-secondary {
            background: var(--color-border);
            color: var(--color-muted);
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 11px;
        }
        .customer-360-container .badge-success {
            background: var(--color-success-soft);
            color: var(--color-success);
        }
        .rating-input i {
            cursor: pointer;
            transition: all 0.2s;
        }
        .rating-input i:hover {
            transform: scale(1.2);
        }
    `;
  document.head.appendChild(style);
}

// Update the customer management table to include 360° button
function updateCustomersTableWith360() {
  // Override the renderCustomersTable function to add 360 button
  const originalRender = window.renderCustomersTable;
  window.renderCustomersTable = function () {
    originalRender();

    // Add 360 button to each row
    setTimeout(() => {
      const rows = document.querySelectorAll("#customers-table-body tr");
      rows.forEach((row) => {
        const actionsCell = row.querySelector(".action-buttons");
        if (actionsCell && !actionsCell.querySelector(".customer-360-btn")) {
          const customerLink = row.querySelector(
            "td:first-child .customer-name",
          );
          if (customerLink) {
            // Try to extract customer ID from onclick or data attribute
            const editBtn = actionsCell.querySelector(".btn-primary");
            if (editBtn) {
              const onclickAttr = editBtn.getAttribute("onclick");
              const match = onclickAttr?.match(/editCustomer\((\d+)\)/);
              if (match) {
                const customerId = match[1];
                const btn360 = document.createElement("button");
                btn360.className = "btn-sm btn-info customer-360-btn";
                btn360.setAttribute("data-customer-id", customerId);
                btn360.setAttribute(
                  "onclick",
                  `openCustomer360(${customerId})`,
                );
                btn360.innerHTML = '<i class="fas fa-chart-pie"></i> 360°';
                btn360.title = "View Complete Customer Profile";
                actionsCell.insertBefore(btn360, editBtn.nextSibling);
              }
            }
          }
        }
      });
    }, 100);
  };
}

// Call this after DOM loads
document.addEventListener("DOMContentLoaded", function () {
  setTimeout(updateCustomersTableWith360, 1000);
});


function openCustomerEditModal(customerId) {
  // Find the customer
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
  document.getElementById("customer-modal-title").textContent = "Edit Customer";

  // Get the customer modal
  const modal = document.getElementById("customer-modal");
  if (modal) {
    // Layer on top of the 360 modal
    modal.style.display = "flex";
    bringModalToFront(modal);

    // Add a class to identify this modal came from 360 view
    modal.setAttribute("data-from-360", "true");
  }

  // Prevent any user modal from opening
  const userModal = document.getElementById("user-management-modal");
  const editUserModal = document.getElementById("edit-user-modal");
  if (userModal && userModal.style.display === "flex") {
    userModal.style.display = "none";
  }
  if (editUserModal && editUserModal.style.display === "flex") {
    editUserModal.style.display = "none";
  }
}

// Also update the closeCustomerModal function to handle returning to 360
const originalCloseCustomerModal = window.closeCustomerModal;
window.closeCustomerModal = function () {
  const modal = document.getElementById("customer-modal");
  const from360 = modal?.getAttribute("data-from-360") === "true";

  if (modal) {
    modal.style.display = "none";
    modal.removeAttribute("data-from-360");
  }

  // If this came from 360 modal, keep the 360 modal open
  // Don't call any other close functions

  // Clear form
  document.getElementById("customer-id").value = "";
  document.getElementById("customer-name").value = "";
  document.getElementById("customer-phone").value = "";
  document.getElementById("customer-email").value = "";
  document.getElementById("customer-birthday").value = "";
};

// =============================================
// CUSTOMER NOTES PANEL - POS INTEGRATION
// =============================================

// Toggle customer notes panel when customer is selected
function toggleCustomerNotesPanel() {
  const panel = document.getElementById("customer-notes-panel");
  if (panel) {
    if (panel.style.display === "none" || panel.style.display === "") {
      panel.style.display = "block";
    } else {
      panel.style.display = "none";
    }
  }
}

function showNotesPanel() {
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "block";
}

function hideNotesPanel() {
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "none";
}

// Load customer notes and preferences when customer is selected
async function loadCustomerNotesAndPreferences(customerId) {
  try {
    // Fetch customer preferences
    const prefResponse = await fetch(
      `/api/customers/${customerId}/preferences`,
      {
        credentials: "include",
      },
    );
    const prefData = await prefResponse.json();

    // Fetch recent notes
    const notesResponse = await fetch(`/api/customers/${customerId}/notes`, {
      credentials: "include",
    });
    const notesData = await notesResponse.json();

    // Fetch feedback/warnings
    const feedbackResponse = await fetch(
      `/api/customers/${customerId}/feedback`,
      {
        credentials: "include",
      },
    );
    const feedbackData = await feedbackResponse.json();

    renderCustomerNotesPanel(
      customerId,
      prefData.preferences || {},
      notesData.notes || [],
      feedbackData.feedback || [],
    );
  } catch (error) {
    console.error("Error loading customer notes:", error);
    // Try localStorage fallback
    loadLocalCustomerNotes(customerId);
  }
}

// Load from localStorage fallback
function loadLocalCustomerNotes(customerId) {
  const preferences = JSON.parse(
    localStorage.getItem(`customer_preferences_${customerId}`) || "{}",
  );
  const notes = JSON.parse(
    localStorage.getItem(`customer_notes_${customerId}`) || "[]",
  );
  const feedback = JSON.parse(
    localStorage.getItem(`customer_feedback_${customerId}`) || "[]",
  );

  renderCustomerNotesPanel(customerId, preferences, notes, feedback);
}

// Render the customer notes panel
function renderCustomerNotesPanel(customerId, preferences, notes, feedback) {
  const warningsContainer = document.getElementById("customer-warnings");
  const preferencesContainer = document.getElementById("customer-preferences");
  const notesList = document.getElementById("recent-notes-list");

  // Show panel
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "block";

  // Render Warnings (Allergies, Dietary Restrictions)
  let warningsHtml = "";
  if (preferences.dietary_restrictions) {
    warningsHtml += `
            <div class="warning-item">
                <i class="fas fa-exclamation-triangle"></i>
                <span><strong>Dietary:</strong> ${escapeHtml(preferences.dietary_restrictions)}</span>
            </div>
        `;
  }

  // Check feedback for negative patterns
  const negativeFeedback = feedback.filter((f) => f.rating <= 2);
  if (negativeFeedback.length > 0) {
    warningsHtml += `
            <div class="warning-item">
                <i class="fas fa-frown"></i>
                <span><strong>Recent complaints:</strong> ${negativeFeedback.length} low ratings</span>
            </div>
        `;
  }

  // Check for allergies
  if (preferences.allergies) {
    warningsHtml += `
            <div class="warning-item">
                <i class="fas fa-allergies"></i>
                <span><strong>Allergies:</strong> ${escapeHtml(preferences.allergies)}</span>
            </div>
        `;
  }

  warningsContainer.innerHTML =
    warningsHtml ||
    '<div class="warning-item" style="opacity: 0.6;"><i class="fas fa-check-circle"></i> No active warnings</div>';

  // Render Preferences
  let preferencesHtml = "";

  if (preferences.favorite_items && preferences.favorite_items.length > 0) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-heart"></i>
                <span><strong>Favorites:</strong> ${preferences.favorite_items.slice(0, 3).map(escapeHtml).join(", ")}</span>
            </div>
        `;
  }

  if (preferences.favorite_category) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-utensils"></i>
                <span><strong>Loves:</strong> ${escapeHtml(preferences.favorite_category)}</span>
            </div>
        `;
  }

  if (preferences.seating_preference) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-chair"></i>
                <span><strong>Seating:</strong> ${escapeHtml(preferences.seating_preference)}</span>
            </div>
        `;
  }

  if (preferences.special_notes) {
    preferencesHtml += `
            <div class="preference-item">
                <i class="fas fa-comment-dots"></i>
                <span><strong>Special:</strong> ${escapeHtml(preferences.special_notes)}</span>
            </div>
        `;
  }

  preferencesContainer.innerHTML =
    preferencesHtml ||
    '<div class="preference-item" style="opacity: 0.6;"><i class="fas fa-info-circle"></i> No special preferences</div>';

  // Render Recent Notes
  let notesHtml = "";
  const recentNotes = notes.slice(0, 5);

  if (recentNotes.length === 0) {
    notesHtml =
      '<div class="empty-state empty-state--compact">No notes yet. Add a note above.</div>';
  } else {
    recentNotes.forEach((note) => {
      const categoryClass =
        note.category === "allergy"
          ? "allergy"
          : note.category === "special_occasion"
            ? "special_occasion"
            : "";

      const categoryIcon =
        note.category === "allergy"
          ? ""
          : note.category === "special_occasion"
            ? ""
            : note.category === "preference"
              ? ""
              : note.category === "complaint"
                ? ""
                : "";

      notesHtml += `
                <div class="recent-note-item ${categoryClass}">
                    <div class="note-meta">
                        <span><i class="fas fa-user"></i> ${escapeHtml(note.staff_name || "Staff")}</span>
                        <span>${new Date(note.visit_date || note.created_at).toLocaleDateString()}</span>
                    </div>
                    <div class="note-text">
                        ${categoryIcon} ${escapeHtml(note.note)}
                    </div>
                </div>
            `;
    });
  }

  notesList.innerHTML = notesHtml;
}

// Save quick note from POS panel
async function saveQuickCustomerNote() {
  if (!selectedCustomer) {
    showNotification("No customer selected", "warning");
    return;
  }

  const noteText = document.getElementById("quick-note-text").value.trim();
  const category = document.getElementById("quick-note-category").value;

  if (!noteText) {
    showNotification("Please enter a note", "error");
    return;
  }

  const staffName = currentUser?.name || "System";

  try {
    const response = await fetch(
      `/api/customers/${selectedCustomer.id}/notes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          note: noteText,
          category: category,
          staff_name: staffName,
        }),
      },
    );

    const data = await response.json();

    if (data.success) {
      // Clear input
      document.getElementById("quick-note-text").value = "";

      // Reload notes
      await loadCustomerNotesAndPreferences(selectedCustomer.id);

      showNotification("Note added successfully", "success");
    } else {
      throw new Error(data.error);
    }
  } catch (error) {
    console.error("Error saving note:", error);

    // Fallback to localStorage
    const existingNotes = JSON.parse(
      localStorage.getItem(`customer_notes_${selectedCustomer.id}`) || "[]",
    );
    const newNote = {
      id: Date.now(),
      customer_id: selectedCustomer.id,
      staff_name: staffName,
      note: noteText,
      category: category,
      visit_date: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    existingNotes.unshift(newNote);
    localStorage.setItem(
      `customer_notes_${selectedCustomer.id}`,
      JSON.stringify(existingNotes),
    );

    document.getElementById("quick-note-text").value = "";
    loadLocalCustomerNotes(selectedCustomer.id);
    showNotification("Note saved locally", "warning");
  }
}

// Quick add note (called from panel)
function addQuickCustomerNote() {
  document.getElementById("quick-note-text").focus();
}

// Open customer 360 from POS
function openCustomer360FromPOS() {
  if (selectedCustomer) {
    openCustomer360(selectedCustomer.id);
  } else {
    showNotification("No customer selected", "warning");
  }
}

// Update selectCustomer to load notes
const enhancedSelectCustomer = window.selectCustomer;
window.selectCustomer = function (customerId) {
  enhancedSelectCustomer(customerId);

  if (selectedCustomer) {
    // Load notes and preferences asynchronously
    setTimeout(() => {
      loadCustomerNotesAndPreferences(selectedCustomer.id);
    }, 100);
  }
};

// Update removeCustomer to hide notes panel
const originalRemoveCustomer = window.removeCustomer;
window.removeCustomer = function () {
  originalRemoveCustomer();

  // Hide notes panel
  const panel = document.getElementById("customer-notes-panel");
  if (panel) panel.style.display = "none";
};

// Display loyalty tier info in cart
function updateLoyaltyTierDisplay() {
  if (!selectedCustomer) return;

  const points = customerTierPoints(selectedCustomer);
  const tier = getCustomerTier(points);
  const discount = calculateLoyaltyDiscount() * 100;

  const tierDisplayHtml = `
        <div class="loyalty-tier-badge" style="display: flex; align-items: center; gap: 8px; padding: 5px 10px; background: var(--color-surface-subtle); border-radius: 20px; margin-top: 5px;">
            <span class="tier-badge ${tier.toLowerCase()}">${tier}</span>
            <span style="font-size: 12px;">${discount}% off this order</span>
            <span style="font-size: 11px; color: var(--color-muted);">(${points} pts)</span>
        </div>
    `;

  const existingBadge = document.querySelector(".loyalty-tier-badge");
  if (existingBadge) existingBadge.remove();

  // Keep tier info inside the picker modal, never in the order panel.
  const modalBody = document.querySelector("#pos-customer-modal .modal-body");
  if (modalBody) {
    modalBody.insertAdjacentHTML("beforeend", tierDisplayHtml);
  }
}

// =============================================
// SIDEBAR TOGGLE
// =============================================

(function initSidebarToggle() {
  document.addEventListener("DOMContentLoaded", function () {
    const sidebar = document.getElementById("main-sidebar");
    const toggleBtn = document.getElementById("sidebar-toggle-btn");
    const toggleIcon = toggleBtn ? toggleBtn.querySelector("i") : null;

    if (!sidebar || !toggleBtn) {
      console.warn("Sidebar or toggle button not found");
      return;
    }

    console.log("Initializing sidebar toggle...");

    // Load saved state
    const isCollapsed = localStorage.getItem("sidebarCollapsed") === "true";

    // Function to update icon based on collapsed state
    function updateIcon(collapsed) {
      if (!toggleIcon) return;

      if (collapsed) {
        // Sidebar is collapsed - chevron should point RIGHT (to expand)
        toggleIcon.classList.remove("fa-chevron-left");
        toggleIcon.classList.add("fa-chevron-right");
        console.log("Icon changed to fa-chevron-right (collapsed)");
      } else {
        // Sidebar is expanded - chevron should point LEFT (to collapse)
        toggleIcon.classList.remove("fa-chevron-right");
        toggleIcon.classList.add("fa-chevron-left");
        console.log("Icon changed to fa-chevron-left (expanded)");
      }
    }

    // Apply initial state
    if (isCollapsed) {
      sidebar.classList.add("collapsed");
      updateIcon(true);
    } else {
      sidebar.classList.remove("collapsed");
      updateIcon(false);
    }

    // Toggle click handler
    toggleBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();

      console.log(
        "Toggle button clicked - before toggle, collapsed:",
        sidebar.classList.contains("collapsed"),
      );

      sidebar.classList.toggle("collapsed");
      const nowCollapsed = sidebar.classList.contains("collapsed");

      console.log("Sidebar now:", nowCollapsed ? "collapsed" : "expanded");

      // Update the icon based on new state
      updateIcon(nowCollapsed);

      // Save state
      localStorage.setItem("sidebarCollapsed", nowCollapsed);

      // Force window resize event to let charts adjust
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));

        // If on overview tab, refresh charts
        const overviewTab = document.getElementById("overview-tab");
        if (overviewTab && overviewTab.classList.contains("active")) {
          if (typeof updateCharts === "function") {
            updateCharts();
          }
          if (typeof renderTablesOverview === "function") {
            renderTablesOverview();
          }
        }
      }, 300);
    });

    // Keyboard shortcut: Ctrl/Cmd + B
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "b") {
        e.preventDefault();
        toggleBtn.click();
      }
    });

    console.log("Sidebar toggle initialized successfully");
  });
})();

// ============================================
// MOBILE SIDEBAR FUNCTIONS
// ============================================
function toggleMobileSidebar() {
  const sidebar = document.getElementById("main-sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  if (!sidebar || !overlay) return;

  const isOpen = sidebar.classList.contains("mobile-open");
  if (isOpen) {
    sidebar.classList.remove("mobile-open");
    overlay.classList.remove("active");
    document.body.style.overflow = "";
  } else {
    sidebar.classList.add("mobile-open");
    overlay.classList.add("active");
    document.body.style.overflow = "hidden";
  }
}

function closeMobileSidebar() {
  const sidebar = document.getElementById("main-sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  if (!sidebar || !overlay) return;

  sidebar.classList.remove("mobile-open");
  overlay.classList.remove("active");
  document.body.style.overflow = "";
}

// Close mobile sidebar when a nav item is clicked
document.addEventListener("click", function (e) {
  if (e.target.closest(".nav-item")) {
    if (window.innerWidth <= 768) {
      closeMobileSidebar();
    }
  }
});

// Close mobile sidebar on escape key
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    closeMobileSidebar();
  }
});

