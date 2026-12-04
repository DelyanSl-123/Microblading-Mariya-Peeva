/** Date/time helpers for the studio's wall clock (Europe/Sofia), independent of the visitor's zone. */
export const STUDIO_TZ = 'Europe/Sofia';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: STUDIO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "2026-12-03T07:00:00+00:00" -> { date: "2026-12-03", time: "09:00" } in Sofia time. */
export function studioDateTime(iso: string): { date: string; time: string } {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const noon = (date: string) => new Date(`${date}T12:00:00Z`);

const longFmt = new Intl.DateTimeFormat('bg-BG', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const monthFmt = new Intl.DateTimeFormat('bg-BG', { timeZone: 'UTC', month: 'long' });

/** "2026-12-03" -> "четвъртък, 3 декември" */
export function longDate(date: string): string {
  return longFmt.format(noon(date)).replace(/ г\.$/, '');
}

/** "2026-12" -> "декември 2026" */
export function monthTitle(month: string): string {
  return `${monthFmt.format(noon(`${month}-01`))} ${month.slice(0, 4)}`;
}

/** "2026-12" + 1 -> "2027-01" */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Cells of a Monday-first month grid: ISO dates, `null` for padding before the 1st. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday = 0
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  return cells;
}

/** "1 свободен час" / "4 свободни часа" */
export function freeSlotsLabel(n: number): string {
  return n === 1 ? '1 свободен час' : `${n} свободни часа`;
}

/** The day Maria started practising; each anniversary adds one year of experience. */
export const CAREER_START = '2022-12-04';

/** Whole years from `start` (YYYY-MM-DD) to the Sofia calendar date of `now`. */
export function yearsSince(start: string, now: Date = new Date()): number {
  const today = studioDateTime(now.toISOString()).date;
  // 'MM-DD' strings compare correctly as text.
  const beforeAnniversary = today.slice(5) < start.slice(5);
  return Math.max(
    0,
    Number(today.slice(0, 4)) - Number(start.slice(0, 4)) - (beforeAnniversary ? 1 : 0),
  );
}
