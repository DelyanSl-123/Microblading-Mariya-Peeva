const SHORT_DAYS = ['Нед.', 'Пон.', 'Вт.', 'Ср.', 'Четв.', 'Пет.', 'Съб.'];
const MONTHS_SHORT = [
  'ян.',
  'февр.',
  'март',
  'апр.',
  'май',
  'юни',
  'юли',
  'авг.',
  'септ.',
  'окт.',
  'ноем.',
  'дек.',
];

function parts(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`);
}

/** "2026-12-03" -> "Четв." */
export function shortWeekday(iso: string): string {
  return SHORT_DAYS[parts(iso).getUTCDay()]!;
}

/** "2026-12-03" -> "3 дек." */
export function shortDate(iso: string): string {
  const d = parts(iso);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

/** Text for the sticky bar: tomorrow -> "утре 10:30", otherwise "Четв. 10:30" (within a week) or "3 дек. 10:30". */
export function slotLabel(date: string, time: string, today: string): string {
  const diffDays = Math.round((parts(date).getTime() - parts(today).getTime()) / 86_400_000);
  if (diffDays === 1) return `утре ${time}`;
  if (diffDays > 1 && diffDays < 7) return `${shortWeekday(date)} ${time}`;
  return `${shortDate(date)} ${time}`;
}

/** Today in the studio time zone (Europe/Sofia) as YYYY-MM-DD – matches the server's rules. */
export function studioToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Local date as YYYY-MM-DD. */
export function isoLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = parts(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
