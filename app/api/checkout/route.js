import { randomUUID } from 'node:crypto';
import { getDatabase } from '../../../lib/db.js';
import { billplzMobile, cashOnDeliveryMethod, isValidOrderId, validateOrder } from '../../../lib/order.js';
import { getPaymentConfig, matchesPublicHost } from '../../../lib/payment-config.js';
import { getPaymentMethods } from '../../../lib/billplz-gateways.js';
import { getPricing } from '../../../lib/pricing.js';
import { clientAddress, isRateLimited } from '../../../lib/rate-limit.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function tooManyRequests() {
  return Response.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '60' } });
}

function unavailable() {
  return Response.json({ error: 'checkout_unavailable' }, { status: 503 });
}

export async function GET(request) {
  if (isRateLimited(`checkout-get:${clientAddress(request)}`, 60, 60_000)) return tooManyRequests();
  try {
    const config = getPaymentConfig();
    if (!matchesPublicHost(request, config.publicOrigin)) return unavailable();
    const sql = getDatabase(config.databaseUrl);
    await sql`SELECT orders.id, orders.payment_status, orders.payment_method, orders.billplz_bill_id, order_items.order_id, email_jobs.id
      FROM orders LEFT JOIN order_items ON order_items.order_id = orders.id
      LEFT JOIN email_jobs ON email_jobs.order_id = orders.id LIMIT 0`;
    await getPricing(sql);
    let methods;
    let onlineUnavailable = false;
    try {
      methods = await getPaymentMethods(config);
    } catch (error) {
      console.error('Payment gateways unavailable:', error.code || error.message);
      methods = [];
      onlineUnavailable = true;
    }
    return Response.json({ available: true, methods: methods.filter((method) => method.code !== cashOnDeliveryMethod),
      onlineUnavailable }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Checkout unavailable:', error.code || error.message);
    return unavailable();
  }
}

export async function POST(request) {
  if (isRateLimited(`checkout-post:${clientAddress(request)}`, 10, 10 * 60_000)) return tooManyRequests();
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

  let pricing;
  try {
    pricing = await getPricing(sql);
  } catch (error) {
    console.error('Pricing unavailable:', error.code || error.message);
    return unavailable();
  }

  let order;
  let expectedTotalCents;
  let methodCode;
  let gatewayCode;
  let requestId;
  try {
    if (Number(request.headers.get('content-length')) > 8192) throw new Error('invalid_order');
    const text = await request.text();
    if (text.length > 8192) throw new Error('invalid_order');
    const data = JSON.parse(text);
    order = validateOrder(data, pricing);
    expectedTotalCents = data.totalCents;
    if (!Number.isInteger(expectedTotalCents)) throw new Error('invalid_order');
    methodCode = data.methodCode;
    gatewayCode = data.gatewayCode;
    requestId = data.requestId;
    if (typeof methodCode !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(methodCode)
      || (methodCode === cashOnDeliveryMethod
        ? !isValidOrderId(requestId) || gatewayCode != null
        : typeof gatewayCode !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(gatewayCode))) {
      return Response.json({ error: 'invalid_gateway' }, { status: 400 });
    }
  } catch {
    return Response.json({ error: 'invalid_order' }, { status: 400 });
  }

  if (expectedTotalCents !== order.totalCents) {
    return Response.json({ error: 'price_changed' }, { status: 409 });
  }

  const isCashOnDelivery = methodCode === cashOnDeliveryMethod;
  if (!isCashOnDelivery) {
    try {
      const methods = await getPaymentMethods(config);
      if (!methods.some((method) => method.code === methodCode && method.active
        && method.gateways.some((gateway) => gateway.code === gatewayCode))) {
        return Response.json({ error: 'invalid_gateway' }, { status: 400 });
      }
    } catch (error) {
      console.error('Payment gateways unavailable:', error.code || error.message);
      return unavailable();
    }
  }

  const orderId = isCashOnDelivery ? requestId : randomUUID();
  try {
    const saved = await sql.begin(async (transaction) => {
      const [inserted] = await transaction`
        INSERT INTO orders (
          id, customer_name, customer_email, customer_phone, delivery_address, items,
          subtotal_cents, delivery_fee_cents, total_cents, payment_status, payment_method, billplz_collection_id
        ) VALUES (
          ${orderId}, ${order.customer.name}, ${order.customer.email}, ${order.customer.phone},
          ${order.customer.address}, ${transaction.json(order.items)}, ${order.subtotalCents},
          ${order.deliveryFeeCents}, ${order.totalCents}, ${isCashOnDelivery ? 'pending' : 'creating'},
          ${isCashOnDelivery ? 'cash_on_delivery' : 'billplz'}, ${isCashOnDelivery ? null : config.collectionId}
        )
        ON CONFLICT (id) DO NOTHING RETURNING id
      `;
      if (!inserted) {
        if (!isCashOnDelivery) throw new Error('order_id_conflict');
        // Compare what the customer chose, not prices, which may have changed since the first attempt.
        const [existing] = await transaction`
          SELECT items FROM orders WHERE id = ${orderId} AND payment_method = 'cash_on_delivery'
            AND customer_name = ${order.customer.name} AND customer_email = ${order.customer.email}
            AND customer_phone = ${order.customer.phone} AND delivery_address = ${order.customer.address}
        `;
        const selection = (items) => items.map((item) => `${item.id}:${item.quantity}`).sort().join();
        return Boolean(existing) && selection(existing.items) === selection(order.items);
      }
      for (const item of order.items) {
        await transaction`
          INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price_cents, line_total_cents)
          VALUES (${orderId}, ${item.id}, ${item.name}, ${item.quantity}, ${item.priceCents}, ${item.lineTotalCents})
        `;
      }
      return true;
    });
    if (!saved) return Response.json({ error: 'order_conflict' }, { status: 409 });
  } catch (error) {
    console.error('Order storage unavailable:', error.code || error.message);
    return isCashOnDelivery
      ? Response.json({ error: 'order_creation_uncertain' }, { status: 503 })
      : unavailable();
  }

  if (isCashOnDelivery) {
    return Response.json({ orderId, paymentMethod: 'cash_on_delivery' }, { headers: { 'Cache-Control': 'no-store' } });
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
      redirect_url: `${config.publicOrigin}/api/billplz/redirect?order_id=${orderId}`,
      deliver: 'false',
      reference_1_label: 'Bank Code',
      reference_1: gatewayCode,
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
    billUrl.searchParams.set('auto_submit', 'true');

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
