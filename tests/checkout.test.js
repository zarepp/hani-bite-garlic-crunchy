import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateOrder } from '../lib/catalog.js';
import { validateOrder } from '../lib/order.js';
import { getPaymentConfig } from '../lib/payment-config.js';
import signature from '../lib/billplz-signature.cjs';

const customer = {
  name: 'Test Customer',
  email: 'test@example.invalid',
  phone: '0123456789',
  address: '123 Test Street',
};

test('calculates the total from the catalog, not client prices', () => {
  const result = calculateOrder([{ id: 'ori', quantity: 2, priceCents: 1 }]);
  assert.equal(result.subtotalCents, 2400);
  assert.equal(result.deliveryFeeCents, 800);
  assert.equal(result.totalCents, 3200);
});

test('rejects invalid quantities, duplicate items, and incomplete delivery details', () => {
  assert.throws(() => calculateOrder([{ id: 'ori', quantity: 51 }]));
  assert.throws(() => calculateOrder([{ id: 'ori', quantity: 1 }, { id: 'ori', quantity: 1 }]));
  assert.throws(() => validateOrder({ customer: { ...customer, email: 'invalid' }, items: [{ id: 'ori', quantity: 1 }] }));
  assert.throws(() => validateOrder({ customer, items: [] }));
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
