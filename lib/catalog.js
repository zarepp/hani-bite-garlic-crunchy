export const products = [
  { id: 'ori', name: 'Ori', priceCents: 1200 },
  { id: 'cheese', name: 'Cheese', priceCents: 1200 },
  { id: 'salted-egg', name: 'Salted Egg', priceCents: 1200 },
];

export const deliveryFeeCents = 800;

export function calculateOrder(requestedItems) {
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
    return { ...product, quantity: requested.quantity, lineTotalCents: product.priceCents * requested.quantity };
  });
  const subtotalCents = items.reduce((total, item) => total + item.lineTotalCents, 0);
  return { items, subtotalCents, deliveryFeeCents, totalCents: subtotalCents + deliveryFeeCents };
}
