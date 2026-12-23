import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A, OWNER_B } from './helpers.mjs';
import {
  createCustomer,
  createLaundryOrder,
  getOutboxItems,
  getShopSettings,
  saveShopSettings,
  setMeta,
  wipeLocalData,
} from '../src/database/queries.js';
import { ensureCloudShopForUser, flushOutbox } from '../src/services/sync.js';

const SHOP_A = '11111111-1111-4111-8111-111111111111';

const seedAccountA = async (server) => {
  server.seed('shops', { id: SHOP_A, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' });
  await saveShopSettings(
    { id: SHOP_A, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' },
    { enqueue: false }
  );
  const customer = await createCustomer('Asha customer', '', '');
  await createLaundryOrder({
    customerId: customer.id,
    uppersCount: 1,
    lowersCount: 0,
    bedsheetsCount: 0,
    jacketsCount: 0,
    totalClothes: 1,
    totalAmount: 10,
    returnDate: '2026-12-30T10:00:00.000Z',
  });
};

const count = async (db, table) => (await db.getFirstAsync(`SELECT COUNT(*) AS n FROM ${table}`)).n;

test("signing in as another account removes the previous account's synced data first", async () => {
  const { db, server } = await setup();
  await seedAccountA(server);
  await flushOutbox(); // everything of A's is safely in the cloud

  const shop = await ensureCloudShopForUser(OWNER_B);

  assert.equal(await count(db, 'customers'), 0);
  assert.equal(await count(db, 'laundry_orders'), 0);
  assert.equal(shop.owner_id, OWNER_B.id);
  assert.notEqual(shop.shop_code, 'asha-0001');
  const shopsOfB = server.rows('shops').filter((s) => s.owner_id === OWNER_B.id);
  assert.equal(shopsOfB.length, 1);
});

test("signing in as another account is refused while the previous account's changes are unsent", async () => {
  const { db, server } = await setup();
  await seedAccountA(server); // not flushed: A's order is still queued

  await assert.rejects(ensureCloudShopForUser(OWNER_B), (error) => error.code === 'ACCOUNT_MISMATCH');

  assert.equal(await count(db, 'laundry_orders'), 1, "A's data is kept");
  assert.equal((await getShopSettings()).owner_id, OWNER_A.id);
  assert.equal(server.rows('shops').filter((s) => s.owner_id === OWNER_B.id).length, 0);
});

test('two simultaneous sign-in links for a new user create exactly one shop', async () => {
  const { server } = await setup();

  const [first, second] = await Promise.all([
    ensureCloudShopForUser(OWNER_B),
    ensureCloudShopForUser(OWNER_B),
  ]);

  assert.equal(first.id, second.id);
  assert.equal(server.rows('shops').filter((s) => s.owner_id === OWNER_B.id).length, 1);
});

test('a shop code that is already taken is replaced with a new one', async () => {
  const { server } = await setup();
  // This phone remembers B's shop code, but B's cloud shop is gone and another
  // shop now uses that code.
  await saveShopSettings(
    { id: 'old-shop-of-b', owner_id: OWNER_B.id, shop_code: 'taken-code', shop_name: 'Bala Wash' },
    { enqueue: false }
  );
  server.seed('shops', { owner_id: OWNER_A.id, shop_code: 'taken-code', shop_name: 'Asha Laundry' });

  const shop = await ensureCloudShopForUser(OWNER_B);

  assert.equal(shop.owner_id, OWNER_B.id);
  assert.notEqual(shop.shop_code, 'taken-code');
});

test('wiping local data resets the phone to an empty local shop', async () => {
  const { db, server } = await setup();
  await seedAccountA(server);
  await setMeta('offline_mode_enabled', 'true');

  await wipeLocalData();

  for (const table of ['customers', 'laundry_orders', 'hisab_payments', 'expenses', 'app_meta']) {
    assert.equal(await count(db, table), 0, `${table} is empty`);
  }
  assert.equal((await getOutboxItems()).length, 0);
  const shop = await getShopSettings();
  assert.equal(shop.id, 'local-shop');
  assert.equal(shop.owner_id, null);
});
