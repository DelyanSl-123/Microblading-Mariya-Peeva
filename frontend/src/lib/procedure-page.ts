/**
 * The own page of a procedure (procedure/<slug>/, built for every procedure; procedure.html?p=<slug>
 * until the next build): its photos in a carousel at the top
 * then its title, the box with its price, duration and how long it lasts, and its text. Everything
 * comes from the procedures the admin edits ("Процедури", separate from the price list, also the
 * price); pure functions, rendered in the browser by modules/procedure-page.ts.
 */
import { CONSULTATION_PAGE } from './consultation.ts';
import {
  escapeHtml,
  paragraphs,
  PRICE_CATEGORIES,
  PRICES_PAGE,
  PROCEDURE_PAGE,
  PROCEDURES_PAGE,
  procedureHref,
  procedurePhotos,
  procedureRefs,
  uploadUrl,
  type Procedure,
  type ProcedureBlock,
  type ProcedureRef,
} from './site-content.ts';
import { offerPrice } from './seo.ts';

export function findProcedure(procedures: Procedure[], slug: string): ProcedureRef | null {
  return procedureRefs(procedures).find((r) => r.slug === slug) ?? null;
}

/** The text of the procedure's page. */
export function procedureText(ref: ProcedureRef): string {
  return ref.procedure.details?.trim() ?? '';
}

/** The title inside the page: its own one, or the name shown on the card. */
export const pageHeading = (ref: ProcedureRef): string =>
  ref.procedure.pageTitle?.trim() || ref.procedure.name;

/** Up to ~155 characters of the text for the meta description, cut at a word. */
export function metaDescription(ref: ProcedureRef): string {
  const text = procedureText(ref).replace(/\s+/g, ' ').trim();
  const fallback = `${pageHeading(ref)} при Мария Пеева – Mariya Peeva PMU Studio.`;
  if (!text) return fallback;
  if (text.length <= 155) return text;
  const cut = text.slice(0, 154);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : 154)}…`;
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
        `<summary>${escapeHtml(b.title)}</summary>` +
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

const categoryLabel = (ref: ProcedureRef): string =>
  PRICE_CATEGORIES.find((c) => c.key === ref.procedure.category)?.label ?? '';

/**
 * Inside of <article data-procedure>: the photos, breadcrumb, title (h1),
 * key facts, text and buttons. `base` is the site's base path (links), `supabaseUrl` the photos' host.
 */
export function renderProcedurePage(
  ref: ProcedureRef,
  { base, supabaseUrl }: { base: string; supabaseUrl: string | null },
): string {
  const item = ref.procedure;
  const heading = escapeHtml(pageHeading(ref));
  const facts = renderProcedureFacts(item, base);
  const cat = categoryLabel(ref);
  const text = procedureText(ref);
  // the main photo is only for the procedure's card on the procedures page, never here
  // (client, 17 Dec): the carousel shows only the other photos
  const slides = (item.photos ?? []).filter((p) => p !== item.cover);
  const photos =
    supabaseUrl && slides.length
      ? `<section class="procedure__gallery" aria-label="${escapeHtml(`Снимки: ${item.name}`)}">` +
        procedurePhotos(item.name, slides, supabaseUrl, 'procedure-photos', {
          eagerFirst: true,
          sizes: '(max-width: 639px) 85vw, 360px',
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
    `</div></div>`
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
// also writes every procedure as its own page (procedure/<slug>/index.html) with the procedure's
// title, description, text and structured data already in the HTML. The browser then renders it
// again from the admin's latest content, as on procedure.html?p=<slug>.

const SITE_NAME = 'Mariya Peeva PMU Studio';

/** Page title of a procedure ("<title> | Mariya Peeva PMU Studio"). */
export const procedureTitle = (ref: ProcedureRef): string => `${pageHeading(ref)} | ${SITE_NAME}`;

/** The same signature modules/procedure-page.ts gives a rendered procedure (no second render). */
export const procedureSig = (ref: ProcedureRef): string =>
  JSON.stringify({ slug: ref.slug, procedure: ref.procedure });

const plain = (s: string): string =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * schema.org data of a procedure's page: the page itself, the procedure as a Service of the
 * studio (only what the page shows: title, text, category, price, photos) and the breadcrumb
 * Начало › Процедури › <category> › <name>.
 */
export function procedureJsonLd(
  ref: ProcedureRef,
  { siteUrl, supabaseUrl }: { siteUrl: string; supabaseUrl: string | null },
): Record<string, unknown> {
  const root = `${siteUrl.replace(/\/+$/, '')}/`;
  const url = `${root}${procedureHref(ref.slug)}`;
  const item = ref.procedure;
  const cat = categoryLabel(ref);
  const text = plain(procedureText(ref));
  const photos = supabaseUrl
    ? [...new Set([item.cover, ...(item.photos ?? [])].filter((p): p is string => !!p))].map((p) =>
        uploadUrl(supabaseUrl, p, 1600),
      )
    : [];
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
  const price = offerPrice(item.price ?? '');
  if (Object.keys(price).length) service.offers = { '@type': 'Offer', url, ...price };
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
 */
export function staticProcedureHtml(
  template: string,
  ref: ProcedureRef,
  opts: { siteUrl: string; base: string; supabaseUrl: string | null },
): string {
  const root = `${opts.siteUrl.replace(/\/+$/, '')}/`;
  const url = `${root}${procedureHref(ref.slug)}`;
  const title = procedureTitle(ref);
  const description = metaDescription(ref);
  let html = template.replace(
    /<title>[\s\S]*?<\/title>/,
    () => `<title>${escapeHtml(title)}</title>`,
  );
  html = setMetaContent(html, 'robots', 'index, follow, max-image-preview:large');
  html = setMetaContent(html, 'description', description);
  html = setMetaContent(html, 'og:title', title);
  html = setMetaContent(html, 'og:description', description);
  html = setMetaContent(html, 'og:url', url);
  html = setMetaContent(html, 'twitter:title', title);
  html = setMetaContent(html, 'twitter:description', description);
  html = html.replace(
    /(<link\s+rel="canonical"\s+href=")[^"]*(")/,
    (_m, a: string, b: string) => `${a}${escapeHtml(url)}${b}`,
  );
  html = html.replace(
    /<div class="container" data-procedure>[\s\S]*?(<\/div>\s*<\/article>)/,
    (_m, end: string) =>
      `<div class="container" data-procedure data-sig="${escapeHtml(procedureSig(ref))}">` +
      renderProcedurePage(ref, { base: opts.base, supabaseUrl: opts.supabaseUrl }) +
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

/**
 * The slug of the procedure the address names: procedure.html?p=<slug> (also the fallback for a
 * procedure added after the last build) or the static procedure/<slug>/.
 */
export function slugFromLocation(loc: { pathname: string; search: string }): string {
  const q = new URLSearchParams(loc.search).get('p')?.trim();
  if (q) return q;
  const m = /\/procedure\/([^/]+)\/?$/.exec(loc.pathname);
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]!).trim();
  } catch {
    return '';
  }
}

/**
 * On the "not found" page: a procedure the admin added after the last build has no static page
 * yet (the next build, minutes later, adds it), so its address leads to procedure.html?p=<slug>,
 * which shows it from the admin's latest content. Returns where to go, or null.
 */
export function missingProcedureRedirect(
  loc: { pathname: string; search: string },
  base: string,
): string | null {
  if (!/\/procedure\/[^/]+\/?$/.test(loc.pathname)) return null;
  const slug = slugFromLocation({ pathname: loc.pathname, search: '' });
  return /^[a-z0-9-]{1,90}$/.test(slug) ? `${base}${PROCEDURE_PAGE}?p=${slug}` : null;
}
