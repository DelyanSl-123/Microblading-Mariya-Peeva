/**
 * Booking data access. The public calendar is read with a plain fetch (no SDK download on the
 * home page); everything that needs a signed-in user goes through the Supabase SDK. What a user
 * may see or change is enforced in the database (see supabase/migrations/*_bookings.sql).
 */
import type { SupabaseConfig } from './supabase-config.ts';

export interface FreeSlot {
  slot_id: number;
  starts_at: string;
}

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';

export interface MyBooking {
  id: number;
  starts_at: string;
  service: string;
  note: string;
  status: BookingStatus;
  created_at: string;
  /** Written by the admin when the procedure is carried out. */
  procedure_notes?: string;
  completed_at?: string | null;
}

/** open = bookable, blocked = shown as busy, review = a client cancelled a confirmed time. */
export type SlotState = 'open' | 'blocked' | 'review';

export interface ScheduleRow {
  slot_id: number;
  starts_at: string;
  slot_state: SlotState;
  booking_id: number | null;
  status: BookingStatus | null;
  service: string | null;
  note: string | null;
  client_name: string | null;
  client_phone: string | null;
  client_email: string | null;
  booked_at: string | null;
  client_preferences?: Record<string, unknown> | null;
}

/** A booking that already started – to be marked as carried out, or completed. */
export interface ProcedureRow {
  booking_id: number;
  starts_at: string;
  status: BookingStatus;
  service: string;
  note: string;
  procedure_notes: string;
  completed_at: string | null;
  client_name: string | null;
  client_phone: string | null;
  client_email: string | null;
  client_preferences: Record<string, unknown> | null;
}

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Чака потвърждение',
  confirmed: 'Потвърден',
  cancelled: 'Отказан',
  completed: 'Проведена',
};

export const SLOT_STATE_LABELS: Record<SlotState, string> = {
  open: 'Свободен',
  blocked: 'Зает',
  review: 'Отказан от клиентката',
};

export class BookingError extends Error {
  constructor(
    message: string,
    public code = 'unknown',
  ) {
    super(message);
  }
}

const NETWORK = 'Няма връзка със сървъра. Провери интернета и опитай отново.';
const GENERIC = 'Нещо се обърка. Опитай отново след малко.';

const MESSAGES: Record<string, string> = {
  slot_taken: 'Този час току-що беше зает. Моля, избери друг.',
  slot_in_past: 'Този час вече не може да се запази. Моля, избери друг.',
  slot_not_found: 'Този час вече не е свободен. Моля, избери друг.',
  too_many_bookings:
    'Имаш 3 активни заявки. Откажи някоя от „Моят профил“ или се обади, за да запазиш още.',
  not_authenticated: 'Сесията ти е изтекла. Влез отново в профила си.',
  admin_only: 'Нямаш права за това действие.',
  slot_has_booking: 'Този час има активна резервация. Първо я откажи.',
  date_out_of_range: 'Избери дата от днес до 120 дни напред.',
  too_many_times: 'Добави най-много 24 часа наведнъж.',
  invalid_input: 'Избери дата и поне един час (кръгли минути, напр. 09:30).',
  invalid_transition: 'Статусът вече е променен. Обнови страницата.',
  booking_not_found: 'Резервацията не е намерена или вече е отказана.',
  not_started_yet: 'Процедурата още не е започнала – отбележи я след часа.',
};

/** Friendly Bulgarian text for an error from PostgREST / the booking functions. */
export function bookingErrorMessage(
  err: { message?: string; code?: string; name?: string } | null | undefined,
): string {
  if (!err) return GENERIC;
  const msg = err.message ?? '';
  if (MESSAGES[msg]) return MESSAGES[msg]!;
  if (err.code === 'PGRST301' || err.code === 'PGRST303' || /jwt/i.test(msg))
    return MESSAGES.not_authenticated!;
  if (err.code === '23514' || err.code === '22P02') return 'Провери въведените данни.';
  if (err.name === 'TypeError' || /fetch|network/i.test(msg)) return NETWORK;
  return GENERIC;
}

/** Free slots for the public calendar (anonymous; returns start times only). */
export async function fetchFreeSlots(
  config: SupabaseConfig,
  range: { from?: string; to?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<FreeSlot[]> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/rest/v1/rpc/free_slots`, {
      method: 'POST',
      headers: {
        apikey: config.key,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ p_from: range.from ?? null, p_to: range.to ?? null }),
    });
  } catch {
    throw new BookingError(NETWORK, 'network');
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok || !Array.isArray(body))
    throw new BookingError(bookingErrorMessage(body as { message?: string }), 'http');
  return body as FreeSlot[];
}
