const express = require('express');
const session = require('express-session');
const cors = require('cors');
const path = require('path');

// Ensure database tables and initial seed data are initialized
require('./database/db');

const { authenticate } = require('./middleware/auth');
const productsRouter = require('./routes/products');
const customersRouter = require('./routes/customers');
const ordersRouter = require('./routes/orders');
const syncRouter = require('./routes/sync');
const fileTransfer = require('./services/fileTransfer');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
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

// Static files serving (public folder and alias paths for css/js)
app.use(express.static(path.join(__dirname, 'public')));
app.use('/css', express.static(path.join(__dirname, 'public', 'css')));
app.use('/js', express.static(path.join(__dirname, 'public', 'js')));
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));

// Mount REST API routes
// Mount both at root (e.g. /products, /register) and with /api prefix (e.g. /api/products)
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
let transferWatcherTimer = null;
if (process.env.NODE_ENV !== 'test') {
    transferWatcherTimer = setInterval(() => {
        try {
            const res = fileTransfer.processIncomingTransfers();
            if (res.processedCount > 0) {
                console.log(`[FileTransfer Worker] Automatically processed ${res.processedCount} incoming transfer file(s).`);
            }
        } catch (e) {
            console.error('[FileTransfer Worker] Background polling error:', e.message);
        }
    }, 30000);
}

// Start server
if (process.env.NODE_ENV !== 'test') {
    app.listen(PORT, () => {
        console.log(`====================================================`);
        console.log(`  🛒 Web Shop Server is running on port ${PORT}`);
        console.log(`  🌐 Website URL:      http://localhost:${PORT}`);
        console.log(`  📦 REST API:         http://localhost:${PORT}/products`);
        console.log(`  🔄 ERP Integration:  http://localhost:${PORT}/transfer.html`);
        console.log(`  👤 Demo Customer:    john@email.com / password123`);
        console.log(`  👑 Admin User:       admin@webshop.com / admin123`);
        console.log(`====================================================`);
    });
}

module.exports = app;
