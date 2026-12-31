/**
 * Home page "Кога работя": the visitor picks a work day, sees all its hours (the ones that are
 * not free are crossed out and cannot be pressed), picks a free one and asks for it with
 * a name, a phone and an e-mail (modules/booking-form.ts). Read and sent with a plain fetch (no
 * Supabase SDK on the home page). Without Supabase (e.g. a preview build) only the call button
 * is shown.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import {
  BOOKED_MESSAGE,
  fetchOpenHours,
  hourLabel,
  WORK_HOURS,
  type OpenHours,
} from '../lib/appointments.ts';
import { MONTHS_AHEAD, workDaysLabel } from '../lib/work-days.ts';
import { addMonths, longDate, monthTitle } from '../lib/studio-time.ts';
import { studioToday } from './format.ts';
import { createCalendar } from './calendar.ts';
import { initBookingForm } from './booking-form.ts';

export async function initWorkCalendar(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const box = root.querySelector<HTMLElement>('[data-work-calendar]');
  const status = root.querySelector<HTMLElement>('[data-work-status]');
  const legend = root.querySelector<HTMLElement>('[data-work-legend]');
  const picker = root.querySelector<HTMLElement>('[data-hour-picker]');
  if (!box || !status || !picker) return;

  if (!config) {
    box.hidden = true;
    if (legend) legend.hidden = true;
    status.textContent = 'Обади се, за да разбереш кои дни са свободни.';
    return;
  }

  const title = picker.querySelector<HTMLElement>('[data-hours-title]')!;
  const list = picker.querySelector<HTMLElement>('[data-hours]')!;
  const legendHours = picker.querySelector<HTMLElement>('[data-hours-legend]')!;
  const none = picker.querySelector<HTMLElement>('[data-hours-none]')!;
  const book = picker.querySelector<HTMLButtonElement>('[data-book]')!;

  const today = studioToday();
  let days: OpenHours = new Map();
  let failed = false;
  let day: string | null = null;
  let hour: number | null = null;
  /** Shown instead of the month summary after a request was sent. */
  let sent = '';

  const summary = (month: string) => {
    if (failed) return;
    const inMonth = [...days.keys()].filter((d) => d.startsWith(month) && d >= today).length;
    delete status.dataset.kind;
    status.textContent =
      sent ||
      (!days.size
        ? 'Все още няма отбелязани работни дни. Обади се – ще намерим удобен ден.'
        : inMonth
          ? `През ${monthTitle(month)}: ${workDaysLabel(inMonth)}.`
          : `През ${monthTitle(month)} няма отбелязани работни дни.`);
  };

  function showHours() {
    picker!.hidden = !day;
    book.hidden = hour === null;
    if (!day) return;
    title.textContent = `Часове за ${longDate(day)}`;
    const free = days.get(day) ?? [];
    none.hidden = free.length > 0;
    legendHours.hidden = !free.length || WORK_HOURS.every((h) => free.includes(h));
    const focused = Number((root.activeElement as HTMLElement | null)?.dataset?.hour ?? NaN);
    list.replaceChildren(
      ...WORK_HOURS.map((h) => {
        const b = root.createElement('button');
        b.type = 'button';
        b.className = 'hour';
        b.dataset.hour = String(h);
        b.textContent = hourLabel(h);
        b.disabled = !free.includes(h);
        b.setAttribute('aria-pressed', String(h === hour));
        b.addEventListener('click', () => {
          hour = h;
          showHours();
        });
        return b;
      }),
    );
    if (focused) list.querySelector<HTMLElement>(`[data-hour="${focused}"]`)?.focus();
  }

  const calendar = createCalendar(box, {
    today,
    marked: new Set(),
    lastMonth: addMonths(today.slice(0, 7), MONTHS_AHEAD),
    onRender: summary,
    onPick: (date) => {
      day = date;
      hour = null;
      sent = '';
      calendar.setPicked(date);
      showHours();
      // On a phone the hours are under the calendar: bring them on screen.
      picker.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    },
  });

  async function load() {
    try {
      days = await fetchOpenHours(config!, fetchImpl);
      failed = false;
    } catch (err) {
      failed = true;
      status!.dataset.kind = 'error';
      status!.textContent = `${(err as Error).message} Можеш да се обадиш директно.`;
      return;
    }
    if (day && !days.has(day)) day = null;
    if (!day || !days.get(day)!.includes(hour ?? -1)) hour = null;
    calendar.setMarked(
      new Set(days.keys()),
      new Set([...days].filter(([, h]) => !h.length).map(([d]) => d)),
    );
    calendar.setPicked(day);
    showHours();
  }

  const form = initBookingForm(root, config, fetchImpl, {
    onSent: (request) => {
      sent = `Часът за ${longDate(request.day)}, ${hourLabel(request.hour)} ч. е запазен. ${BOOKED_MESSAGE}`;
      day = null;
      hour = null;
      void load();
      status.tabIndex = -1;
      status.focus({ preventScroll: true });
    },
    onTaken: () => void load(),
  });
  book.addEventListener('click', () => {
    if (day && hour !== null) form?.open(day, hour);
  });

  await load();
}
