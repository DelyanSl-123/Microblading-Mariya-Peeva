/**
 * POST /functions/v1/stripe-webhook – called by Stripe, never by the browser.
 * Verifies the Stripe-Signature header with STRIPE_WEBHOOK_SECRET, then:
 *   checkout.session.completed / async_payment_succeeded (paid) → voucher_mark_paid
 *   checkout.session.expired / async_payment_failed              → voucher_cancel_pending
 * A database error answers 500 so that Stripe retries the event later.
 */
import { env, json, log, rpc, RpcError } from '../_shared/http.ts';
import { verifyStripeSignature } from '../_shared/vouchers.ts';

interface CheckoutSession {
  id: string;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
  payment_status?: string;
  amount_total?: number | null;
  currency?: string | null;
  payment_intent?: string | null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const secret = env('STRIPE_WEBHOOK_SECRET');
  if (!secret) return json(503, { error: 'webhook_not_configured' });

  const payload = await req.text();
  const valid = await verifyStripeSignature(
    payload,
    req.headers.get('stripe-signature'),
    secret,
    Math.floor(Date.now() / 1000),
  );
  if (!valid) {
    log('warn', 'stripe_bad_signature');
    return json(400, { error: 'bad_signature' });
  }

  const event = JSON.parse(payload) as {
    id: string;
    type: string;
    data: { object: CheckoutSession };
  };
  const s = event.data?.object;
  const voucherId = s?.metadata?.voucher_id ?? s?.client_reference_id ?? null;
  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        if (s.payment_status === 'paid' && voucherId) {
          await rpc('voucher_mark_paid', {
            p_voucher_id: voucherId,
            p_session_id: s.id,
            p_amount_cents: s.amount_total,
            p_currency: s.currency ?? '',
            p_payment_intent: s.payment_intent ?? null,
          });
          log('info', 'voucher_paid', { event: event.id });
        }
        break;
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        await rpc('voucher_cancel_pending', { p_session_id: s.id });
        log('info', 'voucher_cancelled', { event: event.id, type: event.type });
        break;
      default:
        // Other events are acknowledged and ignored.
        break;
    }
  } catch (e) {
    log('error', 'stripe_event_failed', { event: event.id, message: (e as Error).message });
    // A rule violation (unknown voucher, amount mismatch) will not heal by retrying: it is
    // logged for the admin and acknowledged. Server / network errors ask Stripe to retry.
    if (e instanceof RpcError && e.status < 500)
      return json(200, { received: true, ignored: true });
    return json(500, { error: 'processing_failed' });
  }
  return json(200, { received: true });
});
