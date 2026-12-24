export function getPaymentConfig() {
  const { DATABASE_URL, BILLPLZ_SECRET_KEY, BILLPLZ_X_SIGNATURE_KEY, BILLPLZ_COLLECTION_ID, BILLPLZ_PUBLIC_BASE_URL } = process.env;
  const apiBase = process.env.BILLPLZ_API_BASE_URL || 'https://www.billplz-sandbox.com/api/v3';
  if (!DATABASE_URL || !BILLPLZ_SECRET_KEY || !BILLPLZ_X_SIGNATURE_KEY || !BILLPLZ_COLLECTION_ID || !BILLPLZ_PUBLIC_BASE_URL) {
    throw new Error('payment_not_configured');
  }

  let publicUrl;
  let apiUrl;
  try {
    publicUrl = new URL(BILLPLZ_PUBLIC_BASE_URL);
    apiUrl = new URL(apiBase);
  } catch {
    throw new Error('payment_invalid_config');
  }

  if (publicUrl.protocol !== 'https:' || publicUrl.port || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash
    || publicUrl.username || publicUrl.password || apiUrl.protocol !== 'https:'
    || !['www.billplz.com', 'www.billplz-sandbox.com'].includes(apiUrl.hostname)
    || apiUrl.pathname.replace(/\/$/, '') !== '/api/v3' || apiUrl.port || apiUrl.search || apiUrl.hash
    || apiUrl.username || apiUrl.password) {
    throw new Error('payment_invalid_config');
  }

  return {
    databaseUrl: DATABASE_URL,
    secretKey: BILLPLZ_SECRET_KEY,
    signatureKey: BILLPLZ_X_SIGNATURE_KEY,
    collectionId: BILLPLZ_COLLECTION_ID,
    publicOrigin: publicUrl.origin,
    apiBase: `${apiUrl.origin}/api/v3`,
  };
}

export function matchesPublicHost(request, publicOrigin) {
  const host = request.headers.get('host') || new URL(request.url).host;
  return host.toLowerCase() === new URL(publicOrigin).host.toLowerCase();
}
