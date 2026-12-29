/*
 * Build-time SEO helpers (used by vite.config.ts, unit-tested in test/seo.test.ts).
 * Pure functions only: no DOM, no Node APIs, so they run both in Vite and in Vitest.
 */

/** Pages that search engines should index; everything else carries <meta name="robots" content="noindex">. */
export const INDEXABLE_PAGES = [
  '/',
  '/services.html',
  '/prices.html',
  '/consultation.html',
  '/procedures.html',
  '/terms.html',
  '/privacy.html',
  '/cookies.html',
] as const;

export interface FaqEntry {
  question: string;
  answer: string;
}

const decodeEntities = (s: string): string =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** Strips tags, decodes the basic entities and collapses whitespace. */
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

/**
 * Reads the FAQ accordion (<details class="faq-item"><summary>Q</summary><div …>A</div></details>)
 * so the FAQPage schema always matches the visible questions – one source of truth.
 */
export function extractFaq(html: string): FaqEntry[] {
  const items: FaqEntry[] = [];
  const re =
    /<details\b[^>]*class="[^"]*\bfaq-item\b[^"]*"[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g;
  for (const m of html.matchAll(re)) {
    const question = htmlToText(m[1]!);
    const answer = htmlToText(m[2]!);
    if (question && answer) items.push({ question, answer });
  }
  return items;
}

/** schema.org FAQPage for the given entries, or null when there are none. */
export function faqJsonLd(items: FaqEntry[], pageUrl: string): Record<string, unknown> | null {
  if (items.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq`,
    inLanguage: 'bg',
    mainEntity: items.map((i) => ({
      '@type': 'Question',
      name: i.question,
      acceptedAnswer: { '@type': 'Answer', text: i.answer },
    })),
  };
}

/** JSON for a <script type="application/ld+json"> block; "<" is escaped so no text can close the tag. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

/** Main pages first: services and prices matter most after the home page; legal pages least. */
const PRIORITY: Record<string, string> = {
  '/': '1.0',
  '/services.html': '0.8',
  '/prices.html': '0.8',
  '/consultation.html': '0.8',
  '/procedures.html': '0.5',
};

/**
 * sitemap.xml listing only the indexable pages, then `extra` ones such as the page of each
 * main procedure ('/<slug>/').
 */
export function sitemapXml(
  siteUrl: string,
  lastmod: string,
  pages: readonly string[] = INDEXABLE_PAGES,
  extra: readonly string[] = [],
): string {
  const base = trimSlash(siteUrl);
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const urls = [...pages, ...extra]
    .map(
      (p) =>
        `  <url>\n    <loc>${xml(`${base}${p}`)}</loc>\n    <lastmod>${lastmod}</lastmod>\n` +
        `    <priority>${PRIORITY[p] ?? (extra.includes(p) ? '0.8' : '0.3')}</priority>\n  </url>`,
    )
    .join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );
}

/**
 * robots.txt. Private pages are kept out of the index with a noindex meta tag (not Disallow),
 * because a blocked page cannot be crawled, so search engines would never see its noindex.
 */
/**
 * AI search and assistant crawlers, named so it is explicit that the studio wants to be found and
 * quoted by them (they would also follow "*"). Training-only crawlers fall under "*" as well.
 */
export const AI_CRAWLERS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'PerplexityBot',
  'Perplexity-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'Google-Extended',
  'Applebot',
  'Applebot-Extended',
  'Bingbot',
  'DuckAssistBot',
  'MistralAI-User',
] as const;

export function robotsTxt(siteUrl: string): string {
  const rules = 'Allow: /\nDisallow: /api/\n';
  const ai = AI_CRAWLERS.map((bot) => `User-agent: ${bot}`).join('\n');
  return (
    `User-agent: *\n${rules}\n# AI search and assistants\n${ai}\n${rules}\n` +
    `Sitemap: ${trimSlash(siteUrl)}/sitemap.xml\n`
  );
}

/** Accepts only a plain Search Console token (letters, digits, "-" and "_"). */
export function isValidVerificationToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{10,100}$/.test(token);
}

// ------------------------------------------------------------------ prices, breadcrumbs, llms.txt
// Generative search (ChatGPT, Perplexity, Gemini, Google AI Overviews) quotes facts it can read
// without running JavaScript, so the price list, the FAQ and the key facts are also written into
// structured data and into a plain-text llms.txt at build time – from the same content the pages show.

/** The price list as search engines need it (types kept local so this file stays dependency-free). */
export interface SeoPriceGroup {
  title: string;
  items: { name: string; price: string; description?: string }[];
}

export type ParsedPrice =
  { kind: 'fixed'; price: string } | { kind: 'range'; min: string; max: string };

const num = (s: string) => s.replace(',', '.');

/**
 * Reads a shown price such as "249 €", "89–139 €" or "от 99 €". Returns null for anything
 * that is not a clear number in euro (e.g. "по договаряне"), so no wrong price reaches the schema.
 */
export function parsePrice(text: string): ParsedPrice | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!/(€|евро|EUR)/i.test(t)) return null;
  const range = t.match(
    /^(?:от )?(\d+(?:[.,]\d{1,2})?) ?[–—-] ?(\d+(?:[.,]\d{1,2})?) ?(?:€|евро|EUR)$/i,
  );
  if (range) {
    const [min, max] = [num(range[1]!), num(range[2]!)];
    return Number(min) < Number(max) ? { kind: 'range', min, max } : null;
  }
  const fixed = t.match(/^(\d+(?:[.,]\d{1,2})?) ?(?:€|евро|EUR)$/i);
  return fixed ? { kind: 'fixed', price: num(fixed[1]!) } : null;
}

/** The price of a schema.org Offer in euro; empty when the shown price has no clear number. */
export function offerPrice(text: string): Record<string, unknown> {
  const p = parsePrice(text);
  if (p?.kind === 'fixed') return { price: p.price, priceCurrency: 'EUR' };
  if (p?.kind === 'range')
    return {
      priceSpecification: {
        '@type': 'PriceSpecification',
        minPrice: p.min,
        maxPrice: p.max,
        priceCurrency: 'EUR',
        valueAddedTaxIncluded: true,
      },
    };
  return {};
}

const base = (siteUrl: string) => `${trimSlash(siteUrl)}/`;

/**
 * schema.org OfferCatalog of the studio's procedures with their prices (EUR, VAT included).
 * Items without a readable price are still listed as services, just without a price.
 */
export function priceCatalogJsonLd(
  groups: SeoPriceGroup[],
  siteUrl: string,
  pagePath = 'prices.html',
): Record<string, unknown> | null {
  const root = base(siteUrl);
  const pageUrl = `${root}${pagePath}`;
  const catalogs = groups
    .filter((g) => g.items.length > 0)
    .map((g) => ({
      '@type': 'OfferCatalog',
      name: g.title,
      itemListElement: g.items.map((item) => {
        const service: Record<string, unknown> = {
          '@type': 'Service',
          name: item.name,
          category: g.title,
          provider: { '@id': `${root}#studio` },
          areaServed: { '@type': 'City', name: 'София' },
        };
        const desc = item.description ? htmlToText(item.description) : '';
        if (desc) service.description = desc;
        const offer: Record<string, unknown> = {
          '@type': 'Offer',
          itemOffered: service,
          url: pageUrl,
          availability: 'https://schema.org/InStock',
          ...offerPrice(item.price),
        };
        return offer;
      }),
    }));
  if (catalogs.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'OfferCatalog',
    '@id': `${pageUrl}#catalog`,
    name: 'Процедури и цени – Mariya Peeva PMU Studio',
    url: pageUrl,
    itemListElement: catalogs,
  };
}

/** BreadcrumbList "Начало › <page>" for an inner page. */
export function breadcrumbJsonLd(siteUrl: string, pagePath: string, name: string) {
  const root = base(siteUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало', item: root },
      { '@type': 'ListItem', position: 2, name, item: `${root}${pagePath}` },
    ],
  };
}

export interface LlmsFacts {
  phoneDisplay: string;
  /** Studio address on one line; empty = left out. */
  address?: string;
  /** Google Maps link for the address. */
  mapUrl?: string;
  instagram: string;
  prices: SeoPriceGroup[];
  faq: FaqEntry[];
  /** Every procedure with the address of its own page (relative to the site) and a short text. */
  procedures?: { name: string; path: string; summary: string }[];
  /** Extra one-line facts shown on the site (award, years of experience). */
  highlights?: string[];
}

const oneLine = (s: string) => htmlToText(s).replace(/\s+/g, ' ');

/**
 * llms.txt (https://llmstxt.org): a short Markdown summary for AI assistants with the facts
 * they are most often asked about – who, where, what, how much and how to book.
 * Built only from the site's own content and contacts; nothing is invented here.
 */
export function llmsTxt(siteUrl: string, facts: LlmsFacts): string {
  const root = base(siteUrl);
  const lines: string[] = [
    '# Mariya Peeva PMU Studio',
    '',
    '> Студио за перманентен грим в София на Мария Пеева: микроблейдинг на вежди по метода PhiBrows, ' +
      'микропигментация косъм по косъм, ламиниране на мигли и Nano Removal (премахване на стар пигмент). ' +
      'Цените са в евро с включено ДДС. Час се записва онлайн от началната страница или по телефона.',
    '',
    '## Основни факти',
    '',
    '- Мастер: Мария Пеева, мастер по перманентен грим',
    '- Град: София, България',
    ...(facts.address ? [`- Адрес: ${oneLine(facts.address)}`] : []),
    ...(facts.mapUrl ? [`- Карта: ${facts.mapUrl}`] : []),
    '- Работно време: понеделник – събота, 09:00 – 19:00',
    `- Телефон за записване: ${facts.phoneDisplay}`,
  ];
  if (facts.instagram) lines.push(`- Instagram: https://www.instagram.com/${facts.instagram}/`);
  for (const h of facts.highlights ?? []) lines.push(`- ${oneLine(h)}`);
  lines.push('- Език: български', '');

  const groups = facts.prices.filter((g) => g.items.length > 0);
  if (groups.length) {
    lines.push('## Цени (евро, с ДДС)', '');
    for (const g of groups) {
      lines.push(`### ${oneLine(g.title)}`, '');
      for (const i of g.items) lines.push(`- ${oneLine(i.name)}: ${oneLine(i.price)}`);
      lines.push('');
    }
  }
  if (facts.procedures?.length) {
    lines.push('## Процедури', '');
    for (const p of facts.procedures)
      lines.push(`- [${oneLine(p.name)}](${root}${p.path}): ${oneLine(p.summary)}`);
    lines.push('');
  }
  if (facts.faq.length) {
    lines.push('## Често задавани въпроси', '');
    for (const f of facts.faq) lines.push(`### ${oneLine(f.question)}`, '', oneLine(f.answer), '');
  }
  lines.push(
    '## Страници',
    '',
    `- [Начало](${root}): резултати преди и след, отзиви, за Мария, въпроси, записване`,
    `- [Процедури](${root}services.html): снимки на всяка процедура`,
    `- [Цени](${root}prices.html): пълен ценоразпис с описания`,
    `- [Безплатна консултация по снимка](${root}consultation.html): изпращане на снимка и телефон, отговор във Viber в рамките на деня`,
    `- [Информация за процедурите](${root}procedures.html): противопоказания, подготовка, грижа след процедура, информирано съгласие`,
    '',
    '## Optional',
    '',
    `- [Политика за поверителност](${root}privacy.html)`,
    `- [Общи условия](${root}terms.html)`,
    '',
  );
  return lines.join('\n');
}
