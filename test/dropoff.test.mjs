import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, OWNER_A } from './helpers.mjs';
import { saveShopSettings } from '../src/database/queries.js';
import { approveDropoffRequest, flushOutbox, rejectDropoffRequest } from '../src/services/sync.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '33333333-3333-4333-8333-333333333333';

const prepare = async (status = 'pending') => {
  const ctx = await setup();
  ctx.server.seed('shops', { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry', qr_enabled: true });
  await saveShopSettings(
    { id: SHOP_ID, owner_id: OWNER_A.id, shop_code: 'asha-0001', shop_name: 'Asha Laundry', qr_enabled: 1 },
    { enqueue: false }
  );
  const request = ctx.server.seed('dropoff_requests', {
    id: REQUEST_ID,
    shop_id: SHOP_ID,
    token_number: '#01',
    customer_name: 'Farah',
    customer_phone: '9000000001',
    identification: 'Room 7',
    uppers_count: 2,
    lowers_count: 1,
    bedsheets_count: 0,
    jackets_count: 0,
    total_clothes: 3,
    total_amount: 30,
    return_date: '2026-12-26T10:00:00.000Z',
    status,
  });
  return { ...ctx, request };
};

const liveOrders = async (db) =>
  (await db.getFirstAsync(`SELECT COUNT(*) AS n FROM laundry_orders WHERE deleted_at IS NULL`)).n;

test('retrying an approval after the status update failed creates only one order', async () => {
  const { db, server, request } = await prepare();
  let failOnce = true;
  server.beforeWrite = async ({ table, op }) => {
    if (table === 'dropoff_requests' && op === 'update' && failOnce) {
      failOnce = false;
      return { message: 'Network request failed' };
    }
    return null;
  };

  await assert.rejects(approveDropoffRequest(request));
  await approveDropoffRequest(request);

  assert.equal(await liveOrders(db), 1);
  assert.equal(server.rows('dropoff_requests')[0].status, 'approved');
});

test('approving a request another device already approved converges on one order', async () => {
  const { server, request } = await prepare('approved');
  // The other device's order, keyed by the request id.
  server.seed('laundry_orders', {
    id: REQUEST_ID,
    shop_id: SHOP_ID,
    customer_id: 'customer-on-other-device',
    uppers_count: 2,
    lowers_count: 1,
    bedsheets_count: 0,
    jackets_count: 0,
    total_clothes: 3,
    total_amount: 30,
    paid_amount: 0,
    intake_date: '2026-12-23T10:00:00.000Z',
    return_date: '2026-12-26T10:00:00.000Z',
    returned: false,
    source: 'qr',
  });

  await approveDropoffRequest(request);
  await flushOutbox();

  assert.equal(server.rows('laundry_orders').length, 1);
});

test('approving a request already rejected elsewhere leaves no order and says why', async () => {
  const { db, request } = await prepare('rejected');

  await assert.rejects(approveDropoffRequest(request), /already rejected/);
  assert.equal(await liveOrders(db), 0);
});

test('rejecting a request already approved elsewhere is refused', async () => {
  const { server } = await prepare('approved');

  await assert.rejects(rejectDropoffRequest(REQUEST_ID), /already approved/);
  assert.equal(server.rows('dropoff_requests')[0].status, 'approved');
});
