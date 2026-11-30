/**
 * Client care in "Моят профил": splits a client's bookings into upcoming / history, finds the
 * last procedure and works out the correction or yearly refresh reminder. Pure functions, so the
 * rules are unit-tested without a browser.
 */
import type { MyBooking } from './booking-api.ts';
import { studioDateTime } from './studio-time.ts';

/** Procedures that get a correction (the correction is included in their price). */
export const PROCEDURE_SERVICES = new Set([
  'microblading',
  'powder-brows',
  'combo-brows',
  'aquarelle-lips',
  'eyeliner',
]);

/**
 * Correction window after a procedure, in days (the FAQ on the home page says "след 4–6
 * седмици"), and the yearly refresh after the last care visit.
 */
export const CORRECTION_FROM_DAYS = 28;
export const CORRECTION_TO_DAYS = 42;
export const REFRESH_AFTER_MONTHS = 12;
/** The refresh reminder turns into "time to book" this many days before it is due. */
export const REFRESH_LEAD_DAYS = 30;

const ACTIVE = new Set(['pending', 'confirmed']);

const time = (b: MyBooking) => new Date(b.starts_at).getTime();

export interface SplitBookings {
  /** Future pending / confirmed bookings, soonest first. */
  upcoming: MyBooking[];
  /** Completed procedures, newest first. */
  history: MyBooking[];
  /** Cancelled bookings and past ones that were never marked as carried out, newest first. */
  other: MyBooking[];
}

export function splitBookings(rows: MyBooking[], now: Date = new Date()): SplitBookings {
  const t = now.getTime();
  const byNewest = [...rows].sort((a, b) => time(b) - time(a));
  return {
    upcoming: rows
      .filter((b) => ACTIVE.has(b.status) && time(b) > t)
      .sort((a, b) => time(a) - time(b)),
    history: byNewest.filter((b) => b.status === 'completed'),
    other: byNewest.filter(
      (b) => b.status === 'cancelled' || (ACTIVE.has(b.status) && time(b) <= t),
    ),
  };
}

/** The most recent completed booking, or null. */
export function lastProcedure(rows: MyBooking[]): MyBooking | null {
  return splitBookings(rows).history[0] ?? null;
}

/** "2026-12-03" + 5 -> "2026-12-08" (calendar days, no time zone drift). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026-01-31" + 1 month -> "2026-02-28" (clamped to the month's last day). */
export function addMonthsToDate(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const out = new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)));
  return out.toISOString().slice(0, 10);
}

const studioDate = (iso: string) => studioDateTime(iso).date;

export type CareReminder =
  /** Correction window not open yet. */
  | { kind: 'correction-soon'; procedure: MyBooking; from: string; to: string }
  /** Inside the 4–6 week window. */
  | { kind: 'correction-due'; procedure: MyBooking; from: string; to: string }
  /** The window has passed and no correction was booked. */
  | { kind: 'correction-late'; procedure: MyBooking; from: string; to: string }
  /** A correction is booked (pending / confirmed). */
  | { kind: 'correction-booked'; procedure: MyBooking; booking: MyBooking }
  /** Correction done: the yearly refresh is some time away. */
  | { kind: 'refresh-later'; since: MyBooking; due: string }
  /** The yearly refresh is due within REFRESH_LEAD_DAYS or overdue. */
  | { kind: 'refresh-due'; since: MyBooking; due: string }
  /** A refresh is booked. */
  | { kind: 'refresh-booked'; since: MyBooking; booking: MyBooking };

/**
 * The reminder to show, or null when the client has no completed procedure yet.
 * Rules: after the latest completed procedure (PROCEDURE_SERVICES) a correction is due in
 * 4–6 weeks; once a correction (or refresh) after it is completed, the next reminder is the
 * yearly refresh 12 months after the latest care visit.
 */
export function careReminder(rows: MyBooking[], now: Date = new Date()): CareReminder | null {
  const t = now.getTime();
  const today = studioDate(now.toISOString());
  const completed = rows.filter((b) => b.status === 'completed').sort((a, b) => time(b) - time(a));
  const procedure = completed.find((b) => PROCEDURE_SERVICES.has(b.service));
  if (!procedure) return null;

  const after = (b: MyBooking, since: MyBooking) => time(b) > time(since);
  const correctionDone = completed.find(
    (b) => (b.service === 'correction' || b.service === 'refresh') && after(b, procedure),
  );

  if (!correctionDone) {
    const booked = rows
      .filter(
        (b) =>
          b.service === 'correction' && ACTIVE.has(b.status) && after(b, procedure) && time(b) > t,
      )
      .sort((a, b) => time(a) - time(b))[0];
    if (booked) return { kind: 'correction-booked', procedure, booking: booked };
    const done = studioDate(procedure.starts_at);
    const from = addDays(done, CORRECTION_FROM_DAYS);
    const to = addDays(done, CORRECTION_TO_DAYS);
    const kind =
      today < from ? 'correction-soon' : today <= to ? 'correction-due' : 'correction-late';
    return { kind, procedure, from, to };
  }

  // Correction done: count the yearly refresh from the latest care visit of any kind.
  const since = completed[0]!;
  const booked = rows
    .filter(
      (b) =>
        (b.service === 'refresh' || PROCEDURE_SERVICES.has(b.service)) &&
        ACTIVE.has(b.status) &&
        time(b) > t,
    )
    .sort((a, b) => time(a) - time(b))[0];
  if (booked) return { kind: 'refresh-booked', since, booking: booked };
  const due = addMonthsToDate(studioDate(since.starts_at), REFRESH_AFTER_MONTHS);
  const kind = today >= addDays(due, -REFRESH_LEAD_DAYS) ? 'refresh-due' : 'refresh-later';
  return { kind, since, due };
}

// ------------------------------------------------------------------------- saved preferences

export interface Preferences {
  brow_shape: string | null;
  color_tone: string | null;
  preferred_time: string | null;
  contact_channel: string | null;
  allergies: string;
  notes: string;
  reminders: boolean;
}

export const EMPTY_PREFERENCES: Preferences = {
  brow_shape: null,
  color_tone: null,
  preferred_time: null,
  contact_channel: null,
  allergies: '',
  notes: '',
  reminders: true,
};

/** Allowed values – must match the CHECK constraints in the client care migration. */
export const PREFERENCE_OPTIONS = {
  brow_shape: {
    natural: 'Естествена, следва моята',
    'soft-arch': 'Мека дъга',
    straight: 'Права',
    'high-arch': 'Изразена дъга',
    unsure: 'Не съм сигурна – ще решим заедно',
  },
  color_tone: {
    light: 'По-светъл',
    medium: 'Среден',
    dark: 'По-тъмен',
    unsure: 'Ще решим заедно',
  },
  preferred_time: {
    morning: 'Сутрин (до 12:00)',
    afternoon: 'След обяд (12–16 ч.)',
    evening: 'Следобед и вечер (след 16 ч.)',
    any: 'Без значение',
  },
  contact_channel: {
    phone: 'Обаждане',
    sms: 'SMS',
    viber: 'Viber',
    email: 'Имейл',
  },
} as const satisfies Record<string, Record<string, string>>;

export type PreferenceChoice = keyof typeof PREFERENCE_OPTIONS;

export const TEXT_LIMIT = 500;

/** Reads and validates the preferences form values; returns the row or field errors. */
export function parsePreferences(values: Record<string, string | boolean | undefined>): {
  value: Preferences;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};
  const choice = (name: PreferenceChoice): string | null => {
    const v = String(values[name] ?? '');
    if (!v) return null;
    if (!(v in PREFERENCE_OPTIONS[name])) {
      errors[name] = 'Избери от списъка.';
      return null;
    }
    return v;
  };
  const text = (name: 'allergies' | 'notes'): string => {
    const v = String(values[name] ?? '').trim();
    if (v.length > TEXT_LIMIT) errors[name] = `Най-много ${TEXT_LIMIT} знака (сега ${v.length}).`;
    return v;
  };
  return {
    value: {
      brow_shape: choice('brow_shape'),
      color_tone: choice('color_tone'),
      preferred_time: choice('preferred_time'),
      contact_channel: choice('contact_channel'),
      allergies: text('allergies'),
      notes: text('notes'),
      reminders: values.reminders === true || values.reminders === 'on',
    },
    errors,
  };
}

/** Short human summary of saved preferences for the admin, e.g. "Мека дъга · Среден". */
export function preferencesSummary(p: Partial<Preferences> | null | undefined): string[] {
  if (!p) return [];
  const out: string[] = [];
  const add = (label: string, name: PreferenceChoice) => {
    const v = p[name];
    const options = PREFERENCE_OPTIONS[name] as Record<string, string>;
    if (v && options[v]) out.push(`${label}: ${options[v]}`);
  };
  add('Форма', 'brow_shape');
  add('Нюанс', 'color_tone');
  add('Удобно време', 'preferred_time');
  add('Връзка', 'contact_channel');
  if (p.notes) out.push(`Пожелания: ${p.notes}`);
  return out;
}
