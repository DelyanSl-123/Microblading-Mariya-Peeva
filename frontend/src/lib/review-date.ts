/* Relative review dates ("преди 2 месеца"), shared by the build (lib/reviews.ts) and the page. */
const DAY = 24 * 60 * 60 * 1000;

export function parseReviewDate(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 ? d : null;
}

/** Whole calendar months between two dates (counts a month only once its day is reached). */
function monthsBetween(from: Date, to: Date): number {
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  return months;
}

/**
 * Relative age of a review in Bulgarian, the way Google shows it:
 * "днес", "вчера", "преди 5 дни", "преди седмица", "преди 3 седмици", "преди месец",
 * "преди 2 месеца", "преди година", "преди 2 години". null for an invalid date.
 */
export function relativeReviewDate(date: string, now: Date = new Date()): string | null {
  const d = parseReviewDate(date);
  if (!d) return null;
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const days = Math.max(0, Math.round((today.getTime() - d.getTime()) / DAY));
  const months = monthsBetween(d, today);
  if (days === 0) return 'днес';
  if (days === 1) return 'вчера';
  if (days < 7) return `преди ${days} дни`;
  if (months < 1) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? 'преди седмица' : `преди ${weeks} седмици`;
  }
  if (months < 12) return months === 1 ? 'преди месец' : `преди ${months} месеца`;
  const years = Math.floor(months / 12);
  return years === 1 ? 'преди година' : `преди ${years} години`;
}
