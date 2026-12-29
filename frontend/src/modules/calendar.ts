/**
 * Month calendar of work days.
 *
 * The work days are highlighted, and pressing a day picks it (aria-pressed says which one is
 * picked); what happens with the picked day is up to the page.
 * - Home page: only the work days can be picked.
 * - Admin (`pickAll`): every day from today on can be picked.
 */
import { addMonths, longDate, monthGrid, monthTitle } from '../lib/studio-time.ts';

export interface CalendarOptions {
  /** Studio-local today, YYYY-MM-DD. */
  today: string;
  /** Work days, YYYY-MM-DD. */
  marked: Set<string>;
  /** Last month that can be shown (YYYY-MM). */
  lastMonth: string;
  /** Called when a day is pressed; the page decides whether to pick it (setPicked). */
  onPick: (date: string) => void;
  /** Admin: every day from today on can be pressed, not only the work days. */
  pickAll?: boolean;
  /** Work days with nothing free: shown quieter, but they can still be pressed. */
  full?: Set<string>;
  /** Called after every render with the visible month. */
  onRender?: (month: string) => void;
}

export interface Calendar {
  /** Replaces the work days (and the full ones) and re-renders the visible month. */
  setMarked(marked: Set<string>, full?: Set<string>): void;
  /** Highlights the picked day; null = none. */
  setPicked(date: string | null): void;
  readonly month: string;
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

function iconButton(label: string, path: string, attr: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'cal__nav';
  b.setAttribute('aria-label', label);
  b.setAttribute(attr, '');
  b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
  return b;
}

export function createCalendar(container: HTMLElement, opts: CalendarOptions): Calendar {
  let marked = opts.marked;
  let full = opts.full ?? new Set<string>();
  let picked: string | null = null;
  const todayMonth = opts.today.slice(0, 7);
  let month = todayMonth;

  const head = document.createElement('div');
  head.className = 'cal__head';
  const prev = iconButton('Предишен месец', 'M15 5l-7 7 7 7', 'data-cal-prev');
  const next = iconButton('Следващ месец', 'M9 5l7 7-7 7', 'data-cal-next');
  const title = document.createElement('p');
  title.className = 'cal__title';
  title.setAttribute('aria-live', 'polite');
  title.dataset.calTitle = '';
  head.append(prev, title, next);

  const dow = document.createElement('div');
  dow.className = 'cal__dow';
  dow.setAttribute('aria-hidden', 'true');
  dow.append(
    ...WEEKDAYS.map((d) => {
      const s = document.createElement('span');
      s.textContent = d;
      return s;
    }),
  );

  const grid = document.createElement('ul');
  grid.className = 'cal__days';
  grid.setAttribute('role', 'list');

  container.classList.add('cal');
  container.replaceChildren(head, dow, grid);

  function dayCell(date: string): HTMLLIElement {
    const li = document.createElement('li');
    const day = String(Number(date.slice(8)));
    const future = date >= opts.today;
    const work = future && marked.has(date);

    if (work || (opts.pickAll && future)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cal__day is-pickable';
      if (work) b.classList.add('is-work');
      const none = work && full.has(date);
      if (none) b.classList.add('is-full');
      if (date === opts.today) b.classList.add('is-today');
      b.dataset.date = date;
      b.textContent = day;
      const state = none ? ' – няма свободни часове' : work ? ' – работен ден' : '';
      b.setAttribute('aria-label', `${longDate(date)}${state}`);
      b.setAttribute('aria-pressed', String(date === picked));
      b.addEventListener('click', () => opts.onPick(date));
      li.append(b);
      return li;
    }

    const span = document.createElement('span');
    span.className = 'cal__day';
    span.textContent = day;
    if (date === opts.today) span.classList.add('is-today');
    li.setAttribute('aria-hidden', 'true');
    li.append(span);
    return li;
  }

  function render() {
    title.textContent = monthTitle(month);
    grid.setAttribute(
      'aria-label',
      `${opts.pickAll ? 'Дни' : 'Работни дни'} през ${monthTitle(month)}`,
    );
    prev.disabled = month <= todayMonth;
    next.disabled = month >= opts.lastMonth;
    grid.replaceChildren(
      ...monthGrid(month).map((date) => {
        if (date) return dayCell(date);
        const li = document.createElement('li');
        li.setAttribute('aria-hidden', 'true');
        return li;
      }),
    );
    opts.onRender?.(month);
  }

  prev.addEventListener('click', () => {
    month = addMonths(month, -1);
    render();
  });
  next.addEventListener('click', () => {
    month = addMonths(month, 1);
    render();
  });

  /** Re-renders and keeps the keyboard focus on the same day. */
  function refresh() {
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.date;
    render();
    if (focused) grid.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  }

  render();
  return {
    setMarked(m, f) {
      marked = m;
      full = f ?? new Set();
      refresh();
    },
    setPicked(date) {
      picked = date;
      refresh();
    },
    get month() {
      return month;
    },
  };
}
