import { randomUUID } from 'node:crypto';
import { getDatabase } from '../../../lib/db.js';
import { billplzMobile, validateOrder } from '../../../lib/order.js';
import { getPaymentConfig, matchesPublicHost } from '../../../lib/payment-config.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function unavailable() {
  return Response.json({ error: 'checkout_unavailable' }, { status: 503 });
}

export async function GET(request) {
  try {
    const config = getPaymentConfig();
    if (!matchesPublicHost(request, config.publicOrigin)) return unavailable();
    const sql = getDatabase(config.databaseUrl);
    await sql`SELECT orders.id, orders.payment_status, orders.billplz_bill_id, order_items.order_id, email_jobs.id
      FROM orders LEFT JOIN order_items ON order_items.order_id = orders.id
      LEFT JOIN email_jobs ON email_jobs.order_id = orders.id LIMIT 0`;
    return Response.json({ available: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Checkout unavailable:', error.code || error.message);
    return unavailable();
  }
}

export async function POST(request) {
  const origin = request.headers.get('origin');
  if (!origin) {
    return Response.json({ error: 'invalid_origin' }, { status: 403 });
  }

  let config;
  let sql;
  let bill;
  let billUrl;
  try {
    config = getPaymentConfig();
    sql = getDatabase(config.databaseUrl);
  } catch (error) {
    console.error('Checkout configuration unavailable:', error.message);
    return unavailable();
  }
  if (origin !== config.publicOrigin || !matchesPublicHost(request, config.publicOrigin)) {
    return Response.json({ error: 'invalid_origin' }, { status: 403 });
  }

  let order;
  try {
    if (Number(request.headers.get('content-length')) > 8192) throw new Error('invalid_order');
    const text = await request.text();
    if (text.length > 8192) throw new Error('invalid_order');
    order = validateOrder(JSON.parse(text));
  } catch {
    return Response.json({ error: 'invalid_order' }, { status: 400 });
  }

  const orderId = randomUUID();
  try {
    await sql.begin(async (transaction) => {
      await transaction`
        INSERT INTO orders (
          id, customer_name, customer_email, customer_phone, delivery_address, items,
          subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_collection_id
        ) VALUES (
          ${orderId}, ${order.customer.name}, ${order.customer.email}, ${order.customer.phone},
          ${order.customer.address}, ${transaction.json(order.items)}, ${order.subtotalCents},
          ${order.deliveryFeeCents}, ${order.totalCents}, 'creating', ${config.collectionId}
        )
      `;
      for (const item of order.items) {
        await transaction`
          INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price_cents, line_total_cents)
          VALUES (${orderId}, ${item.id}, ${item.name}, ${item.quantity}, ${item.priceCents}, ${item.lineTotalCents})
        `;
      }
    });
  } catch (error) {
    console.error('Order storage unavailable:', error.code || error.message);
    return unavailable();
  }

  try {
    const form = new URLSearchParams({
      collection_id: config.collectionId,
      name: order.customer.name,
      email: order.customer.email,
      mobile: billplzMobile(order.customer.phone),
      amount: String(order.totalCents),
      description: `Hani Bite order ${orderId}`,
      callback_url: `${config.publicOrigin}/api/billplz/callback`,
      redirect_url: `${config.publicOrigin}/?checkout=return&order_id=${orderId}`,
      deliver: 'false',
      reference_1_label: 'Order ID',
      reference_1: orderId,
    });
    const response = await fetch(`${config.apiBase}/bills`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.secretKey}:`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form,
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    if (!response.ok) {
      console.error('Billplz bill creation failed:', response.status);
      throw new Error('bill_creation_failed');
    }

    bill = await response.json();
    billUrl = new URL(bill.url);
    const expectedHost = new URL(config.apiBase).hostname;
    if (typeof bill.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(bill.id)
      || billUrl.protocol !== 'https:' || billUrl.hostname !== expectedHost || billUrl.port
      || billUrl.username || billUrl.password) {
      throw new Error('invalid_bill_response');
    }

  } catch (error) {
    console.error('Checkout could not create a bill:', error.code || error.message);
    console.error('Bill creation requires reconciliation for order:', orderId);
    return Response.json({ error: 'bill_creation_uncertain' }, { status: 502 });
  }

  try {
    const [saved] = await sql`
      UPDATE orders SET billplz_bill_id = ${bill.id}, billplz_bill_url = ${billUrl.href},
        payment_status = 'pending', updated_at = now()
      WHERE id = ${orderId} AND payment_status = 'creating' RETURNING id
    `;
    if (!saved) throw new Error('order_not_creating');
    return Response.json({ orderId, billUrl: billUrl.href }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Could not save bill:', error.code || error.message, 'order:', orderId, 'bill:', bill.id);
    try {
      await sql`UPDATE orders SET billplz_bill_id = ${bill.id}, billplz_bill_url = ${billUrl.href}, updated_at = now()
        WHERE id = ${orderId} AND payment_status = 'creating'`;
    } catch (storageError) {
      console.error('Could not record bill for reconciliation:', storageError.code || storageError.message, 'order:', orderId);
    }
    return Response.json({ error: 'bill_creation_uncertain' }, { status: 503 });
  }
}
