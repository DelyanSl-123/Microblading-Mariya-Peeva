import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AI_CRAWLERS,
  breadcrumbJsonLd,
  extractFaq,
  llmsTxt,
  parsePrice,
  priceCatalogJsonLd,
  faqJsonLd,
  htmlToText,
  isValidVerificationToken,
  jsonLdScript,
  robotsTxt,
  sitemapXml,
} from '../src/lib/seo';
import { DEFAULT_CONTENT, fillContentMarkers } from '../src/lib/site-content';

describe('htmlToText', () => {
  it('strips tags, decodes entities and collapses whitespace', () => {
    expect(htmlToText('<p>\n  Да &amp; не <em>сега</em> .\n</p>')).toBe('Да & не сега.');
  });
  it('keeps the space before a dash', () => {
    expect(htmlToText('12 и 24 месеца — зависи')).toBe('12 и 24 месеца — зависи');
  });
  it('returns an empty string for markup without text', () => {
    expect(htmlToText('<div> <br /> </div>')).toBe('');
  });
});

describe('extractFaq', () => {
  it('reads question and answer from each FAQ accordion item', () => {
    const html = `
      <details class="faq-item" name="faq" open>
        <summary>Боли ли?</summary>
        <div class="faq-item__answer"><p>Почти не.</p></div>
      </details>
      <details class="faq-item"><summary>Колко трае?</summary><p>12–24 месеца.</p></details>`;
    expect(extractFaq(html)).toEqual([
      { question: 'Боли ли?', answer: 'Почти не.' },
      { question: 'Колко трае?', answer: '12–24 месеца.' },
    ]);
  });
  it('ignores other <details> and items without an answer', () => {
    const html = `<details class="other"><summary>X</summary><p>Y</p></details>
      <details class="faq-item"><summary>Празен</summary></details>`;
    expect(extractFaq(html)).toEqual([]);
  });
  it('finds every question of the real home page (built with the default content)', () => {
    const html = fillContentMarkers(
      readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8'),
      DEFAULT_CONTENT,
      { assetBase: '/', supabaseUrl: null },
    );
    const faq = extractFaq(html);
    const visible = html.match(/class="faq-item"/g)?.length ?? 0;
    expect(visible).toBeGreaterThan(0);
    expect(faq).toHaveLength(visible);
    for (const f of faq) {
      expect(f.question).toMatch(/\?$/);
      expect(f.answer.length).toBeGreaterThan(20);
      expect(f.answer).not.toMatch(/[<>]/);
    }
  });
});

describe('faqJsonLd', () => {
  it('returns null without questions', () => {
    expect(faqJsonLd([], 'https://x.bg/')).toBeNull();
  });
  it('builds a FAQPage with Question/Answer pairs', () => {
    const ld = faqJsonLd([{ question: 'В?', answer: 'О.' }], 'https://x.bg/');
    expect(ld).toMatchObject({
      '@type': 'FAQPage',
      '@id': 'https://x.bg/#faq',
      mainEntity: [{ '@type': 'Question', name: 'В?', acceptedAnswer: { text: 'О.' } }],
    });
  });
});

describe('jsonLdScript', () => {
  it('cannot be closed early by text in the data', () => {
    const out = jsonLdScript({ text: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('</script>');
    expect(JSON.parse(out).text).toBe('</script><script>alert(1)</script>');
  });
});

describe('sitemap and robots', () => {
  it('lists only indexable pages with lastmod, without a double slash', () => {
    const xml = sitemapXml('https://x.github.io/Repo/', '2026-11-30');
    expect(xml).toContain('<loc>https://x.github.io/Repo/</loc>');
    for (const page of ['consultation', 'privacy', 'terms', 'cookies', 'procedures']) {
      expect(xml).toContain(`<loc>https://x.github.io/Repo/${page}.html</loc>`);
    }
    expect(xml).toContain('<lastmod>2026-11-30</lastmod>');
    expect(xml).not.toMatch(/login|register|account|gallery|Repo\/\//);
  });
  it('points robots.txt at the sitemap and keeps the API out', () => {
    const txt = robotsTxt('https://studio.bg');
    expect(txt).toContain('Sitemap: https://studio.bg/sitemap.xml');
    expect(txt).toContain('Disallow: /api/');
  });
  it('lets AI search crawlers in by name, with the same API rule', () => {
    const txt = robotsTxt('https://studio.bg');
    for (const bot of AI_CRAWLERS) expect(txt).toContain(`User-agent: ${bot}\n`);
    expect(txt.match(/Disallow: \/api\//g)).toHaveLength(2);
    expect(txt).not.toMatch(/Disallow: \/\n/);
  });
  it('ranks the main pages above the legal ones', () => {
    const xml = sitemapXml('https://studio.bg', '2026-12-09');
    const prio = (p: string) =>
      xml.match(new RegExp(`${p}</loc>\\s*<lastmod>[^<]+</lastmod>\\s*<priority>([\\d.]+)`))?.[1];
    expect(prio('studio.bg/')).toBe('1.0');
    expect(prio('prices.html')).toBe('0.8');
    expect(prio('services.html')).toBe('0.8');
    expect(prio('terms.html')).toBe('0.3');
  });
  it('lists the page of every procedure after the main pages', () => {
    const xml = sitemapXml('https://studio.bg/', '2026-12-09', undefined, [
      '/procedure/retush/',
      '/procedure/a&b/',
    ]);
    expect(xml).toContain(
      '<loc>https://studio.bg/procedure/retush/</loc>\n    <lastmod>2026-12-09</lastmod>\n    <priority>0.6</priority>',
    );
    expect(xml).toContain('<loc>https://studio.bg/procedure/a&amp;b/</loc>');
    expect(xml.indexOf('cookies.html')).toBeLessThan(xml.indexOf('retush'));
  });
});

describe('parsePrice', () => {
  it.each([
    ['249 €', { kind: 'fixed', price: '249' }],
    ['12€', { kind: 'fixed', price: '12' }],
    ['19,50 €', { kind: 'fixed', price: '19.50' }],
    ['89 евро', { kind: 'fixed', price: '89' }],
    ['89–139 €', { kind: 'range', min: '89', max: '139' }],
    ['89 - 139 €', { kind: 'range', min: '89', max: '139' }],
    ['от 89 — 139 €', { kind: 'range', min: '89', max: '139' }],
  ])('reads %j', (text, want) => expect(parsePrice(text)).toEqual(want));
  it.each(['', 'по договаряне', '249', '249 лв.', '139–89 €', 'безплатно', '€', '1 2 €'])(
    'gives no price for %j',
    (text) => expect(parsePrice(text)).toBeNull(),
  );
});

describe('priceCatalogJsonLd', () => {
  const groups = [
    {
      title: 'Перманентен грим',
      items: [
        { name: 'PhiBrows микроблейдинг', price: '249 €', description: 'Косъм по <b>косъм</b>.' },
        { name: 'Консултация', price: 'по договаряне' },
      ],
    },
    { title: 'Nano Removal', items: [{ name: 'Татуировка 10–20 см', price: '89–139 €' }] },
    { title: 'Празна', items: [] },
  ];
  const ld = priceCatalogJsonLd(groups, 'https://x.github.io/Repo/') as Record<string, any>;

  it('lists each group with its services and euro prices', () => {
    expect(ld['@id']).toBe('https://x.github.io/Repo/prices.html#catalog');
    expect(ld.itemListElement).toHaveLength(2);
    const [brow, other] = ld.itemListElement[0].itemListElement;
    expect(brow).toMatchObject({
      '@type': 'Offer',
      price: '249',
      priceCurrency: 'EUR',
      itemOffered: {
        '@type': 'Service',
        name: 'PhiBrows микроблейдинг',
        description: 'Косъм по косъм.',
        provider: { '@id': 'https://x.github.io/Repo/#studio' },
      },
    });
    expect(other.price).toBeUndefined();
    expect(other.itemOffered.name).toBe('Консултация');
  });
  it('writes a price range as a price specification', () => {
    const offer = ld.itemListElement[1].itemListElement[0];
    expect(offer.price).toBeUndefined();
    expect(offer.priceSpecification).toMatchObject({ minPrice: '89', maxPrice: '139' });
  });
  it('returns null for an empty price list', () => {
    expect(priceCatalogJsonLd([], 'https://x.bg')).toBeNull();
    expect(priceCatalogJsonLd([{ title: 'A', items: [] }], 'https://x.bg')).toBeNull();
  });
  it('builds the same catalog from the real default prices', () => {
    const real = priceCatalogJsonLd(DEFAULT_CONTENT.prices, 'https://x.bg') as Record<string, any>;
    const offers = real.itemListElement.flatMap((c: any) => c.itemListElement);
    const count = DEFAULT_CONTENT.prices.reduce((n, g) => n + g.items.length, 0);
    expect(offers).toHaveLength(count);
    for (const o of offers) expect(o.price ?? o.priceSpecification).toBeDefined();
  });
});

describe('breadcrumbJsonLd', () => {
  it('links the home page and the inner page', () => {
    expect(breadcrumbJsonLd('https://x.bg/', 'prices.html', 'Цени').itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Начало', item: 'https://x.bg/' },
      { '@type': 'ListItem', position: 2, name: 'Цени', item: 'https://x.bg/prices.html' },
    ]);
  });
});

describe('llmsTxt', () => {
  const txt = llmsTxt('https://x.github.io/Repo', {
    phoneDisplay: '+359 894 434 053',
    instagram: 'studio',
    prices: DEFAULT_CONTENT.prices,
    faq: [{ question: 'Боли ли?', answer: '<p>Почти   не.</p>' }],
    highlights: ['Отличие: 1-во място'],
  });
  it('starts with the llmstxt.org header and summary', () => {
    expect(txt).toMatch(/^# Mariya Peeva PMU Studio\n\n> .+София/);
  });
  it('carries the contacts, prices, FAQ and page links', () => {
    expect(txt).toContain('- Телефон за записване: +359 894 434 053');
    expect(txt).toContain('- Instagram: https://www.instagram.com/studio/');
    expect(txt).toContain('- Отличие: 1-во място');
    expect(txt).toContain('- PhiBrows микроблейдинг: 249 €');
    expect(txt).toContain('### Боли ли?\n\nПочти не.');
    expect(txt).toContain('(https://x.github.io/Repo/prices.html)');
    expect(txt).not.toContain('Repo//');
  });
  it('links the own page of every procedure with its short text', () => {
    const withProcedures = llmsTxt('https://x.bg', {
      phoneDisplay: '1',
      instagram: '',
      prices: [],
      faq: [],
      procedures: [
        { name: 'Ретуш', path: 'procedure/retush/', summary: 'Освежаване <b>на</b> цвета.' },
      ],
    });
    expect(withProcedures).toContain(
      '## Процедури\n\n- [Ретуш](https://x.bg/procedure/retush/): Освежаване на цвета.',
    );
    expect(txt).not.toContain('\n## Процедури\n');
  });
  it('leaves out empty sections and a missing Instagram', () => {
    const bare = llmsTxt('https://x.bg', { phoneDisplay: '1', instagram: '', prices: [], faq: [] });
    expect(bare).not.toMatch(/Instagram|## Цени|## Често/);
  });
  it('gives the address and map link only when they are passed', () => {
    expect(txt).not.toMatch(/Адрес:|Карта:/);
    const withAddress = llmsTxt('https://x.bg', {
      phoneDisplay: '1',
      instagram: '',
      prices: [],
      faq: [],
      address: 'Студио Amaya, ул. „Тодор Колев“ 5, кв. Витоша, гр. София',
      mapUrl: 'https://maps.google.com/?q=x',
    });
    expect(withAddress).toContain(
      '- Адрес: Студио Amaya, ул. „Тодор Колев“ 5, кв. Витоша, гр. София',
    );
    expect(withAddress).toContain('- Карта: https://maps.google.com/?q=x');
  });
});

describe('isValidVerificationToken', () => {
  it.each(['abcDEF123_-xyz0987654321', 'a'.repeat(43)])('accepts %s', (t) =>
    expect(isValidVerificationToken(t)).toBe(true),
  );
  it.each(['', 'short', '<meta name="x">', 'abc def ghi jkl', 'a'.repeat(101)])('rejects %j', (t) =>
    expect(isValidVerificationToken(t)).toBe(false),
  );
});
