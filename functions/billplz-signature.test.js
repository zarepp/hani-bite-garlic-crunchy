const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyBillplzSignature } = require('./billplz-signature');

const signatureKey = 'S-s7b4yWpp9h7rrkNM1i3Z_g';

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

test('verifies the documented Billplz callback signature', () => {
  assert.equal(
    verifyBillplzSignature(
      callback,
      '0fe0a20b8d557eeae570377783d062a3816a9ea80f368860bacfa7ec3ca4d00e',
      signatureKey,
    ),
    true,
  );
});

test('verifies the documented Billplz redirect signature', () => {
  assert.equal(
    verifyBillplzSignature({
      'billplz[id]': 'zq0tm2wc',
      'billplz[paid]': 'true',
      'billplz[paid_at]': '2018-09-27 15:15:09 +0800',
    }, '4aab095fe5a39b1d534500988f9a0cb085cd1b6d5bbb55dd4e02ea6fa102b47b', signatureKey),
    true,
  );
});

test('rejects altered callback values and malformed signatures', () => {
  assert.equal(verifyBillplzSignature({ ...callback, amount: '101' }, '0fe0a20b8d557eeae570377783d062a3816a9ea80f368860bacfa7ec3ca4d00e', signatureKey), false);
  assert.equal(verifyBillplzSignature(callback, 'not-a-signature', signatureKey), false);
});
