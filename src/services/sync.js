import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { withWriteTransaction } from '../database/db';
import {
  adoptLocalRecordsForShopTx,
  createCustomerTx,
  createLaundryOrderTx,
  deleteLaundryOrder,
  findExistingCustomer,
  getMeta,
  getOutboxItems,
  getShopSettings,
  markOutboxError,
  recomputeCustomerAllocationsTx,
  removeOutboxItem,
  saveShopSettingsTx,
  setMetaTx,
  wipeLocalDataTx,
} from '../database/queries';

const TABLE_PRIORITY = {
  shops: 0,
  customers: 1,
  laundry_orders: 2,
  hisab_payments: 3,
  expenses: 4,
};

let activeSyncPromise = null;

const generateShopCode = (user) => {
  const baseSource =
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'shop';
  const slug = baseSource
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 14) || 'shop';
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${slug}-${suffix}`;
};

const toLocalShop = (remote) => ({
  id: remote.id,
  owner_id: remote.owner_id,
  shop_code: remote.shop_code,
  shop_name: remote.shop_name,
  phone_number: remote.phone_number || '',
  qr_enabled: remote.qr_enabled ? 1 : 0,
  uppers_price: remote.prices?.uppers ?? 10,
  lowers_price: remote.prices?.lowers ?? 10,
  bedsheets_price: remote.prices?.bedsheets ?? 20,
  jackets_price: remote.prices?.jackets ?? 20,
  expo_push_token: remote.expo_push_token || null,
  updated_at: remote.updated_at,
});

/** Stores the cloud shop locally and adopts offline records, atomically. */
const linkLocalShop = (remoteShop) =>
  withWriteTransaction(async (db) => {
    const saved = await saveShopSettingsTx(db, toLocalShop(remoteShop), { enqueue: false });
    await adoptLocalRecordsForShopTx(db, remoteShop.id);
    return saved;
  });

const fetchShopByOwner = async (ownerId) => {
  const { data, error } = await supabase
    .from('shops')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) throw error;
  return data;
};

const accountMismatch = (unsentCount) => {
  const error = new Error(
    `This phone has ${unsentCount} unsent change${unsentCount === 1 ? '' : 's'} from another account. ` +
      "Sign in with that account to upload them, or erase this phone's data."
  );
  error.code = 'ACCOUNT_MISMATCH';
  error.unsentCount = unsentCount;
  return error;
};

/**
 * If this phone's data belongs to a different account, erase it before the new
 * account links, unless some of it has not been uploaded yet: then refuse, so
 * nothing is lost without someone choosing to lose it.
 */
const releasePreviousAccount = async (user) => {
  const unsent = await withWriteTransaction(async (db) => {
    const shop = await db.getFirstAsync(`SELECT owner_id FROM shop_settings LIMIT 1`);
    if (!shop?.owner_id || shop.owner_id === user.id) return 0;
    const row = await db.getFirstAsync(`SELECT COUNT(*) AS count FROM sync_outbox`);
    if (row.count > 0) return row.count;
    await wipeLocalDataTx(db);
    return 0;
  });
  if (unsent > 0) throw accountMismatch(unsent);
};

const linkShopForUser = async (user) => {
  await releasePreviousAccount(user);
  const localShop = await getShopSettings();

  const existing = await fetchShopByOwner(user.id);
  if (existing) {
    return linkLocalShop({
      ...existing,
      expo_push_token: existing.expo_push_token || localShop.expo_push_token || null,
    });
  }

  const defaultName =
    localShop.shop_name && localShop.shop_name !== 'My Laundry Shop'
      ? localShop.shop_name
      : `${user.user_metadata?.full_name || 'My'} Laundry`.trim();

  // Reuse a remembered code only if it is this user's own.
  const ownCode = localShop.owner_id === user.id ? localShop.shop_code : null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const newShopPayload = {
      owner_id: user.id,
      shop_code: (attempt === 0 && ownCode) || generateShopCode(user),
      shop_name: defaultName,
      phone_number: localShop.phone_number || null,
      qr_enabled: Boolean(localShop.qr_enabled),
      prices: {
        uppers: Number(localShop.uppers_price) || 10,
        lowers: Number(localShop.lowers_price) || 10,
        bedsheets: Number(localShop.bedsheets_price) || 20,
        jackets: Number(localShop.jackets_price) || 20,
      },
      expo_push_token: localShop.expo_push_token || null,
    };

    const { data: created, error: createError } = await supabase
      .from('shops')
      .insert(newShopPayload)
      .select('*')
      .single();

    if (!createError) return linkLocalShop(created);
    if (createError.code !== '23505') throw createError;

    // Unique violation: either this user's shop now exists (another device
    // created it), or the shop code is taken and a new one is tried.
    const raced = await fetchShopByOwner(user.id);
    if (raced) return linkLocalShop(raced);
  }

  throw new Error('Could not create a unique shop code. Please try again.');
};

const inFlightShopLinks = new Map();

/**
 * Makes sure the signed-in user has a cloud shop and that this phone's data is
 * linked to it. Concurrent calls for the same user share one attempt.
 * Throws an error with code ACCOUNT_MISMATCH when the phone still holds another
 * account's unsent changes.
 */
export const ensureCloudShopForUser = (user) => {
  if (!supabase || !user?.id) return getShopSettings();

  const running = inFlightShopLinks.get(user.id);
  if (running) return running;

  const attempt = linkShopForUser(user).finally(() => inFlightShopLinks.delete(user.id));
  inFlightShopLinks.set(user.id, attempt);
  return attempt;
};

/** Resolves once no sync and no shop link is running (used before erasing data). */
export const waitForSyncIdle = async () => {
  await Promise.allSettled([activeSyncPromise, ...inFlightShopLinks.values()].filter(Boolean));
};

export const flushOutbox = async () => {
  if (!supabase || !isSupabaseConfigured) return { pushed: 0, errors: 0 };

  const items = await getOutboxItems();
  if (!items.length) return { pushed: 0, errors: 0 };

  const sorted = [...items].sort((a, b) => {
    const pDiff = (TABLE_PRIORITY[a.table_name] ?? 99) - (TABLE_PRIORITY[b.table_name] ?? 99);
    if (pDiff !== 0) return pDiff;
    return a.created_at.localeCompare(b.created_at);
  });

  let pushed = 0;
  let errors = 0;

  for (const item of sorted) {
    try {
      const payload = JSON.parse(item.payload);
      const { error } = await supabase
        .from(item.table_name)
        .upsert(payload, { onConflict: 'id' });

      if (error) {
        errors += 1;
        await markOutboxError(item.id, item.version, error.message);
      } else {
        pushed += 1;
        await removeOutboxItem(item.id, item.version);
      }
    } catch (err) {
      errors += 1;
      await markOutboxError(item.id, item.version, err?.message || 'Unknown sync error');
    }
  }

  return { pushed, errors };
};

const getPendingRecordSet = async (db, tableName) => {
  const rows = await db.getAllAsync(
    `SELECT record_id FROM sync_outbox WHERE table_name = ?`,
    [tableName]
  );
  return new Set(rows.map((r) => r.record_id));
};

const upsertCustomerTx = (db, c) =>
  db.runAsync(
    `INSERT INTO customers (id, shop_id, name, identification, phone_number, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       shop_id = excluded.shop_id,
       name = excluded.name,
       identification = excluded.identification,
       phone_number = excluded.phone_number,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at`,
    [c.id, c.shop_id, c.name, c.identification, c.phone_number, c.created_at, c.updated_at, c.deleted_at]
  );

const upsertOrderTx = (db, o) =>
  db.runAsync(
    `INSERT INTO laundry_orders (
      id, shop_id, customer_id, uppers_count, lowers_count, bedsheets_count, jackets_count,
      total_clothes, total_amount, paid_amount, intake_date, return_date, returned,
      notes, source, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      shop_id = excluded.shop_id,
      customer_id = excluded.customer_id,
      uppers_count = excluded.uppers_count,
      lowers_count = excluded.lowers_count,
      bedsheets_count = excluded.bedsheets_count,
      jackets_count = excluded.jackets_count,
      total_clothes = excluded.total_clothes,
      total_amount = excluded.total_amount,
      paid_amount = excluded.paid_amount,
      intake_date = excluded.intake_date,
      return_date = excluded.return_date,
      returned = excluded.returned,
      notes = excluded.notes,
      source = excluded.source,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at`,
    [
      o.id,
      o.shop_id,
      o.customer_id,
      o.uppers_count,
      o.lowers_count,
      o.bedsheets_count,
      o.jackets_count,
      o.total_clothes,
      o.total_amount,
      o.paid_amount || 0,
      o.intake_date,
      o.return_date,
      o.returned ? 1 : 0,
      o.notes,
      o.source || 'manual',
      o.created_at,
      o.updated_at,
      o.deleted_at,
    ]
  );

const upsertPaymentTx = (db, p) =>
  db.runAsync(
    `INSERT INTO hisab_payments (id, shop_id, customer_id, order_id, amount, note, paid_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       amount = excluded.amount,
       note = excluded.note,
       paid_at = excluded.paid_at,
       updated_at = excluded.updated_at`,
    [p.id, p.shop_id, p.customer_id, p.order_id, p.amount, p.note, p.paid_at, p.created_at, p.updated_at]
  );

const upsertExpenseTx = (db, e) =>
  db.runAsync(
    `INSERT INTO expenses (id, shop_id, title, category, amount, expense_date, note, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       category = excluded.category,
       amount = excluded.amount,
       expense_date = excluded.expense_date,
       note = excluded.note,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at`,
    [e.id, e.shop_id, e.title, e.category, e.amount, e.expense_date, e.note, e.created_at, e.updated_at, e.deleted_at]
  );

// Parent tables first so local foreign keys are satisfied.
const PULL_TABLES = [
  { table: 'customers', upsert: upsertCustomerTx },
  { table: 'laundry_orders', upsert: upsertOrderTx },
  { table: 'hisab_payments', upsert: upsertPaymentTx },
  { table: 'expenses', upsert: upsertExpenseTx },
];

// Pull cursors are the newest server `updated_at` received per table (server
// time, see migration 003), never the device clock. Each pull re-reads a short
// overlap before the cursor to cover transactions that committed out of order;
// re-applying a row is harmless. The `v2` keys replaced a device-clock cursor,
// so every device re-downloads its data once to recover rows it missed.
const CURSOR_OVERLAP_MS = 60 * 1000;
const cursorKey = (shopId, table) => `pull_cursor_v2:${shopId}:${table}`;

const timestampMs = (value) => {
  // Postgres returns microseconds (e.g. "...:00.123456+00:00"); keep millis.
  const normalized = String(value).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1');
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
};

const sinceFromCursor = (cursor) => {
  const ms = cursor ? timestampMs(cursor) : null;
  return ms === null ? null : new Date(ms - CURSOR_OVERLAP_MS).toISOString();
};

const PAGE_SIZE = 500;

/**
 * Every row of `table` changed since `since`, oldest first.
 *
 * The API silently truncates responses at its "max rows" setting, so rows are
 * fetched in keyset pages of (updated_at, id) and the loop only stops on an
 * empty page: a server limit below PAGE_SIZE cannot cut the result short, and
 * rows sharing one updated_at are never skipped at a page boundary.
 */
const fetchChangedRows = async (table, shopId, since) => {
  const rows = [];
  let last = null;

  for (;;) {
    let query = supabase
      .from(table)
      .select('*')
      .eq('shop_id', shopId)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (last) {
      // Values contain reserved characters (: . +), so they are double-quoted.
      query = query.or(
        `updated_at.gt."${last.updated_at}",and(updated_at.eq."${last.updated_at}",id.gt.${last.id})`
      );
    } else if (since) {
      query = query.gte('updated_at', since);
    }

    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;

    rows.push(...data);
    last = data[data.length - 1];
  }

  return rows;
};

export const pullFromCloud = async (shopId) => {
  if (!supabase || !shopId || shopId === 'local-shop') return { pulled: 0 };

  const syncTimestamp = new Date().toISOString();

  // 1. Network reads first, outside any local transaction.
  const { data: remoteShop, error: shopErr } = await supabase
    .from('shops')
    .select('*')
    .eq('id', shopId)
    .maybeSingle();
  if (shopErr) throw shopErr;

  const remoteRows = {};
  for (const { table } of PULL_TABLES) {
    const cursor = await getMeta(cursorKey(shopId, table));
    remoteRows[table] = await fetchChangedRows(table, shopId, sinceFromCursor(cursor));
  }

  // 2. Apply everything in one local transaction. Records with local edits
  // still waiting to upload are skipped; the pending check runs inside the
  // transaction so a new local edit cannot slip in between check and write.
  return withWriteTransaction(async (db) => {
    let pulled = 0;

    const pendingShops = await getPendingRecordSet(db, 'shops');
    if (remoteShop && !pendingShops.has(remoteShop.id)) {
      await saveShopSettingsTx(db, toLocalShop(remoteShop), { enqueue: false });
    }

    const touchedCustomers = new Set();
    for (const { table, upsert } of PULL_TABLES) {
      const rows = remoteRows[table];
      const pending = await getPendingRecordSet(db, table);
      for (const row of rows) {
        if (pending.has(row.id)) continue;
        await upsert(db, row);
        if (row.customer_id) touchedCustomers.add(row.customer_id);
        pulled += 1;
      }
      // Rows arrive ordered by updated_at, so the last one is the newest.
      if (rows.length) await setMetaTx(db, cursorKey(shopId, table), rows[rows.length - 1].updated_at);
    }

    // Order balances are derived from payments; rebuild them for every
    // customer whose orders or payments just changed.
    for (const customerId of touchedCustomers) {
      await recomputeCustomerAllocationsTx(db, customerId);
    }

    // Only used for the "Last synced" label.
    await setMetaTx(db, `last_synced_${shopId}`, syncTimestamp);
    return { pulled };
  });
};

export const syncAll = async (shopId) => {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const pushRes = await flushOutbox();
    let pullRes = { pulled: 0 };
    if (shopId && shopId !== 'local-shop') {
      pullRes = await pullFromCloud(shopId);
    }
    return { ...pushRes, ...pullRes, syncedAt: new Date().toISOString() };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
};

// -- QR DROP-OFF REQUESTS --

export const fetchPendingDropoffs = async (shopId) => {
  if (!supabase || !shopId || shopId === 'local-shop') return [];
  const { data, error } = await supabase
    .from('dropoff_requests')
    .select('*')
    .eq('shop_id', shopId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
};

/** Thrown when a drop-off was already handled, possibly on another device. */
const dropoffConflict = (message) => {
  const error = new Error(message);
  error.code = 'DROPOFF_CONFLICT';
  return error;
};

const fetchDropoffStatus = async (requestId) => {
  const { data, error } = await supabase
    .from('dropoff_requests')
    .select('status')
    .eq('id', requestId)
    .maybeSingle();
  if (error) throw error;
  return data?.status ?? null;
};

/**
 * Turns a QR drop-off into a local order. Safe to retry and safe to run on two
 * devices: the request's id is reused as the order's id, so every attempt lands
 * on the same order, and the request is only claimed while still pending.
 */
export const approveDropoffRequest = async (request, overrides = {}) => {
  const shop = await getShopSettings();
  const uppers = overrides.uppersCount ?? request.uppers_count;
  const lowers = overrides.lowersCount ?? request.lowers_count;
  const bedsheets = overrides.bedsheetsCount ?? request.bedsheets_count;
  const jackets = overrides.jacketsCount ?? request.jackets_count;

  const totalClothes = uppers + lowers + bedsheets + jackets;
  const totalAmount =
    uppers * (Number(shop.uppers_price) || 10) +
    lowers * (Number(shop.lowers_price) || 10) +
    bedsheets * (Number(shop.bedsheets_price) || 20) +
    jackets * (Number(shop.jackets_price) || 20);

  const orderId = request.id;

  await withWriteTransaction(async (db) => {
    const existing = await db.getFirstAsync(`SELECT id FROM laundry_orders WHERE id = ?`, [orderId]);
    if (existing) return; // an earlier attempt (or another device) already created it

    let customer = await findExistingCustomer(request.customer_name, request.customer_phone, db);
    if (!customer) {
      customer = await createCustomerTx(
        db,
        request.customer_name,
        request.identification || '',
        request.customer_phone || ''
      );
    }

    await createLaundryOrderTx(db, {
      id: orderId,
      customerId: customer.id,
      uppersCount: uppers,
      lowersCount: lowers,
      bedsheetsCount: bedsheets,
      jacketsCount: jackets,
      totalClothes,
      totalAmount,
      returnDate: overrides.returnDate || request.return_date,
      notes: request.notes ? `QR ${request.token_number}: ${request.notes}` : `QR ${request.token_number}`,
      source: 'qr',
    });
  });

  if (!supabase) return orderId;

  const { data: claimed, error } = await supabase
    .from('dropoff_requests')
    .update({ status: 'approved' })
    .eq('id', request.id)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  if (claimed?.length) return orderId;

  // Not pending any more: approved elsewhere is fine (same order id), but a
  // rejected or deleted request must not leave an order behind.
  const status = await fetchDropoffStatus(request.id);
  if (status === 'approved') return orderId;

  await deleteLaundryOrder(orderId);
  throw dropoffConflict(
    status === 'rejected' ? 'This drop-off was already rejected.' : 'This drop-off is no longer available.'
  );
};

export const rejectDropoffRequest = async (requestId) => {
  if (!supabase) return;
  const { data: claimed, error } = await supabase
    .from('dropoff_requests')
    .update({ status: 'rejected' })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  if (claimed?.length) return;

  const status = await fetchDropoffStatus(requestId);
  if (status === 'rejected') return;
  throw dropoffConflict(
    status === 'approved' ? 'This drop-off was already approved.' : 'This drop-off is no longer available.'
  );
};
