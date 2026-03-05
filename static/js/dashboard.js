// =============================================
// RESTAURANT POS SYSTEM WITH MULTI-USER MANAGEMENT
// =============================================

// Global state
let menuItems = [];
let cart = [];
let currentFilter = 'all';
let currentUser = null;
let currentPin = '';
let kitchenOrders = [];
let inventoryItems = [];
let currentPaymentMethod = 'cash';
let tipAmount = 0;
let inventoryTransactions = [];
let itemToDelete = null;
let deleteCallback = null;

// Currency state (UPDATED with exchange rate)
let currencySymbol = 'KSh';
let currencyCode = 'KES';
let exchangeRate = 1.0000; // Base rate: 1 KES = 1 (all values stored in KES internally)

// Customer Management Global State
let customers = [];
let selectedCustomer = null;
let loyaltyDiscount = 0;
let pointsEarned = 0;

// Chart instances
let hourlyChart = null;
let categoryChart = null;

// =============================================
// API BASE URL
// =============================================
const API_BASE = '';

// =============================================
// CURRENCY FUNCTIONS (COMPLETELY REWRITTEN)
// =============================================

// Initialize currency from localStorage
function initCurrency() {
    const savedSymbol = localStorage.getItem('currencySymbol');
    const savedCode = localStorage.getItem('currencyCode');
    const savedRate = localStorage.getItem('exchangeRate');
    
    if (savedSymbol && savedCode) {
        currencySymbol = savedSymbol;
        currencyCode = savedCode;
        exchangeRate = savedRate ? parseFloat(savedRate) : 1.0000;
    }
    
    // Update UI
    updateCurrencyPreview();
    updateAllCurrencyDisplays();
}

// Set currency with exchange rate
function setCurrencyWithRate(symbol, code, rate) {
    currencySymbol = symbol;
    currencyCode = code;
    exchangeRate = rate;
    
    // Update form fields
    document.getElementById('currency-symbol').value = symbol;
    document.getElementById('currency-code').value = code;
    document.getElementById('exchange-rate').value = rate.toFixed(4);
    
    // Update preview
    updateCurrencyPreview();
    
    showNotification(`Preview: ${formatPrice(1000)}`, 'info');
}

// Update the preview in currency modal
function updateCurrencyPreview() {
    const previewEl = document.getElementById('currency-preview');
    if (previewEl) {
        previewEl.textContent = formatPrice(1000);
    }
}

// Format price with current currency (converts from KES stored value)
function formatPrice(priceInKES) {
    const convertedValue = priceInKES * exchangeRate;
    return `${currencySymbol} ${convertedValue.toFixed(2)}`;
}

// Convert display price back to KES (for storage)
function parsePriceToKES(displayPrice) {
    // Remove currency symbol and commas, parse float
    const numericValue = parseFloat(displayPrice.replace(/[^0-9.-]+/g, ''));
    if (isNaN(numericValue)) return 0;
    
    // Convert back to KES
    return numericValue / exchangeRate;
}

// Update all displays with new currency
function updateAllCurrencyDisplays() {
    // Update cart
    updateCartTotals();
    
    // Update payment modal if open
    if (document.getElementById('payment-modal')?.style.display === 'flex') {
        updatePaymentModal();
    }
    
    // Update menu
    renderMenu();
    
    // Update inventory total
    const totalValue = calculateTotalInventoryValue();
    const totalValueEl = document.getElementById('total-inventory-value');
    if (totalValueEl) totalValueEl.textContent = formatPrice(totalValue);
    
    // Update KPI displays
    const todaySales = document.getElementById('today-sales');
    if (todaySales) {
        const kesValue = parsePriceToKES(todaySales.textContent);
        if (!isNaN(kesValue)) {
            todaySales.textContent = formatPrice(kesValue);
        }
    }
    
    const avgOrder = document.getElementById('avg-order');
    if (avgOrder) {
        const kesValue = parsePriceToKES(avgOrder.textContent);
        if (!isNaN(kesValue)) {
            avgOrder.textContent = formatPrice(kesValue);
        }
    }
    
    // Update reports if visible
    if (document.getElementById('reports-tab').classList.contains('active')) {
        loadReports();
    }
}

// Quick select currency (legacy support)
function quickSelectCurrency(symbol, code) {
    document.getElementById('currency-symbol').value = symbol;
    document.getElementById('currency-code').value = code;
    
    // Set default exchange rate if known
    let rate = 1.0000;
    if (code === 'USD') rate = 0.0067;
    else if (code === 'EUR') rate = 0.0062;
    else if (code === 'GBP') rate = 0.0053;
    
    document.getElementById('exchange-rate').value = rate.toFixed(4);
    updateCurrencyPreview();
    
    showNotification(`Preview: ${symbol} 1,000.00`, 'info');
}

// Set currency (legacy support)
function setCurrency(symbol, code) {
    currencySymbol = symbol;
    currencyCode = code;
    exchangeRate = 1.0000; // Default to 1:1 if no rate provided
    
    localStorage.setItem('currencySymbol', symbol);
    localStorage.setItem('currencyCode', code);
    localStorage.setItem('exchangeRate', exchangeRate.toString());
    
    updateAllCurrencyDisplays();
    showNotification(`Currency changed to ${code} (${symbol})`, 'success');
}

// =============================================
// CURRENCY SETTINGS MODAL (FIXED)
// =============================================

function openCurrencySettings() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    // Load current values
    document.getElementById('currency-symbol').value = currencySymbol;
    document.getElementById('currency-code').value = currencyCode;
    document.getElementById('exchange-rate').value = exchangeRate.toFixed(4);
    
    updateCurrencyPreview();
    
    document.getElementById('currency-settings-modal').style.display = 'flex';
}

function closeCurrencySettingsModal() {
    document.getElementById('currency-settings-modal').style.display = 'none';
}

function saveCurrencySettings() {
    const symbol = document.getElementById('currency-symbol').value.trim();
    const code = document.getElementById('currency-code').value.trim().toUpperCase();
    const rate = parseFloat(document.getElementById('exchange-rate').value);
    
    if (!symbol) {
        showNotification('Please enter a currency symbol', 'error');
        return;
    }
    
    if (!code || code.length !== 3) {
        showNotification('Please enter a valid 3-letter currency code', 'error');
        return;
    }
    
    if (isNaN(rate) || rate <= 0) {
        showNotification('Please enter a valid exchange rate', 'error');
        return;
    }
    
    // Sanitize symbol to prevent XSS
    const sanitizedSymbol = symbol.replace(/[<>]/g, '');
    
    // Save to global state and localStorage
    currencySymbol = sanitizedSymbol;
    currencyCode = code;
    exchangeRate = rate;
    
    localStorage.setItem('currencySymbol', sanitizedSymbol);
    localStorage.setItem('currencyCode', code);
    localStorage.setItem('exchangeRate', rate.toString());
    
    // Update all displays
    updateAllCurrencyDisplays();
    
    closeCurrencySettingsModal();
    showNotification(`Currency changed to ${code} (${sanitizedSymbol}) at rate ${rate.toFixed(4)}`, 'success');
}

// =============================================
// CHART INITIALIZATION
// =============================================

function initializeCharts() {
    console.log('Initializing charts...');
    
    const hourlyCtx = document.getElementById('hourlyChart')?.getContext('2d');
    if (hourlyCtx && !hourlyChart) {
        hourlyChart = new Chart(hourlyCtx, {
            type: 'line',
            data: {
                labels: ['8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM', '8 PM', '9 PM'],
                datasets: [{
                    label: 'Sales (Today)',
                    data: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                    borderColor: '#3498db',
                    backgroundColor: 'rgba(52, 152, 219, 0.1)',
                    tension: 0.4,
                    fill: true,
                    pointBackgroundColor: '#3498db',
                    pointBorderColor: '#fff',
                    pointBorderWidth: 2,
                    pointRadius: 4,
                    pointHoverRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: { font: { size: 12 } }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                let label = context.dataset.label || '';
                                let value = context.raw || 0;
                                return `${label}: ${formatPrice(value)}`;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            callback: function(value) {
                                return formatPrice(value);
                            }
                        }
                    }
                }
            }
        });
    }
    
    const categoryCtx = document.getElementById('categoryChart')?.getContext('2d');
    if (categoryCtx && !categoryChart) {
        categoryChart = new Chart(categoryCtx, {
            type: 'doughnut',
            data: {
                labels: ['Mains', 'Drinks', 'Appetizers', 'Sides', 'Desserts'],
                datasets: [{
                    data: [0, 0, 0, 0, 0],
                    backgroundColor: ['#3498db', '#27ae60', '#f39c12', '#e74c3c', '#9b59b6'],
                    borderWidth: 0,
                    hoverOffset: 10
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '60%',
                plugins: {
                    title: {
                        display: true,
                        text: 'Sales by Category - No Data',
                        font: { size: 14, weight: 'bold' },
                        padding: { bottom: 10 }
                    },
                    legend: {
                        position: 'bottom',
                        labels: {
                            boxWidth: 12,
                            padding: 15,
                            font: { size: 11 }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                let label = context.label || '';
                                let value = context.raw || 0;
                                let total = context.dataset.data.reduce((a, b) => a + b, 0);
                                let percentage = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
                                return `${label}: ${formatPrice(value)} (${percentage}%)`;
                            }
                        }
                    }
                }
            }
        });
    }
}

// =============================================
// INITIALIZATION
// =============================================

document.addEventListener('DOMContentLoaded', async () => {
    console.log('DOM loaded, initializing app...');
    
    // Initialize currency from localStorage
    initCurrency();
    
    // Load customers from localStorage
    loadCustomers();
    
    initializeCharts();
    
    try {
        const response = await fetch(`${API_BASE}/api/setup/status`);
        const data = await response.json();
        
        if (!data.has_users) {
            document.getElementById('startup-screen').style.display = 'flex';
            document.getElementById('login-screen').style.display = 'none';
            document.getElementById('dashboard').style.display = 'none';
        } else {
            document.getElementById('startup-screen').style.display = 'none';
            document.getElementById('login-screen').style.display = 'flex';
            document.getElementById('dashboard').style.display = 'none';
            loadRestaurantInfo();
        }
    } catch (error) {
        console.error('Failed to check setup status:', error);
        const users = JSON.parse(localStorage.getItem('users') || '[]');
        if (users.length === 0) {
            document.getElementById('startup-screen').style.display = 'flex';
            document.getElementById('login-screen').style.display = 'none';
            document.getElementById('dashboard').style.display = 'none';
        } else {
            document.getElementById('startup-screen').style.display = 'none';
            document.getElementById('login-screen').style.display = 'flex';
            document.getElementById('dashboard').style.display = 'none';
            loadRestaurantInfo();
        }
    }
    
    // Add input listener for real-time preview
    const symbolInput = document.getElementById('currency-symbol');
    const codeInput = document.getElementById('currency-code');
    const rateInput = document.getElementById('exchange-rate');
    
    if (symbolInput) symbolInput.addEventListener('input', updateCurrencyPreview);
    if (codeInput) codeInput.addEventListener('input', updateCurrencyPreview);
    if (rateInput) rateInput.addEventListener('input', updateCurrencyPreview);
    
    updateDateTime();
    setInterval(updateDateTime, 1000);
});

// =============================================
// SETUP FUNCTIONS
// =============================================

let currentStep = 1;
let setupOption = 'empty';

function nextStep() {
    if (currentStep === 1) {
        const name = document.getElementById('admin-full-name').value.trim();
        const pin = document.getElementById('admin-pin').value;
        const confirmPin = document.getElementById('admin-confirm-pin').value;
        
        if (!name) {
            showNotification('Please enter admin name', 'error');
            return;
        }
        
        if (!pin || pin.length !== 4) {
            showNotification('Please enter a 4-digit PIN', 'error');
            return;
        }
        
        if (pin !== confirmPin) {
            showNotification('PINs do not match', 'error');
            return;
        }
        
        document.getElementById('summary-admin').textContent = name;
    }
    
    if (currentStep === 2) {
        const restaurantName = document.getElementById('restaurant-name').value.trim();
        if (!restaurantName) {
            showNotification('Please enter restaurant name', 'error');
            return;
        }
        
        document.getElementById('summary-restaurant').textContent = restaurantName;
        document.getElementById('summary-tax').textContent = document.getElementById('restaurant-tax-rate').value + '%';
    }
    
    document.getElementById(`step${currentStep}`).classList.remove('active');
    document.getElementById(`step${currentStep}-indicator`).classList.remove('active');
    
    currentStep++;
    
    document.getElementById(`step${currentStep}`).classList.add('active');
    document.getElementById(`step${currentStep}-indicator`).classList.add('active');
}

function prevStep() {
    currentStep--;
    
    document.getElementById(`step${currentStep + 1}`).classList.remove('active');
    document.getElementById(`step${currentStep + 1}-indicator`).classList.remove('active');
    
    document.getElementById(`step${currentStep}`).classList.add('active');
    document.getElementById(`step${currentStep}-indicator`).classList.add('active');
}

function selectSetupOption(option) {
    setupOption = option;
    
    document.querySelectorAll('.setup-option-card').forEach(card => {
        card.classList.remove('selected');
    });
    document.getElementById(`option-${option}`).classList.add('selected');
    
    const optionLabels = {
        'empty': 'Start Fresh',
        'demo': 'Load Demo Data',
        'minimal': 'Minimal Setup'
    };
    document.getElementById('summary-option').textContent = optionLabels[option];
}

async function completeSetup() {
    const adminName = document.getElementById('admin-full-name').value.trim();
    const adminPin = document.getElementById('admin-pin').value;
    const adminEmail = document.getElementById('admin-email').value;
    
    const adminUser = {
        name: adminName,
        pin: adminPin,
        email: adminEmail,
        role: 'admin',
        permissions: {
            pos: true,
            kitchen: true,
            inventory: true,
            reports: true,
            settings: true,
            manageUsers: true
        }
    };
    
    const restaurantInfo = {
        name: document.getElementById('restaurant-name').value.trim(),
        address: document.getElementById('restaurant-address').value.trim(),
        city: document.getElementById('restaurant-city').value.trim(),
        state: document.getElementById('restaurant-state').value.trim(),
        zip: document.getElementById('restaurant-zip').value.trim(),
        phone: document.getElementById('restaurant-phone').value.trim(),
        taxRate: parseFloat(document.getElementById('restaurant-tax-rate').value),
        logo: null
    };
    
    try {
        const response = await fetch(`${API_BASE}/api/setup/init`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                admin: adminUser,
                restaurant: restaurantInfo
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            document.getElementById('startup-screen').style.display = 'none';
            document.getElementById('login-screen').style.display = 'flex';
            document.getElementById('login-restaurant-name').textContent = restaurantInfo.name;
            
            showNotification('Setup complete! Please login with your PIN', 'success');
        } else {
            showNotification('Setup failed: ' + data.error, 'error');
        }
    } catch (error) {
        console.error('Setup failed:', error);
        
        const adminUserWithId = {
            id: 1,
            ...adminUser,
            createdAt: new Date().toISOString()
        };
        
        localStorage.setItem('users', JSON.stringify([adminUserWithId]));
        localStorage.setItem('restaurantInfo', JSON.stringify(restaurantInfo));
        
        document.getElementById('startup-screen').style.display = 'none';
        document.getElementById('login-screen').style.display = 'flex';
        document.getElementById('login-restaurant-name').textContent = restaurantInfo.name;
        
        showNotification('Setup complete! Please login with your PIN', 'success');
    }
}

// =============================================
// LOGIN FUNCTIONS
// =============================================

function addPin(digit) {
    if (currentPin.length < 4) {
        currentPin += digit;
        document.getElementById('pin-display').textContent = '•'.repeat(currentPin.length).padEnd(4, '•');
    }
}

function clearPin() {
    currentPin = '';
    document.getElementById('pin-display').textContent = '••••';
}

function deletePin() {
    currentPin = currentPin.slice(0, -1);
    document.getElementById('pin-display').textContent = '•'.repeat(currentPin.length).padEnd(4, '•');
}

async function login() {
    if (currentPin.length !== 4) {
        showNotification('Please enter 4-digit PIN', 'error');
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/auth/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({ pin: currentPin })
        });
        
        const data = await response.json();
        
        if (data.success) {
            currentUser = data.user;
            
            document.getElementById('staff-name').textContent = currentUser.name;
            document.getElementById('staff-role').textContent = currentUser.role;
            document.getElementById('current-staff-name').textContent = currentUser.name;
            
            applyPermissions();
            loadRestaurantInfo();
            
            document.getElementById('login-screen').style.display = 'none';
            document.getElementById('dashboard').style.display = 'block';
            
            await loadAllData();
            
            clearPin();
            showNotification(`Welcome, ${currentUser.name}!`, 'success');
        } else {
            showNotification(data.error || 'Invalid PIN', 'error');
            clearPin();
        }
    } catch (error) {
        console.error('Login failed:', error);
        
        const users = JSON.parse(localStorage.getItem('users') || '[]');
        const user = users.find(u => u.pin === currentPin);
        
        if (user) {
            currentUser = user;
            
            document.getElementById('staff-name').textContent = user.name;
            document.getElementById('staff-role').textContent = user.role;
            document.getElementById('current-staff-name').textContent = user.name;
            
            applyPermissions();
            loadRestaurantInfo();
            
            document.getElementById('login-screen').style.display = 'none';
            document.getElementById('dashboard').style.display = 'block';
            
            loadAllData();
            
            clearPin();
            showNotification(`Welcome, ${user.name}!`, 'success');
        } else {
            showNotification('Invalid PIN', 'error');
            clearPin();
        }
    }
}

async function logout() {
    try {
        await fetch(`${API_BASE}/api/auth/logout`, {
            method: 'POST',
            credentials: 'include'
        });
    } catch (error) {
        console.error('Logout error:', error);
    }
    
    currentUser = null;
    cart = [];
    selectedCustomer = null;
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('dashboard').style.display = 'none';
    clearPin();
    
    document.getElementById('sidebar-logo').innerHTML = '<i class="fas fa-utensils"></i>';
    const loginLogo = document.querySelector('.login-logo');
    if (loginLogo) {
        loginLogo.innerHTML = '<i class="fas fa-utensils"></i>';
    }
}

// =============================================
// PERMISSIONS MANAGEMENT
// =============================================

function applyPermissions() {
    if (!currentUser) return;
    
    const perms = currentUser.permissions;
    
    document.getElementById('nav-inventory').style.display = perms.inventory ? 'flex' : 'none';
    document.getElementById('nav-reports').style.display = perms.reports ? 'flex' : 'none';
    
    const showSettings = perms.settings || perms.manageUsers || currentUser.role === 'admin';
    document.getElementById('nav-settings').style.display = showSettings ? 'flex' : 'none';
    
    if (currentUser.role === 'cook' || perms.kitchen) {
        document.getElementById('nav-kitchen').style.display = 'flex';
    } else {
        document.getElementById('nav-kitchen').style.display = 'none';
    }
    
    document.getElementById('nav-pos').style.display = perms.pos ? 'flex' : 'none';
    
    if (currentUser.role === 'cook') {
        document.getElementById('nav-overview').style.display = 'none';
    } else {
        document.getElementById('nav-overview').style.display = 'flex';
    }
    
    if (perms.inventory) {
        const inventoryActions = document.getElementById('inventory-actions');
        if (inventoryActions) inventoryActions.style.display = 'flex';
        
        const inventoryActionsHeader = document.getElementById('inventory-actions-header');
        if (inventoryActionsHeader) inventoryActionsHeader.style.display = 'table-cell';
    }
    
    if (perms.reports) {
        const reportControls = document.getElementById('report-controls');
        if (reportControls) reportControls.style.display = 'flex';
    }
    
    const clearBtn = document.getElementById('clear-completed-btn');
    if (clearBtn) {
        if (perms.reports || perms.settings || currentUser.role === 'admin') {
            clearBtn.style.display = 'inline-flex';
        } else {
            clearBtn.style.display = 'none';
        }
    }
}

function hasPermission(permission) {
    if (!currentUser || !currentUser.permissions) return false;
    
    if (currentUser.role === 'admin') return true;
    
    return currentUser.permissions[permission] === true;
}

// =============================================
// USER MANAGEMENT FUNCTIONS
// =============================================

async function openUserManagement() {
    if (!hasPermission('manageUsers') && currentUser.role !== 'admin') {
        showNotification('Only admins can manage users', 'error');
        return;
    }
    
    await loadUsersList();
    document.getElementById('user-management-modal').style.display = 'flex';
}

function closeUserManagementModal() {
    document.getElementById('user-management-modal').style.display = 'none';
    clearUserForm();
}

function updateRolePreview() {
    const role = document.getElementById('new-user-role').value;
    const preview = document.getElementById('role-permissions');
    
    let badges = '';
    if (role === 'admin') {
        badges = '<span class="permission-badge admin">👑 Admin (Full Access including User Management)</span>';
    } else if (role === 'manager') {
        badges = '<span class="permission-badge pos">🛒 POS</span><span class="permission-badge kitchen">👨‍🍳 Kitchen</span><span class="permission-badge inventory">📦 Inventory</span><span class="permission-badge reports">📊 Reports</span>';
    } else if (role === 'cook') {
        badges = '<span class="permission-badge kitchen">👨‍🍳 Kitchen Only</span>';
    } else {
        badges = '<span class="permission-badge pos">🛒 POS Only</span>';
    }
    
    preview.innerHTML = badges;
}

async function loadUsersList() {
    try {
        const response = await fetch(`${API_BASE}/api/users`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        if (data.users) {
            renderUsersList(data.users);
        } else {
            const users = JSON.parse(localStorage.getItem('users') || '[]');
            renderUsersList(users);
        }
    } catch (error) {
        console.error('Failed to load users:', error);
        const users = JSON.parse(localStorage.getItem('users') || '[]');
        renderUsersList(users);
    }
}

function renderUsersList(users) {
    const list = document.getElementById('users-list');
    
    let html = '';
    users.forEach(user => {
        html += '<div class="user-item">';
        html += '<div class="user-item-info">';
        html += '<div class="user-item-name">' + user.name + '</div>';
        html += '<div class="user-item-details">';
        html += '<span class="user-item-pin">PIN: ' + user.pin + '</span>';
        html += '<span class="user-item-role">' + user.role + '</span>';
        html += '</div>';
        html += '</div>';
        html += '<div class="user-item-actions">';
        html += '<button class="btn-sm btn-primary" onclick="editUser(' + user.id + ')"><i class="fas fa-edit"></i></button>';
        if (user.id !== 1) {
            html += '<button class="btn-sm btn-danger" onclick="deleteUser(' + user.id + ')"><i class="fas fa-trash"></i></button>';
        } else {
            html += '<span class="badge-success" style="padding:5px;">Primary Admin</span>';
        }
        html += '</div>';
        html += '</div>';
    });
    
    list.innerHTML = html;
}

async function addNewUser() {
    const name = document.getElementById('new-user-name').value.trim();
    const pin = document.getElementById('new-user-pin').value;
    const role = document.getElementById('new-user-role').value;
    
    if (!name) {
        showNotification('Please enter user name', 'error');
        return;
    }
    
    if (!pin || pin.length !== 4) {
        showNotification('Please enter a 4-digit PIN', 'error');
        return;
    }
    
    const permissions = getPermissionsForRole(role);
    
    try {
        const response = await fetch(`${API_BASE}/api/users`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({
                name: name,
                pin: pin,
                role: role,
                permissions: permissions
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadUsersList();
            clearUserForm();
            showNotification(`User ${name} added successfully`, 'success');
        } else {
            showNotification(data.error || 'Failed to add user', 'error');
        }
    } catch (error) {
        console.error('Failed to add user:', error);
        
        const users = JSON.parse(localStorage.getItem('users') || '[]');
        
        if (users.some(u => u.pin === pin)) {
            showNotification('PIN already exists', 'error');
            return;
        }
        
        const newUser = {
            id: Date.now(),
            name: name,
            pin: pin,
            role: role,
            permissions: permissions,
            createdAt: new Date().toISOString()
        };
        
        users.push(newUser);
        localStorage.setItem('users', JSON.stringify(users));
        
        renderUsersList(users);
        clearUserForm();
        showNotification(`User ${name} added successfully`, 'success');
    }
}

function getPermissionsForRole(role) {
    switch(role) {
        case 'admin':
            return {
                pos: true,
                kitchen: true,
                inventory: true,
                reports: true,
                settings: true,
                manageUsers: true
            };
        case 'manager':
            return {
                pos: true,
                kitchen: true,
                inventory: true,
                reports: true,
                settings: false,
                manageUsers: false
            };
        case 'cook':
            return {
                pos: false,
                kitchen: true,
                inventory: false,
                reports: false,
                settings: false,
                manageUsers: false
            };
        default:
            return {
                pos: true,
                kitchen: false,
                inventory: false,
                reports: false,
                settings: false,
                manageUsers: false
            };
    }
}

async function editUser(userId) {
    try {
        const response = await fetch(`${API_BASE}/api/users`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        let user;
        if (data.users) {
            user = data.users.find(u => u.id === userId);
        } else {
            const users = JSON.parse(localStorage.getItem('users') || '[]');
            user = users.find(u => u.id === userId);
        }
        
        if (!user) return;
        
        document.getElementById('edit-user-id').value = user.id;
        document.getElementById('edit-user-name').value = user.name;
        document.getElementById('edit-user-pin').value = '';
        document.getElementById('edit-user-role').value = user.role;
        
        closeUserManagementModal();
        document.getElementById('edit-user-modal').style.display = 'flex';
    } catch (error) {
        console.error('Failed to load user:', error);
    }
}

function closeEditUserModal() {
    document.getElementById('edit-user-modal').style.display = 'none';
}

async function saveUserChanges() {
    const userId = parseInt(document.getElementById('edit-user-id').value);
    const name = document.getElementById('edit-user-name').value.trim();
    const pin = document.getElementById('edit-user-pin').value;
    const role = document.getElementById('edit-user-role').value;
    
    if (!name) {
        showNotification('Please enter user name', 'error');
        return;
    }
    
    const permissions = getPermissionsForRole(role);
    const updateData = {
        name: name,
        role: role,
        permissions: permissions
    };
    
    if (pin) {
        if (pin.length !== 4) {
            showNotification('PIN must be 4 digits', 'error');
            return;
        }
        updateData.pin = pin;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/users/${userId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify(updateData)
        });
        
        const data = await response.json();
        
        if (data.success) {
            closeEditUserModal();
            await openUserManagement();
            showNotification('User updated successfully', 'success');
        } else {
            showNotification(data.error || 'Failed to update user', 'error');
        }
    } catch (error) {
        console.error('Failed to update user:', error);
        
        const users = JSON.parse(localStorage.getItem('users') || '[]');
        const userIndex = users.findIndex(u => u.id === userId);
        
        if (userIndex === -1) return;
        
        if (pin) {
            if (users.some((u, i) => i !== userIndex && u.pin === pin)) {
                showNotification('PIN already exists', 'error');
                return;
            }
            users[userIndex].pin = pin;
        }
        
        users[userIndex].name = name;
        users[userIndex].role = role;
        users[userIndex].permissions = permissions;
        
        localStorage.setItem('users', JSON.stringify(users));
        
        closeEditUserModal();
        await openUserManagement();
        showNotification('User updated successfully', 'success');
    }
}

function deleteUser(userId) {
    itemToDelete = userId;
    deleteCallback = confirmDeleteUser;
    document.getElementById('delete-message').textContent = 'Are you sure you want to delete this user?';
    document.getElementById('delete-confirm-modal').style.display = 'flex';
}

async function confirmDeleteUser() {
    try {
        const response = await fetch(`${API_BASE}/api/users/${itemToDelete}`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadUsersList();
            showNotification('User deleted successfully', 'success');
        } else {
            showNotification(data.error || 'Failed to delete user', 'error');
        }
    } catch (error) {
        console.error('Failed to delete user:', error);
        
        const users = JSON.parse(localStorage.getItem('users') || '[]');
        const updatedUsers = users.filter(u => u.id !== itemToDelete);
        localStorage.setItem('users', JSON.stringify(updatedUsers));
        
        renderUsersList(updatedUsers);
        showNotification('User deleted successfully', 'success');
    }
}

function clearUserForm() {
    document.getElementById('new-user-name').value = '';
    document.getElementById('new-user-pin').value = '';
    document.getElementById('new-user-role').value = 'staff';
    updateRolePreview();
}

// =============================================
// RESTAURANT SETTINGS FUNCTIONS
// =============================================

async function openRestaurantSettings() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/restaurant/info`, {
            credentials: 'include'
        });
        const info = await response.json();
        
        document.getElementById('settings-restaurant-name').value = info.name || '';
        document.getElementById('settings-restaurant-address').value = info.address || '';
        document.getElementById('settings-restaurant-city').value = info.city || '';
        document.getElementById('settings-restaurant-state').value = info.state || '';
        document.getElementById('settings-restaurant-zip').value = info.zip || '';
        document.getElementById('settings-restaurant-phone').value = info.phone || '';
        
        if (info.logo) {
            document.getElementById('logo-preview').src = info.logo;
            document.getElementById('logo-preview').style.display = 'block';
            document.getElementById('logo-placeholder').style.display = 'none';
            document.getElementById('remove-logo-btn').style.display = 'inline-flex';
            window.tempLogoData = info.logo;
        } else {
            document.getElementById('logo-preview').style.display = 'none';
            document.getElementById('logo-placeholder').style.display = 'flex';
            document.getElementById('remove-logo-btn').style.display = 'none';
            window.tempLogoData = null;
        }
    } catch (error) {
        console.error('Failed to load restaurant info:', error);
        
        const info = JSON.parse(localStorage.getItem('restaurantInfo') || '{}');
        
        document.getElementById('settings-restaurant-name').value = info.name || '';
        document.getElementById('settings-restaurant-address').value = info.address || '';
        document.getElementById('settings-restaurant-city').value = info.city || '';
        document.getElementById('settings-restaurant-state').value = info.state || '';
        document.getElementById('settings-restaurant-zip').value = info.zip || '';
        document.getElementById('settings-restaurant-phone').value = info.phone || '';
        
        if (info.logo) {
            document.getElementById('logo-preview').src = info.logo;
            document.getElementById('logo-preview').style.display = 'block';
            document.getElementById('logo-placeholder').style.display = 'none';
            document.getElementById('remove-logo-btn').style.display = 'inline-flex';
            window.tempLogoData = info.logo;
        } else {
            document.getElementById('logo-preview').style.display = 'none';
            document.getElementById('logo-placeholder').style.display = 'flex';
            document.getElementById('remove-logo-btn').style.display = 'none';
            window.tempLogoData = null;
        }
    }
    
    document.getElementById('restaurant-settings-modal').style.display = 'flex';
}

function closeRestaurantSettingsModal() {
    document.getElementById('restaurant-settings-modal').style.display = 'none';
}

async function saveRestaurantSettings() {
    const info = {
        name: document.getElementById('settings-restaurant-name').value.trim(),
        address: document.getElementById('settings-restaurant-address').value.trim(),
        city: document.getElementById('settings-restaurant-city').value.trim(),
        state: document.getElementById('settings-restaurant-state').value.trim(),
        zip: document.getElementById('settings-restaurant-zip').value.trim(),
        phone: document.getElementById('settings-restaurant-phone').value.trim(),
        tax_rate: parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0'),
        logo: window.tempLogoData || null
    };
    
    try {
        const response = await fetch(`${API_BASE}/api/restaurant/info`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify(info)
        });
        
        const data = await response.json();
        
        if (data.success) {
            document.getElementById('restaurant-name-display').textContent = info.name;
            document.getElementById('login-restaurant-name').textContent = info.name;
            
            updateLogoDisplay(info.logo);
            
            closeRestaurantSettingsModal();
            showNotification('Restaurant information updated', 'success');
        } else {
            showNotification(data.error || 'Failed to save settings', 'error');
        }
    } catch (error) {
        console.error('Failed to save restaurant info:', error);
        
        localStorage.setItem('restaurantInfo', JSON.stringify(info));
        
        document.getElementById('restaurant-name-display').textContent = info.name;
        document.getElementById('login-restaurant-name').textContent = info.name;
        
        updateLogoDisplay(info.logo);
        
        closeRestaurantSettingsModal();
        showNotification('Restaurant information updated', 'success');
    }
}

// =============================================
// LOGO UPLOAD FUNCTIONS
// =============================================

function handleLogoUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    if (file.size > 2 * 1024 * 1024) {
        showNotification('Logo image must be less than 2MB', 'error');
        return;
    }
    
    if (!file.type.match('image.*')) {
        showNotification('Please select an image file', 'error');
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const logoData = e.target.result;
        
        document.getElementById('logo-preview').src = logoData;
        document.getElementById('logo-preview').style.display = 'block';
        document.getElementById('logo-placeholder').style.display = 'none';
        document.getElementById('remove-logo-btn').style.display = 'inline-flex';
        
        window.tempLogoData = logoData;
    };
    reader.readAsDataURL(file);
}

function removeLogo() {
    document.getElementById('logo-preview').style.display = 'none';
    document.getElementById('logo-preview').src = '';
    document.getElementById('logo-placeholder').style.display = 'flex';
    document.getElementById('remove-logo-btn').style.display = 'none';
    
    window.tempLogoData = null;
    
    document.getElementById('logo-upload').value = '';
}

function updateLogoDisplay(logoData) {
    const sidebarLogo = document.getElementById('sidebar-logo');
    if (sidebarLogo) {
        if (logoData) {
            sidebarLogo.innerHTML = '<img src="' + logoData + '" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">';
        } else {
            sidebarLogo.innerHTML = '<i class="fas fa-utensils"></i>';
        }
    }
    
    const loginLogo = document.querySelector('.login-logo');
    if (loginLogo) {
        if (logoData) {
            loginLogo.innerHTML = '<img src="' + logoData + '" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">';
        } else {
            loginLogo.innerHTML = '<i class="fas fa-utensils"></i>';
        }
    }
}

async function loadRestaurantInfo() {
    try {
        const response = await fetch(`${API_BASE}/api/restaurant/info`, {
            credentials: 'include'
        });
        const info = await response.json();
        
        if (info.name) {
            document.getElementById('login-restaurant-name').textContent = info.name;
        }
        
        const dashboardNameDisplay = document.getElementById('restaurant-name-display');
        if (dashboardNameDisplay) {
            dashboardNameDisplay.textContent = info.name || 'Restaurant POS';
        }
        
        if (info.logo) {
            const loginLogo = document.querySelector('.login-logo');
            if (loginLogo) {
                loginLogo.innerHTML = '<img src="' + info.logo + '" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">';
            }
            
            const sidebarLogo = document.getElementById('sidebar-logo');
            if (sidebarLogo && currentUser) {
                sidebarLogo.innerHTML = '<img src="' + info.logo + '" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">';
            }
        }
        
        if (info.tax_rate) {
            const taxDisplay = document.getElementById('tax-rate-display');
            if (taxDisplay) {
                taxDisplay.textContent = info.tax_rate;
            }
        }
    } catch (error) {
        console.error('Failed to load restaurant info:', error);
        
        const info = JSON.parse(localStorage.getItem('restaurantInfo') || '{}');
        
        if (info.name) {
            document.getElementById('login-restaurant-name').textContent = info.name;
        }
        
        const dashboardNameDisplay = document.getElementById('restaurant-name-display');
        if (dashboardNameDisplay) {
            dashboardNameDisplay.textContent = info.name || 'Restaurant POS';
        }
        
        if (info.logo) {
            const loginLogo = document.querySelector('.login-logo');
            if (loginLogo) {
                loginLogo.innerHTML = '<img src="' + info.logo + '" alt="Restaurant Logo" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">';
            }
            
            const sidebarLogo = document.getElementById('sidebar-logo');
            if (sidebarLogo && currentUser) {
                sidebarLogo.innerHTML = '<img src="' + info.logo + '" alt="Restaurant Logo" style="width: 100%; height: 100%; object-fit: cover;">';
            }
        }
        
        if (info.taxRate) {
            const taxDisplay = document.getElementById('tax-rate-display');
            if (taxDisplay) {
                taxDisplay.textContent = info.taxRate;
            }
        }
    }
}

// =============================================
// MENU MANAGEMENT FUNCTIONS
// =============================================

async function openMenuManagement() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Only admins can manage menu', 'error');
        return;
    }
    
    await loadMenuItemsList();
    document.getElementById('menu-management-modal').style.display = 'flex';
}

function closeMenuManagementModal() {
    document.getElementById('menu-management-modal').style.display = 'none';
}

async function loadMenuItemsList() {
    try {
        const response = await fetch(`${API_BASE}/api/menu-items`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        if (data.items && data.items.length > 0) {
            renderMenuItemsList(data.items);
            menuItems = data.items;
            renderMenu();
        } else {
            const items = JSON.parse(localStorage.getItem('menuItems') || '[]');
            renderMenuItemsList(items);
            menuItems = items;
            renderMenu();
        }
    } catch (error) {
        console.error('Failed to load menu items:', error);
        const items = JSON.parse(localStorage.getItem('menuItems') || '[]');
        renderMenuItemsList(items);
        menuItems = items;
        renderMenu();
    }
}

function renderMenuItemsList(items) {
    const list = document.getElementById('menu-items-list');
    
    if (!items || items.length === 0) {
        list.innerHTML = '<div class="loading" style="padding: 20px; text-align: center;">No menu items yet. Add your first item above.</div>';
        return;
    }
    
    let html = '';
    items.forEach(item => {
        html += '<div class="menu-item-row">';
        html += '<div class="menu-item-info">';
        html += '<span class="menu-item-name">' + item.name + '</span>';
        html += '<span class="menu-item-category">' + item.category + '</span>';
        html += '</div>';
        html += '<div>';
        html += '<span class="menu-item-price">' + formatPrice(item.price) + '</span>';
        html += '<button class="btn-sm btn-danger" onclick="deleteMenuItem(' + item.id + ')"><i class="fas fa-trash"></i></button>';
        html += '</div>';
        html += '</div>';
    });
    
    list.innerHTML = html;
}

async function addMenuItem() {
    const name = document.getElementById('new-menu-name').value.trim();
    const priceKES = parseFloat(document.getElementById('new-menu-price').value);
    
    if (!name) {
        showNotification('Please enter item name', 'error');
        return;
    }
    
    if (isNaN(priceKES) || priceKES <= 0) {
        showNotification('Please enter a valid price in KSh', 'error');
        return;
    }
    
    const category = document.getElementById('new-menu-category').value;
    
    try {
        const response = await fetch(`${API_BASE}/api/menu-items`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({
                name: name,
                price: priceKES, // Store in KES
                category: category
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            document.getElementById('new-menu-name').value = '';
            document.getElementById('new-menu-price').value = '';
            
            await loadMenuItemsList();
            
            showNotification(`Added ${name} to menu`, 'success');
        } else {
            showNotification(data.error || 'Failed to add menu item', 'error');
        }
    } catch (error) {
        console.error('Failed to add menu item:', error);
        
        let menuItemsLocal = JSON.parse(localStorage.getItem('menuItems') || '[]');
        
        const newId = menuItemsLocal.length > 0 ? Math.max(...menuItemsLocal.map(i => i.id)) + 1 : 1;
        
        const newItem = {
            id: newId,
            name: name,
            price: priceKES, // Store in KES
            category: category
        };
        
        menuItemsLocal.push(newItem);
        localStorage.setItem('menuItems', JSON.stringify(menuItemsLocal));
        
        document.getElementById('new-menu-name').value = '';
        document.getElementById('new-menu-price').value = '';
        
        menuItems = menuItemsLocal;
        
        renderMenuItemsList(menuItemsLocal);
        renderMenu();
        
        showNotification(`Added ${name} to menu`, 'success');
    }
}

function deleteMenuItem(itemId) {
    itemToDelete = itemId;
    deleteCallback = confirmDeleteMenuItem;
    document.getElementById('delete-message').textContent = 'Are you sure you want to delete this menu item?';
    document.getElementById('delete-confirm-modal').style.display = 'flex';
}

async function confirmDeleteMenuItem() {
    try {
        const response = await fetch(`${API_BASE}/api/menu-items/${itemToDelete}`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadMenuItemsList();
            showNotification('Menu item deleted', 'success');
        } else {
            showNotification(data.error || 'Failed to delete menu item', 'error');
        }
    } catch (error) {
        console.error('Failed to delete menu item:', error);
        
        let menuItemsLocal = JSON.parse(localStorage.getItem('menuItems') || '[]');
        const deletedItem = menuItemsLocal.find(i => i.id === itemToDelete);
        menuItemsLocal = menuItemsLocal.filter(i => i.id !== itemToDelete);
        localStorage.setItem('menuItems', JSON.stringify(menuItemsLocal));
        
        menuItems = menuItemsLocal;
        
        renderMenuItemsList(menuItemsLocal);
        renderMenu();
        
        showNotification(`Deleted ${deletedItem ? deletedItem.name : 'item'} from menu`, 'success');
    }
}

// =============================================
// TAX SETTINGS FUNCTIONS
// =============================================

async function openTaxSettings() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/restaurant/info`, {
            credentials: 'include'
        });
        const info = await response.json();
        document.getElementById('tax-rate').value = info.tax_rate || 16.0;
    } catch (error) {
        console.error('Failed to load tax rate:', error);
        const info = JSON.parse(localStorage.getItem('restaurantInfo') || '{}');
        document.getElementById('tax-rate').value = info.taxRate || 16.0;
    }
    
    document.getElementById('tax-settings-modal').style.display = 'flex';
}

function closeTaxSettingsModal() {
    document.getElementById('tax-settings-modal').style.display = 'none';
}

async function saveTaxSettings() {
    const taxRate = parseFloat(document.getElementById('tax-rate').value);
    
    try {
        const response = await fetch(`${API_BASE}/api/restaurant/info`, {
            credentials: 'include'
        });
        let info = await response.json();
        
        info.tax_rate = taxRate;
        
        const saveResponse = await fetch(`${API_BASE}/api/restaurant/info`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify(info)
        });
        
        const saveData = await saveResponse.json();
        
        if (saveData.success) {
            document.getElementById('tax-rate-display').textContent = taxRate;
            closeTaxSettingsModal();
            showNotification('Tax rate updated', 'success');
        } else {
            showNotification(saveData.error || 'Failed to save tax rate', 'error');
        }
    } catch (error) {
        console.error('Failed to save tax rate:', error);
        
        const info = JSON.parse(localStorage.getItem('restaurantInfo') || '{}');
        info.taxRate = taxRate;
        localStorage.setItem('restaurantInfo', JSON.stringify(info));
        
        document.getElementById('tax-rate-display').textContent = taxRate;
        closeTaxSettingsModal();
        showNotification('Tax rate updated', 'success');
    }
}

// =============================================
// DATA EXPORT FUNCTIONS (UPDATED with exchange rate)
// =============================================

function exportAllData() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    const data = {
        users: JSON.parse(localStorage.getItem('users') || '[]'),
        restaurantInfo: JSON.parse(localStorage.getItem('restaurantInfo') || '{}'),
        menuItems: JSON.parse(localStorage.getItem('menuItems') || '[]'),
        inventoryItems: JSON.parse(localStorage.getItem('inventoryItems') || '[]'),
        kitchenOrders: JSON.parse(localStorage.getItem('kitchenOrders') || '[]'),
        dailySales: JSON.parse(localStorage.getItem('dailySales') || '[]'),
        customers: JSON.parse(localStorage.getItem('customers') || '[]'),
        currencySymbol: currencySymbol,
        currencyCode: currencyCode,
        exchangeRate: exchangeRate,
        exportDate: new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pos-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    
    showNotification('Data exported successfully', 'success');
}

async function exportReport() {
    if (!hasPermission('reports')) {
        showNotification('Access denied', 'error');
        return;
    }
    
    const period = document.getElementById('report-period').value;
    const data = await getReportData(period);
    
    // Create PDF content
    const restaurant = await getRestaurantInfo();
    const now = new Date();
    
    const pdfContent = `
        <html>
        <head>
            <title>Sales Report - ${data.period_title}</title>
            <style>
                body {
                    font-family: 'Arial', sans-serif;
                    margin: 40px;
                    color: #333;
                }
                .header {
                    text-align: center;
                    margin-bottom: 30px;
                    padding-bottom: 20px;
                    border-bottom: 2px solid #2c3e50;
                }
                .header h1 {
                    color: #2c3e50;
                    margin: 0;
                    font-size: 28px;
                }
                .header h2 {
                    color: #7f8c8d;
                    margin: 5px 0 0;
                    font-size: 16px;
                    font-weight: normal;
                }
                .restaurant-details {
                    text-align: center;
                    margin-bottom: 20px;
                    color: #7f8c8d;
                }
                .summary-section {
                    background: #f8f9fa;
                    padding: 20px;
                    border-radius: 10px;
                    margin-bottom: 30px;
                    border-left: 5px solid #3498db;
                }
                .summary-grid {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 20px;
                    text-align: center;
                }
                .summary-label {
                    color: #7f8c8d;
                    font-size: 12px;
                    text-transform: uppercase;
                }
                .summary-value {
                    font-size: 24px;
                    font-weight: bold;
                }
                .summary-value.sales { color: #27ae60; }
                .summary-value.orders { color: #3498db; }
                .summary-value.avg { color: #e67e22; }
                table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-bottom: 30px;
                }
                th {
                    background: #34495e;
                    color: white;
                    padding: 12px;
                    text-align: left;
                }
                td {
                    padding: 10px;
                    border-bottom: 1px solid #ecf0f1;
                }
                tr:nth-child(even) {
                    background: #f8f9fa;
                }
                .footer {
                    margin-top: 50px;
                    text-align: center;
                    color: #7f8c8d;
                    font-size: 12px;
                    border-top: 1px dashed #bdc3c7;
                    padding-top: 20px;
                }
            </style>
        </head>
        <body>
            <div class="header">
                <h1>${restaurant.name || 'Restaurant POS'}</h1>
                <div class="restaurant-details">
                    ${restaurant.address ? restaurant.address + '<br>' : ''}
                    ${restaurant.city ? restaurant.city + ', ' : ''}${restaurant.phone ? 'Tel: ' + restaurant.phone : ''}
                </div>
                <h2>Sales Report - ${data.period_title}</h2>
                <p>Generated on: ${now.toLocaleDateString()} at ${now.toLocaleTimeString()}</p>
            </div>
            
            <div class="summary-section">
                <div class="summary-grid">
                    <div>
                        <div class="summary-label">Total Sales</div>
                        <div class="summary-value sales">${formatPrice(data.summary.total_sales)}</div>
                    </div>
                    <div>
                        <div class="summary-label">Total Orders</div>
                        <div class="summary-value orders">${data.summary.total_orders}</div>
                    </div>
                    <div>
                        <div class="summary-label">Average Order</div>
                        <div class="summary-value avg">${formatPrice(data.summary.avg_order_value)}</div>
                    </div>
                </div>
            </div>
            
            <h3>Sales by Category</h3>
            <table>
                <thead>
                    <tr>
                        <th>Category</th>
                        <th>Revenue</th>
                        <th>Percentage</th>
                    </tr>
                </thead>
                <tbody>
                    ${data.by_category.map(cat => `
                        <tr>
                            <td><strong>${cat.category}</strong></td>
                            <td>${formatPrice(cat.revenue)}</td>
                            <td>${data.summary.total_sales > 0 ? ((cat.revenue / data.summary.total_sales) * 100).toFixed(1) : 0}%</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            
            <h3>Top Selling Items</h3>
            <table>
                <thead>
                    <tr>
                        <th>Rank</th>
                        <th>Item</th>
                        <th>Quantity Sold</th>
                        <th>Revenue</th>
                    </tr>
                </thead>
                <tbody>
                    ${data.top_items.map((item, index) => `
                        <tr>
                            <td>#${index + 1}</td>
                            <td><strong>${item.name}</strong></td>
                            <td>${item.quantity_sold}</td>
                            <td>${formatPrice(item.revenue)}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            
            <div class="footer">
                <p>Thank you for using Restaurant POS System</p>
                <p>This report was generated automatically. For questions, please contact management.</p>
            </div>
        </body>
        </html>
    `;
    
    // Open print-friendly window
    const printWindow = window.open('', '_blank', 'width=800,height=600');
    if (printWindow) {
        printWindow.document.write(pdfContent);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
    } else {
        showNotification('Please allow popups to print the report', 'warning');
    }
}

// =============================================
// DATA LOADING FUNCTIONS
// =============================================

async function loadAllData() {
    await loadMenuItems();
    await loadInventory();
    await loadSavedKitchenOrders();
    await updateDashboardMetrics();
    
    const salesData = await getSalesData();
    if (salesData.length > 0) {
        updateCharts();
        updateTopItems();
    } else {
        updateCharts();
    }
    
    updateLowStockAlerts();
    
    if (hasPermission('reports')) {
        loadReports();
    }
}

async function refreshData() {
    await loadInventory();
    await loadSavedKitchenOrders();
    await updateDashboardMetrics();
    
    const salesData = await getSalesData();
    
    updateCharts();
    updateTopItems();
    
    updateLowStockAlerts();
    showNotification('Data refreshed!', 'success');
}

// =============================================
// TAB SWITCHING
// =============================================

function switchTab(tabName, event) {
    if (tabName === 'inventory' && !hasPermission('inventory')) {
        showNotification('Access denied', 'error');
        return;
    }
    if (tabName === 'reports' && !hasPermission('reports')) {
        showNotification('Access denied', 'error');
        return;
    }
    if (tabName === 'settings' && !hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    if (tabName === 'kitchen' && !hasPermission('kitchen') && currentUser.role !== 'cook') {
        showNotification('Access denied', 'error');
        return;
    }
    if (tabName === 'pos' && !hasPermission('pos')) {
        showNotification('Access denied', 'error');
        return;
    }
    
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    if (event) {
        event.currentTarget.classList.add('active');
    }
    
    document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.remove('active');
    });
    document.getElementById(`${tabName}-tab`).classList.add('active');
    
    const titles = {
        'overview': 'Overview',
        'pos': 'Point of Sale',
        'kitchen': 'Kitchen Display',
        'inventory': 'Inventory Management',
        'reports': 'Sales Reports',
        'settings': 'System Settings'
    };
    document.getElementById('page-title').textContent = titles[tabName];
    
    if (tabName === 'inventory') {
        loadInventory();
    }
    if (tabName === 'reports') {
        loadReports();
    }
    if (tabName === 'overview') {
        setTimeout(async () => {
            const salesData = await getSalesData();
            updateDashboardMetrics();
            updateCharts();
            updateTopItems();
            updateLowStockAlerts();
        }, 100);
    }
    if (tabName === 'kitchen') {
        renderKitchenOrders();
    }
}

// =============================================
// MENU FUNCTIONS - FOR POS DISPLAY
// =============================================

async function loadMenuItems() {
    try {
        const response = await fetch(`${API_BASE}/api/menu-items`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        if (data.items && data.items.length > 0) {
            menuItems = data.items;
        } else {
            const saved = localStorage.getItem('menuItems');
            menuItems = saved ? JSON.parse(saved) : [];
        }
    } catch (error) {
        console.error('Failed to load menu items:', error);
        const saved = localStorage.getItem('menuItems');
        menuItems = saved ? JSON.parse(saved) : [];
    }
    
    filterMenu('all');
}

function filterMenu(category, event) {
    currentFilter = category;
    
    document.querySelectorAll('.category-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    if (event && event.currentTarget) {
        event.currentTarget.classList.add('active');
    }
    
    renderMenu();
}

function searchMenu() {
    renderMenu();
}

function renderMenu() {
    const grid = document.getElementById('menu-grid');
    if (!grid) return;
    
    const searchTerm = document.getElementById('menu-search')?.value.toLowerCase() || '';
    
    let filtered = menuItems;
    
    if (currentFilter !== 'all') {
        filtered = filtered.filter(item => item.category === currentFilter);
    }
    
    if (searchTerm) {
        filtered = filtered.filter(item => 
            item.name.toLowerCase().includes(searchTerm)
        );
    }
    
    if (filtered.length === 0) {
        grid.innerHTML = '<div class="loading">No menu items found. Add items in Settings > Menu Management.</div>';
        return;
    }
    
    let html = '';
    filtered.forEach(item => {
        html += '<div class="menu-item" onclick="addToCart(' + item.id + ')">';
        html += '<div class="menu-item-name">' + item.name + '</div>';
        html += '<div class="price">' + formatPrice(item.price) + '</div>';
        html += '</div>';
    });
    
    grid.innerHTML = html;
}

// =============================================
// CART FUNCTIONS (UPDATED with Loyalty Discount)
// =============================================

function addToCart(itemId) {
    const item = menuItems.find(i => i.id === itemId);
    if (item) {
        cart.push({...item});
        renderCart();
        document.getElementById('checkout-btn').disabled = false;
        showNotification(`${item.name} added to cart`, 'success');
    }
}

function renderCart() {
    const cartDiv = document.getElementById('cart-items');
    if (!cartDiv) return;
    
    if (cart.length === 0) {
        cartDiv.innerHTML = '<div class="empty-cart">No items in order</div>';
        updateCartTotals();
        return;
    }
    
    // Group identical items for display
    const itemMap = new Map();
    cart.forEach(item => {
        const key = `${item.id}-${item.name}`;
        if (itemMap.has(key)) {
            const existing = itemMap.get(key);
            existing.quantity += 1;
        } else {
            itemMap.set(key, {
                ...item,
                quantity: 1
            });
        }
    });
    
    const groupedCart = Array.from(itemMap.values());
    
    let html = '';
    groupedCart.forEach(item => {
        html += '<div class="cart-item">';
        html += '<div class="cart-item-info">';
        html += '<div class="cart-item-name">' + item.name + (item.quantity > 1 ? ' (x' + item.quantity + ')' : '') + '</div>';
        html += '</div>';
        html += '<div class="cart-item-price">' + formatPrice(item.price * item.quantity) + '</div>';
        html += '<div class="cart-item-actions">';
        html += '<button onclick="removeFromCartByItemId(' + item.id + ')"><i class="fas fa-trash"></i></button>';
        html += '</div>';
        html += '</div>';
    });
    
    cartDiv.innerHTML = html;
    updateCartTotals();
}

function removeFromCartByItemId(itemId) {
    for (let i = cart.length - 1; i >= 0; i--) {
        if (cart[i].id === itemId) {
            cart.splice(i, 1);
            break;
        }
    }
    renderCart();
    document.getElementById('checkout-btn').disabled = cart.length === 0;
}

function clearCart() {
    cart = [];
    selectedCustomer = null; // Clear selected customer when cart is cleared
    hideCustomerSelection();
    renderCart();
    document.getElementById('checkout-btn').disabled = true;
}

// Calculate loyalty discount based on customer points
function calculateLoyaltyDiscount() {
    if (!selectedCustomer) return 0;
    
    const points = selectedCustomer.loyaltyPoints || 0;
    
    // Tier system: Bronze (0-499): 0%, Silver (500-999): 5%, Gold (1000+): 10%
    if (points >= 1000) {
        return 0.10; // 10% discount for Gold tier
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

// Get customer tier name
function getCustomerTier(points) {
    if (points >= 1000) return 'Gold';
    if (points >= 500) return 'Silver';
    return 'Bronze';
}

function updateCartTotals() {
    const subtotalKES = cart.reduce((sum, item) => sum + item.price, 0);
    const taxRate = parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0');
    
    // Calculate loyalty discount
    loyaltyDiscount = 0;
    const discountRate = calculateLoyaltyDiscount();
    if (discountRate > 0) {
        loyaltyDiscount = subtotalKES * discountRate;
    }
    
    const discountedSubtotalKES = subtotalKES - loyaltyDiscount;
    const taxKES = discountedSubtotalKES * (taxRate / 100);
    const totalKES = discountedSubtotalKES + taxKES;
    
    // Calculate points to earn
    pointsEarned = calculatePointsToEarn(subtotalKES);
    
    // Update display with converted prices
    document.getElementById('cart-subtotal').textContent = formatPrice(subtotalKES);
    
    const discountRow = document.getElementById('discount-row');
    if (loyaltyDiscount > 0) {
        discountRow.style.display = 'flex';
        document.getElementById('cart-discount').textContent = '-' + formatPrice(loyaltyDiscount);
    } else {
        discountRow.style.display = 'none';
    }
    
    document.getElementById('cart-tax').textContent = formatPrice(taxKES);
    document.getElementById('cart-total').textContent = formatPrice(totalKES);
    
    const pointsRow = document.getElementById('points-to-earn-row');
    if (selectedCustomer && pointsEarned > 0) {
        pointsRow.style.display = 'flex';
        document.getElementById('points-to-earn').textContent = pointsEarned;
    } else {
        pointsRow.style.display = 'none';
    }
}

// =============================================
// INVENTORY FUNCTIONS (UPDATED with currency conversion)
// =============================================

async function loadInventory() {
    try {
        const response = await fetch(`${API_BASE}/api/inventory`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        inventoryItems = data.inventory || [];
    } catch (error) {
        console.error('Failed to load inventory from API:', error);
        const saved = localStorage.getItem('inventoryItems');
        inventoryItems = saved ? JSON.parse(saved) : [];
    }
    
    renderInventory(inventoryItems);
    populateInventoryDropdown();
}

function renderInventory(items) {
    const tbody = document.getElementById('inventory-body');
    if (!tbody) return;
    
    if (!items || items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="loading">No inventory items. Click "Add Item" to get started.</td></tr>';
        
        document.getElementById('total-inventory-value').textContent = formatPrice(0);
        document.getElementById('low-stock-count').textContent = '0';
        const badge = document.getElementById('inventory-badge');
        if (badge) {
            badge.textContent = '0';
            badge.style.display = 'none';
        }
        return;
    }
    
    const lowStock = items.filter(item => item.stock > 0 && item.stock <= item.reorder).length;
    const outOfStock = items.filter(item => item.stock <= 0).length;
    const totalValueKES = calculateTotalInventoryValue();
    
    document.getElementById('low-stock-count').textContent = lowStock + outOfStock;
    document.getElementById('total-inventory-value').textContent = formatPrice(totalValueKES);
    
    const alertCount = lowStock + outOfStock;
    const badge = document.getElementById('inventory-badge');
    if (badge) {
        badge.textContent = alertCount;
        badge.style.display = alertCount > 0 ? 'inline-block' : 'none';
    }
    
    let html = '';
    items.forEach(item => {
        if (!item) return;
        
        let statusClass = 'badge-success';
        let statusText = 'OK';
        
        if (item.stock <= 0) {
            statusClass = 'badge-danger';
            statusText = 'Out of Stock';
        } else if (item.stock <= item.reorder) {
            statusClass = 'badge-warning';
            statusText = 'Low Stock';
        }
        
        let stockDisplay = item.stock;
        if (item.unit === 'kg' || item.unit === 'liter' || item.unit === 'g' || item.unit === 'ml') {
            stockDisplay = parseFloat(item.stock).toFixed(1);
        } else {
            stockDisplay = Math.round(item.stock);
        }
        
        let unitDisplay = item.unit || 'each';
        const unitMap = {
            'kg': 'kg',
            'g': 'g',
            'liter': 'L',
            'ml': 'ml',
            'piece': 'pcs',
            'bunch': 'bunches',
            'head': 'heads',
            'crate': 'crates',
            'bottle': 'bottles',
            'pack': 'packs',
            'meter': 'm',
            'whole': 'whole'
        };
        unitDisplay = unitMap[item.unit] || item.unit;
        
        const matchingMenuItem = menuItems.find(menuItem => 
            menuItem && menuItem.name && item.name && 
            menuItem.name.toLowerCase().includes(item.name.toLowerCase())
        );
        
        const warningIcon = (item.stock <= 0 && matchingMenuItem) ? 
            '<span class="warning-icon" title="This item is on the menu but out of stock!">⚠️</span> ' : '';
        
        html += '<tr>';
        html += '<td>' + warningIcon + (item.name || 'Unnamed Item') + '</td>';
        html += '<td>' + stockDisplay + '</td>';
        html += '<td>' + unitDisplay + '</td>';
        html += '<td><span class="' + statusClass + '">' + statusText + '</span></td>';
        html += '<td>';
        
        if (hasPermission('inventory')) {
            html += '<div class="action-buttons">';
            html += '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' + item.id + ')">Receive</button>';
            html += '<button class="delete-btn" onclick="showDeleteModal(' + item.id + ')"><i class="fas fa-trash"></i></button>';
            html += '</div>';
        } else {
            html += '-';
        }
        
        html += '</td>';
        html += '</tr>';
    });
    
    tbody.innerHTML = html;
}

function calculateTotalInventoryValue() {
    if (!inventoryItems.length) return 0;
    return inventoryItems.reduce((sum, item) => sum + ((item.cost || 0) * (item.stock || 0)), 0);
}

function populateInventoryDropdown() {
    const select = document.getElementById('receive-item');
    if (!select) return;
    
    if (!inventoryItems.length) {
        select.innerHTML = '<option value="">No items available</option>';
        return;
    }
    
    let options = '<option value="">-- Select Item --</option>';
    inventoryItems.forEach(item => {
        let stockDisplay = item.stock;
        if (item.unit === 'kg' || item.unit === 'liter' || item.unit === 'g' || item.unit === 'ml') {
            stockDisplay = parseFloat(item.stock).toFixed(1);
        } else {
            stockDisplay = Math.round(item.stock);
        }
        
        const stockStatus = item.stock <= 0 ? 'OUT OF STOCK' : 
                           (item.stock <= item.reorder ? 'LOW' : '');
        
        const statusText = stockStatus ? ` [${stockStatus}]` : '';
        
        options += `<option value="${item.id}">${item.name} (Current: ${stockDisplay} ${item.unit})${statusText}</option>`;
    });
    
    select.innerHTML = options;
}

function showAddInventoryModal() {
    if (!hasPermission('inventory')) {
        showNotification('Access denied', 'error');
        return;
    }
    
    const unitSelect = document.getElementById('new-item-unit');
    if (unitSelect) {
        unitSelect.innerHTML = `
            <option value="kg">Kilograms (kg) - Meat, Flour, Sugar</option>
            <option value="g">Grams (g) - Spices, Tea Leaves</option>
            <option value="liter">Liters - Milk, Oil, Juice</option>
            <option value="ml">Milliliters - Soda, Syrup</option>
            <option value="piece">Piece - Sausages, Fish, Eggs</option>
            <option value="bunch">Bunch - Sukuma Wiki, Coriander</option>
            <option value="head">Head - Cabbage, Lettuce</option>
            <option value="crate">Crate - Beers, Sodas (12 pieces)</option>
            <option value="bottle">Bottle - Soda, Beer, Water</option>
            <option value="pack">Pack - Sausages, Samosa Pastry</option>
            <option value="meter">Meter - Mutura Intestines</option>
            <option value="whole">Whole - Fish, Pineapple, Chicken</option>
        `;
    }
    
    suggestInventoryItems();
    document.getElementById('add-inventory-modal').style.display = 'flex';
}

function suggestInventoryItems() {
    const menuItems = JSON.parse(localStorage.getItem('menuItems') || '[]');
    const inventoryItems = JSON.parse(localStorage.getItem('inventoryItems') || '[]');
    
    const missingInventory = menuItems.filter(menuItem => {
        return !inventoryItems.some(invItem => 
            invItem.name && invItem.name.toLowerCase() === menuItem.name.toLowerCase()
        );
    });
    
    let suggestionsEl = document.getElementById('inventory-suggestions');
    if (!suggestionsEl) {
        const modalBody = document.querySelector('#add-inventory-modal .modal-body');
        if (modalBody) {
            const suggestions = document.createElement('div');
            suggestions.id = 'inventory-suggestions';
            suggestions.className = 'inventory-suggestions';
            suggestions.style.marginBottom = '20px';
            suggestions.style.padding = '15px';
            suggestions.style.background = '#e8f4fd';
            suggestions.style.borderRadius = '8px';
            suggestions.style.borderLeft = '4px solid #3498db';
            modalBody.insertBefore(suggestions, modalBody.firstChild);
            suggestionsEl = suggestions;
        }
    }
    
    if (suggestionsEl) {
        if (missingInventory.length > 0) {
            let html = '<h4 style="margin: 0 0 10px 0; color: #2c3e50; font-size: 14px;">';
            html += '<i class="fas fa-lightbulb" style="color: #f39c12;"></i> Suggested Inventory Items';
            html += '</h4>';
            html += '<p style="margin: 0 0 10px 0; color: #2c3e50; font-size: 13px;">';
            html += 'These items are on your menu but not in inventory:';
            html += '</p>';
            html += '<div style="display: flex; flex-wrap: wrap; gap: 8px;">';
            
            missingInventory.slice(0, 5).forEach(item => {
                const suggestedCost = item.price * 0.3; // 30% of menu price as estimated cost
                html += '<button class="btn-sm btn-secondary" onclick="quickAddInventoryItem(\'' + item.name + '\', \'kg\', 10, ' + suggestedCost.toFixed(2) + ')">';
                html += '<i class="fas fa-plus"></i> ' + item.name;
                html += '</button>';
            });
            
            if (missingInventory.length > 5) {
                html += '<span style="font-size: 12px; color: #7f8c8d;">+' + (missingInventory.length - 5) + ' more</span>';
            }
            
            html += '</div>';
            suggestionsEl.innerHTML = html;
        } else {
            suggestionsEl.innerHTML = '<h4 style="margin: 0 0 5px 0; color: #27ae60; font-size: 14px;">' +
                '<i class="fas fa-check-circle"></i> All menu items have inventory</h4>' +
                '<p style="margin: 0; color: #2c3e50; font-size: 13px;">' +
                'Great! Every menu item has corresponding inventory tracking.</p>';
        }
    }
}

function quickAddInventoryItem(name, unit, reorder, cost) {
    document.getElementById('new-item-name').value = name;
    document.getElementById('new-item-unit').value = unit;
    document.getElementById('new-item-reorder').value = reorder;
    document.getElementById('new-item-cost').value = cost.toFixed(2);
    
    showNotification(`Ready to add ${name} to inventory`, 'success');
}

function closeAddInventoryModal() {
    document.getElementById('add-inventory-modal').style.display = 'none';
    document.getElementById('new-item-name').value = '';
    document.getElementById('new-item-unit').value = 'kg';
    document.getElementById('new-item-reorder').value = '';
    document.getElementById('new-item-cost').value = '';
    
    const suggestionsEl = document.getElementById('inventory-suggestions');
    if (suggestionsEl) {
        suggestionsEl.remove();
    }
}

async function addInventoryItem() {
    const name = document.getElementById('new-item-name').value.trim();
    const unit = document.getElementById('new-item-unit').value;
    const reorder = parseInt(document.getElementById('new-item-reorder').value);
    const costKES = parseFloat(document.getElementById('new-item-cost').value);
    
    if (!name) {
        showNotification('Please enter item name', 'error');
        return;
    }
    
    if (isNaN(reorder) || reorder <= 0) {
        showNotification('Please enter valid reorder level', 'error');
        return;
    }
    
    if (isNaN(costKES) || costKES <= 0) {
        showNotification('Please enter valid cost in KSh', 'error');
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/inventory`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({
                name: name,
                unit: unit,
                reorder: reorder,
                cost: costKES // Store in KES
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadInventory();
            closeAddInventoryModal();
            
            const menuItem = menuItems.find(item => item.name.toLowerCase() === name.toLowerCase());
            if (menuItem) {
                showNotification(`Added ${name} to inventory. This item is on the menu - remember to stock it!`, 'success');
            } else {
                showNotification(`Added ${name} to inventory`, 'success');
            }
            
            checkInventoryWarnings();
        } else {
            showNotification(data.error || 'Failed to add inventory item', 'error');
        }
    } catch (error) {
        console.error('Failed to add inventory item:', error);
        
        const existingItem = inventoryItems.find(item => 
            item.name && item.name.toLowerCase() === name.toLowerCase()
        );
        
        if (existingItem) {
            showNotification(`"${name}" already exists in inventory!`, 'warning');
            return;
        }
        
        const newId = inventoryItems.length > 0 ? Math.max(...inventoryItems.map(i => i.id)) + 1 : 1;
        
        const newItem = {
            id: newId,
            name: name,
            stock: 0,
            unit: unit,
            reorder: reorder,
            cost: costKES, // Store in KES
            status: 'out'
        };
        
        inventoryItems.push(newItem);
        localStorage.setItem('inventoryItems', JSON.stringify(inventoryItems));
        
        renderInventory(inventoryItems);
        populateInventoryDropdown();
        closeAddInventoryModal();
        
        const menuItem = menuItems.find(item => item.name.toLowerCase() === name.toLowerCase());
        if (menuItem) {
            showNotification(`Added ${name} to inventory. This item is on the menu - remember to stock it!`, 'success');
        } else {
            showNotification(`Added ${name} to inventory`, 'success');
        }
        
        checkInventoryWarnings();
    }
}

function showReceiveStockModal(itemId = null) {
    if (!hasPermission('inventory')) {
        showNotification('Access denied', 'error');
        return;
    }
    
    populateInventoryDropdown();
    
    if (itemId) {
        document.getElementById('receive-item').value = itemId;
    }
    
    document.getElementById('receive-stock-modal').style.display = 'flex';
}

function closeReceiveStockModal() {
    document.getElementById('receive-stock-modal').style.display = 'none';
    document.getElementById('receive-quantity').value = '';
}

async function receiveStock() {
    const itemId = document.getElementById('receive-item').value;
    const quantity = parseFloat(document.getElementById('receive-quantity').value);
    
    if (!itemId) {
        showNotification('Please select an item', 'error');
        return;
    }
    
    if (!quantity || quantity <= 0) {
        showNotification('Please enter valid quantity', 'error');
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/inventory/${itemId}/receive`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({ quantity: quantity })
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadInventory();
            closeReceiveStockModal();
            showNotification(`Received ${quantity} units`, 'success');
        } else {
            showNotification(data.error || 'Failed to receive stock', 'error');
        }
    } catch (error) {
        console.error('Failed to receive stock:', error);
        
        const item = inventoryItems.find(i => i.id == itemId);
        if (item) {
            const oldStock = item.stock;
            item.stock += quantity;
            
            if (item.stock <= 0) {
                item.status = 'out';
            } else if (item.stock <= item.reorder) {
                item.status = 'low';
            } else {
                item.status = 'ok';
            }
            
            localStorage.setItem('inventoryItems', JSON.stringify(inventoryItems));
            
            renderInventory(inventoryItems);
            populateInventoryDropdown();
            closeReceiveStockModal();
            
            showNotification(`Received ${quantity} ${item.unit} of ${item.name}`, 'success');
            
            if (oldStock <= 0 && item.stock > 0) {
                showNotification(`✅ ${item.name} is now back in stock!`, 'success');
            }
        }
    }
}

function showDeleteModal(itemId) {
    itemToDelete = itemId;
    deleteCallback = confirmDeleteItem;
    document.getElementById('delete-message').textContent = 'Are you sure you want to delete this inventory item?';
    document.getElementById('delete-confirm-modal').style.display = 'flex';
}

function closeDeleteModal() {
    document.getElementById('delete-confirm-modal').style.display = 'none';
    itemToDelete = null;
    deleteCallback = null;
}

function confirmDelete() {
    if (deleteCallback) {
        deleteCallback();
    }
    closeDeleteModal();
}

async function confirmDeleteItem() {
    try {
        const response = await fetch(`${API_BASE}/api/inventory/${itemToDelete}`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadInventory();
            showNotification('Item deleted successfully', 'success');
        } else {
            showNotification(data.error || 'Failed to delete item', 'error');
        }
    } catch (error) {
        console.error('Failed to delete inventory item via API:', error);
        
        const deletedItem = inventoryItems.find(i => i.id === itemToDelete);
        
        if (deletedItem) {
            inventoryItems = inventoryItems.filter(i => i.id !== itemToDelete);
            localStorage.setItem('inventoryItems', JSON.stringify(inventoryItems));
            
            renderInventory(inventoryItems);
            populateInventoryDropdown();
            
            const menuItem = menuItems.find(item => item.name.toLowerCase() === deletedItem.name.toLowerCase());
            if (menuItem) {
                showNotification(`⚠️ Warning: ${deletedItem.name} is on the menu but removed from inventory!`, 'warning');
            } else {
                showNotification('Item deleted locally', 'success');
            }
        } else {
            showNotification('Item not found', 'error');
        }
    }
}

function checkInventoryWarnings() {
    if (!inventoryItems || !menuItems) return;
    
    const outOfStockMenuItems = menuItems.filter(menuItem => {
        const inventoryItem = inventoryItems.find(invItem => 
            invItem.name && invItem.name.toLowerCase() === menuItem.name.toLowerCase()
        );
        return inventoryItem && inventoryItem.stock <= 0;
    });
    
    if (outOfStockMenuItems.length > 0) {
        const items = outOfStockMenuItems.map(i => i.name).join(', ');
        showNotification(`⚠️ OUT OF STOCK: ${items} are on the menu but have no inventory!`, 'error');
    }
    
    const lowStockItems = inventoryItems.filter(item => 
        item.stock > 0 && item.stock <= item.reorder && 
        menuItems.some(menuItem => menuItem.name.toLowerCase() === item.name.toLowerCase())
    );
    
    if (lowStockItems.length > 0) {
        const items = lowStockItems.map(i => i.name).join(', ');
        showNotification(`⚠️ LOW STOCK: ${items} are running low!`, 'warning');
    }
}

// =============================================
// OVERVIEW DASHBOARD FUNCTIONS
// =============================================

async function updateDashboardMetrics() {
    const salesData = await getSalesData();
    
    const now = new Date();
    const today = now.toLocaleDateString();
    
    const todaySales = salesData.filter(sale => sale.date === today);
    
    const todayTotalKES = todaySales.reduce((sum, sale) => sum + (sale.total || 0), 0);
    const todayOrders = todaySales.length;
    const avgOrderValueKES = todayOrders > 0 ? todayTotalKES / todayOrders : 0;
    
    const todaySalesEl = document.getElementById('today-sales');
    if (todaySalesEl) {
        todaySalesEl.textContent = formatPrice(todayTotalKES);
    }
    
    const todayOrdersEl = document.getElementById('today-orders');
    if (todayOrdersEl) {
        todayOrdersEl.textContent = todayOrders;
    }
    
    const avgOrderEl = document.getElementById('avg-order');
    if (avgOrderEl) {
        avgOrderEl.textContent = formatPrice(avgOrderValueKES);
    }
    
    const activeTablesEl = document.getElementById('active-tables');
    if (activeTablesEl) {
        activeTablesEl.textContent = `${kitchenOrders.length}/8`;
    }
}

async function updateTopItems() {
    const tbody = document.getElementById('top-items-body');
    if (!tbody) return;
    
    const salesData = await getSalesData();
    
    if (!salesData || salesData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="loading">No sales data yet. Complete a sale to see top items.</td></tr>';
        return;
    }
    
    const itemSales = new Map();
    
    salesData.forEach(sale => {
        if (sale.items) {
            let items = sale.items;
            
            if (typeof items === 'string') {
                try {
                    items = JSON.parse(items);
                } catch (e) {
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    const itemName = item.name;
                    const itemPriceKES = item.price || 0;
                    
                    if (itemSales.has(itemName)) {
                        const existing = itemSales.get(itemName);
                        existing.quantity += 1;
                        existing.revenue += itemPriceKES;
                    } else {
                        itemSales.set(itemName, {
                            name: itemName,
                            quantity: 1,
                            revenue: itemPriceKES
                        });
                    }
                });
            }
        }
    });
    
    const topItems = Array.from(itemSales.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5);
    
    if (topItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="loading">No sales data yet. Complete a sale to see top items.</td></tr>';
        return;
    }
    
    let html = '';
    topItems.forEach((item, index) => {
        const inventoryItem = inventoryItems.find(inv => 
            inv.name && item.name && inv.name.toLowerCase() === item.name.toLowerCase()
        );
        
        const stockWarning = (inventoryItem && inventoryItem.stock <= inventoryItem.reorder) ? 
            ' <span class="warning-badge" style="color: #e74c3c; font-size: 11px;">(Low Stock)</span>' : '';
        
        html += '<tr>';
        html += '<td>';
        if (index === 0) html += '🥇 ';
        else if (index === 1) html += '🥈 ';
        else if (index === 2) html += '🥉 ';
        html += '<strong>' + (item.name || 'Unknown') + '</strong>' + stockWarning;
        html += '</td>';
        html += '<td>' + (item.quantity || 0) + '</td>';
        html += '<td>' + formatPrice(item.revenue || 0) + '</td>';
        html += '</tr>';
    });
    
    tbody.innerHTML = html;
}

function updateLowStockAlerts() {
    const alertsDiv = document.getElementById('low-stock-alerts');
    if (!alertsDiv) return;
    
    alertsDiv.innerHTML = '';
    
    if (!inventoryItems || inventoryItems.length === 0) {
        alertsDiv.innerHTML = '<div class="alert alert-info">No inventory items yet. Click "Add Item" in Inventory tab to get started.</div>';
        return;
    }
    
    const lowStock = inventoryItems.filter(item => item.stock > 0 && item.stock <= item.reorder);
    const outOfStock = inventoryItems.filter(item => item.stock <= 0);
    
    if (lowStock.length === 0 && outOfStock.length === 0) {
        alertsDiv.innerHTML = '<div class="alert alert-success">✅ All stock levels are good</div>';
        return;
    }
    
    // Show out of stock items first (red alerts)
    outOfStock.forEach(item => {
        const isOnMenu = menuItems.some(menuItem => 
            menuItem.name && menuItem.name.toLowerCase() === item.name.toLowerCase()
        );
        const menuWarning = isOnMenu ? ' ⚠️ ON MENU' : '';
        
        const alertItem = document.createElement('div');
        alertItem.className = 'alert alert-danger';
        
        let stockDisplay = item.stock;
        if (item.unit === 'kg' || item.unit === 'liter' || item.unit === 'g' || item.unit === 'ml') {
            stockDisplay = parseFloat(item.stock).toFixed(1);
        } else {
            stockDisplay = Math.round(item.stock);
        }
        
        let html = '<div style="display: flex; align-items: center; gap: 10px; padding: 8px 12px;">';
        html += '<i class="fas fa-exclamation-triangle" style="color: #e74c3c;"></i>';
        html += '<div style="flex: 1;">';
        html += '<strong>' + item.name + '</strong>';
        html += '<span style="color: #7f8c8d; margin-left: 5px;">- OUT OF STOCK!' + menuWarning + '</span>';
        html += '</div>';
        
        if (hasPermission('inventory')) {
            html += '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' + item.id + ')">';
            html += '<i class="fas fa-plus"></i> Order';
            html += '</button>';
        }
        
        html += '</div>';
        alertItem.innerHTML = html;
        alertsDiv.appendChild(alertItem);
    });
    
    // Show low stock items (yellow alerts)
    lowStock.forEach(item => {
        const alertItem = document.createElement('div');
        alertItem.className = 'alert alert-warning';
        
        let stockDisplay = item.stock;
        if (item.unit === 'kg' || item.unit === 'liter' || item.unit === 'g' || item.unit === 'ml') {
            stockDisplay = parseFloat(item.stock).toFixed(1);
        } else {
            stockDisplay = Math.round(item.stock);
        }
        
        let html = '<div style="display: flex; align-items: center; gap: 10px; padding: 8px 12px;">';
        html += '<i class="fas fa-exclamation-circle" style="color: #f39c12;"></i>';
        html += '<div style="flex: 1;">';
        html += '<strong>' + item.name + '</strong>';
        html += '<span style="color: #7f8c8d; margin-left: 5px;">- Low stock: ' + stockDisplay + ' ' + item.unit + ' remaining (Reorder at: ' + item.reorder + ')</span>';
        html += '</div>';
        
        if (hasPermission('inventory')) {
            html += '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' + item.id + ')">';
            html += '<i class="fas fa-plus"></i> Order';
            html += '</button>';
        }
        
        html += '</div>';
        alertItem.innerHTML = html;
        alertsDiv.appendChild(alertItem);
    });
}

// =============================================
// KITCHEN FUNCTIONS
// =============================================

async function loadSavedKitchenOrders() {
    try {
        const response = await fetch(`${API_BASE}/api/kitchen-orders`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        if (data.orders && data.orders.length > 0) {
            kitchenOrders = data.orders;
        } else {
            const saved = localStorage.getItem('kitchenOrders');
            kitchenOrders = saved ? JSON.parse(saved) : [];
        }
    } catch (error) {
        console.error('Failed to load kitchen orders:', error);
        const saved = localStorage.getItem('kitchenOrders');
        kitchenOrders = saved ? JSON.parse(saved) : [];
    }
    
    renderKitchenOrders();
}

function saveKitchenOrders() {
    localStorage.setItem('kitchenOrders', JSON.stringify(kitchenOrders));
}

function renderKitchenOrders() {
    const container = document.getElementById('kitchen-orders');
    if (!container) return;
    
    const clearBtn = document.getElementById('clear-completed-btn');
    if (clearBtn && currentUser) {
        const perms = currentUser.permissions || {};
        if (perms.reports || perms.settings || currentUser.role === 'admin') {
            clearBtn.style.display = 'inline-flex';
        } else {
            clearBtn.style.display = 'none';
        }
    }
    
    if (!kitchenOrders || kitchenOrders.length === 0) {
        container.innerHTML = '<div class="loading">No active orders</div>';
        updateKitchenBadges();
        return;
    }
    
    const sortedOrders = [...kitchenOrders].sort((a, b) => {
        const statusOrder = { 'new': 0, 'preparing': 1, 'ready': 2 };
        if (statusOrder[a.status] !== statusOrder[b.status]) {
            return statusOrder[a.status] - statusOrder[b.status];
        }
        return new Date(`1970/01/01 ${b.time}`) - new Date(`1970/01/01 ${a.time}`);
    });
    
    updateKitchenBadges();
    
    let html = '';
    sortedOrders.forEach(order => {
        const canUpdate = hasPermission('kitchen') || currentUser?.role === 'cook';
        
        const printOrder = {
            id: order.id,
            table: order.table_number === 'Takeout' ? 'takeout' : 
                   order.table_number === 'Delivery' ? 'delivery' : 
                   order.table_number.replace('Table ', ''),
            items: order.items.map(item => ({
                name: item.name,
                quantity: item.quantity
            })),
            staff: order.created_by
        };
        
        const printOrderJson = JSON.stringify(printOrder).replace(/'/g, "\\'");
        
        html += '<div class="kitchen-order-card ' + order.status + '">';
        html += '<div class="kitchen-order-header">';
        html += '<span class="kitchen-order-table">' + (order.table_number || 'Unknown') + '</span>';
        html += '<span class="kitchen-order-time">' + (order.time || '') + '</span>';
        html += '</div>';
        html += '<div class="kitchen-order-items">';
        
        if (order.items && order.items.length > 0) {
            order.items.forEach(item => {
                html += '<div class="kitchen-order-item">' + (item.quantity || 1) + 'x ' + (item.name || 'Unknown') + '</div>';
            });
        } else {
            html += '<div class="kitchen-order-item">No items</div>';
        }
        
        html += '</div>';
        html += '<div class="kitchen-order-footer">';
        html += '<i class="fas fa-user"></i> Taken by: ' + (order.created_by || 'Unknown');
        html += '</div>';
        html += '<div class="kitchen-order-actions">';
        
        if (canUpdate) {
            if (order.status === 'new') {
                html += '<button class="btn-secondary" onclick="updateOrderStatus(' + order.id + ', \'preparing\')">Start Preparing</button>';
            } else if (order.status === 'preparing') {
                html += '<button class="btn-primary" onclick="updateOrderStatus(' + order.id + ', \'ready\')">Mark Ready</button>';
            } else if (order.status === 'ready') {
                html += '<span class="badge-success">✓ Ready</span>';
            }
        }
        
        html += '<button class="btn-info" onclick=\'printKitchenTicket(' + printOrderJson + ')\' style="margin-left: 5px;">';
        html += '<i class="fas fa-print"></i> Print';
        html += '</button>';
        html += '</div>';
        html += '</div>';
    });
    
    container.innerHTML = html;
}

function updateKitchenBadges() {
    const newCount = kitchenOrders.filter(o => o.status === 'new').length;
    const preparingCount = kitchenOrders.filter(o => o.status === 'preparing').length;
    const readyCount = kitchenOrders.filter(o => o.status === 'ready').length;
    
    const kitchenBadge = document.getElementById('kitchen-badge');
    if (kitchenBadge) {
        kitchenBadge.textContent = kitchenOrders.length;
    }
    
    const newCountEl = document.getElementById('new-count');
    if (newCountEl) newCountEl.textContent = newCount;
    
    const preparingCountEl = document.getElementById('preparing-count');
    if (preparingCountEl) preparingCountEl.textContent = preparingCount;
    
    const readyCountEl = document.getElementById('ready-count');
    if (readyCountEl) readyCountEl.textContent = readyCount;
}

async function updateOrderStatus(orderId, newStatus) {
    const orderIndex = kitchenOrders.findIndex(o => o.id === orderId);
    if (orderIndex === -1) {
        showNotification('Order not found', 'error');
        return;
    }
    
    kitchenOrders[orderIndex].status = newStatus;
    renderKitchenOrders();
    saveKitchenOrders();
    
    showNotification(`Order status updated to ${newStatus}`, 'success');
    
    if (newStatus === 'ready') {
        setTimeout(() => {
            const orderStillReady = kitchenOrders.find(o => o.id === orderId && o.status === 'ready');
            if (orderStillReady) {
                kitchenOrders = kitchenOrders.filter(o => o.id !== orderId);
                renderKitchenOrders();
                saveKitchenOrders();
            }
        }, 300000);
    }
    
    try {
        await fetch(`${API_BASE}/api/kitchen-orders/${orderId}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({ status: newStatus })
        });
    } catch (error) {
        console.error('Failed to update order status via API:', error);
    }
}

function addOrderToKitchen(order) {
    const tableDisplay = order.table === 'takeout' ? 'Takeout' : 
                        order.table === 'delivery' ? 'Delivery' : 
                        `Table ${order.table}`;
    
    const itemMap = new Map();
    order.items.forEach(item => {
        if (itemMap.has(item.name)) {
            itemMap.set(item.name, itemMap.get(item.name) + 1);
        } else {
            itemMap.set(item.name, 1);
        }
    });
    
    const groupedItems = [];
    itemMap.forEach((quantity, name) => {
        groupedItems.push({
            name: name,
            quantity: quantity
        });
    });
    
    const newOrder = {
        id: order.id,
        table_number: tableDisplay,
        time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        status: 'new',
        created_by: currentUser ? currentUser.name : 'Unknown',
        items: groupedItems
    };
    
    kitchenOrders.unshift(newOrder);
    renderKitchenOrders();
    saveKitchenOrders();
    
    showNotification('Order sent to kitchen', 'success');
}

async function clearCompletedOrders() {
    if (!hasPermission('reports') && !hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    const completedOrders = kitchenOrders.filter(o => o.status === 'ready');
    
    if (completedOrders.length === 0) {
        showNotification('No completed orders to clear', 'info');
        return;
    }
    
    if (!confirm(`Are you sure you want to clear ${completedOrders.length} completed order(s)?`)) {
        return;
    }
    
    try {
        const response = await fetch(`${API_BASE}/api/kitchen-orders/completed`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        
        if (data.success) {
            await loadSavedKitchenOrders();
            showNotification(`${completedOrders.length} completed order(s) cleared`, 'success');
        } else {
            showNotification(data.error || 'Failed to clear orders', 'error');
        }
    } catch (error) {
        console.error('Failed to clear completed orders via API:', error);
        
        kitchenOrders = kitchenOrders.filter(o => o.status !== 'ready');
        saveKitchenOrders();
        renderKitchenOrders();
        updateDashboardMetrics();
        
        showNotification(`${completedOrders.length} completed order(s) cleared locally`, 'success');
    }
}

// =============================================
// CUSTOMER MANAGEMENT FUNCTIONS
// =============================================

// Load customers from localStorage
function loadCustomers() {
    const saved = localStorage.getItem('customers');
    customers = saved ? JSON.parse(saved) : [];
}

// Save customers to localStorage
function saveCustomers() {
    localStorage.setItem('customers', JSON.stringify(customers));
}

// Open customer management modal (from settings)
function openCustomerManagement() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    renderCustomersTable();
    document.getElementById('customer-management-modal').style.display = 'flex';
}

function closeCustomerManagementModal() {
    document.getElementById('customer-management-modal').style.display = 'none';
}

// Render customers table in management modal
function renderCustomersTable() {
    const tbody = document.getElementById('customers-table-body');
    if (!tbody) return;
    
    if (!customers || customers.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading">No customers yet. Add customers from the POS screen.</td></tr>';
        return;
    }
    
    let html = '';
    customers.forEach(customer => {
        const tier = getCustomerTier(customer.loyaltyPoints || 0);
        const tierClass = tier === 'Gold' ? 'badge-warning' : (tier === 'Silver' ? 'badge-info' : 'badge-secondary');
        
        html += '<tr>';
        html += '<td><strong>' + (customer.name || 'Unknown') + '</strong></td>';
        html += '<td>' + (customer.phone || '-') + '</td>';
        html += '<td>' + (customer.email || '-') + '</td>';
        html += '<td><span class="' + tierClass + '">' + (customer.loyaltyPoints || 0) + ' pts</span></td>';
        html += '<td><span class="badge-' + tier.toLowerCase() + '">' + tier + '</span></td>';
        html += '<td>' + formatPrice(customer.totalSpent || 0) + '</td>';
        html += '<td>';
        html += '<button class="btn-sm btn-primary" onclick="editCustomer(' + customer.id + ')"><i class="fas fa-edit"></i></button> ';
        html += '<button class="btn-sm btn-danger" onclick="deleteCustomer(' + customer.id + ')"><i class="fas fa-trash"></i></button>';
        html += '</td>';
        html += '</tr>';
    });
    
    tbody.innerHTML = html;
}

// Search customers in management modal
function searchManagementCustomers() {
    const searchTerm = document.getElementById('customer-management-search').value.toLowerCase();
    
    if (!searchTerm) {
        renderCustomersTable();
        return;
    }
    
    const filtered = customers.filter(c => 
        (c.name && c.name.toLowerCase().includes(searchTerm)) ||
        (c.phone && c.phone.toLowerCase().includes(searchTerm))
    );
    
    const tbody = document.getElementById('customers-table-body');
    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="loading">No customers found</td></tr>';
        return;
    }
    
    let html = '';
    filtered.forEach(customer => {
        const tier = getCustomerTier(customer.loyaltyPoints || 0);
        
        html += '<tr>';
        html += '<td><strong>' + (customer.name || 'Unknown') + '</strong></td>';
        html += '<td>' + (customer.phone || '-') + '</td>';
        html += '<td>' + (customer.email || '-') + '</td>';
        html += '<td>' + (customer.loyaltyPoints || 0) + ' pts</td>';
        html += '<td>' + tier + '</td>';
        html += '<td>' + formatPrice(customer.totalSpent || 0) + '</td>';
        html += '<td>';
        html += '<button class="btn-sm btn-primary" onclick="editCustomer(' + customer.id + ')"><i class="fas fa-edit"></i></button> ';
        html += '<button class="btn-sm btn-danger" onclick="deleteCustomer(' + customer.id + ')"><i class="fas fa-trash"></i></button>';
        html += '</td>';
        html += '</tr>';
    });
    
    tbody.innerHTML = html;
}

// Show add customer modal
function showAddCustomerModal() {
    document.getElementById('customer-id').value = '';
    document.getElementById('customer-name').value = '';
    document.getElementById('customer-phone').value = '';
    document.getElementById('customer-email').value = '';
    document.getElementById('customer-birthday').value = '';
    document.getElementById('loyalty-points-group').style.display = 'none';
    document.getElementById('customer-modal-title').textContent = '👤 Add New Customer';
    
    // If we're in POS, hide the customer management modal if it's open
    const managementModal = document.getElementById('customer-management-modal');
    if (managementModal.style.display === 'flex') {
        managementModal.style.display = 'none';
    }
    
    document.getElementById('customer-modal').style.display = 'flex';
}

// Edit customer
function editCustomer(customerId) {
    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;
    
    document.getElementById('customer-id').value = customer.id;
    document.getElementById('customer-name').value = customer.name || '';
    document.getElementById('customer-phone').value = customer.phone || '';
    document.getElementById('customer-email').value = customer.email || '';
    document.getElementById('customer-birthday').value = customer.birthday || '';
    document.getElementById('customer-points').value = customer.loyaltyPoints || 0;
    document.getElementById('loyalty-points-group').style.display = 'block';
    document.getElementById('customer-modal-title').textContent = '✏️ Edit Customer';
    
    // Close management modal if open
    const managementModal = document.getElementById('customer-management-modal');
    if (managementModal.style.display === 'flex') {
        managementModal.style.display = 'none';
    }
    
    document.getElementById('customer-modal').style.display = 'flex';
}

// Close customer modal
function closeCustomerModal() {
    document.getElementById('customer-modal').style.display = 'none';
}

// Save customer (add or edit)
function saveCustomer() {
    const id = document.getElementById('customer-id').value;
    const name = document.getElementById('customer-name').value.trim();
    const phone = document.getElementById('customer-phone').value.trim();
    const email = document.getElementById('customer-email').value.trim();
    const birthday = document.getElementById('customer-birthday').value;
    const points = parseInt(document.getElementById('customer-points').value) || 0;
    
    if (!name) {
        showNotification('Please enter customer name', 'error');
        return;
    }
    
    if (id) {
        // Edit existing customer
        const index = customers.findIndex(c => c.id == id);
        if (index !== -1) {
            customers[index].name = name;
            customers[index].phone = phone;
            customers[index].email = email;
            customers[index].birthday = birthday;
            customers[index].loyaltyPoints = points;
            customers[index].updatedAt = new Date().toISOString();
            
            saveCustomers();
            showNotification('Customer updated successfully', 'success');
        }
    } else {
        // Add new customer
        const newCustomer = {
            id: Date.now(),
            name: name,
            phone: phone,
            email: email,
            birthday: birthday,
            loyaltyPoints: 0,
            totalSpent: 0,
            visitCount: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        
        customers.push(newCustomer);
        saveCustomers();
        showNotification('Customer added successfully', 'success');
    }
    
    closeCustomerModal();
    
    // Refresh management table if it was open
    if (document.getElementById('customer-management-modal').style.display === 'flex') {
        renderCustomersTable();
    }
    
    // Refresh customer search in POS
    if (document.getElementById('customer-search-area').style.display === 'block') {
        searchCustomers();
    }
}

// Delete customer
function deleteCustomer(customerId) {
    itemToDelete = customerId;
    deleteCallback = confirmDeleteCustomer;
    document.getElementById('delete-message').textContent = 'Are you sure you want to delete this customer? This will remove all their purchase history.';
    document.getElementById('delete-confirm-modal').style.display = 'flex';
}

function confirmDeleteCustomer() {
    customers = customers.filter(c => c.id !== itemToDelete);
    saveCustomers();
    
    // If this customer was selected, clear selection
    if (selectedCustomer && selectedCustomer.id === itemToDelete) {
        selectedCustomer = null;
        hideCustomerSelection();
    }
    
    // Refresh management table if it was open
    if (document.getElementById('customer-management-modal').style.display === 'flex') {
        renderCustomersTable();
    }
    
    showNotification('Customer deleted', 'success');
}

// Toggle customer search in POS
function toggleCustomerSearch() {
    const searchArea = document.getElementById('customer-search-area');
    if (searchArea.style.display === 'none') {
        searchArea.style.display = 'block';
        document.getElementById('customer-search').focus();
        searchCustomers(); // Show all customers initially
    } else {
        searchArea.style.display = 'none';
    }
}

// Search customers in POS
function searchCustomers() {
    const searchTerm = document.getElementById('customer-search').value.toLowerCase();
    const resultsDiv = document.getElementById('customer-search-results');
    
    if (!searchTerm) {
        // Show recent customers (last 5)
        const recent = [...customers].sort((a, b) => 
            new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)
        ).slice(0, 5);
        
        if (recent.length === 0) {
            resultsDiv.innerHTML = '<div style="padding: 10px; text-align: center; color: #7f8c8d;">No customers yet. Click "New Customer" to add.</div>';
            return;
        }
        
        let html = '';
        recent.forEach(customer => {
            html += '<div class="customer-result-item" onclick="selectCustomer(' + customer.id + ')">';
            html += '<div class="customer-result-info">';
            html += '<span class="customer-result-name">' + customer.name + '</span>';
            html += '<span class="customer-result-phone">' + (customer.phone || 'No phone') + '</span>';
            html += '</div>';
            html += '<div class="customer-result-points">' + (customer.loyaltyPoints || 0) + ' pts</div>';
            html += '</div>';
        });
        resultsDiv.innerHTML = html;
        return;
    }
    
    const filtered = customers.filter(c => 
        (c.name && c.name.toLowerCase().includes(searchTerm)) ||
        (c.phone && c.phone.toLowerCase().includes(searchTerm))
    );
    
    if (filtered.length === 0) {
        resultsDiv.innerHTML = '<div style="padding: 10px; text-align: center; color: #7f8c8d;">No customers found. <a href="#" onclick="showAddCustomerModal(); return false;">Add new customer?</a></div>';
        return;
    }
    
    let html = '';
    filtered.slice(0, 10).forEach(customer => {
        html += '<div class="customer-result-item" onclick="selectCustomer(' + customer.id + ')">';
        html += '<div class="customer-result-info">';
        html += '<span class="customer-result-name">' + customer.name + '</span>';
        html += '<span class="customer-result-phone">' + (customer.phone || 'No phone') + '</span>';
        html += '</div>';
        html += '<div class="customer-result-points">' + (customer.loyaltyPoints || 0) + ' pts</div>';
        html += '</div>';
    });
    resultsDiv.innerHTML = html;
}

// Select a customer for the current order
function selectCustomer(customerId) {
    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;
    
    selectedCustomer = customer;
    
    // Update UI
    document.getElementById('customer-search-area').style.display = 'none';
    document.getElementById('selected-customer-badge').style.display = 'flex';
    document.getElementById('selected-customer-name-display').textContent = customer.name;
    document.getElementById('selected-customer-phone-display').textContent = customer.phone || 'No phone';
    document.getElementById('selected-customer-points-display').textContent = (customer.loyaltyPoints || 0) + ' pts';
    
    // Show loyalty benefits
    document.getElementById('loyalty-benefits').style.display = 'block';
    
    // Update cart totals with discount
    updateCartTotals();
    
    showNotification(`Customer ${customer.name} selected`, 'success');
}

// Remove selected customer
function removeCustomer() {
    selectedCustomer = null;
    hideCustomerSelection();
    updateCartTotals();
    showNotification('Customer removed from order', 'info');
}

// Hide customer selection UI
function hideCustomerSelection() {
    document.getElementById('selected-customer-badge').style.display = 'none';
    document.getElementById('loyalty-benefits').style.display = 'none';
}

// Update customer points after purchase
function updateCustomerPoints(customerId, pointsEarned, totalSpentKES) {
    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;
    
    customer.loyaltyPoints = (customer.loyaltyPoints || 0) + pointsEarned;
    customer.totalSpent = (customer.totalSpent || 0) + totalSpentKES;
    customer.visitCount = (customer.visitCount || 0) + 1;
    customer.updatedAt = new Date().toISOString();
    
    saveCustomers();
}

// =============================================
// PAYMENT FUNCTIONS (UPDATED with Customer Loyalty)
// =============================================

function processPayment() {
    if (!currentUser) {
        showNotification('Please login first', 'error');
        return;
    }
    
    if (cart.length === 0) {
        showNotification('Cart is empty', 'error');
        return;
    }
    
    const outOfStockItems = checkCartAgainstInventory();
    if (outOfStockItems.length > 0) {
        const items = outOfStockItems.join(', ');
        if (!confirm(`⚠️ WARNING: The following items are out of stock: ${items}\n\nDo you want to continue with the sale anyway?`)) {
            return;
        }
    }
    
    tipAmount = 0;
    currentPaymentMethod = 'cash';
    
    updatePaymentModal();
    
    const modal = document.getElementById('payment-modal');
    if (modal) {
        modal.style.display = 'flex';
    }
}

function checkCartAgainstInventory() {
    const outOfStock = [];
    
    cart.forEach(item => {
        const inventoryItem = inventoryItems.find(inv => 
            inv.name && inv.name.toLowerCase() === item.name.toLowerCase()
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
    // Calculate subtotal in KES
    const subtotalKES = cart.reduce((sum, item) => sum + item.price, 0);
    const taxRate = parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0');
    
    // Calculate loyalty discount
    const discountRate = calculateLoyaltyDiscount();
    const discountKES = subtotalKES * discountRate;
    const discountedSubtotalKES = subtotalKES - discountKES;
    
    const taxKES = discountedSubtotalKES * (taxRate / 100);
    const totalKES = discountedSubtotalKES + taxKES + tipAmount;
    
    // Calculate points to earn
    const pointsToEarn = calculatePointsToEarn(subtotalKES);
    
    // Update summary displays (converted)
    document.getElementById('payment-subtotal').textContent = formatPrice(subtotalKES);
    
    // Show/hide discount row
    const discountRow = document.getElementById('payment-discount-row');
    if (discountKES > 0) {
        discountRow.style.display = 'flex';
        document.getElementById('payment-discount').textContent = '-' + formatPrice(discountKES);
    } else {
        discountRow.style.display = 'none';
    }
    
    document.getElementById('payment-tax').textContent = formatPrice(taxKES);
    document.getElementById('payment-total').textContent = formatPrice(totalKES);
    
    // Show/hide points row
    const pointsRow = document.getElementById('payment-points-row');
    if (selectedCustomer && pointsToEarn > 0) {
        pointsRow.style.display = 'flex';
        document.getElementById('payment-points').textContent = pointsToEarn;
    } else {
        pointsRow.style.display = 'none';
    }
    
    // Show customer info in payment modal
    const customerInfo = document.getElementById('payment-customer-info');
    if (selectedCustomer) {
        customerInfo.style.display = 'block';
        document.getElementById('payment-customer-name').textContent = selectedCustomer.name;
        document.getElementById('payment-customer-points').textContent = (selectedCustomer.loyaltyPoints || 0) + ' pts';
        
        const tier = getCustomerTier(selectedCustomer.loyaltyPoints || 0);
        document.getElementById('payment-customer-tier').textContent = tier + ' Tier • ' + (discountRate * 100) + '% off';
    } else {
        customerInfo.style.display = 'none';
    }
    
    // Display items
    const itemsDiv = document.getElementById('payment-items');
    if (itemsDiv) {
        // Group identical items for display
        const itemMap = new Map();
        cart.forEach(item => {
            const key = item.name;
            if (itemMap.has(key)) {
                const existing = itemMap.get(key);
                existing.quantity += 1;
                existing.total += item.price;
            } else {
                itemMap.set(key, {
                    name: item.name,
                    price: item.price,
                    quantity: 1,
                    total: item.price
                });
            }
        });
        
        let html = '';
        itemMap.forEach(item => {
            html += '<div class="payment-item">';
            html += '<span>' + item.name + (item.quantity > 1 ? ' (x' + item.quantity + ')' : '') + '</span>';
            html += '<span>' + formatPrice(item.total) + '</span>';
            html += '</div>';
        });
        
        itemsDiv.innerHTML = html;
    }
    
    // Reset form fields
    const amountTendered = document.getElementById('amount-tendered');
    if (amountTendered) amountTendered.value = '';
    
    const changeAmount = document.getElementById('change-amount');
    if (changeAmount) changeAmount.value = formatPrice(0);
    
    // Clear card fields
    const cardNumber = document.getElementById('card-number');
    if (cardNumber) cardNumber.value = '';
    
    const cardExpiry = document.getElementById('card-expiry');
    if (cardExpiry) cardExpiry.value = '';
    
    const cardCvv = document.getElementById('card-cvv');
    if (cardCvv) cardCvv.value = '';
    
    // Clear gift card fields
    const giftCardNumber = document.getElementById('gift-card-number');
    if (giftCardNumber) giftCardNumber.value = '';
    
    // Hide custom tip field
    const customTipField = document.getElementById('custom-tip-field');
    if (customTipField) customTipField.style.display = 'none';
    
    // Reset tip amount
    tipAmount = 0;
}

function selectPaymentMethod(method) {
    currentPaymentMethod = method;
    
    document.querySelectorAll('.payment-method-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    const methodBtn = document.getElementById(`method-${method}`);
    if (methodBtn) methodBtn.classList.add('active');
    
    const cashFields = document.getElementById('cash-payment-fields');
    const cardFields = document.getElementById('card-payment-fields');
    const giftFields = document.getElementById('gift-payment-fields');
    
    if (cashFields) cashFields.style.display = method === 'cash' ? 'block' : 'none';
    if (cardFields) cardFields.style.display = method === 'card' ? 'block' : 'none';
    if (giftFields) giftFields.style.display = method === 'gift' ? 'block' : 'none';
}

function calculateChange() {
    const totalEl = document.getElementById('payment-total');
    if (!totalEl) return;
    
    const totalKES = parsePriceToKES(totalEl.textContent);
    const amountTendered = document.getElementById('amount-tendered');
    const tenderedDisplay = parseFloat(amountTendered?.value) || 0;
    
    // Convert tendered amount to KES for calculation
    const tenderedKES = tenderedDisplay / exchangeRate;
    const changeKES = tenderedKES - totalKES;
    
    const changeAmount = document.getElementById('change-amount');
    if (changeAmount) {
        changeAmount.value = changeKES > 0 ? formatPrice(changeKES * exchangeRate) : formatPrice(0);
    }
}

function addTip(percentage) {
    const subtotalKES = cart.reduce((sum, item) => sum + item.price, 0);
    const taxRate = parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0');
    
    // Apply discount first
    const discountRate = calculateLoyaltyDiscount();
    const discountedSubtotalKES = subtotalKES - (subtotalKES * discountRate);
    const taxKES = discountedSubtotalKES * (taxRate / 100);
    
    if (percentage === 0) {
        tipAmount = 0;
    } else {
        tipAmount = discountedSubtotalKES * (percentage / 100);
    }
    
    const newTotalKES = discountedSubtotalKES + taxKES + tipAmount;
    document.getElementById('payment-total').textContent = formatPrice(newTotalKES);
    document.getElementById('custom-tip-field').style.display = 'none';
}

function customTip() {
    document.getElementById('custom-tip-field').style.display = 'block';
}

function applyCustomTip() {
    const customTipDisplay = parseFloat(document.getElementById('custom-tip-amount').value) || 0;
    
    if (customTipDisplay > 0) {
        const subtotalKES = cart.reduce((sum, item) => sum + item.price, 0);
        const taxRate = parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0');
        
        // Apply discount first
        const discountRate = calculateLoyaltyDiscount();
        const discountedSubtotalKES = subtotalKES - (subtotalKES * discountRate);
        const taxKES = discountedSubtotalKES * (taxRate / 100);
        
        // Convert tip to KES
        tipAmount = customTipDisplay / exchangeRate;
        
        const newTotalKES = discountedSubtotalKES + taxKES + tipAmount;
        document.getElementById('payment-total').textContent = formatPrice(newTotalKES);
    }
}

function validatePayment() {
    if (currentPaymentMethod === 'cash') {
        const totalEl = document.getElementById('payment-total');
        const amountTendered = document.getElementById('amount-tendered');
        
        if (!totalEl || !amountTendered) return false;
        
        const totalKES = parsePriceToKES(totalEl.textContent);
        const tenderedDisplay = parseFloat(amountTendered.value) || 0;
        const tenderedKES = tenderedDisplay / exchangeRate;
        
        if (tenderedKES < totalKES - 0.01) { // Allow small rounding error
            showNotification('Insufficient amount tendered', 'warning');
            return false;
        }
    } else if (currentPaymentMethod === 'card') {
        const cardNumber = document.getElementById('card-number');
        const expiry = document.getElementById('card-expiry');
        const cvv = document.getElementById('card-cvv');
        
        if (!cardNumber || !expiry || !cvv) return false;
        
        const cardNum = cardNumber.value.replace(/\s/g, '');
        
        if (cardNum.length < 15 || cardNum.length > 16) {
            showNotification('Invalid card number', 'warning');
            return false;
        }
        
        if (!expiry.value.match(/^\d{2}\/\d{2}$/)) {
            showNotification('Invalid expiry date (MM/YY)', 'warning');
            return false;
        }
        
        if (cvv.value.length < 3 || cvv.value.length > 4) {
            showNotification('Invalid CVV', 'warning');
            return false;
        }
    } else if (currentPaymentMethod === 'gift') {
        const giftNumber = document.getElementById('gift-card-number');
        if (!giftNumber) return false;
        
        if (!giftNumber.value) {
            showNotification('Please enter gift card number', 'warning');
            return false;
        }
    }
    
    return true;
}

async function completePayment() {
    if (!validatePayment()) {
        return;
    }
    
    const tableSelect = document.getElementById('table-select');
    const table = tableSelect ? tableSelect.value : '1';
    
    const subtotalEl = document.getElementById('payment-subtotal');
    const taxEl = document.getElementById('payment-tax');
    const totalEl = document.getElementById('payment-total');
    
    if (!subtotalEl || !taxEl || !totalEl) {
        showNotification('Error getting payment amounts', 'error');
        return;
    }
    
    // Convert displayed values back to KES for storage
    const subtotalKES = parsePriceToKES(subtotalEl.textContent);
    const taxKES = parsePriceToKES(taxEl.textContent);
    const totalKES = parsePriceToKES(totalEl.textContent);
    
    // Calculate discount and points
    const discountRate = calculateLoyaltyDiscount();
    const discountKES = subtotalKES * discountRate;
    const pointsEarned = calculatePointsToEarn(subtotalKES);
    
    const order = {
        id: Date.now(),
        table: table,
        items: [...cart],
        subtotal: subtotalKES, // Store in KES
        discount: discountKES, // Store in KES
        tax: taxKES, // Store in KES
        total: totalKES, // Store in KES
        tip: tipAmount, // Already in KES
        paymentMethod: currentPaymentMethod,
        staff: currentUser ? currentUser.name : 'Unknown',
        timestamp: new Date().toLocaleString(),
        currency: { // Store currency info for reference
            symbol: currencySymbol,
            code: currencyCode,
            rate: exchangeRate
        },
        // Customer info
        customer: selectedCustomer ? {
            id: selectedCustomer.id,
            name: selectedCustomer.name,
            pointsEarned: pointsEarned
        } : null
    };
    
    if (currentPaymentMethod === 'cash') {
        const amountTendered = document.getElementById('amount-tendered');
        if (amountTendered) {
            const tenderedDisplay = parseFloat(amountTendered.value);
            const tenderedKES = tenderedDisplay / exchangeRate;
            const changeKES = tenderedKES - totalKES;
            order.tendered = tenderedKES; // Store in KES
            order.change = changeKES; // Store in KES
            
            showNotification(`Payment received: ${formatPrice(tenderedKES * exchangeRate)}, Change: ${formatPrice(changeKES * exchangeRate)}`, 'success');
        }
    } else if (currentPaymentMethod === 'card') {
        showNotification('Card payment approved', 'success');
    } else if (currentPaymentMethod === 'gift') {
        showNotification('Gift card payment approved', 'success');
    }
    
    closePaymentModal();
    
    // Update customer points if customer was selected
    if (selectedCustomer) {
        updateCustomerPoints(selectedCustomer.id, pointsEarned, totalKES);
    }
    
    updateInventoryFromOrder(order);
    saveOrderToSalesHistory(order);
    
    setTimeout(() => {
        printReceipt(order);
    }, 200);
    
    addOrderToKitchen(order);
    clearCart();
    
    await refreshData();
    await updateDashboardMetrics();
    await updateTopItems();
    await updateCharts();
    
    checkInventoryWarnings();
}

function closePaymentModal() {
    const modal = document.getElementById('payment-modal');
    if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('show');
        document.body.style.overflow = 'auto';
        document.body.style.position = 'relative';
    }
    
    const backdrops = document.querySelectorAll('.modal-backdrop');
    backdrops.forEach(backdrop => backdrop.remove());
}

// =============================================
// RECEIPT PRINTING FUNCTIONS (UPDATED with Currency)
// =============================================

function getRestaurantInfo() {
    const saved = localStorage.getItem('restaurantInfo');
    if (saved) {
        try {
            return JSON.parse(saved);
        } catch (e) {
            return {
                name: 'Restaurant Name',
                address: '123 Main Street',
                city: 'City, ST 12345',
                phone: '(555) 123-4567'
            };
        }
    }
    return {
        name: 'Restaurant Name',
        address: '123 Main Street',
        city: 'City, ST 12345',
        phone: '(555) 123-4567'
    };
}

function printReceipt(order) {
    const restaurant = getRestaurantInfo();
    
    let tableDisplay = order.table;
    if (order.table === 'takeout') {
        tableDisplay = 'TAKEOUT';
    } else if (order.table === 'delivery') {
        tableDisplay = 'DELIVERY';
    } else {
        tableDisplay = `TABLE ${order.table}`;
    }
    
    const itemMap = new Map();
    order.items.forEach(item => {
        const key = item.name;
        if (itemMap.has(key)) {
            const existing = itemMap.get(key);
            existing.quantity += 1;
        } else {
            itemMap.set(key, {
                name: item.name,
                price: item.price, // In KES
                quantity: 1
            });
        }
    });
    
    let itemsHtml = '';
    itemMap.forEach(item => {
        itemsHtml += '<tr>';
        itemsHtml += '<td style="text-align: left;">' + item.name + '</td>';
        itemsHtml += '<td style="text-align: center;">' + item.quantity + '</td>';
        itemsHtml += '<td style="text-align: right;">' + formatPrice(item.price * item.quantity) + '</td>';
        itemsHtml += '</tr>';
    });
    
    // Add customer info to receipt if available
    const customerHtml = order.customer ? `
        <div style="margin-bottom: 10px; padding: 5px; background: #f1c40f; color: #2c3e50; border-radius: 3px;">
            <p><strong>👤 Loyalty Customer:</strong> ${order.customer.name}</p>
            <p><strong>⭐ Points Earned:</strong> ${order.customer.pointsEarned}</p>
        </div>
    ` : '';
    
    // Add currency info
    const currencyInfo = order.currency ? 
        `<p><small>Displayed in ${order.currency.code} (Rate: ${order.currency.rate.toFixed(4)})</small></p>` : '';
    
    const receiptContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 24px;">🍔 ${restaurant.name}</h2>
                <p style="margin: 5px 0; font-size: 12px;">${restaurant.address}</p>
                <p style="margin: 5px 0; font-size: 12px;">${restaurant.city}</p>
                <p style="margin: 5px 0; font-size: 12px;">Tel: ${restaurant.phone}</p>
                ${currencyInfo}
                <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>Order #:</strong> ${order.id}</p>
                <p><strong>${tableDisplay}</strong></p>
                <p><strong>Server:</strong> ${order.staff}</p>
                <p><strong>Date:</strong> ${order.timestamp}</p>
            </div>
            
            ${customerHtml}
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <table style="width: 100%; font-size: 14px;">
                    <thead>
                        <tr>
                            <th style="text-align: left;">Item</th>
                            <th style="text-align: center;">Qty</th>
                            <th style="text-align: right;">Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsHtml}
                    </tbody>
                </table>
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <div style="display: flex; justify-content: space-between;">
                    <span>Subtotal:</span>
                    <span>${formatPrice(order.subtotal)}</span>
                </div>
                ${order.discount > 0 ? `
                    <div style="display: flex; justify-content: space-between; color: #27ae60;">
                        <span>Loyalty Discount:</span>
                        <span>-${formatPrice(order.discount)}</span>
                    </div>
                ` : ''}
                <div style="display: flex; justify-content: space-between;">
                    <span>Tax:</span>
                    <span>${formatPrice(order.tax)}</span>
                </div>
                ${order.tip > 0 ? `
                    <div style="display: flex; justify-content: space-between;">
                        <span>Tip:</span>
                        <span>${formatPrice(order.tip)}</span>
                    </div>
                ` : ''}
                <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 18px; margin-top: 10px; border-top: 1px solid #000; padding-top: 10px;">
                    <span>TOTAL:</span>
                    <span>${formatPrice(order.total)}</span>
                </div>
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>Payment Method:</strong> ${order.paymentMethod.toUpperCase()}</p>
                ${order.tendered ? `
                    <p><strong>Amount Tendered:</strong> ${formatPrice(order.tendered)}</p>
                    <p><strong>Change:</strong> ${formatPrice(order.change)}</p>
                ` : ''}
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="text-align: center; font-size: 12px;">
                <p>Thank you for dining with us!</p>
                <p>Please come again</p>
                <div style="margin-top: 10px;">******************</div>
            </div>
        </div>
    `;
    
    const printWindow = window.open('', '_blank', 'width=400,height=600');
    if (printWindow) {
        printWindow.document.write(`
            <html>
                <head>
                    <title>Receipt - Order #${order.id}</title>
                    <style>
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
    } else {
        showNotification('Please allow popups to print receipt', 'warning');
    }
}

function printKitchenTicket(order) {
    const restaurant = getRestaurantInfo();
    
    let tableDisplay = order.table;
    if (order.table === 'takeout') {
        tableDisplay = 'TAKEOUT';
    } else if (order.table === 'delivery') {
        tableDisplay = 'DELIVERY';
    } else {
        tableDisplay = `TABLE ${order.table}`;
    }
    
    const itemMap = new Map();
    
    if (order.items && order.items.length > 0) {
        order.items.forEach(item => {
            const quantity = item.quantity || 1;
            const name = item.name;
            
            if (itemMap.has(name)) {
                const existing = itemMap.get(name);
                existing.quantity += quantity;
            } else {
                itemMap.set(name, {
                    name: name,
                    quantity: quantity
                });
            }
        });
    }
    
    let itemsHtml = '';
    itemMap.forEach(item => {
        itemsHtml += '<div style="font-size: 16px; margin-bottom: 5px;">';
        itemsHtml += '<strong>' + item.quantity + 'x ' + item.name + '</strong>';
        itemsHtml += '</div>';
    });
    
    const ticketContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 24px;">👨‍🍳 KITCHEN TICKET - ${restaurant.name}</h2>
                <div style="border-top: 2px solid #000; margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>Order #:</strong> ${order.id}</p>
                <p><strong>${tableDisplay}</strong></p>
                <p><strong>Time:</strong> ${new Date().toLocaleTimeString()}</p>
                <p><strong>Server:</strong> ${order.staff || 'Unknown'}</p>
            </div>
            
            <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            
            <div style="margin-bottom: 15px;">
                <h3 style="margin: 0 0 10px 0;">ITEMS TO PREPARE:</h3>
                ${itemsHtml}
            </div>
            
            <div style="border-top: 2px solid #000; margin: 10px 0;"></div>
            
            <div style="text-align: center; font-size: 12px;">
                <p>🔥 FIRES UP! 🔥</p>
            </div>
        </div>
    `;
    
    const printWindow = window.open('', '_blank', 'width=400,height=500');
    if (printWindow) {
        printWindow.document.write(`
            <html>
                <head>
                    <title>Kitchen Ticket - Order #${order.id}</title>
                    <style>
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
    } else {
        showNotification('Please allow popups to print kitchen ticket', 'warning');
    }
}

// =============================================
// INVENTORY UPDATE FUNCTIONS
// =============================================

function updateInventoryFromOrder(order) {
    if (!inventoryItems || inventoryItems.length === 0) return;
    
    order.items.forEach(item => {
        const inventoryItem = inventoryItems.find(i => 
            i.name && i.name.toLowerCase() === item.name.toLowerCase()
        );
        
        if (inventoryItem) {
            const oldStock = inventoryItem.stock;
            inventoryItem.stock = Math.max(0, inventoryItem.stock - 1);
            
            if (inventoryItem.stock <= 0) {
                inventoryItem.status = 'out';
            } else if (inventoryItem.stock <= inventoryItem.reorder) {
                inventoryItem.status = 'low';
            } else {
                inventoryItem.status = 'ok';
            }
        }
    });
    
    localStorage.setItem('inventoryItems', JSON.stringify(inventoryItems));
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
        staff: currentUser ? currentUser.name : 'System'
    };
    
    inventoryTransactions.unshift(transaction);
    
    if (inventoryTransactions.length > 100) {
        inventoryTransactions = inventoryTransactions.slice(0, 100);
    }
    
    localStorage.setItem('inventoryTransactions', JSON.stringify(inventoryTransactions));
}

// =============================================
// SALES DATA FUNCTIONS (UPDATED with currency)
// =============================================

async function getSalesData() {
    try {
        const response = await fetch(`${API_BASE}/api/sales`, {
            credentials: 'include'
        });
        const data = await response.json();
        
        if (data.sales && data.sales.length > 0) {
            return data.sales;
        }
    } catch (error) {
        console.error('Failed to load sales data from API:', error);
    }
    
    const localData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    return localData;
}

function saveOrderToSalesHistory(order) {
    let salesData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    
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
    
    localStorage.setItem('dailySales', JSON.stringify(salesData));
    
    setTimeout(() => {
        updateDashboardMetrics();
        updateTopItems();
        updateCharts();
    }, 100);
}

// =============================================
// CHART FUNCTIONS (UPDATED with currency)
// =============================================

function updateCharts() {
    setTimeout(() => {
        updateHourlyChart();
        updateCategoryChart();
    }, 100);
}

function updateHourlyChart() {
    const canvas = document.getElementById('hourlyChart');
    if (!canvas) return;
    
    const period = document.getElementById('hourly-period')?.value || 'today';
    
    let salesData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    
    if (!salesData || salesData.length === 0) {
        canvas.style.display = 'block';
        
        const hourLabels = ['8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM', '8 PM', '9 PM'];
        const emptyData = new Array(14).fill(0);
        
        if (hourlyChart) {
            hourlyChart.data.labels = hourLabels;
            hourlyChart.data.datasets[0].data = emptyData;
            hourlyChart.data.datasets[0].label = 'Sales (No Data)';
            hourlyChart.update();
        }
        return;
    }
    
    canvas.style.display = 'block';
    
    const now = new Date();
    const today = now.toLocaleDateString();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toLocaleDateString();
    
    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const monthAgo = new Date(now);
    monthAgo.setDate(monthAgo.getDate() - 30);
    
    let filteredSales = [];
    let chartLabel = '';
    
    if (period === 'today') {
        filteredSales = salesData.filter(sale => sale.date === today);
        chartLabel = 'Today';
    } else if (period === 'yesterday') {
        filteredSales = salesData.filter(sale => sale.date === yesterdayStr);
        chartLabel = 'Yesterday';
    } else if (period === 'week') {
        filteredSales = salesData.filter(sale => {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
        });
        chartLabel = 'This Week';
    } else if (period === 'month') {
        filteredSales = salesData.filter(sale => {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= monthAgo;
        });
        chartLabel = 'This Month';
    }
    
    const hourLabels = [];
    const hourValues = [];
    for (let hour = 8; hour <= 21; hour++) {
        const hourStr = hour <= 11 ? `${hour} AM` : hour === 12 ? `12 PM` : `${hour-12} PM`;
        hourLabels.push(hourStr);
        hourValues.push(hour);
    }
    
    const hourlyData = new Array(hourValues.length).fill(0);
    
    filteredSales.forEach(sale => {
        const saleHour = sale.hour || new Date(sale.timestamp).getHours();
        
        for (let i = 0; i < hourValues.length; i++) {
            if (saleHour === hourValues[i]) {
                hourlyData[i] += sale.total; // Already in KES
                break;
            }
        }
    });
    
    if (hourlyChart) {
        hourlyChart.data.labels = hourLabels;
        hourlyChart.data.datasets[0].data = hourlyData;
        hourlyChart.data.datasets[0].label = `Sales (${chartLabel})`;
        hourlyChart.update();
    }
}

function updateCategoryChart() {
    const canvas = document.getElementById('categoryChart');
    if (!canvas) return;
    
    const period = document.getElementById('category-period')?.value || 'today';
    
    let salesData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    
    if (!salesData || salesData.length === 0) {
        canvas.style.display = 'block';
        
        if (categoryChart) {
            categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
            categoryChart.options.plugins.title.text = 'Sales by Category - No Data';
            categoryChart.update();
        }
        return;
    }
    
    canvas.style.display = 'block';
    
    const now = new Date();
    const today = now.toLocaleDateString();
    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const monthAgo = new Date(now);
    monthAgo.setDate(monthAgo.getDate() - 30);
    
    let filteredSales = [];
    let chartTitle = '';
    
    if (period === 'today') {
        filteredSales = salesData.filter(sale => sale.date === today);
        chartTitle = 'Today';
    } else if (period === 'week') {
        filteredSales = salesData.filter(sale => {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
        });
        chartTitle = 'This Week';
    } else if (period === 'month') {
        filteredSales = salesData.filter(sale => {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= monthAgo;
        });
        chartTitle = 'This Month';
    }
    
    const categories = ['Mains', 'Drinks', 'Appetizers', 'Sides', 'Desserts'];
    const categoryRevenue = [0, 0, 0, 0, 0];
    
    const menuItems = JSON.parse(localStorage.getItem('menuItems') || '[]');
    const itemCategoryMap = {};
    menuItems.forEach(item => {
        if (item && item.name) {
            itemCategoryMap[item.name] = item.category;
        }
    });
    
    filteredSales.forEach(sale => {
        if (sale && sale.items) {
            let items = sale.items;
            if (typeof items === 'string') {
                try {
                    items = JSON.parse(items);
                } catch (e) {
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    if (item && item.name) {
                        const category = itemCategoryMap[item.name] || 'Other';
                        
                        const categoryIndex = categories.indexOf(category);
                        
                        if (categoryIndex !== -1) {
                            categoryRevenue[categoryIndex] += parseFloat(item.price) || 0;
                        } else if (category === 'Other') {
                            if (item.name.toLowerCase().includes('beer') || item.name.toLowerCase().includes('soda') || item.name.toLowerCase().includes('juice') || item.name.toLowerCase().includes('chai')) {
                                categoryRevenue[1] += parseFloat(item.price) || 0;
                            } else if (item.name.toLowerCase().includes('choma') || item.name.toLowerCase().includes('biryani') || item.name.toLowerCase().includes('tilapia')) {
                                categoryRevenue[0] += parseFloat(item.price) || 0;
                            } else if (item.name.toLowerCase().includes('ugali') || item.name.toLowerCase().includes('sukuma') || item.name.toLowerCase().includes('kachumbari')) {
                                categoryRevenue[3] += parseFloat(item.price) || 0;
                            } else {
                                categoryRevenue[2] += parseFloat(item.price) || 0;
                            }
                        }
                    }
                });
            }
        }
    });
    
    if (categoryChart) {
        categoryChart.data.datasets[0].data = categoryRevenue;
        categoryChart.options.plugins.title.text = `Sales by Category - ${chartTitle}`;
        categoryChart.update();
    }
}

// =============================================
// REPORTS FUNCTIONS (UPDATED with currency)
// =============================================

async function loadReports() {
    if (!hasPermission('reports')) return;
    
    const period = document.getElementById('report-period')?.value || 'today';
    const data = await getReportData(period);
    renderReports(data);
}

async function getReportData(period) {
    const salesData = await getSalesData();
    
    const now = new Date();
    const today = now.toLocaleDateString();
    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const monthAgo = new Date(now);
    monthAgo.setDate(monthAgo.getDate() - 30);
    
    let filteredSales = [];
    let periodTitle = '';
    
    if (period === 'today') {
        filteredSales = salesData.filter(sale => sale.date === today);
        periodTitle = 'Today';
    } else if (period === 'week') {
        filteredSales = salesData.filter(sale => {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= weekAgo;
        });
        periodTitle = 'This Week';
    } else if (period === 'month') {
        filteredSales = salesData.filter(sale => {
            const saleDate = new Date(sale.timestamp);
            return saleDate >= monthAgo;
        });
        periodTitle = 'This Month';
    }
    
    if (filteredSales.length === 0) {
        return {
            summary: {
                total_sales: 0,
                total_orders: 0,
                avg_order_value: 0
            },
            by_category: [
                { category: 'Mains', revenue: 0 },
                { category: 'Drinks', revenue: 0 },
                { category: 'Appetizers', revenue: 0 },
                { category: 'Sides', revenue: 0 },
                { category: 'Desserts', revenue: 0 }
            ],
            top_items: [],
            period_title: periodTitle
        };
    }
    
    const totalSalesKES = filteredSales.reduce((sum, sale) => sum + (sale.total || 0), 0);
    const totalOrders = filteredSales.length;
    const avgOrderValueKES = totalOrders > 0 ? totalSalesKES / totalOrders : 0;
    
    const menuItems = JSON.parse(localStorage.getItem('menuItems') || '[]');
    const itemCategoryMap = {};
    menuItems.forEach(item => {
        itemCategoryMap[item.name] = item.category;
    });
    
    const categoryRevenue = {
        'Mains': 0,
        'Drinks': 0,
        'Appetizers': 0,
        'Sides': 0,
        'Desserts': 0
    };
    
    filteredSales.forEach(sale => {
        if (sale.items) {
            let items = sale.items;
            if (typeof items === 'string') {
                try {
                    items = JSON.parse(items);
                } catch (e) {
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    const category = itemCategoryMap[item.name] || 'Other';
                    if (categoryRevenue.hasOwnProperty(category)) {
                        categoryRevenue[category] += item.price || 0;
                    } else if (category === 'Other') {
                        if (item.name.toLowerCase().includes('beer') || item.name.toLowerCase().includes('soda') || item.name.toLowerCase().includes('juice') || item.name.toLowerCase().includes('chai')) {
                            categoryRevenue['Drinks'] += item.price || 0;
                        } else if (item.name.toLowerCase().includes('choma') || item.name.toLowerCase().includes('biryani') || item.name.toLowerCase().includes('tilapia')) {
                            categoryRevenue['Mains'] += item.price || 0;
                        } else if (item.name.toLowerCase().includes('ugali') || item.name.toLowerCase().includes('sukuma') || item.name.toLowerCase().includes('kachumbari')) {
                            categoryRevenue['Sides'] += item.price || 0;
                        } else {
                            categoryRevenue['Appetizers'] += item.price || 0;
                        }
                    }
                });
            }
        }
    });
    
    const byCategory = Object.keys(categoryRevenue).map(category => ({
        category: category,
        revenue: categoryRevenue[category]
    }));
    
    const itemSales = new Map();
    filteredSales.forEach(sale => {
        if (sale.items) {
            let items = sale.items;
            if (typeof items === 'string') {
                try {
                    items = JSON.parse(items);
                } catch (e) {
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    const itemName = item.name;
                    if (itemSales.has(itemName)) {
                        const existing = itemSales.get(itemName);
                        existing.quantity += 1;
                        existing.revenue += item.price || 0;
                    } else {
                        itemSales.set(itemName, {
                            name: itemName,
                            quantity: 1,
                            revenue: item.price || 0
                        });
                    }
                });
            }
        }
    });
    
    const topItems = Array.from(itemSales.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5)
        .map(item => ({
            name: item.name,
            quantity_sold: item.quantity,
            revenue: item.revenue
        }));
    
    return {
        summary: {
            total_sales: totalSalesKES,
            total_orders: totalOrders,
            avg_order_value: avgOrderValueKES
        },
        by_category: byCategory,
        top_items: topItems,
        period_title: periodTitle
    };
}

function renderReports(data) {
    const reportDiv = document.getElementById('report-data');
    if (!reportDiv) return;
    
    if (data.summary.total_sales === 0 && data.top_items.length === 0) {
        reportDiv.innerHTML = `
            <div class="report-card" style="text-align: center; padding: 50px;">
                <h3>📊 No Sales Data for ${data.period_title}</h3>
                <p style="color: #7f8c8d; margin: 20px 0;">No sales found for the selected period.</p>
                <p style="color: #7f8c8d;">Complete a sale to see reports here.</p>
            </div>
        `;
        return;
    }
    
    let html = `
        <div class="report-container">
            <div class="report-card">
                <h3>
                    📊 Sales Summary
                    <span class="period-badge">${data.period_title}</span>
                </h3>
                <div class="stats-grid">
                    <div class="stat-item">
                        <div class="stat-label">Total Sales</div>
                        <div class="stat-value sales">${formatPrice(data.summary.total_sales)}</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-label">Total Orders</div>
                        <div class="stat-value orders">${data.summary.total_orders}</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-label">Average Order</div>
                        <div class="stat-value avg">${formatPrice(data.summary.avg_order_value)}</div>
                    </div>
                </div>
            </div>
            
            <div class="report-card">
                <h3>📈 Sales by Category</h3>
                <table class="report-table">
                    <thead>
                        <tr>
                            <th>Category</th>
                            <th>Revenue</th>
                            <th>Percentage</th>
                        </tr>
                    </thead>
                    <tbody>
    `;
    
    data.by_category.forEach((cat) => {
        const percentage = data.summary.total_sales > 0 ? ((cat.revenue / data.summary.total_sales) * 100).toFixed(1) : 0;
        
        html += '<tr>';
        html += '<td><strong>' + cat.category + '</strong></td>';
        html += '<td class="revenue-positive">' + formatPrice(cat.revenue) + '</td>';
        html += '<td>' + percentage + '%</td>';
        html += '</tr>';
    });
    
    html += `
                    </tbody>
                </table>
            </div>
            
            <div class="report-card">
                <h3>🏆 Top Selling Items</h3>
                <table class="report-table">
                    <thead>
                        <tr>
                            <th>Rank</th>
                            <th>Item</th>
                            <th>Quantity Sold</th>
                            <th>Revenue</th>
                        </tr>
                    </thead>
                    <tbody>
    `;
    
    data.top_items.forEach((item, index) => {
        html += '<tr>';
        html += '<td>#' + (index + 1) + '</td>';
        html += '<td><strong>' + item.name + '</strong></td>';
        html += '<td>' + item.quantity_sold + '</td>';
        html += '<td class="revenue-positive">' + formatPrice(item.revenue) + '</td>';
        html += '</tr>';
    });
    
    html += `
                    </tbody>
                </table>
            </div>
        </div>
    `;
    
    reportDiv.innerHTML = html;
}

// =============================================
// DEBUG FUNCTIONS
// =============================================

function debugUserPermissions() {
    console.log('Current User:', currentUser);
    console.log('Has manageUsers permission:', hasPermission('manageUsers'));
    console.log('All permissions:', currentUser?.permissions);
    
    const settingsNav = document.getElementById('nav-settings');
    console.log('Settings nav visible:', settingsNav ? settingsNav.style.display !== 'none' : 'not found');
    
    showNotification('Check console for debug info (F12)', 'info');
}

function debugRestaurantInfo() {
    const info = JSON.parse(localStorage.getItem('restaurantInfo') || '{}');
    console.log('Saved restaurant info:', info);
    console.log('Current sidebar name:', document.getElementById('restaurant-name-display')?.textContent);
    console.log('Current login name:', document.getElementById('login-restaurant-name')?.textContent);
    showNotification('Check console for debug info', 'info');
}

// =============================================
// UTILITY FUNCTIONS
// =============================================

function updateDateTime() {
    const now = new Date();
    document.getElementById('current-datetime').textContent = now.toLocaleString('en-US', { 
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true 
    });
}

function showNotification(message, type = 'info') {
    const existing = document.querySelector('.notification');
    if (existing) existing.remove();
    
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.innerHTML = `
        <i class="fas ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-times-circle' : 'fa-info-circle'}"></i>
        <span>${message}</span>
    `;
    
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 15px 20px;
        background: white;
        border-radius: 8px;
        box-shadow: 0 5px 15px rgba(0,0,0,0.2);
        z-index: 20000;
        animation: slideIn 0.3s;
        border-left: 4px solid ${type === 'success' ? '#27ae60' : type === 'error' ? '#e74c3c' : '#3498db'};
        display: flex;
        align-items: center;
        gap: 10px;
    `;
    
    document.body.appendChild(notification);
    
    setTimeout(() => notification.remove(), 3000);
}

// Add styles
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    
    .btn-sm {
        padding: 5px 10px;
        font-size: 12px;
        border-radius: 4px;
        border: none;
        cursor: pointer;
    }
    
    .delete-btn {
        background: #ffebee;
        color: #e74c3c;
        border: 1px solid #ffcdd2;
        padding: 5px 10px;
        border-radius: 4px;
        cursor: pointer;
    }
    
    .delete-btn:hover {
        background: #e74c3c;
        color: white;
    }
    
    .action-buttons {
        display: flex;
        gap: 5px;
    }
    
    .warning-icon {
        color: #e74c3c;
        margin-right: 5px;
        font-size: 14px;
    }
    
    .inventory-suggestions {
        margin-bottom: 20px;
        padding: 15px;
        background: #e8f4fd;
        border-radius: 8px;
        border-left: 4px solid #3498db;
    }
    
    .alert {
        border-radius: 8px;
        margin-bottom: 10px;
        overflow: hidden;
    }
    
    .alert-danger {
        background-color: #fee;
        border-left: 4px solid #e74c3c;
    }
    
    .alert-warning {
        background-color: #fff3e0;
        border-left: 4px solid #f39c12;
    }
    
    .alert-success {
        background-color: #e8f5e9;
        border-left: 4px solid #27ae60;
        padding: 15px;
        border-radius: 8px;
    }
    
    .alert-info {
        background-color: #e3f2fd;
        border-left: 4px solid #3498db;
        padding: 15px;
        border-radius: 8px;
    }
    
    /* Customer Management Styles */
    .badge-gold {
        background: #f1c40f;
        color: #2c3e50;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
    
    .badge-silver {
        background: #bdc3c7;
        color: #2c3e50;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
    
    .badge-bronze {
        background: #cd7f32;
        color: white;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 500;
    }
`;
document.head.appendChild(style);