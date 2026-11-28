import { api, ApiError } from './api.ts';
import { addDaysIso, shortDate, studioToday } from './format.ts';
import { validateBooking, type BookingFormValues } from './validate.ts';

const FIELD_IDS: Record<string, string> = {
  name: 'bf-name',
  phone: 'bf-phone',
  service: 'bf-service',
  date: 'bf-date',
  time: 'bf-time',
  consent: 'bf-consent',
};

export interface BookingController {
  /** Selects a date and time (used by the "next free slot" bar). */
  preselect(date: string, time: string): Promise<void>;
  /** Shows the slots for a date if the visitor has not picked one yet. */
  prefillDate(date: string): Promise<void>;
}

/** False on static hosting (GitHub Pages), where there is no booking server behind /api. */
export const BOOKING_ENABLED = import.meta.env.VITE_BOOKING !== 'off';

/** Replaces the form with a "book by phone" card when online booking is not available. */
export function showBookingOffline(root: Document = document): void {
  const form = root.querySelector<HTMLFormElement>('[data-booking-form]');
  const offline = root.querySelector<HTMLElement>('[data-booking-offline]');
  if (!form || !offline) return;
  form.hidden = true;
  offline.hidden = false;
}

export function initBooking(
  root: Document = document,
  enabled = BOOKING_ENABLED,
): BookingController | null {
  const form = root.querySelector<HTMLFormElement>('[data-booking-form]');
  const success = root.querySelector<HTMLElement>('[data-booking-success]');
  if (!form || !success) return null;
  if (!enabled) {
    showBookingOffline(root);
    return null;
  }

  const dateInput = form.elements.namedItem('date') as HTMLInputElement;
  const serviceSelect = form.elements.namedItem('service') as HTMLSelectElement;
  const slotsBox = form.querySelector<HTMLElement>('[data-slots]')!;
  const slotsDate = form.querySelector<HTMLElement>('[data-slots-date]')!;
  const status = form.querySelector<HTMLElement>('[data-form-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;
  const submitLabel = form.querySelector<HTMLElement>('[data-submit-label]')!;
  const submitHtml = submitLabel.innerHTML;

  const today = studioToday();
  dateInput.min = addDaysIso(today, 1);
  dateInput.max = addDaysIso(today, 60);

  let slotsRequest = 0;

  function setError(field: string, message: string) {
    const el = form!.querySelector<HTMLElement>(`[data-error-for="${field}"]`);
    if (el) el.textContent = message;
    const input = root.getElementById(FIELD_IDS[field] ?? '');
    if (input && field !== 'time') input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function clearErrors() {
    form!.querySelectorAll<HTMLElement>('[data-error-for]').forEach((el) => (el.textContent = ''));
    form!
      .querySelectorAll('[aria-invalid]')
      .forEach((el) => el.setAttribute('aria-invalid', 'false'));
    status.textContent = '';
  }

  function showErrors(errors: Record<string, string>) {
    for (const [field, msg] of Object.entries(errors)) setError(field, msg);
    const first = Object.keys(FIELD_IDS).find((f) => errors[f]);
    if (first === 'time')
      form!.querySelector<HTMLInputElement>('input[name="time"]:not(:disabled)')?.focus();
    else if (first) root.getElementById(FIELD_IDS[first]!)?.focus();
  }

  function renderSlotsMessage(text: string) {
    const p = document.createElement('p');
    p.className = 'slots__empty';
    p.textContent = text;
    slotsBox.replaceChildren(p);
  }

  async function loadSlots(date: string, preselectTime?: string) {
    setError('date', '');
    setError('time', '');
    if (!date) {
      slotsDate.textContent = '';
      renderSlotsMessage('Избери дата, за да видиш свободните часове.');
      return;
    }
    const req = ++slotsRequest;
    slotsDate.textContent = ` · ${shortDate(date)}`;
    renderSlotsMessage('Зареждане на свободните часове…');
    try {
      const data = await api.slots(date, serviceSelect.value);
      if (req !== slotsRequest) return;
      const free = data.slots.filter((s) => s.available);
      if (!free.length) {
        renderSlotsMessage('Няма свободни часове за тази дата. Избери друг ден.');
        return;
      }
      slotsBox.replaceChildren(
        ...data.slots.map((s) => {
          const label = document.createElement('label');
          label.className = 'slot';
          const input = document.createElement('input');
          input.type = 'radio';
          input.name = 'time';
          input.value = s.time;
          input.disabled = !s.available;
          if (s.time === preselectTime && s.available) input.checked = true;
          if (s === data.slots[0]) input.id = 'bf-time';
          const span = document.createElement('span');
          span.textContent = s.time;
          if (!s.available) span.setAttribute('aria-label', `${s.time} – зает`);
          label.append(input, span);
          return label;
        }),
      );
    } catch (err) {
      if (req !== slotsRequest) return;
      const e = err as ApiError;
      if (e.fields?.date) setError('date', e.fields.date);
      renderSlotsMessage(e.fields?.date ? 'Избери друга дата.' : e.message);
    }
  }

  dateInput.addEventListener('change', () => void loadSlots(dateInput.value));
  // Availability depends on the procedure length, so refresh the slots when the service changes
  // and keep the chosen time if it still fits.
  serviceSelect.addEventListener('change', () => {
    const checked = form.querySelector<HTMLInputElement>('input[name="time"]:checked');
    if (dateInput.value) void loadSlots(dateInput.value, checked?.value);
  });

  form.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name && t.getAttribute('aria-invalid') === 'true') setError(t.name, '');
    if (t.name === 'time') setError('time', '');
  });

  function values(): BookingFormValues {
    const data = new FormData(form!);
    return {
      name: String(data.get('name') ?? ''),
      phone: String(data.get('phone') ?? ''),
      service: String(data.get('service') ?? ''),
      date: String(data.get('date') ?? ''),
      time: String(data.get('time') ?? ''),
      consent: data.get('consent') === 'on',
    };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.getAttribute('aria-busy') === 'true') return;
    clearErrors();
    const v = values();
    const errors = validateBooking(v);
    if (Object.keys(errors).length) {
      showErrors(errors);
      status.textContent = 'Моля, провери отбелязаните полета.';
      return;
    }
    submit.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    submitLabel.textContent = 'Изпращане…';
    try {
      const honeypot = (form.elements.namedItem('website') as HTMLInputElement).value;
      const res = await api.createBooking({
        ...v,
        name: v.name.trim(),
        ...(honeypot ? { website: honeypot } : {}),
      });
      const successText = success.querySelector<HTMLElement>('[data-success-text]');
      if (successText) {
        successText.textContent = `Заявката ти за ${shortDate(res.date ?? v.date)} от ${res.time ?? v.time} ч. е изпратена. Ще ти се обадим до 24 часа за потвърждение.`;
      }
      form.hidden = true;
      success.hidden = false;
      success.focus();
    } catch (err) {
      const e2 = err as ApiError;
      if (e2.code === 'slot_taken') await loadSlots(v.date);
      if (e2.fields && Object.keys(e2.fields).length) showErrors(e2.fields);
      status.textContent = e2.message;
    } finally {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      submitLabel.innerHTML = submitHtml;
    }
  });

  success.querySelector('[data-booking-again]')?.addEventListener('click', () => {
    form.reset();
    clearErrors();
    void loadSlots('');
    success.hidden = true;
    form.hidden = false;
    root.getElementById('bf-name')?.focus();
  });

  return {
    async preselect(date, time) {
      dateInput.value = date;
      await loadSlots(date, time);
    },
    async prefillDate(date) {
      if (dateInput.value) return;
      dateInput.value = date;
      await loadSlots(date);
    },
  };
}
