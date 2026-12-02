# Lab 3 — ERP remote procedure calls

Lab 3 connects the storefront to a separate ERP HTTP process. The storefront calls named ERP procedures to read the current product catalog and create a purchase order. The ERP checks stock at checkout, calculates the price, commits the order and returns its confirmation. It recognizes repeated checkout requests so that a retry can recover a confirmation after the first response is lost.

The runnable project is in [repository root](../). This folder contains the Lab 3 guide. [Lab 2](../Lab2/README.md) explains how file imports populate the ERP catalog that these procedures read.

## Run the two processes

Use Node.js 24 and run the commands from the workspace root. Install dependencies once, then start the services in separate PowerShell terminals.

```powershell
cd Lab1
npm install
npm run start:erp
```

```powershell
cd Lab1
npm start
```

Open `http://localhost:3000/products.html`. Use the demo customer on the login page, add an available product, and submit the cart. The confirmation shows the order ID and the order appears in `orders.html`. Reload the product catalog to see the reduced stock.

| Setting | Owner and default |
| --- | --- |
| `ERP_PORT` | `erp-server.js` starts the ERP on `127.0.0.1:3001`. |
| `ERP_URL` | `services/erpClient.js` sends requests to `http://127.0.0.1:3001`. Set this to match a custom ERP port. |
| `PORT` | `server.js` starts the storefront on port 3000. |
| `ERP_DB_PATH` | `database/db.js` defaults to `Lab1/database/webshop.db`. The tests use `:memory:`. |
| `SESSION_SECRET` and `JWT_SECRET` | The ERP's session and token signing settings. The local demo supplies defaults. |

## Folder and file map

| Location | Role in execution |
| --- | --- |
| [Lab1/package.json](../package.json) | Maps `npm start` to `server.js`, `npm run start:erp` to `erp-server.js` and `npm run test:lab3` to the RPC integration test. |
| [Lab1/public/](../public/) | The active storefront's HTML and assets. `index.html` and `products.html` render stock. `cart.html` submits checkout. `orders.html` shows purchase history. The shared script is `public/js/app.js`. |
| [Lab1/server.js](../server.js) | Serves `public/` and runs the anonymous gateway handler that selects an ERP route. |
| [Lab1/services/erpClient.js](../services/erpClient.js) | `callErp()` sends the HTTP request, enforces timeouts and handles retries. |
| [Lab1/erp-server.js](../erp-server.js) | Loads SQLite, installs request parsers and auth middleware, binds named procedures and mounts the REST routers. |
| [Lab1/routes/products.js](../routes/products.js) | `listProducts()` and `getProduct()` return ERP product data. |
| [Lab1/routes/orders.js](../routes/orders.js) | `createPurchaseOrder()` validates the request envelope and calls the order model. The same file provides REST order list, detail and status handlers. |
| [Lab1/routes/customers.js](../routes/customers.js), [Lab1/models/Customer.js](../models/Customer.js) and [Lab1/middleware/auth.js](../middleware/auth.js) | Resolve customer identity for token and session authentication. Customer account endpoints reach the ERP through the gateway. |
| [Lab1/models/Product.js](../models/Product.js) and [Lab1/models/Order.js](../models/Order.js) | Read the product catalog and perform transactional checkout and order queries. |
| [Lab1/database/db.js](../database/db.js) | Opens SQLite, enables foreign keys and applies a 2-second busy timeout. `initDatabase()` creates the tables and calls `seedData()` to populate demo data when needed. The ERP loads this module at startup. |
| [Lab1/test/erp-rpc.test.js](../test/erp-rpc.test.js) | Exercises the RPC flow through the storefront and ERP HTTP servers. |

## How the gateway routes requests

The anonymous handler in `server.js` receives requests after static file handling and raw request body parsing. It removes an optional `/api` prefix when selecting a procedure. The ERP binds each procedure to a named function.

| Storefront endpoint | ERP endpoint | Handler |
| --- | --- | --- |
| `GET /products` or `GET /api/products` | `GET /rpc/listProducts` | `listProducts()` in `routes/products.js` |
| `GET /products/:id` or `GET /api/products/:id` | `GET /rpc/getProduct/:id` | `getProduct()` in `routes/products.js` |
| `POST /orders` or `POST /api/orders` | `POST /rpc/createPurchaseOrder` | `requireAuth()` and `createPurchaseOrder()` |
| Order history, order status, product administration, customer and sync endpoints | Original path and query string | The corresponding REST router in `Lab1/routes/` |

`callErp()` takes its ERP host from configuration. It forwards the HTTP method, request bytes, query string and relevant headers including content type, cookies and authorization. For checkout it sets the idempotency key before starting the retry loop. The gateway returns the ERP status and body, forwards content type, download disposition and session cookie headers, and marks proxied responses `Cache-Control: no-store`. The storefront process serves pages and forwards requests. ERP models open and use SQLite.

## Execution flow for product availability

1. The `DOMContentLoaded` handler in `public/index.html` and `loadProducts()` in `public/products.html` call `apiFetch('/products')`. `apiFetch()` in `public/js/app.js` uses same-origin cookies, adds a bearer token when present, requests a fresh response and parses JSON. The storefront routes this request to `/rpc/listProducts`.
2. The ERP calls `listProducts()`, which returns the latest `Products` rows through `Product.findAll()`. For a single-product request, `getProduct()` calls `Product.findById()` with the local numeric ID and responds with HTTP 404 when no product exists.
3. The shop returns the catalog to the browser. On the products page, `populateCategories()` prepares the filter and `renderProducts()` applies the current search and category. The home and product pages show stock badges and disable purchase controls for zero stock.
4. `addToCart()` uses the displayed product's availability when adding an item. `saveCart()` persists quantities and display data to local storage, and `getCart()` strips any stock values from older cart entries. The cart's displayed totals are estimates. Checkout obtains current stock and price from the ERP.

## Execution flow for checkout

1. **Authenticate the customer.** The `public/login.html` handler calls `POST /login`. The handler in `routes/customers.js` looks up the customer and checks the password through the customer model, then sets the ERP session and returns a JWT. In `middleware/auth.js`, `authenticate()` uses a session customer first or verifies a token and loads the associated customer with `Customer.findById()`. `requireAuth()` responds with HTTP 401 when no customer is attached to a checkout request.
2. **Submit the cart.** `renderCart()` in `public/cart.html` renders the stored cart and binds the checkout button to `handleCheckout()`. That handler checks the local login and cart, prevents another submission while checkout is in progress, and sends an `items` array with local `product_id` and `quantity` values. It stores a pending checkout key in local storage and reuses it when the same customer submits the same sorted cart. The gateway forwards the `Idempotency-Key` header, generating a UUID for the current gateway request if an API caller leaves it out.
3. **Validate the request.** In `routes/orders.js`, `createPurchaseOrder()` accepts keys of 1–128 letters, digits, hyphens or underscores and requires a nonempty `items` array. It gets `customer_id` from the authenticated request and calls `Order.create()` in `models/Order.js`.
4. **Canonicalize the cart and check for a replay.** `normalizeItems()` converts numeric input, validates positive safe-integer IDs and quantities, merges duplicate IDs and sorts the results by ID. `Order.create()` serializes those results as the cart signature, begins a write transaction with `BEGIN IMMEDIATE`, and looks up the customer and key in `PurchaseOrderRequests`. A matching signature returns the existing order through `findById()`. A different signature for the same key returns HTTP 409. `rejectOrder()` supplies the HTTP status and message to the route.
5. **Reserve stock and price the order.** For each normalized item, `Order.create()` reads the current product, then deducts stock with an update conditioned on sufficient quantity. A missing product or shortage produces HTTP 400. The method calculates the total in cents using the ERP's unit prices and inserts a `Pending` order, its line items and any checkout key record. These writes and stock deductions commit together. A rejection during a later item rolls back the earlier deductions.
6. **Return the confirmation.** `Order.findById()` joins the customer data and calls `getOrderItems()` to attach line items. The route returns HTTP 201 with the order and its ID, including on a matching replay. A successful response makes `handleCheckout()` display the order ID, call `clearCart()`, remove the pending key and open `orders.html`. A failed response leaves the cart in place and enables the button again. HTTP 400 or 409 clears the pending key so a corrected checkout can get a new key.

```mermaid
sequenceDiagram
    participant B as Browser cart
    participant S as Storefront gateway
    participant E as ERP
    participant D as SQLite
    B->>S: POST /orders with items and checkout key
    S->>E: POST /rpc/createPurchaseOrder
    E->>E: Authenticate customer and normalize items
    E->>D: Begin transaction and look up checkout key
    alt New checkout with sufficient stock
        E->>D: Deduct stock and insert order, items and key
        E->>D: Commit
        E-->>S: 201 with order
    else Matching replay
        D-->>E: Existing order
        E-->>S: 201 with same order ID
    else Stock rejection or key conflict
        E->>D: Roll back
        E-->>S: 400 or 409 with reason
    end
    S-->>B: Forward confirmation or rejection
```

## Database records and order history

| Table | Data used by Lab 3 |
| --- | --- |
| `Products` | Local product ID, external ERP SKU, current price and stock. Lab 2 imports write this same table. |
| `Customers` | Customer identity and role. Order detail joins the customer's current name, email and address. |
| `Orders` | Order ID, customer ID, total, status and creation time. |
| `OrderItems` | Product ID, quantity and unit price charged at checkout. `getOrderItems()` joins current product names and descriptions. |
| `PurchaseOrderRequests` | Customer ID and request key form the primary key. Each record links the normalized cart signature to an order ID. |

In `public/orders.html`, `loadOrders()` calls `GET /orders`. In `routes/orders.js`, the list handler invokes `Order.findAll()` for an admin or `Order.findByCustomerId()` for a customer. `GET /orders/:id` calls `Order.findById()`, checks that the caller is the owner or an admin, and returns 404 for a missing order or 403 for a different customer's order. Admin status changes use `PUT /orders/:id/status` and `Order.updateStatus()`, which writes the status field. The allowed values are `Pending`, `Shipped`, `Completed` and `Cancelled`. The status update only writes the order status, so cancellation does not replenish stock.

## Retries and interaction with Lab 2

- `callErp()` tries named RPCs and proxied GET requests up to three times. Each attempt has a 2.5-second timeout. The delays before the second and third attempts are 100 ms and 200 ms. Network errors, timeouts and HTTP 500, 502, 503 or 504 trigger RPC retries. Other proxied writes get one attempt. A REST request can receive its final ERP error response, while an exhausted RPC or transport failure becomes gateway HTTP 503 with code `ERP_UNAVAILABLE`.
- A timeout can occur after the ERP has committed the order. Automatic checkout retries reuse the same key, so an already committed order returns the original ID and stock is deducted once. After a gateway 503, the browser can reuse its pending key by submitting the same cart as the same customer. API callers can preserve the same behavior across separate HTTP requests by supplying and reusing their own key.
- The Lab 2 worker in `erp-server.js` calls `processIncomingTransfers()` every 30 seconds. An import writes the absolute stock quantities supplied by the file. A subsequent catalog read or a new checkout uses the resulting product values.

## Verification

Run `npm run test:lab3` from `Lab1/`. The integration test starts both Express apps on temporary ports with in-memory SQLite. It checks fresh stock reads, rollback when a later cart line exceeds stock, a simulated 503 after an ERP commit, replay of the same normalized cart, changed-cart conflict, two checkouts competing for the last units and the gateway's error when the ERP cannot be reached.
