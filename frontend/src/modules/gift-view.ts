/**
 * Voucher page (voucher.html?t=<secret>): Stripe sends the buyer here after the payment. The
 * webhook may arrive a few seconds later, so an unpaid voucher is checked again for a while.
 */
import { VALID_MONTHS } from '../../../supabase/functions/_shared/vouchers.ts';
import { supabaseConfig } from '../lib/supabase.ts';
import {
  fetchVoucher,
  isVoucherToken,
  voucherDate,
  voucherState,
  VoucherError,
  type VoucherView,
} from '../lib/voucher-api.ts';
import { fillCard } from './voucher-card.ts';

export const POLL_MS = 2500;
export const POLL_TRIES = 12;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function initGiftView(root: Document = document, pollMs = POLL_MS): Promise<void> {
  const status = root.querySelector<HTMLElement>('[data-view-status]');
  const body = root.querySelector<HTMLElement>('[data-view-body]');
  const card = body?.querySelector<HTMLElement>('[data-voucher-card]');
  if (!status || !body || !card) return;

  const say = (text: string, kind: 'loading' | 'error' | 'info' = 'error') => {
    status.dataset.kind = kind;
    status.replaceChildren();
    if (kind === 'loading') {
      const s = root.createElement('span');
      s.className = 'spinner';
      s.setAttribute('aria-hidden', 'true');
      status.append(s);
    }
    const p = root.createElement('p');
    p.textContent = text;
    status.append(p);
    status.hidden = false;
  };

  const token = new URLSearchParams(location.search).get('t');
  if (!isVoucherToken(token)) return say('Линкът към ваучера е непълен или грешен.');
  if (!supabaseConfig) return say('Ваучерите все още не са активирани.');

  let v: VoucherView | null = null;
  for (let i = 0; i < POLL_TRIES; i++) {
    try {
      v = await fetchVoucher(supabaseConfig, token);
    } catch (e) {
      return say(e instanceof VoucherError ? e.message : 'Нещо се обърка.');
    }
    if (!v) return say('Не намираме такъв ваучер. Провери дали линкът е копиран изцяло.');
    if (v.status !== 'pending') break;
    if (i === 0) say('Потвърждаваме плащането… Това отнема няколко секунди.', 'loading');
    if (i < POLL_TRIES - 1) await wait(pollMs);
  }
  if (!v || v.status === 'pending')
    return say(
      'Плащането още се обработва. Обнови страницата след минута – ако ваучерът не се появи, свържи се с нас.',
      'info',
    );
  if (v.status === 'cancelled')
    return say('Плащането не е завършено, затова ваучерът не е издаден. Нищо не е таксувано.');

  const state = voucherState(v);
  fillCard(card, {
    amount: v.amount_cents / 100,
    recipient: v.recipient_name,
    message: v.message,
    from: v.buyer_name,
    code: v.code,
    expires: v.expires_at ? voucherDate(v.expires_at) : `${VALID_MONTHS} месеца`,
    stamp: state === 'redeemed' ? 'Използван' : state === 'expired' ? 'Изтекъл' : undefined,
  });
  const eyebrow = body.querySelector<HTMLElement>('[data-view-eyebrow]')!;
  const lead = body.querySelector<HTMLElement>('[data-view-lead]')!;
  if (state === 'redeemed') {
    eyebrow.textContent = 'Ваучерът е използван';
    lead.textContent = `Използван на ${voucherDate(v.redeemed_at!)}. Благодарим ти!`;
  } else if (state === 'expired') {
    eyebrow.textContent = 'Ваучерът е изтекъл';
    lead.textContent = 'Срокът на ваучера е изтекъл. Свържи се с нас, ако имаш въпроси.';
  } else if (new URLSearchParams(location.search).get('paid') !== '1') {
    // Opened later from the shared link (not right after the payment).
    eyebrow.textContent = 'Подаръчен ваучер';
  }
  status.hidden = true;
  body.hidden = false;
  try {
    sessionStorage.removeItem('mp-gift-draft');
  } catch {
    // ignore
  }

  // The link to share: without "paid=1", which only greets the buyer after the payment.
  const share = new URL(location.href);
  share.searchParams.delete('paid');
  const shareUrl = share.toString();
  const copyStatus = body.querySelector<HTMLElement>('[data-copy-status]');
  body.querySelector('[data-print]')?.addEventListener('click', () => window.print());
  body.querySelector('[data-copy-link]')?.addEventListener('click', async () => {
    if (!copyStatus) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      copyStatus.dataset.kind = 'success';
      copyStatus.textContent = 'Линкът е копиран. Изпрати го на човека, на когото подаряваш.';
    } catch {
      copyStatus.dataset.kind = 'info';
      copyStatus.textContent = `Копирай този адрес: ${shareUrl}`;
    }
  });
}
