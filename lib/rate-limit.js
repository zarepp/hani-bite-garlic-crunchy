const buckets = new Map();
const maxBuckets = 10000;

// Per-instance fixed window: on serverless hosts each instance counts separately, so this only blunts bursts.
export function isRateLimited(key, limit, windowMs, now = Date.now()) {
  if (buckets.size >= maxBuckets) {
    for (const [name, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(name);
    if (buckets.size >= maxBuckets) buckets.clear();
  }
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}

export function clientAddress(request) {
  return request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0].trim()
    || 'unknown';
}

export function resetRateLimits() {
  buckets.clear();
}
