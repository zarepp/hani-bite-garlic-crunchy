import { getDatabase } from '../../../../lib/db.js';
import { isValidOrderId } from '../../../../lib/order.js';
import { getPaymentConfig } from '../../../../lib/payment-config.js';
import { recordPaymentStatus } from '../../../../lib/payment-status.js';
import signature from '../../../../lib/billplz-signature.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const query = new URL(request.url).searchParams;
  let orderId = query.get('order_id');
  try {
    const config = getPaymentConfig();
    const fields = Object.fromEntries([...query].filter(([name]) => name.startsWith('billplz[')));
    const billId = fields['billplz[id]'];
    const paid = fields['billplz[paid]'];
    if (signature.verifyBillplzSignature(fields, fields['billplz[x_signature]'], config.signatureKey)
      && billId && ['true', 'false'].includes(paid)) {
      // transaction_status is only sent when enabled in Billplz; without it, unpaid means failed.
      const status = paid === 'true' ? 'succeeded'
        : fields['billplz[transaction_status]'] === 'pending' ? null : 'failed';
      const order = await recordPaymentStatus(getDatabase(config.databaseUrl),
        { billId, collectionId: config.collectionId }, status);
      if (order) orderId = order.id;
    }
  } catch (error) {
    console.error('Billplz redirect failed:', error.code || error.message);
  }
  // The result page reads the stored status, so an unverified redirect changes nothing.
  const location = isValidOrderId(orderId) ? `/payment/result?order_id=${orderId}` : '/payment/result';
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });
}
