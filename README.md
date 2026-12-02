# System Integrations — E-Commerce WebShop & ERP File Transfer (Labs 1 & 2)

Lab 3 documentation is available in the [overview](LAB3_OVERVIEW.md) and [execution flow](LAB3_EXECUTION_FLOW.md).

A clean, decoupled, layered web application and enterprise integration suite built with **HTML5/CSS3/JavaScript**, **Node.js + Express**, and an embedded **SQLite** relational database.

- **Lab 1:** Decoupled Web Shop architecture, REST API, customer accounts, shopping cart, and order processing.
- **Lab 2:** Batch file-based product information transfer between [SAP CAP Mini-ERP](https://codeberg.org/ceedee666/systems-integration/src/branch/main/lab/mini-erp.md) and the Web Shop (supporting CSV & JSON exports, price updates, stock synchronization, hot-folder processing, and error quarantine). Detailed documentation available in [LAB2.md](file:///c:/Users/HEMANANDH/Downloads/System%20Inegrations/Lab1/LAB2.md).

---

## 🏛️ System Architecture

```text
               Mini-ERP System (SAP CAP)
                           │
                           │ 1. Export Catalog (CSV / JSON)
                           ▼
          File Exchange Directory (transfers/)
      incoming/ ──► processing/ ──► archive/ or errors/
                           │
                           │ 2. Hot-Folder Polling / Upload / CLI
                           ▼
               Frontend UI Layer (WebShop)
            (HTML5, CSS3, Vanilla JavaScript)
             ├─ Storefront (products.html)
             ├─ Shopping Cart & Checkout (cart.html)
             └─ ERP Transfer Hub (transfer.html)
                           │
                           │ 3. REST API Requests (HTTP / JSON)
                           ▼
                 Express.js REST API
             ├─ /products (Catalog & Inventory)
             ├─ /orders   (Checkout & Status Lifecycle)
             ├─ /sync     (ERP File Transfer & Audit)
             └─ /auth     (Express Session + JWT + bcrypt)
                           │
                           │ 4. Business Logic Layer
                           ▼
                   SQLite Database
               (webshop.db: 3NF Relational Schema)
```

---

## 🚀 Technology Stack

| Layer | Technology | Rationale / Benefits |
|---|---|---|
| **Frontend** | HTML5, CSS3, Vanilla JS | Lightweight, standard compliant, zero build step required, responsive across devices. |
| **Backend** | Node.js (v20+) + Express | Fast asynchronous I/O, minimalist routing, unopinionated REST API development. |
| **Database** | SQLite (`node:sqlite`) | Embedded relational database with zero setup, full ACID compliance, and foreign key constraints. |
| **File Transfer Engine** | `services/fileTransfer.js` + `multer` | Robust CSV/JSON parsing, price & stock sanitization, atomic staging, quarantine logging. |
| **Authentication** | Hybrid (Express Session + JWT) | Dual support: seamlessly works with browser session cookies and Bearer tokens for external API consumers / Postman. |
| **Security** | `bcryptjs` | Industry-standard salted password hashing; prevents storing plaintext credentials. |

---

## 🗄️ Database Design & Schema

The relational database is stored in `database/webshop.db` with `PRAGMA foreign_keys = ON;` strictly enforced.

```text
 Customers (1) ───────────< (N) Orders (1) ───────────< (N) OrderItems (N) >─────────── (1) Products
                                                                                           ▲
                                                                                           │ (Sync)
 ImportLogs (Audit History of all File Transfers) ─────────────────────────────────────────┘
```

### Table Specifications

#### 1. `Products`
| Field | Type | Attributes | Description |
|---|---|---|---|
| `product_id` | INTEGER | PRIMARY KEY, AUTOINCREMENT | Internal web shop unique product identifier |
| `erp_product_id` | TEXT | UNIQUE | External ERP SKU / Product ID (e.g., `DXTR1000`, `GRVL1000`) |
| `name` | TEXT | NOT NULL | Product title |
| `description` | TEXT | | Detailed product description |
| `price` | REAL | NOT NULL | Unit price (in €) |
| `stock` | INTEGER | DEFAULT 50 | Current inventory availability from ERP |
| `currency` | TEXT | DEFAULT 'EUR' | Currency code |
| `category` | TEXT | DEFAULT 'General' | Product category |
| `last_synced_at` | DATETIME | | Timestamp of last ERP sync |
| `created_at` | DATETIME | DEFAULT CURRENT_TIMESTAMP | Record creation timestamp |

#### 2. `Customers`
| Field | Type | Attributes | Description |
|---|---|---|---|
| `customer_id` | INTEGER | PRIMARY KEY, AUTOINCREMENT | Unique customer identifier |
| `name` | TEXT | NOT NULL | Customer's full name |
| `email` | TEXT | NOT NULL, UNIQUE | Customer email (login username) |
| `password` | TEXT | NOT NULL | Cryptographic hash of password (`bcryptjs`) |
| `address` | TEXT | | Default shipping address |
| `role` | TEXT | DEFAULT 'customer' | Role: `'customer'` or `'admin'` |
| `created_at` | DATETIME | DEFAULT CURRENT_TIMESTAMP | Registration timestamp |

#### 3. `Orders`
| Field | Type | Attributes | Description |
|---|---|---|---|
| `order_id` | INTEGER | PRIMARY KEY, AUTOINCREMENT | Unique order number |
| `customer_id` | INTEGER | NOT NULL, FOREIGN KEY | References `Customers(customer_id)` |
| `total_price` | REAL | NOT NULL | Total amount for order |
| `status` | TEXT | DEFAULT 'Pending' | Status: `Pending` → `Shipped` → `Completed` |
| `created_at` | DATETIME | DEFAULT CURRENT_TIMESTAMP | Placement timestamp |

#### 4. `OrderItems`
| Field | Type | Attributes | Description |
|---|---|---|---|
| `order_item_id` | INTEGER | PRIMARY KEY, AUTOINCREMENT | Unique order item identifier |
| `order_id` | INTEGER | NOT NULL, FOREIGN KEY | References `Orders(order_id)` ON DELETE CASCADE |
| `product_id` | INTEGER | NOT NULL, FOREIGN KEY | References `Products(product_id)` |
| `quantity` | INTEGER | NOT NULL | Number of units purchased |
| `price` | REAL | NOT NULL | Historical price per unit at purchase time |

#### 5. `ImportLogs` (Lab 2)
| Field | Type | Attributes | Description |
|---|---|---|---|
| `log_id` | INTEGER | PRIMARY KEY, AUTOINCREMENT | Unique execution log ID |
| `filename` | TEXT | NOT NULL | Name of processed file |
| `source` | TEXT | | Source (`file_transfer`, `admin_upload`, etc.) |
| `status` | TEXT | NOT NULL | `SUCCESS`, `PARTIAL`, or `FAILED` |
| `total_records`| INTEGER | | Total lines/items in file |
| `inserted_count`| INTEGER| | Number of newly added products |
| `updated_count`| INTEGER | | Number of updated products |
| `error_count`  | INTEGER | | Number of rejected/failed rows |
| `error_details`| TEXT    | | JSON array containing row numbers & error reasons |
| `created_at`   | DATETIME| DEFAULT CURRENT_TIMESTAMP | Sync execution timestamp |

---

## 📁 Project Structure

```text
Lab1/
├── server.js                      # Express application entry point & background worker
├── package.json                   # Node.js dependencies, scripts & metadata
├── README.md                      # Comprehensive project documentation
├── LAB2.md                        # Detailed Lab 2 File Transfer specifications & defense notes
│
├── database/
│   ├── db.js                      # SQLite schema initialization, table migrations & seeds
│   └── webshop.db                 # Embedded SQLite database file
│
├── services/
│   └── fileTransfer.js            # Lab 2: CSV/JSON parsers, validation, upsert & staging logic
│
├── routes/
│   ├── products.js                # /products endpoints (GET, POST, PUT, DELETE)
│   ├── customers.js               # /register, /login, /profile, /session, /logout
│   ├── orders.js                  # /orders endpoints (POST checkout, GET history, PUT status)
│   └── sync.js                    # Lab 2: /sync endpoints (upload, process, simulate, history)
│
├── transfers/                     # Lab 2: Dedicated File Transfer Architecture
│   ├── incoming/                  # Ingestion inbox for ERP drops (e.g. ERP_PRODUCTS_*.csv)
│   ├── processing/                # Staging folder during active parsing
│   ├── archive/                   # Successfully processed and timestamped files
│   ├── errors/                    # Quarantined failed files with diagnostic .error.json logs
│   └── samples/                   # Sample test files (initial, update, corrupt, json)
│
├── scripts/
│   └── erp-file-transfer-cli.js   # CLI utility for simulating exports and managing transfers
│
├── middleware/
│   └── auth.js                    # Authentication (Session/JWT) and Admin role authorization
│
├── public/                        # Static frontend files served by Express
│   ├── index.html                 # Store landing page & system overview
│   ├── products.html              # Full catalog, search, filter, stock badges & Admin controls
│   ├── transfer.html              # Lab 2: Interactive ERP File Integration Hub
│   ├── cart.html                  # Shopping cart, quantity adjustment & checkout
│   ├── login.html                 # Authentication page with 1-click test accounts
│   ├── register.html              # Customer registration page
│   ├── orders.html                # Customer purchase history & admin status manager
│   ├── profile.html               # Customer profile viewer & address updater
│   ├── css/style.css              # Responsive stylesheet & UI components
│   └── js/app.js                  # Client API client, cart store & navbar auth state
│
└── test/
    ├── api.test.js                # Lab 1: 15 integration tests for core web shop
    └── file-transfer.test.js      # Lab 2: 14 integration tests for ERP file transfer & sync
```

---

## 🔑 Demo Accounts (Pre-Seeded)

| Role | Email | Password | Pre-populated Data |
|---|---|---|---|
| **Administrator** | `admin@webshop.com` | `admin123` | Full access to add/delete products, update order status, and run ERP syncs. |
| **Demo Customer** | `john@email.com` | `password123` | John Doe, Berlin. Pre-seeded with 3 existing orders in purchase history. |

> 💡 **Quick Switch:** A quick login toolbar is embedded at the top of every frontend page to switch between accounts with one click.

---

## ⚙️ Installation & Running

### Prerequisites
- Node.js (v20+ or v24+ recommended)

### 1. Start the WebShop Server
```bash
# Terminal 1
npm run start:erp

# Terminal 2
npm start
```
- **Web Interface:** [http://localhost:3000](http://localhost:3000)
- **Product Catalog:** [http://localhost:3000/products.html](http://localhost:3000/products.html)
- **ERP Transfer Hub:** [http://localhost:3000/transfer.html](http://localhost:3000/transfer.html)

### 2. Run All Automated Tests (29 tests)
```bash
npm test
```
- Runs both `test/api.test.js` (Lab 1: 15 tests) and `test/file-transfer.test.js` (Lab 2: 14 tests).

### 3. Using the CLI Integration Tool
```bash
# Check transfer directory metrics and product catalog counts
npm run cli status

# Generate an ERP export file into transfers/incoming/
npm run cli export --type update

# Process pending files into the Web Shop database
npm run cli import

# View persistent audit history
npm run cli history
```

---

## 📡 REST API Reference

All endpoints accept and return `application/json`.

### Lab 2: ERP Synchronization Endpoints
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/sync/status` | Public | View file counts in `incoming/`, `archive/`, `errors/` |
| `GET` | `/sync/history` | Public | View past import logs from `ImportLogs` table |
| `POST` | `/sync/upload` | Admin | Multipart file upload (`.csv` or `.json`) with instant import |
| `POST` | `/sync/process-incoming` | Admin | Process all files currently in `transfers/incoming/` |
| `POST` | `/sync/simulate-erp-export` | Admin | Generate simulated ERP export file in `transfers/incoming/` |
| `GET` | `/sync/sample/:type` | Public | Download sample ERP test files (`initial`, `update`, `corrupt`, `json`) |

### Products & Inventory
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/products` | Public | List all available products (including SKU, stock, and price) |
| `GET` | `/products/:id` | Public | Get single product details |
| `POST` | `/products` | Admin Only | Add a new product manually |
| `PUT` | `/products/:id` | Admin Only | Update an existing product |
| `DELETE` | `/products/:id` | Admin Only | Delete a product |

### Orders & Checkout
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/orders` | Authenticated | Checkout items (validates stock availability & decrements inventory) |
| `GET` | `/orders` | Authenticated | Customer views own orders; Admin views all orders |
| `GET` | `/orders/:id` | Authenticated | View specific order details with line items |
| `PUT` | `/orders/:id/status` | Admin Only | Update status (`Pending` → `Shipped` → `Completed`) |
