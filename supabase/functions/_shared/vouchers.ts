/**
 * Gift vouchers: rules shared by the Edge Functions (Deno) and the website (Vite).
 *
 * Pure functions only – no Deno or DOM APIs except the Web Crypto `crypto` global, which both
 * runtimes (and Node for the unit tests) provide. The database repeats the same limits as
 * CHECK constraints (supabase/migrations/*_gift_vouchers.sql), so nothing relies on the browser.
 */

/** Ready-made amounts in whole euros (PLACEHOLDER – to be confirmed by the studio). */
export const VOUCHER_PRESETS = [50, 100, 150, 200] as const;
/** Limits for a custom amount, whole euros. */
export const VOUCHER_MIN = 20;
export const VOUCHER_MAX = 500;
export const BUYER_NAME_MAX = 80;
export const RECIPIENT_MAX = 60;
export const MESSAGE_MAX = 300;
export const EMAIL_MAX = 254;
/** Validity after payment, in months (PLACEHOLDER – to be confirmed by the studio). */
export const VALID_MONTHS = 12;

export interface VoucherInput {
  /** Whole euros. */
  amount: number;
  recipientName: string;
  message: string;
  buyerName: string;
  buyerEmail: string;
}

export type VoucherField = keyof VoucherInput;
export type VoucherErrors = Partial<Record<VoucherField, string>>;
export type VoucherValidation =
  { ok: true; value: VoucherInput } | { ok: false; errors: VoucherErrors };

// Control characters except tab and line feed.
// deno-lint-ignore no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/;

/** One-line text: no control characters, whitespace collapsed, trimmed. */
export function cleanLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(CONTROL, '').replace(/\s+/g, ' ').trim() : '';
}

/** Multi-line text: CRLF → LF, no control characters, at most 2 empty lines in a row, trimmed. */
export function cleanMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Number of characters as a person counts them (emoji = 1). */
export const charCount = (s: string) => [...s].length;

function parseAmount(value: unknown): number | null {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\s*\d+\s*$/.test(value)
        ? Number(value)
        : NaN;
  return Number.isInteger(n) ? n : null;
}

/** Validates and normalises the purchase form. Messages are in Bulgarian, for the visitor. */
export function validateVoucher(raw: unknown): VoucherValidation {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const errors: VoucherErrors = {};

  const amount = parseAmount(r.amount);
  if (amount === null) errors.amount = 'Избери сума или въведи цяло число в евро.';
  else if (amount < VOUCHER_MIN || amount > VOUCHER_MAX)
    errors.amount = `Сумата трябва да е между ${VOUCHER_MIN} и ${VOUCHER_MAX} €.`;

  const recipientName = cleanLine(r.recipientName);
  if (!recipientName) errors.recipientName = 'Напиши за кого е ваучерът.';
  else if (charCount(recipientName) > RECIPIENT_MAX)
    errors.recipientName = `Най-много ${RECIPIENT_MAX} знака.`;

  const message = cleanMessage(r.message);
  if (charCount(message) > MESSAGE_MAX) errors.message = `Най-много ${MESSAGE_MAX} знака.`;

  const buyerName = cleanLine(r.buyerName);
  if (charCount(buyerName) < 2) errors.buyerName = 'Напиши своето име.';
  else if (charCount(buyerName) > BUYER_NAME_MAX)
    errors.buyerName = `Най-много ${BUYER_NAME_MAX} знака.`;

  const buyerEmail = cleanLine(r.buyerEmail).toLowerCase();
  if (!buyerEmail) errors.buyerEmail = 'Напиши имейл – на него идва разписката.';
  else if (buyerEmail.length > EMAIL_MAX || !EMAIL.test(buyerEmail))
    errors.buyerEmail = 'Провери имейла, напр. ime@primer.bg.';

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { amount: amount!, recipientName, message, buyerName, buyerEmail } };
}

// ------------------------------------------------------------------------------------ codes

/** No 0/O, 1/I/L – easy to read aloud and type. 31 symbols. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_PATTERN = /^MP-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$/;

type RandomFill = (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
const cryptoFill: RandomFill = (bytes) => crypto.getRandomValues(bytes);

/** Random code like MP-7KQ4-XN2P (8 symbols ≈ 40 bits, uniform via rejection sampling). */
export function generateVoucherCode(fill: RandomFill = cryptoFill): string {
  const n = CODE_ALPHABET.length;
  const limit = 256 - (256 % n); // 248: bytes at or above it would bias the result
  const out: string[] = [];
  while (out.length < 8) {
    for (const b of fill(new Uint8Array(16))) {
      if (b < limit && out.length < 8) out.push(CODE_ALPHABET[b % n]!);
    }
  }
  return `MP-${out.slice(0, 4).join('')}-${out.slice(4).join('')}`;
}

/** What the admin typed (" mp 7kq4 xn2p ") → "MP-7KQ4-XN2P", or null if it cannot be a code. */
export function normalizeCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('MP') && raw.length === 10 ? raw.slice(2) : raw;
  if (body.length !== 8) return null;
  const code = `MP-${body.slice(0, 4)}-${body.slice(4)}`;
  return CODE_PATTERN.test(code) ? code : null;
}

// ------------------------------------------------------------------------------- formatting

/** 100 → "100 €", 1050 cents → "10,50 €" (Bulgarian formatting). */
export function formatEuro(euros: number): string {
  return `${new Intl.NumberFormat('bg-BG', {
    minimumFractionDigits: Number.isInteger(euros) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(euros)} €`;
}

// ---------------------------------------------------------------------------- site / CORS

/** "https://a.github.io/Site/, http://localhost:5173" → normalised base URLs without a slash. */
export function parseSiteUrls(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => {
      try {
        const u = new URL(s);
        return u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === 'localhost');
      } catch {
        return false;
      }
    });
}

/** The configured site whose origin made the request, or null (request refused). */
export function siteForOrigin(origin: string | null, sites: string[]): string | null {
  if (!origin) return null;
  return sites.find((s) => new URL(s).origin === origin.replace(/\/+$/, '')) ?? null;
}

// ---------------------------------------------------------------------------------- Stripe

export interface CheckoutParams {
  voucherId: string;
  amountCents: number;
  buyerEmail: string;
  recipientName: string;
  successUrl: string;
  cancelUrl: string;
  /** Unix seconds; Stripe accepts 30 minutes to 24 hours from now. */
  expiresAt: number;
}

/** Form body for POST https://api.stripe.com/v1/checkout/sessions (one-off EUR payment). */
export function checkoutForm(p: CheckoutParams): URLSearchParams {
  const euros = formatEuro(p.amountCents / 100);
  return new URLSearchParams({
    mode: 'payment',
    locale: 'bg',
    customer_email: p.buyerEmail,
    client_reference_id: p.voucherId,
    'metadata[voucher_id]': p.voucherId,
    'payment_intent_data[metadata][voucher_id]': p.voucherId,
    'payment_intent_data[description]': `Подаръчен ваучер ${euros}`,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(p.amountCents),
    'line_items[0][price_data][product_data][name]': `Подаръчен ваучер · ${euros}`,
    'line_items[0][price_data][product_data][description]': `За ${p.recipientName} · Mariya Peeva PMU Studio`,
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    expires_at: String(p.expiresAt),
  });
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** HMAC-SHA256 of `${timestamp}.${payload}` as Stripe computes it, hex encoded. */
export async function stripeSignature(payload: string, timestamp: number, secret: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${timestamp}.${payload}`),
  );
  return hex(mac);
}

/**
 * Verifies the Stripe-Signature header ("t=…,v1=…[,v1=…]") of a webhook call: the HMAC must
 * match one v1 entry and the timestamp must be within `toleranceSec` of now (replay protection).
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec = 300,
): Promise<boolean> {
  if (!header || !secret) return false;
  let t = NaN;
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2).map((s) => s.trim());
    if (k === 't' && v && /^\d+$/.test(v)) t = Number(v);
    else if (k === 'v1' && v) v1.push(v);
  }
  if (!Number.isFinite(t) || !v1.length || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = await stripeSignature(payload, t, secret);
  return v1.some((sig) => safeEqual(sig, expected));
}
