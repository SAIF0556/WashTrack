import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import { saveShopSettings } from '../src/database/queries.js';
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

test('W-4: a first pull larger than the server row limit fetches every row', async () => {
  const { db, server } = await setup({ serverOptions: { maxRows: 100 } });
  await linkShop(server);
  server.seed('customers', { id: CUSTOMER_ID, shop_id: SHOP_ID, name: 'Asha' });
  for (let i = 0; i < 1250; i += 1) {
    server.seed('laundry_orders', orderRow(`order-${String(i).padStart(4, '0')}`));
  }

  await pullFromCloud(SHOP_ID);
  assert.equal(await localCount(db, 'laundry_orders'), 1250);
});

test('W-4: pagination does not skip rows that share the same updated_at', async () => {
  const { db, server } = await setup({ serverOptions: { maxRows: 100 } });
  await linkShop(server);
  server.seed('customers', { id: CUSTOMER_ID, shop_id: SHOP_ID, name: 'Asha' });
  const sameInstant = '2026-12-23T09:30:00.000000+00:00';
  for (let i = 0; i < 250; i += 1) {
    server.seed('laundry_orders', orderRow(`tie-${String(i).padStart(3, '0')}`, { updated_at: sameInstant }));
  }

  await pullFromCloud(SHOP_ID);
  assert.equal(await localCount(db, 'laundry_orders'), 250);
});
