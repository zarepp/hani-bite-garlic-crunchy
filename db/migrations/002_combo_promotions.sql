DO $migration$
BEGIN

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

END;
$migration$;
