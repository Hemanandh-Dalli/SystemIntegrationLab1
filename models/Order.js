const db = require('../database/db');

function rejectOrder(message, status = 400) {
    throw Object.assign(new Error(message), { status });
}

function normalizeItems(items) {
    const quantities = new Map();
    for (const item of items) {
        const id = Number(item?.product_id);
        const quantity = Number(item?.quantity);
        const total = (quantities.get(id) || 0) + quantity;
        if (!Number.isSafeInteger(id) || id < 1 ||
            !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(total) ||
            !['number', 'string'].includes(typeof item.product_id) ||
            !['number', 'string'].includes(typeof item.quantity)) {
            rejectOrder('Each item requires a valid product ID and a positive whole quantity.');
        }
        quantities.set(id, total);
    }
    return [...quantities].sort(([left], [right]) => left - right);
}

const Order = {
    create({ customer_id, items, requestKey }) {
        const normalizedItems = normalizeItems(items);
        const signature = JSON.stringify(normalizedItems);

        db.exec('BEGIN IMMEDIATE;');
        try {
            const prior = requestKey && db.prepare(`
                SELECT items, order_id FROM PurchaseOrderRequests
                WHERE customer_id = ? AND request_key = ?
            `).get(customer_id, requestKey);
            if (prior) {
                if (prior.items !== signature) rejectOrder('This checkout key belongs to a different cart.', 409);
                const order = this.findById(prior.order_id);
                db.exec('COMMIT;');
                return order;
            }

            const getProduct = db.prepare('SELECT name, price, stock FROM Products WHERE product_id = ?');
            const reserveStock = db.prepare('UPDATE Products SET stock = stock - ? WHERE product_id = ? AND stock >= ?');
            let totalCents = 0;
            const lines = [];
            for (const [id, quantity] of normalizedItems) {
                const product = getProduct.get(id);
                if (!product) rejectOrder(`Product with ID ${id} not found.`);
                if (reserveStock.run(quantity, id, quantity).changes === 0) {
                    rejectOrder(`Insufficient stock for product "${product.name}". Available: ${product.stock}, requested: ${quantity}.`);
                }
                totalCents += Math.round(product.price * 100) * quantity;
                lines.push({ id, quantity, price: product.price });
            }

            const inserted = db.prepare(`
                INSERT INTO Orders (customer_id, total_price, status) VALUES (?, ?, 'Pending')
            `).run(customer_id, totalCents / 100);
            const orderId = Number(inserted.lastInsertRowid);
            const insertItem = db.prepare(`
                INSERT INTO OrderItems (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)
            `);
            for (const line of lines) {
                insertItem.run(orderId, line.id, line.quantity, line.price);
            }
            if (requestKey) {
                db.prepare(`
                    INSERT INTO PurchaseOrderRequests (customer_id, request_key, items, order_id)
                    VALUES (?, ?, ?, ?)
                `).run(customer_id, requestKey, signature, orderId);
            }
            const order = this.findById(orderId);
            db.exec('COMMIT;');
            return order;
        } catch (error) {
            db.exec('ROLLBACK;');
            throw error;
        }
    },

    findAll() {
        const stmt = db.prepare(`
            SELECT o.order_id, o.customer_id, o.total_price, o.status, o.created_at,
                   c.name AS customer_name, c.email AS customer_email
            FROM Orders o
            JOIN Customers c ON o.customer_id = c.customer_id
            ORDER BY o.order_id DESC
        `);
        const orders = stmt.all();
        return orders.map(order => {
            const items = this.getOrderItems(order.order_id);
            return { ...order, items };
        });
    },

    findByCustomerId(customer_id) {
        const stmt = db.prepare(`
            SELECT o.order_id, o.customer_id, o.total_price, o.status, o.created_at,
                   c.name AS customer_name, c.email AS customer_email
            FROM Orders o
            JOIN Customers c ON o.customer_id = c.customer_id
            WHERE o.customer_id = ?
            ORDER BY o.order_id DESC
        `);
        const orders = stmt.all(Number(customer_id));
        return orders.map(order => {
            const items = this.getOrderItems(order.order_id);
            return { ...order, items };
        });
    },

    findById(order_id) {
        const stmt = db.prepare(`
            SELECT o.order_id, o.customer_id, o.total_price, o.status, o.created_at,
                   c.name AS customer_name, c.email AS customer_email, c.address AS customer_address
            FROM Orders o
            JOIN Customers c ON o.customer_id = c.customer_id
            WHERE o.order_id = ?
        `);
        const order = stmt.get(Number(order_id));
        if (!order) return null;

        order.items = this.getOrderItems(order.order_id);
        return order;
    },

    getOrderItems(order_id) {
        const stmt = db.prepare(`
            SELECT oi.order_item_id, oi.order_id, oi.product_id, oi.quantity, oi.price,
                   p.name AS product_name, p.description AS product_description
            FROM OrderItems oi
            JOIN Products p ON oi.product_id = p.product_id
            WHERE oi.order_id = ?
        `);
        return stmt.all(Number(order_id));
    },

    updateStatus(order_id, status) {
        const allowedStatuses = ['Pending', 'Shipped', 'Completed', 'Cancelled'];
        if (!allowedStatuses.includes(status)) {
            throw new Error(`Invalid status. Allowed values are: ${allowedStatuses.join(', ')}`);
        }

        const existing = this.findById(order_id);
        if (!existing) return null;

        const stmt = db.prepare('UPDATE Orders SET status = ? WHERE order_id = ?');
        stmt.run(status, Number(order_id));
        return this.findById(order_id);
    }
};

module.exports = Order;
