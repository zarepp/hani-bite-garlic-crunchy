import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'pglite-server';
import nodemailer from 'nodemailer';
import * as checkout from '../app/api/checkout/route.js';
import { resetRateLimits } from '../lib/rate-limit.js';
import * as callback from '../app/api/billplz/callback/route.js';
import * as orderStatus from '../app/api/orders/[id]/route.js';
import * as paymentRedirect from '../app/api/billplz/redirect/route.js';
import { getDatabase } from '../lib/db.js';
import { dispatchEmailJobs, getEmailConfig } from '../lib/email.js';
import * as emailCron from '../app/api/cron/email/route.js';

test('notifies only the operator after a validated successful payment', async () => {
  const database = new PGlite();
  await database.waitReady;
  for (const file of ['001_initial_schema', '002_combo_promotions']) {
    await database.exec(await readFile(new URL(`../db/migrations/${file}.sql`, import.meta.url), 'utf8'));
  }
  const server = createServer(database);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const databaseUrl = `postgres://postgres@127.0.0.1:${server.address().port}/postgres`;
  const origin = 'https://shop.example.invalid';
  const oldEnv = { ...process.env };
  const oldFetch = globalThis.fetch;
  const oldCreateTransport = nodemailer.createTransport;
  const from = 'shop@example.invalid';
  const operator = 'operator@example.invalid';
  const sent = [];
  const transport = {
    sendMail: async (message) => { sent.push(message); return { accepted: [message.to] }; },
    close: () => {},
  };
  nodemailer.createTransport = () => transport;
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl,
    BILLPLZ_SECRET_KEY: 'local-test-key',
    BILLPLZ_X_SIGNATURE_KEY: 'local-test-signature',
    BILLPLZ_COLLECTION_ID: 'local-test-collection',
    BILLPLZ_PUBLIC_BASE_URL: origin,
    BILLPLZ_API_BASE_URL: 'https://www.billplz-sandbox.com/api/v3',
    SMTP_HOST: 'mail.example.invalid',
    SMTP_PORT: '587',
    SMTP_USER: 'test',
    SMTP_PASSWORD: 'test',
    SMTP_FROM: from,
    OPERATOR_EMAIL: operator,
  });
  let submitted;
  let billRequests = 0;
  let gatewayUnavailable = false;
  let allDisabled = false;
  globalThis.fetch = async (url, options) => {
    if (url === 'https://www.billplz-sandbox.com/api/v4/payment_gateways') {
      if (gatewayUnavailable) return new Response('', { status: 503 });
      return Response.json({ payment_gateways: [
        { code: 'MB2U0227', active: true, category: 'fpx' },
        { code: 'OCBC0229', active: false, category: 'fpx' },
        { code: 'BP-PPL01', active: true, category: 'paypal' },
      ] });
    }
    if (url === `https://www.billplz-sandbox.com/api/v3/collections/${process.env.BILLPLZ_COLLECTION_ID}/payment_methods`) {
      return Response.json({ payment_methods: [
        { code: 'fpx', name: 'Online Banking', active: !allDisabled },
        { code: 'paypal', name: 'PAYPAL', active: !allDisabled },
        { code: 'other', name: 'Other', active: false },
      ] });
    }
    assert.equal(url, 'https://www.billplz-sandbox.com/api/v3/bills');
    billRequests += 1;
    submitted = new URLSearchParams(options.body);
    const id = billRequests === 1 ? 'local-test-bill' : 'paypal-test-bill';
    return Response.json({ id, url: `https://www.billplz-sandbox.com/bills/${id}?source=test` });
  };
  let clientCounter = 0;
  const request = (body) => new Request('https://localhost:3000/api/checkout', {
    method: 'POST',
    headers: { origin, host: new URL(origin).host, 'content-type': 'application/json',
      'x-forwarded-for': `10.0.0.${++clientCounter}` },
    body: JSON.stringify(body),
  });
  const signedCallback = (fields) => {
    const canonical = Object.entries(fields).map(([name, value]) => `${name}${value}`)
      .sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0).join('|');
    const digest = createHmac('sha256', process.env.BILLPLZ_X_SIGNATURE_KEY).update(canonical).digest('hex');
    return new Request(`${origin}/api/billplz/callback`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...fields, x_signature: digest }),
    });
  };
  const signedRedirect = (orderId, fields, overrides = {}) => {
    const canonical = Object.entries(fields).map(([name, value]) => `billplz${name}${value}`)
      .sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1).join('|');
    const x_signature = createHmac('sha256', process.env.BILLPLZ_X_SIGNATURE_KEY).update(canonical).digest('hex');
    const query = new URLSearchParams({ order_id: orderId });
    for (const [name, value] of Object.entries({ ...fields, x_signature, ...overrides })) query.set(`billplz[${name}]`, value);
    return new Request(`${origin}/api/billplz/redirect?${query}`);
  };
  try {
    const availability = await checkout.GET(new Request('https://localhost:3000/api/checkout', {
      headers: { host: new URL(origin).host },
    }));
    assert.equal(availability.status, 200);
    assert.deepEqual(await availability.json(), { available: true, methods: [
      { code: 'fpx', name: 'Online Banking', active: true, gateways: [{ code: 'MB2U0227', name: 'Maybank2u' }] },
      { code: 'paypal', name: 'PAYPAL', active: true, gateways: [{ code: 'BP-PPL01', name: 'BP-PPL01' }] },
      { code: 'other', name: 'Other', active: false, gateways: [] },
    ], onlineUnavailable: false });
    process.env.BILLPLZ_COLLECTION_ID = 'disabled-collection';
    allDisabled = true;
    const disabledAvailability = await checkout.GET(new Request('https://localhost:3000/api/checkout', {
      headers: { host: new URL(origin).host },
    }));
    assert.equal(disabledAvailability.status, 200);
    assert.equal((await disabledAvailability.json()).available, true);
    process.env.BILLPLZ_COLLECTION_ID = 'local-test-collection';
    allDisabled = false;
    assert.equal((await checkout.POST(request({ items: [] }))).status, 400);
    assert.equal((await checkout.POST(new Request(`${origin}/api/checkout`, {
      method: 'POST', headers: { origin: 'https://other.example.invalid' }, body: '{}',
    }))).status, 403);
    const input = {
      customer: { name: 'Test Customer', email: 'customer@example.invalid', phone: '0123456789', address: '123 Test Street' },
      items: [{ id: 'ori', quantity: 1, priceCents: 1 }],
      methodCode: 'fpx',
      gatewayCode: 'MB2U0227',
      totalCents: 2000,
    };
    process.env.BILLPLZ_COLLECTION_ID = 'unavailable-collection';
    gatewayUnavailable = true;
    const oldError = console.error;
    console.error = () => {};
    try {
      assert.equal((await checkout.POST(request(input))).status, 503);
    } finally {
      console.error = oldError;
      process.env.BILLPLZ_COLLECTION_ID = 'local-test-collection';
      gatewayUnavailable = false;
    }
    for (const selection of [
      { methodCode: undefined, gatewayCode: 'MB2U0227' },
      { methodCode: 'fpx', gatewayCode: undefined },
      { methodCode: 'fpx', gatewayCode: 'OCBC0229' },
      { methodCode: 'fpx', gatewayCode: 'BP-PPL01' },
      { methodCode: 'other', gatewayCode: 'MB2U0227' },
      { methodCode: 'unknown', gatewayCode: 'MB2U0227' },
    ]) {
      const invalid = await checkout.POST(request({ ...input, ...selection }));
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).error, 'invalid_gateway');
    }
    assert.equal(billRequests, 0);
    const response = await checkout.POST(request(input));
    assert.equal(response.status, 200);
    const created = await response.json();
    assert.equal(submitted.get('amount'), '2000');
    assert.equal(submitted.get('reference_1_label'), 'Bank Code');
    assert.equal(submitted.get('reference_1'), 'MB2U0227');
    assert.equal(created.billUrl, 'https://www.billplz-sandbox.com/bills/local-test-bill?source=test&auto_submit=true');
    assert.equal(submitted.get('callback_url'), `${origin}/api/billplz/callback`);
    assert.equal(submitted.get('redirect_url'), `${origin}/api/billplz/redirect?order_id=${created.orderId}`);
    const sql = getDatabase(databaseUrl);
    assert.equal((await sql`SELECT count(*)::int AS count FROM email_jobs`)[0].count, 0);
    const [item] = await sql`SELECT product_id, quantity, unit_price_cents FROM order_items WHERE order_id = ${created.orderId}`;
    assert.deepEqual(item, { product_id: 'ori', quantity: 1, unit_price_cents: 1200 });
    await sql`ALTER TABLE order_items ADD CONSTRAINT test_reject_cheese CHECK (product_id <> 'cheese')`;
    const previousError = console.error;
    console.error = () => {};
    try {
      const failed = await checkout.POST(request({
        customer: { name: 'Test', email: 'test@example.invalid', phone: '0123456789', address: '123 Test Street' },
        items: [{ id: 'cheese', quantity: 1 }],
        methodCode: 'fpx',
        gatewayCode: 'MB2U0227',
        totalCents: 2000,
      }));
      assert.equal(failed.status, 503);
    } finally {
      console.error = previousError;
    }
    assert.equal((await sql`SELECT count(*)::int AS count FROM orders`)[0].count, 1);
    assert.equal(billRequests, 1);
    const params = Promise.resolve({ id: created.orderId });
    const status = async () => (await (await orderStatus.GET(null, { params })).json()).status;
    // The bill stays payable after a failure, so the later paid callback below must still succeed.
    const unpaid = { id: 'local-test-bill', paid: 'false', paid_at: '' };
    await paymentRedirect.GET(signedRedirect(created.orderId, unpaid, { paid: 'true' }));
    assert.equal(await status(), 'pending');
    const redirected = await paymentRedirect.GET(signedRedirect(created.orderId, unpaid));
    assert.equal(redirected.status, 303);
    assert.equal(redirected.headers.get('location'), `/payment/result?order_id=${created.orderId}`);
    assert.equal(await status(), 'failed');

    const fields = { id: 'local-test-bill', collection_id: 'local-test-collection', amount: '2000', paid_amount: '2000', paid: 'true' };
    const badSignature = new Request(`${origin}/api/billplz/callback`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...fields, x_signature: 'invalid' }),
    });
    assert.equal((await callback.POST(badSignature)).status, 400);
    assert.equal((await callback.POST(signedCallback({ ...fields, amount: '2001', paid_amount: '2001' }))).status, 404);
    assert.equal((await callback.POST(signedCallback({ ...fields, paid: 'false', paid_amount: '0', transaction_status: 'failed' }))).status, 200);
    assert.equal((await sql`SELECT count(*)::int AS count FROM email_jobs`)[0].count, 0);
    assert.equal(sent.length, 0);

    await sql`ALTER TABLE email_jobs ADD CONSTRAINT test_reject_operator CHECK (kind <> 'operator_paid_order')`;
    console.error = () => {};
    try {
      assert.equal((await callback.POST(signedCallback(fields))).status, 503);
    } finally {
      console.error = oldError;
    }
    assert.equal((await (await orderStatus.GET(null, { params })).json()).status, 'failed');
    await sql`ALTER TABLE email_jobs DROP CONSTRAINT test_reject_operator`;
    const otherOrderId = '00000000-0000-4000-8000-000000000001';
    await sql`INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items,
      subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_bill_id, billplz_collection_id)
      SELECT ${otherOrderId}::uuid, customer_name, customer_email, customer_phone, delivery_address, items,
        subtotal_cents, delivery_fee_cents, total_cents, 'succeeded', 'other-test-bill', billplz_collection_id
      FROM orders WHERE id = ${created.orderId}`;
    await sql`INSERT INTO email_jobs (order_id, kind) VALUES (${otherOrderId}, 'operator_paid_order')`;
    assert.equal((await callback.POST(signedCallback(fields))).status, 200);
    assert.equal((await callback.POST(signedCallback(fields))).status, 200);
    assert.equal((await callback.POST(signedCallback({ ...fields, paid: 'false', paid_amount: '0', transaction_status: 'failed' }))).status, 200);
    assert.equal((await (await orderStatus.GET(null, { params })).json()).status, 'succeeded');
    assert.deepEqual([...await sql`SELECT kind, status FROM email_jobs WHERE order_id = ${created.orderId}`],
      [{ kind: 'operator_paid_order', status: 'sent' }]);
    assert.equal(sent.length, 1);
    assert.equal((await sql`SELECT status FROM email_jobs WHERE order_id = ${otherOrderId}`)[0].status, 'pending');
    await sql`DELETE FROM orders WHERE id = ${otherOrderId}`;
    await assert.rejects(sql`INSERT INTO email_jobs (order_id, kind) VALUES (${created.orderId}, 'order_confirmation')`);
    await sql`INSERT INTO email_jobs (order_id, kind, status) VALUES
      (${created.orderId}, 'order_confirmation', 'cancelled'), (${created.orderId}, 'payment_confirmation', 'uncertain')`;
    assert.deepEqual(await dispatchEmailJobs(sql, transport, from, operator),
      { sent: 0, pending: 0, failed: 0, uncertain: 0 });
    assert.equal(sent[0].to, operator);
    assert.match(sent[0].text, /Payment confirmed/);
    assert.match(sent[0].text, /Test Customer/);
    assert.match(sent[0].text, /customer@example\.invalid/);
    assert.match(sent[0].text, /0123456789/);
    assert.match(sent[0].text, /123 Test Street/);
    assert.match(sent[0].text, /Ori x 1: RM 12\.00/);
    assert.match(sent[0].text, /RM 20\.00/);
    assert.doesNotMatch(sent[0].text, /billplz-sandbox\.com/);
    assert.equal((await dispatchEmailJobs(sql, transport, from, operator)).sent, 0);
    assert.equal((await sql`SELECT count(*)::int AS count FROM email_jobs WHERE kind <> 'operator_paid_order'`)[0].count, 2);

    await sql`UPDATE email_jobs SET status = 'pending', attempts = 0, next_attempt_at = now()
      WHERE order_id = ${created.orderId} AND kind = 'operator_paid_order'`;
    const temporary = { sendMail: async () => { throw Object.assign(new Error('private'), { responseCode: 450 }); } };
    console.error = () => {};
    try {
      assert.equal((await dispatchEmailJobs(sql, temporary, from, operator)).pending, 1);
      assert.equal((await sql`SELECT last_error FROM email_jobs WHERE kind = 'operator_paid_order'`)[0].last_error, 'smtp_temporary');
      await sql`UPDATE email_jobs SET attempts = 4, next_attempt_at = now() WHERE kind = 'operator_paid_order'`;
      assert.equal((await dispatchEmailJobs(sql, temporary, from, operator)).failed, 1);
      assert.equal((await sql`SELECT last_error FROM email_jobs WHERE kind = 'operator_paid_order'`)[0].last_error, 'smtp_retry_exhausted');
      await sql`UPDATE email_jobs SET status = 'pending', next_attempt_at = now() WHERE kind = 'operator_paid_order'`;
      const permanent = { sendMail: async () => { throw Object.assign(new Error('private'), { responseCode: 550 }); } };
      assert.equal((await dispatchEmailJobs(sql, permanent, from, operator)).failed, 1);
      await sql`UPDATE email_jobs SET status = 'pending', next_attempt_at = now() WHERE kind = 'operator_paid_order'`;
      const uncertain = { sendMail: async () => { throw new Error('timeout'); } };
      assert.equal((await dispatchEmailJobs(sql, uncertain, from, operator)).uncertain, 1);
      assert.equal((await dispatchEmailJobs(sql, transport, from, operator)).sent, 0);
    } finally {
      console.error = oldError;
    }
    await sql`UPDATE email_jobs SET status = 'sending', claimed_at = now() - interval '11 minutes' WHERE kind = 'operator_paid_order'`;
    await dispatchEmailJobs(sql, transport, from, operator);
    assert.equal((await sql`SELECT status FROM email_jobs WHERE kind = 'operator_paid_order'`)[0].status, 'uncertain');

    await sql`UPDATE email_jobs SET status = 'pending', attempts = 0, next_attempt_at = now() WHERE kind = 'operator_paid_order'`;
    let sendCount = 0;
    const slowTransport = { sendMail: async (message) => {
      sendCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { accepted: [message.to] };
    } };
    await Promise.all([
      dispatchEmailJobs(sql, slowTransport, from, operator),
      dispatchEmailJobs(sql, slowTransport, from, operator),
    ]);
    assert.equal(sendCount, 1);

    await sql`DELETE FROM email_jobs WHERE kind = 'operator_paid_order'`;
    assert.equal((await callback.POST(signedCallback(fields))).status, 200);
    assert.equal((await sql`SELECT count(*)::int AS count FROM email_jobs WHERE kind = 'operator_paid_order'`)[0].count, 0);

    await sql`INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items,
      subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_bill_id, billplz_collection_id)
      SELECT ${otherOrderId}::uuid, customer_name, customer_email, customer_phone, delivery_address, items,
        subtotal_cents, delivery_fee_cents, total_cents, 'pending', 'other-test-bill', billplz_collection_id
      FROM orders WHERE id = ${created.orderId}`;
    delete process.env.SMTP_HOST;
    console.error = () => {};
    try {
      assert.equal((await callback.POST(signedCallback({ ...fields, id: 'other-test-bill' }))).status, 200);
    } finally {
      console.error = oldError;
      process.env.SMTP_HOST = 'mail.example.invalid';
    }
    assert.equal((await sql`SELECT payment_status FROM orders WHERE id = ${otherOrderId}`)[0].payment_status, 'succeeded');
    assert.equal((await sql`SELECT status FROM email_jobs WHERE order_id = ${otherOrderId}`)[0].status, 'pending');
    assert.equal(sent.length, 1);
    assert.equal((await callback.POST(signedCallback({ ...fields, id: 'other-test-bill' }))).status, 200);
    assert.equal((await sql`SELECT status FROM email_jobs WHERE order_id = ${otherOrderId}`)[0].status, 'sent');
    assert.equal(sent.length, 2);

    const temporaryOrderId = '00000000-0000-4000-8000-000000000002';
    await sql`INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items,
      subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_bill_id, billplz_collection_id)
      SELECT ${temporaryOrderId}::uuid, customer_name, customer_email, customer_phone, delivery_address, items,
        subtotal_cents, delivery_fee_cents, total_cents, 'pending', 'temporary-test-bill', billplz_collection_id
      FROM orders WHERE id = ${created.orderId}`;
    let attempts = 0;
    nodemailer.createTransport = () => ({
      sendMail: async () => { attempts += 1; throw Object.assign(new Error('private'), { responseCode: 450 }); },
      close: () => {},
    });
    console.error = () => {};
    try {
      assert.equal((await callback.POST(signedCallback({ ...fields, id: 'temporary-test-bill' }))).status, 200);
      assert.equal((await callback.POST(signedCallback({ ...fields, id: 'temporary-test-bill' }))).status, 200);
    } finally {
      console.error = oldError;
    }
    assert.equal((await sql`SELECT payment_status FROM orders WHERE id = ${temporaryOrderId}`)[0].payment_status, 'succeeded');
    assert.deepEqual([...await sql`SELECT status, last_error FROM email_jobs WHERE order_id = ${temporaryOrderId}`],
      [{ status: 'pending', last_error: 'smtp_temporary' }]);
    assert.equal(attempts, 1);

    // A paid redirect that beats the callback must still leave the operator email queued.
    await sql`UPDATE orders SET payment_status = 'failed' WHERE id = ${temporaryOrderId}`;
    await sql`DELETE FROM email_jobs WHERE order_id = ${temporaryOrderId}`;
    const paidRedirect = { id: 'temporary-test-bill', paid: 'true', paid_at: '2026-01-01 10:00:00 +0800' };
    await paymentRedirect.GET(signedRedirect(temporaryOrderId, paidRedirect));
    await paymentRedirect.GET(signedRedirect(temporaryOrderId, { ...paidRedirect, paid: 'false' }));
    assert.equal((await sql`SELECT payment_status FROM orders WHERE id = ${temporaryOrderId}`)[0].payment_status, 'succeeded');
    assert.deepEqual([...await sql`SELECT status FROM email_jobs WHERE order_id = ${temporaryOrderId}`],
      [{ status: 'pending' }]);
    const paypal = await checkout.POST(request({ ...input, methodCode: 'paypal', gatewayCode: 'BP-PPL01' }));
    assert.equal(paypal.status, 200);
    assert.equal(submitted.get('reference_1'), 'BP-PPL01');

    process.env.BILLPLZ_COLLECTION_ID = 'unavailable-collection';
    gatewayUnavailable = true;
    console.error = () => {};
    try {
      const availableWithCod = await checkout.GET(new Request('https://localhost:3000/api/checkout', {
        headers: { host: new URL(origin).host },
      }));
      assert.deepEqual(await availableWithCod.json(), { available: true, methods: [], onlineUnavailable: true });
      const requestId = '12345678-1234-4123-8123-123456789abc';
      const codInput = { ...input, methodCode: '__cash_on_delivery__', gatewayCode: null, requestId };
      assert.equal((await checkout.POST(request({ ...codInput, requestId: 'invalid' }))).status, 400);
      assert.equal((await checkout.POST(request({ ...codInput, gatewayCode: 'MB2U0227' }))).status, 400);
      const billsBeforeCod = billRequests;
      const mailBeforeCod = sent.length;
      const cod = await checkout.POST(request(codInput));
      assert.equal(cod.status, 200);
      assert.deepEqual(await cod.json(), { orderId: requestId, paymentMethod: 'cash_on_delivery' });
      assert.equal((await checkout.POST(request(codInput))).status, 200);
      assert.equal((await checkout.POST(request({ ...codInput, customer: { ...input.customer, name: 'Different' } }))).status, 409);
      assert.equal((await checkout.POST(request({ ...codInput, requestId: '12345678-1234-4123-8123-123456789abd',
        items: [{ id: 'cheese', quantity: 1 }] }))).status, 503);
      assert.equal(billRequests, billsBeforeCod);
      assert.equal(sent.length, mailBeforeCod);
      assert.deepEqual([...await sql`SELECT payment_method, payment_status, billplz_collection_id, billplz_bill_id
        FROM orders WHERE id = ${requestId}`],
      [{ payment_method: 'cash_on_delivery', payment_status: 'pending', billplz_collection_id: null, billplz_bill_id: null }]);
      assert.equal((await sql`SELECT count(*)::int AS count FROM order_items WHERE order_id = ${requestId}`)[0].count, 1);
      assert.equal((await sql`SELECT count(*)::int AS count FROM email_jobs WHERE order_id = ${requestId}`)[0].count, 0);
      assert.equal((await sql`SELECT count(*)::int AS count FROM orders WHERE id = ${'12345678-1234-4123-8123-123456789abd'}`)[0].count, 0);

      await sql`UPDATE product_prices SET price_cents = 1500 WHERE product_id = 'ori'`;
      await sql`UPDATE shop_settings SET delivery_fee_cents = 600`;
      const newRequestId = '12345678-1234-4123-8123-123456789abe';
      const newInput = { ...codInput, requestId: newRequestId, items: [{ id: 'ori', quantity: 2 }] };
      const stale = await checkout.POST(request({ ...newInput, totalCents: 3200 }));
      assert.equal(stale.status, 409);
      assert.equal((await stale.json()).error, 'price_changed');
      assert.equal((await checkout.POST(request({ ...newInput, totalCents: 3600 }))).status, 200);
      assert.deepEqual([...await sql`SELECT subtotal_cents, delivery_fee_cents, total_cents FROM orders WHERE id = ${newRequestId}`],
        [{ subtotal_cents: 3000, delivery_fee_cents: 600, total_cents: 3600 }]);
      // Retrying an order placed before the price change succeeds and keeps its original amount.
      assert.equal((await checkout.POST(request({ ...codInput, totalCents: 2100 }))).status, 200);
      assert.equal((await sql`SELECT total_cents FROM orders WHERE id = ${requestId}`)[0].total_cents, 2000);
    } finally {
      console.error = oldError;
      process.env.BILLPLZ_COLLECTION_ID = 'local-test-collection';
      gatewayUnavailable = false;
    }
  } finally {
    globalThis.fetch = oldFetch;
    nodemailer.createTransport = oldCreateTransport;
    for (const key of ['DATABASE_URL', 'BILLPLZ_SECRET_KEY', 'BILLPLZ_X_SIGNATURE_KEY', 'BILLPLZ_COLLECTION_ID', 'BILLPLZ_PUBLIC_BASE_URL', 'BILLPLZ_API_BASE_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'OPERATOR_EMAIL']) {
      if (oldEnv[key] === undefined) delete process.env[key];
      else process.env[key] = oldEnv[key];
    }
    await getDatabase(databaseUrl).end();
    await new Promise((resolve) => server.close(resolve));
    await database.close();
  }
});

test('requires a valid operator address and protects the manual dispatcher', async () => {
  const settings = { SMTP_HOST: 'mail.example.invalid', SMTP_PORT: '587', SMTP_USER: 'test',
    SMTP_PASSWORD: 'test', SMTP_FROM: 'shop@example.invalid' };
  assert.throws(() => getEmailConfig(settings), /email_not_configured/);
  assert.throws(() => getEmailConfig({ ...settings, OPERATOR_EMAIL: 'operator@example.invalid\nBcc: other@example.invalid' }), /email_not_configured/);
  assert.equal(getEmailConfig({ ...settings, OPERATOR_EMAIL: 'operator@example.invalid' }).operator, 'operator@example.invalid');
  const previous = process.env.CRON_SECRET;
  const previousHost = process.env.SMTP_HOST;
  process.env.CRON_SECRET = 'x'.repeat(32);
  delete process.env.SMTP_HOST;
  try {
    assert.equal((await emailCron.GET(new Request('https://example.invalid/api/cron/email'))).status, 401);
    const oldError = console.error;
    console.error = () => {};
    try {
      assert.equal((await emailCron.GET(new Request('https://example.invalid/api/cron/email', {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      }))).status, 503);
    } finally {
      console.error = oldError;
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
    if (previousHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = previousHost;
  }
});
