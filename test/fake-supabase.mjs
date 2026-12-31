// In-memory fake of the parts of supabase-js the sync layer uses. It mimics:
// - server-assigned timestamps (Postgres style: microseconds, +00:00 offset)
// - the updated_at trigger (BEFORE UPDATE, and optionally BEFORE INSERT)
// - the API "max rows" cap, which truncates responses without an error
// - unique constraints on shops.owner_id / shops.shop_code (code 23505)
import { randomUUID } from 'node:crypto';

const TS_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;

/** Microseconds since epoch for an ISO-ish timestamp string. */
export const tsKey = (value) => {
  const str = String(value);
  const frac = (str.match(/:\d{2}\.(\d+)/) || [])[1] || '';
  const micro = Number(`${frac}000000`.slice(0, 6));
  const base = Date.parse(str.replace(/(:\d{2})\.\d+/, '$1').replace(' ', 'T'));
  return Math.floor(base / 1000) * 1000000 + micro;
};

const compare = (a, b) => {
  if (typeof a === 'string' && typeof b === 'string' && TS_RE.test(a) && TS_RE.test(b)) {
    return Math.sign(tsKey(a) - tsKey(b));
  }
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return a < b ? -1 : 1;
};

const formatMicros = (micros) => {
  const ms = Math.floor(micros / 1000);
  const rest = micros % 1000;
  return `${new Date(ms).toISOString().slice(0, 23)}${String(rest).padStart(3, '0')}+00:00`;
};

const TABLE_DEFAULTS = {
  shops: () => ({
    id: randomUUID(),
    qr_enabled: false,
    prices: { uppers: 10, lowers: 10, bedsheets: 20, jackets: 20 },
    expo_push_token: null,
    phone_number: null,
  }),
  dropoff_requests: () => ({ id: randomUUID(), status: 'pending', notes: null }),
};

const UNIQUE = {
  shops: ['owner_id', 'shop_code'],
};

const clone = (value) => (value === null || value === undefined ? value : structuredClone(value));

class Query {
  constructor(server, table) {
    this.server = server;
    this.table = table;
    this.op = 'select';
    this.filters = [];
    this.orders = [];
    this.limitCount = null;
    this.singleMode = null;
    this.payload = null;
    this.returning = false;
  }

  select() {
    if (this.op !== 'select') this.returning = true;
    return this;
  }

  insert(payload) {
    this.op = 'insert';
    this.payload = payload;
    return this;
  }

  upsert(payload) {
    this.op = 'upsert';
    this.payload = payload;
    return this;
  }

  update(patch) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }

  eq(col, val) {
    this.filters.push((r) => compare(r[col], val) === 0 && r[col] !== undefined);
    return this;
  }

  gt(col, val) {
    this.filters.push((r) => compare(r[col], val) > 0);
    return this;
  }

  gte(col, val) {
    this.filters.push((r) => compare(r[col], val) >= 0);
    return this;
  }

  // Supports the keyset form used by the pull:
  // updated_at.gt."<ts>",and(updated_at.eq."<ts>",id.gt.<id>)
  or(expr) {
    const m = expr.match(/^(\w+)\.gt\."([^"]+)",and\(\1\.eq\."([^"]+)",(\w+)\.gt\.([^)]+)\)$/);
    if (!m) throw new Error(`FakeSupabase: unsupported or() filter: ${expr}`);
    const [, col, ts, tsEq, idCol, idVal] = m;
    this.filters.push(
      (r) => compare(r[col], ts) > 0 || (compare(r[col], tsEq) === 0 && compare(r[idCol], idVal) > 0)
    );
    return this;
  }

  order(col, { ascending = true } = {}) {
    this.orders.push({ col, dir: ascending ? 1 : -1 });
    return this;
  }

  limit(n) {
    this.limitCount = n;
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybe';
    return this;
  }

  single() {
    this.singleMode = 'one';
    return this;
  }

  then(resolve, reject) {
    return this.server.execute(this).then(resolve, reject);
  }
}

export class FakeSupabase {
  constructor({ maxRows = 1000, stampOnInsert = true } = {}) {
    this.maxRows = maxRows;
    this.stampOnInsert = stampOnInsert;
    this.clockMicros = Date.UTC(2026, 11, 23, 9, 0, 0) * 1000;
    this.tables = {
      shops: [],
      customers: [],
      laundry_orders: [],
      hisab_payments: [],
      expenses: [],
      dropoff_requests: [],
    };
    this.requests = [];
    // Optional async hook run before every write; may return an error object
    // to make the request fail, or perform side effects (e.g. local edits).
    this.beforeWrite = null;
  }

  now() {
    this.clockMicros += 1000;
    return formatMicros(this.clockMicros);
  }

  advance(ms) {
    this.clockMicros += ms * 1000;
  }

  from(table) {
    if (!this.tables[table]) throw new Error(`FakeSupabase: unknown table ${table}`);
    return new Query(this, table);
  }

  rows(table) {
    return this.tables[table];
  }

  seed(table, row) {
    const ts = this.now();
    const full = { ...(TABLE_DEFAULTS[table]?.() || {}), created_at: ts, ...row, updated_at: row.updated_at || ts };
    this.tables[table].push(full);
    return clone(full);
  }

  violatesUnique(table, row, ignore) {
    for (const col of UNIQUE[table] || []) {
      if (row[col] === undefined || row[col] === null) continue;
      if (this.tables[table].some((r) => r !== ignore && r[col] === row[col])) {
        return { code: '23505', message: `duplicate key value violates unique constraint "${table}_${col}_key"` };
      }
    }
    return null;
  }

  insertRow(table, payload) {
    const ts = this.now();
    const row = { ...(TABLE_DEFAULTS[table]?.() || {}), created_at: ts, ...payload };
    row.updated_at = this.stampOnInsert ? ts : payload.updated_at || ts;
    const err = this.violatesUnique(table, row, null);
    if (err) return { error: err };
    this.tables[table].push(row);
    return { row };
  }

  updateRow(table, row, patch) {
    const next = { ...row, ...patch, updated_at: this.now() };
    const err = this.violatesUnique(table, next, row);
    if (err) return { error: err };
    Object.assign(row, next);
    return { row };
  }

  async execute(q) {
    this.requests.push({ table: q.table, op: q.op });
    await Promise.resolve();

    if (q.op !== 'select' && this.beforeWrite) {
      const injected = await this.beforeWrite({ table: q.table, op: q.op, payload: clone(q.payload) });
      if (injected) return { data: null, error: injected };
    }

    const table = this.tables[q.table];
    const match = (r) => q.filters.every((f) => f(r));
    let rows;

    if (q.op === 'select') {
      rows = table.filter(match);
      if (q.orders.length) {
        rows = [...rows].sort((a, b) => {
          for (const { col, dir } of q.orders) {
            const c = compare(a[col], b[col]);
            if (c !== 0) return c * dir;
          }
          return 0;
        });
      }
      const cap = Math.min(q.limitCount ?? Infinity, this.maxRows);
      rows = rows.slice(0, cap);
    } else if (q.op === 'insert' || q.op === 'upsert') {
      rows = [];
      const items = Array.isArray(q.payload) ? q.payload : [q.payload];
      for (const item of items) {
        const existing = q.op === 'upsert' && item.id ? table.find((r) => r.id === item.id) : null;
        const res = existing ? this.updateRow(q.table, existing, item) : this.insertRow(q.table, item);
        if (res.error) return { data: null, error: res.error };
        rows.push(res.row);
      }
    } else if (q.op === 'update') {
      rows = [];
      for (const row of table.filter(match)) {
        const res = this.updateRow(q.table, row, q.payload);
        if (res.error) return { data: null, error: res.error };
        rows.push(res.row);
      }
    }

    if (q.op !== 'select' && !q.returning) return { data: null, error: null };

    const data = rows.map(clone);
    if (q.singleMode === 'maybe') return { data: data[0] ?? null, error: null };
    if (q.singleMode === 'one') {
      if (data.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
      return { data: data[0], error: null };
    }
    return { data, error: null };
  }
}
