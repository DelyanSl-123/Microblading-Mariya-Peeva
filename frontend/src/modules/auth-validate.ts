/**
 * Client-side validation for the account forms (fast feedback in Bulgarian).
 * Supabase Auth and the database (constraints + RLS) stay the source of truth.
 */
import { NAME_RE, isValidBgPhone } from './validate.ts';

export type FieldErrors = Record<string, string>;

export const PASSWORD_MIN = 8;
/** bcrypt, used by Supabase Auth, only looks at the first 72 bytes. */
export const PASSWORD_MAX = 72;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** "0888-123 456" → "0888123456", "+359 88 …" → "+35988…"; matches the DB phone format. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}

export function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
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
  if (!password) return 'Моля, въведи парола.';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX)
    return `Паролата трябва да е до ${PASSWORD_MAX} символа.`;
  const missing = PASSWORD_RULES.filter((r) => !r.test(password));
  if (missing.length === 0) return null;
  if (missing.length === 1 && missing[0]!.id === 'length')
    return `Паролата трябва да е поне ${PASSWORD_MIN} символа.`;
  return `Паролата трябва да съдържа: ${missing.map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1)).join(', ')}.`;
}

export function nameError(raw: string): string | null {
  const name = normalizeName(raw);
  if (!name) return 'Моля, въведи име.';
  if (name.length < 2) return 'Името трябва да е поне 2 символа.';
  if (name.length > 80) return 'Името трябва да е до 80 символа.';
  if (!NAME_RE.test(name)) return 'Името може да съдържа само букви, интервал, тире и апостроф.';
  return null;
}

/** Phone is optional for an account; when given it must be a valid Bulgarian number. */
export function optionalPhoneError(raw: string): string | null {
  if (!raw.trim()) return null;
  return isValidBgPhone(raw) ? null : 'Въведи валиден български номер, напр. 0888 123 456.';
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

export interface RegisterValues {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  passwordConfirm: string;
  consent: boolean;
}

export function validateRegister(v: RegisterValues): FieldErrors {
  return collect([
    ['fullName', nameError(v.fullName)],
    ['email', emailError(v.email)],
    ['phone', optionalPhoneError(v.phone)],
    ['password', passwordError(v.password)],
    [
      'passwordConfirm',
      !v.passwordConfirm
        ? 'Моля, повтори паролата.'
        : v.passwordConfirm !== v.password
          ? 'Паролите не съвпадат.'
          : null,
    ],
    [
      'consent',
      v.consent ? null : 'Нужно е да приемеш Общите условия и Политиката за поверителност.',
    ],
  ]);
}

export function validateForgot(v: { email: string }): FieldErrors {
  return collect([['email', emailError(v.email)]]);
}

export function validateNewPassword(v: { password: string; passwordConfirm: string }): FieldErrors {
  return collect([
    ['password', passwordError(v.password)],
    [
      'passwordConfirm',
      !v.passwordConfirm
        ? 'Моля, повтори паролата.'
        : v.passwordConfirm !== v.password
          ? 'Паролите не съвпадат.'
          : null,
    ],
  ]);
}

export function validateProfile(v: { fullName: string; phone: string }): FieldErrors {
  return collect([
    ['fullName', nameError(v.fullName)],
    ['phone', optionalPhoneError(v.phone)],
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
