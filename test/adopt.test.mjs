import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import {
  createCustomer,
  createExpense,
  createLaundryOrder,
  getOutboxItems,
  recordHisabPayment,
} from '../src/database/queries.js';
import { ensureCloudShopForUser, flushOutbox } from '../src/services/sync.js';

const order = (customerId) => ({
  customerId,
  uppersCount: 1,
  lowersCount: 0,
  bedsheetsCount: 0,
  jacketsCount: 0,
  totalClothes: 1,
  totalAmount: 10,
  returnDate: '2026-12-30T10:00:00.000Z',
});

test('relinking an already synced shop (every app start) queues nothing for upload', async () => {
  await setup();
  await ensureCloudShopForUser(OWNER_A);
  const customer = await createCustomer('Asha', '', '');
  for (let i = 0; i < 5; i += 1) await createLaundryOrder(order(customer.id));
  await flushOutbox();
  assert.equal((await getOutboxItems()).length, 0);

  await ensureCloudShopForUser(OWNER_A); // what app start and reconnect do

  assert.deepEqual(
    (await getOutboxItems()).map((i) => `${i.table_name}:${i.record_id}`),
    [],
    'nothing new to upload'
  );
});

test('records made offline before sign-in are adopted and queued exactly once', async () => {
  const { db, server } = await setup();
  const customer = await createCustomer('Bala', '', '');
  const orderId = await createLaundryOrder(order(customer.id));
  await recordHisabPayment({ customerId: customer.id, amount: 5 });
  await createExpense({ title: 'Soap', amount: 40 });

  const shop = await ensureCloudShopForUser(OWNER_A);

  const queued = await getOutboxItems();
  const tables = queued.map((i) => i.table_name).sort();
  assert.deepEqual(tables, ['customers', 'expenses', 'hisab_payments', 'laundry_orders']);
  for (const item of queued) {
    assert.equal(JSON.parse(item.payload).shop_id, shop.id, `${item.table_name} carries the cloud shop id`);
  }
  const local = await db.getFirstAsync(`SELECT shop_id FROM laundry_orders WHERE id = ?`, [orderId]);
  assert.equal(local.shop_id, shop.id);

  await flushOutbox();
  assert.equal(server.rows('laundry_orders')[0].shop_id, shop.id);

  await ensureCloudShopForUser(OWNER_A);
  assert.equal((await getOutboxItems()).length, 0, 'adopted records are not queued again');
});
