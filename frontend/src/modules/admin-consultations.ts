/**
 * Admin page "Запитвания": the photos and phone numbers sent from consultation.html. Maria opens
 * the chat in Viber with one tap, then marks the request as answered or deletes it.
 * The menu shows how many are not answered, and a dot while there are some she has not opened.
 * Only the admin can read them (admin_* functions in *_consultations.sql).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  displayPhone,
  newLabel,
  parseConsultations,
  viberChat,
  type Consultation,
} from '../lib/consultation.ts';
import { contentErrorMessage } from '../lib/content-admin.ts';
import { formatChangedAt } from '../lib/content-history.ts';
import { armedButton, el, setStatusLine } from './admin-ui.ts';

export async function initAdminConsultations(
  supabase: SupabaseClient,
  root: Document = document,
): Promise<void> {
  const panel = root.querySelector<HTMLElement>('[data-admin-consultations]');
  if (!panel) return;
  const list = panel.querySelector<HTMLElement>('[data-consultations-list]')!;
  const empty = panel.querySelector<HTMLElement>('[data-consultations-empty]')!;
  const status = panel.querySelector<HTMLElement>('[data-form-status]')!;
  let items: Consultation[] = [];
  /** Photos already loaded, by request id (blob: addresses). */
  const photos = new Map<number, string>();

  function showCount() {
    const n = items.filter((i) => !i.handled).length;
    root.querySelectorAll<HTMLElement>('[data-consultations-new]').forEach((badge) => {
      badge.textContent = n ? newLabel(n) : '';
      badge.hidden = !n;
    });
    const unread = items.some((i) => !i.seen && !i.handled);
    root.querySelectorAll<HTMLElement>('[data-consultations-unread]').forEach((dot) => {
      dot.hidden = !unread;
    });
  }

  async function loadPhoto(item: Consultation, box: HTMLElement) {
    let url = photos.get(item.id);
    if (!url) {
      const { data, error } = await supabase.rpc('admin_consultation_photo', { p_id: item.id });
      if (error || typeof data !== 'string') {
        box.replaceChildren(el('p', { text: 'Снимката не можа да се зареди.' }));
        return;
      }
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      photos.set(item.id, url);
    }
    box.replaceChildren(
      el(
        'a',
        { href: url, target: '_blank', rel: 'noopener' },
        el('img', { src: url, alt: `Снимка от ${displayPhone(item.phone)}` }),
        el('span', { class: 'visually-hidden', text: ' (отваря се в нов раздел)' }),
      ),
    );
  }

  function render() {
    list.replaceChildren(
      ...items.map((item) => {
        const phone = displayPhone(item.phone);
        const box = el(
          'div',
          { class: 'consultation-item__photo' },
          el('span', { class: 'spinner', 'aria-hidden': 'true' }),
        );
        void loadPhoto(item, box);
        const toggle = el('button', {
          class: `btn btn--sm ${item.handled ? 'btn--outline-ink' : 'btn--primary'}`,
          type: 'button',
          text: item.handled ? 'Върни като ново' : 'Отговорих',
        });
        toggle.addEventListener('click', () => void setHandled(item, toggle));
        return el(
          'li',
          {
            class: `consultation-item${item.handled ? ' is-handled' : ''}`,
            'data-consultation-id': item.id,
          },
          box,
          el(
            'div',
            { class: 'consultation-item__body' },
            el(
              'p',
              { class: 'consultation-item__meta' },
              el('span', {
                class: 'consultation-item__state',
                text: item.handled ? 'Отговорено' : 'Ново',
              }),
              el('time', { datetime: item.createdAt, text: formatChangedAt(item.createdAt) }),
            ),
            el(
              'p',
              { class: 'consultation-item__phone' },
              el('a', { href: `tel:${item.phone}`, text: phone }),
            ),
            item.procedure ? el('p', { text: `Процедура: ${item.procedure}` }) : null,
            item.message ? el('p', { class: 'consultation-item__text', text: item.message }) : null,
            el(
              'div',
              { class: 'panel__actions' },
              el('a', {
                class: 'btn btn--sm btn--pink',
                href: viberChat(item.phone),
                text: 'Пиши във Viber',
              }),
              toggle,
              armedButton('Изтрий', 'Сигурна ли си? Натисни пак', () => void remove(item)),
            ),
          ),
        );
      }),
    );
    empty.hidden = items.length > 0;
    showCount();
  }

  /** What is on screen counts as read. */
  async function markSeen() {
    const ids = items.filter((i) => !i.seen).map((i) => i.id);
    if (!ids.length) return;
    const { error } = await supabase.rpc('admin_mark_consultations_seen', { p_ids: ids });
    if (error) return;
    items = items.map((i) => (ids.includes(i.id) ? { ...i, seen: true } : i));
    showCount();
  }

  async function load() {
    const { data, error } = await supabase.rpc('admin_list_consultations');
    if (error) {
      setStatusLine(
        status,
        `Запитванията не можаха да се заредят. ${contentErrorMessage(error)}`,
        'error',
      );
      return;
    }
    items = parseConsultations(data);
    if (panel!.hidden) {
      showCount();
      return;
    }
    render();
    await markSeen();
  }

  async function setHandled(item: Consultation, button: HTMLButtonElement) {
    button.disabled = true;
    const { error } = await supabase.rpc('admin_set_consultation_handled', {
      p_id: item.id,
      p_handled: !item.handled,
    });
    if (error) {
      button.disabled = false;
      setStatusLine(status, contentErrorMessage(error), 'error');
      return;
    }
    setStatusLine(
      status,
      item.handled
        ? 'Запитването е върнато като ново.'
        : 'Запитването е отбелязано като отговорено.',
    );
    await load();
    panel!.focus({ preventScroll: true });
  }

  async function remove(item: Consultation) {
    const { error } = await supabase.rpc('admin_delete_consultation', { p_id: item.id });
    if (error) {
      setStatusLine(status, contentErrorMessage(error), 'error');
      return;
    }
    const url = photos.get(item.id);
    if (url) URL.revokeObjectURL(url);
    photos.delete(item.id);
    setStatusLine(status, 'Запитването и снимката са изтрити.');
    await load();
    panel!.focus({ preventScroll: true });
  }

  // Fresh every time the section is opened: new requests may have arrived meanwhile.
  new MutationObserver(() => {
    if (!panel.hidden) void load();
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  await load();
}
