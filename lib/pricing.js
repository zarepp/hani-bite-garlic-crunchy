import { products } from './catalog.js';

export async function getPricing(sql) {
  const rows = await sql`SELECT product_id, price_cents FROM product_prices`;
  const [settings] = await sql`SELECT delivery_fee_cents FROM shop_settings`;
  const prices = Object.fromEntries(rows.map((row) => [row.product_id, row.price_cents]));
  if (!settings || products.some((product) => !Object.hasOwn(prices, product.id))) {
    throw new Error('pricing_unavailable');
  }
  return { prices, deliveryFeeCents: settings.delivery_fee_cents };
}
