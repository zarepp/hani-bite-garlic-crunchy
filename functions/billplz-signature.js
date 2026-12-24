const crypto = require('node:crypto');

function verifyBillplzSignature(parameters, signature, key) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature) || !key) {
    return false;
  }

  const canonical = Object.entries(parameters)
    .filter(([name]) => name !== 'x_signature' && name !== 'billplz[x_signature]')
    .map(([name, value]) => `${name.replace(/[\[\]]/g, '')}${value == null ? '' : String(value)}`)
    .sort((left, right) => {
      const a = left.toLowerCase();
      const b = right.toLowerCase();
      return a < b ? -1 : a > b ? 1 : 0;
    })
    .join('|');
  const expected = crypto.createHmac('sha256', key).update(canonical).digest();
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

module.exports = { verifyBillplzSignature };
