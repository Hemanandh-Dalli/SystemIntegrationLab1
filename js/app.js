// Web Shop Client Application Script

const AUTH_TOKEN_KEY = 'webshop_token';
const AUTH_USER_KEY = 'webshop_user';
const CART_KEY = 'webshop_cart';

// --- Auth State ---
function getToken() {
    return localStorage.getItem(AUTH_TOKEN_KEY);
}

function setToken(token) {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
}

function getCurrentUser() {
    try {
        const u = localStorage.getItem(AUTH_USER_KEY);
        return u ? JSON.parse(u) : null;
    } catch (_) {
        return null;
    }
}

function setCurrentUser(user) {
    if (user) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(AUTH_USER_KEY);
}

function clearAuth() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
}

// --- API Request Helper ---
async function apiFetch(url, options = {}) {
    const headers = options.headers || {};
    const token = getToken();

    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(options.body);
    }

    const config = {
        ...options,
        headers,
        credentials: 'same-origin' // Send express-session cookie
    };

    const res = await fetch(url, config);
    let data;
    try {
        data = await res.json();
    } catch (_) {
        data = { message: res.statusText };
    }

    if (!res.ok) {
        const errorMsg = data.error || data.details || data.message || `Request failed with status ${res.status}`;
        const err = new Error(errorMsg);
        err.status = res.status;
        err.data = data;
        throw err;
    }

    return data;
}

// --- Cart Management with Stock Validation ---
function getCart() {
    try {
        const raw = localStorage.getItem(CART_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (_) {
        return [];
    }
}

function saveCart(cart) {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    updateCartBadge();
}

function addToCart(product, quantity = 1) {
    if (product.stock !== undefined && product.stock <= 0) {
        showToast(`Sorry, "${product.name}" is out of stock!`, 'error');
        return;
    }

    const cart = getCart();
    const existingIndex = cart.findIndex(item => item.product_id === product.product_id);

    if (existingIndex > -1) {
        const currentQty = cart[existingIndex].quantity;
        if (product.stock !== undefined && (currentQty + quantity) > product.stock) {
            showToast(`Cannot add more. Available stock for "${product.name}" is ${product.stock}.`, 'error');
            return;
        }
        cart[existingIndex].quantity += quantity;
    } else {
        cart.push({
            product_id: product.product_id,
            erp_product_id: product.erp_product_id || null,
            name: product.name,
            price: Number(product.price),
            stock: product.stock !== undefined ? product.stock : 99,
            currency: product.currency || 'EUR',
            description: product.description,
            quantity: quantity
        });
    }

    saveCart(cart);
    showToast(`Added "${product.name}" to cart!`, 'success');
}

function updateCartQuantity(product_id, quantity) {
    let cart = getCart();
    if (quantity <= 0) {
        cart = cart.filter(item => item.product_id !== product_id);
    } else {
        const item = cart.find(item => item.product_id === product_id);
        if (item) {
            if (item.stock !== undefined && quantity > item.stock) {
                showToast(`Max available stock is ${item.stock}`, 'error');
                item.quantity = item.stock;
            } else {
                item.quantity = quantity;
            }
        }
    }
    saveCart(cart);
}

function removeFromCart(product_id) {
    let cart = getCart();
    cart = cart.filter(item => item.product_id !== product_id);
    saveCart(cart);
    showToast('Item removed from cart', 'info');
}

function clearCart() {
    localStorage.removeItem(CART_KEY);
    updateCartBadge();
}

function updateCartBadge() {
    const badges = document.querySelectorAll('.cart-badge');
    const cart = getCart();
    const totalCount = cart.reduce((sum, item) => sum + item.quantity, 0);

    badges.forEach(b => {
        b.textContent = totalCount;
        b.style.display = totalCount > 0 ? 'inline-block' : 'none';
    });
}

// --- Toast Notifications ---
function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
    toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.transition = 'all 0.3s ease';
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// --- Sync Session & Navbar ---
async function syncSessionAndNav() {
    updateCartBadge();

    let user = getCurrentUser();

    // Verify session with backend
    try {
        const res = await apiFetch('/session');
        if (res.authenticated && res.customer) {
            user = res.customer;
            setCurrentUser(user);
        } else if (!getToken()) {
            user = null;
            setCurrentUser(null);
        }
    } catch (_) {
        // Backend offline or session check failed
    }

    const isAdmin = user && user.role === 'admin';

    // Ensure ERP Transfer link is displayed ONLY ONCE and ONLY when administrator is logged in
    const navLinks = document.querySelector('.nav-links');
    const existingSyncLinks = document.querySelectorAll('a[href="transfer.html"], #nav-erp-sync');

    if (isAdmin) {
        if (existingSyncLinks.length > 1) {
            for (let i = 1; i < existingSyncLinks.length; i++) {
                const el = existingSyncLinks[i];
                if (el.tagName === 'LI') el.remove();
                else el.closest('li')?.remove() || el.remove();
            }
        } else if (existingSyncLinks.length === 0 && navLinks) {
            const syncLi = document.createElement('li');
            syncLi.id = 'nav-erp-sync';
            const isTransferPage = window.location.pathname.endsWith('transfer.html');
            syncLi.innerHTML = `<a href="transfer.html" class="${isTransferPage ? 'active' : ''}">🔄 ERP Transfer</a>`;
            navLinks.appendChild(syncLi);
        }
    } else {
        // Customer or unauthenticated: remove all ERP transfer links
        existingSyncLinks.forEach(el => {
            if (el.tagName === 'LI') el.remove();
            else el.closest('li')?.remove() || el.remove();
        });
    }

    const navAuth = document.getElementById('nav-auth');
    if (!navAuth) return;

    if (user) {
        const isAdmin = user.role === 'admin';
        navAuth.innerHTML = `
            <div class="user-pill">
                <span>👤</span>
                <span>${user.name}</span>
                ${isAdmin ? '<span class="admin-badge">Admin</span>' : ''}
            </div>
            <a href="profile.html" class="nav-link" title="My Profile">Profile</a>
            <a href="orders.html" class="nav-link" title="Order History">${isAdmin ? 'All Orders' : 'My Orders'}</a>
            <button id="logout-btn" class="btn btn-secondary btn-sm">Logout</button>
        `;

        document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
    } else {
        navAuth.innerHTML = `
            <a href="login.html" class="btn btn-secondary btn-sm">Login</a>
            <a href="register.html" class="btn btn-primary btn-sm">Register</a>
        `;
    }
}

// Quick Demo Login Action
async function quickDemoLogin(email, password) {
    try {
        const res = await apiFetch('/login', {
            method: 'POST',
            body: { email, password }
        });
        setToken(res.token);
        setCurrentUser(res.customer);
        showToast(`Logged in as ${res.customer.name} (${res.customer.role})!`, 'success');
        setTimeout(() => window.location.reload(), 400);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Handle Logout
async function handleLogout() {
    try {
        await apiFetch('/logout', { method: 'POST' });
    } catch (_) {}
    clearAuth();
    showToast('Logged out successfully', 'info');
    setTimeout(() => {
        window.location.href = 'index.html';
    }, 400);
}

// Global initialization on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    syncSessionAndNav();

    // Wire up demo bar buttons if present
    document.querySelectorAll('[data-demo-login]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const type = btn.getAttribute('data-demo-login');
            if (type === 'admin') {
                quickDemoLogin('admin@webshop.com', 'admin123');
            } else {
                quickDemoLogin('john@email.com', 'password123');
            }
        });
    });
});
