#!/usr/bin/env node

/**
 * CLI Tool for Lab 2: ERP Product Information File Transfer
 * 
 * Usage:
 *   node scripts/erp-file-transfer-cli.js export [--type initial|update|corrupt]
 *   node scripts/erp-file-transfer-cli.js import
 *   node scripts/erp-file-transfer-cli.js status
 *   node scripts/erp-file-transfer-cli.js history
 *   node scripts/erp-file-transfer-cli.js fetch-live [--url http://localhost:4004]
 */

const fs = require('fs');
const path = require('path');
const fileTransfer = require('../services/fileTransfer');
const Product = require('../models/Product');

const args = process.argv.slice(2);
const command = args[0] || 'status';

function printHeader() {
    console.log('===========================================================');
    console.log('   🔄 ERP -> WebShop File Transfer Integration CLI (Lab 2)');
    console.log('===========================================================');
}

async function run() {
    printHeader();

    switch (command.toLowerCase()) {
        case 'export': {
            const typeArgIdx = args.indexOf('--type');
            const type = typeArgIdx !== -1 && args[typeArgIdx + 1] ? args[typeArgIdx + 1] : 'initial';
            console.log(`Generating simulated ERP Export (Dataset: "${type}")...`);
            const result = fileTransfer.generateErpExportFile(type);
            console.log(`✅ Success! Created: ${result.filename}`);
            console.log(`   Location: ${result.destination}`);
            console.log(`   File size: ${result.size} bytes`);
            console.log(`\nRun "node scripts/erp-file-transfer-cli.js import" to process this file into the Web Shop.`);
            break;
        }

        case 'import': {
            console.log('Scanning "transfers/incoming/" for product files to import...');
            const result = fileTransfer.processIncomingTransfers();
            if (result.processedCount === 0) {
                console.log('ℹ️  No incoming transfer files found in transfers/incoming/.');
                console.log('   Run "node scripts/erp-file-transfer-cli.js export" first to create one.');
            } else {
                console.log(`✅ Processed ${result.processedCount} file(s):`);
                result.results.forEach((r, idx) => {
                    console.log(`\n--- [${idx + 1}] File: ${r.filename} (Status: ${r.status}) ---`);
                    console.log(`    Total Records:  ${r.total_records || 0}`);
                    console.log(`    Inserted:       ${r.inserted_count || 0}`);
                    console.log(`    Updated:        ${r.updated_count || 0}`);
                    console.log(`    Errors:         ${r.error_count || (r.status === 'FAILED' ? 1 : 0)}`);
                    if (r.errors && r.errors.length > 0) {
                        console.log('    Error details:');
                        r.errors.forEach(e => console.log(`      • ${e.error || e}`));
                    }
                });
            }
            break;
        }

        case 'status': {
            const status = fileTransfer.getTransferFolderStatus();
            const products = Product.findAll();
            console.log('📂 Transfer Folders Status:');
            console.log(`   • Incoming files: ${status.incomingCount} ${status.incomingCount > 0 ? `(${status.incomingFiles.join(', ')})` : ''}`);
            console.log(`   • Archived files: ${status.archiveCount}`);
            console.log(`   • Errored files:  ${status.errorsCount}`);
            console.log(`\n🛍️  Web Shop Product Catalog:`);
            console.log(`   • Total products: ${products.length}`);
            const inStock = products.filter(p => p.stock > 0).length;
            const outOfStock = products.filter(p => p.stock <= 0).length;
            console.log(`   • In Stock:       ${inStock}`);
            console.log(`   • Out of Stock:   ${outOfStock}`);
            console.log(`\nLatest 3 Products:`);
            products.slice(0, 3).forEach(p => {
                console.log(`   - [SKU: ${p.erp_product_id || 'N/A'}] ${p.name} - €${Number(p.price).toFixed(2)} | Stock: ${p.stock} | Cat: ${p.category}`);
            });
            break;
        }

        case 'history': {
            console.log('📜 Transfer Audit History (Last 10):');
            const history = fileTransfer.getTransferHistory(10);
            if (history.length === 0) {
                console.log('   No import events logged yet.');
            } else {
                history.forEach(h => {
                    console.log(`   [ID ${h.log_id}] ${h.created_at} | File: ${h.filename} | Status: ${h.status} | Ins: ${h.inserted_count} | Upd: ${h.updated_count} | Err: ${h.error_count}`);
                });
            }
            break;
        }

        case 'fetch-live': {
            const urlArgIdx = args.indexOf('--url');
            const baseUrl = urlArgIdx !== -1 && args[urlArgIdx + 1] ? args[urlArgIdx + 1] : 'http://localhost:4004';
            const endpoint = `${baseUrl}/rest/api/getProducts`;
            console.log(`Connecting to live SAP CAP ERP at ${endpoint}...`);
            try {
                const response = await fetch(endpoint, {
                    headers: { 'Authorization': 'Basic ' + Buffer.from('service-user:service-user').toString('base64') }
                });
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status} ${response.statusText}`);
                }
                const csvData = await response.text();
                const now = new Date();
                const pad = n => String(n).padStart(2, '0');
                const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
                const hms = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
                const filename = `ERP_LIVE_PRODUCTS_${ymd}_${hms}.csv`;
                const dest = path.join(fileTransfer.INCOMING_DIR, filename);
                fs.writeFileSync(dest, csvData, 'utf-8');
                console.log(`✅ Live ERP products exported directly to incoming folder: ${filename}`);
                console.log(`   Run "node scripts/erp-file-transfer-cli.js import" to synchronize.`);
            } catch (err) {
                console.log(`❌ Live fetch failed: ${err.message}`);
                console.log(`   (Note: Ensure the SAP CAP Simple-ERP is running on ${baseUrl})`);
            }
            break;
        }

        default:
            console.log(`Unknown command: "${command}"`);
            console.log(`Available commands: export, import, status, history, fetch-live`);
            break;
    }
}

run().catch(err => {
    console.error('Fatal CLI Error:', err);
    process.exit(1);
});
