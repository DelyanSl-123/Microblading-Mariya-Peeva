/**
 * Work days: small helpers of the two calendars. The hours and the bookings are in
 * appointments.ts; the rules are enforced in the database.
 */
import { monthGrid } from './studio-time.ts';

/** Months the calendars can page ahead (the database shows up to 200 days). */
export const MONTHS_AHEAD = 5;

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
