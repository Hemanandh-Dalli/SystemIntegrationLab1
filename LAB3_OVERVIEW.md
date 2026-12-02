# Lab 3 overview

Lab 3 makes the ERP the source of truth for stock and purchase orders. The web shop presents the catalog and collects a cart. When the shop needs current product information or wants to place an order, it calls a named procedure in the ERP over HTTP.

## What happens during shopping and checkout

- **Browsing.** The home page and product catalog fetch current stock from the ERP when they load. Products show **In Stock** or **Out of Stock**. The shop retrieves the catalog in one request and does not cache stock. A product page left open shows the quantities from when it loaded.
- **Adding to the cart.** The cart records the quantity the customer wants. Adding a product to the cart does not reserve units. The available quantity may change while the customer is shopping.
- **Checkout.** The shop sends the product IDs, quantities, and authenticated customer identity to the ERP. The ERP checks the latest stock and prices, creates a purchase order, and reduces stock together. A successful checkout displays the ERP's order number and the order appears in order history with status **Pending**.
- **Insufficient stock.** If any item is short, the ERP rejects the purchase, gives the available and requested quantities, and leaves stock and orders unchanged. The customer can adjust the cart and try again.
- **Service interruption.** The shop retries temporary ERP failures. If it still cannot confirm checkout, it keeps the cart. Retrying with the same cart and customer can recover an order number if the ERP already saved the purchase.

Lab 2 imports and administrator product updates now write to the ERP's catalog. The next catalog request shows their effect. Existing products, customer accounts, and orders are carried forward in the same SQLite file.

## Run the lab

Use Node.js 24 or later. If dependencies are missing, run `npm install` from the project directory. Then open two terminals in that directory.

**Terminal 1**

```powershell
npm run start:erp
```

**Terminal 2**

```powershell
npm start
```

Open [the product catalog](http://localhost:3000/products.html) and sign in with `john@email.com` and `password123`.

1. Note the quantity of an in-stock product, add one unit to the cart, and check out. Record the order number. Reload the catalog and verify that the quantity dropped by one, then check that the same order appears in **My Orders**.
2. Add an in-stock product to the cart and increase the quantity above the amount available. Check out and verify that the ERP explains the shortage. Reload the catalog and verify that the failed order did not deduct any units.
3. Stop Terminal 1 with Ctrl+C and reload the catalog. The storefront reports that the ERP is unavailable. Restart the ERP and reload to see stock again.

Run `npm run test:lab3` to verify live stock, rollback, competing checkouts, retry after commit, and ERP unavailability. See [Lab 3 execution flow](LAB3_EXECUTION_FLOW.md) for the files, functions, and RPC paths.
