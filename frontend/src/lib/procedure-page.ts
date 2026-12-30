/**
 * The own page of a procedure (/<slug>/; procedure.html?p=<slug> until the next build): its photos
 * in a carousel at the top, then its title, the box with its price, duration and how long it
 * lasts, its text, and at the end a carousel with the related procedures (touch-up, upkeep …). Everything comes from the procedures the admin edits
 * ("Процедури"), the price from the price list when a row is linked to it; pure functions,
 * rendered in the browser by modules/procedure-page.ts.
 */
import { CONSULTATION_PAGE } from './consultation.ts';
import {
  defaultPhotoAlt,
  escapeHtml,
  paragraphs,
  PRICE_CATEGORIES,
  PRICES_PAGE,
  PROCEDURES_PAGE,
  photoFile,
  procedureHref,
  procedureCardPhoto,
  procedureLinks,
  procedurePages,
  procedurePhotos,
  procedureRefs,
  slugify,
  uploadUrl,
  type PhotoFiles,
  type PhotoUrls,
  type Procedure,
  type ProcedureBlock,
  type ProcedureRef,
} from './site-content.ts';
import { faqJsonLd, offerPrice } from './seo.ts';

/**
 * The procedure an address names: by its slug or, for the addresses from before the slugs were
 * permanent, by its name. A main procedure comes with its related ones.
 */
export function findProcedure(procedures: Procedure[], slug: string): ProcedureRef | null {
  const refs = [...procedurePages(procedures), ...procedureRefs(procedures)];
  return (
    refs.find((r) => r.slug === slug) ??
    refs.find((r) => slugify(r.procedure.name) === slug) ??
    null
  );
}

/** Where that procedure is, relative to the site root ("hairstroke/"). */
export function procedureTarget(procedures: Procedure[], slug: string): string | null {
  const ref = findProcedure(procedures, slug);
  return ref ? (procedureLinks(procedures).get(ref.slug) ?? null) : null;
}

/** The text of the procedure's page. */
export function procedureText(ref: ProcedureRef): string {
  return ref.procedure.details?.trim() ?? '';
}

/** The title inside the page: its own one, or the name shown on the card. */
export const pageHeading = (ref: ProcedureRef): string =>
  ref.procedure.pageTitle?.trim() || ref.procedure.name;

/** "Микроблейдинг на вежди" from the title "Микроблейдинг на вежди в София". */
const serviceName = (ref: ProcedureRef): string => pageHeading(ref).replace(/\s+в София$/i, '');

/** Up to 155 characters of the text for the meta description, cut at a word. */
export function metaDescription(ref: ProcedureRef): string {
  const text = procedureText(ref).replace(/\s+/g, ' ').trim();
  if (text.length > 155) {
    const cut = text.slice(0, 154);
    return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : 154)}…`;
  }
  // a short text says too little in the search results: the facts in front of it
  const price = ref.procedure.price?.trim();
  const facts = `${serviceName(ref)} в София при Мария Пеева${price ? ` – цена ${price}` : ''}.`;
  const full = [facts, text].filter(Boolean).join(' ');
  return full.length <= 155 ? full : text || `${full.slice(0, 154)}…`;
}

/**
 * The extra text blocks under the page text: a collapsible one is an open/close item that looks
 * like the FAQ (closed at first), an accented one sits on the plum booking background.
 */
export function renderProcedureBlocks(blocks: ProcedureBlock[] | undefined): string {
  if (!blocks?.length) return '';
  const items = blocks.map((b) => {
    const accent = b.accent ? ' procedure-block--accent' : '';
    if (b.collapse && b.title)
      return (
        `<details class="faq-item procedure-block procedure-block--collapse${accent}">` +
        `<summary><h2>${escapeHtml(b.title)}</h2></summary>` +
        `<div class="faq-item__answer">${paragraphs(b.text)}</div></details>`
      );
    return (
      `<div class="procedure-block${accent}">` +
      (b.title ? `<h2 class="procedure-block__title">${escapeHtml(b.title)}</h2>` : '') +
      `<div class="procedure-block__text">${paragraphs(b.text)}</div></div>`
    );
  });
  return `<div class="procedure__blocks">${items.join('')}</div>`;
}

const icon = (paths: string): string =>
  `<svg class="procedure__fact-icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">${paths}</svg>`;

/** The facts of the box, in the order they are shown. */
const FACTS = [
  {
    key: 'price',
    label: 'Цена',
    icon: icon(
      '<path d="M3.5 11.2V5a1.5 1.5 0 0 1 1.5-1.5h6.2a2 2 0 0 1 1.4.6l7.3 7.3a2 2 0 0 1 0 2.8l-5.7 5.7a2 2 0 0 1-2.8 0l-7.3-7.3a2 2 0 0 1-.6-1.4Z" /><circle cx="8" cy="8" r="1.4" />',
    ),
  },
  {
    key: 'duration',
    label: 'Времетраене',
    icon: icon('<circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" />'),
  },
  {
    key: 'lasting',
    label: 'Трайност',
    icon: icon(
      '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4M9 15l2.2 2.2L15.2 13" />',
    ),
  },
] as const;

const bookButton = (base: string): string =>
  `<a class="btn btn--primary" href="${escapeHtml(`${base}#booking`)}">Запиши час</a>`;

/**
 * One box with price, duration and how long the result lasts, each with an icon, and "Запиши час"
 * under them (client, 22 Dec). A fact the admin left empty is not shown; none at all: no box.
 */
export function renderProcedureFacts(item: Procedure, base: string): string {
  const facts = FACTS.flatMap(({ key, label, icon }) => {
    const value = item[key]?.trim();
    return value
      ? [`<div class="procedure__fact">${icon}<dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`]
      : [];
  });
  if (!facts.length) return '';
  return `<div class="procedure__facts"><dl>${facts.join('')}</dl>${bookButton(base)}</div>`;
}

/** The photos of a procedure without its main one, which is only for its card (client, 17 Dec). */
const pagePhotos = (item: Procedure): string[] =>
  (item.photos ?? []).filter((p) => p !== item.cover);

const FACT_SIZES = '(max-width: 639px) 85vw, 360px';
const RELATED_SIZES = '(max-width: 639px) 65vw, 320px';

/**
 * The related procedures at the end of the page as a carousel of small cards: photo, title and
 * price, nothing else (Delyan, 30 Dec). The whole card opens the page of that procedure. All of it
 * is real text in the HTML, also the cards that are swiped to. The slug stays the card's anchor,
 * for the old links to "mikrobleyding/#retush".
 */
export function renderRelated(refs: ProcedureRef[] | undefined, urls: PhotoUrls): string {
  if (!refs?.length) return '';
  const cards = refs.map((ref) => {
    const price = ref.procedure.price?.trim();
    const href = escapeHtml(`${urls.assetBase}${procedureHref(ref.slug)}`);
    return (
      `<li class="procedure-card related__card" id="${escapeHtml(ref.slug)}">` +
      procedureCardPhoto(ref.procedure, urls, RELATED_SIZES) +
      `<div class="procedure-card__body">` +
      `<h3 class="procedure-card__name"><a class="related__link" href="${href}">${escapeHtml(pageHeading(ref))}</a></h3>` +
      (price ? `<p class="related__price">${escapeHtml(price)}</p>` : '') +
      `</div></li>`
    );
  });
  return (
    `<section class="related" aria-labelledby="related-title">` +
    `<h2 class="related__title" id="related-title">Свързани процедури</h2>` +
    `<ul class="related__track">${cards.join('')}</ul></section>`
  );
}

const categoryLabel = (ref: ProcedureRef): string =>
  PRICE_CATEGORIES.find((c) => c.key === ref.procedure.category)?.label ?? '';

/**
 * Inside of <article data-procedure>: the photos, breadcrumb, title (h1),
 * key facts, text, buttons and the related procedures. `base` is the site's base path (links); `supabaseUrl` and
 * `files` say where the photos are (see PhotoUrls).
 */
export function renderProcedurePage(
  ref: ProcedureRef,
  { base, supabaseUrl, files }: { base: string; supabaseUrl: string | null; files?: PhotoFiles },
): string {
  const urls: PhotoUrls = { assetBase: base, supabaseUrl, files };
  const item = ref.procedure;
  const heading = escapeHtml(pageHeading(ref));
  const facts = renderProcedureFacts(item, base);
  const cat = categoryLabel(ref);
  const text = procedureText(ref);
  const slides = pagePhotos(item);
  const photos =
    (supabaseUrl || files) && slides.length
      ? `<section class="procedure__gallery" aria-label="${escapeHtml(`Снимки: ${item.name}`)}">` +
        procedurePhotos(item.name, slides, urls, 'procedure-photos', {
          eagerFirst: true,
          sizes: FACT_SIZES,
          alts: item.photoAlts,
        }) +
        `</section>`
      : '';
  const catHref = `${base}${PROCEDURES_PAGE}#${item.category}`;
  return (
    // the photos come first, at the very top of the page (client, 10 Dec)
    photos +
    `<nav class="procedure__crumbs" aria-label="Път до страницата"><ol>` +
    `<li><a href="${escapeHtml(`${base}${PROCEDURES_PAGE}`)}">Процедури</a></li>` +
    (cat ? `<li><a href="${escapeHtml(catHref)}">${escapeHtml(cat)}</a></li>` : '') +
    `<li><span aria-current="page">${heading}</span></li></ol></nav>` +
    `<div class="procedure__body">` +
    `<h1 class="section-title procedure__title">${heading}</h1>` +
    facts +
    (text ? `<div class="procedure__text">${paragraphs(text)}</div>` : '') +
    renderProcedureBlocks(item.blocks) +
    `<div class="procedure__actions">` +
    // the booking button is in the box above; without a box it is here
    (facts ? '' : bookButton(base)) +
    `<a class="btn btn--pink" href="${escapeHtml(`${base}${CONSULTATION_PAGE}?p=${ref.slug}`)}">Безплатна консултация</a>` +
    `<a class="btn btn--outline" href="${escapeHtml(`${base}${PRICES_PAGE}#${item.category}`)}">Всички цени</a>` +
    `</div>` +
    renderRelated(ref.sections, urls) +
    `</div>`
  );
}

/** Shown when the address names no procedure (renamed, removed or mistyped). */
export function renderProcedureMissing(base: string): string {
  return (
    `<h1 class="section-title procedure__title">Процедурата не е намерена</h1>` +
    `<p class="procedure__missing">Може да е преименувана или вече да не се предлага.</p>` +
    `<div class="procedure__actions">` +
    `<a class="btn btn--primary" href="${escapeHtml(`${base}${PROCEDURES_PAGE}`)}">Всички процедури</a>` +
    `</div>`
  );
}

// ------------------------------------------------------------------ static page of a procedure
// Search engines and AI assistants mostly read a page without running JavaScript, so the build
// also writes every procedure as its own page (/<slug>/index.html) with the procedure's
// title, description, text and structured data already in the HTML. The browser renders the
// body again only when the admin changed it since; the title, H1 and address stay as built.

const SITE_NAME = 'Mariya Peeva PMU Studio';

/** "<Процедура> в София – цена и резултати | Mariya Peeva PMU Studio" (client's SEO list). */
export const procedureTitle = (ref: ProcedureRef): string =>
  `${serviceName(ref)} в София – цена и резултати | ${SITE_NAME}`;

/** The same signature modules/procedure-page.ts gives a rendered procedure (no second render). */
export const procedureSig = (ref: ProcedureRef): string =>
  JSON.stringify({
    slug: ref.slug,
    procedure: ref.procedure,
    ...(ref.sections ? { sections: ref.sections } : {}),
  });

const plain = (s: string): string =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * schema.org data of a procedure's page: the page itself, the procedure as a Service of the
 * studio (only what the page shows: title, text, category, prices, photos), the breadcrumb
 * Начало › Процедури › <category> › <name>, and the questions of its text blocks as an FAQPage.
 */
export function procedureJsonLd(
  ref: ProcedureRef,
  {
    siteUrl,
    supabaseUrl,
    files,
  }: { siteUrl: string; supabaseUrl: string | null; files?: PhotoFiles },
): Record<string, unknown> {
  const root = `${siteUrl.replace(/\/+$/, '')}/`;
  const url = `${root}${procedureHref(ref.slug)}`;
  const item = ref.procedure;
  const cat = categoryLabel(ref);
  const text = plain(procedureText(ref));
  const photos = [...new Set([item.cover, ...(item.photos ?? [])])].flatMap((p) => {
    if (!p) return [];
    const stem = files?.[p];
    if (stem) return [`${root}${photoFile(stem, 'webp')}`];
    return supabaseUrl ? [uploadUrl(supabaseUrl, p, 1600)] : [];
  });
  const service: Record<string, unknown> = {
    '@type': 'Service',
    '@id': `${url}#service`,
    name: pageHeading(ref),
    url,
    provider: { '@id': `${root}#studio` },
    areaServed: { '@type': 'City', name: 'София' },
  };
  if (text) service.description = text;
  if (cat) service.serviceType = cat;
  if (photos.length) service.image = photos;
  // the procedure's own price, then the ones on the cards of the related ones
  const offers = [ref, ...(ref.sections ?? [])].flatMap((r) => {
    const price = offerPrice(r.procedure.price ?? '');
    if (!Object.keys(price).length) return [];
    const own = r === ref;
    return [
      {
        '@type': 'Offer',
        name: pageHeading(r),
        url: own ? url : `${url}#${r.slug}`,
        availability: 'https://schema.org/InStock',
        ...price,
      },
    ];
  });
  if (offers.length) service.offers = offers.length === 1 ? offers[0] : offers;
  const questions = (item.blocks ?? []).flatMap((b) =>
    b.title?.trim().endsWith('?') ? [{ question: b.title.trim(), answer: plain(b.text) }] : [],
  );
  const faq = faqJsonLd(questions, url);
  if (faq) delete faq['@context'];
  const crumbs = [
    { name: 'Начало', item: root },
    { name: 'Процедури', item: `${root}${PROCEDURES_PAGE}` },
    ...(cat ? [{ name: cat, item: `${root}${PROCEDURES_PAGE}#${item.category}` }] : []),
    { name: pageHeading(ref), item: url },
  ];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: procedureTitle(ref),
        description: metaDescription(ref),
        inLanguage: 'bg',
        isPartOf: { '@id': `${root}#website` },
        about: { '@id': `${url}#service` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
        ...(photos[0] ? { primaryImageOfPage: photos[0] } : {}),
      },
      service,
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, ...c })),
      },
      ...(faq ? [faq] : []),
    ],
  };
}

/** Sets the content="" of <meta name|property="key"> in built HTML (the attribute may wrap). */
function setMetaContent(html: string, key: string, value: string): string {
  const re = new RegExp(`(<meta\\s+(?:name|property)="${key}"\\s+content=")[^"]*(")`);
  return html.replace(re, (_m, a: string, b: string) => `${a}${escapeHtml(value)}${b}`);
}

/**
 * The built procedure.html turned into the static page of one procedure: its title, description,
 * address (canonical, og:url), the rendered procedure instead of the empty placeholder, and its
 * structured data. `siteUrl` is the public address of the site (no trailing slash needed).
 * `index: false` keeps the page out of the search engines (see procedureSubpages).
 */
export function staticProcedureHtml(
  template: string,
  ref: ProcedureRef,
  opts: {
    siteUrl: string;
    base: string;
    supabaseUrl: string | null;
    files?: PhotoFiles;
    index?: boolean;
  },
): string {
  const root = `${opts.siteUrl.replace(/\/+$/, '')}/`;
  const url = `${root}${procedureHref(ref.slug)}`;
  const title = procedureTitle(ref);
  const description = metaDescription(ref);
  let html = template.replace(
    /<title>[\s\S]*?<\/title>/,
    () => `<title>${escapeHtml(title)}</title>`,
  );
  html = setMetaContent(
    html,
    'robots',
    opts.index === false ? 'noindex, follow' : 'index, follow, max-image-preview:large',
  );
  html = setMetaContent(html, 'description', description);
  html = setMetaContent(html, 'og:title', title);
  html = setMetaContent(html, 'og:description', description);
  html = setMetaContent(html, 'og:url', url);
  html = setMetaContent(html, 'twitter:title', title);
  html = setMetaContent(html, 'twitter:description', description);
  // shared links show the procedure's own photo; without one the studio's picture stays
  const photo = ref.procedure.photos?.[0] ?? ref.procedure.cover;
  const stem = photo && opts.files?.[photo];
  const image = stem
    ? `${root}${photoFile(stem, 'jpg')}`
    : photo && opts.supabaseUrl
      ? uploadUrl(opts.supabaseUrl, photo, 1600)
      : null;
  if (image) {
    const alt = ref.procedure.photoAlts?.[photo!] ?? defaultPhotoAlt(ref.procedure.name, 1);
    html = setMetaContent(html, 'og:image', image);
    html = setMetaContent(html, 'og:image:width', '1600');
    html = setMetaContent(html, 'og:image:height', '2000');
    html = setMetaContent(html, 'og:image:alt', alt);
    html = setMetaContent(html, 'twitter:image', image);
  }
  html = html.replace(
    /(<link\s+rel="canonical"\s+href=")[^"]*(")/,
    (_m, a: string, b: string) => `${a}${escapeHtml(url)}${b}`,
  );
  html = html.replace(
    /<div class="container" data-procedure>[\s\S]*?(<\/div>\s*<\/article>)/,
    (_m, end: string) =>
      `<div class="container" data-procedure data-slug="${escapeHtml(ref.slug)}" data-sig="${escapeHtml(procedureSig(ref))}">` +
      renderProcedurePage(ref, opts) +
      end,
  );
  html = html.replace(
    'class="section procedure" aria-busy="true"',
    'class="section procedure" aria-busy="false"',
  );
  const ld = JSON.stringify(procedureJsonLd(ref, opts)).replace(/</g, '\\u003c');
  return html.replace(
    '</head>',
    () => `<script type="application/ld+json">${ld}</script>\n  </head>`,
  );
}

/** Addresses the procedures had from 21 to 24 Dec 2026 (procedure/<name>/) → slug now. */
const OLD_ADDRESSES: Record<string, string> = {
  'mikrobleyding-na-vezhdi': 'mikrobleyding',
  'hairstroke-vezhdi': 'hairstroke',
  'retush-na-vezhdi-do-8-sedmitsi-sled-protsedura': 'retush',
  'godishna-poddrazhka': 'poddrazhka',
  'godishna-poddrazhka-na-vezhdi-za-novi-klienti': 'poddrazhka-novi-klienti',
  'laminirane-i-boyadisvane-na-migli': 'laminirane-na-migli',
  'keratinova-terapiya-za-migli': 'lash-filler',
  'keratinova-terapiya-i-boyadisvane-na-migli': 'lash-filler-boyadisvane',
  'izsvetlyavane-na-vezhdi-ustni-kontur-na-ustni': 'premahvane-na-permanenten-grim',
  'tatuirovka-do-10-sm': 'tatuirovka-do-10-sm',
  'tatuirovka-ot-10-do-20-sm': 'tatuirovka-10-20-sm',
  'sos-premahvane-na-mikrobleyding-i-tatuirovka-do-24-chasa-sled-protsedurata': 'sos-premahvane',
};

/** Every old address part with where it leads now, for the redirect pages of the build. */
export function oldAddresses(procedures: Procedure[]): Map<string, string> {
  const links = procedureLinks(procedures);
  const out = new Map<string, string>();
  for (const [old, slug] of Object.entries(OLD_ADDRESSES))
    if (links.has(slug)) out.set(old, links.get(slug)!);
  for (const r of procedureRefs(procedures)) {
    const old = slugify(r.procedure.name);
    if (!out.has(old)) out.set(old, links.get(r.slug)!);
  }
  return out;
}

/**
 * The page at an old address. GitHub Pages cannot answer with a 301; search engines treat an
 * immediate refresh with a canonical address as a permanent move, and it needs no script.
 */
export function redirectHtml(
  target: string,
  { siteUrl, base }: { siteUrl: string; base: string },
): string {
  const to = escapeHtml(`${base}${target}`);
  const canonical = `${siteUrl.replace(/\/+$/, '')}/${target.replace(/#.*$/, '')}`;
  return (
    `<!doctype html>\n<html lang="bg">\n  <head>\n    <meta charset="utf-8" />\n` +
    `    <title>Страницата е преместена | ${SITE_NAME}</title>\n` +
    `    <link rel="canonical" href="${escapeHtml(canonical)}" />\n` +
    `    <meta http-equiv="refresh" content="0; url=${to}" />\n` +
    `    <meta name="viewport" content="width=device-width, initial-scale=1" />\n  </head>\n` +
    `  <body>\n    <p>Страницата е преместена: <a href="${to}">отвори новия адрес</a>.</p>\n  </body>\n</html>\n`
  );
}

/**
 * The slug the address names: procedure.html?p=<slug>, a page /<slug>/, or an old
 * procedure/<slug>/. Empty when it names none.
 */
export function slugFromLocation(loc: { pathname: string; search: string }): string {
  const q = new URLSearchParams(loc.search).get('p')?.trim();
  return q || (/\/([a-z0-9-]{1,90})\/?$/.exec(loc.pathname)?.[1] ?? '');
}
