/**
 * The client's panels on the account page ("Моят профил"):
 *   * correction / yearly refresh reminder,
 *   * upcoming bookings (cancel a future one),
 *   * the last procedure with Maria's notes,
 *   * procedure history (+ cancelled / past requests),
 *   * saved preferences (client edits, admin only reads).
 * Permissions are enforced in the database (RLS + functions); the UI only mirrors them.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bookingErrorMessage, type MyBooking } from '../lib/booking-api.ts';
import {
  careReminder,
  EMPTY_PREFERENCES,
  parsePreferences,
  PREFERENCE_OPTIONS,
  splitBookings,
  type CareReminder,
  type PreferenceChoice,
  type Preferences,
} from '../lib/client-care.ts';
import { serviceName } from '../lib/services.ts';
import { longDate, studioDateTime } from '../lib/studio-time.ts';
import { confirmButton, el, revealIfLinked, setListStatus, statusBadge } from './account-ui.ts';

const BASE = import.meta.env.BASE_URL;

const dayMonthFmt = new Intl.DateTimeFormat('bg-BG', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
});

/** "2026-12-28" -> "28 декември", with the year when it is not the current one. */
export function niceDate(date: string, now: Date = new Date()): string {
  const text = dayMonthFmt.format(new Date(`${date}T12:00:00Z`));
  return date.slice(0, 4) === String(now.getFullYear()) ? text : `${text} ${date.slice(0, 4)}`;
}

const bookUrl = (service: string) => `${BASE}?service=${service}#booking`;

export interface ReminderView {
  kind: CareReminder['kind'];
  eyebrow: string;
  title: string;
  text: string;
  date?: string;
  cta?: { label: string; href: string };
}

/** Texts for the reminder card. */
export function reminderView(r: CareReminder, now: Date = new Date()): ReminderView {
  const day = (iso: string) => niceDate(studioDateTime(iso).date, now);
  const when = (b: MyBooking) => {
    const { date, time } = studioDateTime(b.starts_at);
    return `${longDate(date)}, ${time} ч.`;
  };
  const correction = { label: 'Запази час за корекция', href: bookUrl('correction') };
  switch (r.kind) {
    case 'correction-soon':
      return {
        kind: r.kind,
        eyebrow: 'Напомняне за корекция',
        title: `Корекцията ти е между ${niceDate(r.from, now)} и ${niceDate(r.to, now)}`,
        text: `След ${serviceName(r.procedure.service).toLowerCase()} на ${day(r.procedure.starts_at)} една корекция е включена в цената. Запази час отсега – удобните дати се заемат бързо.`,
        cta: correction,
      };
    case 'correction-due':
      return {
        kind: r.kind,
        eyebrow: 'Напомняне за корекция',
        title: 'Време е за корекция',
        text: `Препоръчителният период е до ${niceDate(r.to, now)} (4–6 седмици след процедурата на ${day(r.procedure.starts_at)}). Корекцията е включена в цената.`,
        cta: correction,
      };
    case 'correction-late':
      return {
        kind: r.kind,
        eyebrow: 'Напомняне за корекция',
        title: 'Корекцията ти закъснява',
        text: `Препоръчителният период (${niceDate(r.from, now)} – ${niceDate(r.to, now)}) мина. Запази час или се обади – Мария ще прецени какво е нужно.`,
        cta: correction,
      };
    case 'correction-booked':
      return {
        kind: r.kind,
        eyebrow: 'Корекция',
        title: 'Корекцията ти е запазена',
        text:
          r.booking.status === 'confirmed'
            ? 'Часът е потвърден. Ще се видим тогава!'
            : 'Заявката чака потвърждение от Мария.',
        date: when(r.booking),
      };
    case 'refresh-later':
      return {
        kind: r.kind,
        eyebrow: 'Годишно освежаване',
        title: `Следващото освежаване – около ${niceDate(r.due, now)}`,
        text: 'Пигментът избледнява естествено. Около година след последната процедура е добре да го освежим, за да остане цветът наситен.',
      };
    case 'refresh-due':
      return {
        kind: r.kind,
        eyebrow: 'Годишно освежаване',
        title: 'Време е за годишно освежаване',
        text: `Измина почти година от последната ти процедура (${day(r.since.starts_at)}). Освежаването връща наситеността на цвета.`,
        cta: { label: 'Запази час за освежаване', href: bookUrl('refresh') },
      };
    case 'refresh-booked':
      return {
        kind: r.kind,
        eyebrow: 'Годишно освежаване',
        title: 'Следващият ти час е запазен',
        text: `${serviceName(r.booking.service)} – ${
          r.booking.status === 'confirmed' ? 'потвърден.' : 'чака потвърждение.'
        }`,
        date: when(r.booking),
      };
  }
}

function bookingItem(b: MyBooking, extra?: (li: HTMLElement, side: HTMLElement) => void) {
  const { date, time } = studioDateTime(b.starts_at);
  const li = el('li', 'booking-item');
  li.dataset.status = b.status;
  li.dataset.bookingId = String(b.id);
  const when = el('p', 'booking-item__when');
  when.append(el('strong', '', `${time} ч.`), ` · ${longDate(date)} ${date.slice(0, 4)}`);
  const info = el('div', 'booking-item__info');
  info.append(when, el('p', 'booking-item__service', serviceName(b.service)));
  if (b.note) info.append(el('p', 'booking-item__note', b.note));
  const side = el('div', 'booking-item__side');
  side.append(statusBadge(b.status));
  li.append(info, side);
  extra?.(li, side);
  return li;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function initClientCare(
  supabase: SupabaseClient,
  userId: string,
  root: Document = document,
) {
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel);
  const upcomingPanel = q('[data-my-bookings]');
  if (!upcomingPanel) return;
  const reminderPanel = q('[data-care-reminder]');
  const lastPanel = q('[data-last-procedure]');
  const historyPanel = q('[data-history]');
  const list = upcomingPanel.querySelector<HTMLElement>('[data-list]')!;
  const status = upcomingPanel.querySelector<HTMLElement>('[data-list-status]');
  upcomingPanel.hidden = false;
  if (historyPanel) historyPanel.hidden = false;

  async function load() {
    const { data, error } = await supabase.rpc('my_bookings');
    if (error) {
      setListStatus(status, bookingErrorMessage(error));
      list.replaceChildren();
      return;
    }
    render((data ?? []) as MyBooking[]);
  }

  function renderUpcoming(rows: MyBooking[]) {
    if (!rows.length) {
      const empty = el('li', 'booking-list__empty');
      empty.append('Нямаш предстоящи часове. ');
      const a = el('a', 'auth__link', 'Избери свободен час');
      a.href = `${BASE}#booking`;
      empty.append(a, '.');
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(
      ...rows.map((b) =>
        bookingItem(b, (_li, side) =>
          side.append(
            confirmButton('Откажи', 'Сигурна ли си? Откажи', async () => {
              const { error } = await supabase.rpc('cancel_my_booking', { p_booking_id: b.id });
              if (error) setListStatus(status, bookingErrorMessage(error));
              else setListStatus(status, 'Часът е отказан.', 'success');
              await load();
            }),
          ),
        ),
      ),
    );
  }

  function renderReminder(rows: MyBooking[]) {
    if (!reminderPanel) return;
    const r = careReminder(rows);
    reminderPanel.hidden = !r;
    if (!r) return;
    const v = reminderView(r);
    reminderPanel.dataset.kind = v.kind;
    const set = (sel: string, text: string) => {
      const node = reminderPanel.querySelector<HTMLElement>(sel);
      if (node) node.textContent = text;
    };
    set('[data-care-eyebrow]', v.eyebrow);
    set('[data-care-title]', v.title);
    set('[data-care-text]', v.text);
    const date = reminderPanel.querySelector<HTMLElement>('[data-care-date]');
    if (date) {
      date.hidden = !v.date;
      date.textContent = v.date ?? '';
    }
    const cta = reminderPanel.querySelector<HTMLAnchorElement>('[data-care-cta]');
    if (cta) {
      cta.hidden = !v.cta;
      cta.textContent = v.cta?.label ?? '';
      if (v.cta) cta.href = v.cta.href;
      else cta.removeAttribute('href');
    }
  }

  function renderLast(last: MyBooking | undefined) {
    if (!lastPanel) return;
    lastPanel.hidden = !last;
    if (!last) return;
    const { date } = studioDateTime(last.starts_at);
    const set = (slot: string, text: string) => {
      const node = lastPanel.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
      if (node) node.textContent = text;
    };
    set('service', serviceName(last.service));
    set('date', `${longDate(date)} ${date.slice(0, 4)}`);
    const notes = lastPanel.querySelector<HTMLElement>('[data-slot="notes"]');
    if (notes) {
      notes.textContent = last.procedure_notes || 'Мария все още не е добавила бележки.';
      notes.classList.toggle('is-empty', !last.procedure_notes);
    }
  }

  function renderHistory(history: MyBooking[], other: MyBooking[]) {
    if (!historyPanel) return;
    const listEl = historyPanel.querySelector<HTMLElement>('[data-history-list]')!;
    const count = historyPanel.querySelector<HTMLElement>('[data-history-count]');
    if (count)
      count.textContent = history.length ? plural(history.length, 'процедура', 'процедури') : '';
    listEl.replaceChildren(
      ...(history.length
        ? history.map((b) =>
            bookingItem(b, (li) => {
              if (b.procedure_notes) {
                const notes = el('p', 'booking-item__notes');
                notes.append(el('strong', '', 'Бележки: '), b.procedure_notes);
                li.querySelector('.booking-item__info')?.append(notes);
              }
            }),
          )
        : [
            el(
              'li',
              'booking-list__empty',
              'Тук ще виждаш всяка проведена процедура с бележките на Мария.',
            ),
          ]),
    );
    const details = historyPanel.querySelector<HTMLDetailsElement>('[data-history-other]');
    if (!details) return;
    details.hidden = !other.length;
    const n = details.querySelector('[data-other-count]');
    if (n) n.textContent = String(other.length);
    details.querySelector<HTMLElement>('[data-other-list]')?.replaceChildren(
      ...other.map((b) =>
        bookingItem(b, (li, side) => {
          if (b.status !== 'cancelled') {
            li.dataset.status = 'past';
            const badge = side.querySelector<HTMLElement>('.status-badge');
            if (badge) {
              badge.textContent = 'Минал час';
              badge.dataset.status = 'past';
            }
          }
        }),
      ),
    );
  }

  function render(rows: MyBooking[]) {
    const { upcoming, history, other } = splitBookings(rows);
    renderUpcoming(upcoming);
    renderReminder(rows);
    renderLast(history[0]);
    renderHistory(history, other);
  }

  await Promise.all([load(), initPreferences(supabase, userId, root)]);
  for (const panel of [
    reminderPanel,
    upcomingPanel,
    lastPanel,
    historyPanel,
    q('[data-preferences]'),
  ])
    if (panel && !panel.hidden) revealIfLinked(panel);
}

// ---------------------------------------------------------------------------- preferences

const PREF_COLUMNS =
  'brow_shape, color_tone, preferred_time, contact_channel, allergies, notes, reminders';

/** Builds the radio chips and select options from PREFERENCE_OPTIONS (single source of truth). */
export function buildPreferenceControls(form: HTMLFormElement) {
  form.querySelectorAll<HTMLElement>('[data-choices]').forEach((box) => {
    const name = box.dataset.choices as PreferenceChoice;
    box.replaceChildren(
      ...Object.entries(PREFERENCE_OPTIONS[name]).map(([value, label]) => {
        const wrap = el('label', 'slot');
        const input = el('input');
        input.type = 'radio';
        input.name = name;
        input.value = value;
        wrap.append(input, el('span', '', label));
        return wrap;
      }),
    );
  });
  form.querySelectorAll<HTMLSelectElement>('select[data-options]').forEach((select) => {
    const name = select.dataset.options as PreferenceChoice;
    const none = el('option', '', 'Без предпочитание');
    none.value = '';
    select.replaceChildren(
      none,
      ...Object.entries(PREFERENCE_OPTIONS[name]).map(([value, label]) => {
        const o = el('option', '', label);
        o.value = value;
        return o;
      }),
    );
  });
}

export function fillPreferences(form: HTMLFormElement, p: Preferences) {
  for (const name of ['brow_shape', 'color_tone'] as const)
    form
      .querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)
      .forEach((i) => (i.checked = i.value === p[name]));
  for (const name of ['preferred_time', 'contact_channel'] as const)
    (form.elements.namedItem(name) as HTMLSelectElement).value = p[name] ?? '';
  (form.elements.namedItem('allergies') as HTMLTextAreaElement).value = p.allergies;
  (form.elements.namedItem('notes') as HTMLTextAreaElement).value = p.notes;
  (form.elements.namedItem('reminders') as HTMLInputElement).checked = p.reminders;
}

export function readPreferencesForm(form: HTMLFormElement) {
  const data = new FormData(form);
  const get = (n: string) => (data.get(n) as string | null) ?? '';
  return parsePreferences({
    brow_shape: get('brow_shape'),
    color_tone: get('color_tone'),
    preferred_time: get('preferred_time'),
    contact_channel: get('contact_channel'),
    allergies: get('allergies'),
    notes: get('notes'),
    reminders: data.get('reminders') === 'on',
  });
}

async function initPreferences(supabase: SupabaseClient, userId: string, root: Document) {
  const panel = root.querySelector<HTMLElement>('[data-preferences]');
  const form = panel?.querySelector<HTMLFormElement>('form[data-preferences-form]');
  if (!panel || !form) return;
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const label = submit.querySelector<HTMLElement>('[data-label]')!;
  const idle = label.textContent ?? '';
  buildPreferenceControls(form);
  panel.hidden = false;

  const { data, error } = await supabase
    .from('client_preferences')
    .select(PREF_COLUMNS)
    .eq('client_id', userId)
    .maybeSingle<Preferences>();
  if (error) setListStatus(status, bookingErrorMessage(error));
  fillPreferences(form, { ...EMPTY_PREFERENCES, ...(data ?? {}) });

  const setError = (name: string, message: string) => {
    const p = form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
    if (p) p.textContent = message;
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLElement) field.setAttribute('aria-invalid', String(Boolean(message)));
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.getAttribute('aria-busy') === 'true') return;
    setListStatus(status, '');
    delete status?.dataset.kind;
    const { value, errors } = readPreferencesForm(form);
    for (const name of ['allergies', 'notes']) setError(name, errors[name] ?? '');
    const first = Object.keys(errors)[0];
    if (first) {
      (form.elements.namedItem(first) as HTMLElement | null)?.focus();
      setListStatus(status, 'Моля, провери отбелязаните полета.');
      return;
    }
    submit.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    label.textContent = submit.dataset.busyLabel ?? idle;
    const { error: saveError } = await supabase
      .from('client_preferences')
      .upsert({ client_id: userId, ...value }, { onConflict: 'client_id' });
    submit.removeAttribute('aria-busy');
    submit.disabled = false;
    label.textContent = idle;
    if (saveError) {
      setListStatus(status, bookingErrorMessage(saveError));
      return;
    }
    fillPreferences(form, value);
    setListStatus(status, 'Предпочитанията са запазени.', 'success');
  });
}
