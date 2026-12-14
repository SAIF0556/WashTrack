import * as SQLite from 'expo-sqlite';

let db;

export const initDB = async () => {
  try {
    db = await SQLite.openDatabaseAsync('washtrack.db');

    // Enable WAL mode for better performance
    await db.execAsync(`PRAGMA journal_mode = WAL;`);

    // Create Customers Table
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        identification TEXT,
        phone_number TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create Laundry Orders Table
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS laundry_orders (
        id TEXT PRIMARY KEY NOT NULL,
        customer_id TEXT NOT NULL,
        uppers_count INTEGER DEFAULT 0,
        lowers_count INTEGER DEFAULT 0,
        bedsheets_count INTEGER DEFAULT 0,
        jackets_count INTEGER DEFAULT 0,
        total_clothes INTEGER NOT NULL,
        total_amount INTEGER NOT NULL,
        intake_date DATETIME DEFAULT CURRENT_TIMESTAMP,
        return_date DATETIME NOT NULL,
        returned INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (customer_id) REFERENCES customers (id)
      );
    `);

    console.log('Database initialized');
  } catch (error) {
    console.error('Error initializing database', error);
  }
};

export const getDB = () => {
  if (!db) {
    throw new Error('Database not initialized. Call initDB first.');
  }
  return db;
};
