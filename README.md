# E-Commerce WebShop — System Integrations Lab 1

A clean, decoupled, layered web application built with **HTML/CSS/JavaScript**, **Node.js + Express**, and an embedded **SQLite** relational database.

---

## 🏛️ System Architecture

```text
               User / Browser
                     │
                     │  HTTP / JSON
                     ▼
             Frontend UI Layer
       (HTML5, CSS3, Vanilla JavaScript)
                     │
                     │  REST API Calls
                     ▼
           Express.js REST API
                     │
             Auth & Middleware
        (Express Sessions + JWT + bcrypt)
                     │
            Business Logic Layer
          (Models: Product, Customer, Order)
                     │
                     ▼
              SQLite Database
                (webshop.db)
```

---

## 🚀 Technology Stack

| Layer | Technology | Rationale / Benefits |
|---|---|---|
| **Frontend** | HTML5, CSS3, Vanilla JS | Lightweight, standard compliant, zero build step required, runs immediately in any browser. |
| **Backend** | Node.js (v20+) + Express | Fast asynchronous I/O, minimalist routing, unopinionated REST API development. |
| **Database** | SQLite (`node:sqlite`) | Embedded relational database with zero setup, full ACID compliance, and foreign key constraints. |
| **Authentication** | Hybrid (Express Session + JWT) | Dual support: seamlessly works with browser session cookies and Bearer tokens for external API consumers / Postman. |
| **Security** | `bcryptjs` | Industry-standard salted password hashing; prevents storing plaintext credentials. |

---

## 🗄️ Database Design & Schema

The relational database is stored in `database/webshop.db` with `PRAGMA foreign_keys = ON;` strictly enforced.

```text
 Customers (1) ───────────< (N) Orders (1) ───────────< (N) OrderItems (N) >─────────── (1) Products
```

### Table Specifications

#### 1. `Products`
| Field | Type | Attributes | Description |
|---|---|---|---|
| `product_id` | INTEGER | PRIMARY KEY, AUTOINCREMENT | Unique product identifier |
| `name` | TEXT | NOT NULL | Product title |
| `description` | TEXT | | Detailed product description |
| `price` | REAL | NOT NULL | Unit price (in €) |
| `category` | TEXT | DEFAULT 'General' | Product category |
| `created_at` | DATETIME | DEFAULT CURRENT_TIMESTAMP | Creation timestamp |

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
| `price` | REAL | NOT NULL | Price per unit at purchase time |

---

## 📁 Project Structure

```text
Lab1/
├── server.js               # Express application entry point & routing configuration
├── package.json            # Node.js dependencies and run scripts
│
├── database/
│   ├── db.js               # Database initialization, table schemas & sample seed data
│   └── webshop.db          # Embedded SQLite database file
│
├── models/
│   ├── Product.js          # Product data access methods (findAll, findById, create, delete)
│   ├── Customer.js         # Customer data access & bcrypt password validation
│   └── Order.js            # Order management, order items, status transitions & transactions
│
├── routes/
│   ├── products.js         # /products endpoints (GET, POST, DELETE)
│   ├── customers.js        # /register, /login, /profile, /session, /logout
│   └── orders.js           # /orders endpoints (GET, POST, PUT status)
│
├── middleware/
│   └── auth.js             # Authentication (Session/JWT) and Admin role authorization
│
├── public/                 # Static frontend files served by Express
│   ├── index.html          # Store landing page, featured catalog & architectural highlights
│   ├── products.html       # Full catalog, search, filter, Add-to-Cart & Admin product creator
│   ├── cart.html           # Shopping cart line items, quantity adjustment, order summary & checkout
│   ├── login.html          # Authentication page with 1-click demo login buttons
│   ├── register.html       # Customer registration page
│   ├── orders.html         # Purchase history for customers & order status manager for admin
│   ├── profile.html        # Customer profile details and address updater
│   ├── css/
│   │   └── style.css       # Clean, modern, responsive stylesheet
│   └── js/
│       └── app.js          # Client-side API fetch client, cart management & auth session sync
│
└── test/
    └── api.test.js         # 15 automated integration tests validating all endpoints
```

---

## 🔑 Demo Accounts (Pre-Seeded)

When starting the application, the database is automatically seeded with demo accounts and sample products:

| Role | Email | Password | Pre-populated Data |
|---|---|---|---|
| **Administrator** | `admin@webshop.com` | `admin123` | Can add/delete products and update order status (`Pending` → `Shipped` → `Completed`). |
| **Demo Customer** | `john@email.com` | `password123` | John Doe, Berlin. Pre-seeded with 3 existing orders in purchase history. |

> 💡 **Quick Switch:** A quick login toolbar is embedded at the top of every frontend page to switch between accounts with one click during evaluation.

---

## ⚙️ Installation & Running

### Prerequisites
- Node.js (v20+ or v24+ recommended)

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Server
```bash
npm start
```
The server will start on port `3000`:
- **Web Interface:** [http://localhost:3000](http://localhost:3000)
- **REST API:** [http://localhost:3000/products](http://localhost:3000/products)

### 3. Run Automated Tests
```bash
npm test
```
Runs the 15 integration tests covering every endpoint, role check, and order lifecycle state transition.

---

## 📡 REST API Reference

All endpoints accept and return `application/json`.
Endpoints can be called at root (e.g. `/products`) or with `/api/` prefix (e.g. `/api/products`).

### Products
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/products` | Public | List all available products |
| `GET` | `/products/:id` | Public | Get single product details |
| `POST` | `/products` | Admin Only | Add a new product (`{ name, description, price, category }`) |
| `PUT` | `/products/:id` | Admin Only | Update an existing product |
| `DELETE` | `/products/:id` | Admin Only | Delete a product |

### Customers & Authentication
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/register` | Public | Register customer (`{ name, email, password, address }`) |
| `POST` | `/login` | Public | Authenticate (`{ email, password }`) → returns session + JWT |
| `GET` | `/profile` | Authenticated | View authenticated customer profile |
| `PUT` | `/profile` | Authenticated | Update name, shipping address, or password |
| `POST` | `/logout` | Authenticated | Destroy active session |
| `GET` | `/session` | Public | Returns current authenticated user state |

### Orders
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/orders` | Authenticated | Checkout (`{ items: [{ product_id, quantity }] }`) |
| `GET` | `/orders` | Authenticated | Customer views their own orders; Admin views **all** orders |
| `GET` | `/orders/:id` | Authenticated | View specific order details with associated items |
| `PUT` | `/orders/:id/status` | Admin Only | Update status (`{ status: 'Pending' \| 'Shipped' \| 'Completed' }`) |

---

## 💡 Key Design Decisions (Oral Defense / Discussion)

| Decision | Justification |
|---|---|
| **SQLite with `node:sqlite`** | Lightweight, requires zero external database server setup, fully portable as a single `.db` file, and natively supports ACID transactions and foreign keys. |
| **RESTful API Architecture** | Complete decoupling of frontend and backend. The Express API serves JSON, making it straightforward to swap out the vanilla JS UI for React/Vue/Mobile apps without modifying the backend. |
| **Separate `OrderItems` Table** | Implements standard 3rd Normal Form (3NF). Allows an order to contain multiple products with distinct quantities and stores the historical price at the moment of checkout (preventing historical order values from changing if a product price changes later). |
| **Password Hashing (`bcryptjs`)** | Security best practice. Passwords are never stored in plaintext; salt rounds ensure protection against rainbow table attacks. |
| **Explicit Order Status Field** | Models the business lifecycle (`Pending` → `Shipped` → `Completed`), providing clear separation between customer actions (ordering) and administrator actions (fulfillment). |
| **Dual Auth (Session + JWT)** | Delivers the best of both worlds: Express session cookies enable native browser navigation, while JWT Bearer tokens accommodate Postman, automated tests, and mobile clients. |
| **Modular Code Organization** | Clean separation of concerns across `routes/`, `models/`, `database/`, `middleware/`, and `public/`. |
