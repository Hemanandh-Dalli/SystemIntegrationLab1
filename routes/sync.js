const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const fileTransfer = require('../services/fileTransfer');
const { requireAdmin } = require('../middleware/auth');

// Multer upload config - stores temporarily in processing directory
const upload = multer({
    dest: fileTransfer.PROCESSING_DIR,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (['.csv', '.json', '.txt'].includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error(`Unsupported file type "${ext}". Only .csv, .json, and .txt files are allowed.`));
        }
    }
});

// GET /sync/status - Check status of transfer directories
router.get('/status', (req, res) => {
    try {
        const status = fileTransfer.getTransferFolderStatus();
        res.json(status);
    } catch (err) {
        res.status(500).json({ error: 'Failed to retrieve transfer folder status', details: err.message });
    }
});

// GET /sync/history - View past file import logs
router.get('/history', (req, res) => {
    try {
        const limit = parseInt(req.query.limit, 10) || 50;
        const history = fileTransfer.getTransferHistory(limit);
        res.json(history);
    } catch (err) {
        res.status(500).json({ error: 'Failed to retrieve transfer history', details: err.message });
    }
});

// POST /sync/upload - Upload and import ERP product file (CSV or JSON)
router.post('/upload', requireAdmin, upload.single('file'), (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded. Please provide a CSV or JSON file.' });
        }

        const uploadedFilePath = req.file.path;
        const originalFilename = req.file.originalname;

        const result = fileTransfer.processFile(uploadedFilePath, originalFilename, 'admin_upload');

        // Move to archive after successful processing
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const archiveName = `${timestamp}_${originalFilename}`;
        const archivePath = path.join(fileTransfer.ARCHIVE_DIR, archiveName);

        try {
            if (fs.existsSync(uploadedFilePath)) {
                fs.renameSync(uploadedFilePath, archivePath);
            }
        } catch (_) {}

        res.json({
            message: `File "${originalFilename}" processed successfully.`,
            result
        });
    } catch (err) {
        if (req.file && fs.existsSync(req.file.path)) {
            try { fs.unlinkSync(req.file.path); } catch (_) {}
        }
        res.status(400).json({
            error: 'File import failed',
            details: err.message
        });
    }
});

// POST /sync/process-incoming - Trigger processing of incoming transfer folder on-demand
router.post('/process-incoming', requireAdmin, (req, res) => {
    try {
        const result = fileTransfer.processIncomingTransfers();
        res.json({
            message: `Processed ${result.processedCount} incoming transfer file(s).`,
            result
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to process incoming transfers', details: err.message });
    }
});

// POST /sync/simulate-erp-export - Simulate the ERP system exporting product data to the transfer folder
router.post('/simulate-erp-export', requireAdmin, (req, res) => {
    try {
        const datasetType = req.body.datasetType || 'initial';
        const exportResult = fileTransfer.generateErpExportFile(datasetType);

        res.json({
            message: `Simulated ERP Export file "${exportResult.filename}" created in incoming transfer folder.`,
            file: exportResult
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to generate ERP export file', details: err.message });
    }
});

// GET /sync/sample/:type - Download sample ERP file
router.get('/sample/:type', (req, res) => {
    const type = req.params.type;
    let sampleFilename;

    if (type === 'update') {
        sampleFilename = 'erp_products_update.csv';
    } else if (type === 'corrupt') {
        sampleFilename = 'erp_products_corrupt.csv';
    } else if (type === 'json') {
        sampleFilename = 'erp_products.json';
    } else {
        sampleFilename = 'erp_products_initial.csv';
    }

    const samplePath = path.join(fileTransfer.SAMPLES_DIR, sampleFilename);
    if (!fs.existsSync(samplePath)) {
        return res.status(404).json({ error: 'Sample file not found' });
    }

    res.download(samplePath, sampleFilename);
});

module.exports = router;
