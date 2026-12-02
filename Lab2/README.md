# Lab 2 — ERP product file transfer

Lab 2 imports product snapshots from CSV or JSON into the webshop catalog. A source file supplies an ERP SKU, product information, price and available quantity. The importer inserts new SKUs, updates known SKUs and records the outcome of each import. The next storefront catalog request can see the new prices and stock.

The runnable project is in [repository root](../). This folder contains the Lab 2 guide. For the HTTP calls that read the imported products and create orders, see the [Lab 3 guide](../Lab3/README.md).

## Run the lab

Use Node.js 24 and run the commands from the workspace root. Install dependencies once, then start the ERP and storefront in separate PowerShell terminals.

```powershell
cd Lab1
npm install
npm run start:erp
```

```powershell
cd Lab1
npm start
```

Open `http://localhost:3000/transfer.html`. The login page has a demo admin option. Use it for **Simulate ERP Export**, **Process Incoming** and direct file upload. Check the transfer history and reload the product catalog after an import. The ERP process listens on `127.0.0.1:3001` by default and scans the incoming directory every 30 seconds, so it may pick up a file before you click **Process Incoming**.

The CLI can run by itself. It loads the transfer service and SQLite directly. Set `ERP_DB_PATH` consistently in the ERP and CLI terminals if you want both to use the same custom database. Each process that uses `:memory:` has its own database.

```powershell
# From Lab1, with the ERP worker stopped if you want to observe each step manually
npm run cli -- export --type initial
npm run cli -- import
npm run cli -- export --type update
npm run cli -- import
npm run cli -- status
npm run cli -- history
```

## Folders and file ownership

| Location | Role in execution |
| --- | --- |
| [Lab1/package.json](../package.json) | Defines the storefront, ERP, CLI and Lab 2 test commands. |
| [Lab1/public/transfer.html](../public/transfer.html) | Admin transfer controls, file selection, folder status and import history. |
| [Lab1/public/js/app.js](../public/js/app.js) | Shared browser utilities, including `apiFetch()`, which sends the session cookie and optional bearer token. It serializes ordinary objects as JSON and leaves `FormData` to the browser. |
| [Lab1/server.js](../server.js) and [Lab1/services/erpClient.js](../services/erpClient.js) | Serve the page and forward browser sync requests, including multipart uploads, to the ERP. `callErp()` keeps the sync endpoint path and query string. |
| [Lab1/erp-server.js](../erp-server.js) | Starts the ERP, mounts the sync router at `/sync` and `/api/sync`, and starts the 30-second worker when run as a script. |
| [Lab1/routes/sync.js](../routes/sync.js) | Translates sync HTTP requests into transfer-service calls and handles the lifecycle of uploaded files. |
| [Lab1/middleware/auth.js](../middleware/auth.js) | `authenticate()` resolves the session or token. `requireAdmin()` checks the resulting user on sync write endpoints. |
| [Lab1/services/fileTransfer.js](../services/fileTransfer.js) | Creates the transfer directories on load and owns export simulation, parsing, validation, imports and audits. |
| [Lab1/scripts/erp-file-transfer-cli.js](../scripts/erp-file-transfer-cli.js) | `printHeader()` displays the CLI banner. `run()` dispatches commands using the same service as the ERP. |
| [Lab1/models/Product.js](../models/Product.js) | Matches a product by ERP SKU and writes the new catalog values. |
| [Lab1/database/db.js](../database/db.js) | Opens SQLite, enables foreign keys and initializes and seeds the schema. It adds missing transfer-related product columns on older databases and creates `ImportLogs`. The default path is `Lab1/database/webshop.db`. |
| [Lab1/test/file-transfer.test.js](../test/file-transfer.test.js) | Exercises parsers, file processing, the two HTTP processes and the effect of imported stock on checkout. |

| Transfer directory under `Lab1/transfers/` | Contents |
| --- | --- |
| `samples/` | Demo templates and downloadable examples. |
| `incoming/` | Pending exports written by the simulator, manually placed files or files fetched by the CLI. |
| `processing/` | Claimed incoming files and temporary upload files. |
| `archive/` | Timestamped copies of files whose processing call returned an import result. |
| `errors/` | Files quarantined after a thrown error in the incoming-folder path, together with a `.error.json` diagnostic per failure. |

## How a file reaches the importer

| Entry point | Execution |
| --- | --- |
| Simulate an export | The click handler in `public/transfer.html` calls `POST /sync/simulate-erp-export`. The anonymous route handler calls `generateErpExportFile(datasetType)`. It selects the initial, update or corrupt CSV template, uses a built-in one-row fallback if the template is absent, and writes `ERP_PRODUCTS_YYYYMMDD_HHMMSS.csv` into `incoming/`. The request returns file metadata. An import runs on a later trigger. |
| Drop a file into the incoming directory | When run directly, `erp-server.js` invokes `processIncomingTransfers()` every 30 seconds. The browser's **Process Incoming** button calls `POST /sync/process-incoming`, whose handler invokes the same function immediately. |
| Upload through the browser | `handleFileSelection()` stores the selected file. The upload handler puts it in a multipart field named `file` and sends it to `POST /sync/upload`. After the admin check, Multer accepts `.csv`, `.json` and `.txt` up to 10 MiB and writes a temporary file in `processing/`. The handler calls `processFile()` with the original filename and source `admin_upload`. Using the original name lets the parser see the file extension. |
| Use the CLI | `run()` defaults to `status`. `export` calls `generateErpExportFile()`; `import` calls `processIncomingTransfers()`; `status` combines folder information with `Product.findAll()`; `history` prints the last 10 audit records. |
| Fetch from an optional SAP CAP ERP | The CLI's `fetch-live` branch calls `GET /rest/api/getProducts` on the CAP service, using `--url` or the default `http://localhost:4004`. It saves the response as `ERP_LIVE_PRODUCTS_YYYYMMDD_HHMMSS.csv` in `incoming/` for the worker or a subsequent CLI import. The simulator and sample-based workflows run with the local Node ERP. |

## How the importer processes a file

1. **Claim the file.** In `services/fileTransfer.js`, `processIncomingTransfers()` reads non-dot entries in `incoming/` and renames each entry into `processing/` before passing it to `processFile()` with source `scheduled_folder_transfer`. The manual HTTP, CLI and timer triggers share this source label. Uploads enter `processing/` through Multer.
2. **Read and select a parser.** `processFile()` reads UTF-8. It delegates `.json` to `parseJson()` and `.csv` or `.txt` to `parseCsv()`. For other extensions arriving through the folder, it tries JSON and then CSV.
3. **Convert the file to records.** `parseCsv()` trims and filters blank lines, lowercases headers and maps each data row to an object. `parseCsvLine()` handles quoted commas and escaped double quotes within one physical line. CSV row numbers follow the filtered lines and include the header. `parseJson()` accepts an array or an object containing a `products` array and numbers records from 1.
4. **Validate each record.** `importRecords()` calls `normalizeAndValidateRecord()`, which lowercases keys, resolves aliases, trims fields and checks required values. `sanitizePriceAndCurrency()` extracts a numeric price from strings such as `1200.00 EUR`, recognizes currency markers, and handles a decimal comma or comma grouping with a decimal point.
5. **Write products.** `importRecords()` uses one SQLite transaction for product changes. Invalid rows and per-row database errors are recorded and processing continues. A fatal transaction error rolls back the product writes. In `models/Product.js`, `Product.upsertFromErp()` finds an existing SKU through `findByErpId()`, updates its fields and `last_synced_at`, or inserts a new row. It calls `findById()` to return the resulting product with its local ID. Products omitted from the file remain in the catalog.
6. **Write the audit.** After the product transaction commits, `importRecords()` inserts an `ImportLogs` row with the filename, source, status, counts and JSON-encoded errors. It returns these counts and the list of affected products to the caller. The product transaction and the subsequent audit insert are separate operations.
7. **Finish moving the file.** The incoming-folder path archives a file whenever `processFile()` returns, including a returned `FAILED` result for data validation. If a folder operation throws, the catch block attempts to quarantine the file, write a diagnostic and insert a separate failure audit. The upload route attempts to archive a completed upload and ignores archive rename errors. If its import handler catches an exception, it attempts to delete the temporary upload and returns HTTP 400. The folder path supplies the quarantine report.

### Input fields

| Catalog field | Accepted input and behavior |
| --- | --- |
| `erp_product_id` | `productID`, `product_id`, `sku` or `id`. Required. The import key is the external SKU. Storefront orders use the numeric local `product_id`. |
| `name` | `name`, `product_name` or `title`. Required. |
| `description` | `description` or `desc`. Defaults to an empty string. |
| `price` | `price` or `unit_price`. Required and nonnegative after parsing. |
| `stock` | `stock`, `quantity` or `qty`. Defaults to zero when blank or absent. The code uses integer parsing and rejects a negative or unparseable value. An import sets the quantity from the snapshot. |
| `currency` and `category` | `currency` or `currency_code` defaults to EUR and a recognized price marker can override it. `category` defaults to `General`. |

The import result is `SUCCESS` when zero row errors are recorded, `PARTIAL` when writes and row errors both occur, or `FAILED` when all parsed rows fail. A header-only CSV or empty JSON array returns `SUCCESS` with zero rows. The corrupt CSV fixture is a mixed batch and produces `PARTIAL`. Malformed JSON in the incoming directory takes the thrown-error path.

## How the UI observes changes

| Request or page | Function and result |
| --- | --- |
| `GET /sync/status` | `loadStatus()` calls the endpoint. The handler invokes `getTransferFolderStatus()`, which counts non-dot entries and lists incoming filenames. Error counts include diagnostic files. `loadStatus()` also requests `/products` for current catalog statistics and refreshes the history. |
| `GET /sync/history?limit=50` | `loadHistory()` renders the audit rows. `getTransferHistory()` reads newest log IDs first and decodes each row's stored error details. |
| `GET /sync/sample/:type` | The route downloads the initial, update, corrupt or JSON example from `samples/`, with HTTP 404 if the selected file is missing. |
| Import result | `displayImportResult()` renders import counts and errors supplied by the processing or upload response. Sync GET endpoints are public in this implementation. Sync POST handlers require admin privileges. |
| Home and catalog | `public/index.html` and `public/products.html` read the ERP catalog through Lab 3. The listing displays the imported price and reflects availability from `stock`. Checkout validates stock again in the ERP. |

For a demo, import the initial sample and then the update sample. The update sets `DXTR1000` to price 1100 and stock 10, sets `GRVL1000` to stock 0 and introduces `SOLAR100`. The exact inserted and updated counts depend on the catalog contents before import.

## Verification

From `Lab1/`, run `npm run test:lab2`. The suite starts the storefront and ERP on test ports and uses in-memory SQLite. Its filesystem tests also use the project transfer directories. Run it in a disposable copy if those directories contain files you want to preserve. The suite covers initial and update imports, mixed row validation, quarantine and archive behavior, status and history, manual processing, multipart upload and checkout rejection when requested stock exceeds the imported quantity.
