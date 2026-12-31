import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import {
  createCustomer,
  createLaundryOrder,
  enqueueSync,
  getOutboxItems,
  removeOutboxItem,
  saveShopSettings,
  updateLaundryOrderStatus,
} from '../src/database/queries.js';
import { flushOutbox } from '../src/services/sync.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';

const linkShop = () =>
  saveShopSettings(
    { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry' },
    { enqueue: false }
  );

test('removing an outbox item that was re-enqueued after it was read keeps the newer payload', async () => {
  await setup({ server: false });
  await enqueueSync('customers', 'c1', { id: 'c1', name: 'Old' });
  const [readItem] = await getOutboxItems();

  await enqueueSync('customers', 'c1', { id: 'c1', name: 'New' });
  await removeOutboxItem(readItem.id, readItem.version);

  const items = await getOutboxItems();
  assert.equal(items.length, 1);
  assert.equal(JSON.parse(items[0].payload).name, 'New');
});

test('an edit made while its upload is in flight is still uploaded afterwards', async () => {
  const { server } = await setup();
  await linkShop();
  const customer = await createCustomer('Asha', '', '');
  const orderId = await createLaundryOrder({
    customerId: customer.id,
    uppersCount: 2,
    lowersCount: 0,
    bedsheetsCount: 0,
    jacketsCount: 0,
    totalClothes: 2,
    totalAmount: 20,
    returnDate: '2026-12-25T10:00:00.000Z',
  });

  let editedMidFlight = false;
  server.beforeWrite = async ({ table }) => {
    if (table === 'laundry_orders' && !editedMidFlight) {
      editedMidFlight = true;
      await updateLaundryOrderStatus(orderId, true);
    }
    return null;
  };

  await flushOutbox();
  const pending = await getOutboxItems();
  assert.equal(pending.length, 1, 'the mid-flight edit must stay queued');
  assert.equal(JSON.parse(pending[0].payload).returned, true);

  await flushOutbox();
  const remote = server.rows('laundry_orders').find((o) => o.id === orderId);
  assert.equal(remote.returned, true);
  assert.equal((await getOutboxItems()).length, 0);
});
