/**
 * Client-side validation for the admin login form (fast feedback in Bulgarian).
 * Supabase Auth and the database (constraints + RLS) stay the source of truth.
 */
export type FieldErrors = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function emailError(raw: string): string | null {
  const email = normalizeEmail(raw);
  if (!email) return 'Моля, въведи имейл.';
  if (email.length > 254 || !EMAIL_RE.test(email)) return 'Въведи валиден имейл, напр. ime@abv.bg.';
  return null;
}

function collect(entries: [string, string | null][]): FieldErrors {
  const errors: FieldErrors = {};
  for (const [field, error] of entries) if (error) errors[field] = error;
  return errors;
}

export interface LoginValues {
  email: string;
  password: string;
}

export function validateLogin(v: LoginValues): FieldErrors {
  return collect([
    ['email', emailError(v.email)],
    ['password', v.password ? null : 'Моля, въведи парола.'],
  ]);
}

/**
 * Only same-site relative page paths are allowed as a post-login target (no open redirect):
 * "account.html" or "account.html#x" pass; "//evil.com", "https://…", "javascript:" do not.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return /^[a-z0-9-]+\.html(#[\w-]*)?$/i.test(raw) ? raw : null;
}
