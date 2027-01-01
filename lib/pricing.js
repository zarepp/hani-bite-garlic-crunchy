import { products } from './catalog.js';

export async function getPricing(sql) {
  const rows = await sql`
    SELECT product_id, price_cents, free_delivery,
      CASE WHEN promo_price_cents IS NOT NULL
        AND (promo_starts_at IS NULL OR promo_starts_at <= now())
        AND (promo_ends_at IS NULL OR promo_ends_at > now())
      THEN promo_price_cents END AS promo_price_cents
    FROM product_prices`;
  const [settings] = await sql`SELECT delivery_fee_cents FROM shop_settings`;
  const prices = {};
  const regularPrices = {};
  const freeDelivery = [];
  for (const row of rows) {
    prices[row.product_id] = row.promo_price_cents ?? row.price_cents;
    regularPrices[row.product_id] = row.price_cents;
    if (row.free_delivery) freeDelivery.push(row.product_id);
  }
  if (!settings || products.some((product) => !product.optional && !Object.hasOwn(prices, product.id))) {
    throw new Error('pricing_unavailable');
  }
  return { prices, regularPrices, freeDelivery, deliveryFeeCents: settings.delivery_fee_cents };
}
