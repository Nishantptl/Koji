import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const rawAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const SUPABASE_URL = typeof rawUrl === 'string' ? rawUrl.trim() : '';
export const SUPABASE_ANON_KEY = typeof rawAnonKey === 'string' ? rawAnonKey.trim() : '';

export const hasSupabaseCredentials =
  Boolean(SUPABASE_URL) &&
  Boolean(SUPABASE_ANON_KEY) &&
  /^https?:\/\//i.test(SUPABASE_URL);

export const supabase: SupabaseClient | null = hasSupabaseCredentials
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: false,
        persistSession: true,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

/**
 * Returns true when valid Supabase URL & anon key are configured via env vars.
 */
export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

/**
 * Returns the initialized Supabase client or null in offline-only mode.
 */
export function getSupabaseClient(): SupabaseClient | null {
  return supabase;
}
