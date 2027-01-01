# Cart and Checkout

## Status

Next.js storefront cart with Billplz checkout and PostgreSQL order storage when configured.

## Goal

Let a customer select garlic crunch flavors, enter delivery information, and pay through Billplz or cash on delivery (COD).

## Scope and constraints

- Ori, Cheese, and Salted Egg unit prices and the flat delivery fee for non-empty carts are read from the database (`product_prices` and `shop_settings`, in sen). The initial values are MYR 12 per jar and MYR 8 delivery. The combo product (`combo`, one jar of each flavor) is MYR 55 with an MYR 50 promotional price and free delivery; any order containing a `free_delivery` product has a zero delivery fee. See the [promotions spec](../promotions/spec.md).
- Product and cart behavior live in `src/Storefront.jsx`.
- Firebase is used only for authentication; orders are stored in PostgreSQL.
- Guests and signed-in visitors can both check out.
- COD is hidden from the payment methods by `isCodEnabled = false` in `src/Storefront.jsx`. This is UI-only: the checkout API still accepts COD orders.
- Checkout requires valid server configuration, a reachable database with the current schema, and a storefront opened from the configured public origin. Online payment also requires an enabled method and matching active Billplz gateway; COD remains available when gateway retrieval fails.

## Acceptance criteria

1. Selecting a flavor adds one jar and opens the cart drawer.
2. The cart shows only flavors with a positive quantity. Quantity controls add or remove one jar, up to 50 jars per flavor; removing the final jar removes that flavor from the cart.
3. The displayed item count is the sum of jar quantities. Subtotal and delivery fee use the database values. If they cannot be loaded, prices show as unavailable and checkout is disabled. If they change before submission, the server rejects the order with `price_changed` and the page shows the new amounts for the customer to confirm.
4. An empty cart displays its empty state and does not show a delivery fee or checkout form.
5. A non-empty cart collects a name, valid email, phone number, delivery address, and exactly one payment method: FPX or COD. FPX is shown as unavailable when it is disabled, missing, or has no active matching gateway, except that on the Billplz sandbox a collection without an FPX method offers the `billplz` test simulator under FPX. Selecting FPX expands its bank list; exactly one bank is required. Unticking the selected method or collapsing the list clears the selection, and selecting COD closes the list. The order button is disabled while no payment method is selected. The server validates these details and the selected items before accepting an order.
6. The cart can be closed using its close control, by clicking the overlay, or with Escape.
7. The server obtains collection payment methods and available gateways from Billplz, matching a gateway category to the collection method code and caching successful results for at most one hour per server instance. It validates the enabled method and matching active gateway before creating an order, independently calculates prices, and records the order and its related items atomically. It creates a Billplz bill with `reference_1_label=Bank Code` and the selected gateway code in `reference_1`, then redirects to the returned bill URL with `auto_submit=true`. Billplz may fall back to its payment-selection page if the gateway becomes unavailable or is not enabled. Retrieval failures and invalid selections must not create orders or bills.
8. A payment status is recorded only from a validated Billplz callback or a signed redirect. A callback must match the stored bill, collection, and amount; a redirect (which carries no amount) must match the stored bill and collection. A successful payment is never downgraded. A signed redirect with `paid=false` marks the order failed unless its optional `transaction_status` is `pending`; an unpaid callback does so only when `transaction_status` is `failed`.
9. Billplz redirects to `/api/billplz/redirect`, which verifies the X Signature, records the status, and forwards to a dedicated result page. That page shows the stored payment status, never unsigned redirect parameters. Unconfirmed payments must not be presented as successful or retried automatically. A confirmed success clears the matching saved cart and displays a five-character short reference, the full order ID on request, and a way to continue shopping; a confirmed failure keeps the cart available for retry. The short reference is not guaranteed unique. Older return URLs continue to use the storefront flow.
10. Payment status is stored on `orders.payment_status`, not on `order_items`. The status endpoint returns the stored status for a valid order ID.
11. COD changes the action to **Hantar Pesanan**. The server stores the order and items atomically with `payment_method = 'cash_on_delivery'` and `payment_status = 'pending'`, without creating a Billplz bill or a paid-order email. Confirmation explicitly states that payment is due on delivery. A session-scoped request ID makes retries of the same order idempotent; if the response is uncertain, customers must retry with identical details or contact the operator with the reference before placing another order. COD orders require manual operator monitoring in the database.

## Out of scope

- Persisting ordinary cart contents between visits; the pending payment snapshot is kept in session storage.
- Changing catalog items, prices, or delivery policy without an explicit product decision.