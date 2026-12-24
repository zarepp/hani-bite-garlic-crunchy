import { getDatabase } from '../../../../lib/db.js';
import { createEmailTransport, dispatchEmailJobs, getEmailConfig } from '../../../../lib/email.js';
import { getPaymentConfig } from '../../../../lib/payment-config.js';
import signature from '../../../../lib/billplz-signature.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')
    || Number(request.headers.get('content-length')) > 8192) {
    return new Response('Invalid callback', { status: 400 });
  }
  const body = await request.text();
  if (body.length > 8192) return new Response('Invalid callback', { status: 400 });
  const parameters = new URLSearchParams(body);
  const fields = {};
  for (const [key, value] of parameters) {
    if (Object.hasOwn(fields, key)) return new Response('Invalid callback', { status: 400 });
    fields[key] = value;
  }

  let config;
  try {
    config = getPaymentConfig();
  } catch (error) {
    console.error('Callback configuration unavailable:', error.message);
    return new Response('Callback unavailable', { status: 503 });
  }
  if (!signature.verifyBillplzSignature(fields, fields.x_signature, config.signatureKey)
    || !/^[A-Za-z0-9_-]{1,100}$/.test(fields.id || '')
    || fields.collection_id !== config.collectionId
    || !/^[0-9]+$/.test(fields.amount || '')
    || !['true', 'false'].includes(fields.paid)) {
    return new Response('Invalid callback', { status: 400 });
  }

  const amount = Number(fields.amount);
  const paid = fields.paid === 'true';
  if (!Number.isSafeInteger(amount) || (paid && fields.paid_amount !== fields.amount)) {
    return new Response('Invalid callback', { status: 400 });
  }

  try {
    const sql = getDatabase(config.databaseUrl);
    const status = paid ? 'succeeded' : fields.transaction_status === 'failed' ? 'failed' : null;
    const order = await sql.begin(async (transaction) => {
      const [existing] = await transaction`
        SELECT id, payment_status FROM orders
        WHERE billplz_bill_id = ${fields.id} AND billplz_collection_id = ${fields.collection_id}
            AND total_cents = ${amount} FOR UPDATE
      `;
      if (!existing) return null;
      await transaction`
        UPDATE orders SET
          payment_status = CASE
            WHEN payment_status = 'succeeded' OR ${status}::text IS NULL THEN payment_status
            ELSE ${status}::text
          END,
          updated_at = now()
        WHERE id = ${existing.id}
      `;
      if (paid && existing.payment_status !== 'succeeded') {
        await transaction`INSERT INTO email_jobs (order_id, kind) VALUES (${existing.id}, 'operator_paid_order')
          ON CONFLICT (order_id, kind) DO NOTHING`;
      }
      return existing;
    });
    if (!order) return new Response('Order not found', { status: 404 });
    if (paid) {
      let transport;
      try {
        const email = getEmailConfig();
        transport = createEmailTransport(email);
        const result = await dispatchEmailJobs(sql, transport, email.from, email.operator, order.id);
        if (result.pending || result.failed || result.uncertain) {
          console.error('Operator email requires attention:', result, 'order:', order.id);
        }
      } catch (error) {
        console.error('Operator email dispatch unavailable:', error.code || error.message, 'order:', order.id);
      } finally {
        transport?.close();
      }
    }
    return new Response('Callback accepted');
  } catch (error) {
    console.error('Billplz callback failed:', error.code || error.message);
    return new Response('Callback unavailable', { status: 503 });
  }
}
