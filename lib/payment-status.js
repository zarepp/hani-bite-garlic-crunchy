// Shared by the callback and the redirect so whichever arrives first queues the operator email.
export function recordPaymentStatus(sql, { billId, collectionId, amount = null }, status) {
  return sql.begin(async (transaction) => {
    const [existing] = await transaction`
      SELECT id, payment_status FROM orders
      WHERE billplz_bill_id = ${billId} AND billplz_collection_id = ${collectionId}
        AND total_cents = COALESCE(${amount}::bigint, total_cents) FOR UPDATE
    `;
    if (!existing) return null;
    await transaction`
      UPDATE orders SET
        payment_status = CASE
          WHEN payment_status = 'succeeded' OR ${status}::text IS NULL THEN payment_status
          ELSE ${status}::text
        END,
        updated_at = now()
      WHERE id = ${existing.id}
    `;
    if (status === 'succeeded' && existing.payment_status !== 'succeeded') {
      await transaction`INSERT INTO email_jobs (order_id, kind) VALUES (${existing.id}, 'operator_paid_order')
        ON CONFLICT (order_id, kind) DO NOTHING`;
    }
    return existing;
  });
}
