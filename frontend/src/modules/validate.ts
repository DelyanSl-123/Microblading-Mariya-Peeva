/**
 * Client-side validation mirrors the server rules for fast feedback.
 * The server remains the source of truth and validates everything again.
 */
export interface BookingFormValues {
  name: string;
  phone: string;
  service: string;
  date: string;
  time: string;
  consent: boolean;
}

export const NAME_RE = /^[\p{L}][\p{L}\p{M} .'\-’]*$/u;

export function isValidBgPhone(raw: string): boolean {
  const compact = raw.replace(/[\s\-().\/]/g, '');
  let national: string;
  if (compact.startsWith('+359')) national = compact.slice(4);
  else if (compact.startsWith('00359')) national = compact.slice(5);
  else if (compact.startsWith('0')) national = compact.slice(1);
  else return false;
  return /^(8[7-9]\d{7}|[2-9]\d{7,8})$/.test(national);
}

export function validateBooking(v: BookingFormValues): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = v.name.replace(/\s+/g, ' ').trim();
  if (!name) errors.name = 'Моля, въведи име.';
  else if (name.length < 2) errors.name = 'Името трябва да е поне 2 символа.';
  else if (name.length > 80) errors.name = 'Името трябва да е до 80 символа.';
  else if (!NAME_RE.test(name))
    errors.name = 'Името може да съдържа само букви, интервал, тире и апостроф.';

  if (!v.phone.trim()) errors.phone = 'Моля, въведи телефон.';
  else if (!isValidBgPhone(v.phone))
    errors.phone = 'Въведи валиден български номер, напр. 0888 123 456.';

  if (!v.service) errors.service = 'Моля, избери услуга.';
  if (!v.date) errors.date = 'Моля, избери дата.';
  else if (new Date(`${v.date}T12:00:00Z`).getUTCDay() === 0)
    errors.date = 'В неделя студиото почива. Избери друг ден.';
  if (!v.time) errors.time = 'Моля, избери свободен час.';
  if (!v.consent) errors.consent = 'Нужно е съгласие за обработка на данните.';
  return errors;
}
