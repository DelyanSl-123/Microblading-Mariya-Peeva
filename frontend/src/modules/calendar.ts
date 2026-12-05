/**
 * Month calendar of work days.
 *
 * - View mode (home page): work days are highlighted; nothing is clickable – booking is by phone.
 * - Toggle mode (admin, `onToggle` given): every day from today on is a button whose
 *   aria-pressed state says whether it is a work day.
 */
import { addMonths, longDate, monthGrid, monthTitle } from '../lib/studio-time.ts';

export interface CalendarOptions {
  /** Studio-local today, YYYY-MM-DD. */
  today: string;
  /** Work days, YYYY-MM-DD. */
  marked: Set<string>;
  /** Last month that can be shown (YYYY-MM). */
  lastMonth: string;
  /** Admin: called when a day is switched on (true) or off (false). */
  onToggle?: (date: string, working: boolean) => void;
  /** Called after every render with the visible month. */
  onRender?: (month: string) => void;
}

export interface Calendar {
  /** Replaces the work days and re-renders the visible month. */
  setMarked(marked: Set<string>): void;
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
  const toggle = opts.onToggle;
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
  if (toggle) container.classList.add('cal--edit');
  container.replaceChildren(head, dow, grid);

  function dayCell(date: string): HTMLLIElement {
    const li = document.createElement('li');
    const day = String(Number(date.slice(8)));
    const future = date >= opts.today;
    const work = future && marked.has(date);

    if (toggle && future) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cal__day is-editable';
      if (work) b.classList.add('is-work');
      if (date === opts.today) b.classList.add('is-today');
      b.dataset.date = date;
      b.textContent = day;
      b.setAttribute('aria-label', longDate(date));
      b.setAttribute('aria-pressed', String(work));
      b.addEventListener('click', () => toggle(date, !marked.has(date)));
      li.append(b);
      return li;
    }

    const span = document.createElement('span');
    span.className = 'cal__day';
    span.textContent = day;
    if (date === opts.today) span.classList.add('is-today');
    if (work) {
      // Read out as "четвъртък, 3 декември – работен ден"; other days are skipped by screen readers.
      span.classList.add('is-work');
      span.dataset.date = date;
      const num = document.createElement('span');
      num.setAttribute('aria-hidden', 'true');
      num.textContent = day;
      const sr = document.createElement('span');
      sr.className = 'visually-hidden';
      sr.textContent = `${longDate(date)} – работен ден`;
      span.replaceChildren(num, sr);
    } else li.setAttribute('aria-hidden', 'true');
    li.append(span);
    return li;
  }

  function render() {
    title.textContent = monthTitle(month);
    grid.setAttribute('aria-label', `${toggle ? 'Дни' : 'Работни дни'} през ${monthTitle(month)}`);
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

  render();
  return {
    setMarked(m) {
      marked = m;
      // Keep keyboard focus on the same day after re-rendering.
      const focused = (document.activeElement as HTMLElement | null)?.dataset?.date;
      render();
      if (focused) grid.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
    },
    get month() {
      return month;
    },
  };
}
