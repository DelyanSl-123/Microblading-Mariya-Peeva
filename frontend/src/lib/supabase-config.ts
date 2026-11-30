/**
 * Validation of the public Supabase settings that are baked into the static build.
 *
 * Only the Project URL and the *publishable* (or legacy `anon`) key may ever reach the browser.
 * Row Level Security in the database is what protects the data; the publishable key is public.
 * A `service_role` / `sb_secret_` key bypasses RLS and must never be shipped – the build fails
 * if one is configured by mistake.
 */

export interface SupabaseConfig {
  url: string;
  key: string;
}

export interface SupabaseEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

export class SupabaseConfigError extends Error {
  override name = 'SupabaseConfigError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Decodes the `role` claim of a legacy JWT key without verifying it (detection only). */
function jwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(globalThis.atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
    return typeof json?.role === 'string' ? json.role : null;
  } catch {
    return null;
  }
}

/** Throws if the key is a secret (server-only) key. */
export function assertPublicKey(key: string): void {
  if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') {
    throw new SupabaseConfigError(
      'VITE_SUPABASE_PUBLISHABLE_KEY contains a SECRET (service_role) key. ' +
        'Use the publishable/anon key – the secret key must never be shipped to the browser.',
    );
  }
  const looksPublishable = key.startsWith('sb_publishable_') || jwtRole(key) === 'anon';
  if (!looksPublishable) {
    throw new SupabaseConfigError(
      'VITE_SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_…) or the legacy anon JWT.',
    );
  }
}

/** Accepts https URLs, or http only for a local Supabase stack. */
export function assertProjectUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SupabaseConfigError(`VITE_SUPABASE_URL is not a valid URL: "${raw}"`);
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new SupabaseConfigError(
      'VITE_SUPABASE_URL must use https:// (http is allowed only for localhost).',
    );
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new SupabaseConfigError(
      'VITE_SUPABASE_URL must be the bare Project URL, e.g. https://abcd1234.supabase.co',
    );
  }
  return url.origin;
}

/**
 * Returns the validated config, or `null` when Supabase is not configured yet
 * (the site then works exactly as before). A half-filled config is an error.
 */
export function readSupabaseConfig(env: SupabaseEnv): SupabaseConfig | null {
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  if (!url && !key) return null;
  if (!url || !key) {
    throw new SupabaseConfigError(
      'Set both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, or neither.',
    );
  }
  assertPublicKey(key);
  return { url: assertProjectUrl(url), key };
}
