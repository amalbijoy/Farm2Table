# Farm2Table

> Static farm-to-consumer ordering interface prototype.

## Overview

Farm2Table demonstrates a lightweight shopping flow with farmer listings, product browsing, cart state, mock checkout, delivery-status UI, and a farmer dashboard.

The implementation is intentionally client-side. Product and farmer records are sample data, cart/order state is stored in browser LocalStorage, and there is no production backend, payment service, or server-side inventory.

## Features

- Product and farmer listings
- Client-side cart management
- Quantity controls
- Mock checkout and order-bound payment flow (`payment.html?orderId=...`)
- Order status and cancellation prototype
- Delivery-status UI
- Farmer login/dashboard pages (with dynamically computed Weekly Profit from the 7-day sales chart data, version-pinned Chart.js with SHA-384 SRI, and an offline chart fallback)
- Responsive HTML/CSS/JavaScript interface
- Unique order IDs generated with `crypto.randomUUID()` when available, with a collision-safe timestamp/counter fallback, plus safe snapshot binding for legacy orders without an ID

## Data validation and tests

Run the syntax, data-consistency, and automated frontend checks with Node.js:

```bash
node --check app.js
node tests/validate_data.mjs
node --test tests/app.test.mjs
```

The checks verify that product and farmer IDs are unique, farmer names are unique across all farmer records with valid product-to-farmer references, local asset and image references exist, HTML pages include baseline viewport/accessibility markup, cart and checkout totals stay accurate, `localStorage` corruption and order rendering stay safe against crashes/XSS, checkout creates unique order IDs and binds `payment.html` via `?orderId=...` (and safe snapshots for legacy orders without IDs) so payment charges only the exact displayed pending order and refuses/refreshes if it was cancelled, paid, removed, or modified, and the farmer dashboard dynamically matches Weekly Profit to its 7-day sales array, loads Chart.js from a version-pinned CDN URL with SHA-384 SRI (`crossorigin="anonymous"`), and handles offline chart loading and stock updates cleanly.

The sample catalogue uses unique IDs (including separate IDs for Apples and Watermelon) and distinct farmer names for all 14 farmer records.

## Run locally

Serve the repository with a simple static server:

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000/
```

## Data and limitations

Names, prices, images, ratings, delivery states, and order information are sample/prototype data.

Unavailable products appear in the cart with a removal button. Remove them individually to resume checkout. The payment screen shows product names and quantities, so an equal-price substitution is visible before a second payment attempt. Delivery updates when another tab changes an order. If you click an outdated cancellation button, review the refreshed order before retrying.

Checkout, payment, cancellation and history clearing use the same Web Lock across tabs, with an IndexedDB transaction as a fallback. The order list stays in local storage. If neither coordination mechanism is available, order changes stop. Payment is disabled for missing or completed orders.

All payments and refunds are simulated in the browser. If storage fails during checkout, retry with the same cart. The saved checkout ID lets the app resume the pending order after a reload.

Cart edits preserve an unfinished checkout. Restore the same products and quantities in any order to resume it, or cancel the pending order before checking out with different items. If another tab already completed payment, editing the cart starts a separate purchase after review. Payment requires a nonempty order with known products and a positive total. For legacy orders without IDs, the app checks the whole stored row. If identical rows make a selection ambiguous and the history changes, review the refreshed list before acting.

If you cancel that pending order, the first checkout attempt releases its old ID and leaves your items in the cart. Review the cart and click Checkout again to create a separate order. If cancellation cannot read order history, it leaves the order unchanged and prompts you to retry.

Clearing history also retires any matching checkout ID before removing the order. The next checkout still requires review. Cart writes stop if any stored item is invalid, and order changes stop if multiple records share an ID. A payment link with an empty or repeated order ID disables payment. Only a visit without an order ID can select the latest pending order automatically.

Unpaid orders can be cancelled before payment. Paid orders can be cancelled for up to four hours from the recorded payment time, including the four-hour mark. Older paid orders without a verifiable timestamp remain visible with cancellation disabled.

## Development

GitHub Actions runs `node --check app.js`, `node tests/validate_data.mjs`, and `node --test tests/app.test.mjs`.

## Roadmap

- Modular client-side modules
- Accessibility and responsive-design testing
- Backend API
- Authentication
- Server-side orders and inventory
- Real delivery/payment integration

## License

See [LICENSE](LICENSE).
