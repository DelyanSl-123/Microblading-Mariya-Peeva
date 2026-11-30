import type { SupabaseClient } from '@supabase/supabase-js';
import { readSupabaseConfig } from './supabase-config.ts';
import { AUTH_STORAGE_KEY } from './auth-storage.ts';

/** Public config from the build environment; `null` while Supabase is not set up. */
export const supabaseConfig = readSupabaseConfig(import.meta.env);

export const isSupabaseEnabled = supabaseConfig !== null;

let clientPromise: Promise<SupabaseClient | null> | undefined;

/**
 * Lazily creates the single browser Supabase client.
 *
 * The SDK is loaded with a dynamic import, so pages that never talk to Supabase
 * (e.g. the home page today) do not download it. Resolves to `null` when Supabase
 * is not configured.
 */
export function getSupabase(): Promise<SupabaseClient | null> {
  clientPromise ??= (async () => {
    if (!supabaseConfig) return null;
    const { createClient } = await import('@supabase/supabase-js');
    return createClient(supabaseConfig.url, supabaseConfig.key, {
      auth: {
        storageKey: AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        // Confirmation and password-reset links come back with the session in the URL.
        detectSessionInUrl: true,
      },
    });
  })();
  return clientPromise;
}
