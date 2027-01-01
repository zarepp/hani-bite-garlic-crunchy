import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { getPricing } from '../lib/pricing.js';

test('upgrades existing order snapshots and enforces the order-item relationship', async () => {
  const database = new PGlite();
  await database.waitReady;
  const schema = await readFile(new URL('../db/migrations/001_initial_schema.sql', import.meta.url), 'utf8');
  const oldOrdersTable = schema.slice(
    schema.indexOf('CREATE TABLE IF NOT EXISTS orders'),
    schema.indexOf('CREATE TABLE IF NOT EXISTS order_items'),
  ).replace("  payment_method text NOT NULL DEFAULT 'billplz' CHECK (payment_method IN ('billplz', 'cash_on_delivery')),\n", '')
    .replace('  billplz_collection_id text,', '  billplz_collection_id text NOT NULL,')
    .replace(/ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method[\s\S]*$/, '');
  const orderId = '11111111-1111-4111-8111-111111111111';

  try {
    await database.exec(oldOrdersTable);
    await database.query(`
      INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items,
        subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_collection_id)
      VALUES ($1, 'Test', 'test@example.invalid', '0123456789', '123 Test Street', $2::jsonb,
        2400, 800, 3200, 'pending', 'test-collection')
    `, [orderId, JSON.stringify([{ id: 'ori', name: 'Ori', quantity: 2, priceCents: 1200, lineTotalCents: 2400 }])]);

    const invalidOrderId = '22222222-2222-4222-8222-222222222222';
    await database.query(`
      INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items,
        subtotal_cents, delivery_fee_cents, total_cents, payment_status, billplz_collection_id)
      VALUES ($1, 'Test', 'test@example.invalid', '0123456789', '123 Test Street', $2::jsonb,
        0, 800, 800, 'pending', 'test-collection')
    `, [invalidOrderId, JSON.stringify([{ id: 'ori', name: 'Ori', quantity: 0, priceCents: 1200, lineTotalCents: 0 }])]);
    await assert.rejects(database.query(schema));
    const columns = await database.query(`SELECT column_name FROM information_schema.columns
      WHERE table_name = 'orders' AND column_name = 'payment_method'`);
    assert.equal(columns.rows.length, 0);
    await database.query('DELETE FROM orders WHERE id = $1', [invalidOrderId]);

    await database.query(schema);
    const migrated = await database.query('SELECT payment_method, billplz_collection_id FROM orders WHERE id = $1', [orderId]);
    assert.deepEqual(migrated.rows, [{ payment_method: 'billplz', billplz_collection_id: 'test-collection' }]);
    await database.exec('ALTER TABLE email_jobs DROP CONSTRAINT email_jobs_operator_only_pending_check');
    await database.query(`INSERT INTO email_jobs (order_id, kind) VALUES ($1, 'order_confirmation'), ($1, 'payment_confirmation')`, [orderId]);
    await database.query(schema);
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

test('seeds the combo and only applies its promotion inside the promotion window', async () => {
  const database = new PGlite();
  await database.waitReady;
  const schema = [await readFile(new URL('../db/migrations/001_initial_schema.sql', import.meta.url), 'utf8'),
    await readFile(new URL('../db/migrations/002_combo_promotions.sql', import.meta.url), 'utf8')];
  const sql = async (strings) => (await database.query(strings.join(''))).rows;
  try {
    for (const migration of [...schema, ...schema]) await database.query(migration);
    let pricing = await getPricing(sql);
    assert.equal(pricing.prices.combo, 5000);
    assert.equal(pricing.regularPrices.combo, 5500);
    assert.deepEqual(pricing.freeDelivery, ['combo']);
    assert.equal(pricing.prices.ori, 1200);

    await database.exec("UPDATE product_prices SET promo_ends_at = now() - interval '1 day' WHERE product_id = 'combo'");
    pricing = await getPricing(sql);
    assert.equal(pricing.prices.combo, 5500);
    await assert.rejects(database.exec("UPDATE product_prices SET promo_price_cents = 5500 WHERE product_id = 'combo'"));
  } finally {
    await database.close();
  }
});
