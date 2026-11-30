/**
 * POST /functions/v1/voucher-checkout
 * Body: { amount, recipientName, message, buyerName, buyerEmail }
 * → 200 { url }  (Stripe Checkout page)  |  400 { error: 'invalid_input', fields }
 * → 403 origin not allowed | 413 too large | 429 too many | 503 payments not configured
 *
 * The voucher is stored as unpaid first; only the signed Stripe webhook marks it paid.
 * Secrets (Supabase → Edge Functions → Secrets): STRIPE_SECRET_KEY, SITE_URLS.
 */
import { env, json, log, rpc, RpcError } from '../_shared/http.ts';
import {
  checkoutForm,
  generateVoucherCode,
  parseSiteUrls,
  siteForOrigin,
  validateVoucher,
} from '../_shared/vouchers.ts';

const MAX_BODY = 4096;

function cors(origin: string | null): Record<string, string> {
  return origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
}

async function createVoucher(input: ReturnType<typeof validateVoucher> & { ok: true }) {
  const v = input.value;
  // A new random code on the rare unique-code collision.
  for (let attempt = 0; ; attempt++) {
    try {
      const rows = await rpc<{ id: string; view_token: string }[]>('voucher_create', {
        p_code: generateVoucherCode(),
        p_amount_cents: v.amount * 100,
        p_buyer_name: v.buyerName,
        p_buyer_email: v.buyerEmail,
        p_recipient_name: v.recipientName,
        p_message: v.message,
      });
      if (!rows[0]) throw new RpcError('no_row', 500);
      return rows[0];
    } catch (e) {
      if (attempt < 2 && e instanceof RpcError && e.status === 409) continue;
      throw e;
    }
  }
}

Deno.serve(async (req) => {
  const site = siteForOrigin(req.headers.get('origin'), parseSiteUrls(env('SITE_URLS')));
  const headers = cors(site ? new URL(site).origin : null);

  if (req.method === 'OPTIONS') return new Response(null, { status: site ? 204 : 403, headers });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, headers);
  if (!site) return json(403, { error: 'origin_not_allowed' }, headers);

  const stripeKey = env('STRIPE_SECRET_KEY');
  if (!stripeKey) return json(503, { error: 'payments_not_configured' }, headers);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'too_large' }, headers);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'invalid_json' }, headers);
  }
  const input = validateVoucher(body);
  if (!input.ok) return json(400, { error: 'invalid_input', fields: input.errors }, headers);

  let voucher: { id: string; view_token: string };
  try {
    voucher = await createVoucher(input);
  } catch (e) {
    if (e instanceof RpcError && e.message === 'too_many_requests')
      return json(429, { error: 'too_many_requests' }, headers);
    log('error', 'voucher_create_failed', { message: (e as Error).message });
    return json(500, { error: 'server_error' }, headers);
  }

  const form = checkoutForm({
    voucherId: voucher.id,
    amountCents: input.value.amount * 100,
    buyerEmail: input.value.buyerEmail,
    recipientName: input.value.recipientName,
    successUrl: `${site}/voucher.html?t=${voucher.view_token}&paid=1`,
    cancelUrl: `${site}/gift.html?cancelled=1`,
    expiresAt: Math.floor(Date.now() / 1000) + 31 * 60,
  });
  let session: { id?: string; url?: string };
  try {
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `voucher-${voucher.id}`,
      },
      body: form,
    });
    session = await res.json();
    if (!res.ok || !session.id || !session.url) {
      log('error', 'stripe_session_failed', { status: res.status });
      return json(502, { error: 'payment_provider_error' }, headers);
    }
  } catch (e) {
    log('error', 'stripe_unreachable', { message: (e as Error).message });
    return json(502, { error: 'payment_provider_error' }, headers);
  }

  try {
    await rpc('voucher_attach_session', { p_id: voucher.id, p_session_id: session.id });
  } catch (e) {
    // Not fatal: the webhook finds the voucher by its id in the metadata.
    log('warn', 'voucher_attach_failed', { message: (e as Error).message });
  }
  log('info', 'voucher_checkout_created', { amount: input.value.amount });
  return json(200, { url: session.url }, headers);
});
