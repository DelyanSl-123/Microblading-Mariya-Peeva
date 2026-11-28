/**
 * Appointment slot rules (all dates/times are studio-local, Europe/Sofia).
 * - Working days: Monday–Saturday (Sunday closed)
 * - Fixed daily start times (see SLOT_TIMES)
 * - Bookable window: from tomorrow up to BOOKING_HORIZON_DAYS ahead
 */
export const SLOT_TIMES = ['09:00', '10:30', '13:00', '15:30', '17:00'] as const;
export type SlotTime = (typeof SLOT_TIMES)[number];
export const BOOKING_HORIZON_DAYS = 60;
export const STUDIO_TIME_ZONE = 'Europe/Sofia';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in the studio time zone as YYYY-MM-DD. */
export function studioToday(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: STUDIO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Parses a strict YYYY-MM-DD string into a UTC date, or null if it is not a real calendar date. */
export function parseIsoDate(value: string): Date | null {
  if (!ISO_DATE.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null;
  return d;
}

export function addDays(isoDate: string, days: number): string {
  const d = parseIsoDate(isoDate);
  if (!d) throw new Error(`Invalid date: ${isoDate}`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isSunday(isoDate: string): boolean {
  return parseIsoDate(isoDate)?.getUTCDay() === 0;
}

export type DateCheck =
  { ok: true } | { ok: false; reason: 'invalid' | 'past' | 'too_far' | 'closed' };

/** Validates that a date can be booked relative to `today` (studio-local). */
export function checkBookableDate(isoDate: string, today: string = studioToday()): DateCheck {
  if (!parseIsoDate(isoDate)) return { ok: false, reason: 'invalid' };
  if (isoDate <= today) return { ok: false, reason: 'past' };
  if (isoDate > addDays(today, BOOKING_HORIZON_DAYS)) return { ok: false, reason: 'too_far' };
  if (isSunday(isoDate)) return { ok: false, reason: 'closed' };
  return { ok: true };
}

export function isSlotTime(value: string): value is SlotTime {
  return (SLOT_TIMES as readonly string[]).includes(value);
}

/** Studio closing time: an appointment must end by then. */
export const CLOSING_TIME = '19:00';
/** Duration used when the visitor has not chosen a service yet. */
export const DEFAULT_DURATION_MINUTES = 30;

export interface Appointment {
  time: string;
  durationMinutes: number;
}

export function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * A slot is free when an appointment of `durationMinutes` starting at `time`
 * ends by closing time and does not overlap any existing appointment.
 */
export function isSlotFree(
  time: string,
  durationMinutes: number,
  existing: readonly Appointment[],
): boolean {
  const start = toMinutes(time);
  const end = start + durationMinutes;
  if (end > toMinutes(CLOSING_TIME)) return false;
  return existing.every((a) => {
    const s = toMinutes(a.time);
    return end <= s || start >= s + a.durationMinutes;
  });
}

/** Slot times still free for an appointment of the given duration. */
export function freeSlots(durationMinutes: number, existing: readonly Appointment[]): SlotTime[] {
  return SLOT_TIMES.filter((t) => isSlotFree(t, durationMinutes, existing));
}
