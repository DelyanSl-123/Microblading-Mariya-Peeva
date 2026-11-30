/**
 * Client-side validation for fast feedback. The database validates everything again
 * (CHECK constraints and the book_slot() function).
 */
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

/** Keeps digits, spaces and a leading + (the format the database accepts). */
export function cleanPhone(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith('+') || trimmed.startsWith('00');
  const body = trimmed
    .replace(/^(\+|00)/, '')
    .replace(/[^\d ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plus ? `+${body}` : body;
}

export interface BookingRequestValues {
  slotId: number | null;
  service: string;
  phone: string;
  note: string;
  consent: boolean;
}

export const NOTE_MAX = 500;

export function validateBookingRequest(v: BookingRequestValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!v.slotId) errors.slot = 'Моля, избери свободен час.';
  if (!v.service) errors.service = 'Моля, избери услуга.';
  if (!v.phone.trim()) errors.phone = 'Моля, въведи телефон.';
  else if (!isValidBgPhone(v.phone))
    errors.phone = 'Въведи валиден български номер, напр. 0888 123 456.';
  if (v.note.trim().length > NOTE_MAX)
    errors.note = `Бележката трябва да е до ${NOTE_MAX} символа.`;
  if (!v.consent) errors.consent = 'Нужно е съгласие за обработка на данните.';
  return errors;
}
