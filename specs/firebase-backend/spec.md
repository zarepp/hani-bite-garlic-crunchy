# Backend and Payments

## Status

The Next.js application uses Firebase Authentication for identity, PostgreSQL for orders, and Billplz for hosted payments. The `firebase-backend` directory name is retained for existing links; Firestore, Firebase Cloud Functions, App Check, and Firebase email extensions are not part of the current checkout.

A Billplz sandbox payment has been tested through a public HTTPS tunnel: the callback was accepted and the stored order status changed from `pending` to `succeeded`. Production payments and every possible callback outcome are not verified by that test.

## Goal

Create orders with server-calculated prices, redirect customers to Billplz, and record payment outcomes from validated callbacks.

## Architecture and data

- The storefront and API routes run on Next.js and are intended for Vercel. Firebase Authentication is optional for checkout and does not create PostgreSQL user profiles or associate orders with Firebase accounts.
- PostgreSQL `orders` stores customer and delivery details, an item snapshot, totals in MYR cents, Billplz identifiers, timestamps, and `payment_status`. Each order has related `order_items` rows with product name, quantity, unit price, and line total snapshots. `order_items.order_id` references `orders.id` and cascades on deletion.
- The numbered SQL files in [`db/migrations/`](../../db/migrations/README.md) create the tables and relationship and backfills item rows from existing order snapshots. Apply them in order while checkout is paused when upgrading an existing installation.
- The database status values are `creating`, `pending`, `succeeded`, `failed`, and `creation_failed`. They represent payment processing, not a separate fulfillment or shipping lifecycle.

## Acceptance criteria

1. `GET /api/checkout` checks the payment configuration, public host, and required database tables before enabling checkout. It does not prove that Billplz credentials or callback delivery work.
2. `POST /api/checkout` accepts requests only from the configured public HTTPS origin, validates customer details and cart quantities, and calculates totals from database prices and delivery fee. It stores the order and item rows in one transaction before requesting a Billplz bill.
3. An order starts as `creating`. Once a valid Billplz bill is saved, it becomes `pending` and the browser redirects to the hosted URL. An uncertain bill-creation or storage outcome remains `creating` for operator reconciliation; `creation_failed` is retained for existing records.
4. `POST /api/billplz/callback` accepts form-encoded callbacks only after validating their X-Signature, bill ID, collection, amount, and paid fields. A paid callback must also have a matching paid amount. The callback must match an existing order's Billplz bill, collection, and total.
5. A valid paid callback sets `orders.payment_status` to `succeeded`. An unpaid callback with `transaction_status=failed` sets it to `failed`; another unpaid callback leaves the status unchanged. `GET /api/billplz/redirect` also records the status from a redirect with a valid X Signature: paid is `succeeded`, unpaid is `failed` (unless `transaction_status=pending`). Repeated callbacks cannot downgrade `succeeded`.
6. The customer return URL alone does not establish payment success. `GET /api/orders/[id]` returns the stored payment status, and the storefront polls it after the customer returns.
7. The database, Billplz API key, and X-Signature key remain server-side. The browser is redirected to Billplz rather than collecting bank or card credentials.
8. Configure `DATABASE_URL`, `BILLPLZ_SECRET_KEY`, `BILLPLZ_X_SIGNATURE_KEY`, `BILLPLZ_COLLECTION_ID`, `BILLPLZ_API_BASE_URL`, and `BILLPLZ_PUBLIC_BASE_URL` as described in the [project README](../../README.md). Enable X-Signature callbacks in Billplz and use matching sandbox or production settings.
9. For local checkout, expose the server through a public HTTPS tunnel, set the public base URL to that exact origin, restart the server, and open the storefront through the tunnel. Billplz must be able to reach `/api/billplz/callback`.

## Operational decisions

- Define privacy, retention, and access policies for stored customer data before accepting real orders.
- Decide on a fulfillment lifecycle, staff order management, cancellation, and refund handling before implementing them. Operator notifications are described in the [email spec](../email-sendout/spec.md).

## Out of scope

- Firestore order storage, Firebase-triggered order emails, and Cloud Functions checkout.
- Order history, inventory management, shipping-provider integration, and automated refunds.
- Treating a client-side redirect as proof of payment.
