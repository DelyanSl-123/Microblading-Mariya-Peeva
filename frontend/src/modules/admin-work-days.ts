/**
 * Admin page "Работни дни": Maria picks a day, chooses its hours next to the calendar and saves;
 * visitors then see the free hours on the home page.
 * Permissions and rules are enforced by public.admin_set_work_hours() in the database.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { MONTHS_AHEAD, usualWorkDays, workDaysLabel } from '../lib/work-days.ts';
import {
  appointmentErrorMessage,
  FIRST_HOUR,
  hourLabel,
  LAST_HOUR,
  parseWorkHours,
  WORK_HOURS,
  type DayHours,
} from '../lib/appointments.ts';
import { addMonths, longDate, monthTitle } from '../lib/studio-time.ts';
import { studioToday } from './format.ts';
import { createCalendar } from './calendar.ts';
import { confirmDialog } from './confirm-dialog.ts';
import { el, setStatusLine } from './admin-ui.ts';

export async function initAdminWorkDays(supabase: SupabaseClient, root: Document = document) {
  const panel = root.querySelector<HTMLElement>('[data-admin-work-days]');
  const box = panel?.querySelector<HTMLElement>('[data-admin-calendar]');
  if (!panel || !box) return;
  const find = <T extends HTMLElement>(sel: string) => panel.querySelector<T>(sel)!;
  const status = find('[data-form-status]');
  const count = find('[data-work-count]');
  const markMonth = find<HTMLButtonElement>('[data-mark-month]');
  const clearMonth = find<HTMLButtonElement>('[data-clear-month]');
  const hint = find('[data-day-hint]');
  const editor = find('[data-day-editor]');
  const dayTitle = find('[data-day-title]');
  const note = find('[data-day-note]');
  const hoursBox = find('[data-day-hours]');
  const all = find<HTMLButtonElement>('[data-day-all]');
  const save = find<HTMLButtonElement>('[data-day-save]');
  const remove = find<HTMLButtonElement>('[data-day-remove]');

  const today = studioToday();
  let days = new Map<string, DayHours>();
  let day: string | null = null;
  let chosen = new Set<number>();
  let busy = false;

  // Clearing a whole month asks for a second click instead of a blocking confirm() dialog.
  let armed = false;
  let timer: number | undefined;
  const clearLabel = clearMonth.textContent?.trim() ?? 'Затвори месеца';
  function disarm() {
    armed = false;
    window.clearTimeout(timer);
    clearMonth.textContent = clearLabel;
    clearMonth.classList.remove('is-armed');
  }

  const say = (text: string, kind: 'success' | 'error' | 'info' = 'success') =>
    setStatusLine(status, text, kind);
  const inMonth = (month: string) =>
    [...days.keys()].filter((d) => d.startsWith(month) && d >= today);
  const savedHours = () => (day ? (days.get(day)?.hours ?? []) : []);
  const isDirty = () => !!day && [...chosen].sort((a, b) => a - b).join() !== savedHours().join();

  function showCount(month: string) {
    const n = inMonth(month).length;
    const title = monthTitle(month);
    count.textContent = `${title.charAt(0).toUpperCase()}${title.slice(1)}: ${n ? workDaysLabel(n) : 'няма работни дни'}`;
    clearMonth.disabled = n === 0;
    disarm();
  }

  function showDay() {
    hint.hidden = !!day;
    editor.hidden = !day;
    if (!day) return;
    const saved = days.get(day);
    const booked = saved?.booked ?? [];
    dayTitle.textContent = `Работни часове за ${longDate(day)}`;
    note.textContent = !saved
      ? 'Избери часовете, в които приемаш, и натисни „Запази работните часове“.'
      : saved.hours.length
        ? 'Оцветените часове са отворени за записване.'
        : 'Денят е работен, но няма часове за онлайн записване. Избери ги и натисни „Запази работните часове“.';
    remove.hidden = !saved;
    // An hour outside today's range (from an older setting) stays visible while it is open.
    const shown = [...new Set([...WORK_HOURS, ...savedHours()])].sort((a, b) => a - b);
    const focused = (root.activeElement as HTMLElement | null)?.dataset?.hour;
    hoursBox.replaceChildren(
      ...shown.map((h) => {
        const taken = booked.includes(h);
        const b = el(
          'button',
          {
            type: 'button',
            class: `hour${taken ? ' is-booked' : ''}`,
            'data-hour': h,
            'aria-pressed': String(chosen.has(h)),
            disabled: taken,
          },
          hourLabel(h),
          taken ? el('span', { class: 'hour__note', text: 'запазен' }) : null,
        );
        b.addEventListener('click', () => {
          if (!chosen.delete(h)) chosen.add(h);
          showDay();
        });
        return b;
      }),
    );
    if (focused) hoursBox.querySelector<HTMLElement>(`[data-hour="${focused}"]`)?.focus();
    all.textContent = WORK_HOURS.every((h) => chosen.has(h))
      ? 'Размаркирай всички'
      : 'Маркирай всички';
  }

  function pick(date: string | null) {
    day = date;
    chosen = new Set(savedHours());
    calendar.setPicked(date);
    showDay();
  }

  async function load(): Promise<boolean> {
    const { data, error } = await supabase.rpc('admin_work_hours');
    if (error) {
      say(appointmentErrorMessage(error), 'error');
      return false;
    }
    days = parseWorkHours(data);
    calendar.setMarked(new Set(days.keys()));
    return true;
  }

  /** Saves the hours of these days (none = not work days any more) and reads them back. */
  async function store(dates: string[], hours: number[], done: string): Promise<boolean> {
    if (busy || !dates.length) return false;
    busy = true;
    panel!.setAttribute('aria-busy', 'true');
    save.disabled = remove.disabled = markMonth.disabled = true;
    const { error } = await supabase.rpc('admin_set_work_hours', { p_days: dates, p_hours: hours });
    if (error) say(appointmentErrorMessage(error), 'error');
    else say(done);
    // Also after an error: a new booking may be the reason for it.
    const draft = chosen;
    await load();
    if (day) {
      if (error) chosen = new Set([...draft, ...(days.get(day)?.booked ?? [])]);
      else chosen = new Set(savedHours());
      showDay();
    }
    panel!.removeAttribute('aria-busy');
    save.disabled = remove.disabled = markMonth.disabled = false;
    busy = false;
    return !error;
  }

  const leaveDraft = async () =>
    !isDirty() ||
    (await confirmDialog({
      title: 'Незапазени часове',
      text: [`Промените за ${longDate(day!)} не са запазени.`],
      confirm: 'Продължи без запазване',
      cancel: 'Остани на деня',
    }));

  const calendar = createCalendar(box, {
    today,
    marked: new Set(),
    lastMonth: addMonths(today.slice(0, 7), MONTHS_AHEAD),
    pickAll: true,
    onRender: showCount,
    onPick: async (date) => {
      if (busy || date === day || !(await leaveDraft())) return;
      pick(date);
      editor.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    },
  });

  all.addEventListener('click', () => {
    const clear = WORK_HOURS.every((h) => chosen.has(h));
    chosen = new Set(clear ? (days.get(day!)?.booked ?? []) : [...chosen, ...WORK_HOURS]);
    showDay();
  });
  save.addEventListener('click', () => {
    if (!day) return;
    if (!chosen.size) {
      say(
        days.has(day)
          ? 'Избери поне един час или натисни „Направи деня почивен“.'
          : 'Избери поне един час.',
        'error',
      );
      return;
    }
    const hours = [...chosen].sort((a, b) => a - b);
    void store([day], hours, `Запазено: ${longDate(day)} – ${hours.map(hourLabel).join(', ')}.`);
  });
  remove.addEventListener('click', async () => {
    const date = day;
    if (!date || busy) return;
    const sure = await confirmDialog({
      title: 'Почивен ден',
      text: [`${longDate(date)} вече няма да се вижда като работен ден.`],
      confirm: 'Да, направи го почивен',
      danger: true,
    });
    if (sure) await store([date], [], `${longDate(date)} – вече не е работен ден.`);
  });

  markMonth.addEventListener('click', async () => {
    const month = calendar.month;
    const dates = usualWorkDays(month, today).filter((d) => !days.has(d));
    if (!dates.length) {
      say(
        `Всички дни от понеделник до събота през ${monthTitle(month)} вече са отбелязани.`,
        'info',
      );
      return;
    }
    if (!(await leaveDraft())) return;
    await store(
      dates,
      [...WORK_HOURS],
      `Отбелязани ${workDaysLabel(dates.length)} през ${monthTitle(month)}, от ${hourLabel(FIRST_HOUR)} до ${hourLabel(LAST_HOUR)}.`,
    );
  });

  clearMonth.addEventListener('click', () => {
    const month = calendar.month;
    const dates = inMonth(month);
    if (!dates.length) return;
    if (!armed) {
      armed = true;
      clearMonth.textContent = `Махни ${workDaysLabel(dates.length)}?`;
      clearMonth.classList.add('is-armed');
      timer = window.setTimeout(disarm, 5000);
      return;
    }
    disarm();
    void store(dates, [], `Изчистени са работните дни през ${monthTitle(month)}.`);
  });

  // A client may have booked meanwhile: read the hours again whenever the section is opened.
  new MutationObserver(async () => {
    if (panel.hidden || busy || isDirty()) return;
    if (await load()) pick(day);
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });

  showDay();
  await load();
}
