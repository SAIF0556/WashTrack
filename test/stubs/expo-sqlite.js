// Minimal stand-in for expo-sqlite's async API, backed by Node's built-in
// in-memory SQLite. Only the methods the app uses are implemented.
import { DatabaseSync } from 'node:sqlite';

const normalizeParams = (params) => {
  const list = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
  return list.map((value) => {
    if (value === undefined) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  });
};

const plain = (row) => (row ? { ...row } : null);

class StubDatabase {
  constructor() {
    this.db = new DatabaseSync(':memory:');
  }

  async execAsync(sql) {
    this.db.exec(sql);
  }

  async runAsync(sql, ...params) {
    const res = this.db.prepare(sql).run(...normalizeParams(params));
    return { changes: Number(res.changes), lastInsertRowId: Number(res.lastInsertRowid) };
  }

  async getFirstAsync(sql, ...params) {
    return plain(this.db.prepare(sql).get(...normalizeParams(params)));
  }

  async getAllAsync(sql, ...params) {
    return this.db.prepare(sql).all(...normalizeParams(params)).map(plain);
  }

  // Same contract as expo-sqlite: BEGIN on the shared connection, so a nested
  // call fails with SQLite's "cannot start a transaction within a transaction".
  async withTransactionAsync(task) {
    this.db.exec('BEGIN');
    try {
      await task();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  isInTransactionSync() {
    return this.db.isTransaction;
  }
}

export const openDatabaseAsync = async () => new StubDatabase();
