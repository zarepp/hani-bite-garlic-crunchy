import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateOrder } from '../lib/catalog.js';
import { isValidOrderId, validateOrder } from '../lib/order.js';
import { getPaymentConfig } from '../lib/payment-config.js';
import { getPaymentMethods } from '../lib/billplz-gateways.js';
import signature from '../lib/billplz-signature.cjs';

const customer = {
  name: 'Test Customer',
  email: 'test@example.invalid',
  phone: '0123456789',
  address: '123 Test Street',
};

const pricing = { prices: { ori: 1500, cheese: 1200, 'salted-egg': 1200 }, deliveryFeeCents: 600 };

test('calculates the total from database pricing, not client prices', () => {
  const result = calculateOrder([{ id: 'ori', quantity: 2, priceCents: 1 }], pricing);
  assert.equal(result.subtotalCents, 3000);
  assert.equal(result.deliveryFeeCents, 600);
  assert.equal(result.totalCents, 3600);
});

test('rejects invalid quantities, duplicate items, and incomplete delivery details', () => {
  assert.throws(() => calculateOrder([{ id: 'ori', quantity: 51 }], pricing), /invalid_items/);
  assert.throws(() => calculateOrder([{ id: 'ori', quantity: 1 }, { id: 'ori', quantity: 1 }], pricing), /invalid_items/);
  assert.throws(() => validateOrder({ customer: { ...customer, email: 'invalid' }, items: [{ id: 'ori', quantity: 1 }] }, pricing), /invalid_customer/);
  assert.throws(() => validateOrder({ customer, items: [] }, pricing), /invalid_items/);
});

test('accepts only valid order references for payment status', () => {
  assert.equal(isValidOrderId('a1b2c3d4-1234-4567-89ab-0123456789ab'), true);
  assert.equal(isValidOrderId('A1B2C3D4-1234-4567-89AB-0123456789AB'), true);
  assert.equal(isValidOrderId('a1b2c'), false);
  assert.equal(isValidOrderId('a1b2c3d4-1234-1567-89ab-0123456789ab'), false);
  assert.equal(isValidOrderId(undefined), false);
});

test('matches collection payment methods to active gateways', async () => {
  const oldFetch = globalThis.fetch;
  const config = { apiBase: 'https://www.billplz-sandbox.com/api/v3', collectionId: 'gateway-test', secretKey: 'test' };
  let calls = 0;
  let mode = 'ok';
  globalThis.fetch = async (url) => {
    calls += 1;
    if (url.includes('/payment_gateways')) {
      if (mode === 'error') return new Response('', { status: 503 });
      return Response.json({ payment_gateways: [
        { code: 'MB2U0227', active: true, category: 'fpx' },
        { code: 'NEWBANK', active: true, category: 'fpx' },
        { code: 'OCBC0229', active: false, category: 'fpx' },
        { code: 'OTHER', active: true, category: 'paypal' },
      ] });
    }
    return Response.json({ payment_methods: [
      { code: 'fpx', name: 'Online Banking', active: mode !== 'disabled' },
      { code: 'paypal', name: 'PAYPAL', active: true },
      { code: 'other', name: 'Other', active: true },
    ] });
  };
  try {
    assert.deepEqual(await getPaymentMethods(config), [
      { code: 'fpx', name: 'Online Banking', active: true, gateways: [
        { code: 'MB2U0227', name: 'Maybank2u' }, { code: 'NEWBANK', name: 'NEWBANK' },
      ] },
      { code: 'paypal', name: 'PAYPAL', active: true, gateways: [{ code: 'OTHER', name: 'OTHER' }] },
      { code: 'other', name: 'Other', active: true, gateways: [] },
    ]);
    await getPaymentMethods(config);
    assert.equal(calls, 2);
    mode = 'disabled';
    assert.equal((await getPaymentMethods({ ...config, collectionId: 'disabled' }))[0].active, false);
    mode = 'error';
    await assert.rejects(getPaymentMethods({ ...config, collectionId: 'error' }), /gateways_unavailable/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('offers the Billplz simulator as FPX only on a sandbox collection without FPX', async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (url) => Response.json(url.includes('/payment_gateways')
    ? { payment_gateways: [{ code: 'BP-FKR01', active: true, category: 'billplz' }] }
    : { payment_methods: [{ code: 'billplz', name: 'Billplz', active: true }] });
  try {
    const config = { collectionId: 'simulator', secretKey: 'test' };
    const sandbox = await getPaymentMethods({ ...config, apiBase: 'https://www.billplz-sandbox.com/api/v3' });
    assert.deepEqual(sandbox.find((method) => method.code === 'fpx')?.gateways.map((gateway) => gateway.code), ['BP-FKR01']);
    const production = await getPaymentMethods({ ...config, apiBase: 'https://www.billplz.com/api/v3' });
    assert.equal(production.some((method) => method.code === 'fpx'), false);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test('requires complete server configuration and a trusted Billplz API origin', () => {
  const old = { ...process.env };
  Object.assign(process.env, {
    DATABASE_URL: 'postgres://localhost/test',
    BILLPLZ_SECRET_KEY: 'test-key',
    BILLPLZ_X_SIGNATURE_KEY: 'test-signature-key',
    BILLPLZ_COLLECTION_ID: 'test-collection',
    BILLPLZ_PUBLIC_BASE_URL: 'https://shop.example.invalid',
    BILLPLZ_API_BASE_URL: 'https://www.billplz-sandbox.com/api/v3',
  });
  try {
    assert.equal(getPaymentConfig().publicOrigin, 'https://shop.example.invalid');
    process.env.BILLPLZ_PUBLIC_BASE_URL = 'https://shop.example.invalid:8443';
    assert.throws(() => getPaymentConfig(), /payment_invalid_config/);
    process.env.BILLPLZ_PUBLIC_BASE_URL = 'https://shop.example.invalid';
    process.env.BILLPLZ_API_BASE_URL = 'https://example.invalid/api/v3';
    assert.throws(() => getPaymentConfig(), /payment_invalid_config/);
    delete process.env.BILLPLZ_SECRET_KEY;
    assert.throws(() => getPaymentConfig(), /payment_not_configured/);
  } finally {
    for (const key of ['DATABASE_URL', 'BILLPLZ_SECRET_KEY', 'BILLPLZ_X_SIGNATURE_KEY', 'BILLPLZ_COLLECTION_ID', 'BILLPLZ_PUBLIC_BASE_URL', 'BILLPLZ_API_BASE_URL']) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
});

test('accepts a documented callback and rejects altered values', () => {
  const callback = {
    id: 'zq0tm2wc',
    collection_id: 'yhx5t1pp',
    paid: 'true',
    state: 'paid',
    amount: '100',
    paid_amount: '100',
    due_at: '2018-9-27',
    email: 'tester@test.com',
    mobile: '',
    name: 'TESTER',
    url: 'http://www.billplz-sandbox.com/bills/zq0tm2wc',
    paid_at: '2018-09-27 15:15:09 +0800',
  };
  const digest = '0fe0a20b8d557eeae570377783d062a3816a9ea80f368860bacfa7ec3ca4d00e';
  assert.equal(signature.verifyBillplzSignature(callback, digest, 'S-s7b4yWpp9h7rrkNM1i3Z_g'), true);
  assert.equal(signature.verifyBillplzSignature({ ...callback, amount: '101' }, digest, 'S-s7b4yWpp9h7rrkNM1i3Z_g'), false);
});

test('applies the promotional price and waives delivery for a free-delivery product', () => {
  const promoPricing = { prices: { ori: 1200, cheese: 1200, 'salted-egg': 1200, combo: 5000 }, deliveryFeeCents: 800, freeDelivery: ['combo'] };
  const combo = calculateOrder([{ id: 'combo', quantity: 1 }], promoPricing);
  assert.equal(combo.deliveryFeeCents, 0);
  assert.equal(combo.totalCents, 5000);
  const mixed = calculateOrder([{ id: 'ori', quantity: 1 }, { id: 'combo', quantity: 2 }], promoPricing);
  assert.equal(mixed.deliveryFeeCents, 0);
  assert.equal(mixed.totalCents, 11200);
  assert.equal(calculateOrder([{ id: 'ori', quantity: 1 }], promoPricing).deliveryFeeCents, 800);
});

test('rejects a product that has no price row yet', () => {
  assert.throws(() => calculateOrder([{ id: 'combo', quantity: 1 }], pricing), /invalid_items/);
});
