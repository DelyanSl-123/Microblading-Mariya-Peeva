/** The window "Запази час" on the home page: procedure, name, phone and e-mail for the picked hour. */
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import {
  bookAppointment,
  BOOKED_MESSAGE,
  bookingErrors,
  BookingError,
  hourLabel,
  type BookingRequest,
} from '../lib/appointments.ts';
import { longDate } from '../lib/studio-time.ts';
import { clearErrorOnInput, fieldValue, setBusy, setStatus, showFieldErrors } from './forms.ts';
import { createToasts } from './admin-toast.ts';

export interface BookingFormEvents {
  onSent: (request: BookingRequest) => void;
  /** Somebody else took the hour meanwhile. */
  onTaken: () => void;
}

export function initBookingForm(
  root: Document,
  config: SupabaseConfig,
  fetchImpl: typeof fetch,
  events: BookingFormEvents,
): { open(day: string, hour: number): void } | null {
  const dialog = root.querySelector<HTMLDialogElement>('[data-booking-dialog]');
  const form = dialog?.querySelector<HTMLFormElement>('form');
  if (!dialog || !form) return null;
  const when = dialog.querySelector<HTMLElement>('[data-booking-when]')!;
  const toasts = createToasts(root);
  let picked: { day: string; hour: number } | null = null;
  let sending = false;

  clearErrorOnInput(form);
  dialog
    .querySelectorAll('[data-booking-close]')
    .forEach((b) => b.addEventListener('click', () => dialog.close()));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending || !picked) return;
    setStatus(form, '');
    const request: BookingRequest = {
      ...picked,
      name: fieldValue(form, 'name'),
      phone: fieldValue(form, 'phone'),
      email: fieldValue(form, 'email'),
      procedure: form.querySelector<HTMLSelectElement>('[name="procedure"]')?.value ?? '',
      website: fieldValue(form, 'website'),
    };
    if (!showFieldErrors(form, bookingErrors(request))) return;
    sending = true;
    setBusy(form, true);
    try {
      await bookAppointment(config, request, fetchImpl);
      dialog.close();
      form.reset();
      toasts.show(`Часът е запазен. ${BOOKED_MESSAGE}`, 'success');
      events.onSent(request);
    } catch (err) {
      setStatus(
        form,
        err instanceof BookingError ? err.message : 'Нещо се обърка. Опитай отново след малко.',
      );
      if (err instanceof BookingError && err.taken) events.onTaken();
    } finally {
      sending = false;
      setBusy(form, false);
    }
  });

  return {
    open(day, hour) {
      picked = { day, hour };
      when.textContent = `${longDate(day)}, ${hourLabel(hour)} ч.`;
      setStatus(form, '');
      showFieldErrors(form, {});
      dialog.showModal();
    },
  };
}
