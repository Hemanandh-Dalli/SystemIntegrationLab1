const express = require('express');
const session = require('express-session');

// Initialize the ERP database and seed data
require('./database/db');

const { authenticate, requireAuth } = require('./middleware/auth');
const productsRouter = require('./routes/products');
const customersRouter = require('./routes/customers');
const ordersRouter = require('./routes/orders');
const syncRouter = require('./routes/sync');
const fileTransfer = require('./services/fileTransfer');

const app = express();
const PORT = Number(process.env.ERP_PORT || 3001);

// Middleware
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Express Session configuration
app.use(session({
    secret: process.env.SESSION_SECRET || 'webshop-lab1-session-secret-2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        maxAge: 1000 * 60 * 60 * 24 // 24 hours
    }
}));

// Global auth extractor (supports both express-session and JWT Bearer tokens)
app.use(authenticate);

// Named procedures share the same ERP validation and models as the existing API.
app.get('/rpc/listProducts', productsRouter.listProducts);
app.get('/rpc/getProduct/:id', productsRouter.getProduct);
app.post('/rpc/createPurchaseOrder', requireAuth, ordersRouter.createPurchaseOrder);

// Mount REST API routes
// Preserve both existing API prefixes through the storefront gateway.
app.use('/products', productsRouter);
app.use('/api/products', productsRouter);

app.use('/orders', ordersRouter);
app.use('/api/orders', ordersRouter);

// Customer auth & profile routes (/register, /login, /profile, /logout, /session)
app.use('/', customersRouter);
app.use('/api', customersRouter);

// Lab 2: File Transfer & ERP Synchronization routes (/sync, /api/sync)
app.use('/sync', syncRouter);
app.use('/api/sync', syncRouter);

// Fallback 404 for unknown API endpoints
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
});

// Central error handler
app.use((err, req, res, next) => {
    console.error('Unhandled Server Error:', err);
    res.status(err.status || 500).json({
        error: err.message || 'Internal Server Error'
    });
});

// Periodic background file transfer worker (polls transfers/incoming every 30s)
if (require.main === module) {
    setInterval(() => {
        try {
            const res = fileTransfer.processIncomingTransfers();
            if (res.processedCount > 0) {
                console.log(`[FileTransfer Worker] Automatically processed ${res.processedCount} incoming transfer file(s).`);
            }
        } catch (e) {
            console.error('[FileTransfer Worker] Background polling error:', e.message);
        }
    }, 30000);

    app.listen(PORT, '127.0.0.1', () => {
        console.log('ERP RPC service listening on http://127.0.0.1:' + PORT);
    });
}

module.exports = app;
