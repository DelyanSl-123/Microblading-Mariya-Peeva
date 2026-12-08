/*
 * Build-time SEO helpers (used by vite.config.ts, unit-tested in test/seo.test.ts).
 * Pure functions only: no DOM, no Node APIs, so they run both in Vite and in Vitest.
 */

/** Pages that search engines should index; everything else carries <meta name="robots" content="noindex">. */
export const INDEXABLE_PAGES = [
  '/',
  '/services.html',
  '/prices.html',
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
    .replace(/\s+([.,!?;:—])/g, '$1')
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

/** sitemap.xml listing only the indexable pages. */
export function sitemapXml(siteUrl: string, lastmod: string, pages = INDEXABLE_PAGES): string {
  const base = trimSlash(siteUrl);
  const urls = pages
    .map(
      (p) =>
        `  <url>\n    <loc>${base}${p}</loc>\n    <lastmod>${lastmod}</lastmod>\n` +
        `    <priority>${p === '/' ? '1.0' : '0.3'}</priority>\n  </url>`,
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
export function robotsTxt(siteUrl: string): string {
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${trimSlash(siteUrl)}/sitemap.xml\n`;
}

/** Accepts only a plain Search Console token (letters, digits, "-" and "_"). */
export function isValidVerificationToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{10,100}$/.test(token);
}
