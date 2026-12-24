import nodemailer from 'nodemailer';

const maxAttempts = 5;

export function getEmailConfig(env = process.env) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM, OPERATOR_EMAIL } = env;
  const port = Number(SMTP_PORT);
  const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  if (!SMTP_HOST || /[\s/]/.test(SMTP_HOST) || !/^\d+$/.test(SMTP_PORT || '')
    || !Number.isInteger(port) || port < 1 || port > 65535
    || !SMTP_USER || !SMTP_PASSWORD || !emailPattern.test(SMTP_FROM || '') || !emailPattern.test(OPERATOR_EMAIL || '')) {
    throw new Error('email_not_configured');
  }
  return { host: SMTP_HOST, port, user: SMTP_USER, password: SMTP_PASSWORD, from: SMTP_FROM, operator: OPERATOR_EMAIL };
}

export function createEmailTransport(config) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.password },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
  });
}

function money(cents) {
  return `RM ${(cents / 100).toFixed(2)}`;
}

export function makeEmail(order, from, operator) {
  const lines = order.items.map((item) =>
    `${item.name} x ${item.quantity}: ${money(item.lineTotalCents)}`);
  return {
    from,
    to: operator,
    subject: `Hani Bite paid order ${order.id}`,
    text: [
      'Payment confirmed. Please process this order.',
      '',
      `Order: ${order.id}`,
      ...lines,
      `Subtotal: ${money(order.subtotal_cents)}`,
      `Delivery: ${money(order.delivery_fee_cents)}`,
      `Total: ${money(order.total_cents)}`,
      '',
      `Customer: ${order.customer_name}`,
      `Email: ${order.customer_email}`,
      `Phone: ${order.customer_phone}`,
      `Delivery address: ${order.delivery_address}`,
    ].join('\n'),
  };
}

export async function dispatchEmailJobs(sql, transport, from, operator, orderId = null) {
  await sql`UPDATE email_jobs SET status = 'uncertain', last_error = 'worker_interrupted', updated_at = now()
    WHERE kind = 'operator_paid_order' AND status = 'sending' AND claimed_at < now() - interval '10 minutes'
      AND (${orderId}::uuid IS NULL OR order_id = ${orderId}::uuid)`;
  const counts = { sent: 0, pending: 0, failed: 0, uncertain: 0 };
  const deadline = Date.now() + 35000;
  for (let i = 0; i < 25 && Date.now() < deadline; i += 1) {
    const [job] = await sql`
      UPDATE email_jobs SET status = 'sending', attempts = attempts + 1, claimed_at = now(), updated_at = now()
      WHERE id = (
        SELECT email_jobs.id FROM email_jobs
        JOIN orders ON orders.id = email_jobs.order_id
        WHERE email_jobs.kind = 'operator_paid_order' AND email_jobs.status = 'pending'
          AND email_jobs.next_attempt_at <= now() AND orders.payment_status = 'succeeded'
          AND (${orderId}::uuid IS NULL OR orders.id = ${orderId}::uuid)
        ORDER BY email_jobs.next_attempt_at, email_jobs.id FOR UPDATE OF email_jobs SKIP LOCKED LIMIT 1
      )
      RETURNING id, order_id, kind, attempts
    `;
    if (!job) break;

    let status;
    let reason = null;
    try {
      const [order] = await sql`SELECT id, customer_name, customer_email, customer_phone, delivery_address,
        items, subtotal_cents, delivery_fee_cents, total_cents FROM orders WHERE id = ${job.order_id}`;
      if (!order) throw new Error('order_not_found');
      const result = await transport.sendMail(makeEmail(order, from, operator));
      if (!Array.isArray(result.accepted) || result.accepted.length !== 1) {
        status = 'uncertain';
        reason = 'smtp_recipient_unconfirmed';
      } else {
        status = 'sent';
      }
    } catch (error) {
      const code = error.responseCode;
      if (Number.isInteger(code) && code >= 400 && code < 500) {
        status = job.attempts < maxAttempts ? 'pending' : 'failed';
        reason = status === 'pending' ? 'smtp_temporary' : 'smtp_retry_exhausted';
      } else if (Number.isInteger(code) && code >= 500 && code < 600) {
        status = 'failed';
        reason = 'smtp_permanent';
      } else {
        status = 'uncertain';
        reason = 'send_outcome_unknown';
      }
      console.error('Email dispatch issue:', reason, 'job:', job.id);
    }

    const delay = Math.min(3600, 60 * (2 ** (job.attempts - 1)));
    await sql`UPDATE email_jobs SET status = ${status}, last_error = ${reason},
      next_attempt_at = now() + ${delay} * interval '1 second', updated_at = now()
      WHERE id = ${job.id} AND status = 'sending' AND attempts = ${job.attempts}`;
    counts[status] += 1;
  }
  return counts;
}
