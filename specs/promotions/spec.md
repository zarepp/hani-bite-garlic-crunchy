# Promotions: Promotional Prices and Free Delivery

## Status

Partly implemented for the first promotion: a **Combo Semua Perisa** product (one jar of each flavor) at RM55 with an RM50 promotional price and free delivery. The schema has `promo_price_cents`, optional `promo_starts_at`/`promo_ends_at` and a per-product `free_delivery` flag on `product_prices`; `getPricing` returns the active and regular prices and the free-delivery product ids, and `calculateOrder` applies them. The storefront shows the struck-through regular price and "Percuma" delivery. Not yet done: order snapshots of the regular price and waived fee, a threshold-based waiver, and the threshold hint. Originally, prices were a single `price_cents` per product in `product_prices`, and the delivery fee is a flat `delivery_fee_cents` in `shop_settings` (`lib/pricing.js`, the `db/migrations/` files). Items marked **Needs input** wait on details from the business owner; do not guess them.

## Goal

Let the shop run time-limited promotional prices on selected products and waive the delivery fee when an order qualifies, with the server remaining the only authority on what a customer is charged.

## Scope and constraints

- Prices stay in sen and are read from the database. The browser never decides a price, discount or fee.
- A promotion is optional per product. Without an active promotion the regular price applies, as today.
- Checkout keeps rejecting orders whose displayed total no longer matches the server's (`price_changed`), now including promotions and the waiver.
- Malaysian consumer rules apply: displayed prices must be accurate and not misleading, and a "was" price must be a price actually charged. Show the promotion period and any conditions clearly.
- Existing orders are never recalculated. Each order keeps a snapshot of what was charged.

## Proposed data model

- `product_prices`: add nullable `promo_price_cents` (must be positive and lower than `price_cents`), `promo_starts_at` and `promo_ends_at`. A promotion is active when now falls inside the window. A check constraint requires all three to be set together and the end to be after the start.
- `shop_settings`: add nullable `free_delivery_threshold_cents` (and/or `free_delivery_min_jars`); null means no waiver. Optionally add `free_delivery_starts_at` and `free_delivery_ends_at` if the waiver is also time-limited.
- `orders` / `order_items`: store the regular unit price, the charged unit price and the delivery fee waived, so receipts and reconciliation stay correct after prices change. Existing rows are backfilled with the regular price and no waiver.
- `getPricing` returns, per product, the regular price, the active promo price (if any) and its end time, plus the delivery fee and waiver rule. `validateOrder` uses the active price and applies the waiver, and the result is the single source for the total.

## Acceptance criteria

1. **Promo price:** a product with an active promotion is priced at the promo price in the cart, the order total and the Billplz bill amount. Outside the window it reverts automatically with no deployment.
2. **Display:** the flavor card and cart show the promo price with the regular price struck through and the end date. A product without a promotion looks unchanged. Prices show as unavailable if pricing cannot be loaded, as today.
3. **Delivery waiver:** when the cart meets the waiver rule, the delivery fee shows as waived (for example "RM8.00 percuma"), the total excludes it, and the server applies the same rule. When the cart no longer qualifies, the fee returns.
4. **Threshold hint:** when a waiver rule exists and the cart does not yet qualify, the cart shows how much more is needed to qualify.
5. **Server authority:** the server recomputes the total from database values at submission and returns `price_changed` with the new amounts if it differs from the browser's total, including when a promotion starts or ends mid-checkout.
6. **Snapshots:** every order stores the regular price, charged price and waived fee per item and per order. Payment amount checks in the Billplz callback still match the stored total.
7. **Boundaries:** a promo price at or above the regular price, a missing end date, or an inverted window is rejected by the schema. Overlapping or duplicate promotions for one product are not possible because there is one promotion per product row.
8. **Tests:** cover active, expired and not-yet-started promotions; the waiver at, below and above the threshold; a promotion ending between page load and submission; and backfilled legacy orders.
9. **Docs:** update `specs/cart-checkout/spec.md` (pricing and totals), the README setup notes, and the schema upgrade notes.

## Future planning: flash-sale popup

- Consider a dismissible storefront popup to highlight an active flash-sale promotion.
- The popup must use the same server-provided promotion details as product pricing, and must not advertise a promotion outside its active window.
- **Needs input before implementation:** when and how often the popup appears, whether dismissal is remembered, its call to action, and approved copy and design.

## Decisions needed before implementation

- **Needs input:** the combo's promotion dates (none are set, so the RM50 price is currently open-ended), the final product copy (the combo uses `src/assets/images/combo.jpg`). Note that RM55 regular / RM50 promo is above the RM36 price of three separate jars.
- **Needs input:** the free-delivery rule: minimum order value (RM) or minimum number of jars, whether it applies to all orders or only during a promotion period, and any region limits.
- Whether a promotion can combine with the free-delivery waiver (the default here is yes) and whether the threshold is measured before or after the promotional discount (the default here is after).
- How the owner will manage promotions: direct database edits, or a future admin page (out of scope here).
- Promotion wording and conditions for the storefront, in Malay.

## Out of scope

- Discount codes, vouchers, bundles, loyalty points and per-customer limits.
- An admin interface for editing prices or promotions.
- Tax calculation, refunds logic changes, and marketing channels.
