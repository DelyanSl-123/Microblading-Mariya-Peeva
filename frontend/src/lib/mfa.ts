/**
 * Two-factor sign-in with an authenticator app (Google Authenticator, TOTP) for the admin.
 * Pure helpers only: what the page must show next, the 6-digit code and the setup key.
 * The database accepts admin changes only from a session that passed the code (aal2).
 */

/** A factor as Supabase Auth returns it on the user (only the fields used here). */
export interface MfaFactorLike {
  id: string;
  factor_type: string;
  status: string;
  created_at?: string;
}

/**
 * What the admin page shows:
 * - 'enroll': no authenticator app is set up yet → set it up now (required for the admin);
 * - 'verify': the app is set up but this session has only the password → ask for the code;
 * - 'ready':  the session passed the code (aal2).
 */
export type MfaStep = 'enroll' | 'verify' | 'ready';

export function verifiedTotpFactors(factors: readonly MfaFactorLike[] | null | undefined) {
  return (factors ?? []).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
}

export function mfaStep(
  currentLevel: string | null | undefined,
  factors: readonly MfaFactorLike[] | null | undefined,
): MfaStep {
  if (verifiedTotpFactors(factors).length === 0) return 'enroll';
  return currentLevel === 'aal2' ? 'ready' : 'verify';
}

/** Reads the "aal" claim from an access token without checking it (the server checks it). */
export function aalFromToken(token: string | null | undefined): string | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const aal = (JSON.parse(json) as { aal?: unknown }).aal;
    return typeof aal === 'string' ? aal : null;
  } catch {
    return null;
  }
}

export const TOTP_LENGTH = 6;

/** "123 456", "123-456" or a pasted "123456 " become "123456". */
export function normalizeTotpCode(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

/** Error text for the code field, or null when it is 6 digits. */
export function totpCodeError(raw: string): string | null {
  const code = normalizeTotpCode(raw);
  if (!code) return 'Моля, въведи 6-цифрения код от Google Authenticator.';
  if (!/^\d+$/.test(code)) return 'Кодът съдържа само цифри.';
  if (code.length !== TOTP_LENGTH) return 'Кодът е от 6 цифри.';
  return null;
}

/** The setup key in groups of four, easier to type by hand: "ABCD EFGH IJKL …". */
export function formatSecret(secret: string): string {
  return secret
    .replace(/\s/g, '')
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1 ');
}

/** Name of a new factor, unique per user: "Телефон 07.12.2026 21:42". */
export function factorName(now: Date = new Date()): string {
  const f = new Intl.DateTimeFormat('bg-BG', {
    timeZone: 'Europe/Sofia',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const p = (type: string) => f.find((x) => x.type === type)?.value ?? '';
  return `Телефон ${p('day')}.${p('month')}.${p('year')} ${p('hour')}:${p('minute')}:${p('second')}`;
}

/** "07.12.2026" for the status line ('' for a missing or broken date). */
export function factorDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('bg-BG', {
    timeZone: 'Europe/Sofia',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
    .format(d)
    .replace(/\s?г\.?$/, '');
}

/** Name the authenticator app shows above the codes. */
export const MFA_ISSUER = 'Mariya Peeva PMU';

/**
 * A safe <img src> for the QR code. supabase-js gives "data:image/svg+xml;utf-8,<svg …>" with
 * the SVG not URL-encoded, so a "#" in it (e.g. fill="#000") would cut the image off. The SVG
 * is encoded here; anything that is not an SVG data URL or raw SVG gives ''.
 */
export function qrImageSrc(qr: string): string {
  const svg = qr.startsWith('<svg')
    ? qr
    : /^data:image\/svg\+xml;(?:utf-8|charset=utf-8),/i.test(qr)
      ? qr.slice(qr.indexOf(',') + 1)
      : '';
  if (!svg.startsWith('<svg')) return '';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
