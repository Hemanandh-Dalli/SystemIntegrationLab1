const express = require('express');
const cors = require('cors');
const path = require('node:path');
const { callErp } = require('./services/erpClient');

const app = express();
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

app.use(express.raw({ type: () => true, limit: '11mb' }));
app.use(async (req, res) => {
    const pathname = req.path.replace(/^\/api(?=\/)/, '');
    const product = pathname.match(/^\/products(?:\/([^/]+))?\/?$/i);
    let procedure;
    if (req.method === 'GET' && product) {
        procedure = product[1] ? '/rpc/getProduct/' + product[1] : '/rpc/listProducts';
    } else if (req.method === 'POST' && /^\/orders\/?$/i.test(pathname)) {
        procedure = '/rpc/createPurchaseOrder';
    }

    const knownRoute = /^\/(?:products|orders|sync|register|login|profile|logout|session)(?:\/|$)/i;
    if (!knownRoute.test(pathname)) {
        return res.status(404).json({ error: 'Endpoint not found' });
    }

    try {
        const result = await callErp(req, procedure);
        res.set('Cache-Control', 'no-store');
        for (const name of ['content-type', 'content-disposition']) {
            const value = result.headers.get(name);
            if (value) res.set(name, value);
        }
        const cookies = result.headers.getSetCookie();
        if (cookies.length) res.set('Set-Cookie', cookies);
        res.status(result.status).send(result.body);
    } catch (error) {
        res.status(503).json({
            error: procedure === '/rpc/createPurchaseOrder'
                ? 'The ERP could not confirm your order. Retry checkout with the same cart.'
                : 'The ERP is temporarily unavailable. Please try again.',
            code: 'ERP_UNAVAILABLE'
        });
    }
});

if (require.main === module) {
    const port = process.env.PORT || 3000;
    app.listen(port, () => console.log('Web shop listening on http://localhost:' + port));
}

module.exports = app;
