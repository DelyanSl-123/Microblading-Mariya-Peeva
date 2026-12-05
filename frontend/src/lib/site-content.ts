/**
 * Content the admin edits: before/after photos, the price list, "Коя съм аз" and the FAQ.
 *
 * The same pure render functions are used
 *   - at build time (vite.config.ts): the HTML is filled from Supabase, or from DEFAULT_CONTENT
 *     when the database cannot be reached, so search engines and first paint see real content;
 *   - in the browser (modules/site-content.ts): the latest content replaces a region only when
 *     its signature differs from what the build put there.
 * Pure functions only (no DOM, no Node APIs). Everything typed by the admin is escaped.
 */
import type { SupabaseConfig } from './supabase-config.ts';

export interface SitePhoto {
  /** Database id (0 for the built-in defaults). */
  id: number;
  /** 'builtin/ba-01' (shipped with the site) or 'uploads/<32 hex>' (Storage bucket). */
  path: string;
  alt: string;
}
export interface PriceItem {
  name: string;
  price: string;
}
export interface PriceGroup {
  title: string;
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
export interface SiteContent {
  photos: SitePhoto[];
  prices: PriceGroup[];
  about: AboutContent;
  faq: FaqItem[];
}
export type ContentRegion = 'photos' | 'prices' | 'about' | 'faq';
export const CONTENT_REGIONS: ContentRegion[] = ['photos', 'prices', 'about', 'faq'];

/** Limits – the same as in supabase/migrations/*_site_content.sql. */
export const LIMITS = {
  photos: 200,
  photoAlt: 200,
  priceGroups: 20,
  priceItems: 40,
  groupTitle: 80,
  itemName: 160,
  price: 30,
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
  photos: Array.from({ length: 9 }, (_, i) => ({
    id: 0,
    path: `builtin/ba-${String(i + 1).padStart(2, '0')}`,
    alt: `Вежди преди и след процедура PhiBrows при Мария Пеева – резултат ${i + 1}`,
  })),
  prices: [
    {
      title: 'Перманентен грим',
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
      items: [
        { name: 'Ламиниране + боядисване', price: '59 €' },
        { name: 'Кератинова терапия Lash Filler', price: '15 €' },
        { name: 'Lash Filler + боядисване', price: '19 €' },
      ],
    },
    {
      title: 'Nano Removal',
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

// ------------------------------------------------------------------------------ parsing

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length <= max ? v : null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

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
      return name && price ? [{ name, price }] : [];
    });
    return title && items.length ? [{ title, items }] : [];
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
  return { photos, prices, about, faq };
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

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
  /** Supabase project URL, for uploads. */
  supabaseUrl: string | null;
}

/** Public URL of one size of an uploaded photo. */
export function uploadUrl(supabaseUrl: string, path: string, size: 800 | 1600): string {
  return `${supabaseUrl}/storage/v1/object/public/${STORAGE_BUCKET}/${path}-${size}.jpg`;
}

const SIZES = '(max-width: 639px) 85vw, (max-width: 1023px) 45vw, 400px';

function photoPicture(photo: SitePhoto, urls: PhotoUrls): { href: string; picture: string } | null {
  const alt = escapeHtml(photo.alt);
  const img = (src: string, srcset = '') =>
    `<img src="${src}"${srcset ? ` srcset="${srcset}" sizes="${SIZES}"` : ''} width="800" height="1000" loading="lazy" decoding="async" alt="${alt}" />`;
  const builtin = BUILTIN_PATH.exec(photo.path);
  if (builtin) {
    const f = `${urls.assetBase}images/results/${builtin[1]}`;
    return {
      href: `images/results/${builtin[1]}-full.webp`,
      picture:
        `<picture>` +
        `<source type="image/avif" srcset="${f}-400.avif 400w, ${f}-800.avif 800w" sizes="${SIZES}" />` +
        `<source type="image/webp" srcset="${f}-400.webp 400w, ${f}-800.webp 800w" sizes="${SIZES}" />` +
        img(`${f}-800.jpg`) +
        `</picture>`,
    };
  }
  if (UPLOAD_PATH.test(photo.path) && urls.supabaseUrl) {
    const s800 = uploadUrl(urls.supabaseUrl, photo.path, 800);
    const s1600 = uploadUrl(urls.supabaseUrl, photo.path, 1600);
    return { href: s1600, picture: img(s800, `${s800} 800w, ${s1600} 1600w`) };
  }
  return null;
}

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

/** The inside of the price table: caption, header and one <tbody> per group. */
export function renderPrices(groups: PriceGroup[]): string {
  const head =
    `<caption class="visually-hidden">Цени на процедурите в евро, с включено ДДС</caption>` +
    `<thead class="visually-hidden"><tr><th scope="col">Процедура</th><th scope="col">Цена</th></tr></thead>`;
  const body = groups
    .map(
      (g) =>
        `<tbody><tr class="pricelist__group"><th scope="rowgroup" colspan="2">${escapeHtml(g.title)}</th></tr>` +
        g.items
          .map(
            (i) =>
              `<tr><th scope="row">${escapeHtml(i.name)}</th><td class="pricelist__price">${escapeHtml(i.price)}</td></tr>`,
          )
          .join('') +
        `</tbody>`,
    )
    .join('');
  return head + body;
}

/** "Коя съм аз": quote, optional text and the short points. */
export function renderAbout(about: AboutContent): string {
  let html = '';
  if (about.quote.trim())
    html += `<blockquote class="about__quote"><p>${escapeHtml(about.quote)}</p></blockquote>`;
  if (about.intro.trim()) html += `<div class="about__text">${paragraphs(about.intro)}</div>`;
  if (about.points.length)
    html +=
      `<ul class="credentials">` +
      about.points
        .map(
          (p) =>
            `<li><strong>${escapeHtml(p.title)}</strong>${p.text ? `<span>${escapeHtml(p.text)}</span>` : ''}</li>`,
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
        `<div class="faq-item__answer">${paragraphs(f.answer)}</div></details>`,
    )
    .join('');
}

export function renderRegion(region: ContentRegion, c: SiteContent, urls: PhotoUrls): string {
  switch (region) {
    case 'photos':
      return renderPhotos(c.photos, urls);
    case 'prices':
      return renderPrices(c.prices);
    case 'about':
      return renderAbout(c.about);
    case 'faq':
      return renderFaq(c.faq);
  }
}

/** True when the region has nothing to show (its section is hidden then). */
export function isRegionEmpty(region: ContentRegion, c: SiteContent, urls: PhotoUrls): boolean {
  switch (region) {
    case 'photos':
      return shownPhotoCount(c.photos, urls) === 0;
    case 'prices':
      return c.prices.length === 0;
    case 'about':
      return false;
    case 'faq':
      return c.faq.length === 0;
  }
}

/** Short, stable fingerprint of one region's data (FNV-1a), to skip needless re-rendering. */
export function regionSignature(region: ContentRegion, c: SiteContent): string {
  const data =
    region === 'photos' ? c.photos.map(({ path, alt }) => ({ path, alt })) : (c[region] as unknown);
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
  out = out.replace(
    '<!-- content:photo-count -->',
    `1 / ${Math.max(1, shownPhotoCount(c.photos, urls))}`,
  );
  return out;
}
