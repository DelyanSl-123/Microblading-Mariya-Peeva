/**
 * Content the admin edits: the hero text, the order of the home page sections, before/after
 * photos, the price list, "Коя съм аз" and the FAQ.
 *
 * The same pure render functions are used
 *   - at build time (vite.config.ts): the HTML is filled from Supabase, or from DEFAULT_CONTENT
 *     when the database cannot be reached, so search engines and first paint see real content;
 *   - in the browser (modules/site-content.ts): the latest content replaces a region only when
 *     its signature differs from what the build put there.
 * Pure functions only (no DOM, no Node APIs). Everything typed by the admin is escaped; the
 * longer texts may carry the simple format tags of lib/rich-text.ts.
 */
import type { SupabaseConfig } from './supabase-config.ts';
import { escapeHtml, renderRich, richParagraphs } from './rich-text.ts';
import { CAREER_START, yearsSince } from './studio-time.ts';
import {
  REVIEWS,
  renderReviewCards,
  renderReviewsSummary,
  validReviews,
  type Review,
} from './reviews.ts';

export { escapeHtml };

export interface SitePhoto {
  /** Database id (0 for the built-in defaults). */
  id: number;
  /** 'builtin/ba-01' (shipped with the site) or 'uploads/<32 hex>' (Storage bucket). */
  path: string;
  alt: string;
}
/** A row of the price list (prices.html). */
export interface PriceItem {
  name: string;
  price: string;
  /** Optional short text under the name on the price page (line breaks kept). */
  description?: string;
  /** Show the name in bold on the price page ("Удебели" in the admin). */
  bold?: boolean;
  /**
   * Slug of the procedure the row is the price of: its name links to that procedure's page and
   * the page shows this price. Missing = no link.
   */
  procedure?: string;
}
/**
 * A procedure: a card on the procedures page (services.html) and its own page (procedure.html).
 * Independent of the price list (client, 14 Dec): a procedure may have no price row and a price
 * row may have no procedure.
 */
export interface Procedure {
  /** Shown on its card. */
  name: string;
  /**
   * Its permanent address (/<slug>/, or the anchor of its section). Given once, from the first
   * name, and kept when the name changes. Missing only until the first save.
   */
  slug?: string;
  /**
   * Slugs of the procedures on whose pages it is a card in the carousel "Свързани процедури"
   * (e.g. the touch-up on "Микроблейдинг" and "Hairstroke"); its own page is then not for
   * search engines (see procedureSubpages).
   */
  sectionOf?: string[];
  /** The tab of the procedures page it is shown under. */
  category: PriceCategory;
  /** Show the name in bold on its card ("Удебели" in the admin). */
  bold?: boolean;
  /** Title of its own page, when it differs from the name on the card. */
  pageTitle?: string;
  /** Key facts in the box with icons on its own page; an empty one is not shown. */
  price?: string;
  duration?: string;
  /** How long the result lasts ("Трайност"). */
  lasting?: string;
  /** Text of its own page, line breaks kept. */
  details?: string;
  /** Upload path ('uploads/<32 hex>') of the main photo of its page (and of its card). */
  cover?: string;
  /** Upload paths of its photos, shown in a carousel on its page. */
  photos?: string[];
  /** Descriptions (alt) by upload path; a photo without one gets defaultPhotoAlt(). */
  photoAlts?: Record<string, string>;
  /** Extra text blocks of its page, under its text ("+" in the admin). */
  blocks?: ProcedureBlock[];
}
/**
 * A text block on a procedure's page. `collapse`: shown closed like an FAQ item (the title is
 * the line to click, so it is required then); `accent`: on the plum background of the booking
 * calendar.
 */
export interface ProcedureBlock {
  title?: string;
  text: string;
  collapse?: boolean;
  accent?: boolean;
}
/** Tabs of the procedures page (services.html); every price group belongs to one. */
export const PRICE_CATEGORIES = [
  { key: 'brows', label: 'Вежди' },
  { key: 'lashes', label: 'Мигли' },
  { key: 'removal', label: 'Премахване на стар пигмент' },
] as const;
export type PriceCategory = (typeof PRICE_CATEGORIES)[number]['key'];
export const PRICE_CATEGORY_KEYS: PriceCategory[] = PRICE_CATEGORIES.map((c) => c.key);
export const isPriceCategory = (v: unknown): v is PriceCategory =>
  (PRICE_CATEGORY_KEYS as unknown[]).includes(v);

/** Category of a group saved before categories existed – the migration uses the same rule. */
export function guessCategory(title: string): PriceCategory {
  const t = title.toLowerCase();
  if (/мигл|lash/.test(t)) return 'lashes';
  if (/премахв|removal/.test(t)) return 'removal';
  return 'brows';
}

export interface PriceGroup {
  title: string;
  category: PriceCategory;
  items: PriceItem[];
}
export interface AboutPoint {
  title: string;
  text: string;
}
export interface AboutContent {
  quote: string;
  intro: string;
  points: AboutPoint[];
}
export interface FaqItem {
  question: string;
  answer: string;
}
/** The first section (the hero over the photo). */
export interface HeroContent {
  /** The page's h1: what people search for on Google (format tags allowed). */
  line1: string;
  /** The slogan under it, optional (format tags allowed). */
  line2: string;
  /** Text of the main button (to "Запази час"). */
  ctaMain: string;
  /** Text of the second button (to the procedures page). */
  ctaAlt: string;
  /** Text under the number of years, e.g. "години опит". */
  yearsLabel: string;
}

/** Parts of the first section the admin can rearrange (arrange mode on the home page). */
export const HERO_BLOCKS = ['slogan', 'actions', 'facts'] as const;
/** The 1st-place award, shown as text under a big "1" (client's request, 10 Dec). */
export const AWARD_LINES = [
  'място за България',
  'Шампионат “The\u00a0Queen’s\u00a0Night”',
] as const;

export const HERO_FACTS = ['award', 'years'] as const;
export type HeroBlock = (typeof HERO_BLOCKS)[number];
export type HeroFact = (typeof HERO_FACTS)[number];
export interface HeroLayout {
  blocks: HeroBlock[];
  facts: HeroFact[];
}
export const DEFAULT_HERO_LAYOUT: HeroLayout = { blocks: [...HERO_BLOCKS], facts: [...HERO_FACTS] };

/** Keeps the known keys once each, in the given order; the missing ones follow. */
function permutation<T extends string>(raw: unknown, keys: readonly T[]): T[] {
  const seen = new Set<T>();
  if (Array.isArray(raw))
    for (const k of raw) if ((keys as readonly unknown[]).includes(k)) seen.add(k as T);
  for (const k of keys) seen.add(k);
  return [...seen];
}

export function parseHeroLayout(raw: unknown): HeroLayout {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return { blocks: permutation(o.blocks, HERO_BLOCKS), facts: permutation(o.facts, HERO_FACTS) };
}

/** Home page sections the admin can put in any order; the hero always stays first. */
export const SECTIONS = [
  { key: 'results', label: 'Реални резултати (снимки)' },
  { key: 'reviews', label: 'Отзиви от Google' },
  { key: 'marquee', label: 'Лента с процедурите' },
  { key: 'about', label: 'Коя съм аз' },
  { key: 'faq', label: 'Често задавани въпроси' },
  { key: 'booking', label: 'Кога работя и контакти' },
] as const;
export type SectionKey = (typeof SECTIONS)[number]['key'];
export const SECTION_KEYS: SectionKey[] = SECTIONS.map((s) => s.key);
export const sectionLabel = (key: SectionKey): string =>
  SECTIONS.find((s) => s.key === key)?.label ?? key;

/** Sections with a title (h2) the admin can change; the marquee has none. */
export type TitledSection = Exclude<SectionKey, 'marquee'>;
export const TITLED_SECTIONS: TitledSection[] = SECTION_KEYS.filter(
  (k): k is TitledSection => k !== 'marquee',
);
export const hasTitle = (key: SectionKey): key is TitledSection => key !== 'marquee';
/** Own titles; a missing key means the site's own title below. */
export type SectionTitles = Partial<Record<TitledSection, string>>;

/** The site's own titles as plain text (what the admin sees and edits) … */
export const DEFAULT_TITLES: Record<TitledSection, string> = {
  results: 'Реални резултати',
  reviews: 'Какво казват хората',
  about: 'Коя съм аз и защо да ми се довериш',
  faq: 'Често задавани въпроси',
  booking: 'Готова ли си за новото си аз?',
};
/** Phones show another default title for these sections (only while the admin keeps the default). */
export const DEFAULT_PHONE_TITLES: Partial<Record<TitledSection, string>> = {
  about: 'Експертът зад естествените вежди',
};
/**
 * … and as the page has them (", създадени" is hidden on phones to keep the title short; "about"
 * has its own phone title).
 */
const DEFAULT_TITLE_HTML: Record<TitledSection, string> = {
  results: 'Реални <em>резултати</em>',
  reviews: 'Какво казват <em>хората</em>',
  about:
    '<span class="hide-sm">Коя съм аз и защо <em>да ми се довериш</em></span>' +
    '<span class="show-sm">Експертът зад <em>естествените вежди</em></span>',
  faq: 'Често задавани <em>въпроси</em>',
  booking: 'Готова ли си за <em>новото си аз?</em>',
};

/** The inside of a section's h2: the admin's own title or the site's. */
export function titleHtml(key: TitledSection, titles: SectionTitles): string {
  const own = titles[key]?.trim();
  return own ? renderRich(own) : DEFAULT_TITLE_HTML[key];
}

export interface SiteContent {
  hero: HeroContent;
  heroLayout: HeroLayout;
  sections: SectionKey[];
  titles: SectionTitles;
  reviews: Review[];
  photos: SitePhoto[];
  prices: PriceGroup[];
  procedures: Procedure[];
  about: AboutContent;
  faq: FaqItem[];
}
export type ContentRegion =
  'hero' | 'reviews' | 'photos' | 'prices' | 'procedures' | 'about' | 'faq' | 'procedure-options';
export const CONTENT_REGIONS: ContentRegion[] = [
  'hero',
  'reviews',
  'photos',
  'prices',
  'procedures',
  'about',
  'faq',
  'procedure-options',
];

/** Limits – the same as in supabase/migrations/*_site_content.sql. */
export const LIMITS = {
  heroLine: 120,
  cta: 40,
  yearsLabel: 40,
  sectionTitle: 120,
  reviews: 100,
  reviewAuthor: 80,
  reviewText: 3000,
  photos: 200,
  photoAlt: 200,
  priceGroups: 20,
  priceItems: 40,
  groupTitle: 80,
  itemName: 160,
  price: 30,
  itemDescription: 600,
  procedures: 60,
  slug: 80,
  sectionOf: 5,
  itemPhotos: 12,
  itemDetails: 4000,
  itemFact: 60,
  itemBlocks: 10,
  blockTitle: 200,
  blockText: 4000,
  quote: 300,
  intro: 1500,
  points: 6,
  pointTitle: 80,
  pointText: 200,
  faq: 30,
  question: 200,
  answer: 2000,
} as const;

export const STORAGE_BUCKET = 'site-photos';
export const UPLOAD_PATH = /^uploads\/[0-9a-f]{32}$/;
const BUILTIN_PATH = /^builtin\/(ba-\d{2})$/;

// ------------------------------------------------------------------------------ defaults
// What the site showed before the admin pages existed; the migration seeds the same content.

export const DEFAULT_CONTENT: SiteContent = {
  hero: {
    line1: '[serif][b]Микроблейдинг и микропигментация на вежди[/b][/serif]',
    line2: '[accent]Не за да бъдеш различна, а за да бъдеш себе си![/accent]',
    ctaMain: 'Запиши час',
    ctaAlt: 'Процедури',
    yearsLabel: 'години опит',
  },
  heroLayout: DEFAULT_HERO_LAYOUT,
  sections: [...SECTION_KEYS],
  titles: {},
  reviews: REVIEWS.reviews,
  photos: Array.from({ length: 9 }, (_, i) => ({
    id: 0,
    path: `builtin/ba-${String(i + 1).padStart(2, '0')}`,
    alt: `Вежди преди и след процедура PhiBrows при Мария Пеева – резултат ${i + 1}`,
  })),
  procedures: [], // filled in below from the price list
  prices: [
    {
      title: 'Перманентен грим',
      category: 'brows',
      items: [
        { name: 'PhiBrows микроблейдинг', price: '249 €' },
        { name: 'Микропигментация косъм по косъм', price: '279 €' },
        { name: 'Микроблейдинг + шейдинг', price: '249 €' },
        { name: 'Ретуш (до 8 седмици след процедура)', price: '79 €' },
        { name: 'Годишна поддръжка', price: '169 €' },
        { name: 'Годишна поддръжка за нови клиенти', price: '199 €' },
        { name: 'Оформяне на вежди', price: '12 €' },
      ],
    },
    {
      title: 'Процедури за мигли',
      category: 'lashes',
      items: [
        { name: 'Ламиниране + боядисване', price: '59 €' },
        { name: 'Кератинова терапия Lash Filler', price: '15 €' },
        { name: 'Lash Filler + боядисване', price: '19 €' },
      ],
    },
    {
      title: 'Nano Removal',
      category: 'removal',
      items: [
        { name: 'Вежди, устни, очна линия', price: '89 €' },
        { name: 'Татуировка до 10 см', price: '89 €' },
        { name: 'Татуировка от 10 до 20 см', price: '89–139 €' },
        { name: 'SOS премахване на микроблейдинг до 24 часа след процедурата', price: '99 €' },
      ],
    },
  ],
  about: {
    quote: '„Най-хубавият комплимент е, когато никой не разбира, че веждите ти са татуирани.“',
    intro: '',
    points: [
      { title: 'Индивидуален подход', text: 'Форма и нюанс според чертите ти' },
      { title: 'Планиране преди процедура', text: 'Скица и избор на цвят заедно' },
      { title: 'Грижа след процедурата', text: 'Ясни насоки за следващите стъпки' },
    ],
  },
  faq: [
    {
      question: 'Боли ли процедурата?',
      answer:
        'Използвам локален анестетичен крем, затова повечето клиентки усещат само леко драскане. Процедурата е спокойна и можеш да спреш за почивка по всяко време.',
    },
    {
      question: 'Колко време трае ефектът?',
      answer:
        'Обикновено между 12 и 24 месеца — зависи от типа кожа, грижата и излагането на слънце. Годишното освежаване поддържа цвета наситен и формата ясна.',
    },
    {
      question: 'Как да се подготвя преди процедурата?',
      answer:
        '24 часа преди процедурата избягвай алкохол, кафе и разредители на кръвта. Две седмици преди това не прави пилинг и не се излагай продължително на слънце в зоната.',
    },
    {
      question: 'Как да се грижа след процедурата?',
      answer:
        'Първите 7–10 дни пази зоната суха, не я търкай и не използвай грим върху нея. Нанасяй мехлема, който ще ти дам, и не бели коричките — ще паднат сами.',
    },
    {
      question: 'Колко струва ретушът (корекцията)?',
      answer:
        'Ретушът до 8 седмици след процедурата е 79 €. Тогава доизграждаме формата и цвета за дълготраен резултат.',
    },
    {
      question: 'Кога процедурата не е подходяща?',
      answer:
        'По време на бременност и кърмене, при активни кожни възпаления в зоната, при прием на ретиноиди или антикоагуланти и при някои хронични заболявания. На консултацията ще обсъдим всичко подробно.',
    },
  ],
};

/**
 * The built-in procedures, one per price row, with the permanent addresses the live ones have
 * (supabase/migrations/20261224230000_procedure_slugs.sql uses the same).
 */
const DEFAULT_PAGES: Record<string, Pick<Procedure, 'slug' | 'pageTitle' | 'sectionOf'>> = {
  'PhiBrows микроблейдинг': { slug: 'mikrobleyding', pageTitle: 'Микроблейдинг на вежди в София' },
  'Микропигментация косъм по косъм': {
    slug: 'hairstroke',
    pageTitle: 'Hairstroke вежди в София',
  },
  'Микроблейдинг + шейдинг': { slug: 'mikrobleyding-sheyding' },
  'Ретуш (до 8 седмици след процедура)': {
    slug: 'retush',
    sectionOf: ['mikrobleyding', 'hairstroke'],
  },
  'Годишна поддръжка': { slug: 'poddrazhka', sectionOf: ['mikrobleyding', 'hairstroke'] },
  'Годишна поддръжка за нови клиенти': {
    slug: 'poddrazhka-novi-klienti',
    sectionOf: ['mikrobleyding', 'hairstroke'],
  },
  'Оформяне на вежди': {
    slug: 'oformyane-na-vezhdi',
    sectionOf: ['mikrobleyding', 'hairstroke'],
  },
  'Ламиниране + боядисване': {
    slug: 'laminirane-na-migli',
    pageTitle: 'Ламиниране и боядисване на мигли в София',
  },
  'Кератинова терапия Lash Filler': {
    slug: 'lash-filler',
    sectionOf: ['laminirane-na-migli'],
  },
  'Lash Filler + боядисване': {
    slug: 'lash-filler-boyadisvane',
    sectionOf: ['laminirane-na-migli'],
  },
  'Вежди, устни, очна линия': {
    slug: 'premahvane-na-permanenten-grim',
    pageTitle: 'Безлазерно премахване на перманентен грим в София',
  },
  'Татуировка до 10 см': {
    slug: 'tatuirovka-do-10-sm',
    sectionOf: ['premahvane-na-permanenten-grim'],
  },
  'Татуировка от 10 до 20 см': {
    slug: 'tatuirovka-10-20-sm',
    sectionOf: ['premahvane-na-permanenten-grim'],
  },
  'SOS премахване на микроблейдинг до 24 часа след процедурата': {
    slug: 'sos-premahvane',
    sectionOf: ['premahvane-na-permanenten-grim'],
  },
};
DEFAULT_CONTENT.procedures = DEFAULT_CONTENT.prices.flatMap((g) =>
  g.items.map((i) => ({ name: i.name, category: g.category, ...DEFAULT_PAGES[i.name] })),
);
for (const g of DEFAULT_CONTENT.prices)
  for (const i of g.items)
    // the client wants no link on "Оформяне на вежди"
    if (i.name !== 'Оформяне на вежди') i.procedure = DEFAULT_PAGES[i.name]!.slug;

// ------------------------------------------------------------------------------ parsing

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length <= max ? v : null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

/** Known keys once each, in the given order; the missing ones follow in the default order. */
export function normalizeSectionOrder(raw: unknown): SectionKey[] {
  const seen = new Set<SectionKey>();
  for (const k of list(raw))
    if (typeof k === 'string' && (SECTION_KEYS as string[]).includes(k)) seen.add(k as SectionKey);
  for (const k of SECTION_KEYS) seen.add(k);
  return [...seen];
}

function parseHero(raw: unknown): HeroContent {
  const o = rec(raw);
  const d = DEFAULT_CONTENT.hero;
  const line1 = str(o.line1, LIMITS.heroLine);
  // A database without the hero yet (older migration) keeps the built-in texts.
  if (!line1?.trim()) return { ...d };
  return {
    line1,
    line2: str(o.line2, LIMITS.heroLine) ?? '',
    ctaMain: str(o.ctaMain, LIMITS.cta)?.trim() || d.ctaMain,
    ctaAlt: str(o.ctaAlt, LIMITS.cta)?.trim() || d.ctaAlt,
    yearsLabel: str(o.yearsLabel, LIMITS.yearsLabel)?.trim() || d.yearsLabel,
  };
}

/**
 * Checks the JSON from public.site_content(); anything malformed is dropped.
 * Returns null when the answer is not the expected document at all.
 */
export function parseSiteContent(raw: unknown): SiteContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = rec(raw);
  if (!Array.isArray(r.photos) || !Array.isArray(r.prices) || !Array.isArray(r.faq)) return null;

  const photos = list(r.photos).flatMap((p) => {
    const o = rec(p);
    const path = str(o.path, 60);
    const alt = str(o.alt, LIMITS.photoAlt);
    if (!path || !alt || !(UPLOAD_PATH.test(path) || BUILTIN_PATH.test(path))) return [];
    return [{ id: typeof o.id === 'number' ? o.id : 0, path, alt }];
  });
  const prices = list(r.prices).flatMap((g) => {
    const o = rec(g);
    const title = str(o.title, LIMITS.groupTitle);
    const items = list(o.items).flatMap((i) => {
      const it = rec(i);
      const name = str(it.name, LIMITS.itemName);
      const price = str(it.price, LIMITS.price);
      if (!name || !price) return [];
      const description = str(it.description, LIMITS.itemDescription)?.trim();
      return [
        {
          name,
          price,
          ...(description ? { description } : {}),
          ...(it.bold === true ? { bold: true } : {}),
          ...(isSlug(it.procedure) ? { procedure: it.procedure } : {}),
        },
      ];
    });
    if (!title || !items.length) return [];
    const category = isPriceCategory(o.category) ? o.category : guessCategory(title);
    return [{ title, category, items }];
  });
  // A database from before 14 Dec has no procedures of its own: every price row is one.
  const procedures = Array.isArray(r.procedures)
    ? list(r.procedures).flatMap((p) => parseProcedure(p, rec(p).category))
    : list(r.prices).flatMap((g) => {
        const o = rec(g);
        const title = str(o.title, LIMITS.groupTitle) ?? '';
        const category = isPriceCategory(o.category) ? o.category : guessCategory(title);
        return list(o.items).flatMap((i) => {
          const it = rec(i);
          if (!str(it.price, LIMITS.price)) return [];
          // its page showed the price row's short text while it had no text of its own
          const details = str(it.details, LIMITS.itemDetails)?.trim() || it.description;
          return parseProcedure({ ...it, details, price: undefined }, category);
        });
      });
  const a = rec(r.about);
  const about: AboutContent = {
    quote: str(a.quote, LIMITS.quote) ?? '',
    intro: str(a.intro, LIMITS.intro) ?? '',
    points: list(a.points).flatMap((p) => {
      const o = rec(p);
      const title = str(o.title, LIMITS.pointTitle);
      return title ? [{ title, text: str(o.text, LIMITS.pointText) ?? '' }] : [];
    }),
  };
  const faq = list(r.faq).flatMap((f) => {
    const o = rec(f);
    const question = str(o.question, LIMITS.question);
    const answer = str(o.answer, LIMITS.answer);
    return question && answer ? [{ question, answer }] : [];
  });
  const t = rec(r.titles);
  const titles: SectionTitles = {};
  for (const k of TITLED_SECTIONS) {
    const v = str(t[k], LIMITS.sectionTitle)?.trim();
    if (v) titles[k] = v;
  }
  // A database without reviews yet (older migration) keeps the built-in ones.
  const reviews = Array.isArray(r.reviews)
    ? list(r.reviews).flatMap((x) => {
        const o = rec(x);
        const author = str(o.author, LIMITS.reviewAuthor);
        const text = str(o.text, LIMITS.reviewText);
        const date = str(o.date, 10);
        const rating = o.rating;
        if (!author || !text || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
        if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5)
          return [];
        return [{ author, rating, date, text }];
      })
    : DEFAULT_CONTENT.reviews;
  return {
    hero: parseHero(r.hero),
    heroLayout: parseHeroLayout(r.heroLayout),
    sections: normalizeSectionOrder(r.sections),
    titles,
    reviews,
    photos,
    prices,
    procedures: procedures.slice(0, LIMITS.procedures),
    about,
    faq,
  };
}

/** A permanent address part: small Latin letters, digits and single dashes. */
export const isSlug = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= LIMITS.slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);

/** One procedure of site_content(), or none when it is malformed. */
function parseProcedure(raw: unknown, category: unknown): Procedure[] {
  const it = rec(raw);
  const name = str(it.name, LIMITS.itemName)?.trim();
  if (!name || !isPriceCategory(category)) return [];
  const details = str(it.details, LIMITS.itemDetails)?.trim();
  const pageTitle = str(it.pageTitle, LIMITS.itemName)?.trim();
  const price = str(it.price, LIMITS.price)?.trim();
  const duration = str(it.duration, LIMITS.itemFact)?.trim();
  const lasting = str(it.lasting, LIMITS.itemFact)?.trim();
  const cover = typeof it.cover === 'string' && UPLOAD_PATH.test(it.cover) ? it.cover : '';
  const photos = [
    ...new Set(
      list(it.photos).filter((x): x is string => typeof x === 'string' && UPLOAD_PATH.test(x)),
    ),
  ].slice(0, LIMITS.itemPhotos);
  const sectionOf = [...new Set(list(it.sectionOf).filter(isSlug))].slice(0, LIMITS.sectionOf);
  const photoAlts = Object.fromEntries(
    Object.entries(rec(it.photoAlts)).flatMap(([path, v]) => {
      const alt = str(v, LIMITS.photoAlt)?.trim();
      return alt && (photos.includes(path) || path === cover) ? [[path, alt]] : [];
    }),
  );
  const blocks = list(it.blocks)
    .flatMap((b): ProcedureBlock[] => {
      const o = rec(b);
      const text = str(o.text, LIMITS.blockText)?.trim();
      const title = str(o.title, LIMITS.blockTitle)?.trim();
      const collapse = o.collapse === true && !!title;
      if (!text) return [];
      return [
        {
          ...(title ? { title } : {}),
          text,
          ...(collapse ? { collapse: true } : {}),
          ...(o.accent === true ? { accent: true } : {}),
        },
      ];
    })
    .slice(0, LIMITS.itemBlocks);
  return [
    {
      name,
      category,
      ...(isSlug(it.slug) ? { slug: it.slug } : {}),
      ...(sectionOf.length ? { sectionOf } : {}),
      ...(it.bold === true ? { bold: true } : {}),
      ...(pageTitle ? { pageTitle } : {}),
      ...(price ? { price } : {}),
      ...(duration ? { duration } : {}),
      ...(lasting ? { lasting } : {}),
      ...(details ? { details } : {}),
      ...(cover ? { cover } : {}),
      ...(photos.length ? { photos } : {}),
      ...(Object.keys(photoAlts).length ? { photoAlts } : {}),
      ...(blocks.length ? { blocks } : {}),
    },
  ];
}

/** Reads the content anonymously (plain fetch, no SDK). Throws on any failure. */
export async function fetchSiteContent(
  config: SupabaseConfig,
  { fetchImpl = fetch, signal }: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<SiteContent> {
  const res = await fetchImpl(`${config.url}/rest/v1/rpc/site_content`, {
    method: 'POST',
    headers: {
      apikey: config.key,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: '{}',
    signal,
  });
  if (!res.ok) throw new Error(`site_content: HTTP ${res.status}`);
  const content = parseSiteContent(await res.json());
  if (!content) throw new Error('site_content: unexpected answer');
  return content;
}

// ------------------------------------------------------------------------------ rendering

/** Paragraphs from text: an empty line starts a new <p>, a single line break becomes <br />. */
export function paragraphs(text: string, className = ''): string {
  const cls = className ? ` class="${className}"` : '';
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p${cls}>${p.split('\n').map(escapeHtml).join('<br />')}</p>`)
    .join('');
}

export interface PhotoUrls {
  /** Prefix for files in frontend/public: '/' at build time (Vite adds the base), BASE_URL at runtime. */
  assetBase: string;
  /** Prefix for <a href> to those files (Vite adds no base there); assetBase when missing. */
  linkBase?: string;
  /** Supabase project URL, for uploads. */
  supabaseUrl: string | null;
  /**
   * Uploads the build copied into images/results/ (path → file name without size and extension,
   * see build/photo-files.ts). An upload that is not in it is shown from Supabase Storage.
   */
  files?: PhotoFiles;
}
export type PhotoFiles = Record<string, string>;

/** Public URL of one size of an uploaded photo. */
export function uploadUrl(supabaseUrl: string, path: string, size: 800 | 1600): string {
  return `${supabaseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${path}-${size}.jpg`;
}

const SIZES = '(max-width: 639px) 85vw, (max-width: 1023px) 45vw, 400px';

/** The copy of an upload in images/results/ (1600 px wide unless a size is given). */
export const photoFile = (stem: string, ext: string, size?: 400 | 800): string =>
  `images/results/${stem}${size ? `-${size}` : ''}.${ext}`;

/**
 * One uploaded photo: the build's own AVIF/WebP copies with a descriptive file name when there
 * are any, otherwise the JPEGs in Supabase Storage. `attrs` go on the <img>; `alt` and `sizes`
 * are escaped here.
 */
function uploadPicture(
  path: string,
  urls: PhotoUrls,
  { alt, sizes, attrs }: { alt: string; sizes: string; attrs: string },
): { href: string; picture: string } | null {
  const rest = `width="800" height="1000" ${attrs} decoding="async" alt="${escapeHtml(alt)}" />`;
  const sz = escapeHtml(sizes);
  const stem = urls.files?.[path];
  if (stem) {
    const f = (ext: string, size?: 400 | 800) =>
      escapeHtml(urls.assetBase + photoFile(stem, ext, size));
    const source = (ext: string) =>
      `<source type="image/${ext}" srcset="${f(ext, 400)} 400w, ${f(ext, 800)} 800w, ${f(ext)} 1600w" sizes="${sz}" />`;
    return {
      href: (urls.linkBase ?? urls.assetBase) + photoFile(stem, 'webp'),
      picture: `<picture>${source('avif')}${source('webp')}<img src="${f('jpg', 800)}" ${rest}</picture>`,
    };
  }
  if (!urls.supabaseUrl) return null;
  const s800 = escapeHtml(uploadUrl(urls.supabaseUrl, path, 800));
  const s1600 = uploadUrl(urls.supabaseUrl, path, 1600);
  return {
    href: s1600,
    picture: `<img src="${s800}" srcset="${s800} 800w, ${escapeHtml(s1600)} 1600w" sizes="${sz}" ${rest}`,
  };
}

function photoPicture(photo: SitePhoto, urls: PhotoUrls): { href: string; picture: string } | null {
  const builtin = BUILTIN_PATH.exec(photo.path);
  if (builtin) {
    const f = `${urls.assetBase}images/results/${builtin[1]}`;
    return {
      href: `images/results/${builtin[1]}-full.webp`,
      picture:
        `<picture>` +
        `<source type="image/avif" srcset="${f}-400.avif 400w, ${f}-800.avif 800w" sizes="${SIZES}" />` +
        `<source type="image/webp" srcset="${f}-400.webp 400w, ${f}-800.webp 800w" sizes="${SIZES}" />` +
        `<img src="${f}-800.jpg" width="800" height="1000" loading="lazy" decoding="async" alt="${escapeHtml(photo.alt)}" />` +
        `</picture>`,
    };
  }
  if (!UPLOAD_PATH.test(photo.path)) return null;
  return uploadPicture(photo.path, urls, { alt: photo.alt, sizes: SIZES, attrs: 'loading="lazy"' });
}

/** Alt of a photo the admin wrote no description for: "<процедура> преди и след – <N>". */
export const defaultPhotoAlt = (name: string, n: number): string => `${name} преди и след – ${n}`;

/** The <li> slides of the before/after carousel. */
export function renderPhotos(photos: SitePhoto[], urls: PhotoUrls): string {
  const shown = photos.flatMap((p) => {
    const pic = photoPicture(p, urls);
    return pic ? [pic] : [];
  });
  return shown
    .map(
      ({ href, picture }, i) =>
        `<li class="ba-photo" aria-label="${i + 1} от ${shown.length}">` +
        `<a class="ba-photo__link" href="${escapeHtml(href)}">${picture}` +
        `<span class="visually-hidden">(отвори снимката в цял размер)</span></a></li>`,
    )
    .join('');
}

/** Number of photos the carousel will really show (uploads need Supabase). */
export function shownPhotoCount(photos: SitePhoto[], urls: PhotoUrls): number {
  return photos.filter((p) => photoPicture(p, urls)).length;
}

/** The text about a procedure: paragraphs (empty line) and line breaks kept, escaped. */
function descriptionHtml(text = ''): string {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.split('\n').map(escapeHtml).join('<br />')}</p>`)
    .join('');
}

/** The inside of a price table: caption, header and one <tbody> per group (without its title). */
export function renderPrices(
  groups: PriceGroup[],
  caption = 'Цени на процедурите',
  links: ReadonlyMap<string, string> = new Map(),
): string {
  /** Only the name is a link (client's SEO list, 24 Dec); the arrow is decoration. */
  const nameHtml = (i: PriceItem) => {
    const name = escapeHtml(i.name);
    const href = i.procedure && links.get(i.procedure);
    const text = i.bold ? `<span class="pricelist__name is-bold">${name}</span>` : name;
    return href
      ? `<a class="pricelist__link" href="${escapeHtml(href)}"><span class="pricelist__link-text">${text}</span>` +
          `<span class="pricelist__arrow" aria-hidden="true">\u00a0→</span></a>`
      : text;
  };
  const head =
    `<caption class="visually-hidden">${escapeHtml(caption)} в евро, с включено ДДС</caption>` +
    `<thead class="visually-hidden"><tr><th scope="col">Процедура</th><th scope="col">Цена</th></tr></thead>`;
  const body = groups
    .map(
      (g) =>
        // no group heading: the tab above the table names the category
        `<tbody>` +
        g.items
          .map((i) => {
            const desc = descriptionHtml(i.description);
            return (
              `<tr><th scope="row">` +
              nameHtml(i) +
              (desc ? `<div class="pricelist__desc">${desc}</div>` : '') +
              `</th>` +
              `<td class="pricelist__price">${escapeHtml(i.price)}</td></tr>`
            );
          })
          .join('') +
        `</tbody>`,
    )
    .join('');
  return head + body;
}

/** Addresses of the procedures and price pages, relative so they work under any base path. */
export const PROCEDURES_PAGE = 'services.html';
export const PRICES_PAGE = 'prices.html';
/**
 * Only for a procedure the admin added after the last build: procedure.html?p=<slug> renders it
 * in the browser. Every procedure gets its own built page, /<slug>/ (procedureHref), or a section
 * on another one's page, and that is what links point to; ?p= of those goes on to it.
 */
export const PROCEDURE_PAGE = 'procedure.html';

const LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sht',
  ъ: 'a',
  ь: 'y',
  ю: 'yu',
  я: 'ya',
};

/** Address-friendly name in Latin letters (Bulgarian streamlined system): "phibrows-mikroblejding". */
export function slugify(name: string): string {
  const latin = [...name.normalize('NFKC').toLowerCase()]
    .map((ch) => LATIN[ch] ?? ch)
    .join('')
    .toLowerCase();
  return (
    latin
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
      .replace(/-+$/, '') || 'protsedura'
  );
}

/** First path parts the site itself uses; no procedure may take them. */
const RESERVED_SLUGS = ['api', 'assets', 'fonts', 'images', 'procedure', 'video'];

export interface ProcedureRef {
  slug: string;
  procedure: Procedure;
  /** Procedures shown as cards in the carousel of this one's page (see procedurePages). */
  sections?: ProcedureRef[];
}

/**
 * Every procedure with its address, in the admin's order: the slug saved with it, or (not saved
 * yet) one from its name. The saved ones are never changed; a new one that is taken gets "-2".
 */
export function procedureRefs(procedures: Procedure[]): ProcedureRef[] {
  const used = new Set(RESERVED_SLUGS);
  const own = procedures.map((p) => {
    if (!p.slug || used.has(p.slug)) return null;
    used.add(p.slug);
    return p.slug;
  });
  return procedures.map((procedure, i) => {
    let slug = own[i];
    if (!slug) {
      const base = slugify(procedure.name);
      slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      used.add(slug);
    }
    return { slug, procedure };
  });
}

/** Address of a procedure's own page, relative to the site root: a real page written at build time. */
export const procedureHref = (slug: string): string => `${encodeURIComponent(slug)}/`;

/**
 * The main procedures (their pages are the ones search engines index), each with the related ones
 * shown as cards on its page. A related one whose main procedure does not exist (removed, or
 * itself related to another) counts as a main one, so no procedure is ever lost.
 */
export function procedurePages(procedures: Procedure[]): ProcedureRef[] {
  const refs = procedureRefs(procedures);
  const main = new Set(refs.filter((r) => !r.procedure.sectionOf?.length).map((r) => r.slug));
  const parents = (r: ProcedureRef) => (r.procedure.sectionOf ?? []).filter((s) => main.has(s));
  return refs
    .filter((r) => !parents(r).length)
    .map((page) => {
      const sections = refs.filter((r) => parents(r).includes(page.slug));
      return sections.length ? { ...page, sections } : page;
    });
}

/**
 * The related procedures (touch-up, yearly upkeep, Lash Filler …). Each has a page too, which its
 * card opens (Delyan, 30 Dec), but with noindex and not in the sitemap: the client's SEO list wants
 * search engines to see them only as a part of the main procedure's page.
 */
export function procedureSubpages(procedures: Procedure[]): ProcedureRef[] {
  const main = new Set(procedurePages(procedures).map((r) => r.slug));
  return procedureRefs(procedures).filter((r) => !main.has(r.slug));
}

/** The address of each procedure's page, by slug: "hairstroke/". */
export function procedureLinks(procedures: Procedure[]): Map<string, string> {
  return new Map(procedureRefs(procedures).map((r) => [r.slug, procedureHref(r.slug)]));
}

/** The price-list prices of a procedure, joined; empty when no row is linked to it. */
export function listPrice(prices: PriceGroup[], slug: string): string {
  const own = prices.flatMap((g) => g.items.filter((i) => i.procedure === slug));
  return [...new Set(own.map((i) => i.price.trim()))].join(' / ');
}

/**
 * The procedures with the prices visitors see: from the price list when a row is linked to the
 * procedure (so a change there shows on its page too), else the one typed for the procedure.
 */
export function pricedProcedures(c: Pick<SiteContent, 'procedures' | 'prices'>): Procedure[] {
  return procedureRefs(c.procedures).map(({ slug, procedure }) => {
    const price = listPrice(c.prices, slug);
    return price ? { ...procedure, price } : procedure;
  });
}

/**
 * One tab panel per category (Вежди / Мигли / Премахване на стар пигмент) with the price
 * groups or procedures of that category, in the admin's order, or a short note when it has none
 * yet. The tabs themselves are in the page; modules/procedure-tabs.ts shows one panel at a time.
 */
function categoryPanels<T extends { category: PriceCategory }>(
  list: T[],
  body: (own: T[], label: string) => string,
) {
  return PRICE_CATEGORIES.map(({ key, label }) => {
    const own = list.filter((g) => g.category === key);
    const inner = own.length
      ? body(own, label)
      : `<p class="procedures__empty">Скоро ще добавим процедури в тази категория.</p>`;
    return (
      `<section class="procedures__panel" id="panel-${key}" role="tabpanel" aria-labelledby="tab-${key}" tabindex="0" data-panel="${key}">` +
      `<h2 class="procedures__panel-title">${escapeHtml(label)}</h2>${inner}</section>`
    );
  }).join('');
}

const ARROW_NEXT =
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>';

/**
 * The photos of one procedure as a swipeable scroll-snap row (same parts as the before/after
 * carousel on the home page), but without arrows or a "1 / 5" counter: the client wants only
 * swiping/scrolling here (11 Dec). Every slide is the same full-width square: the middle of the
 * 4:5 photo, without blurred bands (client, 17 Dec).
 */
export function procedurePhotos(
  name: string,
  paths: string[],
  urls: PhotoUrls,
  id: string,
  {
    eagerFirst = false,
    sizes = '(max-width: 639px) 75vw, 300px',
    alts = {},
  }: { eagerFirst?: boolean; sizes?: string; alts?: Record<string, string> } = {},
): string {
  const total = paths.length;
  const slides = paths
    .map((path, i) => {
      const pic = uploadPicture(path, urls, {
        alt: alts[path] ?? defaultPhotoAlt(name, i + 1),
        sizes,
        // with eagerFirst the first slide is at the top of the page: loaded at once
        attrs: eagerFirst && i === 0 ? 'fetchpriority="high"' : 'loading="lazy"',
      });
      if (!pic) return '';
      return (
        `<li class="ba-photo" aria-label="${i + 1} от ${total}">` +
        `<a class="ba-photo__link" href="${escapeHtml(pic.href)}">${pic.picture}` +
        `<span class="visually-hidden">(отвори снимката в цял размер)</span></a></li>`
      );
    })
    .join('');
  return (
    `<div class="ba-carousel procedures__photos" data-ba-carousel>` +
    `<ul class="ba-carousel__track" id="${id}" aria-label="${escapeHtml(`Снимки: ${name}`)}">${slides}</ul>` +
    `</div>`
  );
}

/**
 * Price page (prices.html): the procedures of each category with their prices and texts; `links`
 * (procedureLinks) turns the names of the linked rows into links to the procedures' pages.
 */
export function renderPriceTabs(groups: PriceGroup[], links?: ReadonlyMap<string, string>): string {
  return categoryPanels(
    groups,
    (own, label) =>
      `<table class="pricelist__table procedures__table">${renderPrices(own, `${label}: цени`, links)}</table>`,
  );
}

/**
 * The picture at the top of a procedure's card on the procedures page: the main photo of its own
 * page, or else the first photo of its carousel. The frame is low (8:5) and the photo fills it
 * edge to edge (its middle; the procedure's own page shows it whole). Without a photo (or
 * without Supabase) the first letter of the name fills the frame, so the cards stay the same size.
 */
export function procedureCardPhoto(
  item: Procedure,
  urls?: PhotoUrls,
  sizes = '(max-width: 639px) 50vw, 320px',
): string {
  // the main photo (shown only here, not on the procedure's own page); without one, the first
  // photo of the procedure's carousel
  const first = item.cover ?? item.photos?.[0];
  const pic =
    urls && first
      ? uploadPicture(first, urls, {
          alt: item.photoAlts?.[first] ?? `${item.name} преди и след`,
          sizes,
          attrs: 'class="procedure-card__img" loading="lazy"',
        })
      : null;
  if (pic) return `<span class="procedure-card__photo">${pic.picture}</span>`;
  const letter = [...item.name.trim()][0] ?? '';
  // the letter comes from CSS (data-letter), so it is not part of the procedure's name
  return `<span class="procedure-card__photo procedure-card__photo--empty" data-letter="${escapeHtml(letter.toUpperCase())}"></span>`;
}

/**
 * Procedures page (services.html): every procedure as a card – its first photo, the name, a
 * "Запиши час" button (no price: prices live only on prices.html, client 11 Dec) and a "Виж детайли" link to the procedure's own page. The photo
 * and the name lead to the same page; the photo link is hidden from keyboard and screen readers
 * so the page is not read twice.
 */
export function renderProcedureTabs(procedures: Procedure[], urls?: PhotoUrls): string {
  const links = procedureLinks(procedures);
  const slugs = new Map(procedureRefs(procedures).map((r) => [r.procedure, r.slug]));
  // relative, like the procedure links: services.html sits next to the home page
  const booking = './#booking';
  // one grid per category: the tab names it, so the groups get no headings of their own
  return categoryPanels(
    procedures,
    (own) =>
      `<ul class="procedure-cards">` +
      own
        .map((i) => {
          const href = escapeHtml(links.get(slugs.get(i)!)!);
          const name = escapeHtml(i.name);
          return (
            `<li class="procedure-card">` +
            `<a class="procedure-card__media" href="${href}" tabindex="-1" aria-hidden="true">` +
            procedureCardPhoto(i, urls) +
            `</a>` +
            `<div class="procedure-card__body">` +
            // a long name like "PhiBrows/Boldbrows" may wrap after the slash, not inside a word
            `<h3 class="procedure-card__name${i.bold ? ' is-bold' : ''}"><a href="${href}">${name.replace(/\//g, '/<wbr>')}</a></h3>` +
            `<div class="procedure-card__actions">` +
            `<a class="btn btn--primary procedure-card__book" href="${booking}">Запиши час<span class="visually-hidden"> – ${name}</span></a>` +
            `<a class="procedure-card__more" href="${href}">Виж детайли<span class="visually-hidden"> – ${name}</span>${ARROW_NEXT}</a>` +
            `</div></div></li>`
          );
        })
        .join('') +
      `</ul>`,
  );
}

/**
 * The text part of the hero: the h1 with the main service, the slogan under it, the two
 * buttons and the facts (award and years). The h1 and the slogan may carry format tags; the
 * buttons and the label are plain text. Only the service is in the h1 (client, 22 Dec): it tells
 * search engines what the page is about.
 */
export function renderHero(
  hero: HeroContent,
  assetBase: string,
  now: Date = new Date(),
  layout: HeroLayout = DEFAULT_HERO_LAYOUT,
): string {
  const line2 = hero.line2.trim()
    ? `<p class="hero__line">${renderRich(hero.line2.trim())}</p>`
    : '';
  const facts: Record<HeroFact, string> = {
    award:
      `<li class="hero__fact hero__fact--award" data-fact="award">` +
      `<strong>1<sup>-во</sup></strong><span class="hero__award-text">` +
      AWARD_LINES.map((l) => `<span>${escapeHtml(l)}</span>`).join('') +
      `</span></li>`,
    years:
      `<li class="hero__fact hero__fact--years" data-fact="years">` +
      `<strong data-years-since="${CAREER_START}">${yearsSince(CAREER_START, now)}</strong> ` +
      `<span>${escapeHtml(hero.yearsLabel)}</span></li>`,
  };
  const blocks: Record<HeroBlock, string> = {
    slogan:
      `<div class="hero__title" data-hero-title data-block="slogan">` +
      `<h1 class="hero__line" id="hero-title">${renderRich(hero.line1.trim())}</h1>${line2}</div>`,
    actions:
      `<div class="hero__actions" data-hero-actions data-block="actions">` +
      `<a class="btn hero__btn hero__btn--main" href="#booking">${escapeHtml(hero.ctaMain)}</a>` +
      `<a class="btn hero__btn hero__btn--glass" href="${PROCEDURES_PAGE}">${escapeHtml(hero.ctaAlt)}</a>` +
      `</div>`,
    facts:
      `<div class="hero__facts-wrap" data-block="facts">` +
      `<ul class="hero__facts">${layout.facts.map((f) => facts[f]).join('')}</ul></div>`,
  };
  return layout.blocks.map((b) => blocks[b]).join('');
}

/** "Коя съм аз": quote, optional text and the short points. */
export function renderAbout(about: AboutContent): string {
  let html = '';
  if (about.quote.trim())
    html += `<blockquote class="about__quote"><p>${renderRich(about.quote)}</p></blockquote>`;
  if (about.intro.trim()) html += `<div class="about__text">${richParagraphs(about.intro)}</div>`;
  if (about.points.length)
    html +=
      `<ul class="credentials">` +
      about.points
        .map(
          (p) =>
            `<li><strong>${escapeHtml(p.title)}</strong>${p.text ? `<span>${renderRich(p.text)}</span>` : ''}</li>`,
        )
        .join('') +
      `</ul>`;
  return html;
}

/** The FAQ accordion; the first question starts open. */
export function renderFaq(items: FaqItem[]): string {
  return items
    .map(
      (f, i) =>
        `<details class="faq-item" name="faq"${i === 0 ? ' open' : ''}>` +
        `<summary>${escapeHtml(f.question)}</summary>` +
        `<div class="faq-item__answer">${richParagraphs(f.answer)}</div></details>`,
    )
    .join('');
}

/** The choices of the field "Процедура" in the booking form, grouped like the procedures page. */
export function renderProcedureOptions(procedures: Procedure[]): string {
  const option = (name: string) =>
    `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`;
  return (
    '<option value="">Още не знам</option>' +
    PRICE_CATEGORIES.map(({ key, label }) => {
      const own = procedures.filter((p) => p.category === key).map((p) => option(p.name.trim()));
      return own.length ? `<optgroup label="${label}">${own.join('')}</optgroup>` : '';
    }).join('')
  );
}

export function renderRegion(region: ContentRegion, c: SiteContent, urls: PhotoUrls): string {
  switch (region) {
    case 'hero':
      return renderHero(c.hero, urls.assetBase, new Date(), c.heroLayout);
    case 'reviews':
      return renderReviewCards(validReviews(c.reviews));
    case 'photos':
      return renderPhotos(c.photos, urls);
    case 'prices':
      return renderPriceTabs(c.prices, procedureLinks(c.procedures));
    case 'procedures':
      return renderProcedureTabs(c.procedures, urls);
    case 'about':
      return renderAbout(c.about);
    case 'faq':
      return renderFaq(c.faq);
    case 'procedure-options':
      return renderProcedureOptions(c.procedures);
  }
}

/** True when the region has nothing to show (its section is hidden then). */
export function isRegionEmpty(region: ContentRegion, c: SiteContent, urls: PhotoUrls): boolean {
  switch (region) {
    case 'hero':
      return false;
    case 'reviews':
      return validReviews(c.reviews).length === 0;
    case 'photos':
      return shownPhotoCount(c.photos, urls) === 0;
    case 'prices':
    case 'procedures':
      return false; // the pages always show their tabs
    case 'about':
      return false;
    case 'faq':
      return c.faq.length === 0;
    case 'procedure-options':
      return c.procedures.length === 0;
  }
}

/** Short, stable fingerprint of one region's data (FNV-1a), to skip needless re-rendering. */
export function regionSignature(region: ContentRegion, c: SiteContent): string {
  const data =
    region === 'photos'
      ? c.photos.map(({ path, alt }) => ({ path, alt }))
      : region === 'hero'
        ? { ...c.hero, layout: c.heroLayout }
        : region === 'prices'
          ? { prices: c.prices, links: [...procedureLinks(c.procedures)] }
          : region === 'procedure-options'
            ? c.procedures.map(({ name, category }) => ({ name, category }))
            : (c[region] as unknown);
  const s = JSON.stringify(data);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Build time: fills the <!-- content:x --><!-- /content:x --> markers of index.html, stamps
 * data-content-sig on the region elements and hides the sections of empty regions.
 */
/** JSON that is safe inside a <script> element (no "</script>" or "<!--" can occur). */
export const scriptJson = (data: unknown): string =>
  JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

export function fillContentMarkers(html: string, c: SiteContent, urls: PhotoUrls): string {
  let out = html;
  for (const region of CONTENT_REGIONS) {
    const marker = new RegExp(`<!-- content:${region} -->[\\s\\S]*?<!-- /content:${region} -->`);
    if (!marker.test(out)) continue;
    out = out.replace(
      marker,
      () => `<!-- content:${region} -->${renderRegion(region, c, urls)}<!-- /content:${region} -->`,
    );
    out = out.replace(
      `data-content="${region}"`,
      `data-content="${region}" data-content-sig="${regionSignature(region, c)}"`,
    );
    if (isRegionEmpty(region, c, urls))
      out = out.replace(
        `data-content-section="${region}"`,
        `data-content-section="${region}" hidden`,
      );
  }
  if (urls.files && Object.keys(urls.files).length)
    out = out.replace(
      '</body>',
      () =>
        `<script type="application/json" id="photo-files">${scriptJson(urls.files)}</script>\n  </body>`,
    );
  // The procedures as JSON for the page of a procedure (procedure.html), so it shows at once.
  out = out.replace('<!-- content:procedure-data -->', () => scriptJson(pricedProcedures(c)));
  out = out.replace(
    '<!-- content:photo-count -->',
    `1 / ${Math.max(1, shownPhotoCount(c.photos, urls))}`,
  );
  const reviews = validReviews(c.reviews);
  out = out.replace('<!-- content:reviews-summary -->', () => renderReviewsSummary(reviews));
  out = out.replace('<!-- content:review-count -->', `1 / ${Math.max(1, reviews.length)}`);
  return orderSections(fillTitles(out, c.titles), c.sections);
}

/**
 * Build time: the inside of every <h2 data-section-title="x"> becomes the admin's title (or the
 * site's own); data-title records the admin's text, so the browser can tell what is shown.
 */
export function fillTitles(html: string, titles: SectionTitles): string {
  let out = html;
  for (const key of TITLED_SECTIONS) {
    const re = new RegExp(`(<h2\\b[^>]*data-section-title="${key}")([^>]*>)[\\s\\S]*?</h2>`);
    const own = titles[key]?.trim() ?? '';
    out = out.replace(
      re,
      (_, start: string, rest: string) =>
        `${start}${own ? ` data-title="${escapeHtml(own)}"` : ''}${rest}${titleHtml(key, titles)}</h2>`,
    );
  }
  return out;
}

const SECTION_BLOCK = /<!-- section:([a-z]+) -->[\s\S]*?<!-- \/section:\1 -->/g;

/**
 * Build time: puts the <!-- section:x --> … <!-- /section:x --> blocks of index.html in the
 * admin's order. The blocks must follow each other (only white space between them); otherwise
 * the HTML is returned unchanged.
 */
export function orderSections(html: string, order: SectionKey[]): string {
  const blocks = [...html.matchAll(SECTION_BLOCK)];
  if (blocks.length < 2) return html;
  const start = blocks[0]!.index;
  const last = blocks.at(-1)!;
  const end = last.index + last[0].length;
  for (let i = 1; i < blocks.length; i++) {
    const prev = blocks[i - 1]!;
    if (html.slice(prev.index + prev[0].length, blocks[i]!.index).trim()) return html;
  }
  const byKey = new Map(blocks.map((m) => [m[1]!, m[0]]));
  const keys = [
    ...order.filter((k) => byKey.has(k)),
    ...blocks.map((m) => m[1]!).filter((k) => !(order as string[]).includes(k)),
  ];
  const sep = /\n[ \t]*$/.exec(html.slice(0, start))?.[0] ?? '\n';
  return html.slice(0, start) + keys.map((k) => byKey.get(k)).join(sep) + html.slice(end);
}
