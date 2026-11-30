/** Small DOM helpers shared by the account page panels (bookings, care, admin). */
import {
  SLOT_STATE_LABELS,
  STATUS_LABELS,
  type BookingStatus,
  type SlotState,
} from '../lib/booking-api.ts';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function statusBadge(
  status: BookingStatus | null,
  slotState: SlotState = 'open',
): HTMLElement {
  const badge = el(
    'span',
    'status-badge',
    status ? STATUS_LABELS[status] : SLOT_STATE_LABELS[slotState],
  );
  badge.dataset.status = status ?? (slotState === 'open' ? 'free' : slotState);
  return badge;
}

export function smallButton(label: string, primary = false): HTMLButtonElement {
  const b = el('button', `btn btn--sm ${primary ? 'btn--primary' : 'btn--outline-ink'}`, label);
  b.type = 'button';
  return b;
}

/**
 * Inline question "free or busy?" shown inside a row (no blocking dialog). Resolves with true
 * (free), false (busy) or null (back).
 */
export function freeOrBusy(
  question: string,
  freeLabel: string,
  busyLabel: string,
  withBack: boolean,
) {
  const box = el('div', 'slot-question');
  box.setAttribute('role', 'group');
  const q = el('p', 'slot-question__text', question);
  q.id = `q-${Math.random().toString(36).slice(2)}`;
  box.setAttribute('aria-labelledby', q.id);
  const free = smallButton(freeLabel, true);
  free.dataset.choice = 'free';
  const busy = smallButton(busyLabel);
  busy.dataset.choice = 'busy';
  const buttons = el('div', 'slot-question__actions');
  buttons.append(free, busy);
  let back: HTMLButtonElement | null = null;
  if (withBack) {
    back = smallButton('Назад');
    back.dataset.choice = 'back';
    buttons.append(back);
  }
  box.append(q, buttons);
  const answer = new Promise<boolean | null>((resolve) => {
    free.addEventListener('click', () => resolve(true));
    busy.addEventListener('click', () => resolve(false));
    back?.addEventListener('click', () => resolve(null));
  });
  return { box, answer, focus: () => free.focus() };
}

export function setListStatus(box: HTMLElement | null, message: string, kind = 'error') {
  if (!box) return;
  box.dataset.kind = kind;
  box.textContent = message;
}

/**
 * A destructive button that asks for a second click instead of a blocking confirm() dialog.
 * The first click turns it into "Сигурна ли си?"; it resets after a few seconds.
 */
export function confirmButton(label: string, confirmLabel: string, onConfirm: () => Promise<void>) {
  const b = el('button', 'btn btn--outline-ink btn--sm', label);
  b.type = 'button';
  let armed = false;
  let timer: number | undefined;
  b.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      b.textContent = confirmLabel;
      b.classList.add('is-armed');
      timer = window.setTimeout(() => {
        armed = false;
        b.textContent = label;
        b.classList.remove('is-armed');
      }, 5000);
      return;
    }
    window.clearTimeout(timer);
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    await onConfirm();
    b.disabled = false;
    b.removeAttribute('aria-busy');
  });
  return b;
}

/** Scrolls to a panel opened by a link such as account.html#my-bookings. */
export function revealIfLinked(panel: HTMLElement) {
  if (panel.id && window.location.hash === `#${panel.id}`) panel.scrollIntoView();
}
