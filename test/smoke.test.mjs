import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { createCustomer, searchCustomers, getShopSettings } from '../src/database/queries.js';

test('initDB creates the schema and seeds the local shop', async () => {
  await setup({ server: false });
  const shop = await getShopSettings();
  assert.equal(shop.id, 'local-shop');
});

test('customers can be created and searched', async () => {
  await setup({ server: false });
  const customer = await createCustomer('Asha', 'Room 1', '9999900000');
  const found = await searchCustomers('Ash');
  assert.equal(found.length, 1);
  assert.equal(found[0].id, customer.id);
});
