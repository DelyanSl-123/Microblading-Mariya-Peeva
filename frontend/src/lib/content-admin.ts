/**
 * Admin editing of the site content: validation that mirrors the database rules
 * (supabase/migrations/*_site_content.sql), friendly error texts and photo framing maths.
 * Pure functions only, unit-tested in test/content-admin.test.ts.
 */
import {
  LIMITS,
  type AboutContent,
  type FaqItem,
  type HeroContent,
  type PriceGroup,
  type Procedure,
  type SectionKey,
} from './site-content.ts';
import type { Review } from './reviews.ts';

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
  return withDetail(err.code, msg);
}

/**
 * An unexpected server error keeps its code and text, so a screenshot of it tells us what
 * failed (the admin page is only seen by the owner, never by visitors).
 */
function withDetail(code: string | undefined, msg: string): string {
  const text = msg.replace(/\s+/g, ' ').trim().slice(0, 120);
  const detail = [code, text].filter(Boolean).join(': ');
  if (!detail) return GENERIC;
  return `Сървърът върна грешка (${detail}). Опитай отново, а ако се повтаря – изпрати снимка на това съобщение.`;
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

/** The hero as the admin edits it: the slogan in one field, a new line = the second line. */
export interface HeroForm {
  slogan: string;
  ctaMain: string;
  ctaAlt: string;
  yearsLabel: string;
}

/** Non-empty, trimmed lines of the slogan field. */
const sloganLines = (slogan: string): string[] =>
  slogan
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

export function heroToForm(hero: HeroContent): HeroForm {
  const { line1, line2, ...rest } = hero;
  return { slogan: line2.trim() ? `${line1}\n${line2}` : line1, ...rest };
}

export function formToHero(form: HeroForm): HeroContent {
  const [line1 = '', line2 = ''] = sloganLines(form.slogan);
  const { slogan: _slogan, ...rest } = form;
  return { line1, line2, ...rest };
}

export function validateHero(form: HeroForm): ContentErrors {
  const e: ContentErrors = {};
  const lines = sloganLines(form.slogan);
  if (!lines.length) e.slogan = 'Попълни полето.';
  else if (lines.length > 2) e.slogan = 'Слоганът е най-много на 2 реда.';
  else if (lines.some((l) => cleanLength(l) > LIMITS.heroLine))
    e.slogan = `Най-много ${LIMITS.heroLine} знака на ред.`;
  check(e, 'ctaMain', form.ctaMain, { min: 1, max: LIMITS.cta });
  check(e, 'ctaAlt', form.ctaAlt, { min: 1, max: LIMITS.cta });
  check(e, 'yearsLabel', form.yearsLabel, { min: 1, max: LIMITS.yearsLabel });
  return e;
}

export function validateSectionTitles(titles: Partial<Record<SectionKey, string>>): ContentErrors {
  const e: ContentErrors = {};
  for (const [key, title] of Object.entries(titles))
    check(e, `titles.${key}`, title ?? '', { min: 0, max: LIMITS.sectionTitle });
  return e;
}

/** Today in Sofia as YYYY-MM-DD (the latest date a review can have). */
export function todayInSofia(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(now);
}

export function validateReviews(reviews: Review[], today: string = todayInSofia()): ContentErrors {
  const e: ContentErrors = {};
  if (reviews.length > LIMITS.reviews) e.list = `Най-много ${LIMITS.reviews} отзива.`;
  reviews.forEach((r, i) => {
    check(e, `reviews.${i}.author`, r.author, { min: 1, max: LIMITS.reviewAuthor });
    check(e, `reviews.${i}.text`, r.text, { min: 1, max: LIMITS.reviewText, multiline: true });
    if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5)
      e[`reviews.${i}.rating`] = 'Избери от 1 до 5 звезди.';
    const valid =
      /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
      !Number.isNaN(Date.parse(`${r.date}T12:00:00Z`)) &&
      new Date(`${r.date}T12:00:00Z`).toISOString().slice(0, 10) === r.date;
    if (!valid) e[`reviews.${i}.date`] = 'Избери дата.';
    else if (r.date > today) e[`reviews.${i}.date`] = 'Датата не може да е в бъдещето.';
    else if (r.date < '2000-01-01') e[`reviews.${i}.date`] = 'Провери годината.';
  });
  return e;
}

/** Moves item `from` to position `to` (drag and drop); returns a new array. */
export function moveTo<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list;
  const copy = list.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item!);
  return copy;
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
      check(e, `groups.${gi}.items.${ii}.description`, it.description ?? '', {
        min: 0,
        max: LIMITS.itemDescription,
        multiline: true,
      });
    });
  });
  return e;
}

/** The procedures ("Процедури"): name, page title, key facts, page text and text blocks of each. */
export function validateProcedures(procedures: Procedure[]): ContentErrors {
  const e: ContentErrors = {};
  if (procedures.length > LIMITS.procedures) e.list = `Най-много ${LIMITS.procedures} процедури.`;
  procedures.forEach((p, pi) => {
    const k = `procedures.${pi}`;
    check(e, `${k}.name`, p.name, { min: 1, max: LIMITS.itemName });
    check(e, `${k}.pageTitle`, p.pageTitle ?? '', { min: 0, max: LIMITS.itemName });
    check(e, `${k}.price`, p.price ?? '', { min: 0, max: LIMITS.price });
    check(e, `${k}.duration`, p.duration ?? '', { min: 0, max: LIMITS.itemFact });
    check(e, `${k}.lasting`, p.lasting ?? '', { min: 0, max: LIMITS.itemFact });
    check(e, `${k}.details`, p.details ?? '', {
      min: 0,
      max: LIMITS.itemDetails,
      multiline: true,
    });
    const blocks = p.blocks ?? [];
    if (blocks.length > LIMITS.itemBlocks)
      e[`${k}.blocks`] = `Най-много ${LIMITS.itemBlocks} блокчета.`;
    blocks.forEach((b, bi) => {
      const key = `${k}.blocks.${bi}`;
      // a collapsible block opens by its title, so it needs one
      check(e, `${key}.title`, b.title ?? '', { min: 0, max: LIMITS.blockTitle });
      if (b.collapse && !cleanLength(b.title ?? ''))
        e[`${key}.title`] = 'Сгъваемото блокче се отваря от заглавието – напиши го.';
      check(e, `${key}.text`, b.text, { min: 1, max: LIMITS.blockText, multiline: true });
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
