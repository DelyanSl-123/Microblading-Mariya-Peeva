/**
 * Admin page "Работни дни": Maria switches days on and off; visitors see them on the home page.
 * Permissions are enforced by public.admin_set_work_days() in the database.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MONTHS_AHEAD,
  usualWorkDays,
  workDaysErrorMessage,
  workDaysLabel,
} from '../lib/work-days.ts';
import { addMonths, longDate, monthTitle } from '../lib/studio-time.ts';
import { studioToday } from './format.ts';
import { createCalendar } from './calendar.ts';

export async function initAdminWorkDays(supabase: SupabaseClient, root: Document = document) {
  const panel = root.querySelector<HTMLElement>('[data-admin-work-days]');
  const box = panel?.querySelector<HTMLElement>('[data-admin-calendar]');
  if (!panel || !box) return;
  const status = panel.querySelector<HTMLElement>('[data-form-status]')!;
  const count = panel.querySelector<HTMLElement>('[data-work-count]')!;
  const markMonth = panel.querySelector<HTMLButtonElement>('[data-mark-month]')!;
  const clearMonth = panel.querySelector<HTMLButtonElement>('[data-clear-month]')!;
  panel.hidden = false;

  const today = studioToday();
  let marked = new Set<string>();
  let busy = false;

  // Clearing a whole month asks for a second click instead of a blocking confirm() dialog.
  let armed = false;
  let timer: number | undefined;
  const clearLabel = clearMonth.textContent?.trim() ?? 'Изчисти месеца';
  function disarm() {
    armed = false;
    window.clearTimeout(timer);
    clearMonth.textContent = clearLabel;
    clearMonth.classList.remove('is-armed');
  }

  const say = (text: string, kind: 'success' | 'error' | 'info' = 'success') => {
    status.dataset.kind = kind;
    status.textContent = text;
  };

  const inMonth = (month: string) => [...marked].filter((d) => d.startsWith(month) && d >= today);

  function showCount(month: string) {
    const n = inMonth(month).length;
    const title = monthTitle(month);
    count.textContent = `${title.charAt(0).toUpperCase()}${title.slice(1)}: ${n ? workDaysLabel(n) : 'няма работни дни'}`;
    clearMonth.disabled = n === 0;
    disarm();
  }

  /** Saves a change; the calendar shows it at once and goes back if the database says no. */
  async function save(days: string[], working: boolean, done: string) {
    if (busy || !days.length) return;
    busy = true;
    const before = new Set(marked);
    const after = new Set(marked);
    for (const d of days) working ? after.add(d) : after.delete(d);
    marked = after;
    calendar.setMarked(marked);
    panel!.setAttribute('aria-busy', 'true');
    const { error } = await supabase.rpc('admin_set_work_days', {
      p_days: days,
      p_working: working,
    });
    panel!.removeAttribute('aria-busy');
    busy = false;
    if (error) {
      marked = before;
      calendar.setMarked(marked);
      say(workDaysErrorMessage(error), 'error');
      return;
    }
    say(done);
  }

  const calendar = createCalendar(box, {
    today,
    marked,
    lastMonth: addMonths(today.slice(0, 7), MONTHS_AHEAD),
    onRender: showCount,
    onToggle: (date, working) =>
      void save(
        [date],
        working,
        `${longDate(date)} – ${working ? 'отбелязан като работен ден' : 'вече не е работен ден'}.`,
      ),
  });

  markMonth.addEventListener('click', () => {
    const month = calendar.month;
    const days = usualWorkDays(month, today).filter((d) => !marked.has(d));
    if (!days.length) {
      say(
        `Всички дни от понеделник до събота през ${monthTitle(month)} вече са отбелязани.`,
        'info',
      );
      return;
    }
    void save(days, true, `Отбелязани ${workDaysLabel(days.length)} през ${monthTitle(month)}.`);
  });

  clearMonth.addEventListener('click', () => {
    const month = calendar.month;
    const days = inMonth(month);
    if (!days.length) return;
    if (!armed) {
      armed = true;
      clearMonth.textContent = `Махни ${workDaysLabel(days.length)}?`;
      clearMonth.classList.add('is-armed');
      timer = window.setTimeout(disarm, 5000);
      return;
    }
    disarm();
    void save(days, false, `Изчистени са работните дни през ${monthTitle(month)}.`);
  });

  const { data, error } = await supabase.rpc('list_work_days');
  if (error) {
    say(workDaysErrorMessage(error), 'error');
    return;
  }
  marked = new Set((data as string[] | null) ?? []);
  calendar.setMarked(marked);
}
