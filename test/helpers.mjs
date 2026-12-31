import { initDB, getDB } from '../src/database/db.js';
import { __setSupabase } from '../src/lib/supabase.js';
import { FakeSupabase } from './fake-supabase.mjs';

/**
 * Fresh in-memory local database and (optionally) a fresh fake server.
 * Each test file runs in its own process, so module state starts clean.
 */
export const setup = async ({ server = true, serverOptions } = {}) => {
  await initDB();
  const fake = server ? new FakeSupabase(serverOptions) : null;
  __setSupabase(fake);
  return { db: getDB(), server: fake };
};

export const OWNER_A = { id: '00000000-0000-4000-8000-00000000000a', email: 'a@example.test', user_metadata: { full_name: 'Asha Laundry' } };
export const OWNER_B = { id: '00000000-0000-4000-8000-00000000000b', email: 'b@example.test', user_metadata: { full_name: 'Bala Wash' } };
