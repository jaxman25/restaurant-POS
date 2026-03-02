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
let currencySymbol = 'KSh';
let currencyCode = 'KES';

// Chart instances
let hourlyChart = null;
let categoryChart = null;

// =============================================
// API BASE URL
// =============================================
const API_BASE = '';

// =============================================
// CURRENCY FUNCTIONS
// =============================================

function setCurrency(symbol, code) {
    currencySymbol = symbol;
    currencyCode = code;
    localStorage.setItem('currencySymbol', symbol);
    localStorage.setItem('currencyCode', code);
    
    updateAllCurrencyDisplays();
    showNotification(`Currency changed to ${code} (${symbol})`, 'success');
}

function formatPrice(price) {
    return `${currencySymbol} ${parseFloat(price).toFixed(2)}`;
}

function updateAllCurrencyDisplays() {
    updateCartTotals();
    
    if (document.getElementById('payment-modal')?.style.display === 'flex') {
        updatePaymentModal();
    }
    
    renderMenu();
    
    const totalValue = calculateTotalInventoryValue();
    const totalValueEl = document.getElementById('total-inventory-value');
    if (totalValueEl) totalValueEl.textContent = formatPrice(totalValue);
    
    const todaySales = document.getElementById('today-sales');
    if (todaySales) {
        const value = parseFloat(todaySales.textContent.replace(/[^0-9.-]+/g, ''));
        if (!isNaN(value)) {
            todaySales.textContent = formatPrice(value);
        }
    }
    
    const avgOrder = document.getElementById('avg-order');
    if (avgOrder) {
        const value = parseFloat(avgOrder.textContent.replace(/[^0-9.-]+/g, ''));
        if (!isNaN(value)) {
            avgOrder.textContent = formatPrice(value);
        }
    }
}

// =============================================
// CURRENCY SETTINGS MODAL
// =============================================

function openCurrencySettings() {
    if (!hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    document.getElementById('currency-symbol').value = currencySymbol;
    document.getElementById('currency-code').value = currencyCode;
    
    document.getElementById('currency-settings-modal').style.display = 'flex';
}

function closeCurrencySettingsModal() {
    document.getElementById('currency-settings-modal').style.display = 'none';
}

function saveCurrencySettings() {
    const symbol = document.getElementById('currency-symbol').value.trim();
    const code = document.getElementById('currency-code').value.trim().toUpperCase();
    
    if (!symbol) {
        showNotification('Please enter a currency symbol', 'error');
        return;
    }
    
    if (!code || code.length !== 3) {
        showNotification('Please enter a valid 3-letter currency code', 'error');
        return;
    }
    
    setCurrency(symbol, code);
    closeCurrencySettingsModal();
}

// =============================================
// CHART INITIALIZATION
// =============================================

function initializeCharts() {
    console.log('Initializing charts...');
    
    // Initialize hourly chart with empty data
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
                    },
                    x: {
                        ticks: {
                            maxRotation: 45,
                            minRotation: 45
                        }
                    }
                }
            }
        });
        console.log('Hourly chart initialized');
    }
    
    // Initialize category chart with empty data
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
        console.log('Category chart initialized');
    }
}

// =============================================
// INITIALIZATION
// =============================================

document.addEventListener('DOMContentLoaded', async () => {
    console.log('DOM loaded, initializing app...');
    
    const savedSymbol = localStorage.getItem('currencySymbol');
    const savedCode = localStorage.getItem('currencyCode');
    if (savedSymbol && savedCode) {
        currencySymbol = savedSymbol;
        currencyCode = savedCode;
    }
    
    // Initialize charts immediately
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
    
    // Show/hide clear completed button for managers/admins
    const clearBtn = document.getElementById('clear-completed-btn');
    if (clearBtn) {
        if (perms.reports || perms.settings || currentUser.role === 'admin') {
            clearBtn.style.display = 'inline-flex';
            console.log('Clear completed button shown for', currentUser.role);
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
        console.log('Menu items loaded from API:', data);
        
        if (data.items && data.items.length > 0) {
            renderMenuItemsList(data.items);
            menuItems = data.items;
            renderMenu();
        } else {
            const items = JSON.parse(localStorage.getItem('menuItems') || '[]');
            console.log('Menu items loaded from localStorage:', items);
            renderMenuItemsList(items);
            menuItems = items;
            renderMenu();
        }
    } catch (error) {
        console.error('Failed to load menu items:', error);
        const items = JSON.parse(localStorage.getItem('menuItems') || '[]');
        console.log('Menu items loaded from localStorage (fallback):', items);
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
    const price = parseFloat(document.getElementById('new-menu-price').value);
    const category = document.getElementById('new-menu-category').value;
    
    if (!name) {
        showNotification('Please enter item name', 'error');
        return;
    }
    
    if (isNaN(price) || price <= 0) {
        showNotification('Please enter a valid price', 'error');
        return;
    }
    
    console.log('Adding menu item:', { name, price, category });
    
    try {
        const response = await fetch(`${API_BASE}/api/menu-items`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({
                name: name,
                price: price,
                category: category
            })
        });
        
        const data = await response.json();
        console.log('Add menu item response:', data);
        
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
            price: price,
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
    console.log('Delete menu item called with ID:', itemId);
    itemToDelete = itemId;
    deleteCallback = confirmDeleteMenuItem;
    document.getElementById('delete-message').textContent = 'Are you sure you want to delete this menu item?';
    document.getElementById('delete-confirm-modal').style.display = 'flex';
}

async function confirmDeleteMenuItem() {
    console.log('Confirm delete for item ID:', itemToDelete);
    
    try {
        const response = await fetch(`${API_BASE}/api/menu-items/${itemToDelete}`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        console.log('Delete menu item response:', data);
        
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
// DATA EXPORT FUNCTIONS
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
        currencySymbol: currencySymbol,
        currencyCode: currencyCode,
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
        // Show empty charts
        updateCharts();
    }
    
    updateLowStockAlerts();
    
    if (hasPermission('reports')) {
        loadReports();
    }
}

async function refreshData() {
    console.log('Refreshing all data...');
    
    await loadInventory();
    await loadSavedKitchenOrders();
    await updateDashboardMetrics();
    
    const salesData = await getSalesData();
    console.log('Sales data in refresh:', salesData);
    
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
    console.log('Loading menu items for POS...');
    
    try {
        const response = await fetch(`${API_BASE}/api/menu-items`, {
            credentials: 'include'
        });
        const data = await response.json();
        console.log('Menu items loaded from API:', data);
        
        if (data.items && data.items.length > 0) {
            menuItems = data.items;
        } else {
            const saved = localStorage.getItem('menuItems');
            menuItems = saved ? JSON.parse(saved) : [];
            console.log('Menu items loaded from localStorage:', menuItems);
        }
    } catch (error) {
        console.error('Failed to load menu items:', error);
        const saved = localStorage.getItem('menuItems');
        menuItems = saved ? JSON.parse(saved) : [];
        console.log('Menu items loaded from localStorage (fallback):', menuItems);
    }
    
    filterMenu('all');
}

function filterMenu(category, event) {
    console.log('Filtering menu by category:', category);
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
    if (!grid) {
        console.error('Menu grid element not found');
        return;
    }
    
    const searchTerm = document.getElementById('menu-search')?.value.toLowerCase() || '';
    console.log('Rendering menu with', menuItems.length, 'items, filter:', currentFilter, 'search:', searchTerm);
    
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
    console.log('Menu rendered with', filtered.length, 'items');
}

// =============================================
// CART FUNCTIONS
// =============================================

function addToCart(itemId) {
    const item = menuItems.find(i => i.id === itemId);
    if (item) {
        cart.push({...item});
        renderCart();
        document.getElementById('checkout-btn').disabled = false;
        showNotification(`${item.name} added to cart`, 'success');
        console.log('Cart after add:', cart);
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
    // Remove only one instance of the item
    for (let i = cart.length - 1; i >= 0; i--) {
        if (cart[i].id === itemId) {
            cart.splice(i, 1);
            break;
        }
    }
    renderCart();
    document.getElementById('checkout-btn').disabled = cart.length === 0;
    console.log('Cart after remove:', cart);
}

function clearCart() {
    cart = [];
    renderCart();
    document.getElementById('checkout-btn').disabled = true;
    console.log('Cart cleared');
}

function updateCartTotals() {
    // Calculate subtotal by summing all item prices
    const subtotal = cart.reduce((sum, item) => sum + item.price, 0);
    const taxRate = parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0');
    const tax = subtotal * (taxRate / 100);
    const total = subtotal + tax;
    
    document.getElementById('cart-subtotal').textContent = formatPrice(subtotal);
    document.getElementById('cart-tax').textContent = formatPrice(tax);
    document.getElementById('cart-total').textContent = formatPrice(total);
    
    console.log('Cart totals updated:', { subtotal, tax, total });
}

// =============================================
// INVENTORY FUNCTIONS - FIXED
// =============================================

async function loadInventory() {
    console.log('Loading inventory...');
    
    try {
        const response = await fetch(`${API_BASE}/api/inventory`, {
            credentials: 'include'
        });
        const data = await response.json();
        console.log('Inventory loaded from API:', data);
        
        inventoryItems = data.inventory || [];
    } catch (error) {
        console.error('Failed to load inventory from API:', error);
        // Fallback to localStorage
        const saved = localStorage.getItem('inventoryItems');
        inventoryItems = saved ? JSON.parse(saved) : [];
        console.log('Inventory loaded from localStorage:', inventoryItems);
    }
    
    // Force render even if empty
    renderInventory(inventoryItems);
    populateInventoryDropdown();
}

function renderInventory(items) {
    const tbody = document.getElementById('inventory-body');
    if (!tbody) {
        console.error('Inventory table body not found');
        return;
    }
    
    console.log('Rendering inventory items:', items);
    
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
    const totalValue = calculateTotalInventoryValue();
    
    document.getElementById('low-stock-count').textContent = lowStock + outOfStock;
    document.getElementById('total-inventory-value').textContent = formatPrice(totalValue);
    
    const alertCount = lowStock + outOfStock;
    const badge = document.getElementById('inventory-badge');
    if (badge) {
        badge.textContent = alertCount;
        badge.style.display = alertCount > 0 ? 'inline-block' : 'none';
    }
    
    let html = '';
    items.forEach(item => {
        // Ensure item has all required properties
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
        
        // Format stock display based on unit
        let stockDisplay = item.stock;
        if (item.unit === 'kg' || item.unit === 'liter' || item.unit === 'g' || item.unit === 'ml') {
            stockDisplay = parseFloat(item.stock).toFixed(1);
        } else {
            stockDisplay = Math.round(item.stock);
        }
        
        // Format unit for display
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
        
        // Check if this inventory item matches any menu item
        const matchingMenuItem = menuItems.find(menuItem => 
            menuItem && menuItem.name && item.name && 
            menuItem.name.toLowerCase().includes(item.name.toLowerCase())
        );
        
        // Add warning icon if out of stock but exists in menu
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
    console.log('Inventory table updated with', items.length, 'items');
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
    
    // Update the unit dropdown with Kenyan-friendly options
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
                html += '<button class="btn-sm btn-secondary" onclick="quickAddInventoryItem(\'' + item.name + '\', \'kg\', 10, ' + (item.price * 0.3).toFixed(2) + ')">';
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
    const cost = parseFloat(document.getElementById('new-item-cost').value);
    
    if (!name) {
        showNotification('Please enter item name', 'error');
        return;
    }
    
    if (isNaN(reorder) || reorder <= 0) {
        showNotification('Please enter valid reorder level', 'error');
        return;
    }
    
    if (isNaN(cost) || cost <= 0) {
        showNotification('Please enter valid cost', 'error');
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
                cost: cost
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
        
        // Check if item already exists in local array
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
            cost: cost,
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
    console.log('Show delete modal for item ID:', itemId);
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
    console.log('Confirm delete called');
    if (deleteCallback) {
        deleteCallback();
    }
    closeDeleteModal();
}

async function confirmDeleteItem() {
    console.log('Confirm delete item with ID:', itemToDelete);
    
    try {
        const response = await fetch(`${API_BASE}/api/inventory/${itemToDelete}`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        console.log('Delete inventory item API response:', data);
        
        if (data.success) {
            await loadInventory();
            showNotification('Item deleted successfully', 'success');
        } else {
            showNotification(data.error || 'Failed to delete item', 'error');
        }
    } catch (error) {
        console.error('Failed to delete inventory item via API:', error);
        
        // FALLBACK: Delete locally
        const deletedItem = inventoryItems.find(i => i.id === itemToDelete);
        console.log('Deleting item locally:', deletedItem);
        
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
    console.log('Updating dashboard metrics...');
    
    // Get sales data
    const salesData = await getSalesData();
    console.log('Sales data for metrics:', salesData);
    
    const now = new Date();
    const today = now.toLocaleDateString();
    console.log('Today\'s date:', today);
    
    // Filter today's sales
    const todaySales = salesData.filter(sale => sale.date === today);
    console.log('Today\'s sales:', todaySales);
    
    // Calculate totals
    const todayTotal = todaySales.reduce((sum, sale) => sum + (sale.total || 0), 0);
    const todayOrders = todaySales.length;
    const avgOrderValue = todayOrders > 0 ? todayTotal / todayOrders : 0;
    
    console.log('Calculated:', { todayTotal, todayOrders, avgOrderValue });
    
    // Update DOM elements with null checks
    const todaySalesEl = document.getElementById('today-sales');
    if (todaySalesEl) {
        todaySalesEl.textContent = formatPrice(todayTotal);
        console.log('Updated today-sales to:', formatPrice(todayTotal));
    }
    
    const todayOrdersEl = document.getElementById('today-orders');
    if (todayOrdersEl) {
        todayOrdersEl.textContent = todayOrders;
        console.log('Updated today-orders to:', todayOrders);
    }
    
    const avgOrderEl = document.getElementById('avg-order');
    if (avgOrderEl) {
        avgOrderEl.textContent = formatPrice(avgOrderValue);
        console.log('Updated avg-order to:', formatPrice(avgOrderValue));
    }
    
    const activeTablesEl = document.getElementById('active-tables');
    if (activeTablesEl) {
        activeTablesEl.textContent = `${kitchenOrders.length}/8`;
        console.log('Updated active-tables to:', `${kitchenOrders.length}/8`);
    }
}

async function updateTopItems() {
    const tbody = document.getElementById('top-items-body');
    if (!tbody) {
        console.error('Top items body element not found');
        return;
    }
    
    const salesData = await getSalesData();
    console.log('Sales data for top items:', salesData);
    
    if (!salesData || salesData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="loading">No sales data yet. Complete a sale to see top items.</td></tr>';
        console.log('No sales data for top items');
        return;
    }
    
    // Count item sales
    const itemSales = new Map();
    
    salesData.forEach(sale => {
        if (sale.items) {
            let items = sale.items;
            
            // Handle if items is a string (JSON)
            if (typeof items === 'string') {
                try {
                    items = JSON.parse(items);
                } catch (e) {
                    console.error('Failed to parse items:', e);
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    const itemName = item.name;
                    const itemPrice = item.price || 0;
                    
                    if (itemSales.has(itemName)) {
                        const existing = itemSales.get(itemName);
                        existing.quantity += 1;
                        existing.revenue += itemPrice;
                    } else {
                        itemSales.set(itemName, {
                            name: itemName,
                            quantity: 1,
                            revenue: itemPrice
                        });
                    }
                });
            }
        }
    });
    
    console.log('Item sales map:', Array.from(itemSales.entries()));
    
    // Sort by revenue and get top 5
    const topItems = Array.from(itemSales.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5);
    
    console.log('Top items:', topItems);
    
    if (topItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="loading">No sales data yet. Complete a sale to see top items.</td></tr>';
        return;
    }
    
    let html = '';
    topItems.forEach((item, index) => {
        // Check inventory for stock warning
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
    console.log('Top items table updated');
}

function updateLowStockAlerts() {
    const alertsDiv = document.getElementById('low-stock-alerts');
    if (!alertsDiv) {
        console.error('Low stock alerts div not found');
        return;
    }
    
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
    
    // Show out of stock items with order buttons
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
        
        let html = '<div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">';
        html += '<i class="fas fa-times-circle"></i>';
        html += '<div style="flex: 1;">';
        html += '<strong>' + item.name + '</strong> - OUT OF STOCK!' + menuWarning;
        html += '</div>';
        
        if (hasPermission('inventory')) {
            html += '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' + item.id + ')">';
            html += '<i class="fas fa-truck"></i> Order Stock';
            html += '</button>';
        }
        
        html += '</div>';
        alertItem.innerHTML = html;
        alertsDiv.appendChild(alertItem);
    });
    
    // Show low stock items with order buttons
    lowStock.forEach(item => {
        const alertItem = document.createElement('div');
        alertItem.className = 'alert alert-warning';
        
        let stockDisplay = item.stock;
        if (item.unit === 'kg' || item.unit === 'liter' || item.unit === 'g' || item.unit === 'ml') {
            stockDisplay = parseFloat(item.stock).toFixed(1);
        } else {
            stockDisplay = Math.round(item.stock);
        }
        
        let html = '<div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">';
        html += '<i class="fas fa-exclamation-triangle"></i>';
        html += '<div style="flex: 1;">';
        html += '<strong>' + item.name + '</strong> - Low stock: ' + stockDisplay + ' ' + item.unit + ' remaining';
        html += '</div>';
        
        if (hasPermission('inventory')) {
            html += '<button class="btn-sm btn-primary" onclick="showReceiveStockModal(' + item.id + ')">';
            html += '<i class="fas fa-truck"></i> Order More';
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
    console.log('Loading kitchen orders...');
    
    try {
        const response = await fetch(`${API_BASE}/api/kitchen-orders`, {
            credentials: 'include'
        });
        const data = await response.json();
        console.log('Kitchen orders loaded from API:', data);
        
        if (data.orders && data.orders.length > 0) {
            kitchenOrders = data.orders;
        } else {
            const saved = localStorage.getItem('kitchenOrders');
            kitchenOrders = saved ? JSON.parse(saved) : [];
            console.log('Kitchen orders loaded from localStorage:', kitchenOrders);
        }
    } catch (error) {
        console.error('Failed to load kitchen orders:', error);
        const saved = localStorage.getItem('kitchenOrders');
        kitchenOrders = saved ? JSON.parse(saved) : [];
        console.log('Kitchen orders loaded from localStorage (fallback):', kitchenOrders);
    }
    
    renderKitchenOrders();
}

function saveKitchenOrders() {
    console.log('Saving kitchen orders to localStorage:', kitchenOrders);
    localStorage.setItem('kitchenOrders', JSON.stringify(kitchenOrders));
}

function renderKitchenOrders() {
    const container = document.getElementById('kitchen-orders');
    if (!container) {
        console.error('Kitchen orders container not found');
        return;
    }
    
    // Update clear button visibility based on permissions
    const clearBtn = document.getElementById('clear-completed-btn');
    if (clearBtn && currentUser) {
        const perms = currentUser.permissions || {};
        if (perms.reports || perms.settings || currentUser.role === 'admin') {
            clearBtn.style.display = 'inline-flex';
            console.log('Clear completed button is visible');
        } else {
            clearBtn.style.display = 'none';
        }
    }
    
    console.log('Rendering kitchen orders. Count:', kitchenOrders.length);
    
    if (!kitchenOrders || kitchenOrders.length === 0) {
        container.innerHTML = '<div class="loading">No active orders</div>';
        updateKitchenBadges();
        return;
    }
    
    // Sort orders: new first, then preparing, then ready
    const sortedOrders = [...kitchenOrders].sort((a, b) => {
        const statusOrder = { 'new': 0, 'preparing': 1, 'ready': 2 };
        if (statusOrder[a.status] !== statusOrder[b.status]) {
            return statusOrder[a.status] - statusOrder[b.status];
        }
        // If same status, show newest first
        return new Date(`1970/01/01 ${b.time}`) - new Date(`1970/01/01 ${a.time}`);
    });
    
    updateKitchenBadges();
    
    let html = '';
    sortedOrders.forEach(order => {
        console.log('Rendering order:', order);
        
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
    console.log('Kitchen orders rendered');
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
    
    console.log('Kitchen badges updated:', { new: newCount, preparing: preparingCount, ready: readyCount });
}

async function updateOrderStatus(orderId, newStatus) {
    console.log('Updating order status:', orderId, newStatus);
    
    // Find the order in local array first
    const orderIndex = kitchenOrders.findIndex(o => o.id === orderId);
    if (orderIndex === -1) {
        console.error('Order not found:', orderId);
        showNotification('Order not found', 'error');
        return;
    }
    
    // Update locally immediately for UI responsiveness
    kitchenOrders[orderIndex].status = newStatus;
    renderKitchenOrders();
    saveKitchenOrders();
    
    showNotification(`Order status updated to ${newStatus}`, 'success');
    
    // If new status is 'ready', set auto-clear timer
    if (newStatus === 'ready') {
        setTimeout(() => {
            // Only auto-clear if still ready (hasn't been manually cleared)
            const orderStillReady = kitchenOrders.find(o => o.id === orderId && o.status === 'ready');
            if (orderStillReady) {
                kitchenOrders = kitchenOrders.filter(o => o.id !== orderId);
                renderKitchenOrders();
                saveKitchenOrders();
                console.log('Order auto-cleared after 5 minutes:', orderId);
            }
        }, 300000); // 5 minutes
    }
    
    // Try to update via API (don't wait for it)
    try {
        const response = await fetch(`${API_BASE}/api/kitchen-orders/${orderId}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include',
            body: JSON.stringify({ status: newStatus })
        });
        
        const data = await response.json();
        console.log('Update order status response:', data);
    } catch (error) {
        console.error('Failed to update order status via API:', error);
        // Already updated locally, so no need to show error
    }
}

function addOrderToKitchen(order) {
    console.log('Adding order to kitchen:', order);
    
    const tableDisplay = order.table === 'takeout' ? 'Takeout' : 
                        order.table === 'delivery' ? 'Delivery' : 
                        `Table ${order.table}`;
    
    // Group items by name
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
    
    console.log('Order added to kitchen successfully:', newOrder);
    showNotification('Order sent to kitchen', 'success');
}

async function clearCompletedOrders() {
    console.log('Clear completed orders called');
    
    // Check permissions
    if (!hasPermission('reports') && !hasPermission('settings') && currentUser.role !== 'admin') {
        showNotification('Access denied', 'error');
        return;
    }
    
    // Check if there are any completed orders to clear
    const completedOrders = kitchenOrders.filter(o => o.status === 'ready');
    
    if (completedOrders.length === 0) {
        showNotification('No completed orders to clear', 'info');
        return;
    }
    
    // Confirm with user
    if (!confirm(`Are you sure you want to clear ${completedOrders.length} completed order(s)?`)) {
        return;
    }
    
    console.log('Clearing completed orders:', completedOrders);
    
    try {
        // Try API first
        const response = await fetch(`${API_BASE}/api/kitchen-orders/completed`, {
            method: 'DELETE',
            credentials: 'include'
        });
        
        const data = await response.json();
        console.log('Clear completed orders API response:', data);
        
        if (data.success) {
            // Reload from server
            await loadSavedKitchenOrders();
            showNotification(`${completedOrders.length} completed order(s) cleared`, 'success');
        } else {
            showNotification(data.error || 'Failed to clear orders', 'error');
        }
    } catch (error) {
        console.error('Failed to clear completed orders via API:', error);
        
        // FALLBACK: Clear locally
        const beforeCount = kitchenOrders.length;
        kitchenOrders = kitchenOrders.filter(o => o.status !== 'ready');
        const clearedCount = beforeCount - kitchenOrders.length;
        
        if (clearedCount > 0) {
            // Save to localStorage
            saveKitchenOrders();
            
            // Re-render the kitchen display
            renderKitchenOrders();
            
            // Update dashboard metrics
            updateDashboardMetrics();
            
            showNotification(`${clearedCount} completed order(s) cleared locally`, 'success');
            console.log('Cleared completed orders locally:', clearedCount);
        } else {
            showNotification('No completed orders to clear', 'info');
        }
    }
}

// =============================================
// PAYMENT FUNCTIONS
// =============================================

function processPayment() {
    console.log('Process payment called');
    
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
        console.log('Payment modal opened');
    } else {
        console.error('Payment modal element not found');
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
    console.log('Updating payment modal');
    
    const subtotal = cart.reduce((sum, item) => sum + item.price, 0);
    const taxRate = parseFloat(document.getElementById('tax-rate-display')?.textContent || '16.0');
    const tax = subtotal * (taxRate / 100);
    const total = subtotal + tax + tipAmount;
    
    const subtotalEl = document.getElementById('payment-subtotal');
    const taxEl = document.getElementById('payment-tax');
    const totalEl = document.getElementById('payment-total');
    
    if (subtotalEl) subtotalEl.textContent = formatPrice(subtotal);
    if (taxEl) taxEl.textContent = formatPrice(tax);
    if (totalEl) totalEl.textContent = formatPrice(total);
    
    const itemsDiv = document.getElementById('payment-items');
    if (itemsDiv) {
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
    
    const amountTendered = document.getElementById('amount-tendered');
    if (amountTendered) amountTendered.value = '';
    
    const changeAmount = document.getElementById('change-amount');
    if (changeAmount) changeAmount.value = formatPrice(0);
    
    const cardNumber = document.getElementById('card-number');
    if (cardNumber) cardNumber.value = '';
    
    const cardExpiry = document.getElementById('card-expiry');
    if (cardExpiry) cardExpiry.value = '';
    
    const cardCvv = document.getElementById('card-cvv');
    if (cardCvv) cardCvv.value = '';
    
    const giftCardNumber = document.getElementById('gift-card-number');
    if (giftCardNumber) giftCardNumber.value = '';
    
    const customTipField = document.getElementById('custom-tip-field');
    if (customTipField) customTipField.style.display = 'none';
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
    
    const total = parseFloat(totalEl.textContent.replace(/[^0-9.-]+/g, ''));
    const amountTendered = document.getElementById('amount-tendered');
    const tendered = parseFloat(amountTendered?.value) || 0;
    const change = tendered - total;
    
    const changeAmount = document.getElementById('change-amount');
    if (changeAmount) {
        changeAmount.value = change > 0 ? formatPrice(change) : formatPrice(0);
    }
}

function addTip(percentage) {
    const totalElement = document.getElementById('payment-total');
    const subtotalEl = document.getElementById('payment-subtotal');
    const taxEl = document.getElementById('payment-tax');
    
    if (!totalElement || !subtotalEl || !taxEl) return;
    
    const subtotal = parseFloat(subtotalEl.textContent.replace(/[^0-9.-]+/g, ''));
    const tax = parseFloat(taxEl.textContent.replace(/[^0-9.-]+/g, ''));
    
    if (percentage === 0) {
        tipAmount = 0;
        totalElement.textContent = formatPrice(subtotal + tax);
    } else {
        tipAmount = subtotal * (percentage / 100);
        const newTotal = subtotal + tax + tipAmount;
        totalElement.textContent = formatPrice(newTotal);
    }
    
    const customTipField = document.getElementById('custom-tip-field');
    if (customTipField) customTipField.style.display = 'none';
}

function customTip() {
    const customTipField = document.getElementById('custom-tip-field');
    if (customTipField) customTipField.style.display = 'block';
}

function applyCustomTip() {
    const customTipAmount = document.getElementById('custom-tip-amount');
    if (!customTipAmount) return;
    
    const customTip = parseFloat(customTipAmount.value) || 0;
    
    if (customTip > 0) {
        const totalElement = document.getElementById('payment-total');
        const subtotalEl = document.getElementById('payment-subtotal');
        const taxEl = document.getElementById('payment-tax');
        
        if (!totalElement || !subtotalEl || !taxEl) return;
        
        const subtotal = parseFloat(subtotalEl.textContent.replace(/[^0-9.-]+/g, ''));
        const tax = parseFloat(taxEl.textContent.replace(/[^0-9.-]+/g, ''));
        
        tipAmount = customTip;
        const newTotal = subtotal + tax + tipAmount;
        totalElement.textContent = formatPrice(newTotal);
    }
}

function validatePayment() {
    if (currentPaymentMethod === 'cash') {
        const totalEl = document.getElementById('payment-total');
        const amountTendered = document.getElementById('amount-tendered');
        
        if (!totalEl || !amountTendered) return false;
        
        const total = parseFloat(totalEl.textContent.replace(/[^0-9.-]+/g, ''));
        const tendered = parseFloat(amountTendered.value) || 0;
        
        if (tendered < total) {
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
    console.log('Complete payment called');
    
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
    
    const subtotal = parseFloat(subtotalEl.textContent.replace(/[^0-9.-]+/g, ''));
    const tax = parseFloat(taxEl.textContent.replace(/[^0-9.-]+/g, ''));
    const total = parseFloat(totalEl.textContent.replace(/[^0-9.-]+/g, ''));
    
    const order = {
        id: Date.now(),
        table: table,
        items: [...cart],
        subtotal: subtotal,
        tax: tax,
        total: total,
        tip: tipAmount,
        paymentMethod: currentPaymentMethod,
        staff: currentUser ? currentUser.name : 'Unknown',
        timestamp: new Date().toLocaleString()
    };
    
    if (currentPaymentMethod === 'cash') {
        const amountTendered = document.getElementById('amount-tendered');
        if (amountTendered) {
            const tendered = parseFloat(amountTendered.value);
            const change = tendered - total;
            order.tendered = tendered;
            order.change = change;
            
            showNotification(`Payment received: ${formatPrice(tendered)}, Change: ${formatPrice(change)}`, 'success');
        }
    } else if (currentPaymentMethod === 'card') {
        showNotification('Card payment approved', 'success');
    } else if (currentPaymentMethod === 'gift') {
        showNotification('Gift card payment approved', 'success');
    }
    
    // Close payment modal
    closePaymentModal();
    
    // Update inventory
    updateInventoryFromOrder(order);
    
    // Save to sales history
    saveOrderToSalesHistory(order);
    
    // Print receipt automatically
    setTimeout(() => {
        printReceipt(order);
    }, 200);
    
    // Add to kitchen display
    addOrderToKitchen(order);
    
    // Clear cart
    clearCart();
    
    // Refresh data
    await refreshData();
    
    // Force update overview metrics
    await updateDashboardMetrics();
    await updateTopItems();
    await updateCharts();
    
    // Check inventory warnings after sale
    checkInventoryWarnings();
    
    console.log('Payment completed successfully');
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
// RECEIPT PRINTING FUNCTIONS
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
                price: item.price,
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
    
    const receiptContent = `
        <div style="font-family: 'Courier New', monospace; max-width: 300px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="margin: 0; font-size: 24px;">🍔 ${restaurant.name}</h2>
                <p style="margin: 5px 0; font-size: 12px;">${restaurant.address}</p>
                <p style="margin: 5px 0; font-size: 12px;">${restaurant.city}</p>
                <p style="margin: 5px 0; font-size: 12px;">Tel: ${restaurant.phone}</p>
                <div style="border-top: 1px dashed #000; margin: 10px 0;"></div>
            </div>
            
            <div style="margin-bottom: 15px;">
                <p><strong>Order #:</strong> ${order.id}</p>
                <p><strong>${tableDisplay}</strong></p>
                <p><strong>Server:</strong> ${order.staff}</p>
                <p><strong>Date:</strong> ${order.timestamp}</p>
            </div>
            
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
                <h2 style="margin: 0; font-size: 24px;">👨‍🍳 KITCHEN TICKET</h2>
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
            
            console.log(`Inventory updated: ${inventoryItem.name} - ${oldStock} → ${inventoryItem.stock}`);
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
// SALES DATA FUNCTIONS
// =============================================

async function getSalesData() {
    // Try to get from API first
    try {
        const response = await fetch(`${API_BASE}/api/sales`, {
            credentials: 'include'
        });
        const data = await response.json();
        console.log('Sales data from API:', data);
        
        if (data.sales && data.sales.length > 0) {
            return data.sales;
        }
    } catch (error) {
        console.error('Failed to load sales data from API:', error);
    }
    
    // Fallback to localStorage
    const localData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    console.log('Sales data from localStorage:', localData);
    return localData;
}

function saveOrderToSalesHistory(order) {
    console.log('Saving order to sales history:', order);
    
    // Get existing sales data
    let salesData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    
    // Add timestamp and date in consistent format
    order.timestamp = new Date().toISOString();
    order.date = new Date().toLocaleDateString();
    order.hour = new Date().getHours();
    
    // Make sure items are properly structured
    if (!order.items) {
        order.items = [];
    }
    
    // Add to sales data
    salesData.push(order);
    
    // Keep only last 1000 transactions
    if (salesData.length > 1000) {
        salesData = salesData.slice(-1000);
    }
    
    // Save to localStorage
    localStorage.setItem('dailySales', JSON.stringify(salesData));
    
    console.log('Order saved to sales history. Total sales records:', salesData.length);
    
    // Immediately update the overview
    setTimeout(() => {
        updateDashboardMetrics();
        updateTopItems();
        updateCharts();
    }, 100);
}

// =============================================
// CHART FUNCTIONS - FIXED
// =============================================

function updateCharts() {
    console.log('Updating charts...');
    setTimeout(() => {
        updateHourlyChart();
        updateCategoryChart();
    }, 100);
}

function updateHourlyChart() {
    console.log('Updating hourly chart...');
    
    const canvas = document.getElementById('hourlyChart');
    if (!canvas) {
        console.error('Hourly chart canvas not found');
        return;
    }
    
    const ctx = canvas.getContext('2d');
    const period = document.getElementById('hourly-period')?.value || 'today';
    
    let salesData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    console.log('Sales data for hourly chart:', salesData);
    
    if (!salesData || salesData.length === 0) {
        console.log('No sales data - showing empty hourly chart');
        canvas.style.display = 'block';
        
        const hourLabels = ['8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM', '8 PM', '9 PM'];
        const emptyData = new Array(14).fill(0);
        
        if (hourlyChart) {
            hourlyChart.data.labels = hourLabels;
            hourlyChart.data.datasets[0].data = emptyData;
            hourlyChart.data.datasets[0].label = 'Sales (No Data)';
            hourlyChart.update();
        } else {
            hourlyChart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: hourLabels,
                    datasets: [{
                        label: 'Sales (No Data)',
                        data: emptyData,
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
                        },
                        x: {
                            ticks: {
                                maxRotation: 45,
                                minRotation: 45
                            }
                        }
                    }
                }
            });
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
    
    console.log(`Filtered sales for ${chartLabel}:`, filteredSales);
    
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
                hourlyData[i] += sale.total;
                break;
            }
        }
    });
    
    const roundedData = hourlyData.map(value => Math.round(value * 100) / 100);
    
    if (hourlyChart) {
        hourlyChart.data.labels = hourLabels;
        hourlyChart.data.datasets[0].data = roundedData;
        hourlyChart.data.datasets[0].label = `Sales (${chartLabel})`;
        hourlyChart.update();
    } else {
        hourlyChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: hourLabels,
                datasets: [{
                    label: `Sales (${chartLabel})`,
                    data: roundedData,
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
                    },
                    x: {
                        ticks: {
                            maxRotation: 45,
                            minRotation: 45
                        }
                    }
                }
            }
        });
    }
    
    console.log('Hourly chart updated');
}

function updateCategoryChart() {
    console.log('Updating category chart...');
    
    const canvas = document.getElementById('categoryChart');
    if (!canvas) {
        console.error('Category chart canvas not found');
        return;
    }
    
    const ctx = canvas.getContext('2d');
    const period = document.getElementById('category-period')?.value || 'today';
    
    let salesData = JSON.parse(localStorage.getItem('dailySales') || '[]');
    console.log('Sales data for category chart:', salesData);
    
    if (!salesData || salesData.length === 0) {
        console.log('No sales data - showing empty category chart');
        canvas.style.display = 'block';
        
        if (categoryChart) {
            categoryChart.data.datasets[0].data = [0, 0, 0, 0, 0];
            categoryChart.options.plugins.title.text = 'Sales by Category - No Data';
            categoryChart.update();
        } else {
            categoryChart = new Chart(ctx, {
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
    
    console.log(`Filtered sales for ${chartTitle}:`, filteredSales);
    
    const categories = ['Mains', 'Drinks', 'Appetizers', 'Sides', 'Desserts'];
    const colors = ['#3498db', '#27ae60', '#f39c12', '#e74c3c', '#9b59b6'];
    const categoryRevenue = [0, 0, 0, 0, 0];
    
    // Get menu items for category mapping
    const menuItems = JSON.parse(localStorage.getItem('menuItems') || '[]');
    const itemCategoryMap = {};
    menuItems.forEach(item => {
        if (item && item.name) {
            itemCategoryMap[item.name] = item.category;
        }
    });
    
    console.log('Item category map:', itemCategoryMap);
    
    // Aggregate revenue by category
    filteredSales.forEach(sale => {
        if (sale && sale.items) {
            let items = sale.items;
            if (typeof items === 'string') {
                try {
                    items = JSON.parse(items);
                } catch (e) {
                    console.error('Failed to parse items:', e);
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    if (item && item.name) {
                        const category = itemCategoryMap[item.name] || 'Other';
                        console.log(`Item: ${item.name}, Category: ${category}, Price: ${item.price}`);
                        
                        const categoryIndex = categories.indexOf(category);
                        
                        if (categoryIndex !== -1) {
                            categoryRevenue[categoryIndex] += parseFloat(item.price) || 0;
                        } else if (category === 'Other') {
                            // If category is 'Other', distribute based on item name keywords
                            if (item.name.toLowerCase().includes('beer') || item.name.toLowerCase().includes('soda') || item.name.toLowerCase().includes('juice') || item.name.toLowerCase().includes('chai')) {
                                categoryRevenue[1] += parseFloat(item.price) || 0; // Drinks
                            } else if (item.name.toLowerCase().includes('choma') || item.name.toLowerCase().includes('biryani') || item.name.toLowerCase().includes('tilapia')) {
                                categoryRevenue[0] += parseFloat(item.price) || 0; // Mains
                            } else if (item.name.toLowerCase().includes('ugali') || item.name.toLowerCase().includes('sukuma') || item.name.toLowerCase().includes('kachumbari')) {
                                categoryRevenue[3] += parseFloat(item.price) || 0; // Sides
                            } else {
                                categoryRevenue[2] += parseFloat(item.price) || 0; // Appetizers (default)
                            }
                        }
                    }
                });
            }
        }
    });
    
    console.log('Category revenue after aggregation:', categoryRevenue);
    
    const roundedRevenue = categoryRevenue.map(value => Math.round(value * 100) / 100);
    const total = roundedRevenue.reduce((sum, val) => sum + val, 0);
    
    console.log('Final category revenue for chart:', roundedRevenue);
    
    // Update or create chart
    if (categoryChart) {
        categoryChart.data.datasets[0].data = roundedRevenue;
        categoryChart.options.plugins.title.text = `Sales by Category - ${chartTitle}`;
        categoryChart.update();
    } else {
        categoryChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: categories,
                datasets: [{
                    data: roundedRevenue,
                    backgroundColor: colors,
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
                        text: `Sales by Category - ${chartTitle}`,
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
                                let percentage = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
                                return `${label}: ${formatPrice(value)} (${percentage}%)`;
                            }
                        }
                    }
                }
            }
        });
    }
    
    console.log('Category chart updated');
}

// =============================================
// REPORTS FUNCTIONS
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
    
    const totalSales = filteredSales.reduce((sum, sale) => sum + (sale.total || 0), 0);
    const totalOrders = filteredSales.length;
    const avgOrderValue = totalOrders > 0 ? totalSales / totalOrders : 0;
    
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
                    console.error('Failed to parse items:', e);
                    return;
                }
            }
            
            if (Array.isArray(items)) {
                items.forEach(item => {
                    const category = itemCategoryMap[item.name] || 'Other';
                    if (categoryRevenue.hasOwnProperty(category)) {
                        categoryRevenue[category] += item.price || 0;
                    } else if (category === 'Other') {
                        // If category is 'Other', distribute based on item name keywords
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
                    console.error('Failed to parse items:', e);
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
            total_sales: totalSales,
            total_orders: totalOrders,
            avg_order_value: avgOrderValue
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
                            <th>Distribution</th>
                        </tr>
                    </thead>
                    <tbody>
    `;
    
    data.by_category.forEach((cat) => {
        let badgeClass = 'badge-mains';
        if (cat.category === 'Mains') badgeClass = 'badge-mains';
        else if (cat.category === 'Drinks') badgeClass = 'badge-drinks';
        else if (cat.category === 'Appetizers') badgeClass = 'badge-appetizers';
        else if (cat.category === 'Sides') badgeClass = 'badge-sides';
        else if (cat.category === 'Desserts') badgeClass = 'badge-desserts';
        
        const percentage = data.summary.total_sales > 0 ? ((cat.revenue / data.summary.total_sales) * 100).toFixed(1) : 0;
        
        html += '<tr>';
        html += '<td><span class="category-badge ' + badgeClass + '">' + cat.category + '</span></td>';
        html += '<td class="revenue-positive">' + formatPrice(cat.revenue) + '</td>';
        html += '<td><strong>' + percentage + '%</strong></td>';
        html += '<td><div class="percentage-bar"><div class="percentage-fill" style="width: ' + percentage + '%"></div></div></td>';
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
        html += '<td><span class="top-item-rank rank-' + (index + 1) + '">' + (index + 1) + '</span></td>';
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

function exportReport() {
    if (!hasPermission('reports')) {
        showNotification('Access denied', 'error');
        return;
    }
    
    const period = document.getElementById('report-period').value;
    getReportData(period).then(data => {
        const reportContent = `
            SALES REPORT - ${data.period_title}
            Generated: ${new Date().toLocaleString()}
            
            SUMMARY
            Total Sales: ${formatPrice(data.summary.total_sales)}
            Total Orders: ${data.summary.total_orders}
            Average Order: ${formatPrice(data.summary.avg_order_value)}
            
            SALES BY CATEGORY
            ${data.by_category.map(c => `${c.category}: ${formatPrice(c.revenue)}`).join('\n')}
            
            TOP ITEMS
            ${data.top_items.map((item, i) => `${i+1}. ${item.name} - ${item.quantity_sold} sold - ${formatPrice(item.revenue)}`).join('\n')}
        `;
        
        const blob = new Blob([reportContent], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sales-report-${data.period_title.toLowerCase()}-${new Date().toISOString().split('T')[0]}.txt`;
        a.click();
        
        showNotification('Report exported', 'success');
    });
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

// Add any additional styles if needed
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
`;
document.head.appendChild(style);