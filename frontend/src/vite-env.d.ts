/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'off' builds the static (GitHub Pages) variant without the booking server. */
  readonly VITE_BOOKING?: string;
  readonly VITE_SITE_URL?: string;
  readonly VITE_BASE?: string;
  /** Supabase Project URL, e.g. https://abcd1234.supabase.co (public). */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable (or legacy anon) key – public, protected by RLS. Never the secret key. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
