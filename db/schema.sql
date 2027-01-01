DO $schema$
BEGIN

-- Prices are in sen. The seed rows never overwrite prices edited later.
CREATE TABLE IF NOT EXISTS product_prices (
  product_id text PRIMARY KEY,
  price_cents integer NOT NULL CHECK (price_cents > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO product_prices (product_id, price_cents)
VALUES ('ori', 1200), ('cheese', 1200), ('salted-egg', 1200)
ON CONFLICT (product_id) DO NOTHING;

-- A promotion applies while now() is inside its optional window; free_delivery waives the delivery fee
-- for any order containing the product.
ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS promo_price_cents integer;
ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS promo_starts_at timestamptz;
ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS promo_ends_at timestamptz;
ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS free_delivery boolean NOT NULL DEFAULT false;
ALTER TABLE product_prices DROP CONSTRAINT IF EXISTS product_prices_promo_check;
ALTER TABLE product_prices ADD CONSTRAINT product_prices_promo_check CHECK (
  promo_price_cents IS NULL OR (promo_price_cents > 0 AND promo_price_cents < price_cents
    AND (promo_starts_at IS NULL OR promo_ends_at IS NULL OR promo_ends_at > promo_starts_at)));
INSERT INTO product_prices (product_id, price_cents, promo_price_cents, free_delivery)
VALUES ('combo', 5500, 5000, true)
ON CONFLICT (product_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS shop_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  delivery_fee_cents integer NOT NULL CHECK (delivery_fee_cents >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO shop_settings (delivery_fee_cents) VALUES (800)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_phone text NOT NULL,
  delivery_address text NOT NULL,
  items jsonb NOT NULL,
  subtotal_cents integer NOT NULL,
  delivery_fee_cents integer NOT NULL,
  total_cents integer NOT NULL,
  payment_status text NOT NULL CHECK (payment_status IN ('creating', 'pending', 'succeeded', 'failed', 'creation_failed')),
  payment_method text NOT NULL DEFAULT 'billplz' CHECK (payment_method IN ('billplz', 'cash_on_delivery')),
  billplz_bill_id text UNIQUE,
  billplz_bill_url text,
  billplz_collection_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'billplz';
ALTER TABLE orders ALTER COLUMN billplz_collection_id DROP NOT NULL;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('billplz', 'cash_on_delivery'));

CREATE TABLE IF NOT EXISTS order_items (
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id text NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents integer NOT NULL CHECK (line_total_cents = quantity * unit_price_cents),
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE IF NOT EXISTS email_jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('order_confirmation', 'payment_confirmation', 'operator_paid_order')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'uncertain', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, kind)
);

ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_kind_check;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_kind_check
  CHECK (kind IN ('order_confirmation', 'payment_confirmation', 'operator_paid_order'));
ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_status_check;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_status_check
  CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'uncertain', 'cancelled'));

UPDATE email_jobs SET status = 'cancelled', last_error = 'customer_email_disabled', updated_at = now()
WHERE kind IN ('order_confirmation', 'payment_confirmation') AND status = 'pending';

ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_operator_only_pending_check;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_operator_only_pending_check
  CHECK (kind = 'operator_paid_order' OR status <> 'pending');

CREATE INDEX IF NOT EXISTS email_jobs_dispatch_idx ON email_jobs (status, next_attempt_at);

INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price_cents, line_total_cents)
SELECT orders.id, item->>'id', item->>'name', (item->>'quantity')::integer,
  (item->>'priceCents')::integer, (item->>'lineTotalCents')::integer
FROM orders
CROSS JOIN LATERAL jsonb_array_elements(orders.items) AS item
ON CONFLICT (order_id, product_id) DO NOTHING;

END;
$schema$;
