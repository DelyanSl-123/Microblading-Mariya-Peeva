/**
 * The currency of a price in the admin price list is locked (client, 16 Dec): the admin types
 * only the amount ("249", "89–139", "от 59") and the currency stays next to it, so it can never
 * be deleted by mistake. The price is still stored as one text, e.g. "249 €".
 */

/** Currencies the price may end (or start) with; the first is used for new rows. */
export const CURRENCIES = ['€', 'лв.', 'лв', 'EUR', 'BGN', '$', 'USD', '£', 'GBP'] as const;
export const DEFAULT_CURRENCY = '€';

export interface SplitPrice {
  amount: string;
  currency: string;
  /** Where the currency is shown: "249 €" (after) or "$249" (before). */
  position: 'before' | 'after';
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Longest first, so "лв." wins over "лв".
const ALT = [...CURRENCIES]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join('|');
const AT_END = new RegExp(`\\s*(${ALT})$`, 'iu');
const AT_START = new RegExp(`^(${ALT})\\s*`, 'iu');
// Any currency typed into the amount itself; words only as whole words ("EUR", not "EURO…").
const ANYWHERE = new RegExp(`[€$£]|(?<![\\p{L}])(?:лв\\.?|EUR|BGN|USD|GBP)(?![\\p{L}])`, 'giu');

const canonical = (found: string) =>
  CURRENCIES.find((c) => c.toLowerCase() === found.toLowerCase()) ?? found;

/** "249 €" → { amount: "249", currency: "€", position: "after" }. */
export function splitPrice(value: string): SplitPrice {
  const v = value.trim();
  const end = AT_END.exec(v);
  if (end) {
    return {
      amount: stripCurrency(v.slice(0, end.index)),
      currency: canonical(end[1]!),
      position: 'after',
    };
  }
  const start = AT_START.exec(v);
  if (start) {
    return {
      amount: stripCurrency(v.slice(start[0].length)),
      currency: canonical(start[1]!),
      position: 'before',
    };
  }
  return { amount: stripCurrency(v), currency: DEFAULT_CURRENCY, position: 'after' };
}

/** The amount without any currency the admin typed into it (the locked one is added back). */
export function stripCurrency(amount: string): string {
  return amount
    .replace(ANYWHERE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** { amount: "249", currency: "€" } → "249 €"; an empty amount stays empty (required field). */
export function joinPrice(amount: string, currency: string, position: SplitPrice['position']) {
  const a = stripCurrency(amount);
  if (!a) return '';
  return position === 'before' ? `${currency}${a}` : `${a} ${currency}`;
}
