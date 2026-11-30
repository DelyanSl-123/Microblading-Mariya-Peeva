/**
 * Account page admin panel "График и заявки": the admin opens/removes slots and
 * confirms/cancels bookings. (The client's panels are in account-care.ts.)
 * Permissions are enforced by the database functions; the UI only mirrors them.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bookingErrorMessage, type SlotState, type ScheduleRow } from '../lib/booking-api.ts';
import {
  confirmButton,
  el,
  freeOrBusy,
  revealIfLinked,
  setListStatus,
  smallButton,
  statusBadge,
} from './account-ui.ts';
import { serviceName } from '../lib/services.ts';
import { longDate, studioDateTime } from '../lib/studio-time.ts';
import { addDaysIso, studioToday } from './format.ts';
import { preferencesSummary, type Preferences } from '../lib/client-care.ts';

/** The client's allergies (highlighted) and saved preferences, for the admin's rows. */
export function clientPreferences(
  prefs: Record<string, unknown> | null | undefined,
): HTMLElement[] {
  const p = (prefs ?? null) as Partial<Preferences> | null;
  const out: HTMLElement[] = [];
  if (p?.allergies) {
    const warn = el('p', 'client-allergies');
    warn.append(el('strong', '', 'Алергии: '), p.allergies);
    out.push(warn);
  }
  const summary = preferencesSummary(p);
  if (summary.length) out.push(el('p', 'client-prefs', summary.join(' · ')));
  return out;
}

// -------------------------------------------------------------------------------- admin view

export const PRESET_TIMES = ['09:00', '10:30', '13:00', '15:30', '17:00'];

export async function initAdminSchedule(supabase: SupabaseClient, root: Document = document) {
  const panel = root.querySelector<HTMLElement>('[data-admin-schedule]');
  if (!panel) return;
  const form = panel.querySelector<HTMLFormElement>('form[data-add-slots]')!;
  const formStatus = form.querySelector<HTMLElement>('[data-form-status]');
  const dateInput = form.elements.namedItem('date') as HTMLInputElement;
  const customTime = form.elements.namedItem('customTime') as HTMLInputElement;
  const schedule = panel.querySelector<HTMLElement>('[data-schedule]')!;
  const listStatus = panel.querySelector<HTMLElement>('[data-list-status]');
  const pendingCount = panel.querySelector<HTMLElement>('[data-pending-count]');
  panel.hidden = false;

  const today = studioToday();
  dateInput.min = today;
  dateInput.max = addDaysIso(today, 120);

  async function load() {
    const { data, error } = await supabase.rpc('admin_schedule', { p_from: today, p_days: 120 });
    if (error) {
      setListStatus(listStatus, bookingErrorMessage(error));
      return;
    }
    render((data ?? []) as ScheduleRow[]);
  }

  async function act(rpc: string, args: Record<string, unknown>, ok: string) {
    const { error } = await supabase.rpc(rpc, args);
    if (error) setListStatus(listStatus, bookingErrorMessage(error));
    else setListStatus(listStatus, ok, 'success');
    await load();
  }

  function row(r: ScheduleRow): HTMLElement {
    const li = el('li', 'schedule-row');
    const slotState: SlotState = r.slot_state ?? 'open';
    li.dataset.state = r.status ?? (slotState === 'open' ? 'free' : slotState);
    li.dataset.slotId = String(r.slot_id);
    const { time } = studioDateTime(r.starts_at);
    const info = el('div', 'schedule-row__info');
    const head = el('p', 'schedule-row__head');
    head.append(el('strong', 'schedule-row__time', time), statusBadge(r.status, slotState));
    info.append(head);
    if (r.booking_id) {
      const who = el('p', 'schedule-row__who');
      who.append(
        el('strong', '', r.client_name || 'Без име'),
        ` · ${serviceName(r.service ?? '')}`,
      );
      const contacts = el('p', 'schedule-row__contacts');
      if (r.client_phone) {
        const tel = el('a', 'auth__link', r.client_phone);
        tel.href = `tel:${r.client_phone.replace(/\s/g, '')}`;
        contacts.append(tel);
      }
      if (r.client_email) {
        const mail = el('a', 'auth__link', r.client_email);
        mail.href = `mailto:${r.client_email}`;
        contacts.append(mail);
      }
      info.append(who, contacts);
      if (r.note) info.append(el('p', 'schedule-row__note', `„${r.note}“`));
      info.append(...clientPreferences(r.client_preferences));
    }

    const actions = el('div', 'schedule-row__actions');
    const id = r.booking_id;
    if (r.status === 'pending' && id) {
      const approve = el('button', 'btn btn--primary btn--sm', 'Потвърди');
      approve.type = 'button';
      approve.addEventListener('click', () => {
        approve.disabled = true;
        void act(
          'admin_set_booking_status',
          { p_booking_id: id, p_status: 'confirmed' },
          `Часът в ${time} е потвърден.`,
        );
      });
      actions.append(approve);
    }
    const setState = (state: SlotState, ok: string) =>
      act('admin_set_slot_state', { p_slot_id: r.slot_id, p_state: state }, ok);
    const remove = () =>
      confirmButton('Премахни', 'Сигурна ли си? Премахни', () =>
        act('admin_delete_slot', { p_slot_id: r.slot_id }, `Часът ${time} е премахнат.`),
      );

    if (id && r.status === 'confirmed') {
      // Cancelling a confirmed time: ask whether it is offered again or stays busy.
      const cancel = smallButton('Откажи');
      cancel.addEventListener('click', async () => {
        const q = freeOrBusy(
          `Отказваш потвърдения час в ${time}. Как да се показва след това?`,
          'Като свободен',
          'Като зает',
          true,
        );
        actions.replaceWith(q.box);
        q.focus();
        const free = await q.answer;
        if (free === null) {
          q.box.replaceWith(actions);
          cancel.focus();
          return;
        }
        q.box.querySelectorAll('button').forEach((b) => (b.disabled = true));
        await act(
          'admin_set_booking_status',
          { p_booking_id: id, p_status: 'cancelled', p_release: free },
          free
            ? `Резервацията в ${time} е отказана – часът отново е свободен.`
            : `Резервацията в ${time} е отказана – часът остава зает.`,
        );
      });
      actions.append(cancel);
    } else if (id && r.status === 'completed') {
      const link = el('a', 'auth__link', 'Бележки за процедурата');
      link.href = '#procedures';
      actions.append(link);
    } else if (id)
      actions.append(
        confirmButton('Откажи', 'Сигурна ли си? Откажи', () =>
          act(
            'admin_set_booking_status',
            { p_booking_id: id, p_status: 'cancelled', p_release: true },
            `Заявката в ${time} е отказана – часът отново е свободен.`,
          ),
        ),
      );
    else if (slotState === 'review') {
      // A client cancelled her confirmed time: the admin decides.
      const q = freeOrBusy(
        'Клиентката отказа потвърдения си час. Да се показва ли отново като свободен?',
        'Да, свободен',
        'Не, остави зает',
        false,
      );
      void q.answer.then((free) => {
        q.box.querySelectorAll('button').forEach((b) => (b.disabled = true));
        return free
          ? setState('open', `Часът ${time} отново е свободен.`)
          : setState('blocked', `Часът ${time} остава зает.`);
      });
      info.append(q.box);
      actions.append(remove());
    } else if (slotState === 'blocked') {
      const open = smallButton('Освободи');
      open.addEventListener('click', () => {
        open.disabled = true;
        void setState('open', `Часът ${time} отново е свободен.`);
      });
      actions.append(open, remove());
    } else {
      const block = smallButton('Маркирай зает');
      block.addEventListener('click', () => {
        block.disabled = true;
        void setState('blocked', `Часът ${time} е маркиран като зает.`);
      });
      actions.append(block, remove());
    }
    li.append(info, actions);
    return li;
  }

  function render(rows: ScheduleRow[]) {
    const pending = rows.filter((r) => r.status === 'pending').length;
    const review = rows.filter((r) => !r.booking_id && r.slot_state === 'review').length;
    if (pendingCount) {
      const parts = [];
      if (pending)
        parts.push(`${pending} ${pending === 1 ? 'заявка чака' : 'заявки чакат'} потвърждение`);
      if (review)
        parts.push(
          `${review} ${review === 1 ? 'отказан час чака' : 'отказани часа чакат'} решение`,
        );
      pendingCount.textContent = parts.length ? parts.join(' · ') : 'Няма чакащи заявки';
      pendingCount.dataset.pending = String(parts.length > 0);
    }
    if (!rows.length) {
      schedule.replaceChildren(
        el(
          'p',
          'booking-list__empty',
          'Още няма добавени свободни часове. Добави първите от формата.',
        ),
      );
      return;
    }
    const byDate = new Map<string, ScheduleRow[]>();
    for (const r of rows) {
      const { date } = studioDateTime(r.starts_at);
      byDate.set(date, [...(byDate.get(date) ?? []), r]);
    }
    schedule.replaceChildren(
      ...[...byDate].map(([date, list]) => {
        const day = el('section', 'schedule-day');
        const title = el('h3', 'schedule-day__title', longDate(date));
        const ul = el('ul', 'schedule-day__list');
        ul.append(...list.map(row));
        day.append(title, ul);
        return day;
      }),
    );
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const times = [...form.querySelectorAll<HTMLInputElement>('input[name="time"]:checked')].map(
      (i) => i.value,
    );
    if (customTime.value) times.push(customTime.value.slice(0, 5));
    const dateError = form.querySelector<HTMLElement>('[data-error-for="date"]');
    const timeError = form.querySelector<HTMLElement>('[data-error-for="time"]');
    if (dateError) dateError.textContent = dateInput.value ? '' : 'Избери дата.';
    if (timeError) timeError.textContent = times.length ? '' : 'Избери поне един час.';
    dateInput.setAttribute('aria-invalid', String(!dateInput.value));
    if (!dateInput.value || !times.length) {
      (dateInput.value
        ? form.querySelector<HTMLInputElement>('input[name="time"]')
        : dateInput
      )?.focus();
      return;
    }
    const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    const { data, error } = await supabase.rpc('admin_add_slots', {
      p_date: dateInput.value,
      p_times: [...new Set(times)],
    });
    submit.disabled = false;
    submit.removeAttribute('aria-busy');
    if (error) {
      setListStatus(formStatus, bookingErrorMessage(error));
      return;
    }
    const added = Number(data ?? 0);
    setListStatus(
      formStatus,
      added
        ? `Добавени: ${added} ${added === 1 ? 'час' : 'часа'} за ${longDate(dateInput.value)}.`
        : 'Тези часове вече съществуват (или са минали) – нищо ново не е добавено.',
      added ? 'success' : 'info',
    );
    form
      .querySelectorAll<HTMLInputElement>('input[name="time"]')
      .forEach((i) => (i.checked = false));
    customTime.value = '';
    await load();
  });

  await load();
  revealIfLinked(panel);
}
