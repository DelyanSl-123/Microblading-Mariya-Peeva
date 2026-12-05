/** Today in the studio time zone (Europe/Sofia) as YYYY-MM-DD – matches the server's rules. */
export function studioToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
