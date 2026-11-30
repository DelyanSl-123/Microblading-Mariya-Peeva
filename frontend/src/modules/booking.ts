/**
 * Home page booking: public calendar of free slots (anyone), booking request (signed-in only).
 * The calendar is read with a plain fetch; the Supabase SDK is downloaded only when a signed-in
 * visitor reaches the booking details.
 */
import { supabaseConfig, getSupabase } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { bookingErrorMessage, fetchFreeSlots, type FreeSlot } from '../lib/booking-api.ts';
import { addMonths, longDate, studioDateTime } from '../lib/studio-time.ts';
import { studioToday } from './format.ts';
import { hasStoredSession } from './account-link.ts';
import { createCalendar, type Calendar } from './calendar.ts';
import { cleanPhone, validateBookingRequest, type BookingRequestValues } from './validate.ts';

export interface SlotView {
  id: number;
  date: string;
  time: string;
}

export interface BookingController {
  /** First free slot, once the calendar has loaded (null when there is none). */
  firstFree: Promise<SlotView | null>;
  /** Selects a slot (used by the mobile "next free slot" bar). */
  preselect(slotId: number): void;
}

/** True when the site is connected to Supabase (online booking available). */
export const BOOKING_ENABLED = supabaseConfig !== null;

const BASE = import.meta.env.BASE_URL;

/** Replaces the calendar with a "book by phone" card when online booking is not available. */
export function showBookingOffline(root: Document = document): void {
  const form = root.querySelector<HTMLFormElement>('[data-booking-form]');
  const offline = root.querySelector<HTMLElement>('[data-booking-offline]');
  if (!form || !offline) return;
  form.hidden = true;
  offline.hidden = false;
}

/** Groups free slots by studio-local date, in time order. */
export function groupSlots(slots: FreeSlot[]): Map<string, SlotView[]> {
  const byDate = new Map<string, SlotView[]>();
  for (const s of [...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    const { date, time } = studioDateTime(s.starts_at);
    const list = byDate.get(date) ?? [];
    list.push({ id: s.slot_id, date, time });
    byDate.set(date, list);
  }
  return byDate;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function initBooking(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): BookingController | null {
  const form = root.querySelector<HTMLFormElement>('[data-booking-form]');
  const success = root.querySelector<HTMLElement>('[data-booking-success]');
  if (!form || !success) return null;
  if (!config) {
    showBookingOffline(root);
    return null;
  }

  const calendarBox = form.querySelector<HTMLElement>('[data-calendar]')!;
  const calendarStatus = form.querySelector<HTMLElement>('[data-calendar-status]')!;
  const slotsWrap = form.querySelector<HTMLElement>('[data-slots-wrap]')!;
  const slotsBox = form.querySelector<HTMLElement>('[data-slots]')!;
  const slotsDate = form.querySelector<HTMLElement>('[data-slots-date]')!;
  const signin = form.querySelector<HTMLElement>('[data-booking-signin]')!;
  const details = form.querySelector<HTMLElement>('[data-booking-details]')!;
  const status = form.querySelector<HTMLElement>('[data-form-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;
  const submitLabel = form.querySelector<HTMLElement>('[data-submit-label]')!;
  const submitHtml = submitLabel.innerHTML;
  const phoneInput = form.elements.namedItem('phone') as HTMLInputElement;

  const today = studioToday();
  let byDate = new Map<string, SlotView[]>();
  let calendar: Calendar | null = null;
  let chosen: SlotView | null = null;
  let profileLoaded = false;

  const signedIn = () => hasStoredSession(storage());

  function setError(field: string, message: string) {
    const el = form!.querySelector<HTMLElement>(`[data-error-for="${field}"]`);
    if (el) el.textContent = message;
    const input = form!.elements.namedItem(field);
    if (input instanceof HTMLElement && field !== 'slot')
      input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function clearErrors() {
    form!.querySelectorAll<HTMLElement>('[data-error-for]').forEach((el) => (el.textContent = ''));
    form!
      .querySelectorAll('[aria-invalid]')
      .forEach((el) => el.setAttribute('aria-invalid', 'false'));
    status.textContent = '';
  }

  function renderSlots(date: string, preselectId?: number) {
    const list = byDate.get(date) ?? [];
    slotsDate.textContent = ` · ${longDate(date)}`;
    slotsBox.replaceChildren(
      ...list.map((s, i) => {
        const label = document.createElement('label');
        label.className = 'slot';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'slot';
        input.value = String(s.id);
        if (i === 0) input.id = 'bf-slot';
        input.checked = s.id === preselectId;
        input.addEventListener('change', () => choose(s));
        const span = document.createElement('span');
        span.textContent = s.time;
        label.append(input, span);
        return label;
      }),
    );
    slotsWrap.hidden = false;
    if (preselectId === undefined) {
      chosen = null;
      signin.hidden = true;
      details.hidden = true;
    }
  }

  async function prefillPhone() {
    if (profileLoaded) return;
    profileLoaded = true;
    try {
      const supabase = await getSupabase();
      const { data: session } = (await supabase?.auth.getSession()) ?? { data: null };
      const uid = session?.session?.user.id;
      if (!supabase || !uid) return;
      const { data } = await supabase
        .from('profiles')
        .select('phone')
        .eq('id', uid)
        .maybeSingle<{ phone: string | null }>();
      if (data?.phone && !phoneInput.value) phoneInput.value = data.phone;
    } catch {
      /* the phone can still be typed in */
    }
  }

  function choose(slot: SlotView) {
    chosen = slot;
    if (calendarStatus.dataset.kind === 'error') {
      calendarStatus.textContent = '';
      delete calendarStatus.dataset.kind;
    }
    setError('slot', '');
    const label = `${longDate(slot.date)}, ${slot.time} ч.`;
    if (signedIn()) {
      signin.hidden = true;
      details.hidden = false;
      void prefillPhone();
    } else {
      const strong = signin.querySelector('[data-chosen-slot]');
      if (strong) strong.textContent = label.charAt(0).toUpperCase() + label.slice(1);
      const login = signin.querySelector<HTMLAnchorElement>('[data-login-link]');
      if (login) login.href = `${BASE}login.html?next=${encodeURIComponent('index.html#booking')}`;
      details.hidden = true;
      signin.hidden = false;
    }
  }

  async function load(): Promise<SlotView | null> {
    try {
      const slots = await fetchFreeSlots(config!, {}, fetchImpl);
      byDate = groupSlots(slots);
      const counts = new Map([...byDate].map(([d, l]) => [d, l.length]));
      const lastMonth = addMonths(today.slice(0, 7), 4);
      if (!calendar)
        calendar = createCalendar(calendarBox, {
          today,
          counts,
          lastMonth,
          onSelect: (date) => renderSlots(date),
        });
      else calendar.setCounts(counts);
      delete calendarStatus.dataset.kind;
      calendarStatus.textContent = byDate.size
        ? ''
        : 'В момента няма свободни часове онлайн. Обади се на +359 888 000 000 – ще намерим удобен час.';
      const first = [...byDate.values()][0]?.[0] ?? null;
      return first;
    } catch (err) {
      calendarStatus.textContent = (err as Error).message;
      return null;
    }
  }

  const firstFree = load();

  form.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name && t.getAttribute('aria-invalid') === 'true') setError(t.name, '');
  });

  function values(): BookingRequestValues {
    const data = new FormData(form!);
    return {
      slotId: chosen?.id ?? null,
      service: String(data.get('service') ?? ''),
      phone: String(data.get('phone') ?? ''),
      note: String(data.get('note') ?? ''),
      consent: data.get('consent') === 'on',
    };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.getAttribute('aria-busy') === 'true' || details.hidden) return;
    clearErrors();
    const v = values();
    const errors = validateBookingRequest(v);
    if (Object.keys(errors).length) {
      for (const [field, msg] of Object.entries(errors)) setError(field, msg);
      const first = ['slot', 'service', 'phone', 'note', 'consent'].find((f) => errors[f]);
      const target =
        first === 'slot' ? root.getElementById('bf-slot') : root.getElementById(`bf-${first}`);
      target?.focus();
      status.textContent = 'Моля, провери отбелязаните полета.';
      return;
    }
    submit.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    submitLabel.textContent = 'Изпращане…';
    const slot = chosen!;
    try {
      const supabase = await getSupabase();
      if (!supabase) throw new Error('offline');
      const { error } = await supabase.rpc('book_slot', {
        p_slot_id: slot.id,
        p_service: v.service,
        p_phone: cleanPhone(v.phone),
        p_note: v.note.trim(),
      });
      if (error) {
        const message = bookingErrorMessage(error);
        if (['slot_taken', 'slot_in_past', 'slot_not_found'].includes(error.message)) {
          // The slot is gone: refresh the calendar and ask for another time.
          await load();
          calendar?.select(byDate.has(slot.date) ? slot.date : null);
          if (byDate.has(slot.date)) renderSlots(slot.date);
          else slotsWrap.hidden = true;
          details.hidden = true;
          calendarStatus.textContent = message;
          calendarStatus.dataset.kind = 'error';
          calendarStatus.focus();
        } else status.textContent = message;
        return;
      }
      const text = success.querySelector<HTMLElement>('[data-success-text]');
      if (text)
        text.textContent = `Заявката ти за ${longDate(slot.date)} от ${slot.time} ч. е изпратена и чака потвърждение. Статуса ѝ виждаш в „Моят профил“.`;
      form.hidden = true;
      success.hidden = false;
      success.focus();
    } catch (err) {
      status.textContent = bookingErrorMessage(err as Error);
    } finally {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      submitLabel.innerHTML = submitHtml;
    }
  });

  success.querySelector('[data-booking-again]')?.addEventListener('click', async () => {
    form.reset();
    clearErrors();
    chosen = null;
    slotsWrap.hidden = true;
    details.hidden = true;
    signin.hidden = true;
    success.hidden = true;
    form.hidden = false;
    await load();
    calendar?.select(null);
    form.querySelector<HTMLElement>('.cal__day.is-free')?.focus();
  });

  return {
    firstFree,
    preselect(slotId) {
      for (const [date, list] of byDate) {
        const slot = list.find((s) => s.id === slotId);
        if (!slot) continue;
        calendar?.select(date);
        renderSlots(date, slot.id);
        choose(slot);
        return;
      }
    },
  };
}
