import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('upgrades existing order snapshots and enforces the order-item relationship', async () => {
  const database = new PGlite();
  await database.waitReady;
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  const oldOrdersTable = schema.slice(
    schema.indexOf('CREATE TABLE IF NOT EXISTS orders'),
    schema.indexOf('CREATE TABLE IF NOT EXISTS order_items'),
  );
  const orderId = '11111111-1111-4111-8111-111111111111';

  try {
    await database.exec(oldOrdersTable);
    await database.query(`
      INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items,
        subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_collection_id)
      VALUES ($1, 'Test', 'test@example.invalid', '0123456789', '123 Test Street', $2::jsonb,
        2400, 800, 3200, 'pending', 'test-collection')
    `, [orderId, JSON.stringify([{ id: 'ori', name: 'Ori', quantity: 2, priceCents: 1200, lineTotalCents: 2400 }])]);

    await database.exec(schema);
    await database.exec('ALTER TABLE email_jobs DROP CONSTRAINT email_jobs_operator_only_pending_check');
    await database.query(`INSERT INTO email_jobs (order_id, kind) VALUES ($1, 'order_confirmation'), ($1, 'payment_confirmation')`, [orderId]);
    await database.exec(schema);
    const jobs = await database.query('SELECT kind, status, last_error FROM email_jobs ORDER BY kind');
    assert.deepEqual(jobs.rows, [
      { kind: 'order_confirmation', status: 'cancelled', last_error: 'customer_email_disabled' },
      { kind: 'payment_confirmation', status: 'cancelled', last_error: 'customer_email_disabled' },
    ]);
    const items = await database.query('SELECT * FROM order_items WHERE order_id = $1', [orderId]);
    assert.deepEqual(items.rows, [{
      order_id: orderId,
      product_id: 'ori',
      product_name: 'Ori',
      quantity: 2,
      unit_price_cents: 1200,
      line_total_cents: 2400,
    }]);

    await assert.rejects(database.query(`
      INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price_cents, line_total_cents)
      VALUES ('22222222-2222-4222-8222-222222222222', 'ori', 'Ori', 1, 1200, 1200)
    `));
    await database.query('DELETE FROM orders WHERE id = $1', [orderId]);
    assert.equal((await database.query('SELECT * FROM order_items')).rows.length, 0);
  } finally {
    await database.close();
  }
});
