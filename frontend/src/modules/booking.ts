/**
 * Home page booking: the whole form (calendar, time, service, phone, note) is visible to everyone;
 * sending it needs an account. A guest's choices are kept in sessionStorage while she signs in
 * and are filled back in afterwards. The calendar is read with a plain fetch; the Supabase SDK
 * is downloaded only for signed-in visitors.
 */
import { supabaseConfig, getSupabase } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { bookingErrorMessage, fetchFreeSlots, type FreeSlot } from '../lib/booking-api.ts';
import { addMonths, longDate, studioDateTime } from '../lib/studio-time.ts';
import { CONTACTS } from '../lib/contacts.ts';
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

const DRAFT_KEY = 'mp-booking-draft';

interface Draft extends BookingRequestValues {
  savedAt: number;
}

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function saveDraft(v: BookingRequestValues) {
  try {
    session()?.setItem(DRAFT_KEY, JSON.stringify({ ...v, savedAt: Date.now() }));
  } catch {
    /* storage blocked: the visitor fills the form again */
  }
}

function readDraft(): Draft | null {
  try {
    const d = JSON.parse(session()?.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
    // Only a fresh draft (30 min) – an old one would surprise the visitor.
    return d && Date.now() - d.savedAt < 30 * 60_000 ? d : null;
  } catch {
    return null;
  }
}

function clearDraft() {
  try {
    session()?.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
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
  const slotsBox = form.querySelector<HTMLElement>('[data-slots]')!;
  const slotsDate = form.querySelector<HTMLElement>('[data-slots-date]')!;
  const signin = form.querySelector<HTMLElement>('[data-booking-signin]')!;
  const status = form.querySelector<HTMLElement>('[data-form-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;
  const submitLabel = form.querySelector<HTMLElement>('[data-submit-label]')!;
  let submitHtml = submitLabel.innerHTML;
  const phoneInput = form.elements.namedItem('phone') as HTMLInputElement;

  // ?service=correction (e.g. from the correction reminder in "Моят профил") preselects it.
  const wanted = new URLSearchParams(root.defaultView?.location.search ?? '').get('service');
  const serviceSelect = form.elements.namedItem('service');
  if (
    wanted &&
    serviceSelect instanceof HTMLSelectElement &&
    [...serviceSelect.options].some((o) => o.value === wanted && !o.disabled)
  )
    serviceSelect.value = wanted;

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
    if (preselectId === undefined) chosen = null;
  }

  function renderSlotsHint(text: string) {
    slotsDate.textContent = '';
    const p = document.createElement('p');
    p.className = 'slots__empty';
    p.textContent = text;
    slotsBox.replaceChildren(p);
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
  }

  // Guests fill in the same form; sending it takes them to the login page and back.
  const loginUrl = `${BASE}login.html?next=${encodeURIComponent('index.html#booking')}`;
  function applyAuthState() {
    const guest = !signedIn();
    signin.hidden = !guest;
    const login = signin.querySelector<HTMLAnchorElement>('[data-login-link]');
    if (login) login.href = loginUrl;
    submitHtml = guest
      ? 'Влез и изпрати заявка <span aria-hidden="true">→</span>'
      : 'Изпрати заявка <span aria-hidden="true">→</span>';
    submitLabel.innerHTML = submitHtml;
    if (!guest) void prefillPhone();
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
        : `В момента няма свободни часове онлайн. Обади се на ${CONTACTS.phoneDisplay} – ще намерим удобен час.`;
      const first = [...byDate.values()][0]?.[0] ?? null;
      return first;
    } catch (err) {
      if (!calendar)
        calendar = createCalendar(calendarBox, {
          today,
          counts: new Map(),
          lastMonth: addMonths(today.slice(0, 7), 4),
          onSelect: (date) => renderSlots(date),
        });
      calendarStatus.textContent = (err as Error).message;
      return null;
    }
  }

  applyAuthState();
  const firstFree = load().then(async (first) => {
    await restoreDraft();
    return first;
  });

  /** After login: puts back what the guest had filled in before being sent to sign in. */
  async function restoreDraft() {
    if (!signedIn()) return;
    const draft = readDraft();
    if (!draft) return;
    clearDraft();
    const field = (name: string) => form!.elements.namedItem(name) as HTMLInputElement | null;
    if (draft.service) (field('service') as unknown as HTMLSelectElement).value = draft.service;
    if (draft.phone) phoneInput.value = draft.phone;
    if (draft.note) (field('note') as unknown as HTMLTextAreaElement).value = draft.note;
    const consent = field('consent');
    if (consent) consent.checked = draft.consent;
    const slot = [...byDate.values()].flat().find((x) => x.id === draft.slotId);
    if (slot) {
      calendar?.select(slot.date);
      renderSlots(slot.date, slot.id);
      choose(slot);
      status.dataset.kind = 'info';
      status.textContent = 'Влезе успешно. Провери данните и натисни „Изпрати заявка“.';
    } else {
      status.dataset.kind = 'error';
      status.textContent = 'Избраният час вече не е свободен. Моля, избери друг.';
    }
  }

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
    if (submit.getAttribute('aria-busy') === 'true') return;
    clearErrors();
    delete status.dataset.kind;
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
    if (!signedIn()) {
      saveDraft(v);
      window.location.assign(loginUrl);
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
          else renderSlotsHint('Избери друг ден от календара.');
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
    renderSlotsHint('Избери ден от календара, за да видиш свободните часове.');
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
