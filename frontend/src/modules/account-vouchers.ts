/**
 * Admin panel "Подаръчни ваучери": paid vouchers (active first) and the form to mark a voucher
 * as used by its code. A row's "Използван" button asks for a confirmation inline first.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatEuro, normalizeCode } from '../../../supabase/functions/_shared/vouchers.ts';
import {
  voucherDate,
  voucherState,
  type VoucherState,
  type VoucherStatus,
} from '../lib/voucher-api.ts';
import { el, revealIfLinked, setListStatus, smallButton } from './account-ui.ts';
import { setBusy, setStatus } from './forms.ts';

export interface AdminVoucher {
  id: string;
  code: string;
  view_token: string;
  amount_cents: number;
  status: VoucherStatus;
  recipient_name: string;
  message: string;
  buyer_name: string;
  buyer_email: string;
  created_at: string;
  paid_at: string | null;
  expires_at: string | null;
  redeemed_at: string | null;
  redeemed_note: string;
}

const STATE_LABELS: Record<VoucherState, string> = {
  active: 'Активен',
  redeemed: 'Използван',
  expired: 'Изтекъл',
  pending: 'Неплатен',
  cancelled: 'Отказан',
};

const MESSAGES: Record<string, string> = {
  voucher_not_found: 'Няма платен ваучер с този код. Провери буквите и цифрите.',
  voucher_already_redeemed: 'Този ваучер вече е използван.',
  voucher_expired: 'Срокът на този ваучер е изтекъл.',
  admin_only: 'Нямаш права за това действие.',
  invalid_input: 'Бележката е твърде дълга (до 200 знака).',
};

export function voucherErrorMessage(err: { message?: string } | null): string {
  return (err?.message && MESSAGES[err.message]) || 'Нещо се обърка. Опитай отново.';
}

function badge(state: VoucherState): HTMLElement {
  const b = el('span', 'status-badge', STATE_LABELS[state]);
  b.dataset.status = state;
  return b;
}

export async function initAdminVouchers(supabase: SupabaseClient, root: Document = document) {
  const panel = root.querySelector<HTMLElement>('[data-admin-vouchers]');
  if (!panel) return;
  const list = panel.querySelector<HTMLElement>('[data-vouchers-list]')!;
  const status = panel.querySelector<HTMLElement>('[data-list-status]');
  const count = panel.querySelector<HTMLElement>('[data-active-count]');
  const form = panel.querySelector<HTMLFormElement>('[data-redeem-form]')!;
  const codeInput = form.elements.namedItem('code') as HTMLInputElement;
  const noteInput = form.elements.namedItem('note') as HTMLInputElement;
  const codeError = form.querySelector<HTMLElement>('[data-error-for="code"]')!;
  panel.hidden = false;
  const base = import.meta.env.BASE_URL;

  async function redeem(code: string, note: string) {
    const { error } = await supabase.rpc('admin_redeem_voucher', { p_code: code, p_note: note });
    return error;
  }

  function render(rows: AdminVoucher[]) {
    const active = rows.filter((r) => voucherState(r) === 'active').length;
    if (count) {
      count.textContent = active ? `Активни: ${active}` : '';
      count.dataset.pending = 'false';
    }
    if (!rows.length) {
      list.replaceChildren(el('li', 'booking-list__empty', 'Все още няма платени ваучери.'));
      return;
    }
    list.replaceChildren(
      ...rows.map((v) => {
        const state = voucherState(v);
        const li = el('li', 'voucher-row');
        li.dataset.code = v.code;
        const main = el('div');
        const head = el('p');
        head.append(
          el('span', 'voucher-row__amount', formatEuro(v.amount_cents / 100)),
          document.createTextNode(' · '),
          el('span', 'voucher-row__code', v.code),
        );
        const who = el(
          'p',
          'voucher-row__meta',
          `За ${v.recipient_name} · от ${v.buyer_name}, ${v.buyer_email}`,
        );
        const dates = el(
          'p',
          'voucher-row__meta',
          state === 'redeemed' && v.redeemed_at
            ? `Използван на ${voucherDate(v.redeemed_at)}${v.redeemed_note ? ` · ${v.redeemed_note}` : ''}`
            : `Платен на ${voucherDate(v.paid_at!)} · валиден до ${voucherDate(v.expires_at!)}`,
        );
        main.append(head, who, dates);
        const side = el('div', 'voucher-row__side');
        side.append(badge(state));
        const view = el('a', 'auth__link', 'Виж ваучера');
        view.href = `${base}voucher.html?t=${v.view_token}`;
        view.target = '_blank';
        view.rel = 'noopener';
        side.append(view);
        li.append(main, side);
        if (state === 'active') {
          const use = smallButton('Използван', true);
          use.setAttribute('aria-label', `Маркирай ваучер ${v.code} като използван`);
          side.append(use);
          use.addEventListener('click', () => confirmRow(li, v, use));
        }
        return li;
      }),
    );
  }

  function confirmRow(li: HTMLElement, v: AdminVoucher, trigger: HTMLButtonElement) {
    if (li.querySelector('.slot-question')) return;
    const box = el('div', 'slot-question');
    box.setAttribute('role', 'group');
    const q = el(
      'p',
      'slot-question__text',
      `Да маркирам ли ${v.code} (${formatEuro(v.amount_cents / 100)}) като използван? Това не може да се отмени.`,
    );
    q.id = `vq-${v.id}`;
    box.setAttribute('aria-labelledby', q.id);
    const yes = smallButton('Да, използван', true);
    const back = smallButton('Назад');
    const actions = el('div', 'slot-question__actions');
    actions.append(yes, back);
    box.append(q, actions);
    li.append(box);
    trigger.disabled = true;
    yes.focus();
    back.addEventListener('click', () => {
      box.remove();
      trigger.disabled = false;
      trigger.focus();
    });
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      yes.setAttribute('aria-busy', 'true');
      const error = await redeem(v.code, '');
      if (error) {
        setListStatus(status, voucherErrorMessage(error));
        yes.disabled = false;
        yes.removeAttribute('aria-busy');
        return;
      }
      setListStatus(status, `Ваучер ${v.code} е отбелязан като използван.`, 'success');
      await load();
    });
  }

  async function load() {
    const { data, error } = await supabase.rpc('admin_vouchers');
    if (error) {
      setListStatus(status, voucherErrorMessage(error));
      list.replaceChildren();
      return;
    }
    render((Array.isArray(data) ? data : []) as AdminVoucher[]);
  }

  codeInput.addEventListener('input', () => {
    codeInput.removeAttribute('aria-invalid');
    codeError.textContent = '';
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setStatus(form, '');
    const code = normalizeCode(codeInput.value);
    if (!code) {
      codeError.textContent = 'Кодът е във вида MP-XXXX-XXXX.';
      codeInput.setAttribute('aria-invalid', 'true');
      codeInput.focus();
      return;
    }
    codeInput.value = code;
    setBusy(form, true);
    const error = await redeem(code, noteInput.value.trim());
    setBusy(form, false);
    if (error) {
      setStatus(form, voucherErrorMessage(error));
      return;
    }
    setStatus(form, `Ваучер ${code} е отбелязан като използван.`, 'success');
    form.reset();
    await load();
  });

  await load();
  revealIfLinked(panel);
}
