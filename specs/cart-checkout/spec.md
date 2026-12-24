# Cart and Checkout

## Status

Next.js storefront cart with Billplz checkout and PostgreSQL order storage when configured.

## Goal

Let a customer select garlic crunch flavors, enter delivery information, and pay through Billplz.

## Scope and constraints

- Ori, Cheese, and Salted Egg are MYR 12 per jar, with a flat MYR 8 delivery fee for non-empty carts.
- Product and cart behavior live in `src/Storefront.jsx`.
- Firebase is used only for authentication; orders are stored in PostgreSQL.
- Guests and signed-in visitors can both check out.
- Checkout is unavailable without valid server configuration, a reachable database, and a storefront opened from the configured public origin.

## Acceptance criteria

1. Selecting a flavor adds one jar and opens the cart drawer.
2. The cart shows only flavors with a positive quantity. Quantity controls add or remove one jar, up to 50 jars per flavor; removing the final jar removes that flavor from the cart.
3. The displayed item count is the sum of jar quantities. Subtotal uses MYR 12 per jar and a flat MYR 8 delivery fee for non-empty carts.
4. An empty cart displays its empty state and does not show a delivery fee or checkout form.
5. A non-empty cart collects a name, valid email, phone number, and delivery address. The server validates these details and the selected items before accepting an order.
6. The cart can be closed using its close control, by clicking the overlay, or with Escape.
7. The server validates items and calculates prices independently of the browser, records the order and its related items atomically, then creates a Billplz bill and redirects to its hosted page.
8. A payment is marked successful only after a validated Billplz callback matches the stored bill, collection, and amount. Repeated callbacks do not downgrade a successful payment. A signed unsuccessful callback marks the order failed only when its transaction status is `failed`; other unpaid callbacks leave the status unchanged.
9. After returning from Billplz, the cart is restored from session storage while the app checks the stored payment status. Unconfirmed payments must not be presented as successful or retried automatically. A confirmed success clears the cart and displays a five-character short reference, the full order ID on request, and a way to continue shopping; a confirmed failure leaves the cart available for retry. The short reference is not guaranteed unique.
10. Payment status is stored on `orders.payment_status`, not on `order_items`. The status endpoint returns the stored status for a valid order ID.

## Out of scope

- Persisting ordinary cart contents between visits; the pending payment snapshot is kept in session storage.
- Changing catalog items, prices, or delivery policy without an explicit product decision.