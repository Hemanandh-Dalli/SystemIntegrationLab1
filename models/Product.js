const db = require('../database/db');

const Product = {
    findAll() {
        const stmt = db.prepare('SELECT * FROM Products ORDER BY product_id DESC');
        return stmt.all();
    },

    findById(id) {
        const stmt = db.prepare('SELECT * FROM Products WHERE product_id = ?');
        return stmt.get(Number(id));
    },

    create({ name, description, price, category = 'General' }) {
        const stmt = db.prepare(`
            INSERT INTO Products (name, description, price, category)
            VALUES (?, ?, ?, ?)
        `);
        const result = stmt.run(name, description || '', Number(price), category);
        return this.findById(Number(result.lastInsertRowid));
    },

    update(id, { name, description, price, category }) {
        const current = this.findById(id);
        if (!current) return null;

        const updatedName = name !== undefined ? name : current.name;
        const updatedDesc = description !== undefined ? description : current.description;
        const updatedPrice = price !== undefined ? Number(price) : current.price;
        const updatedCategory = category !== undefined ? category : current.category;

        const stmt = db.prepare(`
            UPDATE Products
            SET name = ?, description = ?, price = ?, category = ?
            WHERE product_id = ?
        `);
        stmt.run(updatedName, updatedDesc, updatedPrice, updatedCategory, Number(id));
        return this.findById(id);
    },

    delete(id) {
        const product = this.findById(id);
        if (!product) return false;

        const stmt = db.prepare('DELETE FROM Products WHERE product_id = ?');
        stmt.run(Number(id));
        return true;
    }
};

module.exports = Product;
