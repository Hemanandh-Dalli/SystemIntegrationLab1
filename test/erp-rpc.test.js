const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.ERP_DB_PATH = ':memory:';
const erp = require('../erp-server');
const shop = require('../server');

async function listen(app, t) {
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
}

test('Lab 3 stock and purchase orders use ERP RPC', async t => {
    const erpUrl = await listen(erp, t);
    const shopUrl = await listen(shop, t);
    process.env.ERP_URL = erpUrl;

    const login = await fetch(shopUrl + '/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'john@email.com', password: 'password123' })
    });
    assert.equal(login.status, 200);
    const { token } = await login.json();
    const headers = { authorization: 'Bearer ' + token };
    const checkout = (key, items) => fetch(shopUrl + '/api/orders', {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': key },
        body: JSON.stringify({ items, total_price: 0 })
    });
    const item = (product_id, quantity) => ({ product_id, quantity });
    const product = async id => {
        const response = await fetch(shopUrl + '/api/products/' + id);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return response.json();
    };

    const before = await product(1);
    const second = await product(2);
    const rejected = await checkout('too-many', [item(1, 1), item(2, second.stock), item(2, 1)]);
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).details, /Insufficient stock/);
    assert.equal((await product(1)).stock, before.stock);
    assert.equal((await product(2)).stock, second.stock);

    let attempts = 0;
    const relay = require('express')();
    relay.use(require('express').json());
    relay.post('/rpc/createPurchaseOrder', async (req, res) => {
        attempts++;
        const result = await fetch(erpUrl + req.path, {
            method: 'POST',
            headers: {
                ...headers,
                'content-type': 'application/json',
                'idempotency-key': req.get('idempotency-key')
            },
            body: JSON.stringify(req.body)
        });
        const data = await result.json();
        assert.equal(result.status, 201);
        if (attempts === 1) return res.sendStatus(503);
        res.status(result.status).json(data);
    });

    process.env.ERP_URL = await listen(relay, t);
    const confirmation = await checkout('retry-after-commit', [item(1, 2)]);
    assert.equal(confirmation.status, 201);
    const { order } = await confirmation.json();
    assert.equal(attempts, 2);
    assert.equal(order.total_price, before.price * 2);

    process.env.ERP_URL = erpUrl;
    const replay = await checkout('retry-after-commit', [item(1, 1), item(1, 1)]);
    assert.equal(replay.status, 201);
    assert.equal((await replay.json()).order.order_id, order.order_id);
    assert.equal((await product(1)).stock, before.stock - 2);
    assert.equal((await checkout('retry-after-commit', [item(1, 3)])).status, 409);

    const lastUnits = [item(1, before.stock - 2)];
    const competing = await Promise.all([checkout('buyer-1', lastUnits), checkout('buyer-2', lastUnits)]);
    assert.deepEqual(competing.map(response => response.status).sort(), [201, 400]);
    assert.equal((await product(1)).stock, 0);

    process.env.ERP_URL = 'http://127.0.0.1:1';
    const unavailable = await fetch(shopUrl + '/products');
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).code, 'ERP_UNAVAILABLE');
});
