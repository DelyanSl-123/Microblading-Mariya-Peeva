/**
 * Home page "Кога работя": a read-only calendar of the days Maria works. Booking is by phone
 * only, so nothing in it is clickable. The days are read with a plain fetch (no Supabase SDK on
 * the home page). Without Supabase (e.g. a preview build) only the call button is shown.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { fetchWorkDays, MONTHS_AHEAD, workDaysLabel } from '../lib/work-days.ts';
import { addMonths, monthTitle } from '../lib/studio-time.ts';
import { studioToday } from './format.ts';
import { createCalendar } from './calendar.ts';

export async function initWorkCalendar(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const box = root.querySelector<HTMLElement>('[data-work-calendar]');
  const status = root.querySelector<HTMLElement>('[data-work-status]');
  const legend = root.querySelector<HTMLElement>('[data-work-legend]');
  if (!box || !status) return;

  if (!config) {
    box.hidden = true;
    if (legend) legend.hidden = true;
    status.textContent = 'Обади се, за да разбереш кои дни са свободни.';
    return;
  }

  const today = studioToday();
  const lastMonth = addMonths(today.slice(0, 7), MONTHS_AHEAD);
  let days: string[] = [];
  let failed = false;

  const summary = (month: string) => {
    if (failed) return;
    const inMonth = days.filter((d) => d.startsWith(month) && d >= today).length;
    delete status.dataset.kind;
    status.textContent = !days.length
      ? 'Все още няма отбелязани работни дни. Обади се – ще намерим удобен ден.'
      : inMonth
        ? `През ${monthTitle(month)}: ${workDaysLabel(inMonth)}.`
        : `През ${monthTitle(month)} няма отбелязани работни дни.`;
  };

  const calendar = createCalendar(box, {
    today,
    marked: new Set(),
    lastMonth,
    onRender: summary,
  });

  try {
    days = await fetchWorkDays(config, fetchImpl);
    calendar.setMarked(new Set(days));
  } catch (err) {
    failed = true;
    status.dataset.kind = 'error';
    status.textContent = `${(err as Error).message} Можеш да се обадиш директно.`;
  }
}
