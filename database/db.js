const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = process.env.ERP_DB_PATH || path.join(__dirname, 'webshop.db');
const db = new DatabaseSync(dbPath);

// Enable foreign key constraints
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000;');

function initDatabase() {
    // 1. Products table
    db.exec(`
        CREATE TABLE IF NOT EXISTS Products (
            product_id INTEGER PRIMARY KEY AUTOINCREMENT,
            erp_product_id TEXT UNIQUE,
            name TEXT NOT NULL,
            description TEXT,
            price REAL NOT NULL,
            stock INTEGER DEFAULT 50,
            currency TEXT DEFAULT 'EUR',
            category TEXT DEFAULT 'General',
            last_synced_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Migrate existing table if columns missing
    try {
        const columns = db.prepare("PRAGMA table_info(Products)").all().map(c => c.name);
        if (!columns.includes('erp_product_id')) {
            db.exec("ALTER TABLE Products ADD COLUMN erp_product_id TEXT;");
        }
        if (!columns.includes('stock')) {
            db.exec("ALTER TABLE Products ADD COLUMN stock INTEGER DEFAULT 50;");
        }
        if (!columns.includes('currency')) {
            db.exec("ALTER TABLE Products ADD COLUMN currency TEXT DEFAULT 'EUR';");
        }
        if (!columns.includes('last_synced_at')) {
            db.exec("ALTER TABLE Products ADD COLUMN last_synced_at DATETIME;");
        }
    } catch (err) {
        console.error('Migration notice:', err.message);
    }

    // 2. Customers table
    db.exec(`
        CREATE TABLE IF NOT EXISTS Customers (
            customer_id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            address TEXT,
            role TEXT NOT NULL DEFAULT 'customer',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // 3. Orders table
    db.exec(`
        CREATE TABLE IF NOT EXISTS Orders (
            order_id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL,
            total_price REAL NOT NULL,
            status TEXT NOT NULL DEFAULT 'Pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES Customers(customer_id) ON DELETE CASCADE
        );
    `);

    // 4. OrderItems table
    db.exec(`
        CREATE TABLE IF NOT EXISTS OrderItems (
            order_item_id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,
            quantity INTEGER NOT NULL,
            price REAL NOT NULL,
            FOREIGN KEY (order_id) REFERENCES Orders(order_id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES Products(product_id) ON DELETE RESTRICT
        );
    `);

    // 5. ImportLogs table (for Lab 2: File Transfer tracking & audit)
    db.exec(`
        CREATE TABLE IF NOT EXISTS ImportLogs (
            log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            filename TEXT NOT NULL,
            source TEXT DEFAULT 'file_transfer',
            status TEXT NOT NULL,
            total_records INTEGER DEFAULT 0,
            inserted_count INTEGER DEFAULT 0,
            updated_count INTEGER DEFAULT 0,
            error_count INTEGER DEFAULT 0,
            error_details TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS PurchaseOrderRequests (
            customer_id INTEGER NOT NULL,
            request_key TEXT NOT NULL,
            items TEXT NOT NULL,
            order_id INTEGER NOT NULL REFERENCES Orders(order_id) ON DELETE CASCADE,
            PRIMARY KEY (customer_id, request_key)
        );
    `);

    seedData();
}

function seedData() {
    // Check if Customers exists
    const customerCountStmt = db.prepare('SELECT COUNT(*) as count FROM Customers');
    const customerCount = customerCountStmt.get().count;

    let adminId, johnId;

    if (customerCount === 0) {
        const insertCustomer = db.prepare(`
            INSERT INTO Customers (name, email, password, address, role)
            VALUES (?, ?, ?, ?, ?)
        `);

        const salt = bcrypt.genSaltSync(10);
        const adminHash = bcrypt.hashSync('admin123', salt);
        const johnHash = bcrypt.hashSync('password123', salt);

        const adminRes = insertCustomer.run('Administrator', 'admin@webshop.com', adminHash, 'Central Admin Office, HQ', 'admin');
        adminId = Number(adminRes.lastInsertRowid);

        const johnRes = insertCustomer.run('John Doe', 'john@email.com', johnHash, 'Berlin, Germany', 'customer');
        johnId = Number(johnRes.lastInsertRowid);

        console.log('Seeded initial users: admin@webshop.com (admin123) and john@email.com (password123)');
    } else {
        const johnStmt = db.prepare("SELECT customer_id FROM Customers WHERE email = 'john@email.com'");
        const johnUser = johnStmt.get();
        if (johnUser) johnId = johnUser.customer_id;
    }

    // Check if Products exists
    const productCountStmt = db.prepare('SELECT COUNT(*) as count FROM Products');
    const productCount = productCountStmt.get().count;

    if (productCount === 0) {
        const insertProduct = db.prepare(`
            INSERT INTO Products (erp_product_id, name, description, price, stock, currency, category)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        const initialProducts = [
            ['LPTP-100', 'Laptop', 'Gaming Laptop with 16GB RAM, RTX 4060 GPU and 1TB NVMe SSD', 999.00, 15, 'EUR', 'Computers'],
            ['HEAD-200', 'Wireless Headphones', 'Noise-cancelling over-ear headphones with 30-hour battery life', 149.99, 30, 'EUR', 'Audio'],
            ['KBD-300', 'Mechanical Keyboard', 'RGB backlit mechanical keyboard with tactile blue switches', 79.50, 45, 'EUR', 'Accessories'],
            ['MON-400', '4K Monitor', '27-inch Ultra HD 4K IPS display with HDR and USB-C hub', 329.00, 8, 'EUR', 'Displays'],
            ['MSE-500', 'Ergonomic Mouse', 'Precision wireless optical mouse with ergonomic vertical grip', 49.90, 60, 'EUR', 'Accessories'],
            ['HUB-600', 'USB-C Hub', '7-in-1 multi-port hub with 4K HDMI, USB 3.0, and 100W PD charging', 34.99, 50, 'EUR', 'Accessories'],
            ['MUG-700', 'Ceramic Coffee Mug', 'High-quality 15oz developer mug: "Eat, Sleep, Code, Repeat"', 14.50, 100, 'EUR', 'Merchandise'],
            ['BAG-800', 'Waterproof Backpack', 'Durable travel laptop backpack with anti-theft lock and USB port', 59.99, 25, 'EUR', 'Travel']
        ];

        for (const prod of initialProducts) {
            insertProduct.run(prod[0], prod[1], prod[2], prod[3], prod[4], prod[5], prod[6]);
        }
        console.log(`Seeded ${initialProducts.length} initial products with stock and ERP SKUs.`);
    } else {
        // Ensure existing products have erp_product_id and stock if null
        try {
            db.exec(`
                UPDATE Products SET stock = 25 WHERE stock IS NULL;
                UPDATE Products SET currency = 'EUR' WHERE currency IS NULL;
            `);
        } catch (_) {}
    }

    // Check if Orders exists
    const orderCountStmt = db.prepare('SELECT COUNT(*) as count FROM Orders');
    const orderCount = orderCountStmt.get().count;

    if (orderCount === 0 && johnId) {
        const insertOrder = db.prepare(`
            INSERT INTO Orders (customer_id, total_price, status)
            VALUES (?, ?, ?)
        `);

        const insertOrderItem = db.prepare(`
            INSERT INTO OrderItems (order_id, product_id, quantity, price)
            VALUES (?, ?, ?, ?)
        `);

        // Order 1: Completed
        const o1 = insertOrder.run(johnId, 999.00, 'Completed');
        const o1Id = Number(o1.lastInsertRowid);
        insertOrderItem.run(o1Id, 1, 1, 999.00);

        // Order 2: Shipped
        const o2 = insertOrder.run(johnId, 199.89, 'Shipped');
        const o2Id = Number(o2.lastInsertRowid);
        insertOrderItem.run(o2Id, 2, 1, 149.99);
        insertOrderItem.run(o2Id, 5, 1, 49.90);

        // Order 3: Pending
        const o3 = insertOrder.run(johnId, 79.50, 'Pending');
        const o3Id = Number(o3.lastInsertRowid);
        insertOrderItem.run(o3Id, 3, 1, 79.50);

        console.log('Seeded demo orders for John Doe (Pending, Shipped, Completed).');
    }
}

// Initialize tables and seed data upon load
initDatabase();

module.exports = db;
