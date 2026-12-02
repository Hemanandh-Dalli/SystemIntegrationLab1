const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.ERP_DB_PATH = ':memory:';
const erp = require('../erp-server');
const app = require('../server');
const fileTransfer = require('../services/fileTransfer');
const Product = require('../models/Product');

let erpServer;
let server;
let baseUrl;

test.before(async () => {
    await new Promise(resolve => {
        erpServer = erp.listen(0, '127.0.0.1', resolve);
    });
    process.env.ERP_URL = `http://127.0.0.1:${erpServer.address().port}`;
    await new Promise((resolve) => {
        server = app.listen(0, () => {
            const port = server.address().port;
            baseUrl = `http://localhost:${port}`;
            console.log(`Lab 2 Integration Test server running at ${baseUrl}`);
            resolve();
        });
    });
});

test.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => erpServer.close(resolve));
});

test('Lab 2: Transferring Product Information from ERP to Web Shop Test Suite', async (t) => {

    let adminToken = '';
    const runId = Date.now();

    // Step 0: Login as Admin to get auth token
    await t.test('0. Authenticate as Admin for integration sync endpoints', async () => {
        const res = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'admin@webshop.com', password: 'admin123' })
        });
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        adminToken = data.token;
        assert.ok(adminToken);
    });

    // 1. CSV Parsing & Price Sanitization Unit Tests
    await t.test('1. CSV Parser properly parses headers and extracts currency & numeric prices', () => {
        const sampleCsv = `productID,name,description,price,stock\nTEST-01,"Road Bike, Pro","Carbon frame, 11-speed",1499.50 EUR,12`;
        const records = fileTransfer.parseCsv(sampleCsv);
        assert.strictEqual(records.length, 1);
        assert.strictEqual(records[0].productid, 'TEST-01');
        assert.strictEqual(records[0].name, 'Road Bike, Pro');
        assert.strictEqual(records[0].description, 'Carbon frame, 11-speed');

        const { price, currency } = fileTransfer.sanitizePriceAndCurrency(records[0].price);
        assert.strictEqual(price, 1499.50);
        assert.strictEqual(currency, 'EUR');
    });

    // 2. Importing new products from ERP
    const testSku = `DXTR_${runId}`;
    await t.test('2. Import initial ERP products into Web Shop', () => {
        const testCsv = `productID,name,description,price,stock\n${testSku},Super MTB,High-end full suspension MTB,2500.00 EUR,10`;
        const records = fileTransfer.parseCsv(testCsv);
        const importRes = fileTransfer.importRecords(records, 'unit_test_initial.csv', 'unit_test');

        assert.strictEqual(importRes.status, 'SUCCESS');
        assert.strictEqual(importRes.inserted_count, 1);

        const savedProduct = Product.findByErpId(testSku);
        assert.ok(savedProduct);
        assert.strictEqual(savedProduct.name, 'Super MTB');
        assert.strictEqual(savedProduct.price, 2500.00);
        assert.strictEqual(savedProduct.stock, 10);
    });

    // 3. Updating existing product (Price update & Stock update)
    await t.test('3. Reflect ERP changes: Price update and stock depletion (Stock = 0)', () => {
        const updateCsv = `productID,name,description,price,stock\n${testSku},Super MTB,High-end full suspension MTB,2350.00 EUR,0`;
        const records = fileTransfer.parseCsv(updateCsv);
        const importRes = fileTransfer.importRecords(records, 'unit_test_update.csv', 'unit_test');

        assert.strictEqual(importRes.status, 'SUCCESS');
        assert.strictEqual(importRes.updated_count, 1);

        const updated = Product.findByErpId(testSku);
        assert.strictEqual(updated.price, 2350.00);
        assert.strictEqual(updated.stock, 0); // Confirms out of stock reflection
    });

    // 4. Error Handling: Missing fields and invalid formats
    const goodSku = `GOOD_${runId}`;
    await t.test('4. Robust Error Handling: Invalid rows are caught, flagged, and do not crash pipeline', () => {
        const corruptCsv = `productID,name,description,price,stock\n,Missing SKU,Desc,10,5\nBAD01,Bad Price Item,Desc,NON_NUMERIC,5\nNEG01,Negative Stock,Desc,45.00,-8\n${goodSku},Valid Item,Desc,99.00 EUR,14`;
        const records = fileTransfer.parseCsv(corruptCsv);
        const importRes = fileTransfer.importRecords(records, 'unit_test_corrupt.csv', 'unit_test');

        assert.strictEqual(importRes.status, 'PARTIAL');
        assert.strictEqual(importRes.inserted_count, 1); // Only goodSku succeeded
        assert.strictEqual(importRes.error_count, 3);
        assert.strictEqual(importRes.errors.length, 3);

        const goodItem = Product.findByErpId(goodSku);
        assert.ok(goodItem);
        assert.strictEqual(goodItem.price, 99.00);
    });

    // 5. Fatal File Error Handling: Unparseable binary/corrupt file quarantined to errors directory
    await t.test('5. Quarantining fatally corrupt files to transfers/errors/ with error report', () => {
        const corruptFilename = `TEST_FATAL_${Date.now()}.json`;
        const incomingPath = path.join(fileTransfer.INCOMING_DIR, corruptFilename);
        fs.writeFileSync(incomingPath, '<<< INVALID XML OR CORRUPT BINARY DATA >>>', 'utf-8');

        const processRes = fileTransfer.processIncomingTransfers();
        assert.ok(processRes.processedCount >= 1);

        const foundResult = processRes.results.find(r => r.filename === corruptFilename);
        assert.ok(foundResult);
        assert.strictEqual(foundResult.status, 'FAILED');

        // Verify incoming file is gone (moved)
        assert.strictEqual(fs.existsSync(incomingPath), false);
    });

    // 6. Automated Directory Ingestion: incoming/ -> archive/
    const autoSku = `AUTO_${runId}`;
    await t.test('6. Automated hot-folder ingestion: File moves from incoming/ to archive/ on success', () => {
        const batchFilename = `ERP_PRODUCTS_TEST_${Date.now()}.csv`;
        const incomingPath = path.join(fileTransfer.INCOMING_DIR, batchFilename);
        fs.writeFileSync(incomingPath, `productID,name,description,price,stock\n${autoSku},Auto Ingest Item,Hot-folder test,59.99 EUR,30\n`, 'utf-8');

        const processRes = fileTransfer.processIncomingTransfers();
        assert.ok(processRes.processedCount >= 1);

        const result = processRes.results.find(r => r.filename === batchFilename);
        assert.ok(result);
        assert.strictEqual(result.status, 'SUCCESS');
        assert.strictEqual(result.inserted_count, 1);

        // Verify file no longer in incoming/
        assert.strictEqual(fs.existsSync(incomingPath), false);

        // Verify product in database
        const prod = Product.findByErpId(autoSku);
        assert.ok(prod);
        assert.strictEqual(prod.stock, 30);
    });

    // 7. REST API: GET /sync/status
    await t.test('7. REST API: GET /sync/status returns directory counts and folder metadata', async () => {
        const res = await fetch(`${baseUrl}/sync/status`);
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.ok(data.directories);
        assert.ok(typeof data.incomingCount === 'number');
        assert.ok(typeof data.archiveCount === 'number');
    });

    // 8. REST API: GET /sync/history returns audit logs
    await t.test('8. REST API: GET /sync/history returns persistent ImportLogs records', async () => {
        const res = await fetch(`${baseUrl}/sync/history`);
        assert.strictEqual(res.status, 200);
        const history = await res.json();
        assert.ok(Array.isArray(history));
        assert.ok(history.length >= 1);
        assert.ok(history[0].log_id);
        assert.ok(history[0].status);
    });

    // 9. REST API: POST /sync/simulate-erp-export creates valid file with naming convention
    await t.test('9. REST API: POST /sync/simulate-erp-export generates ERP_PRODUCTS_YYYYMMDD_HHMMSS.csv', async () => {
        const res = await fetch(`${baseUrl}/sync/simulate-erp-export`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ datasetType: 'initial' })
        });
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.ok(data.file.filename.startsWith('ERP_PRODUCTS_'));
        assert.ok(data.file.filename.endsWith('.csv'));
        assert.ok(fs.existsSync(data.file.destination));
    });

    // 10. REST API: POST /sync/process-incoming processes pending files via API
    await t.test('10. REST API: POST /sync/process-incoming triggers batch import on demand', async () => {
        const res = await fetch(`${baseUrl}/sync/process-incoming`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.ok(data.result);
        assert.ok(data.result.processedCount >= 1);
    });

    // 11. REST API: Multipart Form File Upload POST /sync/upload
    const uploadSku = `UPLOAD_${runId}`;
    await t.test('11. REST API: Direct file upload via POST /sync/upload (Admin only)', async () => {
        const boundary = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
        const fileContent = `productID,name,description,price,stock\n${uploadSku},Uploaded Gadget,Test Upload,45.00 EUR,20`;
        const body = [
            `--${boundary}`,
            'Content-Disposition: form-data; name="file"; filename="direct_upload_test.csv"',
            'Content-Type: text/csv',
            '',
            fileContent,
            `--${boundary}--`
        ].join('\r\n');

        const res = await fetch(`${baseUrl}/sync/upload`, {
            method: 'POST',
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Authorization': `Bearer ${adminToken}`
            },
            body: body
        });

        assert.strictEqual(res.status, 200);
        const data = await res.json();
        assert.strictEqual(data.result.status, 'SUCCESS');
        assert.strictEqual(data.result.inserted_count, 1);

        const prod = Product.findByErpId(uploadSku);
        assert.ok(prod);
        assert.strictEqual(prod.stock, 20);
    });

    // 12. Stock availability check in Orders
    await t.test('12. Order Processing: Rejects checkout if requested quantity exceeds ERP stock', async () => {
        const prod = Product.findByErpId(autoSku);
        assert.ok(prod);

        const orderRes = await fetch(`${baseUrl}/orders`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({
                items: [{ product_id: prod.product_id, quantity: 999 }]
            })
        });

        assert.strictEqual(orderRes.status, 400);
        const errData = await orderRes.json();
        assert.ok(errData.details && errData.details.includes('Insufficient stock'));
    });
});
