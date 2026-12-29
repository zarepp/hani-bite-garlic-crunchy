# Hani Bite Garlic Crunchy

A Next.js storefront for Hani Bite Garlic Crunchy.

## Run locally

Use Node.js 20.9 or newer:

```sh
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and fill in the Firebase web app settings from Firebase Console → Project settings → Your apps. Enable **Google** and **Email/Password** in Firebase Console → Authentication → Sign-in method. Add `localhost` and your Vercel domain to Authentication → Settings → Authorized domains.

Open the local URL printed by Next.js (usually http://localhost:3000). Restart the dev server after changing environment variables.

## Build and deploy

Run `npm run build` to build the production application and `npm start` to serve it locally.

To prepare a Vercel deployment:

1. Commit and push the application changes to the deployment branch, then import the repository into Vercel. Vercel detects Next.js and uses the default build settings. Git deployments only include committed files.
2. In Vercel **Project Settings → Environment Variables**, add the following to the intended environment:
   - Public browser configuration: `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, and `NEXT_PUBLIC_FIREBASE_APP_ID`.
   - Server configuration: `DATABASE_URL`, `BILLPLZ_SECRET_KEY`, `BILLPLZ_X_SIGNATURE_KEY`, `BILLPLZ_COLLECTION_ID`, `BILLPLZ_API_BASE_URL`, `BILLPLZ_PUBLIC_BASE_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, and `OPERATOR_EMAIL`. Set `CRON_SECRET` as well if manual email recovery is needed. Store credentials and `CRON_SECRET` as Vercel Secrets; never put them in `NEXT_PUBLIC_` variables or commit them.
3. Set `BILLPLZ_PUBLIC_BASE_URL` to the deployment's stable public HTTPS origin, not a local ngrok tunnel. Checkout only works when the storefront is opened at this exact origin; other aliases and preview URLs require their own matching configuration. Add that domain to Firebase Authentication's authorized domains and enable the required sign-in methods.
4. Configure the database, Billplz, and email as described below, then deploy or redeploy. Set variables separately for Production and Preview; use an isolated database and sandbox Billplz credentials for testing rather than production customer data or credentials.

Use the Billplz sandbox URL and sandbox credentials until you are ready for real payments. For production, switch the API URL, collection, and keys together to their production counterparts. Local environment files are excluded from Vercel uploads; configure values in Vercel rather than relying on `.env.local`.

The storefront, Firebase sign-in, and in-memory cart are available. Checkout uses Billplz and PostgreSQL after the server settings below are configured. The cart does not persist between visits, except while a payment is being checked. The app does not use Firestore.

For local authentication testing, run the Firebase Authentication emulator on port 9099 and set `NEXT_PUBLIC_USE_FIREBASE_AUTH_EMULATOR=true` in `.env.local`. If the emulator uses a different address, set `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL` as well. Leave emulator mode unset or false for Vercel and normal Firebase Authentication. Emulator users are separate from live users.

The old local `functions/` directory and ignored environment files may still contain previous Firebase/Billplz settings. They are retained to avoid deleting local work and secrets, are not used by the Next.js app, and are excluded from Vercel uploads. Do not commit credentials.

## Billplz checkout

1. Provision a PostgreSQL database accessible from Vercel and apply [`db/schema.sql`](db/schema.sql), for example with `psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f db/schema.sql`. The file is one PostgreSQL `DO` statement for SQL editors that limit statements per execution; it still performs multiple database operations and does not avoid usage quotas. Use a database connection with TLS as recommended by your provider. For an existing installation, pause checkout while applying the script and deploying the updated app; the script backfills order items from existing order snapshots.
2. Set `DATABASE_URL`, `BILLPLZ_SECRET_KEY`, `BILLPLZ_X_SIGNATURE_KEY`, and `BILLPLZ_COLLECTION_ID` in `.env.local` and in Vercel's server environment variables. Do not use the `NEXT_PUBLIC_` prefix for these values. Enable X-Signature callbacks in your Billplz account.
3. Set `BILLPLZ_PUBLIC_BASE_URL` to the exact public HTTPS origin of the app, without a path. Set `BILLPLZ_API_BASE_URL` to `https://www.billplz-sandbox.com/api/v3` for sandbox; production requires the production URL and production credentials.
4. For local testing, expose the Next.js server through an HTTPS tunnel, set `BILLPLZ_PUBLIC_BASE_URL` to the tunnel origin, restart the server, and **open the storefront through that same origin**. Next.js permits this configured host for development connections. Billplz must be able to reach `/api/billplz/callback`. Restart or redeploy after changing environment variables.

Enable FPX for the Billplz collection. Customers choose FPX or COD in the cart; for FPX they also select a bank. The server matches gateway categories to collection method codes and caches successful Billplz responses for up to one hour per server instance. FPX is shown as unavailable if it is missing, disabled, or has no active matching gateway. The one exception is the sandbox: if the collection has no FPX method, the `billplz` method's test simulator (`BP-FKR01`) is offered under FPX. The server sends the gateway code when creating the bill and opens the returned URL with `auto_submit=true`. Billplz may show its payment-selection page if the gateway becomes unavailable or is not enabled.

The server validates the cart and calculates prices from the `product_prices` and `shop_settings` tables, saves order and delivery details in PostgreSQL, creates a Billplz bill, and records the payment status only from a validated callback or a signed redirect. A failed payment often sends no failure status in the callback, so it is detected from the redirect (`/api/billplz/redirect`); enable X Signature for the redirect in Billplz. Each `orders` row has related `order_items` rows; its `items` JSON retains the original checkout snapshot for compatibility. Prices and names are snapshots, not foreign keys to the app's catalog, and Firebase accounts are not stored in PostgreSQL. After returning from Billplz, a result page checks the stored status and shows a confirmation or failure; until a signed redirect or callback has been processed, payment remains unconfirmed. Checkout stays disabled if configuration or database access is missing; COD remains available if Billplz gateway retrieval fails. Orders can be viewed in the database; an order-management interface is not yet implemented. Set an appropriate retention and access policy for customer data before accepting real orders.

Customers may select cash on delivery (COD) instead. These orders have `payment_method = 'cash_on_delivery'`, `payment_status = 'pending'`, and no Billplz bill or paid-order email. The operator must monitor PostgreSQL for COD orders, for example `SELECT * FROM orders WHERE payment_method = 'cash_on_delivery' ORDER BY created_at DESC`, and arrange fulfillment and payment collection manually; there is no COD notification or management interface. If the customer receives an uncertain result, they should retry with the same details in the same browser session or contact the operator with the displayed reference before creating another order. Apply the updated schema before deploying this version; existing orders are backfilled as `billplz`.

## Prices and delivery fee

Both are stored in sen (`1200` = RM 12.00). Edit them in the database; the page shows the new values on the next load, with no redeploy:

```sql
UPDATE product_prices SET price_cents = 1500, updated_at = now() WHERE product_id = 'ori'; -- or 'cheese', 'salted-egg'
UPDATE shop_settings SET delivery_fee_cents = 1000, updated_at = now();
```

Re-running `db/schema.sql` keeps edited values. Product names, images, and descriptions remain in the code. Apply the schema before deploying, otherwise prices show as unavailable and checkout is disabled. Past orders keep the amounts they were placed with.

## Operator order emails

When a validated Billplz callback confirms payment, the app records a notification job and immediately attempts to send a plain-text email to the operator. It includes the order, customer contact, and delivery details needed for fulfillment. The app does not email customers. Mail transport is independent of payment processing, so an SMTP outage does not undo a saved payment.

1. Before upgrading an installation with the earlier customer-email implementation, pause checkout and disable the old dispatcher; wait for any in-flight sends to finish. Apply the updated schema and deploy the new app before re-enabling dispatch. The migration cancels pending legacy customer-email jobs and prevents new ones from being queued; old jobs already marked `sending` or `uncertain` need operator review and are ignored by the new dispatcher. Previously sent mail cannot be recalled. Existing successful orders are not notified retroactively.
2. Select an SMTP provider that permits connections from Vercel and verify the sender domain. Set server-only `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (a single sender email address), and `OPERATOR_EMAIL` (a single authorized recipient). Use port 465 for implicit TLS or a STARTTLS-capable port such as 587. Set the same values in Vercel; redeploy after changing them.
3. There is no email schedule. If delivery cannot be attempted or an explicit temporary SMTP rejection occurs, the job remains pending. A repeated validated paid callback can retry it after its backoff; otherwise an operator must investigate and retry manually. For manual recovery, set a private `CRON_SECRET` of at least 32 characters and call `/api/cron/email` with `Authorization: Bearer <CRON_SECRET>`. This protected endpoint processes up to 25 eligible pending jobs per call and is not scheduled.
4. Monitor logs and `email_jobs` for `pending`, `sending`, `sent`, `failed`, `uncertain`, and legacy `cancelled` jobs. `sent` means SMTP accepted the message, not that it reached the inbox. Explicit temporary SMTP rejections may be retried up to five attempts with backoff; permanent rejections are marked failed. Timeouts and unknown outcomes become `uncertain`; interrupted `sending` jobs are marked `uncertain` by a later dispatch after 10 minutes. Check the provider before manually requeueing an uncertain job to avoid duplicates.

Missing SMTP settings or operator address leave the notification pending and log an error; they do not reverse a successful payment. A valid `CRON_SECRET` is needed only for manual recovery. If bill creation or saving the bill fails after a request to Billplz, the order may remain `creating`. Check the Billplz dashboard and server logs for the order and bill before recovery or another payment attempt; do not blindly create another bill.

## Feature specifications

Feature specifications are under [`specs/`](specs/README.md). The backend specification retains its historical directory name but describes the current Next.js, PostgreSQL, and Billplz setup.
