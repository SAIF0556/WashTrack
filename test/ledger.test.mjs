import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import {
  createCustomer,
  createLaundryOrder,
  deleteLaundryOrder,
  getCustomerHisabLedger,
  getOutboxItems,
  recordHisabPayment,
  saveShopSettings,
} from '../src/database/queries.js';
import { flushOutbox, pullFromCloud } from '../src/services/sync.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';

const linkShop = (server) => {
  server?.seed('shops', { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' });
  return saveShopSettings(
    { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' },
    { enqueue: false }
  );
};

const newOrder = (customerId, totalAmount, extra = {}) =>
  createLaundryOrder({
    customerId,
    uppersCount: 1,
    lowersCount: 0,
    bedsheetsCount: 0,
    jacketsCount: 0,
    totalClothes: 1,
    totalAmount,
    returnDate: '2026-12-30T10:00:00.000Z',
    ...extra,
  });

const paidOf = async (db, orderId) =>
  (await db.getFirstAsync(`SELECT paid_amount FROM laundry_orders WHERE id = ?`, [orderId])).paid_amount;

const ledgerFor = async (customerId) =>
  (await getCustomerHisabLedger()).find((r) => r.customer_id === customerId);

test('payments recorded on two devices for one order both count after a pull', async () => {
  const { db, server } = await setup();
  await linkShop(server);
  const customer = await createCustomer('Asha', '', '');
  const orderId = await newOrder(customer.id, 100);
  await recordHisabPayment({ customerId: customer.id, orderId, amount: 50 });
  await flushOutbox();

  // Device B records ₹30 for the same order and uploads its stale view of the order.
  const remoteOrder = server.rows('laundry_orders').find((o) => o.id === orderId);
  await server.from('hisab_payments').upsert({
    id: 'payment-from-b',
    shop_id: SHOP_ID,
    customer_id: customer.id,
    order_id: orderId,
    amount: 30,
    note: null,
    paid_at: '2026-12-23T10:00:00.000Z',
    created_at: '2026-12-23T10:00:00.000Z',
  });
  await server.from('laundry_orders').upsert({ ...remoteOrder, paid_amount: 30 });

  await pullFromCloud(SHOP_ID);
  assert.equal(await paidOf(db, orderId), 80);
  assert.equal((await ledgerFor(customer.id)).total_paid, 80);

  // The corrected order goes back up once; after that the devices agree.
  await flushOutbox();
  assert.equal(server.rows('laundry_orders').find((o) => o.id === orderId).paid_amount, 80);
  await pullFromCloud(SHOP_ID);
  assert.equal((await getOutboxItems()).length, 0, 'no upload ping-pong once converged');
});

test('a payment above everything owed is kept as credit and used by the next order', async () => {
  const { db } = await setup({ server: false });
  const customer = await createCustomer('Bala', '', '');
  const first = await newOrder(customer.id, 100);

  await recordHisabPayment({ customerId: customer.id, amount: 150 });
  assert.equal(await paidOf(db, first), 100);
  let row = await ledgerFor(customer.id);
  assert.equal(row.balance_due, 0);
  assert.equal(row.credit, 50);
  assert.equal(row.total_paid, 150);

  const second = await newOrder(customer.id, 40);
  assert.equal(await paidOf(db, second), 40);
  row = await ledgerFor(customer.id);
  assert.equal(row.credit, 10);
});

test('paying more than one order owes moves the rest to the next unpaid order', async () => {
  const { db } = await setup({ server: false });
  const customer = await createCustomer('Chitra', '', '');
  const a = await newOrder(customer.id, 50, { intakeDate: '2026-12-01T10:00:00.000Z' });
  const b = await newOrder(customer.id, 50, { intakeDate: '2026-12-02T10:00:00.000Z' });

  await recordHisabPayment({ customerId: customer.id, orderId: a, amount: 80 });
  assert.equal(await paidOf(db, a), 50);
  assert.equal(await paidOf(db, b), 30);
});

test('deleting a paid order moves its payment to the customer\'s other unpaid order', async () => {
  const { db } = await setup({ server: false });
  const customer = await createCustomer('Deepa', '', '');
  const a = await newOrder(customer.id, 50, { intakeDate: '2026-12-01T10:00:00.000Z', paidAmount: 50 });
  const b = await newOrder(customer.id, 50, { intakeDate: '2026-12-02T10:00:00.000Z' });
  assert.equal(await paidOf(db, b), 0);

  await deleteLaundryOrder(a);
  assert.equal(await paidOf(db, b), 50);
});

test('a lump-sum payment pays the oldest orders first', async () => {
  const { db } = await setup({ server: false });
  const customer = await createCustomer('Esha', '', '');
  const o3 = await newOrder(customer.id, 30, { intakeDate: '2026-12-03T10:00:00.000Z' });
  const o1 = await newOrder(customer.id, 30, { intakeDate: '2026-12-01T10:00:00.000Z' });
  const o2 = await newOrder(customer.id, 30, { intakeDate: '2026-12-02T10:00:00.000Z' });

  await recordHisabPayment({ customerId: customer.id, amount: 50 });
  assert.deepEqual([await paidOf(db, o1), await paidOf(db, o2), await paidOf(db, o3)], [30, 20, 0]);
});
