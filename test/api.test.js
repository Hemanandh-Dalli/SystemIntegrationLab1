const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

// Set test environment so server doesn't auto-listen
process.env.NODE_ENV = 'test';
process.env.ERP_DB_PATH = ':memory:';
const erp = require('../erp-server');
const app = require('../server');

let erpServer;
let server;
let baseUrl;

test.before(async () => {
    await new Promise(resolve => {
        erpServer = erp.listen(0, '127.0.0.1', resolve);
    });
    process.env.ERP_URL = `http://127.0.0.1:${erpServer.address().port}`;
    await new Promise((resolve) => {
        server = app.listen(0, () => {
            const port = server.address().port;
            baseUrl = `http://localhost:${port}`;
            console.log(`Test server running at ${baseUrl}`);
            resolve();
        });
    });
});

test.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => erpServer.close(resolve));
});

test('REST API Test Suite for Lab 1 WebShop', async (t) => {

    let adminToken = '';
    let customerToken = '';
    let testProductId = null;
    let testOrderId = null;

    await t.test('1. GET /products returns product catalog', async () => {
        const res = await fetch(`${baseUrl}/products`);
        assert.strictEqual(res.status, 200);
        const products = await res.json();
        assert.ok(Array.isArray(products));
        assert.ok(products.length >= 1);
        assert.ok(products[0].product_id);
        assert.ok(products[0].name);
        assert.ok(products[0].price);
    });

    await t.test('2. GET /products/:id returns specific product', async () => {
        const res = await fetch(`${baseUrl}/products/1`);
        assert.strictEqual(res.status, 200);
        const product = await res.json();
        assert.strictEqual(product.product_id, 1);
        assert.ok(product.name);
    });

    await t.test('3. POST /login with Admin credentials returns JWT token and admin role', async () => {
        const res = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: 'admin@webshop.com',
                password: 'admin123'
            })
        });
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.ok(data.token);
        assert.strictEqual(data.customer.role, 'admin');
        adminToken = data.token;
    });

    await t.test('4. POST /products (Admin only) creates a new product', async () => {
        const res = await fetch(`${baseUrl}/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({
                name: 'Lab Test Monitor',
                description: '4K IPS test monitor for integration tests',
                price: 249.99,
                category: 'Displays'
            })
        });
        assert.strictEqual(res.status, 201);
        const data = await res.json();
        assert.ok(data.product.product_id);
        assert.strictEqual(data.product.name, 'Lab Test Monitor');
        testProductId = data.product.product_id;
    });

    await t.test('5. Non-admin cannot POST /products (Forbidden 403)', async () => {
        const res = await fetch(`${baseUrl}/products`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Illegal Product',
                price: 10
            })
        });
        assert.strictEqual(res.status, 401); // No token -> 401
    });

    await t.test('6. POST /register creates a new customer', async () => {
        const randomEmail = `alice_${Date.now()}@test.com`;
        const res = await fetch(`${baseUrl}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Alice Smith',
                email: randomEmail,
                password: 'password123',
                address: 'Munich, Germany'
            })
        });
        assert.strictEqual(res.status, 201);
        const data = await res.json();
        assert.ok(data.token);
        assert.strictEqual(data.customer.name, 'Alice Smith');
        assert.strictEqual(data.customer.role, 'customer');
        customerToken = data.token;
    });

    await t.test('7. POST /login with demo customer (John Doe)', async () => {
        const res = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: 'john@email.com',
                password: 'password123'
            })
        });
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.strictEqual(data.customer.name, 'John Doe');
    });

    await t.test('8. GET /profile returns authenticated customer profile', async () => {
        const res = await fetch(`${baseUrl}/profile`, {
            headers: { 'Authorization': `Bearer ${customerToken}` }
        });
        assert.strictEqual(res.status, 200);
        const profile = await res.json();
        assert.strictEqual(profile.name, 'Alice Smith');
        assert.strictEqual(profile.address, 'Munich, Germany');
        assert.strictEqual(profile.password, undefined); // Ensure password hash is NOT leaked
    });

    await t.test('9. PUT /profile updates customer address', async () => {
        const res = await fetch(`${baseUrl}/profile`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${customerToken}`
            },
            body: JSON.stringify({
                name: 'Alice S. Doe',
                address: 'Hamburg, Germany'
            })
        });
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.strictEqual(data.customer.name, 'Alice S. Doe');
        assert.strictEqual(data.customer.address, 'Hamburg, Germany');
    });

    await t.test('10. POST /orders creates an order with Pending status and order items', async () => {
        const res = await fetch(`${baseUrl}/orders`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${customerToken}`
            },
            body: JSON.stringify({
                items: [
                    { product_id: 1, quantity: 1 },
                    { product_id: testProductId, quantity: 2 }
                ]
            })
        });
        assert.strictEqual(res.status, 201);
        const data = await res.json();
        assert.ok(data.order.order_id);
        assert.strictEqual(data.order.status, 'Pending');
        assert.strictEqual(data.order.items.length, 2);
        testOrderId = data.order.order_id;
    });

    await t.test('11. GET /orders returns purchase history for customer', async () => {
        const res = await fetch(`${baseUrl}/orders`, {
            headers: { 'Authorization': `Bearer ${customerToken}` }
        });
        assert.strictEqual(res.status, 200);
        const orders = await res.json();
        assert.ok(orders.length >= 1);
        assert.strictEqual(orders[0].order_id, testOrderId);
    });

    await t.test('12. GET /orders/:id returns detailed order info', async () => {
        const res = await fetch(`${baseUrl}/orders/${testOrderId}`, {
            headers: { 'Authorization': `Bearer ${customerToken}` }
        });
        assert.strictEqual(res.status, 200);
        const order = await res.json();
        assert.strictEqual(order.order_id, testOrderId);
        assert.strictEqual(order.items.length, 2);
    });

    await t.test('13. PUT /orders/:id/status (Admin) transitions order: Pending -> Shipped -> Completed', async () => {
        // Transition to Shipped
        let res = await fetch(`${baseUrl}/orders/${testOrderId}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ status: 'Shipped' })
        });
        assert.strictEqual(res.status, 200);
        let data = await res.json();
        assert.strictEqual(data.order.status, 'Shipped');

        // Transition to Completed
        res = await fetch(`${baseUrl}/orders/${testOrderId}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ status: 'Completed' })
        });
        assert.strictEqual(res.status, 200);
        data = await res.json();
        assert.strictEqual(data.order.status, 'Completed');
    });

    await t.test('14. DELETE /products/:id (Admin) removes test product', async () => {
        // Create an un-ordered temporary product to delete
        const createRes = await fetch(`${baseUrl}/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({
                name: 'Temporary Discard Product',
                price: 19.99
            })
        });
        const created = await createRes.json();
        const tempId = created.product.product_id;

        const delRes = await fetch(`${baseUrl}/products/${tempId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        assert.strictEqual(delRes.status, 200);

        const checkRes = await fetch(`${baseUrl}/products/${tempId}`);
        assert.strictEqual(checkRes.status, 404);
    });
});
