import { getDatabase } from '../../../../lib/db.js';
import { getPaymentConfig } from '../../../../lib/payment-config.js';
import { isValidOrderId } from '../../../../lib/order.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request, { params }) {
  const { id } = await params;
  if (!isValidOrderId(id)) {
    return Response.json({ error: 'invalid_order' }, { status: 400 });
  }

  try {
    const config = getPaymentConfig();
    const sql = getDatabase(config.databaseUrl);
    const [order] = await sql`SELECT payment_status FROM orders WHERE id = ${id}`;
    if (!order) return Response.json({ error: 'order_not_found' }, { status: 404 });
    return Response.json({ status: order.payment_status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Order status unavailable:', error.code || error.message);
    return Response.json({ error: 'status_unavailable' }, { status: 503 });
  }
}
