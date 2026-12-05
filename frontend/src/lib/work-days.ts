/**
 * Work days: the only booking data left on the site. Visitors see the days Maria works and
 * book by phone; the admin marks the days. Rules are enforced in the database
 * (supabase/migrations/*_work_days_phone_booking.sql); the UI only mirrors them.
 */
import type { SupabaseConfig } from './supabase-config.ts';
import { monthGrid } from './studio-time.ts';

/** Months the calendars can page ahead (the database shows up to 200 days). */
export const MONTHS_AHEAD = 5;

export class WorkDaysError extends Error {}

const NETWORK = 'Няма връзка със сървъра. Провери интернета и опитай отново.';
const GENERIC = 'Нещо се обърка. Опитай отново след малко.';

const MESSAGES: Record<string, string> = {
  admin_only: 'Нямаш права за това действие.',
  not_authenticated: 'Сесията ти е изтекла. Влез отново.',
  date_out_of_range: 'Може да отбелязваш дни от днес до една година напред.',
  invalid_input: 'Избери поне един ден (най-много 62 наведнъж).',
};

/** Friendly Bulgarian text for an error from PostgREST / the work-day functions. */
export function workDaysErrorMessage(
  err: { message?: string; code?: string; name?: string } | null | undefined,
): string {
  if (!err) return GENERIC;
  const msg = err.message ?? '';
  if (MESSAGES[msg]) return MESSAGES[msg]!;
  if (err.code === 'PGRST301' || err.code === 'PGRST303' || /jwt/i.test(msg))
    return MESSAGES.not_authenticated!;
  if (err.name === 'TypeError' || /fetch|network/i.test(msg)) return NETWORK;
  return GENERIC;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Public calendar: the work days (YYYY-MM-DD), read anonymously with a plain fetch. */
export async function fetchWorkDays(
  config: SupabaseConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/rest/v1/rpc/list_work_days`, {
      method: 'POST',
      headers: {
        apikey: config.key,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: '{}',
    });
  } catch {
    throw new WorkDaysError(NETWORK);
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok || !Array.isArray(body))
    throw new WorkDaysError(workDaysErrorMessage(body as { message?: string }));
  return body.filter((d): d is string => typeof d === 'string' && ISO_DATE.test(d));
}

/** Monday–Saturday dates of `month` from `today` on – the admin's "usual week" shortcut. */
export function usualWorkDays(month: string, today: string): string[] {
  return monthGrid(month).filter(
    (d): d is string => d !== null && d >= today && new Date(`${d}T12:00:00Z`).getUTCDay() !== 0,
  );
}

/** "1 работен ден" / "12 работни дни" */
export function workDaysLabel(n: number): string {
  return n === 1 ? '1 работен ден' : `${n} работни дни`;
}
