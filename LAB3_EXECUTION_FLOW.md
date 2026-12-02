# Lab 3 execution flow

## Startup and ownership

1. `npm run start:erp` runs `erp-server.js` on `127.0.0.1:3001`. It loads `database/db.js`, where `initDatabase()` initializes SQLite and `seedData()` loads demo data when needed. The ERP uses the existing `database/webshop.db` by default and adds the `PurchaseOrderRequests` table for checkout retry tracking.
2. `npm start` runs `server.js` on port 3000. It serves the storefront from `public/` and forwards API calls to the ERP through `services/erpClient.js`. The storefront process does not open SQLite.
3. `ERP_PORT` and `ERP_DB_PATH` configure the ERP process. `PORT` and `ERP_URL` configure the storefront process. If you change the ERP port, set `ERP_URL` to the matching address before starting the storefront.

## Product availability

| Step | File and function | What it does |
| --- | --- | --- |
| 1 | `public/index.html` page-load handler and `public/products.html` `loadProducts()` | Call `apiFetch('/products')` from `public/js/app.js`. The single-product API is available at `GET /products/:id`. |
| 2 | `server.js` gateway handler | Maps catalog requests to `GET /rpc/listProducts` and single-product requests to `GET /rpc/getProduct/:id`. The `/api` aliases work the same way. |
| 3 | `services/erpClient.js` `callErp()` | Sends the RPC request to the ERP over HTTP. |
| 4 | `erp-server.js` and `routes/products.js` | Dispatch to `listProducts()` or `getProduct()`, which call `Product.findAll()` or `Product.findById()` in `models/Product.js`. Those methods read the current stock from the ERP's `Products` table. |
| 5 | `server.js`, `public/index.html`, and `public/products.html` | Return the response with `Cache-Control: no-store` and render the stock status. `public/js/app.js` saves cart quantities and display information only and strips any stock fields from older carts. |

## Checkout and order history

1. `public/cart.html` calls `handleCheckout()` when a signed-in customer submits the cart. It sends product IDs and quantities to `POST /orders`, with an `Idempotency-Key` identifying the checkout. `apiFetch()` sends the customer's session cookie and, when available, bearer token.
2. `server.js` maps the request to `POST /rpc/createPurchaseOrder`. `callErp()` forwards the body, authentication headers, and checkout key. If an API caller omits a key, `callErp()` generates one for that request and its automatic retries.
3. In the ERP, `middleware/auth.js` runs `authenticate()` and `requireAuth()`. `routes/orders.js` then runs `createPurchaseOrder()`, which passes the authenticated customer ID, items, and key to `Order.create()`. The order uses the existing ERP customer record for the customer's name, email, and address.
4. In `models/Order.js`, `normalizeItems()` validates IDs and quantities and combines duplicate product IDs. `Order.create()` starts a write transaction with `BEGIN IMMEDIATE` and checks for a previously completed request with the same customer and key. A matching cart returns the original order through `Order.findById()`. Reusing that key with different quantities returns HTTP 409.
5. For a new checkout, `Order.create()` reads each product's current stock and price, conditionally deducts stock, and calculates the total from ERP prices. It stores the order in `Orders`, the line items in `OrderItems`, and the checkout key in `PurchaseOrderRequests`. These writes commit together. Any rejection, including insufficient stock on a later line, rolls back the entire transaction.
6. `createPurchaseOrder()` returns HTTP 201 with the order ID and status, or a validation response with the reason for rejection. `handleCheckout()` displays the order ID, clears the cart, and opens `orders.html` on success. On failure it displays the reason and keeps the cart. The order history and detail routes go through the storefront gateway to `routes/orders.js` and read the ERP's records through `Order.findAll()`, `Order.findByCustomerId()`, or `Order.findById()`.

## Retries and Lab 2 integration

- `callErp()` tries each Lab 3 RPC up to three times, with a 2.5-second timeout per attempt and delays of 100 ms and 200 ms. Network failures, timeouts, and HTTP 500, 502, 503, or 504 trigger retries. Input, authentication, and stock rejections are returned immediately.
- If the ERP commits an order and the response is lost, the next attempt uses the same key and gets the original order ID. If all attempts fail, the storefront returns HTTP 503. The browser keeps the key so retrying checkout with the same signed-in customer and cart can recover the original confirmation.
- `erp-server.js` runs the existing transfer worker every 30 seconds. It calls `processIncomingTransfers()` in `services/fileTransfer.js`, which uses `processFile()` and `Product.upsertFromErp()` to write the same ERP product table used by RPC. Manual imports reach `routes/sync.js` through the storefront gateway.

Run `npm run test:lab3` for the RPC integration test or `npm test` for all labs. The test suite uses a temporary in-memory SQLite database for each lab.
