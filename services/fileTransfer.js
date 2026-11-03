const fs = require('fs');
const path = require('path');
const db = require('../database/db');
const Product = require('../models/Product');

// Standardized transfer directories
const TRANSFERS_DIR = path.join(__dirname, '..', 'transfers');
const INCOMING_DIR = path.join(TRANSFERS_DIR, 'incoming');
const PROCESSING_DIR = path.join(TRANSFERS_DIR, 'processing');
const ARCHIVE_DIR = path.join(TRANSFERS_DIR, 'archive');
const ERRORS_DIR = path.join(TRANSFERS_DIR, 'errors');
const SAMPLES_DIR = path.join(TRANSFERS_DIR, 'samples');

// Ensure directories exist
[TRANSFERS_DIR, INCOMING_DIR, PROCESSING_DIR, ARCHIVE_DIR, ERRORS_DIR, SAMPLES_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

/**
 * Robust CSV Line Parser that respects quoted fields containing commas and escaped quotes.
 */
function parseCsvLine(line) {
    const result = [];
    let cur = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
            if (inQuotes && line[i + 1] === '"') {
                cur += '"';
                i++; // Skip escaped quote
            } else {
                inQuotes = !inQuotes;
            }
        } else if (char === ',' && !inQuotes) {
            result.push(cur.trim());
            cur = '';
        } else {
            cur += char;
        }
    }
    result.push(cur.trim());
    return result;
}

/**
 * Parse CSV Content into normalized records
 */
function parseCsv(content) {
    const lines = content
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l.length > 0);

    if (lines.length === 0) {
        throw new Error('CSV file is empty');
    }

    const rawHeaders = parseCsvLine(lines[0]).map(h => h.replace(/^["']|["']$/g, '').trim().toLowerCase());
    const records = [];

    for (let i = 1; i < lines.length; i++) {
        const values = parseCsvLine(lines[i]);
        const record = {};
        rawHeaders.forEach((header, index) => {
            let val = values[index] !== undefined ? values[index] : '';
            // Strip surrounding quotes
            val = val.replace(/^["']|["']$/g, '').trim();
            record[header] = val;
        });
        record._rawLine = i + 1;
        records.push(record);
    }

    return records;
}

/**
 * Parse JSON Content into records
 */
function parseJson(content) {
    let parsed;
    try {
        parsed = JSON.parse(content);
    } catch (e) {
        throw new Error(`Invalid JSON syntax: ${e.message}`);
    }

    if (Array.isArray(parsed)) {
        return parsed.map((item, idx) => ({ ...item, _rawLine: idx + 1 }));
    } else if (parsed && Array.isArray(parsed.products)) {
        return parsed.products.map((item, idx) => ({ ...item, _rawLine: idx + 1 }));
    } else {
        throw new Error('JSON structure must be an array of products or an object with a "products" array.');
    }
}

/**
 * Sanitize Price & Currency string (e.g. "1200.00 EUR", "€1200.00", "1200.00")
 */
function sanitizePriceAndCurrency(rawPrice, rawCurrency) {
    if (rawPrice === undefined || rawPrice === null || String(rawPrice).trim() === '') {
        return { price: NaN, currency: 'EUR' };
    }

    let str = String(rawPrice).trim();
    let detectedCurrency = rawCurrency ? String(rawCurrency).trim().toUpperCase() : 'EUR';

    if (str.includes('EUR') || str.includes('€')) detectedCurrency = 'EUR';
    else if (str.includes('USD') || str.includes('$')) detectedCurrency = 'USD';
    else if (str.includes('GBP') || str.includes('£')) detectedCurrency = 'GBP';

    // Remove currency symbols/words and whitespace
    let numericStr = str.replace(/[^\d.,-]/g, '');

    // Handle comma as decimal separator if e.g. "1200,50"
    if (numericStr.includes(',') && !numericStr.includes('.')) {
        numericStr = numericStr.replace(',', '.');
    } else if (numericStr.includes(',') && numericStr.includes('.')) {
        // e.g. "1,200.50"
        numericStr = numericStr.replace(/,/g, '');
    }

    const price = parseFloat(numericStr);
    return { price, currency: detectedCurrency };
}

/**
 * Normalize and validate individual record
 */
function normalizeAndValidateRecord(rawRecord, rowIndex) {
    // Key mappings
    const keys = Object.keys(rawRecord).reduce((acc, k) => {
        acc[k.toLowerCase()] = rawRecord[k];
        return acc;
    }, {});

    const erp_product_id = keys.productid || keys.product_id || keys.sku || keys.id || null;
    const name = keys.name || keys.product_name || keys.title || null;
    const description = keys.description || keys.desc || '';
    const category = keys.category || 'General';

    const rawPrice = keys.price !== undefined ? keys.price : keys.unit_price;
    const rawCurrency = keys.currency || keys.currency_code || 'EUR';
    const { price, currency } = sanitizePriceAndCurrency(rawPrice, rawCurrency);

    let stock = 0;
    const rawStock = keys.stock !== undefined ? keys.stock : keys.quantity !== undefined ? keys.quantity : keys.qty;
    if (rawStock !== undefined && rawStock !== null && String(rawStock).trim() !== '') {
        const parsedStock = parseInt(String(rawStock).trim(), 10);
        stock = isNaN(parsedStock) ? -1 : parsedStock;
    }

    // Validation checks
    if (!erp_product_id || String(erp_product_id).trim() === '') {
        return {
            valid: false,
            error: `Row ${rowIndex}: Missing mandatory product ID (SKU).`
        };
    }

    if (!name || String(name).trim() === '') {
        return {
            valid: false,
            error: `Row ${rowIndex} (${erp_product_id}): Missing product name.`
        };
    }

    if (isNaN(price) || price < 0) {
        return {
            valid: false,
            error: `Row ${rowIndex} (${erp_product_id}): Invalid price "${rawPrice}". Must be a non-negative number.`
        };
    }

    if (stock < 0) {
        return {
            valid: false,
            error: `Row ${rowIndex} (${erp_product_id}): Stock quantity cannot be negative (got "${rawStock}").`
        };
    }

    return {
        valid: true,
        record: {
            erp_product_id: erp_product_id ? String(erp_product_id).trim() : null,
            name: name ? String(name).trim() : String(erp_product_id).trim(),
            description: String(description || '').trim(),
            price,
            stock,
            currency,
            category
        }
    };
}

/**
 * Import normalized records into database and log execution
 */
function importRecords(records, filename = 'manual_import', source = 'manual_upload') {
    let insertedCount = 0;
    let updatedCount = 0;
    let errorCount = 0;
    const errors = [];
    const processedProducts = [];

    db.exec('BEGIN TRANSACTION;');
    try {
        records.forEach((raw, idx) => {
            const rowIndex = raw._rawLine || idx + 1;
            const validation = normalizeAndValidateRecord(raw, rowIndex);

            if (!validation.valid) {
                errorCount++;
                errors.push({ row: rowIndex, error: validation.error });
                return;
            }

            try {
                const res = Product.upsertFromErp(validation.record);
                if (res.action === 'inserted') {
                    insertedCount++;
                } else {
                    updatedCount++;
                }
                processedProducts.push({
                    action: res.action,
                    product_id: res.product.product_id,
                    erp_product_id: res.product.erp_product_id,
                    name: res.product.name,
                    price: res.product.price,
                    stock: res.product.stock
                });
            } catch (err) {
                errorCount++;
                errors.push({ row: rowIndex, error: `Database error on row ${rowIndex}: ${err.message}` });
            }
        });

        db.exec('COMMIT;');
    } catch (fatalErr) {
        try { db.exec('ROLLBACK;'); } catch (_) {}
        throw fatalErr;
    }

    // Determine final status
    let status = 'SUCCESS';
    if (errorCount > 0 && (insertedCount > 0 || updatedCount > 0)) {
        status = 'PARTIAL';
    } else if (errorCount > 0 && insertedCount === 0 && updatedCount === 0) {
        status = 'FAILED';
    }

    // Record into ImportLogs
    const logStmt = db.prepare(`
        INSERT INTO ImportLogs (filename, source, status, total_records, inserted_count, updated_count, error_count, error_details)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const logRes = logStmt.run(
        filename,
        source,
        status,
        records.length,
        insertedCount,
        updatedCount,
        errorCount,
        errors.length > 0 ? JSON.stringify(errors) : null
    );

    return {
        log_id: Number(logRes.lastInsertRowid),
        filename,
        source,
        status,
        total_records: records.length,
        inserted_count: insertedCount,
        updated_count: updatedCount,
        error_count: errorCount,
        errors,
        processed_products: processedProducts,
        timestamp: new Date().toISOString()
    };
}

/**
 * Process a single file from disk
 */
function processFile(filePath, originalFilename = null, source = 'file_transfer') {
    const filename = originalFilename || path.basename(filePath);
    const ext = path.extname(filename).toLowerCase();
    const content = fs.readFileSync(filePath, 'utf-8');

    let rawRecords;
    if (ext === '.json') {
        rawRecords = parseJson(content);
    } else if (ext === '.csv' || ext === '.txt') {
        rawRecords = parseCsv(content);
    } else {
        // Try parsing as JSON first, fallback to CSV
        try {
            rawRecords = parseJson(content);
        } catch (_) {
            rawRecords = parseCsv(content);
        }
    }

    return importRecords(rawRecords, filename, source);
}

/**
 * Process all files in incoming hot-folder
 */
function processIncomingTransfers() {
    const files = fs.readdirSync(INCOMING_DIR).filter(f => !f.startsWith('.'));
    const results = [];

    if (files.length === 0) {
        return {
            processedCount: 0,
            results: []
        };
    }

    files.forEach(file => {
        const incomingFilePath = path.join(INCOMING_DIR, file);
        const processingFilePath = path.join(PROCESSING_DIR, file);

        try {
            // Atomic move to processing
            fs.renameSync(incomingFilePath, processingFilePath);

            // Execute import
            const importResult = processFile(processingFilePath, file, 'scheduled_folder_transfer');
            results.push(importResult);

            // Move to archive
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const archiveFilename = `${timestamp}_${file}`;
            fs.renameSync(processingFilePath, path.join(ARCHIVE_DIR, archiveFilename));
        } catch (err) {
            console.error(`Failed processing transfer file "${file}":`, err.message);

            // Move to errors directory and write error diagnostic report
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const errorFilename = `${timestamp}_${file}`;
            const targetErrorPath = path.join(ERRORS_DIR, errorFilename);

            if (fs.existsSync(processingFilePath)) {
                fs.renameSync(processingFilePath, targetErrorPath);
            } else if (fs.existsSync(incomingFilePath)) {
                fs.renameSync(incomingFilePath, targetErrorPath);
            }

            fs.writeFileSync(`${targetErrorPath}.error.json`, JSON.stringify({
                filename: file,
                failedAt: new Date().toISOString(),
                error: err.message,
                stack: err.stack
            }, null, 2));

            // Log failed status in database
            const logStmt = db.prepare(`
                INSERT INTO ImportLogs (filename, source, status, total_records, inserted_count, updated_count, error_count, error_details)
                VALUES (?, ?, 'FAILED', 0, 0, 0, 1, ?)
            `);
            const logRes = logStmt.run(file, 'scheduled_folder_transfer', JSON.stringify([{ error: err.message }]));

            results.push({
                log_id: Number(logRes.lastInsertRowid),
                filename: file,
                status: 'FAILED',
                error: err.message,
                timestamp: new Date().toISOString()
            });
        }
    });

    return {
        processedCount: files.length,
        results
    };
}

/**
 * Generate a simulated ERP Export file according to enterprise naming conventions:
 * ERP_PRODUCTS_<YYYYMMDD>_<HHMMSS>.csv
 */
function generateErpExportFile(datasetType = 'initial', targetDir = INCOMING_DIR) {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const filename = `ERP_PRODUCTS_${ymd}_${hms}.csv`;

    let sampleFile;
    if (datasetType === 'update') {
        sampleFile = path.join(SAMPLES_DIR, 'erp_products_update.csv');
    } else if (datasetType === 'corrupt') {
        sampleFile = path.join(SAMPLES_DIR, 'erp_products_corrupt.csv');
    } else {
        sampleFile = path.join(SAMPLES_DIR, 'erp_products_initial.csv');
    }

    let content;
    if (fs.existsSync(sampleFile)) {
        content = fs.readFileSync(sampleFile, 'utf-8');
    } else {
        content = "productID,name,description,price,stock\nDXTR1000,MTB,Mountain Bike,1200.00 EUR,25\n";
    }

    const destination = path.join(targetDir, filename);
    fs.writeFileSync(destination, content, 'utf-8');

    return {
        filename,
        destination,
        datasetType,
        size: content.length,
        createdAt: now.toISOString()
    };
}

/**
 * Retrieve Import Logs History
 */
function getTransferHistory(limit = 50) {
    const stmt = db.prepare('SELECT * FROM ImportLogs ORDER BY log_id DESC LIMIT ?');
    return stmt.all(limit).map(row => {
        let errorDetails = null;
        try {
            errorDetails = row.error_details ? JSON.parse(row.error_details) : null;
        } catch (_) {
            errorDetails = row.error_details;
        }
        return {
            ...row,
            error_details: errorDetails
        };
    });
}

/**
 * Get folder summary
 */
function getTransferFolderStatus() {
    const incomingFiles = fs.readdirSync(INCOMING_DIR).filter(f => !f.startsWith('.'));
    const archiveFiles = fs.readdirSync(ARCHIVE_DIR).filter(f => !f.startsWith('.'));
    const errorFiles = fs.readdirSync(ERRORS_DIR).filter(f => !f.startsWith('.'));

    return {
        incomingCount: incomingFiles.length,
        incomingFiles,
        archiveCount: archiveFiles.length,
        errorsCount: errorFiles.length,
        directories: {
            incoming: INCOMING_DIR,
            archive: ARCHIVE_DIR,
            errors: ERRORS_DIR
        }
    };
}

module.exports = {
    TRANSFERS_DIR,
    INCOMING_DIR,
    PROCESSING_DIR,
    ARCHIVE_DIR,
    ERRORS_DIR,
    SAMPLES_DIR,
    parseCsv,
    parseJson,
    sanitizePriceAndCurrency,
    normalizeAndValidateRecord,
    importRecords,
    processFile,
    processIncomingTransfers,
    generateErpExportFile,
    getTransferHistory,
    getTransferFolderStatus
};
