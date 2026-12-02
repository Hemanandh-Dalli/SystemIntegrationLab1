const express = require('express');
const router = express.Router();
const Product = require('../models/Product');
const { requireAdmin } = require('../middleware/auth');

// GET /products - List all products
function listProducts(req, res) {
    try {
        const products = Product.findAll();
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: 'Failed to retrieve products', details: error.message });
    }
}

// GET /products/:id - Get a single product by ID
function getProduct(req, res) {
    try {
        const product = Product.findById(req.params.id);
        if (!product) {
            return res.status(404).json({ error: `Product with ID ${req.params.id} not found.` });
        }
        res.json(product);
    } catch (error) {
        res.status(500).json({ error: 'Failed to retrieve product', details: error.message });
    }
}

router.get('/', listProducts);
router.get('/:id', getProduct);

// POST /products - Add a new product (Admin only)
router.post('/', requireAdmin, (req, res) => {
    try {
        const { erp_product_id, name, description, price, stock, currency, category } = req.body;
        if (stock !== undefined && (!/^[0-9]+$/.test(String(stock)) || !Number.isSafeInteger(Number(stock)))) {
            return res.status(400).json({ error: 'Stock must be a non-negative whole number.' });
        }

        if (!name || name.trim() === '') {
            return res.status(400).json({ error: 'Product name is required.' });
        }

        if (price === undefined || isNaN(Number(price)) || Number(price) <= 0) {
            return res.status(400).json({ error: 'Valid positive price is required.' });
        }

        const newProduct = Product.create({
            erp_product_id: erp_product_id || null,
            name: name.trim(),
            description: description || '',
            price: Number(price),
            stock: stock !== undefined ? parseInt(stock, 10) : 50,
            currency: currency || 'EUR',
            category: category || 'General'
        });

        res.status(201).json({
            message: 'Product created successfully',
            product: newProduct
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to create product', details: error.message });
    }
});

// PUT /products/:id - Update product (Admin only)
router.put('/:id', requireAdmin, (req, res) => {
    try {
        const existing = Product.findById(req.params.id);
        if (!existing) {
            return res.status(404).json({ error: `Product with ID ${req.params.id} not found.` });
        }

        const { erp_product_id, name, description, price, stock, currency, category } = req.body;
        if (stock !== undefined && (!/^[0-9]+$/.test(String(stock)) || !Number.isSafeInteger(Number(stock)))) {
            return res.status(400).json({ error: 'Stock must be a non-negative whole number.' });
        }
        const updated = Product.update(req.params.id, { erp_product_id, name, description, price, stock, currency, category });

        res.json({
            message: 'Product updated successfully',
            product: updated
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update product', details: error.message });
    }
});

// DELETE /products/:id - Delete product (Admin only)
router.delete('/:id', requireAdmin, (req, res) => {
    try {
        const existing = Product.findById(req.params.id);
        if (!existing) {
            return res.status(404).json({ error: `Product with ID ${req.params.id} not found.` });
        }

        const deleted = Product.delete(req.params.id);
        if (deleted) {
            res.json({ message: `Product with ID ${req.params.id} deleted successfully.` });
        } else {
            res.status(400).json({ error: 'Unable to delete product.' });
        }
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete product', details: error.message });
    }
});

module.exports = router;
module.exports.listProducts = listProducts;
module.exports.getProduct = getProduct;
