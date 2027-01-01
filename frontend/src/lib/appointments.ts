/**
 * Booking by the hour: what the home page offers and sends, and what the admin page shows.
 * The rules are enforced in the database (supabase/migrations/*_appointments.sql); the checks
 * here only give quick feedback.
 */
import { normalizePhone } from './consultation.ts';
import { CONTACTS, studioAddress } from './contacts.ts';
import { longDate, studioDateTime } from './studio-time.ts';
import type { SupabaseConfig } from './supabase-config.ts';

/** First and last start of a visit; the same numbers are in first_/last_work_hour() in the database. */
export const FIRST_HOUR = 10;
export const LAST_HOUR = 18;
export const WORK_HOURS: readonly number[] = Array.from(
  { length: LAST_HOUR - FIRST_HOUR + 1 },
  (_, i) => FIRST_HOUR + i,
);
/** How long a visit is in the Google Calendar. */
export const VISIT_MINUTES = 60;
export const NAME_MAX = 100;

/** 9 → "09:00" */
export const hourLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

export class BookingError extends Error {
  constructor(
    message: string,
    /** The hour is gone: the free hours have to be read again. */
    readonly taken = false,
  ) {
    super(message);
  }
}

const NETWORK = 'Няма връзка със сървъра. Провери интернета и опитай отново.';
const GENERIC = 'Нещо се обърка. Опитай отново след малко.';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isHour = (h: unknown): h is number => Number.isInteger(h) && Number(h) >= 0 && Number(h) < 24;
const hoursOf = (raw: unknown): number[] =>
  Array.isArray(raw) ? raw.filter(isHour).sort((a, b) => a - b) : [];

// ------------------------------------------------------------------------------ home page

/** Work day → hours that can still be booked (an empty list when the day is full). */
export type OpenHours = Map<string, number[]>;

export function parseOpenHours(data: unknown): OpenHours {
  const out: OpenHours = new Map();
  if (Array.isArray(data))
    for (const row of data as ({ day?: unknown; hours?: unknown } | null)[])
      if (typeof row?.day === 'string' && ISO_DATE.test(row.day))
        out.set(row.day, hoursOf(row.hours));
  return out;
}

async function post(
  config: SupabaseConfig,
  fn: string,
  body: object,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; body: unknown }> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: config.key,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new BookingError(NETWORK);
  }
  return { ok: res.ok, body: await res.json().catch(() => null) };
}

export async function fetchOpenHours(
  config: SupabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<OpenHours> {
  const { ok, body } = await post(config, 'list_open_hours', {}, fetchImpl);
  if (!ok || !Array.isArray(body)) throw new BookingError(GENERIC);
  return parseOpenHours(body);
}

export interface BookingRequest {
  day: string;
  hour: number;
  name: string;
  phone: string;
  email: string;
  /** Name of a procedure of the site; empty = not decided yet. */
  procedure: string;
  /** Hidden field, filled in only by bots. */
  website: string;
}

const EMAIL = /^[^@\s<>"',;:()]+@[^@\s<>"',;:()]+\.[^@\s<>"',;:().]{2,}$/;

/** Field → text for the visitor; empty when everything is fine. */
export function bookingErrors(r: Pick<BookingRequest, 'name' | 'phone' | 'email'>) {
  const errors: Record<string, string> = {};
  const name = r.name.trim().replace(/\s+/g, ' ');
  const email = r.email.trim();
  if (!name) errors.name = 'Въведи име и фамилия.';
  else if (!name.includes(' ')) errors.name = 'Въведи и фамилията си.';
  else if (name.length > NAME_MAX) errors.name = `Името може да е най-много ${NAME_MAX} знака.`;
  else if (/[<>]/.test(name)) errors.name = 'Името не може да съдържа < и >.';
  if (!r.phone.trim()) errors.phone = 'Въведи телефон.';
  else if (!normalizePhone(r.phone)) errors.phone = 'Въведи валиден телефон, напр. 0888 123 456.';
  if (!email) errors.email = 'Въведи имейл.';
  else if (email.length > 254 || !EMAIL.test(email))
    errors.email = 'Въведи валиден имейл, напр. ime@example.com.';
  return errors;
}

/** Shown after "Часът е запазен." once the hour is taken (the client's text, 31 Dec). */
export const BOOKED_MESSAGE =
  'За окончателното му потвърждение ще се свържем с Вас по телефон или Viber.';

const BOOK_MESSAGES: Record<string, string> = {
  invalid_name: 'Въведи име и фамилия.',
  invalid_phone: 'Телефонът не е валиден. Провери го и опитай отново.',
  invalid_email: 'Имейлът не е валиден. Провери го и опитай отново.',
  invalid_procedure:
    'Тази процедура вече не е в списъка. Избери друга или „Още не знам“ и опитай отново.',
  hour_taken: 'Този час току-що беше зает. Затвори формата и избери друг.',
  too_many_requests: `Вече имаш няколко заявки за час. За още един се обади на ${CONTACTS.phoneDisplay}.`,
  bookings_full: `В момента не можем да приемем повече заявки онлайн. Обади се на ${CONTACTS.phoneDisplay}.`,
};

/** Takes the hour; throws BookingError with a text for the visitor when it cannot. */
export async function bookAppointment(
  config: SupabaseConfig,
  r: BookingRequest,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const { ok, body } = await post(
    config,
    'book_appointment',
    {
      p_day: r.day,
      p_hour: r.hour,
      p_name: r.name,
      p_phone: r.phone,
      p_email: r.email,
      p_website: r.website,
      ...(r.procedure ? { p_procedure: r.procedure } : {}),
    },
    fetchImpl,
  );
  if (ok) return;
  const code = (body as { message?: string } | null)?.message ?? '';
  throw new BookingError(BOOK_MESSAGES[code] ?? GENERIC, code === 'hour_taken');
}

// ------------------------------------------------------------------------------ admin: hours

export interface DayHours {
  hours: number[];
  /** Pending or confirmed: cannot be closed. */
  booked: number[];
}

export function parseWorkHours(data: unknown): Map<string, DayHours> {
  const out = new Map<string, DayHours>();
  if (Array.isArray(data))
    for (const row of data as ({ day?: unknown; hours?: unknown; booked?: unknown } | null)[])
      if (typeof row?.day === 'string' && ISO_DATE.test(row.day))
        out.set(row.day, { hours: hoursOf(row.hours), booked: hoursOf(row.booked) });
  return out;
}

// ------------------------------------------------------------------------------ admin: list

export type Decision = 'confirmed' | 'rejected' | 'cancelled';
export type AppointmentStatus = 'pending' | Decision;

export interface Appointment {
  id: string;
  createdAt: string;
  startsAt: string;
  name: string;
  phone: string;
  email: string;
  /** Empty when the client has not decided. */
  procedure: string;
  status: AppointmentStatus;
  seen: boolean;
  /** The last decision reached the client's e-mail and the Google Calendar. */
  notified: boolean;
}

const STATUSES: readonly string[] = ['pending', 'confirmed', 'rejected', 'cancelled'];
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The answer of admin_list_appointments(); broken rows are left out. */
export function parseAppointments(data: unknown): Appointment[] {
  if (!Array.isArray(data)) return [];
  return (data as (Record<string, unknown> | null)[]).flatMap((r) => {
    if (!r || !text(r.id) || !STATUSES.includes(text(r.status))) return [];
    if (Number.isNaN(Date.parse(text(r.startsAt)))) return [];
    return [
      {
        id: text(r.id),
        createdAt: text(r.createdAt),
        startsAt: text(r.startsAt),
        name: text(r.name),
        phone: text(r.phone),
        email: text(r.email),
        procedure: text(r.procedure),
        status: r.status as AppointmentStatus,
        seen: r.seen === true,
        notified: r.notified === true,
      },
    ];
  });
}

export const isUpcoming = (a: Appointment, now: number): boolean => Date.parse(a.startsAt) > now;
/** Takes an hour that is still to come. */
export const isActive = (a: Appointment, now: number): boolean =>
  isUpcoming(a, now) && (a.status === 'pending' || a.status === 'confirmed');

/** Coming visits, the nearest first; then the past, refused and cancelled ones, the latest first. */
export function splitAppointments(list: Appointment[], now: number) {
  const byTime = (a: Appointment, b: Appointment) =>
    Date.parse(a.startsAt) - Date.parse(b.startsAt);
  return {
    active: list.filter((a) => isActive(a, now)).sort(byTime),
    old: list.filter((a) => !isActive(a, now)).sort((a, b) => byTime(b, a)),
  };
}

/** "четвъртък, 31 декември, 10:00 ч." */
export function whenLabel(startsAt: string): string {
  const { date, time } = studioDateTime(startsAt);
  return `${longDate(date)}, ${time} ч.`;
}

export function statusLabel(a: Appointment, now: number): string {
  if (a.status === 'pending') return isUpcoming(a, now) ? 'Чака потвърждение' : 'Без отговор';
  if (a.status === 'confirmed') return isUpcoming(a, now) ? 'Потвърден' : 'Минал';
  return 'Отказан';
}

const ADMIN_MESSAGES: Record<string, string> = {
  admin_only: 'Нямаш права за това действие.',
  not_found: 'Този час вече е изтрит.',
  too_late: 'Този час вече е минал.',
  already_decided: 'Този час вече е обработен от друго устройство. Списъкът е обновен.',
  still_active: 'Предстоящ час първо се отказва, за да получи клиентката имейл.',
  has_bookings: 'За този ден има запазени часове. Първо ги откажи в „Запазени часове“.',
  invalid_input: 'Избери поне един час.',
  invalid_url:
    'Адресът трябва да започва с https://script.google.com/macros/s/ и да завършва на /exec.',
  date_out_of_range: 'Може да отбелязваш дни от днес до една година напред.',
};

export function appointmentErrorMessage(
  err: { message?: string; code?: string } | null | undefined,
): string {
  const msg = err?.message ?? '';
  if (ADMIN_MESSAGES[msg]) return ADMIN_MESSAGES[msg]!;
  if (err?.code === 'PGRST301' || err?.code === 'PGRST303' || /jwt/i.test(msg))
    return 'Сесията ти е изтекла. Влез отново.';
  if (/fetch|network/i.test(msg)) return NETWORK;
  return GENERIC;
}

// ------------------------------------------------------------------------------ e-mail + calendar

export interface Delivery {
  id: string;
  status: Decision;
  start: string;
  end: string;
  mail: { to: string; subject: string; text: string; html: string };
  /** The event to write; null = take it out of the calendar. */
  event: { title: string; description: string; location: string } | null;
}

const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** What the Google script has to do for a decided appointment. */
export function deliveryFor(a: Appointment, status: Decision, siteUrl: string): Delivery {
  const when = whenLabel(a.startsAt);
  const place = [CONTACTS.studio.name, studioAddress()].filter(Boolean).join(', ');
  const again = `Можеш да избереш друг час на ${siteUrl}#booking или да се обадиш на ${CONTACTS.phoneDisplay}.`;
  const subject = {
    confirmed: `Часът ти е потвърден: ${when}`,
    rejected: `Часът за ${when} не е потвърден`,
    cancelled: `Часът ти за ${when} е отказан`,
  }[status];
  const procedure = a.procedure ? `Процедура: ${a.procedure}` : '';
  const lines = {
    confirmed: [
      `Часът ти при Мария Пеева е потвърден: ${when}`,
      procedure,
      place ? `Адрес: ${place}` : '',
      `Ако не можеш да дойдеш, обади се на ${CONTACTS.phoneDisplay}.`,
    ],
    rejected: [`За съжаление не можем да потвърдим часа, който избра: ${when}`, again],
    cancelled: [`За съжаление се наложи да откажем часа ти: ${when}`, 'Извиняваме се!', again],
  }[status].filter(Boolean);
  const all = [`Здравей, ${a.name}!`, ...lines, 'Mariya Peeva PMU Studio'];
  return {
    id: a.id,
    status,
    start: new Date(a.startsAt).toISOString(),
    end: new Date(Date.parse(a.startsAt) + VISIT_MINUTES * 60_000).toISOString(),
    mail: {
      to: a.email,
      subject,
      text: all.join('\n\n'),
      html: all.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n'),
    },
    event:
      status === 'confirmed'
        ? {
            title: [a.name, a.procedure].filter(Boolean).join(' – '),
            description: [
              procedure,
              `Телефон: ${a.phone}`,
              `Имейл: ${a.email}`,
              'Запазен от сайта.',
            ]
              .filter(Boolean)
              .join('\n'),
            location: place,
          }
        : null,
  };
}
