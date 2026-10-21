const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const Customer = require('../models/Customer');
const { JWT_SECRET, requireAuth } = require('../middleware/auth');

// POST /register - Register a new customer
router.post('/register', (req, res) => {
    try {
        const { name, email, password, address } = req.body;

        if (!name || name.trim() === '') {
            return res.status(400).json({ error: 'Name is required.' });
        }
        if (!email || !email.includes('@')) {
            return res.status(400).json({ error: 'A valid email address is required.' });
        }
        if (!password || password.length < 4) {
            return res.status(400).json({ error: 'Password must be at least 4 characters.' });
        }

        const existing = Customer.findByEmail(email);
        if (existing) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }

        const newCustomer = Customer.create({
            name: name.trim(),
            email: email.trim(),
            password: password,
            address: address ? address.trim() : ''
        });

        // Generate token and session
        const sessionCustomer = {
            customer_id: newCustomer.customer_id,
            name: newCustomer.name,
            email: newCustomer.email,
            address: newCustomer.address,
            role: newCustomer.role
        };

        if (req.session) {
            req.session.customer = sessionCustomer;
        }

        const token = jwt.sign(
            { customer_id: newCustomer.customer_id, role: newCustomer.role },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.status(201).json({
            message: 'Registration successful',
            token,
            customer: sessionCustomer
        });
    } catch (error) {
        res.status(500).json({ error: 'Registration failed', details: error.message });
    }
});

// POST /login - Customer & Admin Login
router.post('/login', (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required.' });
        }

        const user = Customer.findByEmail(email.trim());
        if (!user) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const isMatch = Customer.verifyPassword(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const customerPayload = {
            customer_id: user.customer_id,
            name: user.name,
            email: user.email,
            address: user.address,
            role: user.role
        };

        if (req.session) {
            req.session.customer = customerPayload;
        }

        const token = jwt.sign(
            { customer_id: user.customer_id, role: user.role },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            message: 'Login successful',
            token,
            customer: customerPayload
        });
    } catch (error) {
        res.status(500).json({ error: 'Login failed', details: error.message });
    }
});

// GET /profile - View customer profile
router.get('/profile', requireAuth, (req, res) => {
    try {
        const customer = Customer.findById(req.customer.customer_id);
        if (!customer) {
            return res.status(404).json({ error: 'Customer not found.' });
        }
        res.json(customer);
    } catch (error) {
        res.status(500).json({ error: 'Failed to retrieve profile', details: error.message });
    }
});

// PUT /profile - Update profile
router.put('/profile', requireAuth, (req, res) => {
    try {
        const { name, address, password } = req.body;
        const updated = Customer.update(req.customer.customer_id, { name, address, password });

        if (!updated) {
            return res.status(404).json({ error: 'Customer not found.' });
        }

        // Refresh session
        if (req.session && req.session.customer) {
            req.session.customer.name = updated.name;
            req.session.customer.address = updated.address;
        }

        res.json({
            message: 'Profile updated successfully',
            customer: updated
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update profile', details: error.message });
    }
});

// POST /logout - Customer Logout
router.post('/logout', (req, res) => {
    if (req.session) {
        req.session.destroy(err => {
            if (err) {
                return res.status(500).json({ error: 'Failed to logout' });
            }
            res.clearCookie('connect.sid');
            res.json({ message: 'Logged out successfully' });
        });
    } else {
        res.json({ message: 'Logged out successfully' });
    }
});

// GET /session - Check current logged-in status
router.get('/session', (req, res) => {
    if (req.customer) {
        const fullCustomer = Customer.findById(req.customer.customer_id);
        res.json({ authenticated: true, customer: fullCustomer || req.customer });
    } else {
        res.json({ authenticated: false, customer: null });
    }
});

module.exports = router;
