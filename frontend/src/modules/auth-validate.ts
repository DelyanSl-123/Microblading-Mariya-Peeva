/**
 * Client-side validation for the admin login and password forms (fast feedback in Bulgarian).
 * Supabase Auth and the database (constraints + RLS) stay the source of truth.
 */
export type FieldErrors = Record<string, string>;

export const PASSWORD_MIN = 8;
/** bcrypt, used by Supabase Auth, only looks at the first 72 bytes. */
export const PASSWORD_MAX = 72;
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

/**
 * Same character classes as Supabase Auth ("Lowercase, uppercase letters, digits and symbols").
 * Supabase counts only Latin a–z / A–Z as letters and only these ASCII symbols.
 */
export const PASSWORD_SYMBOLS = '!@#$%^&*()_+-=[]{};\'\\:"|<>?,./`~';

export interface PasswordRule {
  id: 'length' | 'lower' | 'upper' | 'digit' | 'symbol';
  label: string;
  test: (password: string) => boolean;
}

export const PASSWORD_RULES: readonly PasswordRule[] = [
  { id: 'length', label: `Поне ${PASSWORD_MIN} символа`, test: (p) => p.length >= PASSWORD_MIN },
  { id: 'lower', label: 'Малка латинска буква (a–z)', test: (p) => /[a-z]/.test(p) },
  { id: 'upper', label: 'Главна латинска буква (A–Z)', test: (p) => /[A-Z]/.test(p) },
  { id: 'digit', label: 'Цифра (0–9)', test: (p) => /[0-9]/.test(p) },
  {
    id: 'symbol',
    label: 'Символ, напр. ! ? @ # $ %',
    test: (p) => [...p].some((ch) => PASSWORD_SYMBOLS.includes(ch)),
  },
];

/** Which rules the password already meets – drives the live checklist under the field. */
export function passwordChecks(password: string): Record<PasswordRule['id'], boolean> {
  return Object.fromEntries(PASSWORD_RULES.map((r) => [r.id, r.test(password)])) as Record<
    PasswordRule['id'],
    boolean
  >;
}

export function passwordError(password: string): string | null {
  if (!password) return 'Моля, въведи нова парола.';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX)
    return `Паролата трябва да е до ${PASSWORD_MAX} символа.`;
  const missing = PASSWORD_RULES.filter((r) => !r.test(password));
  if (missing.length === 0) return null;
  if (missing.length === 1 && missing[0]!.id === 'length')
    return `Паролата трябва да е поне ${PASSWORD_MIN} символа.`;
  return `Паролата трябва да съдържа: ${missing.map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1)).join(', ')}.`;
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

export interface ChangePasswordValues {
  current: string;
  password: string;
  passwordConfirm: string;
}

/** The signed-in admin changes the password: current one, new one (Supabase rules) twice. */
export function validateChangePassword(v: ChangePasswordValues): FieldErrors {
  return collect([
    ['current', v.current ? null : 'Моля, въведи текущата си парола.'],
    [
      'password',
      passwordError(v.password) ??
        (v.current && v.password === v.current
          ? 'Новата парола трябва да е различна от текущата.'
          : null),
    ],
    [
      'passwordConfirm',
      !v.passwordConfirm
        ? 'Моля, повтори новата парола.'
        : v.passwordConfirm !== v.password
          ? 'Паролите не съвпадат.'
          : null,
    ],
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
