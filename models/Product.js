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

    findByErpId(erpId) {
        if (!erpId) return null;
        const stmt = db.prepare('SELECT * FROM Products WHERE erp_product_id = ?');
        return stmt.get(String(erpId).trim());
    },

    findByName(name) {
        if (!name) return null;
        const stmt = db.prepare('SELECT * FROM Products WHERE LOWER(name) = LOWER(?)');
        return stmt.get(String(name).trim());
    },

    create({ erp_product_id = null, name, description, price, stock = 50, currency = 'EUR', category = 'General' }) {
        const stmt = db.prepare(`
            INSERT INTO Products (erp_product_id, name, description, price, stock, currency, category)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        const result = stmt.run(
            erp_product_id ? String(erp_product_id).trim() : null,
            name,
            description || '',
            Number(price),
            parseInt(stock, 10) || 0,
            currency || 'EUR',
            category || 'General'
        );
        return this.findById(Number(result.lastInsertRowid));
    },

    update(id, { erp_product_id, name, description, price, stock, currency, category }) {
        const current = this.findById(id);
        if (!current) return null;

        const updatedErpId = erp_product_id !== undefined ? erp_product_id : current.erp_product_id;
        const updatedName = name !== undefined ? name : current.name;
        const updatedDesc = description !== undefined ? description : current.description;
        const updatedPrice = price !== undefined ? Number(price) : current.price;
        const updatedStock = stock !== undefined ? parseInt(stock, 10) : current.stock;
        const updatedCurrency = currency !== undefined ? currency : current.currency;
        const updatedCategory = category !== undefined ? category : current.category;

        const stmt = db.prepare(`
            UPDATE Products
            SET erp_product_id = ?, name = ?, description = ?, price = ?, stock = ?, currency = ?, category = ?
            WHERE product_id = ?
        `);
        stmt.run(updatedErpId, updatedName, updatedDesc, updatedPrice, updatedStock, updatedCurrency, updatedCategory, Number(id));
        return this.findById(id);
    },

    upsertFromErp({ erp_product_id, name, description, price, stock, currency = 'EUR', category = 'General' }) {
        let existing = null;
        if (erp_product_id) {
            existing = this.findByErpId(erp_product_id);
        } else if (name) {
            existing = this.findByName(name);
        }

        const now = new Date().toISOString();

        if (existing) {
            const updatedName = name !== undefined && name !== null ? name : existing.name;
            const updatedDesc = description !== undefined && description !== null ? description : existing.description;
            const updatedPrice = price !== undefined && price !== null ? Number(price) : existing.price;
            const updatedStock = stock !== undefined && stock !== null ? parseInt(stock, 10) : existing.stock;
            const updatedCurrency = currency || existing.currency || 'EUR';
            const updatedCategory = category || existing.category || 'General';
            const updatedErpId = erp_product_id || existing.erp_product_id;

            const stmt = db.prepare(`
                UPDATE Products
                SET erp_product_id = ?, name = ?, description = ?, price = ?, stock = ?, currency = ?, category = ?, last_synced_at = ?
                WHERE product_id = ?
            `);
            stmt.run(updatedErpId, updatedName, updatedDesc, updatedPrice, updatedStock, updatedCurrency, updatedCategory, now, existing.product_id);

            return {
                action: 'updated',
                product: this.findById(existing.product_id)
            };
        } else {
            const stmt = db.prepare(`
                INSERT INTO Products (erp_product_id, name, description, price, stock, currency, category, last_synced_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            const res = stmt.run(
                erp_product_id ? String(erp_product_id).trim() : null,
                name,
                description || '',
                Number(price),
                stock !== undefined && stock !== null ? parseInt(stock, 10) : 0,
                currency || 'EUR',
                category || 'General',
                now
            );
            return {
                action: 'inserted',
                product: this.findById(Number(res.lastInsertRowid))
            };
        }
    },

    updateStock(id, newStock) {
        const stmt = db.prepare('UPDATE Products SET stock = ? WHERE product_id = ?');
        stmt.run(parseInt(newStock, 10), Number(id));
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
