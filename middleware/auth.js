const jwt = require('jsonwebtoken');
const Customer = require('../models/Customer');

const JWT_SECRET = process.env.JWT_SECRET || 'webshop-super-secret-key-2026';

function authenticate(req, res, next) {
    // 1. Check session
    if (req.session && req.session.customer) {
        req.customer = req.session.customer;
        return next();
    }

    // 2. Check Authorization header: Bearer <token>
    const authHeader = req.headers['authorization'] || req.headers['x-auth-token'];
    let token = null;

    if (authHeader) {
        if (authHeader.startsWith('Bearer ')) {
            token = authHeader.substring(7).trim();
        } else {
            token = authHeader.trim();
        }
    }

    if (token) {
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            const customer = Customer.findById(decoded.customer_id);
            if (customer) {
                req.customer = {
                    customer_id: customer.customer_id,
                    name: customer.name,
                    email: customer.email,
                    role: customer.role
                };
                return next();
            }
        } catch (err) {
            // Invalid token, continue without req.customer
        }
    }

    // No user attached
    req.customer = null;
    next();
}

function requireAuth(req, res, next) {
    if (!req.customer) {
        return res.status(401).json({ error: 'Authentication required. Please login.' });
    }
    next();
}

function requireAdmin(req, res, next) {
    if (!req.customer) {
        return res.status(401).json({ error: 'Authentication required. Please login.' });
    }
    if (req.customer.role !== 'admin') {
        return res.status(403).json({ error: 'Access denied. Administrator privileges required.' });
    }
    next();
}

module.exports = {
    JWT_SECRET,
    authenticate,
    requireAuth,
    requireAdmin
};
