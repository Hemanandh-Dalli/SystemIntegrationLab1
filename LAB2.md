# Lab 2: Transferring Product Information from ERP to Web Shop

This document details the design, implementation, and evaluation of **Lab 2: File-Based Integration**, establishing automated product information transfer between the [SAP CAP Mini-ERP system](https://codeberg.org/ceedee666/systems-integration/src/branch/main/lab/mini-erp.md) and the [Web Shop](https://codeberg.org/ceedee666/systems-integration/src/branch/main/lab/simple-web-shop.md).

---

## 🏛️ Integration Architecture

```text
┌────────────────────────────────────────────────────────┐
│                   Mini-ERP System                      │
│            (SAP CAP / Fiori UI / REST API)             │
└───────────────────────────┬────────────────────────────┘
                            │
                            │ 1. Exports product catalog
                            │    (CSV / JSON format)
                            ▼
┌────────────────────────────────────────────────────────┐
│           File Exchange Directory Structure            │
│  transfers/incoming/ERP_PRODUCTS_YYYYMMDD_HHMMSS.csv   │
└───────────────────────────┬────────────────────────────┘
                            │
                            │ 2. Hot-folder polling / On-demand trigger / Upload
                            ▼
┌────────────────────────────────────────────────────────┐
│                 Web Shop Ingestion Service             │
│                (services/fileTransfer.js)              │
│                                                        │
│  ├─► Step A: Atomic move to "transfers/processing/"   │
│  ├─► Step B: Parse CSV / JSON & normalize headers      │
│  ├─► Step C: Validate fields, sanitize price & stock   │
│  ├─► Step D: Atomic SQLite Upsert (insert or update)   │
│  ├─► Step E: Success -> "transfers/archive/"           │
│  ├─► Step F: Fatal error -> "transfers/errors/" + log  │
│  └─► Step G: Record metrics in "ImportLogs" table      │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│             SQLite Relational Database                 │
│              (Products, ImportLogs)                    │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│               Web Shop Customer Storefront             │
│   (Live stock badges, price updates, out-of-stock guard)│
└────────────────────────────────────────────────────────┘
```

---

## 📋 Requirements Fulfillment

### 1. Web Shop File Import
- **Attributes Handled:**
  - `productID` (ERP SKU / identifier, e.g., `DXTR1000`, `GRVL1000`)
  - `name` (Localized product name)
  - `description` (Detailed specification)
  - `price` (Handles numeric decimals as well as currency formatted strings like `"1200.00 EUR"`, `"€1200.00"`)
  - `stock` (Inventory quantity; defaults to non-negative integer)
  - `currency` (Defaults to `EUR`)
- **Upsert Logic:**
  - If a product matching the `erp_product_id` exists: updates `name`, `description`, `price`, `stock`, `currency`, and `last_synced_at`.
  - If it does not exist: inserts a new record with the ERP SKU and attributes.
- **Stock Availability Reflection:**
  - When stock is `> 0`: displayed on the storefront with `● In Stock (X units)` or `● Only X left`.
  - When stock is `<= 0`: automatically displayed with a `● Out of Stock` badge; the "Add to Cart" button is disabled; order checkout strictly prevents ordering out-of-stock quantities.

### 2. File Transfer Process
- **File Naming Convention:**
  - Format: `ERP_PRODUCTS_<YYYYMMDD>_<HHMMSS>.csv` (or `.json`)
  - *Rationale:* Chronological ordering, avoids accidental overwrites, provides clear auditability.
- **Dedicated Folder Structure:**
  - `transfers/incoming/` — Inbox directory where ERP file exports are dropped.
  - `transfers/processing/` — Staging directory where files are moved atomically before reading (prevents race conditions with concurrent writers).
  - `transfers/archive/` — Successfully ingested files, stamped with arrival timestamp.
  - `transfers/errors/` — Quarantined corrupted/unparseable files, accompanied by diagnostic `.error.json` reports.
  - `transfers/samples/` — Reference sample files (`initial`, `update`, `corrupt`, `json`).
- **Transfer Frequency & Execution Modes:**
  - **Automated Periodic Polling:** Background worker in `server.js` checks `transfers/incoming/` every 30 seconds.
  - **On-Demand Admin UI:** The **🔄 ERP Transfer Hub** (`http://localhost:3000/transfer.html`) provides a one-click "Process Incoming Transfers" button.
  - **Direct File Upload:** Operators can drag and drop or browse files directly into the Web Shop UI.
  - **CLI Automation Tool:** Terminal script `node scripts/erp-file-transfer-cli.js [export|import|status|history|fetch-live]`.

### 3. Error Handling & Robustness
- **Row-Level Validation:**
  - Checks that mandatory ERP product ID and name are present.
  - Validates that price is a non-negative number (`price >= 0` and not NaN).
  - Ensures stock is not negative.
  - *Non-Fatal Recovery:* Rows with validation errors are collected and reported in `errors[]`, while valid rows in the same file are successfully processed (`status: 'PARTIAL'`).
- **File-Level Fatal Error Quarantine:**
  - Corrupt or non-parseable files (e.g., malformed JSON syntax, invalid binary) are caught.
  - The offending file is moved to `transfers/errors/` with a corresponding `<filename>.error.json` containing the timestamp, error message, and stack trace.
  - Recorded as `status: 'FAILED'` in `ImportLogs`. Server remains completely stable.
- **Database Transaction Safety:**
  - SQLite transactions (`BEGIN TRANSACTION;` ... `COMMIT;` / `ROLLBACK;`) ensure atomic changes so the database is never left in an inconsistent half-written state.

---

## 💡 Discussion & Design Decisions (Oral Defense Preparation)

### Advantages of File-Based Integration
1. **Simplicity and Loose Coupling:**
   - Both systems remain completely decoupled. Neither system needs to know about the internal technology, framework, database, or programming language of the other.
2. **Resilience to System Downtime:**
   - If the Web Shop is offline for maintenance, the ERP system can still export its files. Once the Web Shop is back online, it processes the backlog from `transfers/incoming/` with zero data loss.
3. **Auditability and Traceability:**
   - Files stored in `transfers/archive/` serve as an immutable historical record of what data was exchanged and when.
4. **Standard in Legacy Environments:**
   - Widely adopted across retail and logistics (e.g., EDIFACT, CSV drops via SFTP, SAP IDoc file ports).

### Limitations of File-Based Integration
1. **High Latency (Not Real-Time):**
   - Data is synchronized in batches (e.g., hourly or daily). Stock changes in the ERP are not instantly reflected in the Web Shop, creating a window where items may be oversold.
2. **Concurrency & Race Conditions:**
   - If a file is read while the ERP is still writing it, the file may be truncated or corrupted. (Mitigated in our implementation by atomic renaming to `transfers/processing/`).
3. **Lack of Immediate Error Feedback:**
   - The ERP user clicking "Export" does not immediately know if the Web Shop successfully processed or rejected certain rows. Errors must be inspected later in audit logs.
4. **File Format & Schema Drift:**
   - If the ERP changes column names or delimiters without notice, batch processing will fail until parsers are adjusted.

### How to Ensure Data Consistency
1. **Idempotency:**
   - The upsert logic ensures that processing the exact same file twice produces the identical final database state without duplicate products.
2. **Staging Folders (`incoming` &rarr; `processing` &rarr; `archive`):**
   - Eliminates partial reads and duplicate runs.
3. **Checksums / Cryptographic Hashes:**
   - In production, comparing file hashes (e.g., SHA-256) prevents re-processing identical files and verifies data integrity during network transit.
4. **Database Transactions:**
   - Atomically commit batches to avoid orphaned or half-updated records.

### Evolution Towards Lab 3
- While file transfer works well for bulk product catalog onboarding, **real-time stock queries and instant purchase order fulfillment** demand low-latency, synchronous communication. This motivates **Lab 3 (Remote Procedure Calls / RPC)**, where the Web Shop calls the ERP directly over HTTP/REST APIs.

---

## 🚀 Running and Testing Lab 2

### 1. Run the Web Application
```bash
# Terminal 1
npm run start:erp

# Terminal 2
npm start
```
- Open **[http://localhost:3000/transfer.html](http://localhost:3000/transfer.html)** in your browser.
- Switch to **Admin** (Administrator / `admin123`) using the top quick-bar.
- Click **"1. Generate ERP File"** &rarr; select scenario &rarr; click **"2. Process Incoming"**.
- View the updated products in **[http://localhost:3000/products.html](http://localhost:3000/products.html)**!

### 2. Using the CLI Tool
```bash
# Check transfer folder status and catalog statistics
npm run cli status

# Generate a simulated ERP export file
npm run cli export --type update

# Process incoming transfer files
npm run cli import

# View past execution history
npm run cli history
```

### 3. Run Automated Tests
```bash
# Runs all 29 integration tests (Lab 1 + Lab 2)
npm test

# Runs specifically Lab 2 tests
npm run test:lab2
```
