import * as SQLite from 'expo-sqlite';

let db;

const ensureColumn = async (database, tableName, columnName, columnDef) => {
  const cols = await database.getAllAsync(`PRAGMA table_info(${tableName});`);
  const exists = cols.some((col) => col.name === columnName);
  if (!exists) {
    await database.execAsync(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef};`);
  }
};

export const initDB = async () => {
  try {
    db = await SQLite.openDatabaseAsync('washtrack.db');

    await db.execAsync(`PRAGMA journal_mode = WAL;`);
    await db.execAsync(`PRAGMA foreign_keys = ON;`);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS shop_settings (
        id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT,
        shop_code TEXT,
        shop_name TEXT NOT NULL DEFAULT 'My Laundry Shop',
        phone_number TEXT,
        qr_enabled INTEGER DEFAULT 0,
        uppers_price INTEGER DEFAULT 10,
        lowers_price INTEGER DEFAULT 10,
        bedsheets_price INTEGER DEFAULT 20,
        jackets_price INTEGER DEFAULT 20,
        expo_push_token TEXT,
        updated_at TEXT
      );
    `);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY NOT NULL,
        shop_id TEXT,
        name TEXT NOT NULL,
        identification TEXT,
        phone_number TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT,
        deleted_at TEXT
      );
    `);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS laundry_orders (
        id TEXT PRIMARY KEY NOT NULL,
        shop_id TEXT,
        customer_id TEXT NOT NULL,
        uppers_count INTEGER DEFAULT 0,
        lowers_count INTEGER DEFAULT 0,
        bedsheets_count INTEGER DEFAULT 0,
        jackets_count INTEGER DEFAULT 0,
        total_clothes INTEGER NOT NULL,
        total_amount INTEGER NOT NULL,
        paid_amount INTEGER DEFAULT 0,
        intake_date TEXT DEFAULT CURRENT_TIMESTAMP,
        return_date TEXT NOT NULL,
        returned INTEGER DEFAULT 0,
        notes TEXT,
        source TEXT DEFAULT 'manual',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT,
        deleted_at TEXT,
        FOREIGN KEY (customer_id) REFERENCES customers (id)
      );
    `);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS hisab_payments (
        id TEXT PRIMARY KEY NOT NULL,
        shop_id TEXT,
        customer_id TEXT NOT NULL,
        order_id TEXT,
        amount INTEGER NOT NULL,
        note TEXT,
        paid_at TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT,
        FOREIGN KEY (customer_id) REFERENCES customers (id)
      );
    `);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY NOT NULL,
        shop_id TEXT,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Supplies',
        amount INTEGER NOT NULL,
        expense_date TEXT NOT NULL,
        note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT,
        deleted_at TEXT
      );
    `);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS sync_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload TEXT NOT NULL,
        retry_count INTEGER DEFAULT 0,
        last_error TEXT,
        created_at TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 0
      );
    `);

    await db.execAsync(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_table_record
      ON sync_outbox (table_name, record_id);
    `);

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT
      );
    `);

    // Forward-compatible column checks for existing databases
    await ensureColumn(db, 'customers', 'shop_id', 'TEXT');
    await ensureColumn(db, 'customers', 'updated_at', 'TEXT');
    await ensureColumn(db, 'customers', 'deleted_at', 'TEXT');

    await ensureColumn(db, 'laundry_orders', 'shop_id', 'TEXT');
    await ensureColumn(db, 'laundry_orders', 'paid_amount', 'INTEGER DEFAULT 0');
    await ensureColumn(db, 'laundry_orders', 'notes', 'TEXT');
    await ensureColumn(db, 'laundry_orders', 'source', "TEXT DEFAULT 'manual'");
    await ensureColumn(db, 'laundry_orders', 'updated_at', 'TEXT');
    await ensureColumn(db, 'laundry_orders', 'deleted_at', 'TEXT');

    // Bumped on every re-enqueue so an upload only clears the payload it sent
    await ensureColumn(db, 'sync_outbox', 'version', 'INTEGER NOT NULL DEFAULT 0');

    // Seed default local shop_settings row if empty
    const existingShop = await db.getFirstAsync(`SELECT * FROM shop_settings LIMIT 1;`);
    if (!existingShop) {
      await db.runAsync(
        `INSERT INTO shop_settings (
          id, shop_name, qr_enabled, uppers_price, lowers_price, bedsheets_price, jackets_price, updated_at
        ) VALUES (?, ?, 0, 10, 10, 20, 20, ?);`,
        ['local-shop', 'My Laundry Shop', new Date().toISOString()]
      );
    }

    return db;
  } catch (error) {
    console.error('Error initializing database', error);
    throw error;
  }
};

export const getDB = () => {
  if (!db) {
    throw new Error('Database not initialized. Call initDB first.');
  }
  return db;
};

let writeQueue = Promise.resolve();

/**
 * Runs `task(db)` inside one SQLite transaction and resolves with its result.
 *
 * Every local write goes through here. Writers are queued one after another so
 * two of them never try to open nested transactions on the shared connection,
 * and a failure part-way through rolls the whole unit back (for example an
 * order saved locally but never queued for upload).
 *
 * Never call this from inside a task: the queue would wait on itself. Code that
 * runs inside a task uses the `db` it is given (the `...Tx` helpers).
 */
export const withWriteTransaction = (task) => {
  const run = writeQueue.then(async () => {
    const database = getDB();
    let result;
    await database.withTransactionAsync(async () => {
      result = await task(database);
    });
    return result;
  });
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};
