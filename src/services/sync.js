import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { getDB } from '../database/db';
import {
  adoptLocalRecordsForShop,
  createCustomer,
  createLaundryOrder,
  findExistingCustomer,
  getMeta,
  getOutboxItems,
  getShopSettings,
  markOutboxError,
  removeOutboxItem,
  saveShopSettings,
  setMeta,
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

export const ensureCloudShopForUser = async (user) => {
  if (!supabase || !user?.id) return getShopSettings();

  const localShop = await getShopSettings();

  const { data: existing, error: fetchError } = await supabase
    .from('shops')
    .select('*')
    .eq('owner_id', user.id)
    .maybeSingle();

  if (fetchError) {
    throw fetchError;
  }

  if (existing) {
    const prices = existing.prices || {};
    const saved = await saveShopSettings(
      {
        id: existing.id,
        owner_id: existing.owner_id,
        shop_code: existing.shop_code,
        shop_name: existing.shop_name,
        phone_number: existing.phone_number || '',
        qr_enabled: existing.qr_enabled ? 1 : 0,
        uppers_price: prices.uppers ?? 10,
        lowers_price: prices.lowers ?? 10,
        bedsheets_price: prices.bedsheets ?? 20,
        jackets_price: prices.jackets ?? 20,
        expo_push_token: existing.expo_push_token || localShop.expo_push_token || null,
        updated_at: existing.updated_at,
      },
      { enqueue: false }
    );
    await adoptLocalRecordsForShop(existing.id);
    return saved;
  }

  const defaultName =
    localShop.shop_name && localShop.shop_name !== 'My Laundry Shop'
      ? localShop.shop_name
      : `${user.user_metadata?.full_name || 'My'} Laundry`.trim();

  const newShopPayload = {
    owner_id: user.id,
    shop_code: localShop.shop_code || generateShopCode(user),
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

  if (createError) {
    throw createError;
  }

  const saved = await saveShopSettings(
    {
      id: created.id,
      owner_id: created.owner_id,
      shop_code: created.shop_code,
      shop_name: created.shop_name,
      phone_number: created.phone_number || '',
      qr_enabled: created.qr_enabled ? 1 : 0,
      uppers_price: created.prices?.uppers ?? 10,
      lowers_price: created.prices?.lowers ?? 10,
      bedsheets_price: created.prices?.bedsheets ?? 20,
      jackets_price: created.prices?.jackets ?? 20,
      expo_push_token: created.expo_push_token || null,
      updated_at: created.updated_at,
    },
    { enqueue: false }
  );

  await adoptLocalRecordsForShop(created.id);
  return saved;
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

const getPendingRecordSet = async (tableName) => {
  const db = getDB();
  const rows = await db.getAllAsync(
    `SELECT record_id FROM sync_outbox WHERE table_name = ?`,
    [tableName]
  );
  return new Set(rows.map((r) => r.record_id));
};

export const pullFromCloud = async (shopId) => {
  if (!supabase || !shopId || shopId === 'local-shop') return { pulled: 0 };

  const db = getDB();
  const lastSync = await getMeta(`last_synced_${shopId}`);
  let sinceIso = null;
  if (lastSync) {
    const overlap = new Date(new Date(lastSync).getTime() - 60000);
    sinceIso = overlap.toISOString();
  }

  const syncTimestamp = new Date().toISOString();
  let pulled = 0;

  // 1. Pull shop_settings
  const { data: remoteShop } = await supabase
    .from('shops')
    .select('*')
    .eq('id', shopId)
    .maybeSingle();

  const pendingShops = await getPendingRecordSet('shops');
  if (remoteShop && !pendingShops.has(remoteShop.id)) {
    await saveShopSettings(
      {
        id: remoteShop.id,
        owner_id: remoteShop.owner_id,
        shop_code: remoteShop.shop_code,
        shop_name: remoteShop.shop_name,
        phone_number: remoteShop.phone_number || '',
        qr_enabled: remoteShop.qr_enabled ? 1 : 0,
        uppers_price: remoteShop.prices?.uppers ?? 10,
        lowers_price: remoteShop.prices?.lowers ?? 10,
        bedsheets_price: remoteShop.prices?.bedsheets ?? 20,
        jackets_price: remoteShop.prices?.jackets ?? 20,
        expo_push_token: remoteShop.expo_push_token || null,
        updated_at: remoteShop.updated_at,
      },
      { enqueue: false }
    );
  }

  // 2. Pull customers
  let custQuery = supabase.from('customers').select('*').eq('shop_id', shopId);
  if (sinceIso) custQuery = custQuery.gt('updated_at', sinceIso);
  const { data: customers, error: custErr } = await custQuery;
  if (custErr) throw custErr;

  const pendingCust = await getPendingRecordSet('customers');
  for (const c of customers || []) {
    if (pendingCust.has(c.id)) continue;
    await db.runAsync(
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
    pulled += 1;
  }

  // 3. Pull laundry_orders
  let orderQuery = supabase.from('laundry_orders').select('*').eq('shop_id', shopId);
  if (sinceIso) orderQuery = orderQuery.gt('updated_at', sinceIso);
  const { data: orders, error: ordErr } = await orderQuery;
  if (ordErr) throw ordErr;

  const pendingOrders = await getPendingRecordSet('laundry_orders');
  for (const o of orders || []) {
    if (pendingOrders.has(o.id)) continue;
    await db.runAsync(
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
    pulled += 1;
  }

  // 4. Pull hisab_payments
  let payQuery = supabase.from('hisab_payments').select('*').eq('shop_id', shopId);
  if (sinceIso) payQuery = payQuery.gt('updated_at', sinceIso);
  const { data: payments, error: payErr } = await payQuery;
  if (payErr) throw payErr;

  const pendingPay = await getPendingRecordSet('hisab_payments');
  for (const p of payments || []) {
    if (pendingPay.has(p.id)) continue;
    await db.runAsync(
      `INSERT INTO hisab_payments (id, shop_id, customer_id, order_id, amount, note, paid_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         amount = excluded.amount,
         note = excluded.note,
         paid_at = excluded.paid_at,
         updated_at = excluded.updated_at`,
      [p.id, p.shop_id, p.customer_id, p.order_id, p.amount, p.note, p.paid_at, p.created_at, p.updated_at]
    );
    pulled += 1;
  }

  // 5. Pull expenses
  let expQuery = supabase.from('expenses').select('*').eq('shop_id', shopId);
  if (sinceIso) expQuery = expQuery.gt('updated_at', sinceIso);
  const { data: expenses, error: expErr } = await expQuery;
  if (expErr) throw expErr;

  const pendingExp = await getPendingRecordSet('expenses');
  for (const e of expenses || []) {
    if (pendingExp.has(e.id)) continue;
    await db.runAsync(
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
    pulled += 1;
  }

  await setMeta(`last_synced_${shopId}`, syncTimestamp);
  return { pulled };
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

  let customer = await findExistingCustomer(request.customer_name, request.customer_phone);
  if (!customer) {
    customer = await createCustomer(
      request.customer_name,
      request.identification || '',
      request.customer_phone || ''
    );
  }

  const orderId = await createLaundryOrder({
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

  if (supabase) {
    const { error } = await supabase
      .from('dropoff_requests')
      .update({ status: 'approved' })
      .eq('id', request.id);
    if (error) throw error;
  }

  return orderId;
};

export const rejectDropoffRequest = async (requestId) => {
  if (!supabase) return;
  const { error } = await supabase
    .from('dropoff_requests')
    .update({ status: 'rejected' })
    .eq('id', requestId);
  if (error) throw error;
};
