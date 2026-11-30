/**
 * "Подаръчен ваучер" page: amount (presets or custom), recipient, message, buyer – with a live
 * preview of the card – then the visitor is sent to Stripe Checkout to pay.
 */
import {
  MESSAGE_MAX,
  VALID_MONTHS,
  VOUCHER_MAX,
  VOUCHER_MIN,
  VOUCHER_PRESETS,
  charCount,
  formatEuro,
  validateVoucher,
  type VoucherErrors,
} from '../../../supabase/functions/_shared/vouchers.ts';
import { supabaseConfig } from '../lib/supabase.ts';
import { startCheckout, VoucherError } from '../lib/voucher-api.ts';
import { setBusy, setStatus } from './forms.ts';
import { fillCard } from './voucher-card.ts';

const DRAFT_KEY = 'mp-gift-draft';
const DEFAULT_AMOUNT = 100;

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Radio chips for the preset amounts + "Друга сума". */
function renderAmounts(box: HTMLElement): void {
  const options = [...VOUCHER_PRESETS.map(String), 'custom'];
  box.replaceChildren(
    ...options.map((value) => {
      const label = document.createElement('label');
      label.className = 'slot';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'amount';
      input.value = value;
      input.checked = value === String(DEFAULT_AMOUNT);
      const span = document.createElement('span');
      span.textContent = value === 'custom' ? 'Друга сума' : formatEuro(Number(value));
      label.append(input, span);
      return label;
    }),
  );
}

export function initGiftBuy(root: Document = document): void {
  const form = root.querySelector<HTMLFormElement>('[data-gift-form]');
  const card = root.querySelector<HTMLElement>('[data-voucher-card]');
  if (!form || !card) return;
  const amounts = form.querySelector<HTMLElement>('[data-amounts]')!;
  const customWrap = form.querySelector<HTMLElement>('[data-custom-wrap]')!;
  const custom = form.elements.namedItem('customAmount') as HTMLInputElement;
  const message = form.elements.namedItem('message') as HTMLTextAreaElement;
  const count = form.querySelector<HTMLElement>('[data-count]')!;
  const payAmount = form.querySelector<HTMLElement>('[data-pay-amount]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;

  renderAmounts(amounts);
  custom.min = String(VOUCHER_MIN);
  custom.max = String(VOUCHER_MAX);
  custom.placeholder = `${VOUCHER_MIN} – ${VOUCHER_MAX}`;
  form.querySelector('[data-amount-hint]')!.textContent =
    `Цяло число от ${VOUCHER_MIN} до ${VOUCHER_MAX} €.`;
  form.querySelector('[data-valid-months]')!.textContent = String(VALID_MONTHS);

  const text = (name: string) =>
    (form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement).value;
  const selected = () =>
    form.querySelector<HTMLInputElement>('input[name="amount"]:checked')?.value ?? '';
  const amountValue = (): number | string =>
    selected() === 'custom' ? custom.value.trim() : Number(selected());
  const values = () => ({
    amount: amountValue(),
    recipientName: text('recipientName'),
    message: text('message'),
    buyerName: text('buyerName'),
    buyerEmail: text('buyerEmail'),
  });

  function preview() {
    const v = values();
    const n = typeof v.amount === 'number' ? v.amount : Number(v.amount);
    const okAmount = Number.isInteger(n) && n >= VOUCHER_MIN && n <= VOUCHER_MAX ? n : null;
    customWrap.hidden = selected() !== 'custom';
    fillCard(card!, {
      amount: okAmount,
      recipient: v.recipientName.trim(),
      message: v.message.trim(),
      from: v.buyerName.trim().split(/\s+/)[0] ?? '',
    });
    payAmount.textContent = okAmount ? formatEuro(okAmount) : '';
    const used = charCount(v.message);
    count.textContent = `${used} / ${MESSAGE_MAX}`;
    count.dataset.over = String(used > MESSAGE_MAX);
  }

  function showErrors(errors: VoucherErrors) {
    let first: HTMLElement | null = null;
    form!.querySelectorAll<HTMLElement>('[data-error-for]').forEach((slot) => {
      const name = slot.dataset.errorFor as keyof VoucherErrors;
      const msg = errors[name] ?? '';
      slot.textContent = msg;
      const target =
        name === 'amount'
          ? selected() === 'custom'
            ? custom
            : form!.querySelector<HTMLInputElement>('input[name="amount"]')
          : (form!.elements.namedItem(name) as HTMLElement | null);
      if (!target) return;
      if (msg) target.setAttribute('aria-invalid', 'true');
      else target.removeAttribute('aria-invalid');
      if (msg && !first) first = target;
    });
    (first as HTMLElement | null)?.focus();
  }

  // Restore what the visitor typed when she comes back from a cancelled payment.
  const params = new URLSearchParams(location.search);
  const store = storage();
  try {
    const draft = JSON.parse(store?.getItem(DRAFT_KEY) ?? 'null') as Record<string, string> | null;
    if (draft) {
      for (const [k, v] of Object.entries(draft)) {
        const el = form.elements.namedItem(k);
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.value = v;
      }
      const radio = form.querySelector<HTMLInputElement>(
        `input[name="amount"][value="${CSS.escape(draft.amountChoice ?? '')}"]`,
      );
      if (radio) radio.checked = true;
    }
  } catch {
    // ignore a broken draft
  }
  if (params.get('cancelled') === '1')
    setStatus(
      form,
      'Плащането е прекъснато – нищо не е таксувано. Можеш да опиташ отново.',
      'info',
    );

  if (!supabaseConfig) {
    form.querySelector<HTMLElement>('[data-gift-off]')!.hidden = false;
    submit.disabled = true;
  }

  form.addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    if (t.getAttribute('aria-invalid') === 'true') {
      t.removeAttribute('aria-invalid');
      const name =
        t instanceof HTMLInputElement && t.name === 'customAmount'
          ? 'amount'
          : (t as HTMLInputElement).name;
      const slot = form.querySelector(`[data-error-for="${name}"]`);
      if (slot) slot.textContent = '';
    }
    preview();
  });
  form.addEventListener('change', (e) => {
    preview();
    if ((e.target as HTMLInputElement).value === 'custom') custom.focus();
  });
  message.addEventListener('input', preview);
  preview();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setStatus(form, '');
    const result = validateVoucher(values());
    if (!result.ok) {
      showErrors(result.errors);
      setStatus(form, 'Провери отбелязаните полета.');
      return;
    }
    showErrors({});
    if (!supabaseConfig) return;
    setBusy(form, true);
    try {
      store?.setItem(
        DRAFT_KEY,
        JSON.stringify({
          amountChoice: selected(),
          customAmount: custom.value,
          recipientName: text('recipientName'),
          message: text('message'),
          buyerName: text('buyerName'),
          buyerEmail: text('buyerEmail'),
        }),
      );
    } catch {
      // private mode – the draft is only a convenience
    }
    try {
      const url = await startCheckout(supabaseConfig, result.value);
      location.assign(url);
    } catch (err) {
      const ve = err instanceof VoucherError ? err : new VoucherError('Нещо се обърка.');
      if (Object.keys(ve.fields).length) showErrors(ve.fields);
      setStatus(form, ve.message);
      setBusy(form, false);
    }
  });
}
