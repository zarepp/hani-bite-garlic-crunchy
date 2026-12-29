# Email Sendout

## Status

Implemented using Nodemailer and a PostgreSQL queue. A successful payment callback attempts the operator email immediately; there is no scheduled dispatcher. SMTP credentials, a verified sender, and an operator recipient must be configured before email can be sent. A protected endpoint remains available for manual recovery.

## Goal

Notify the operator of a confirmed paid order so it can be fulfilled.

## Scope and constraints

- Send only to the configured `OPERATOR_EMAIL`, not to the customer's checkout or Firebase email address.
- Queue a notification only when a validated Billplz callback first marks the order `succeeded`. The customer return URL alone is not proof of payment.
- Use server-side Nodemailer with an SMTP provider compatible with Vercel. PostgreSQL `orders.payment_status` remains the authoritative payment status.
- Dispatch only the paid order's notification during its callback; do not send unrelated queued jobs or run a schedule.

## Acceptance criteria

1. A paid-order email identifies the order and includes the purchased items, quantities, prices, delivery fee, total in MYR, and customer name, email, phone, and delivery address needed for fulfillment.
2. No email is queued for checkout creation, unpaid or failed payments, invalid or unmatched callbacks or redirects, or an unpaid customer redirect. A signed paid redirect that arrives before the callback queues the job, and the callback sends it. Repeated paid callbacks do not create duplicate jobs.
3. Message content comes from stored server-side order data. Provide a plain-text message; if HTML is also used, escape customer-supplied values. Do not include passwords, payment credentials, or payment links.
4. Persist the operator notification job in PostgreSQL in the same transaction as the first transition to `succeeded`. SMTP delivery happens outside the transaction. An enqueue failure is surfaced so the callback can be retried without losing the notification.
5. Attempt the paid order's email in the callback after the payment transaction commits. Record attempts and bounded backoff for explicit transient SMTP rejections; retry eligible pending jobs only on a repeated paid callback or authorized manual dispatch. Expose permanently failed or uncertain deliveries for investigation without rolling back an already saved payment.
6. Prevent concurrent workers from intentionally sending the same notification twice. SMTP may accept a message before a worker crashes or times out, so exactly-once delivery cannot be guaranteed; uncertain outcomes require provider review before any manual retry.
7. Keep SMTP credentials, sender, operator recipient, and the manual recovery secret server-side. Validate required configuration and use an encrypted SMTP connection with certificate verification. Missing or invalid configuration must be visible to operators.
8. Treat SMTP acceptance as submission to the provider, not proof of inbox delivery. Logs and operational records must not expose credentials, message bodies, or customer details unnecessarily.
9. Pending legacy customer-email jobs are cancelled by the schema migration, and the new dispatcher ignores all legacy customer-email jobs. Pause the old dispatcher and wait for in-flight sends before migration; previously sent mail cannot be recalled.
10. Tests use a mock or local mail transport and cover unpaid, failed, invalid, duplicate, and successful callbacks; the operator recipient and fulfillment details; legacy jobs; configuration; and delivery failures. No real email is required for automated tests.

## Operational decisions

- Select an SMTP provider, verified sender address and domain, authorized operator recipient, and production credentials.
- Monitor delivery failures, pending jobs, and uncertain deliveries and arrange manual recovery when needed.
- Approve message language and the privacy/retention policy for notification records.

## Out of scope

- Customer order or payment emails, marketing campaigns, newsletters, or mailing-list subscriptions.
- An order-management interface or automatic notification of historical paid orders.
- Assuming a provider has delivered an email merely because SMTP accepted it.
