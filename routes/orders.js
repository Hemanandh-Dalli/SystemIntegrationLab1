const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const { requireAuth, requireAdmin } = require('../middleware/auth');

// POST /orders - Create a new order (Checkout)
function createPurchaseOrder(req, res) {
    try {
        const { items } = req.body || {};
        const requestKey = req.get('idempotency-key');
        if (requestKey !== undefined && !/^[a-zA-Z0-9_-]{1,128}$/.test(requestKey)) {
            return res.status(400).json({ error: 'Invalid idempotency key.' });
        }

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'Order must contain a non-empty array of items.' });
        }

        const newOrder = Order.create({
            customer_id: req.customer.customer_id,
            items,
            requestKey
        });

        res.status(201).json({
            message: 'Order placed successfully. Status is Pending.',
            order: newOrder
        });
    } catch (error) {
        if (!error.status) throw error;
        res.status(error.status).json({ error: 'Failed to create order', details: error.message });
    }
}

router.post('/', requireAuth, createPurchaseOrder);

// GET /orders - List orders (Admin sees all; Customer sees their own purchase history)
router.get('/', requireAuth, (req, res) => {
    try {
        if (req.customer.role === 'admin') {
            // Admin sees all customer orders
            const orders = Order.findAll();
            return res.json(orders);
        } else {
            // Customer sees their own orders
            const orders = Order.findByCustomerId(req.customer.customer_id);
            return res.json(orders);
        }
    } catch (error) {
        res.status(500).json({ error: 'Failed to retrieve orders', details: error.message });
    }
});

// GET /orders/:id - Get single order details with items
router.get('/:id', requireAuth, (req, res) => {
    try {
        const order = Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ error: `Order with ID ${req.params.id} not found.` });
        }

        // Only allow admin or the owner customer to view this order
        if (req.customer.role !== 'admin' && order.customer_id !== req.customer.customer_id) {
            return res.status(403).json({ error: 'Access denied. You can only view your own orders.' });
        }

        res.json(order);
    } catch (error) {
        res.status(500).json({ error: 'Failed to retrieve order details', details: error.message });
    }
});

// PUT /orders/:id/status - Update order status (Admin only)
// Allowed statuses: Pending -> Shipped -> Completed
router.put('/:id/status', requireAdmin, (req, res) => {
    try {
        const { status } = req.body;

        if (!status) {
            return res.status(400).json({ error: 'Status is required.' });
        }

        const allowed = ['Pending', 'Shipped', 'Completed', 'Cancelled'];
        if (!allowed.includes(status)) {
            return res.status(400).json({
                error: `Invalid status "${status}". Allowed values: ${allowed.join(', ')}`
            });
        }

        const updatedOrder = Order.updateStatus(req.params.id, status);
        if (!updatedOrder) {
            return res.status(404).json({ error: `Order with ID ${req.params.id} not found.` });
        }

        res.json({
            message: `Order #${req.params.id} status updated to ${status}.`,
            order: updatedOrder
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update order status', details: error.message });
    }
});

module.exports = router;
module.exports.createPurchaseOrder = createPurchaseOrder;
