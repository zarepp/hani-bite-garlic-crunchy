import assert from 'node:assert/strict';
import test from 'node:test';
import { clientAddress, isRateLimited, resetRateLimits } from '../lib/rate-limit.js';

test('limits requests per key within a window and resets afterwards', () => {
  resetRateLimits();
  assert.equal(isRateLimited('a', 2, 1000, 0), false);
  assert.equal(isRateLimited('a', 2, 1000, 1), false);
  assert.equal(isRateLimited('a', 2, 1000, 2), true);
  assert.equal(isRateLimited('b', 2, 1000, 2), false);
  assert.equal(isRateLimited('a', 2, 1000, 1000), false);
});

test('uses the first forwarded address', () => {
  const request = new Request('https://example.invalid', { headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' } });
  assert.equal(clientAddress(request), '1.2.3.4');
});
