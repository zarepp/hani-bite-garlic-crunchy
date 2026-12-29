// Prices and the delivery fee live in the database; see lib/pricing.js.
export const products = [
  { id: 'ori', name: 'Ori' },
  { id: 'cheese', name: 'Cheese' },
  { id: 'salted-egg', name: 'Salted Egg' },
];

export function calculateOrder(requestedItems, { prices, deliveryFeeCents }) {
  if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > products.length) {
    throw new Error('invalid_items');
  }

  const seen = new Set();
  const items = requestedItems.map((requested) => {
    const product = products.find((candidate) => candidate.id === requested?.id);
    if (!product || seen.has(product.id) || !Number.isInteger(requested.quantity)
      || requested.quantity < 1 || requested.quantity > 50) {
      throw new Error('invalid_items');
    }
    seen.add(product.id);
    const priceCents = prices[product.id];
    return { ...product, priceCents, quantity: requested.quantity, lineTotalCents: priceCents * requested.quantity };
  });
  const subtotalCents = items.reduce((total, item) => total + item.lineTotalCents, 0);
  return { items, subtotalCents, deliveryFeeCents, totalCents: subtotalCents + deliveryFeeCents };
}
