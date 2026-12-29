/**
 * Arrange mode on the home page (Delyan, 2026-12-05): for the signed-in admin only, a button
 * "Подреди" in the header turns the page into an editor where
 *   - the parts of the first section (slogan, buttons, the award and the years) and
 *   - the sections of the page
 * are moved by drag and drop (mouse or finger), or with the arrow keys on their grip.
 * The parts move among their own group only (blocks among blocks, the award and the years
 * within their row, sections among sections), so the designed, responsive layout stays intact
 * on every screen. "Запази" stores the order (admin_save_layout); "Отказ" puts everything back.
 * Loaded only for the admin (modules/admin-link.ts), so visitors never download it.
 */
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { AUTH_STORAGE_KEY } from '../lib/auth-storage.ts';
import { usableToken } from '../lib/admin-session.ts';
import { sectionLabel, type SectionKey } from '../lib/site-content.ts';
import { dragToSort } from './drag-sort.ts';
import { announceContentSaved } from './reload-on-return.ts';

interface Group {
  name: string;
  /** Items of the group in their current DOM order. */
  items: () => HTMLElement[];
  key: (el: HTMLElement) => string;
  label: (key: string) => string;
  axis: 'x' | 'y';
}

const BLOCK_LABELS: Record<string, string> = {
  slogan: 'Слоган',
  actions: 'Бутони',
  facts: 'Отличие и години',
  award: 'Отличие',
  years: 'Години опит',
};

const MOVE_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
  '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/></svg>';

export interface Layout {
  sections: string[];
  blocks: string[];
  facts: string[];
}

/** The order the page shows now. */
export function readLayout(root: Document = document): Layout {
  const keys = (sel: string, attr: string) =>
    [...root.querySelectorAll<HTMLElement>(sel)].map((el) => el.getAttribute(attr) ?? '');
  return {
    sections: keys('main [data-section]', 'data-section'),
    blocks: keys('.hero [data-block]', 'data-block'),
    facts: keys('.hero [data-fact]', 'data-fact'),
  };
}

/** Puts the page back in the given order (used by "Отказ"). */
export function applyLayout(layout: Layout, root: Document = document): void {
  const put = (sel: string, attr: string, order: string[]) => {
    const els = [...root.querySelectorAll<HTMLElement>(sel)];
    const first = els[0];
    if (!first) return;
    const parent = first.parentElement!;
    const anchor = first.previousSibling;
    const sorted = order.flatMap((k) => els.filter((el) => el.getAttribute(attr) === k));
    if (anchor) anchor.after(...sorted);
    else parent.prepend(...sorted);
  };
  put('main [data-section]', 'data-section', layout.sections);
  put('.hero [data-block]', 'data-block', layout.blocks);
  put('.hero [data-fact]', 'data-fact', layout.facts);
}

export function initArrangeMode(
  config: SupabaseConfig,
  root: Document = document,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): void {
  const actions = root.querySelector<HTMLElement>('.site-header__actions');
  if (!actions || !root.querySelector('main [data-section]')) return;

  const makeToggle = (extra: string) => {
    const b = root.createElement('button');
    b.type = 'button';
    b.className = `arrange-toggle ${extra}`;
    b.dataset.arrangeToggle = '';
    b.setAttribute('aria-pressed', 'false');
    b.title = 'Подреди блоковете на страницата';
    b.innerHTML = `${MOVE_ICON}<span class="arrange-toggle__text">Подреди</span>`;
    return b;
  };
  // In the header on wider screens; on phones in the menu, where the header has no room left.
  const toggle = makeToggle('arrange-toggle--header');
  const menuToggle = makeToggle('arrange-toggle--menu');
  const adminLink = actions.querySelector('[data-admin-link]');
  if (adminLink) adminLink.after(toggle);
  else actions.prepend(toggle);
  root.querySelector('.site-nav')?.append(menuToggle);
  const toggles = [toggle, menuToggle];

  const html = root.documentElement;
  let saved = readLayout(root);
  let bar: HTMLElement | null = null;
  let status: HTMLElement | null = null;
  let busy = false;

  const groups: Group[] = [
    {
      name: 'blocks',
      items: () => [...root.querySelectorAll<HTMLElement>('.hero [data-block]')],
      key: (el) => el.dataset.block ?? '',
      label: (k) => BLOCK_LABELS[k] ?? k,
      axis: 'y',
    },
    {
      name: 'facts',
      items: () => [...root.querySelectorAll<HTMLElement>('.hero [data-fact]')],
      key: (el) => el.dataset.fact ?? '',
      label: (k) => BLOCK_LABELS[k] ?? k,
      axis: 'x',
    },
    {
      name: 'sections',
      items: () => [...root.querySelectorAll<HTMLElement>('main [data-section]')],
      key: (el) => el.dataset.section ?? '',
      label: (k) => sectionLabel(k as SectionKey),
      axis: 'y',
    },
  ];

  const isDirty = () => JSON.stringify(readLayout(root)) !== JSON.stringify(saved);
  const say = (text: string, kind: 'info' | 'success' | 'error' = 'info') => {
    if (!status) return;
    status.dataset.kind = kind;
    status.textContent = text;
  };
  const refresh = () => {
    const dirty = isDirty();
    bar?.classList.toggle('is-dirty', dirty);
    bar
      ?.querySelector<HTMLButtonElement>('[data-arrange-save]')
      ?.toggleAttribute('disabled', !dirty || busy);
  };

  const addHandles = () => {
    for (const g of groups) {
      for (const item of g.items()) {
        const key = g.key(item);
        const label = g.label(key);
        item.dataset.arrangeItem = g.name;
        const handle = root.createElement('button');
        handle.type = 'button';
        handle.className = `arrange-handle arrange-handle--${g.name}`;
        handle.dataset.arrangeHandle = key;
        handle.setAttribute('aria-label', `Премести: ${label}`);
        handle.setAttribute('aria-describedby', 'arrange-help');
        handle.innerHTML = `${MOVE_ICON}<span>${label}</span>`;
        handle.addEventListener('keydown', (e) => {
          const back = g.axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
          const fwd = g.axis === 'x' ? 'ArrowRight' : 'ArrowDown';
          if (e.key !== back && e.key !== fwd && e.key !== 'ArrowUp' && e.key !== 'ArrowDown')
            return;
          e.preventDefault();
          const list = g.items();
          const i = list.indexOf(item);
          const dir = e.key === back || e.key === 'ArrowUp' ? -1 : 1;
          const other = list[i + dir];
          if (!other) return;
          if (dir < 0) other.before(item);
          else other.after(item);
          handle.focus();
          handle.scrollIntoView({ block: 'nearest' });
          moved(label, g.items().indexOf(item), list.length);
        });
        dragToSort({
          handle,
          item,
          siblings: g.items,
          axis: g.axis,
          wholeItem: true,
          onDrop: (from, to) => {
            if (from !== to) moved(label, to, g.items().length);
          },
        });
        item.prepend(handle);
      }
    }
  };
  const moved = (label: string, index: number, count: number) => {
    say(`${label} – място ${index + 1} от ${count}.`);
    refresh();
  };

  const removeHandles = () => {
    root.querySelectorAll('[data-arrange-handle]').forEach((h) => h.remove());
    root.querySelectorAll<HTMLElement>('[data-arrange-item]').forEach((el) => {
      delete el.dataset.arrangeItem;
    });
  };

  // Links and buttons of the page do nothing while arranging (only the grips work).
  const blockClicks = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-arrange-handle], [data-arrange-bar], .site-header')) return;
    if (t.closest('main a, main button, main summary')) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const warn = (e: BeforeUnloadEvent) => {
    if (isDirty()) e.preventDefault();
  };

  const open = () => {
    saved = readLayout(root);
    html.classList.add('is-arranging');
    toggles.forEach((t) => t.setAttribute('aria-pressed', 'true'));
    // Close the phone menu, so the page is free to arrange.
    const menu = root.querySelector<HTMLButtonElement>('[data-menu-toggle][aria-expanded="true"]');
    menu?.click();
    addHandles();
    bar = root.createElement('div');
    bar.className = 'arrange-bar';
    bar.dataset.arrangeBar = '';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Режим „Подреди“');
    bar.innerHTML =
      `<p class="arrange-bar__help" id="arrange-help">Хвани блок и го премести (на телефон – за етикета му) или ползвай стрелките. ` +
      `Слоганът, бутоните и отличията се местят в първата секция, а секциите – по страницата.</p>` +
      `<p class="arrange-bar__status" role="status" aria-live="polite" data-arrange-status></p>` +
      `<div class="arrange-bar__actions">` +
      `<button type="button" class="btn btn--outline-ink btn--sm" data-arrange-cancel>Отказ</button>` +
      `<button type="button" class="btn btn--primary btn--sm" data-arrange-save disabled>Запази</button>` +
      `</div>`;
    root.body.append(bar);
    status = bar.querySelector('[data-arrange-status]');
    bar.querySelector('[data-arrange-cancel]')!.addEventListener('click', () => close(true));
    bar.querySelector('[data-arrange-save]')!.addEventListener('click', () => void save());
    root.addEventListener('click', blockClicks, true);
    window.addEventListener('beforeunload', warn);
    root.querySelector<HTMLElement>('[data-arrange-handle]')?.focus({ preventScroll: true });
  };

  const close = (restore: boolean) => {
    if (restore) applyLayout(saved, root);
    removeHandles();
    bar?.remove();
    bar = null;
    status = null;
    html.classList.remove('is-arranging');
    toggles.forEach((t) => t.setAttribute('aria-pressed', 'false'));
    root.removeEventListener('click', blockClicks, true);
    window.removeEventListener('beforeunload', warn);
    (toggle.offsetParent ? toggle : root.querySelector<HTMLElement>('[data-menu-toggle]'))?.focus();
  };

  const save = async () => {
    if (busy || !isDirty()) return;
    busy = true;
    refresh();
    say('Записване…');
    const layout = readLayout(root);
    const token = await usableToken(config, AUTH_STORAGE_KEY, fetchImpl);
    if (!token) {
      busy = false;
      refresh();
      say('Сесията е изтекла. Влез отново от „Админ“ и опитай пак.', 'error');
      return;
    }
    let ok = false;
    let message = '';
    try {
      const res = await fetchImpl(`${config.url}/rest/v1/rpc/admin_save_layout`, {
        method: 'POST',
        headers: {
          apikey: config.key,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_sections: layout.sections,
          p_blocks: layout.blocks,
          p_facts: layout.facts,
        }),
      });
      ok = res.ok;
      if (ok) announceContentSaved();
      else message = ((await res.json().catch(() => ({}))) as { message?: string }).message ?? '';
    } catch {
      message = 'network';
    }
    busy = false;
    if (!ok) {
      refresh();
      say(
        message === 'network'
          ? 'Няма връзка със сървъра. Провери интернета и опитай отново.'
          : message === 'admin_only'
            ? 'Нямаш права за това действие.'
            : 'Подредбата не можа да се запази. Опитай отново.',
        'error',
      );
      return;
    }
    saved = layout;
    close(false);
    announceSaved();
  };

  // A short confirmation after the bar is gone.
  const announceSaved = () => {
    const note = root.createElement('p');
    note.className = 'arrange-saved';
    note.setAttribute('role', 'status');
    note.textContent = 'Подредбата е запазена.';
    root.body.append(note);
    window.setTimeout(() => note.remove(), 4000);
  };

  for (const t of toggles)
    t.addEventListener('click', () => {
      if (html.classList.contains('is-arranging')) close(true);
      else open();
    });
}
