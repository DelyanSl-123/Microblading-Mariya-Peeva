/**
 * Gift vouchers: starting the online payment and reading a voucher by its secret link.
 * Plain fetch (no Supabase SDK download). The rules live in supabase/functions/_shared and in
 * the database; the browser only shows friendly messages.
 */
import type { VoucherErrors, VoucherInput } from '../../../supabase/functions/_shared/vouchers.ts';
import type { SupabaseConfig } from './supabase-config.ts';

export type VoucherStatus = 'pending' | 'paid' | 'redeemed' | 'cancelled';

export interface VoucherView {
  status: VoucherStatus;
  code: string | null;
  amount_cents: number;
  recipient_name: string;
  message: string;
  buyer_name: string;
  paid_at: string | null;
  expires_at: string | null;
  redeemed_at: string | null;
}

export class VoucherError extends Error {
  constructor(
    message: string,
    public code = 'unknown',
    public fields: VoucherErrors = {},
  ) {
    super(message);
  }
}

const NETWORK = 'Няма връзка със сървъра. Провери интернета и опитай отново.';
const GENERIC = 'Нещо се обърка. Опитай отново след малко.';

export const CHECKOUT_MESSAGES: Record<string, string> = {
  invalid_input: 'Провери отбелязаните полета.',
  too_many_requests: 'Направени са твърде много опити. Опитай отново след час.',
  payments_not_configured:
    'Онлайн плащането все още не е активирано. Дотогава можеш да поръчаш ваучер по телефона.',
  payment_provider_error: 'Платежната система не отговаря. Опитай отново след малко.',
  origin_not_allowed: GENERIC,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isVoucherToken = (t: string | null): t is string => !!t && UUID.test(t);

/** Creates the voucher and returns the Stripe Checkout URL to send the visitor to. */
export async function startCheckout(
  config: SupabaseConfig,
  input: VoucherInput,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/functions/v1/voucher-checkout`, {
      method: 'POST',
      headers: { apikey: config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new VoucherError(NETWORK, 'network');
  }
  const body = (await res.json().catch(() => null)) as {
    url?: string;
    error?: string;
    fields?: VoucherErrors;
  } | null;
  if (res.ok && body?.url && /^https:\/\/checkout\.stripe\.com\//.test(body.url)) return body.url;
  const code = body?.error ?? `http_${res.status}`;
  throw new VoucherError(CHECKOUT_MESSAGES[code] ?? GENERIC, code, body?.fields ?? {});
}

/** The voucher behind a secret link, or null when the link is unknown. */
export async function fetchVoucher(
  config: SupabaseConfig,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherView | null> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/rest/v1/rpc/voucher_public`, {
      method: 'POST',
      headers: {
        apikey: config.key,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ p_token: token }),
    });
  } catch {
    throw new VoucherError(NETWORK, 'network');
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok || !Array.isArray(body)) throw new VoucherError(GENERIC, `http_${res.status}`);
  return (body[0] as VoucherView | undefined) ?? null;
}

/** "2027-11-30T…Z" → "30.11.2027" (studio time zone). */
export function voucherDate(iso: string): string {
  return new Intl.DateTimeFormat('bg-BG', {
    timeZone: 'Europe/Sofia',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
    .format(new Date(iso))
    .replace(/\s*г\.?$/, '');
}

export type VoucherState = 'pending' | 'active' | 'redeemed' | 'expired' | 'cancelled';

/** What the voucher means for the holder right now. */
export function voucherState(v: Pick<VoucherView, 'status' | 'expires_at'>, now = Date.now()) {
  if (v.status === 'paid')
    return (v.expires_at && Date.parse(v.expires_at) < now ? 'expired' : 'active') as VoucherState;
  return v.status as VoucherState;
}
