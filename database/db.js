const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'webshop.db');
const db = new DatabaseSync(dbPath);

// Enable foreign key constraints
db.exec('PRAGMA foreign_keys = ON;');

function initDatabase() {
    // 1. Products table
    db.exec(`
        CREATE TABLE IF NOT EXISTS Products (
            product_id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            price REAL NOT NULL,
            category TEXT DEFAULT 'General',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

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
            INSERT INTO Products (name, description, price, category)
            VALUES (?, ?, ?, ?)
        `);

        const initialProducts = [
            ['Laptop', 'Gaming Laptop with 16GB RAM, RTX 4060 GPU and 1TB NVMe SSD', 999.00, 'Computers'],
            ['Wireless Headphones', 'Noise-cancelling over-ear headphones with 30-hour battery life', 149.99, 'Audio'],
            ['Mechanical Keyboard', 'RGB backlit mechanical keyboard with tactile blue switches', 79.50, 'Accessories'],
            ['4K Monitor', '27-inch Ultra HD 4K IPS display with HDR and USB-C hub', 329.00, 'Displays'],
            ['Ergonomic Mouse', 'Precision wireless optical mouse with ergonomic vertical grip', 49.90, 'Accessories'],
            ['USB-C Hub', '7-in-1 multi-port hub with 4K HDMI, USB 3.0, and 100W PD charging', 34.99, 'Accessories'],
            ['Ceramic Coffee Mug', 'High-quality 15oz developer mug: "Eat, Sleep, Code, Repeat"', 14.50, 'Merchandise'],
            ['Waterproof Backpack', 'Durable travel laptop backpack with anti-theft lock and USB port', 59.99, 'Travel']
        ];

        for (const prod of initialProducts) {
            insertProduct.run(prod[0], prod[1], prod[2], prod[3]);
        }
        console.log(`Seeded ${initialProducts.length} initial products.`);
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
