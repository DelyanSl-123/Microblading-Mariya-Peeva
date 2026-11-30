/**
 * Month calendar of bookable days. Days with free slots are buttons (keyboard + screen reader
 * friendly); all other days are plain, inert numbers.
 */
import { addMonths, freeSlotsLabel, longDate, monthGrid, monthTitle } from '../lib/studio-time.ts';

export interface CalendarOptions {
  /** Studio-local today, YYYY-MM-DD. */
  today: string;
  /** Number of free slots per date. */
  counts: Map<string, number>;
  /** Last month the visitor may page to (YYYY-MM). */
  lastMonth: string;
  onSelect: (date: string) => void;
}

export interface Calendar {
  /** Replaces the availability and re-renders the visible month. */
  setCounts(counts: Map<string, number>): void;
  /** Marks a date as selected and shows its month. */
  select(date: string | null): void;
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
  let counts = opts.counts;
  let selected: string | null = null;
  const todayMonth = opts.today.slice(0, 7);
  const firstFree = [...counts.keys()].filter((d) => d >= opts.today).sort()[0];
  let month = firstFree ? firstFree.slice(0, 7) : todayMonth;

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

  function render() {
    title.textContent = monthTitle(month);
    grid.setAttribute('aria-label', `Дни със свободни часове през ${monthTitle(month)}`);
    prev.disabled = month <= todayMonth;
    next.disabled = month >= opts.lastMonth;
    let anyFree = false;
    grid.replaceChildren(
      ...monthGrid(month).map((date) => {
        const li = document.createElement('li');
        if (!date) {
          li.setAttribute('aria-hidden', 'true');
          return li;
        }
        const day = String(Number(date.slice(8)));
        const free = date >= opts.today ? (counts.get(date) ?? 0) : 0;
        if (!free) {
          const span = document.createElement('span');
          span.className = 'cal__day';
          span.textContent = day;
          if (date === opts.today) span.classList.add('is-today');
          li.setAttribute('aria-hidden', 'true');
          li.append(span);
          return li;
        }
        anyFree = true;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cal__day is-free';
        if (date === opts.today) b.classList.add('is-today');
        b.dataset.date = date;
        b.textContent = day;
        b.setAttribute('aria-label', `${longDate(date)} – ${freeSlotsLabel(free)}`);
        b.setAttribute('aria-pressed', String(date === selected));
        b.addEventListener('click', () => {
          selected = date;
          grid
            .querySelectorAll('button[aria-pressed]')
            .forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          opts.onSelect(date);
        });
        li.append(b);
        return li;
      }),
    );
    container.dataset.empty = String(!anyFree);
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
    setCounts(c) {
      counts = c;
      render();
    },
    select(date) {
      selected = date;
      if (date) month = date.slice(0, 7);
      render();
    },
    get month() {
      return month;
    },
  };
}
