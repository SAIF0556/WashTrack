import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import { getMeta, saveShopSettings } from '../src/database/queries.js';
import { pullFromCloud } from '../src/services/sync.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';

const linkShop = (server) => {
  server.seed('shops', { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' });
  return saveShopSettings(
    { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' },
    { enqueue: false }
  );
};

const orderRow = (id, extra = {}) => ({
  id,
  shop_id: SHOP_ID,
  customer_id: CUSTOMER_ID,
  uppers_count: 1,
  lowers_count: 0,
  bedsheets_count: 0,
  jackets_count: 0,
  total_clothes: 1,
  total_amount: 10,
  paid_amount: 0,
  intake_date: '2026-12-20T10:00:00.000Z',
  return_date: '2026-12-22T10:00:00.000Z',
  returned: false,
  notes: null,
  source: 'manual',
  deleted_at: null,
  ...extra,
});

const localCount = async (db, table) => (await db.getFirstAsync(`SELECT COUNT(*) AS n FROM ${table}`)).n;

test('W-3: the pull cursor follows server time, so a device clock running ahead misses nothing', async () => {
  const { db, server } = await setup();
  // The server's clock is 10 minutes behind this device's clock.
  server.clockMicros = (Date.now() - 10 * 60 * 1000) * 1000;
  await linkShop(server);
  server.seed('customers', { id: CUSTOMER_ID, shop_id: SHOP_ID, name: 'Asha' });
  server.seed('laundry_orders', orderRow('order-1'));

  await pullFromCloud(SHOP_ID);
  assert.equal(await localCount(db, 'laundry_orders'), 1);

  // Another device uploads a new order a few seconds later (server time).
  server.advance(5000);
  await server.from('laundry_orders').upsert(orderRow('order-2'), { onConflict: 'id' });

  await pullFromCloud(SHOP_ID);
  assert.equal(await localCount(db, 'laundry_orders'), 2, 'order-2 must be pulled');

  const cursor = await getMeta(`pull_cursor_v2:${SHOP_ID}:laundry_orders`);
  const newest = server.rows('laundry_orders').at(-1).updated_at;
  assert.equal(cursor, newest, 'cursor is the newest server updated_at received');
});

test('W-3: a record created offline days ago reaches devices that synced since', async () => {
  const { db, server } = await setup(); // server stamps updated_at on INSERT (migration 003)
  await linkShop(server);
  server.seed('customers', { id: CUSTOMER_ID, shop_id: SHOP_ID, name: 'Asha' });
  server.seed('laundry_orders', orderRow('order-1'));
  await pullFromCloud(SHOP_ID);

  server.advance(60 * 60 * 1000);
  // Uploaded now, but stamped by the offline device two days ago.
  await server
    .from('laundry_orders')
    .upsert(orderRow('offline-order', { created_at: '2026-12-21T08:00:00.000Z', updated_at: '2026-12-21T08:00:00.000Z' }), {
      onConflict: 'id',
    });

  await pullFromCloud(SHOP_ID);
  const row = await db.getFirstAsync(`SELECT id FROM laundry_orders WHERE id = 'offline-order'`);
  assert.ok(row, 'offline-created order must be pulled');
});
