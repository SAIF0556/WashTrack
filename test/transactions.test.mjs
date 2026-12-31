import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import {
  createCustomer,
  createExpense,
  createLaundryOrder,
  getOutboxItems,
  recordHisabPayment,
  saveShopSettings,
} from '../src/database/queries.js';
import { pullFromCloud } from '../src/services/sync.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';

const linkShop = () =>
  saveShopSettings(
    { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' },
    { enqueue: false }
  );

const order = (customerId, extra = {}) => ({
  customerId,
  uppersCount: 1,
  lowersCount: 1,
  bedsheetsCount: 0,
  jacketsCount: 0,
  totalClothes: 2,
  totalAmount: 20,
  returnDate: '2026-12-25T10:00:00.000Z',
  ...extra,
});

const count = async (db, table) => (await db.getFirstAsync(`SELECT COUNT(*) AS n FROM ${table}`)).n;

test('a failed enqueue rolls back the order and its intake payment', async () => {
  const { db } = await setup({ server: false });
  await linkShop();
  const customer = await createCustomer('Asha', '', '');
  await db.execAsync('DROP TABLE sync_outbox');

  await assert.rejects(createLaundryOrder(order(customer.id, { paidAmount: 20 })));

  assert.equal(await count(db, 'laundry_orders'), 0);
  assert.equal(await count(db, 'hisab_payments'), 0);
});

test('concurrent local writes and a pull all succeed without nested transactions', async () => {
  const { db, server } = await setup();
  await linkShop();
  const customer = await createCustomer('Asha', '', '');
  const remoteCustomer = server.seed('customers', { id: 'rc-1', shop_id: SHOP_ID, name: 'Remote' });
  server.seed('laundry_orders', {
    id: 'ro-1',
    shop_id: SHOP_ID,
    customer_id: remoteCustomer.id,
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
    source: 'manual',
  });

  await Promise.all([
    createLaundryOrder(order(customer.id)),
    createLaundryOrder(order(customer.id, { paidAmount: 20 })),
    recordHisabPayment({ customerId: customer.id, amount: 5 }),
    createExpense({ title: 'Soap', amount: 50 }),
    pullFromCloud(SHOP_ID),
  ]);

  assert.equal(await count(db, 'laundry_orders'), 3);
  assert.equal(await count(db, 'expenses'), 1);
  const queued = await getOutboxItems();
  assert.ok(queued.some((i) => i.table_name === 'expenses'));
});
