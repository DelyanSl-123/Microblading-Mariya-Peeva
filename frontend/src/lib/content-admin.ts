/**
 * Admin editing of the site content: validation that mirrors the database rules
 * (supabase/migrations/*_site_content.sql), friendly error texts and photo framing maths.
 * Pure functions only, unit-tested in test/content-admin.test.ts.
 */
import { LIMITS, type AboutContent, type FaqItem, type PriceGroup } from './site-content.ts';

const NETWORK = 'Няма връзка със сървъра. Провери интернета и опитай отново.';
const GENERIC = 'Нещо се обърка. Опитай отново след малко.';

const MESSAGES: Record<string, string> = {
  admin_only: 'Нямаш права за това действие.',
  not_authenticated: 'Сесията ти е изтекла. Влез отново.',
  text_required: 'Попълни всички задължителни полета.',
  text_too_long: 'Някой от текстовете е твърде дълъг.',
  invalid_input: 'Провери данните и опитай отново.',
  too_many: `Достигнат е максималният брой снимки (${LIMITS.photos}).`,
  not_found: 'Това вече е изтрито. Презареди страницата.',
};

/** Friendly Bulgarian text for an error from PostgREST, Storage or the content functions. */
export function contentErrorMessage(
  err: { message?: string; code?: string; name?: string; statusCode?: string } | null | undefined,
): string {
  if (!err) return GENERIC;
  const msg = err.message ?? '';
  if (MESSAGES[msg]) return MESSAGES[msg]!;
  if (err.code === 'PGRST301' || err.code === 'PGRST303' || /jwt/i.test(msg))
    return MESSAGES.not_authenticated!;
  if (/payload too large|maximum allowed size/i.test(msg))
    return 'Снимката е твърде голяма след обработката. Опитай с друга.';
  if (err.name === 'TypeError' || /fetch|network/i.test(msg)) return NETWORK;
  return GENERIC;
}

/** Field errors keyed by the field's data-field path, e.g. "groups.0.items.2.price". */
export type ContentErrors = Record<string, string>;

const REQUIRED = 'Попълни полето.';
const tooLong = (max: number) => `Най-много ${max} знака.`;

/** Same length rule as the database: trimmed, spaces collapsed (multiline keeps line breaks). */
export function cleanLength(value: string, multiline = false): number {
  const v = multiline
    ? value
        .replace(/\r\n?/g, '\n')
        .replace(/[  ]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
    : value.replace(/\s+/g, ' ');
  return v.trim().length;
}

function check(
  errors: ContentErrors,
  key: string,
  value: string,
  { min, max, multiline = false }: { min: number; max: number; multiline?: boolean },
): void {
  const n = cleanLength(value, multiline);
  if (n < min) errors[key] = REQUIRED;
  else if (n > max) errors[key] = tooLong(max);
}

export function validatePrices(groups: PriceGroup[]): ContentErrors {
  const e: ContentErrors = {};
  if (groups.length > LIMITS.priceGroups) e.list = `Най-много ${LIMITS.priceGroups} групи.`;
  groups.forEach((g, gi) => {
    check(e, `groups.${gi}.title`, g.title, { min: 1, max: LIMITS.groupTitle });
    if (g.items.length === 0) e[`groups.${gi}.items`] = 'Добави поне един ред или изтрий групата.';
    if (g.items.length > LIMITS.priceItems)
      e[`groups.${gi}.items`] = `Най-много ${LIMITS.priceItems} реда в група.`;
    g.items.forEach((it, ii) => {
      check(e, `groups.${gi}.items.${ii}.name`, it.name, { min: 1, max: LIMITS.itemName });
      check(e, `groups.${gi}.items.${ii}.price`, it.price, { min: 1, max: LIMITS.price });
    });
  });
  return e;
}

export function validateAbout(about: AboutContent): ContentErrors {
  const e: ContentErrors = {};
  check(e, 'quote', about.quote, { min: 0, max: LIMITS.quote });
  check(e, 'intro', about.intro, { min: 0, max: LIMITS.intro, multiline: true });
  if (about.points.length > LIMITS.points) e.list = `Най-много ${LIMITS.points} точки.`;
  about.points.forEach((p, i) => {
    check(e, `points.${i}.title`, p.title, { min: 1, max: LIMITS.pointTitle });
    check(e, `points.${i}.text`, p.text, { min: 0, max: LIMITS.pointText });
  });
  return e;
}

export function validateFaq(items: FaqItem[]): ContentErrors {
  const e: ContentErrors = {};
  if (items.length > LIMITS.faq) e.list = `Най-много ${LIMITS.faq} въпроса.`;
  items.forEach((f, i) => {
    check(e, `faq.${i}.question`, f.question, { min: 3, max: LIMITS.question });
    check(e, `faq.${i}.answer`, f.answer, { min: 3, max: LIMITS.answer, multiline: true });
  });
  return e;
}

export function validatePhotoAlt(alt: string): string | null {
  const n = cleanLength(alt);
  if (n < 3) return 'Напиши кратко описание (поне 3 знака).';
  if (n > LIMITS.photoAlt) return tooLong(LIMITS.photoAlt);
  return null;
}

/** Moves item `from` one step up (-1) or down (+1); returns a new array (same one if blocked). */
export function move<T>(list: T[], from: number, dir: -1 | 1): T[] {
  const to = from + dir;
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const copy = list.slice();
  [copy[from], copy[to]] = [copy[to]!, copy[from]!];
  return copy;
}

// ------------------------------------------------------------------------------ photos

export const PHOTO_SIZES = [800, 1600] as const;
/** Largest file the browser accepts before shrinking it. */
export const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
export const DEFAULT_PHOTO_ALT = 'Вежди преди и след процедура при Мария Пеева';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where a w×h photo goes in a 4:5 frame of the given width: `contain` (the whole photo, never
 * cropped – Delyan's rule) and `cover` (the blurred backdrop that fills the rest).
 */
export function framePhoto(
  w: number,
  h: number,
  frameWidth: number,
): { width: number; height: number; contain: Rect; cover: Rect } {
  const width = frameWidth;
  const height = Math.round((frameWidth * 5) / 4);
  const fit = (scale: number): Rect => {
    const sw = w * scale;
    const sh = h * scale;
    return { x: (width - sw) / 2, y: (height - sh) / 2, w: sw, h: sh };
  };
  return {
    width,
    height,
    contain: fit(Math.min(width / w, height / h)),
    cover: fit(Math.max(width / w, height / h)),
  };
}

/** Random Storage name for a new upload: uploads/<32 hex>. */
export function newUploadPath(random: () => string = () => crypto.randomUUID()): string {
  return `uploads/${random().replace(/-/g, '').toLowerCase()}`;
}
