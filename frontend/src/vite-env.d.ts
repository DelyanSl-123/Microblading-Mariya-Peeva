/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'off' builds the static (GitHub Pages) variant without the booking server. */
  readonly VITE_SITE_URL?: string;
  readonly VITE_BASE?: string;
  /** Google Search Console HTML-tag token (public, optional). */
  readonly VITE_GOOGLE_SITE_VERIFICATION?: string;
  /** Supabase Project URL, e.g. https://abcd1234.supabase.co (public). */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable (or legacy anon) key – public, protected by RLS. Never the secret key. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
