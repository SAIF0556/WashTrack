// Test stand-in for src/lib/supabase.js. Tests install a FakeSupabase (or
// null, for "not configured") with __setSupabase; imports see it live.
export const WEB_BASE_URL = 'https://washtrack.test';

export let supabase = null;
export let isSupabaseConfigured = false;

export const __setSupabase = (client) => {
  supabase = client;
  isSupabaseConfigured = Boolean(client);
};
