/**
 * Admin page "История на промените": every change to the site content with who made it and
 * when; opening one shows what it changed and can put that part of the site back as it was
 * before it. The database records the history and checks the permissions
 * (supabase/migrations/*_content_history.sql); this module only shows it.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  HISTORY_PAGE,
  HISTORY_SECTIONS,
  describeChanges,
  formatChangedAt,
  historyAuthor,
  historySectionLabel,
  isHistorySection,
  parseHistoryEntry,
  parseHistoryList,
  type HistoryItem,
} from '../lib/content-history.ts';
import { contentErrorMessage } from '../lib/content-admin.ts';
import { announceContentSaved } from './reload-on-return.ts';
import { armedButton, el } from './admin-ui.ts';

/** Survives the reload after a restore, so the page can say what was put back. */
const RESTORED_KEY = 'mp-history-restored';

export function initAdminHistory(supabase: SupabaseClient, root: Document = document): void {
  const panel = root.querySelector<HTMLElement>('[data-admin-history]');
  if (!panel) return;
  const list = panel.querySelector<HTMLOListElement>('[data-history-list]')!;
  const status = panel.querySelector<HTMLElement>('[data-form-status]')!;
  const empty = panel.querySelector<HTMLElement>('[data-history-empty]')!;
  const more = panel.querySelector<HTMLButtonElement>('[data-history-more]')!;
  const filter = panel.querySelector<HTMLSelectElement>('[data-history-filter]')!;

  for (const s of HISTORY_SECTIONS) filter.append(el('option', { value: s.key, text: s.label }));

  const say = (text: string, kind: 'success' | 'error' | 'info' = 'success') => {
    status.dataset.kind = kind;
    status.textContent = text;
  };

  const restored = sessionStorage.getItem(RESTORED_KEY);
  if (restored) {
    sessionStorage.removeItem(RESTORED_KEY);
    say(
      `Раздел „${restored}“ е върнат както беше преди промяната. Връщането също е записано тук, така че може да се отмени.`,
    );
  }

  let loading = false;
  let oldest: number | null = null;

  async function load(reset: boolean) {
    if (loading) return;
    loading = true;
    panel!.setAttribute('aria-busy', 'true');
    more.disabled = true;
    const section = isHistorySection(filter.value) ? filter.value : null;
    const { data, error } = await supabase.rpc('admin_list_history', {
      p_section: section,
      p_before: reset ? null : oldest,
      p_limit: HISTORY_PAGE,
    });
    loading = false;
    panel!.removeAttribute('aria-busy');
    more.disabled = false;
    if (error) {
      say(`Историята не можа да се зареди. ${contentErrorMessage(error)}`, 'error');
      return;
    }
    const items = parseHistoryList(data);
    if (reset) list.replaceChildren();
    list.append(...items.map(renderItem));
    oldest = items.at(-1)?.id ?? oldest;
    empty.hidden = list.childElementCount > 0;
    more.hidden = items.length < HISTORY_PAGE;
  }

  function renderItem(item: HistoryItem): HTMLLIElement {
    const bodyId = `history-${item.id}`;
    const body = el('div', { class: 'history-item__body', id: bodyId, hidden: true });
    const toggle = el('button', {
      class: 'btn btn--outline-ink btn--sm',
      type: 'button',
      'aria-expanded': 'false',
      'aria-controls': bodyId,
      text: 'Какво е променено',
    });
    let loaded = false;
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
      if (open && !loaded) {
        loaded = true;
        void showChanges(item, body);
      }
    });
    const label = historySectionLabel(item.section);
    return el(
      'li',
      { class: 'history-item', 'data-history-id': item.id, 'data-section': item.section },
      el(
        'div',
        { class: 'history-item__head' },
        el(
          'p',
          { class: 'history-item__meta' },
          el('span', { class: 'history-item__section', text: label }),
          el('time', { datetime: item.changedAt, text: formatChangedAt(item.changedAt) }),
          el('span', { class: 'history-item__by', text: `от ${historyAuthor(item.by)}` }),
        ),
        toggle,
      ),
      body,
    );
  }

  async function showChanges(item: HistoryItem, body: HTMLElement) {
    body.replaceChildren(el('p', { class: 'history-item__loading', text: 'Зареждам…' }));
    const { data, error } = await supabase.rpc('admin_history_entry', { p_id: item.id });
    const entry = error ? null : parseHistoryEntry(data);
    if (!entry) {
      body.replaceChildren(
        el('p', {
          class: 'form-status',
          'data-kind': 'error',
          role: 'alert',
          text: contentErrorMessage(error ?? undefined),
        }),
      );
      return;
    }
    const restore = armedButton(
      'Върни както беше преди тази промяна',
      'Сигурна ли си? Натисни пак',
      () => void restoreTo(item, restore),
      'btn btn--primary btn--sm',
    );
    body.replaceChildren(
      el(
        'ul',
        { class: 'history-item__changes' },
        ...describeChanges(entry).map((line) => el('li', { text: line })),
      ),
      el(
        'p',
        { class: 'history-item__hint' },
        `Връщането прави раздел „${historySectionLabel(item.section)}“ точно какъвто беше преди тази промяна. Всички по-късни промени в този раздел също се връщат назад.`,
      ),
      restore,
    );
  }

  async function restoreTo(item: HistoryItem, button: HTMLButtonElement) {
    button.disabled = true;
    say('Връщам…', 'info');
    const { error } = await supabase.rpc('admin_restore_history', { p_id: item.id });
    if (error) {
      button.disabled = false;
      say(`Не можа да се върне. ${contentErrorMessage(error)}`, 'error');
      return;
    }
    announceContentSaved();
    // The editors in the other sections hold the old content: reload them all.
    sessionStorage.setItem(RESTORED_KEY, historySectionLabel(item.section));
    window.location.reload();
  }

  filter.addEventListener('change', () => void load(true));
  more.addEventListener('click', () => void load(false));
  // Fresh every time the section is opened: changes may have been saved in the meantime.
  new MutationObserver(() => {
    if (!panel.hidden) void load(true);
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  if (!panel.hidden) void load(true);
}
