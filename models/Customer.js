const db = require('../database/db');
const bcrypt = require('bcryptjs');

const Customer = {
    findById(id) {
        const stmt = db.prepare(`
            SELECT customer_id, name, email, address, role, created_at
            FROM Customers
            WHERE customer_id = ?
        `);
        return stmt.get(Number(id));
    },

    findByEmail(email) {
        const stmt = db.prepare('SELECT * FROM Customers WHERE LOWER(email) = LOWER(?)');
        return stmt.get(email);
    },

    create({ name, email, password, address = '', role = 'customer' }) {
        const existing = this.findByEmail(email);
        if (existing) {
            throw new Error('A customer with this email already exists.');
        }

        const salt = bcrypt.genSaltSync(10);
        const hashedPassword = bcrypt.hashSync(password, salt);

        const stmt = db.prepare(`
            INSERT INTO Customers (name, email, password, address, role)
            VALUES (?, ?, ?, ?, ?)
        `);
        const result = stmt.run(name, email.toLowerCase().trim(), hashedPassword, address, role);
        return this.findById(Number(result.lastInsertRowid));
    },

    update(id, { name, address, password }) {
        const customer = this.findById(id);
        if (!customer) return null;

        const updatedName = name !== undefined && name.trim() !== '' ? name.trim() : customer.name;
        const updatedAddress = address !== undefined ? address.trim() : customer.address;

        if (password && password.trim() !== '') {
            const salt = bcrypt.genSaltSync(10);
            const hashedPassword = bcrypt.hashSync(password, salt);
            const stmt = db.prepare(`
                UPDATE Customers
                SET name = ?, address = ?, password = ?
                WHERE customer_id = ?
            `);
            stmt.run(updatedName, updatedAddress, hashedPassword, Number(id));
        } else {
            const stmt = db.prepare(`
                UPDATE Customers
                SET name = ?, address = ?
                WHERE customer_id = ?
            `);
            stmt.run(updatedName, updatedAddress, Number(id));
        }

        return this.findById(id);
    },

    verifyPassword(plainPassword, hashedPassword) {
        return bcrypt.compareSync(plainPassword, hashedPassword);
    }
};

module.exports = Customer;
