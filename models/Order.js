const db = require('../database/db');

const Order = {
    create({ customer_id, items, total_price }) {
        if (!items || items.length === 0) {
            throw new Error('Order must contain at least one item.');
        }

        try {
            db.exec('BEGIN TRANSACTION;');

            // Calculate total price if not provided or to ensure accuracy
            let calculatedTotal = 0;
            const verifiedItems = [];

            const productStmt = db.prepare('SELECT product_id, name, price, stock FROM Products WHERE product_id = ?');

            for (const item of items) {
                const product = productStmt.get(Number(item.product_id));
                if (!product) {
                    throw new Error(`Product with ID ${item.product_id} not found.`);
                }
                const qty = parseInt(item.quantity, 10) || 1;
                if (product.stock !== undefined && product.stock !== null && product.stock < qty) {
                    throw new Error(`Insufficient stock for product "${product.name}". Available: ${product.stock}, requested: ${qty}.`);
                }
                const price = Number(product.price);
                calculatedTotal += price * qty;
                verifiedItems.push({
                    product_id: product.product_id,
                    name: product.name,
                    quantity: qty,
                    price: price
                });
            }

            const finalTotal = total_price !== undefined ? Number(total_price) : calculatedTotal;

            const orderInsert = db.prepare(`
                INSERT INTO Orders (customer_id, total_price, status)
                VALUES (?, ?, 'Pending')
            `);
            const orderRes = orderInsert.run(Number(customer_id), finalTotal);
            const order_id = Number(orderRes.lastInsertRowid);

            const itemInsert = db.prepare(`
                INSERT INTO OrderItems (order_id, product_id, quantity, price)
                VALUES (?, ?, ?, ?)
            `);
            const stockUpdateStmt = db.prepare(`
                UPDATE Products SET stock = stock - ? WHERE product_id = ?
            `);

            for (const item of verifiedItems) {
                itemInsert.run(order_id, item.product_id, item.quantity, item.price);
                stockUpdateStmt.run(item.quantity, item.product_id);
            }

            db.exec('COMMIT;');
            return this.findById(order_id);
        } catch (error) {
            try { db.exec('ROLLBACK;'); } catch (_) {}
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
