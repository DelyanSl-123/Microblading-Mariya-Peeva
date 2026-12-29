/**
 * History of the site content (admin page "История на промените"): parses what the database
 * functions admin_list_history / admin_history_entry return and describes, in plain Bulgarian,
 * what a change did. Pure functions only, unit-tested in test/content-history.test.ts.
 *
 * A snapshot is the raw rows of a section's tables: {"procedures": [{id, name, details, …}], …}
 * (see supabase/migrations/*_content_history.sql).
 */

import { hourLabel } from './appointments.ts';

export const HISTORY_SECTIONS = [
  { key: 'procedures', label: 'Процедури' },
  { key: 'prices', label: 'Ценоразпис' },
  { key: 'photos', label: 'Снимки' },
  { key: 'reviews', label: 'Отзиви' },
  { key: 'about', label: 'Коя съм аз' },
  { key: 'faq', label: 'Въпроси' },
  { key: 'home', label: 'Начална страница' },
  { key: 'work_days', label: 'Работни дни' },
] as const;

export type HistorySection = (typeof HISTORY_SECTIONS)[number]['key'];

export const isHistorySection = (v: unknown): v is HistorySection =>
  HISTORY_SECTIONS.some((s) => s.key === v);

export const historySectionLabel = (key: HistorySection): string =>
  HISTORY_SECTIONS.find((s) => s.key === key)!.label;

export interface HistoryItem {
  id: number;
  section: HistorySection;
  changedAt: string;
  /** E-mail of the admin; null for a change made outside the admin page. */
  by: string | null;
}

type Row = Record<string, unknown>;
export type Snapshot = Record<string, Row[]>;

export interface HistoryEntry extends HistoryItem {
  before: Snapshot;
  after: Snapshot;
}

export const HISTORY_PAGE = 30;

function parseItem(raw: unknown): HistoryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'number' || !isHistorySection(r.section) || typeof r.changedAt !== 'string')
    return null;
  return {
    id: r.id,
    section: r.section,
    changedAt: r.changedAt,
    by: typeof r.by === 'string' && r.by ? r.by : null,
  };
}

export function parseHistoryList(raw: unknown): HistoryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(parseItem).filter((x): x is HistoryItem => x !== null);
}

function parseSnapshot(raw: unknown): Snapshot {
  const out: Snapshot = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>))
    if (Array.isArray(v)) out[k] = v.filter((r): r is Row => !!r && typeof r === 'object');
  return out;
}

export function parseHistoryEntry(raw: unknown): HistoryEntry | null {
  const item = parseItem(raw);
  if (!item) return null;
  const r = raw as Record<string, unknown>;
  return { ...item, before: parseSnapshot(r.before), after: parseSnapshot(r.after) };
}

const WHEN = new Intl.DateTimeFormat('bg-BG', {
  timeZone: 'Europe/Sofia',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** "16 декември 2026 г., 08:19" in the studio's time zone. */
export function formatChangedAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : WHEN.format(d).replace(' в ', ', ');
}

export const historyAuthor = (by: string | null): string => by ?? 'извън админа (база данни)';

// ------------------------------------------------------------------------------ descriptions

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const q = (s: string): string => `„${s.length > 60 ? `${s.slice(0, 59)}…` : s}“`;
const rows = (s: Snapshot, table: string): Row[] => s[table] ?? [];

interface Field {
  key: string;
  /** What changed, e.g. "текст" or, with the values, "цена 249 € → 259 €". */
  say: (before: Row, after: Row) => string;
}

const plain =
  (key: string, label: string): Field['say'] =>
  () =>
    label;
const valued =
  (key: string, label: string): Field['say'] =>
  (b, a) =>
    `${label} ${str(b[key]) || '(празно)'} → ${str(a[key]) || '(празно)'}`;
const counted =
  (key: string, label: string): Field['say'] =>
  (b, a) => {
    const nb = arr(b[key]).length;
    const na = arr(a[key]).length;
    return nb === na ? label : `${label} (${nb} → ${na})`;
  };
/** A text: "… е изтрит / добавен / променен"; a neuter label ("описанието") gets "-о". */
const textSay =
  (key: string, label: string): Field['say'] =>
  (b, a) => {
    const o = /ето( |$)/i.test(label) ? 'о' : '';
    const verb = !str(a[key]) ? 'изтрит' : !str(b[key]) ? 'добавен' : 'променен';
    return `${label} е ${verb}${o}`;
  };

const f = (key: string, say: (key: string, label: string) => Field['say'], label: string) => ({
  key,
  say: say(key, label),
});

/**
 * Rows matched by a key (e.g. the name): removed, added and changed rows, plus "подредба" when
 * the same rows are in another order.
 */
function diffRows(
  before: Row[],
  after: Row[],
  o: { key: (r: Row) => string; noun: [string, string]; fields: Field[] },
): string[] {
  const lines: string[] = [];
  const keyed = (list: Row[]) => {
    const m = new Map<string, Row>();
    for (const r of list) if (!m.has(o.key(r))) m.set(o.key(r), r);
    return m;
  };
  const b = keyed(before);
  const a = keyed(after);
  const [removed, added] = o.noun;
  for (const [k] of b) if (!a.has(k)) lines.push(`${removed} ${q(k)}`);
  for (const [k] of a) if (!b.has(k)) lines.push(`${added} ${q(k)}`);
  for (const [k, rb] of b) {
    const ra = a.get(k);
    if (!ra) continue;
    const changed = o.fields
      .filter((x) => !same(rb[x.key] ?? '', ra[x.key] ?? ''))
      .map((x) => x.say(rb, ra));
    if (changed.length) lines.push(`${q(k)}: ${changed.join(', ')}`);
  }
  const order = (list: Row[], other: Map<string, Row>) =>
    list.map(o.key).filter((k) => other.has(k));
  if (!same(order(before, a), order(after, b))) lines.push('Променена е подредбата');
  return lines;
}

function describeProcedures(b: Snapshot, a: Snapshot): string[] {
  return diffRows(rows(b, 'procedures'), rows(a, 'procedures'), {
    key: (r) => str(r.name),
    noun: ['Изтрита процедура', 'Добавена процедура'],
    fields: [
      f('page_title', textSay, 'заглавието на страницата'),
      f('price', valued, 'цена'),
      f('duration', valued, 'времетраене'),
      f('lasting', valued, 'трайност'),
      f('details', textSay, 'текстът'),
      f(
        'cover',
        (k, l) => (bb, aa) =>
          !aa[k] ? `${l} е махната` : !bb[k] ? `${l} е добавена` : `${l} е сменена`,
        'главната снимка',
      ),
      f('photos', counted, 'снимки'),
      f('blocks', counted, 'блокове с текст'),
      f('photo_alts', plain, 'описания на снимки'),
      f('slug', valued, 'адрес'),
      f('section_of', plain, 'на коя страница е'),
      f('category', plain, 'раздел'),
      f('bold', plain, 'удебеляване'),
    ],
  });
}

function describePrices(b: Snapshot, a: Snapshot): string[] {
  const titles = (s: Snapshot) => rows(s, 'price_groups').map((g) => str(g.title));
  const tb = titles(b);
  const ta = titles(a);
  const lines: string[] = [];
  if (!same(tb, ta)) {
    if (tb.length === ta.length)
      tb.forEach((t, i) => t !== ta[i] && lines.push(`Група ${q(t)} → ${q(ta[i]!)}`));
    else
      lines.push(
        `Групи: ${tb.map(q).join(', ') || '(няма)'} → ${ta.map(q).join(', ') || '(няма)'}`,
      );
  }
  return lines.concat(
    diffRows(rows(b, 'price_items'), rows(a, 'price_items'), {
      key: (r) => str(r.name),
      noun: ['Изтрит ред', 'Добавен ред'],
      fields: [
        f('price', valued, 'цена'),
        f('description', textSay, 'описанието'),
        f('procedure', plain, 'линк към процедура'),
        f('bold', plain, 'удебеляване'),
      ],
    }).filter((l) => l !== 'Променена е подредбата' || same(tb, ta)),
  );
}

function describePhotos(b: Snapshot, a: Snapshot): string[] {
  const label = (r: Row) => str(r.alt) || str(r.path);
  const pb = rows(b, 'site_photos');
  const pa = rows(a, 'site_photos');
  const paths = (l: Row[]) => new Set(l.map((r) => str(r.path)));
  const lines: string[] = [];
  const removed = pb.filter((r) => !paths(pa).has(str(r.path)));
  const added = pa.filter((r) => !paths(pb).has(str(r.path)));
  if (removed.length) lines.push(`Изтрити снимки: ${removed.length}`);
  if (added.length) lines.push(`Добавени снимки: ${added.length}`);
  const byPath = new Map(pa.map((r) => [str(r.path), r]));
  for (const r of pb) {
    const now = byPath.get(str(r.path));
    if (now && str(now.alt) !== str(r.alt))
      lines.push(`Описание ${q(label(r))} → ${q(label(now))}`);
  }
  const kept = (l: Row[], other: Set<string>) =>
    l.map((r) => str(r.path)).filter((p) => other.has(p));
  if (!same(kept(pb, paths(pa)), kept(pa, paths(pb)))) lines.push('Променена е подредбата');
  return lines;
}

function describeReviews(b: Snapshot, a: Snapshot): string[] {
  return diffRows(rows(b, 'site_reviews'), rows(a, 'site_reviews'), {
    key: (r) => `${str(r.author)} (${str(r.review_date)})`,
    noun: ['Изтрит отзив от', 'Добавен отзив от'],
    fields: [f('text', textSay, 'текстът'), f('rating', valued, 'звезди')],
  }).filter((l) => l !== 'Променена е подредбата');
}

function describeAbout(b: Snapshot, a: Snapshot): string[] {
  const cb = rows(b, 'about_content')[0] ?? {};
  const ca = rows(a, 'about_content')[0] ?? {};
  const lines: string[] = [];
  const say = (key: string, label: string) => {
    if (str(cb[key]) !== str(ca[key])) lines.push(textSay(key, label)(cb, ca));
  };
  say('quote', 'Цитатът');
  say('intro', 'Текстът');
  return lines.concat(
    diffRows(rows(b, 'about_points'), rows(a, 'about_points'), {
      key: (r) => str(r.title),
      noun: ['Изтрита точка', 'Добавена точка'],
      fields: [f('text', textSay, 'текстът')],
    }),
  );
}

function describeFaq(b: Snapshot, a: Snapshot): string[] {
  return diffRows(rows(b, 'faq_items'), rows(a, 'faq_items'), {
    key: (r) => str(r.question),
    noun: ['Изтрит въпрос', 'Добавен въпрос'],
    fields: [f('answer', textSay, 'отговорът')],
  });
}

const HOME_FIELDS: [string, string][] = [
  ['hero_line1', 'Променено е главното заглавие'],
  ['hero_line2', 'Променен е слоганът'],
  ['hero_cta_main', 'Променени са бутоните'],
  ['hero_cta_alt', 'Променени са бутоните'],
  ['hero_years_label', 'Променен е текстът за годините опит'],
  ['section_order', 'Променен е редът на секциите'],
  ['section_titles', 'Променени са заглавията на секциите'],
  ['hero_blocks', 'Променена е подредбата на първата секция'],
  ['hero_facts', 'Променена е подредбата на първата секция'],
];

function describeHome(b: Snapshot, a: Snapshot): string[] {
  const hb = rows(b, 'home_content')[0] ?? {};
  const ha = rows(a, 'home_content')[0] ?? {};
  const labels = HOME_FIELDS.filter(([k]) => !same(hb[k], ha[k])).map(([, l]) => l);
  return [...new Set(labels)];
}

const DAY = new Intl.DateTimeFormat('bg-BG', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : DAY.format(d);
};

function describeWorkDays(b: Snapshot, a: Snapshot): string[] {
  const days = (s: Snapshot) => rows(s, 'work_days').map((r) => str(r.day));
  const db = new Set(days(b));
  const da = new Set(days(a));
  const added = [...da].filter((d) => !db.has(d)).sort();
  const removed = [...db].filter((d) => !da.has(d)).sort();
  const list = (l: string[]) =>
    l.length > 6
      ? `${l.slice(0, 6).map(dayLabel).join(', ')} и още ${l.length - 6}`
      : l.map(dayLabel).join(', ');
  const lines: string[] = [];
  if (added.length) lines.push(`Добавени работни дни: ${list(added)}`);
  if (removed.length) lines.push(`Махнати работни дни: ${list(removed)}`);
  const hours = (s: Snapshot, day: string) =>
    rows(s, 'work_hours')
      .filter((r) => str(r.day) === day)
      .map((r) => Number(r.hour))
      .sort((x, y) => x - y)
      .map(hourLabel)
      .join(', ');
  const changed = [...da].filter((d) => db.has(d) && hours(b, d) !== hours(a, d)).sort();
  for (const d of changed.slice(0, 6))
    lines.push(`Часове за ${dayLabel(d)}: ${hours(b, d) || '(няма)'} → ${hours(a, d) || '(няма)'}`);
  if (changed.length > 6) lines.push(`Променени часове за още ${changed.length - 6} дни`);
  return lines;
}

const DESCRIBE: Record<HistorySection, (b: Snapshot, a: Snapshot) => string[]> = {
  procedures: describeProcedures,
  prices: describePrices,
  photos: describePhotos,
  reviews: describeReviews,
  about: describeAbout,
  faq: describeFaq,
  home: describeHome,
  work_days: describeWorkDays,
};

/** What the change did, one line per thing, e.g. „Hairstroke“: текстът е изтрит, снимки (3 → 0). */
export function describeChanges(
  entry: Pick<HistoryEntry, 'section' | 'before' | 'after'>,
): string[] {
  const lines = DESCRIBE[entry.section](entry.before, entry.after);
  return lines.length ? lines : ['Няма видима разлика.'];
}
