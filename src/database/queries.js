import { getDB, withWriteTransaction } from './db';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';

const nowIso = () => new Date().toISOString();

// Convention: functions ending in `Tx` take the `db` handle of an open write
// transaction and must only be called from inside withWriteTransaction. The
// public functions without the suffix wrap them in their own transaction.

// -- META & SYNC OUTBOX --

export const getMeta = async (key) => {
  const db = getDB();
  const row = await db.getFirstAsync(`SELECT value FROM app_meta WHERE key = ?`, [key]);
  return row ? row.value : null;
};

export const setMetaTx = async (db, key, value) => {
  if (value === null || value === undefined) {
    await db.runAsync(`DELETE FROM app_meta WHERE key = ?`, [key]);
    return;
  }
  await db.runAsync(
    `INSERT INTO app_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, String(value)]
  );
};

export const setMeta = (key, value) => withWriteTransaction((db) => setMetaTx(db, key, value));

export const enqueueSyncTx = async (db, tableName, recordId, payload, operation = 'upsert') => {
  const id = uuidv4();
  await db.runAsync(
    `INSERT INTO sync_outbox (id, table_name, record_id, operation, payload, retry_count, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT(table_name, record_id) DO UPDATE SET
       operation = excluded.operation,
       payload = excluded.payload,
       last_error = NULL,
       created_at = excluded.created_at,
       version = sync_outbox.version + 1`,
    [id, tableName, recordId, operation, JSON.stringify(payload), nowIso()]
  );
};

export const enqueueSync = (tableName, recordId, payload, operation = 'upsert') =>
  withWriteTransaction((db) => enqueueSyncTx(db, tableName, recordId, payload, operation));

export const getPendingOutboxCount = async () => {
  const db = getDB();
  const row = await db.getFirstAsync(`SELECT COUNT(*) as count FROM sync_outbox`);
  return row?.count || 0;
};

export const getOutboxItems = async () => {
  const db = getDB();
  return db.getAllAsync(`SELECT * FROM sync_outbox ORDER BY created_at ASC`);
};

/**
 * Removes an uploaded outbox item, but only if it still holds the payload that
 * was uploaded. If the record was edited (re-enqueued) while the upload was in
 * flight, its version has moved on and the newer payload stays queued.
 */
export const removeOutboxItem = (id, version) =>
  withWriteTransaction((db) =>
    db.runAsync(`DELETE FROM sync_outbox WHERE id = ? AND version = ?`, [id, version])
  );

export const markOutboxError = (id, version, errorMessage) =>
  withWriteTransaction((db) =>
    db.runAsync(
      `UPDATE sync_outbox SET retry_count = retry_count + 1, last_error = ? WHERE id = ? AND version = ?`,
      [String(errorMessage || 'Sync error').slice(0, 300), id, version]
    )
  );

// -- SHOP SETTINGS --

const DEFAULT_SHOP = {
  id: 'local-shop',
  owner_id: null,
  shop_code: null,
  shop_name: 'My Laundry Shop',
  phone_number: '',
  qr_enabled: 0,
  uppers_price: 10,
  lowers_price: 10,
  bedsheets_price: 20,
  jackets_price: 20,
  expo_push_token: null,
};

export const readShopSettings = async (db) => {
  const row = await db.getFirstAsync(`SELECT * FROM shop_settings LIMIT 1`);
  return row || { ...DEFAULT_SHOP };
};

export const getShopSettings = () => readShopSettings(getDB());

const activeShopIdTx = async (db) => {
  const shop = await readShopSettings(db);
  return shop?.id && shop.id !== 'local-shop' ? shop.id : null;
};

export const getActiveShopId = () => activeShopIdTx(getDB());

export const saveShopSettingsTx = async (db, updates, { enqueue = true } = {}) => {
  const current = await readShopSettings(db);
  const ts = nowIso();
  const next = {
    ...current,
    ...updates,
    updated_at: updates.updated_at || ts,
  };

  await db.runAsync(`DELETE FROM shop_settings`);
  await db.runAsync(
    `INSERT INTO shop_settings (
      id, owner_id, shop_code, shop_name, phone_number, qr_enabled,
      uppers_price, lowers_price, bedsheets_price, jackets_price, expo_push_token, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      next.id,
      next.owner_id || null,
      next.shop_code || null,
      next.shop_name || 'My Laundry Shop',
      next.phone_number || null,
      next.qr_enabled ? 1 : 0,
      Number(next.uppers_price) || 10,
      Number(next.lowers_price) || 10,
      Number(next.bedsheets_price) || 20,
      Number(next.jackets_price) || 20,
      next.expo_push_token || null,
      next.updated_at,
    ]
  );

  if (enqueue && next.id && next.id !== 'local-shop' && next.owner_id) {
    await enqueueSyncTx(db, 'shops', next.id, {
      id: next.id,
      owner_id: next.owner_id,
      shop_code: next.shop_code,
      shop_name: next.shop_name,
      phone_number: next.phone_number || null,
      qr_enabled: Boolean(next.qr_enabled),
      prices: {
        uppers: Number(next.uppers_price) || 10,
        lowers: Number(next.lowers_price) || 10,
        bedsheets: Number(next.bedsheets_price) || 20,
        jackets: Number(next.jackets_price) || 20,
      },
      expo_push_token: next.expo_push_token || null,
      updated_at: next.updated_at,
    });
  }

  return next;
};

export const saveShopSettings = (updates, options) =>
  withWriteTransaction((db) => saveShopSettingsTx(db, updates, options));

/**
 * Removes every record from this phone and resets it to an empty local shop.
 * Used on sign-out, and before another account links to this phone, so one
 * account's customers, orders and payments are never shown to another.
 */
export const wipeLocalDataTx = async (db) => {
  // Children before parents (local foreign keys are enforced).
  for (const table of ['hisab_payments', 'laundry_orders', 'customers', 'expenses', 'sync_outbox', 'app_meta', 'shop_settings']) {
    await db.runAsync(`DELETE FROM ${table}`);
  }
  await db.runAsync(
    `INSERT INTO shop_settings (
      id, shop_name, qr_enabled, uppers_price, lowers_price, bedsheets_price, jackets_price, updated_at
    ) VALUES ('local-shop', 'My Laundry Shop', 0, 10, 10, 20, 20, ?)`,
    [nowIso()]
  );
};

export const wipeLocalData = () => withWriteTransaction(wipeLocalDataTx);

/**
 * Reassigns guest/offline records created prior to Google sign-in to the user's
 * cloud shop ID and enqueues them so offline work uploads cleanly.
 */
export const adoptLocalRecordsForShopTx = async (db, shopId) => {
  if (!shopId || shopId === 'local-shop') return;

  await db.runAsync(
    `UPDATE customers SET shop_id = ? WHERE shop_id IS NULL OR shop_id = 'local-shop'`,
    [shopId]
  );
  await db.runAsync(
    `UPDATE laundry_orders SET shop_id = ? WHERE shop_id IS NULL OR shop_id = 'local-shop'`,
    [shopId]
  );
  await db.runAsync(
    `UPDATE hisab_payments SET shop_id = ? WHERE shop_id IS NULL OR shop_id = 'local-shop'`,
    [shopId]
  );
  await db.runAsync(
    `UPDATE expenses SET shop_id = ? WHERE shop_id IS NULL OR shop_id = 'local-shop'`,
    [shopId]
  );

  const customers = await db.getAllAsync(`SELECT * FROM customers WHERE shop_id = ?`, [shopId]);
  for (const c of customers) {
    await enqueueSyncTx(db, 'customers', c.id, {
      id: c.id,
      shop_id: shopId,
      name: c.name,
      identification: c.identification,
      phone_number: c.phone_number,
      created_at: c.created_at,
      updated_at: c.updated_at || nowIso(),
      deleted_at: c.deleted_at || null,
    });
  }

  const orders = await db.getAllAsync(`SELECT * FROM laundry_orders WHERE shop_id = ?`, [shopId]);
  for (const o of orders) {
    await enqueueSyncTx(db, 'laundry_orders', o.id, {
      ...serializeOrderPayload(o, shopId),
      updated_at: o.updated_at || nowIso(),
    });
  }

  const payments = await db.getAllAsync(`SELECT * FROM hisab_payments WHERE shop_id = ?`, [shopId]);
  for (const p of payments) {
    await enqueueSyncTx(db, 'hisab_payments', p.id, {
      id: p.id,
      shop_id: shopId,
      customer_id: p.customer_id,
      order_id: p.order_id || null,
      amount: p.amount,
      note: p.note || null,
      paid_at: p.paid_at,
      created_at: p.created_at,
      updated_at: p.updated_at || nowIso(),
    });
  }

  const expenses = await db.getAllAsync(`SELECT * FROM expenses WHERE shop_id = ?`, [shopId]);
  for (const e of expenses) {
    await enqueueSyncTx(db, 'expenses', e.id, serializeExpensePayload(e, shopId));
  }
};

export const adoptLocalRecordsForShop = (shopId) =>
  withWriteTransaction((db) => adoptLocalRecordsForShopTx(db, shopId));

// -- CUSTOMERS --

export const searchCustomers = async (query) => {
  const db = getDB();
  const q = `%${query}%`;
  return db.getAllAsync(
    `SELECT * FROM customers
     WHERE deleted_at IS NULL AND (name LIKE ? OR phone_number LIKE ? OR identification LIKE ?)
     ORDER BY name ASC LIMIT 10`,
    [q, q, q]
  );
};

export const getCustomerById = async (id) => {
  const db = getDB();
  return db.getFirstAsync(
    `SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL`,
    [id]
  );
};

export const findExistingCustomer = async (name, phoneNumber, db = getDB()) => {
  if (phoneNumber && phoneNumber.trim()) {
    const byPhone = await db.getFirstAsync(
      `SELECT * FROM customers WHERE deleted_at IS NULL AND phone_number = ? LIMIT 1`,
      [phoneNumber.trim()]
    );
    if (byPhone) return byPhone;
  }
  return db.getFirstAsync(
    `SELECT * FROM customers WHERE deleted_at IS NULL AND lower(name) = lower(?) LIMIT 1`,
    [name.trim()]
  );
};

export const createCustomerTx = async (db, name, identification, phoneNumber) => {
  const id = uuidv4();
  const shopId = await activeShopIdTx(db);
  const ts = nowIso();

  await db.runAsync(
    `INSERT INTO customers (id, shop_id, name, identification, phone_number, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, shopId, name, identification || null, phoneNumber || null, ts, ts]
  );

  if (shopId) {
    await enqueueSyncTx(db, 'customers', id, {
      id,
      shop_id: shopId,
      name,
      identification: identification || null,
      phone_number: phoneNumber || null,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    });
  }

  return { id, shop_id: shopId, name, identification, phoneNumber };
};

export const createCustomer = (name, identification, phoneNumber) =>
  withWriteTransaction((db) => createCustomerTx(db, name, identification, phoneNumber));

// -- LAUNDRY ORDERS --

const serializeOrderPayload = (orderRow, shopId) => ({
  id: orderRow.id,
  shop_id: shopId,
  customer_id: orderRow.customer_id,
  uppers_count: orderRow.uppers_count,
  lowers_count: orderRow.lowers_count,
  bedsheets_count: orderRow.bedsheets_count,
  jackets_count: orderRow.jackets_count,
  total_clothes: orderRow.total_clothes,
  total_amount: orderRow.total_amount,
  paid_amount: orderRow.paid_amount || 0,
  intake_date: orderRow.intake_date,
  return_date: orderRow.return_date,
  returned: Boolean(orderRow.returned),
  notes: orderRow.notes || null,
  source: orderRow.source || 'manual',
  created_at: orderRow.created_at,
  updated_at: orderRow.updated_at,
  deleted_at: orderRow.deleted_at || null,
});

const enqueueOrderTx = async (db, orderId, shopId) => {
  if (!shopId) return;
  const row = await db.getFirstAsync(`SELECT * FROM laundry_orders WHERE id = ?`, [orderId]);
  if (row) await enqueueSyncTx(db, 'laundry_orders', orderId, serializeOrderPayload(row, shopId));
};

export const createLaundryOrderTx = async (db, orderData) => {
  const id = orderData.id || uuidv4();
  const shopId = await activeShopIdTx(db);
  const ts = nowIso();
  const intakeDate = orderData.intakeDate || ts;
  const paidAmount = Number(orderData.paidAmount) || 0;

  await db.runAsync(
    `INSERT INTO laundry_orders (
      id, shop_id, customer_id, uppers_count, lowers_count, bedsheets_count, jackets_count,
      total_clothes, total_amount, paid_amount, intake_date, return_date, returned, notes, source,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      shopId,
      orderData.customerId,
      orderData.uppersCount,
      orderData.lowersCount,
      orderData.bedsheetsCount,
      orderData.jacketsCount,
      orderData.totalClothes,
      orderData.totalAmount,
      0,
      intakeDate,
      orderData.returnDate,
      0,
      orderData.notes || null,
      orderData.source || 'manual',
      ts,
      ts,
    ]
  );

  if (paidAmount > 0) {
    await recordHisabPaymentTx(db, {
      customerId: orderData.customerId,
      orderId: id,
      amount: paidAmount,
      note: 'Paid at intake',
    });
  } else {
    // Any credit the customer already has pays for the new order.
    await recomputeCustomerAllocationsTx(db, orderData.customerId);
  }

  await enqueueOrderTx(db, id, shopId);
  return id;
};

export const createLaundryOrder = (orderData) =>
  withWriteTransaction((db) => createLaundryOrderTx(db, orderData));

export const getActiveLaundryOrders = async () => {
  const db = getDB();
  return db.getAllAsync(
    `SELECT o.*, c.name as customer_name, c.identification, c.phone_number
     FROM laundry_orders o
     JOIN customers c ON o.customer_id = c.id
     WHERE o.deleted_at IS NULL AND c.deleted_at IS NULL
     ORDER BY o.return_date ASC`
  );
};

export const getLaundryOrderById = async (id) => {
  const db = getDB();
  return db.getFirstAsync(
    `SELECT o.*, c.name as customer_name, c.identification, c.phone_number
     FROM laundry_orders o
     JOIN customers c ON o.customer_id = c.id
     WHERE o.id = ? AND o.deleted_at IS NULL`,
    [id]
  );
};

export const updateLaundryOrderStatus = (id, returned) =>
  withWriteTransaction(async (db) => {
    await db.runAsync(
      `UPDATE laundry_orders SET returned = ?, updated_at = ? WHERE id = ?`,
      [returned ? 1 : 0, nowIso(), id]
    );
    await enqueueOrderTx(db, id, await activeShopIdTx(db));
  });

export const deleteLaundryOrderTx = async (db, id) => {
  const ts = nowIso();
  await db.runAsync(
    `UPDATE laundry_orders SET deleted_at = ?, updated_at = ? WHERE id = ?`,
    [ts, ts, id]
  );
  await enqueueOrderTx(db, id, await activeShopIdTx(db));

  // Payments made against the deleted order flow to the customer's other orders.
  const order = await db.getFirstAsync(`SELECT customer_id FROM laundry_orders WHERE id = ?`, [id]);
  if (order) await recomputeCustomerAllocationsTx(db, order.customer_id);
};

export const deleteLaundryOrder = (id) => withWriteTransaction((db) => deleteLaundryOrderTx(db, id));

// -- HISAB (CUSTOMER PAYMENT LEDGER) --

const timeKey = (value) => {
  // Local rows use "...00.000Z"; rows from the server use "...00.000000+00:00".
  const ms = Date.parse(String(value ?? '').replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(ms) ? 0 : ms;
};

const chronological = (timeField) => (a, b) =>
  timeKey(a[timeField]) - timeKey(b[timeField]) ||
  timeKey(a.created_at) - timeKey(b.created_at) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Recomputes `paid_amount` on every live order of a customer from their
 * payments, and returns the customer's unapplied credit.
 *
 * `paid_amount` is derived, never accumulated: every device computes the same
 * result from the same orders and payments, so payments recorded on different
 * devices cannot overwrite each other. The rules:
 *   1. Payments, oldest first. A payment linked to a live order fills that
 *      order first; anything above its due, and every payment with no live
 *      order, goes into a pool.
 *   2. The pool fills live orders, oldest intake first.
 *   3. Whatever is left in the pool is the customer's credit.
 * Only orders whose value changes are updated and queued for upload.
 */
export const recomputeCustomerAllocationsTx = async (db, customerId) => {
  const orders = (
    await db.getAllAsync(
      `SELECT * FROM laundry_orders WHERE customer_id = ? AND deleted_at IS NULL`,
      [customerId]
    )
  ).sort(chronological('intake_date'));
  const payments = (
    await db.getAllAsync(`SELECT * FROM hisab_payments WHERE customer_id = ?`, [customerId])
  ).sort(chronological('paid_at'));

  const due = new Map(orders.map((o) => [o.id, Number(o.total_amount) || 0]));
  let pool = 0;

  for (const payment of payments) {
    const amount = Number(payment.amount) || 0;
    if (payment.order_id && due.has(payment.order_id)) {
      const apply = Math.min(due.get(payment.order_id), amount);
      due.set(payment.order_id, due.get(payment.order_id) - apply);
      pool += amount - apply;
    } else {
      pool += amount;
    }
  }

  for (const order of orders) {
    const apply = Math.min(due.get(order.id), pool);
    due.set(order.id, due.get(order.id) - apply);
    pool -= apply;
  }

  const shopId = await activeShopIdTx(db);
  const ts = nowIso();
  for (const order of orders) {
    const paid = (Number(order.total_amount) || 0) - due.get(order.id);
    if (paid !== (Number(order.paid_amount) || 0)) {
      await db.runAsync(
        `UPDATE laundry_orders SET paid_amount = ?, updated_at = ? WHERE id = ?`,
        [paid, ts, order.id]
      );
      await enqueueOrderTx(db, order.id, shopId);
    }
  }

  return pool;
};

export const recordHisabPaymentTx = async (db, { customerId, orderId = null, amount, note = null }) => {
  const numericAmount = Math.round(Number(amount) || 0);
  if (numericAmount <= 0) return null;

  const id = uuidv4();
  const shopId = await activeShopIdTx(db);
  const ts = nowIso();

  await db.runAsync(
    `INSERT INTO hisab_payments (id, shop_id, customer_id, order_id, amount, note, paid_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, shopId, customerId, orderId, numericAmount, note, ts, ts, ts]
  );

  if (shopId) {
    await enqueueSyncTx(db, 'hisab_payments', id, {
      id,
      shop_id: shopId,
      customer_id: customerId,
      order_id: orderId,
      amount: numericAmount,
      note,
      paid_at: ts,
      created_at: ts,
      updated_at: ts,
    });
  }

  await recomputeCustomerAllocationsTx(db, customerId);
  return id;
};

export const recordHisabPayment = (payment) =>
  withWriteTransaction((db) => recordHisabPaymentTx(db, payment));

/**
 * One row per customer with orders or payments. `total_paid` is every payment
 * received; `balance_due` and `credit` are the two sides of billed minus paid.
 */
export const getCustomerHisabLedger = async () => {
  const db = getDB();
  return db.getAllAsync(`
    SELECT
      c.id as customer_id,
      c.name as customer_name,
      c.identification,
      c.phone_number,
      COALESCE(o.order_count, 0) as order_count,
      COALESCE(o.total_billed, 0) as total_billed,
      COALESCE(p.total_paid, 0) as total_paid,
      MAX(COALESCE(o.total_billed, 0) - COALESCE(p.total_paid, 0), 0) as balance_due,
      MAX(COALESCE(p.total_paid, 0) - COALESCE(o.total_billed, 0), 0) as credit,
      o.last_order_date
    FROM customers c
    LEFT JOIN (
      SELECT customer_id, COUNT(*) as order_count, SUM(total_amount) as total_billed,
             MAX(intake_date) as last_order_date
      FROM laundry_orders
      WHERE deleted_at IS NULL
      GROUP BY customer_id
    ) o ON o.customer_id = c.id
    LEFT JOIN (
      SELECT customer_id, SUM(amount) as total_paid
      FROM hisab_payments
      GROUP BY customer_id
    ) p ON p.customer_id = c.id
    WHERE c.deleted_at IS NULL AND (o.customer_id IS NOT NULL OR p.customer_id IS NOT NULL)
    ORDER BY balance_due DESC, credit DESC, last_order_date DESC
  `);
};

export const getRecentHisabPayments = async () => {
  const db = getDB();
  return db.getAllAsync(`
    SELECT p.*, c.name as customer_name
    FROM hisab_payments p
    JOIN customers c ON p.customer_id = c.id
    ORDER BY p.paid_at DESC
    LIMIT 20
  `);
};

// -- EXPENSES --

const serializeExpensePayload = (row, shopId) => ({
  id: row.id,
  shop_id: shopId,
  title: row.title,
  category: row.category,
  amount: row.amount,
  expense_date: row.expense_date,
  note: row.note || null,
  created_at: row.created_at,
  updated_at: row.updated_at || nowIso(),
  deleted_at: row.deleted_at || null,
});

export const getExpenses = async () => {
  const db = getDB();
  return db.getAllAsync(
    `SELECT * FROM expenses WHERE deleted_at IS NULL ORDER BY expense_date DESC, created_at DESC`
  );
};

export const createExpense = ({ title, category = 'Supplies', amount, expenseDate, note = null }) =>
  withWriteTransaction(async (db) => {
    const id = uuidv4();
    const shopId = await activeShopIdTx(db);
    const ts = nowIso();
    const dateIso = expenseDate || ts;
    const numericAmount = Math.round(Number(amount) || 0);

    await db.runAsync(
      `INSERT INTO expenses (id, shop_id, title, category, amount, expense_date, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, shopId, title.trim(), category, numericAmount, dateIso, note, ts, ts]
    );

    if (shopId) {
      const row = await db.getFirstAsync(`SELECT * FROM expenses WHERE id = ?`, [id]);
      await enqueueSyncTx(db, 'expenses', id, serializeExpensePayload(row, shopId));
    }

    return id;
  });

export const deleteExpense = (id) =>
  withWriteTransaction(async (db) => {
    const ts = nowIso();
    await db.runAsync(
      `UPDATE expenses SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [ts, ts, id]
    );

    const shopId = await activeShopIdTx(db);
    if (shopId) {
      const row = await db.getFirstAsync(`SELECT * FROM expenses WHERE id = ?`, [id]);
      if (row) await enqueueSyncTx(db, 'expenses', id, serializeExpensePayload(row, shopId));
    }
  });

// -- ANALYTICS --

export const getAnalyticsSummary = async (period = 'month') => {
  const db = getDB();
  const now = new Date();
  let startIso = null;

  if (period === 'week') {
    const d = new Date(now);
    d.setDate(now.getDate() - 7);
    startIso = d.toISOString();
  } else if (period === 'month') {
    const d = new Date(now.getFullYear(), now.getMonth(), 1);
    startIso = d.toISOString();
  }

  const orderWhere = startIso
    ? `WHERE deleted_at IS NULL AND intake_date >= ?`
    : `WHERE deleted_at IS NULL`;
  const expenseWhere = startIso
    ? `WHERE deleted_at IS NULL AND expense_date >= ?`
    : `WHERE deleted_at IS NULL`;
  const params = startIso ? [startIso] : [];

  const orderAgg = await db.getFirstAsync(
    `SELECT
       COUNT(*) as total_orders,
       COALESCE(SUM(total_amount), 0) as total_revenue,
       COALESCE(SUM(paid_amount), 0) as total_collected,
       COALESCE(SUM(total_clothes), 0) as total_clothes,
       COALESCE(SUM(uppers_count), 0) as uppers,
       COALESCE(SUM(lowers_count), 0) as lowers,
       COALESCE(SUM(bedsheets_count), 0) as bedsheets,
       COALESCE(SUM(jackets_count), 0) as jackets,
       COALESCE(SUM(CASE WHEN returned = 1 THEN 1 ELSE 0 END), 0) as returned_orders
     FROM laundry_orders ${orderWhere}`,
    params
  );

  const expAgg = await db.getFirstAsync(
    `SELECT COALESCE(SUM(amount), 0) as total_expenses FROM expenses ${expenseWhere}`,
    params
  );

  const expByCat = await db.getAllAsync(
    `SELECT category, COALESCE(SUM(amount), 0) as total
     FROM expenses ${expenseWhere}
     GROUP BY category
     ORDER BY total DESC`,
    params
  );

  const revenue = orderAgg?.total_revenue || 0;
  const expensesTotal = expAgg?.total_expenses || 0;

  return {
    totalOrders: orderAgg?.total_orders || 0,
    returnedOrders: orderAgg?.returned_orders || 0,
    revenue,
    collected: orderAgg?.total_collected || 0,
    pendingDue: Math.max(0, revenue - (orderAgg?.total_collected || 0)),
    expenses: expensesTotal,
    netProfit: revenue - expensesTotal,
    totalClothes: orderAgg?.total_clothes || 0,
    garments: {
      uppers: orderAgg?.uppers || 0,
      lowers: orderAgg?.lowers || 0,
      bedsheets: orderAgg?.bedsheets || 0,
      jackets: orderAgg?.jackets || 0,
    },
    expensesByCategory: expByCat || [],
  };
};
