import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_CONTENT,
  DEFAULT_HERO_LAYOUT,
  SECTION_KEYS,
  escapeHtml,
  fetchSiteContent,
  fillContentMarkers,
  fillTitles,
  guessCategory,
  isRegionEmpty,
  normalizeSectionOrder,
  orderSections,
  paragraphs,
  parseHeroLayout,
  parseSiteContent,
  pricedProcedures,
  procedureHref,
  procedureLinks,
  procedurePages,
  procedurePhotos,
  procedureRefs,
  procedureSubpages,
  regionSignature,
  renderAbout,
  renderFaq,
  renderHero,
  renderPhotos,
  renderPriceTabs,
  renderPrices,
  renderProcedureTabs,
  slugify,
  titleHtml,
  type PriceGroup,
  type Procedure,
  type SiteContent,
} from '../src/lib/site-content';

const urls = { assetBase: '/', supabaseUrl: 'https://abc.supabase.co' };
const clone = (c: SiteContent): SiteContent => JSON.parse(JSON.stringify(c));
const migration = readFileSync(
  resolve(import.meta.dirname, '../../supabase/migrations/20261205120000_site_content.sql'),
  'utf8',
);

describe('escaping', () => {
  it('escapes everything the admin types', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;',
    );
  });
  it('turns empty lines into paragraphs and single breaks into <br />', () => {
    expect(paragraphs('Едно\nдве\n\n\nТри <b>')).toBe('<p>Едно<br />две</p><p>Три &lt;b&gt;</p>');
    expect(paragraphs('   ')).toBe('');
  });
  it('never lets a FAQ, price or about text become markup', () => {
    const evil = '<script>alert(1)</script>';
    expect(renderFaq([{ question: evil, answer: evil }])).not.toContain('<script>');
    expect(
      renderPrices([{ title: evil, category: 'brows', items: [{ name: evil, price: evil }] }]),
    ).not.toContain('<script>');
    expect(
      renderPriceTabs([{ title: evil, category: 'lashes', items: [{ name: evil, price: evil }] }]),
    ).not.toContain('<script>');
    expect(
      renderAbout({ quote: evil, intro: evil, points: [{ title: evil, text: evil }] }),
    ).not.toContain('<script>');
  });
});

describe('parseSiteContent', () => {
  it('accepts the document of public.site_content()', () => {
    expect(parseSiteContent(clone(DEFAULT_CONTENT))).toEqual(DEFAULT_CONTENT);
  });
  it('rejects answers that are not the document', () => {
    expect(parseSiteContent(null)).toBeNull();
    expect(parseSiteContent([])).toBeNull();
    expect(parseSiteContent({ message: 'admin_only' })).toBeNull();
  });
  it('drops malformed entries and unsafe photo paths', () => {
    const c = parseSiteContent({
      photos: [
        { id: 1, path: 'uploads/0123456789abcdef0123456789abcdef', alt: 'OK' },
        { id: 2, path: '../../etc/passwd', alt: 'x' },
        { id: 3, path: 'https://evil.example/x', alt: 'x' },
        { id: 4, path: 'builtin/ba-02' },
      ],
      prices: [{ title: 'Група', items: [{ name: 'Ред', price: 5 }] }, 'x'],
      about: { quote: 1, points: [{ title: 'Т' }, { text: 'без заглавие' }] },
      faq: [{ question: 'В?', answer: 'О.' }, { question: 'само въпрос' }],
    });
    expect(c?.photos.map((p) => p.id)).toEqual([1]);
    expect(c?.prices).toEqual([]);
    expect(c?.about).toEqual({ quote: '', intro: '', points: [{ title: 'Т', text: '' }] });
    expect(c?.faq).toHaveLength(1);
  });
});

describe('rendering', () => {
  it('shows built-in photos with avif/webp/jpg sizes and uploads from Storage', () => {
    const html = renderPhotos(
      [
        { id: 1, path: 'builtin/ba-03', alt: 'Снимка 1' },
        { id: 2, path: 'uploads/0123456789abcdef0123456789abcdef', alt: 'Снимка "2"' },
      ],
      urls,
    );
    expect(html).toContain('/images/results/ba-03-400.avif 400w');
    expect(html).toContain('href="images/results/ba-03-full.webp"');
    expect(html).toContain(
      'https://abc.supabase.co/storage/v1/object/public/site-photos/uploads/0123456789abcdef0123456789abcdef-800.jpg',
    );
    expect(html).toContain('alt="Снимка &quot;2&quot;"');
    expect(html).toContain('aria-label="2 от 2"');
  });
  it('skips uploads when Supabase is not configured', () => {
    const photos = [{ id: 2, path: 'uploads/0123456789abcdef0123456789abcdef', alt: 'x' }];
    expect(renderPhotos(photos, { assetBase: '/', supabaseUrl: null })).toBe('');
    expect(
      isRegionEmpty(
        'photos',
        { ...DEFAULT_CONTENT, photos },
        { assetBase: '/', supabaseUrl: null },
      ),
    ).toBe(true);
  });
  it('puts every price group in the tab of its category', () => {
    const html = renderPriceTabs(DEFAULT_CONTENT.prices);
    const panels = [...html.matchAll(/<section[^>]*data-panel="([a-z]+)"[\s\S]*?<\/section>/g)];
    expect(panels.map((m) => m[1])).toEqual(['brows', 'lashes', 'removal']);
    expect(panels[0]![0]).toContain('PhiBrows микроблейдинг');
    expect(panels[0]![0]).not.toContain('Lash Filler');
    expect(panels[1]![0]).toContain('Lash Filler + боядисване');
    expect(panels[2]![0]).toContain('SOS премахване');
    expect(html).toContain('aria-labelledby="tab-lashes"');
    // a category without groups still has its panel, with a note
    const only = renderPriceTabs([DEFAULT_CONTENT.prices[0]!]);
    expect(only.match(/procedures__empty/g)).toHaveLength(2);
    expect(isRegionEmpty('prices', { ...DEFAULT_CONTENT, prices: [] }, urls)).toBe(false);
  });
  it('gives groups saved before categories existed a category from their title', () => {
    expect(guessCategory('Процедури за мигли')).toBe('lashes');
    expect(guessCategory('LASH')).toBe('lashes');
    expect(guessCategory('Премахване на пигмент')).toBe('removal');
    expect(guessCategory('Nano Removal')).toBe('removal');
    expect(guessCategory('Перманентен грим')).toBe('brows');
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [
        { title: 'Процедури за мигли', items: [{ name: 'Х', price: '1 €' }] },
        { title: 'Вежди', category: 'lips', items: [{ name: 'Х', price: '1 €' }] },
        { title: 'Мигли', category: 'removal', items: [{ name: 'Х', price: '1 €' }] },
      ],
    })!;
    expect(c.prices.map((g) => g.category)).toEqual(['lashes', 'brows', 'removal']);
  });
  it('procedures page: cards with name and links, no prices or texts; price page: names, texts and prices', () => {
    const groups = [
      {
        title: 'Мигли',
        category: 'lashes' as const,
        items: [
          { name: 'Ламиниране', price: '59 €', description: 'Ред 1\n<b>Ред 2</b>\n\nАбзац 2' },
          { name: 'Lash Filler', price: '15 €', description: '   ' },
        ],
      },
    ];
    const info = renderProcedureTabs([
      { name: 'Ламиниране', category: 'lashes' },
      { name: 'Lash Filler', category: 'lashes' },
    ]);
    // no group headings: the tab names the category; the panel title (h2) is followed by the cards
    expect(info).not.toContain('procedures__group');
    expect(info).not.toContain('>Мигли</h3>');
    expect(info).toContain('</h2><ul class="procedure-cards">');
    expect(info.match(/<li class="procedure-card">/g)).toHaveLength(2);
    // the name leads to the procedure's own page; no price (only on prices.html) and no text
    expect(info).toContain(
      '<h3 class="procedure-card__name"><a href="laminirane/">Ламиниране</a></h3><div class="procedure-card__actions">',
    );
    expect(info).not.toContain('59 €');
    expect(info).not.toContain('procedure-card__price');
    expect(info).not.toContain('Ред 1');
    // "Запиши час" goes to the booking form, "Виж детайли" to the procedure's page; both name it
    expect(info).toContain(
      '<a class="btn btn--primary procedure-card__book" href="./#booking">Запиши час<span class="visually-hidden"> – Lash Filler</span></a>',
    );
    expect(info).toContain(
      '<a class="procedure-card__more" href="lash-filler/">Виж детайли<span class="visually-hidden"> – Lash Filler</span><svg',
    );
    // the photo link repeats the name link, so it is hidden from keyboard and screen readers
    expect(info).toContain(
      '<a class="procedure-card__media" href="laminirane/" tabindex="-1" aria-hidden="true">',
    );
    expect(info).not.toContain('<table');
    const prices = renderPriceTabs(groups);
    expect(prices).toContain(
      '<th scope="row">Ламиниране<div class="pricelist__desc"><p>Ред 1<br />&lt;b&gt;Ред 2&lt;/b&gt;</p><p>Абзац 2</p></div></th>',
    );
    expect(prices).toContain('<th scope="row">Lash Filler</th>');
    expect(prices).toContain('59 €');
    expect(renderProcedureTabs([]).match(/data-panel=/g)).toHaveLength(3);
  });
  it('reads the description of a procedure; an empty or too long one is dropped', () => {
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [
        {
          title: 'Мигли',
          category: 'lashes',
          items: [
            { name: 'А', price: '1 €', description: '  Текст  ' },
            { name: 'Б', price: '1 €', description: '' },
            { name: 'В', price: '1 €', description: 'х'.repeat(601) },
            { name: 'Г', price: '1 €' },
          ],
        },
      ],
    })!;
    expect(c.prices[0]!.items).toEqual([
      { name: 'А', price: '1 €', description: 'Текст' },
      { name: 'Б', price: '1 €' },
      { name: 'В', price: '1 €' },
      { name: 'Г', price: '1 €' },
    ]);
  });
  it('reads "Удебели": only JSON true makes a name bold', () => {
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [
        {
          title: 'Вежди',
          category: 'brows',
          items: [
            { name: 'А', price: '1 €', bold: true },
            { name: 'Б', price: '1 €', bold: false },
            { name: 'В', price: '1 €', bold: 'true' },
            { name: 'Г', price: '1 €' },
          ],
        },
      ],
    })!;
    expect(c.prices[0]!.items).toEqual([
      { name: 'А', price: '1 €', bold: true },
      { name: 'Б', price: '1 €' },
      { name: 'В', price: '1 €' },
      { name: 'Г', price: '1 €' },
    ]);
  });
  it('shows a bold name in bold on the price page and on the procedures page', () => {
    const groups: PriceGroup[] = [
      {
        title: 'Вежди',
        category: 'brows',
        items: [
          { name: 'Микроблейдинг <b>', price: '249 €', bold: true, description: 'Текст' },
          { name: 'Ретуш', price: '79 €' },
        ],
      },
    ];
    const prices = renderPriceTabs(groups);
    expect(prices).toContain(
      '<th scope="row"><span class="pricelist__name is-bold">Микроблейдинг &lt;b&gt;</span><div class="pricelist__desc">',
    );
    expect(prices).toContain('<th scope="row">Ретуш</th>');
    const cards = renderProcedureTabs([
      { name: 'Микроблейдинг <b>', category: 'brows', bold: true },
      { name: 'Ретуш', category: 'brows' },
    ]);
    expect(cards.match(/procedure-card__name is-bold/g)).toHaveLength(1);
    expect(cards).toContain('<h3 class="procedure-card__name"><a');
  });
  it('procedures page: only the first photo of a procedure, on top of its card', () => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const B = 'uploads/fedcba9876543210fedcba9876543210';
    const procedures: Procedure[] = [
      { name: 'PhiBrows <x>', category: 'brows', photos: [A, B] },
      { name: 'Ретуш', category: 'brows', photos: [B] },
      { name: 'оформяне', category: 'brows' },
    ];
    const html = renderProcedureTabs(procedures, urls);
    // no carousels and no carousel buttons on the procedures page
    expect(html).not.toContain('data-ba-carousel');
    expect(html).not.toContain('<button');
    const src = (p: string, w = 800) =>
      `${urls.supabaseUrl}/storage/v1/object/public/site-photos/${p}-${w}.jpg`;
    // the first photo only: A once (PhiBrows), B once (Ретуш), never PhiBrows' second photo
    // (one picture per card: no blurred copy behind it any more)
    expect(html.match(/class="procedure-card__img" /g)).toHaveLength(2);
    expect(html).not.toContain('procedure-card__backdrop');
    expect(html.split(`src="${src(A)}"`)).toHaveLength(2);
    expect(html.split(`src="${src(B)}"`)).toHaveLength(2);
    expect(html.indexOf(src(A))).toBeLessThan(html.indexOf('PhiBrows &lt;x&gt;'));
    // described for image search (the link itself is hidden from screen readers), lazy, with a sharper copy for wide screens
    expect(html).toMatch(
      /<span class="procedure-card__photo"><img [^>]*srcset="[^"]*-800\.jpg 800w, [^"]*-1600\.jpg 1600w"[^>]*class="procedure-card__img" loading="lazy"[^>]*alt="PhiBrows &lt;x&gt; преди и след" \/><\/span>/,
    );
    // the name is escaped
    expect(html).toContain('>PhiBrows &lt;x&gt;</a></h3>');
    // a long name with a slash may wrap after it
    expect(renderProcedureTabs([{ name: 'PhiBrows/Boldbrows', category: 'brows' }])).toContain(
      '>PhiBrows/<wbr>Boldbrows</a></h3>',
    );
    expect(html).not.toContain('procedure-card__price');
    // without a photo: the first letter, capitalised, inside the hidden photo link
    expect(html).toContain(
      '<span class="procedure-card__photo procedure-card__photo--empty" data-letter="О"></span>',
    );
    // without Supabase (no address for the files) every card gets the letter
    const plain = renderProcedureTabs(procedures, { assetBase: '/', supabaseUrl: null });
    expect(plain).not.toContain('<img');
    expect(plain.match(/procedure-card__photo--empty/g)).toHaveLength(3);
  });
  it('procedures page: the card shows the main photo of the procedure, before the carousel ones', () => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const C = 'uploads/c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0';
    const html = renderProcedureTabs(
      [
        { name: 'С главна', category: 'brows', photos: [A], cover: C },
        { name: 'Само каросел', category: 'brows', photos: [A] },
        { name: 'Само главна', category: 'brows', cover: C },
      ],
      urls,
    );
    const srcs = [...html.matchAll(/<img src="[^"]*\/(uploads\/[0-9a-f]+)-800\.jpg"/g)].map(
      (m) => m[1],
    );
    expect(srcs).toEqual([C, A, C]);
  });
  it('reads the photos of a procedure: only upload paths, once each, at most 12', () => {
    const ok = (n: number) => `uploads/${n.toString(16).padStart(32, '0')}`;
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [],
      procedures: [
        {
          name: 'А',
          category: 'brows',
          photos: [
            ok(1),
            'https://evil.example/x.jpg',
            ok(1),
            5,
            ...Array.from({ length: 14 }, (_, i) => ok(i + 2)),
          ],
        },
        { name: 'Б', category: 'brows', photos: [] },
      ],
    })!;
    const photos = c.procedures[0]!.photos!;
    expect(photos[0]).toBe(ok(1));
    expect(photos).toHaveLength(12);
    expect(new Set(photos).size).toBe(12);
    expect(c.procedures[1]).toEqual({ name: 'Б', category: 'brows' });
  });
  it('procedures and prices are separate lists (client, 14 Dec)', () => {
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [{ title: 'Вежди', category: 'brows', items: [{ name: 'Само цена', price: '9 €' }] }],
      procedures: [
        { name: 'Само процедура', category: 'lashes', details: ' Текст ' },
        { name: 'Без раздел' },
        { name: ' ', category: 'brows' },
      ],
    })!;
    expect(c.prices[0]!.items).toEqual([{ name: 'Само цена', price: '9 €' }]);
    expect(c.procedures).toEqual([
      { name: 'Само процедура', category: 'lashes', details: 'Текст' },
    ]);
    const cards = renderProcedureTabs(c.procedures);
    expect(cards).toContain('Само процедура');
    expect(cards).not.toContain('Само цена');
    const prices = renderPriceTabs(c.prices);
    expect(prices).toContain('Само цена');
    expect(prices).not.toContain('Само процедура');
  });
  it('a database from before 14 Dec (no procedures): every price row is a procedure', () => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [
        {
          title: 'Процедури за мигли',
          items: [
            { name: 'Ламиниране', price: '59 €', description: 'Кратко', photos: [A], bold: true },
            { name: 'С текст', price: '1 €', description: 'Кратко', details: 'Дълго', cover: A },
          ],
        },
      ],
    })!;
    expect(c.procedures).toEqual([
      { name: 'Ламиниране', category: 'lashes', bold: true, details: 'Кратко', photos: [A] },
      { name: 'С текст', category: 'lashes', details: 'Дълго', cover: A },
    ]);
    // the price rows keep only what the price page shows
    expect(c.prices[0]!.items[1]).toEqual({ name: 'С текст', price: '1 €', description: 'Кратко' });
  });
  it('renders one tbody per price group, without the group titles', () => {
    const html = renderPrices(DEFAULT_CONTENT.prices);
    expect(html.match(/<tbody>/g)).toHaveLength(3);
    expect(html).not.toContain('pricelist__group');
    expect(html).not.toContain('Перманентен грим');
    expect(html).toContain('<td class="pricelist__price">89–139 €</td>');
  });
  it('leaves out an empty quote and an empty text', () => {
    const html = renderAbout({ quote: ' ', intro: '', points: [{ title: 'Опит', text: '' }] });
    expect(html).toBe('<ul class="credentials"><li><strong>Опит</strong></li></ul>');
  });
  it('opens only the first FAQ question', () => {
    const html = renderFaq(DEFAULT_CONTENT.faq);
    expect(html.match(/ open>/g)).toHaveLength(1);
    expect(html.match(/<details/g)).toHaveLength(DEFAULT_CONTENT.faq.length);
  });
  it('signatures change only when the data changes', () => {
    const a = regionSignature('faq', DEFAULT_CONTENT);
    expect(regionSignature('faq', clone(DEFAULT_CONTENT))).toBe(a);
    const b = clone(DEFAULT_CONTENT);
    b.faq[0]!.answer += '!';
    expect(regionSignature('faq', b)).not.toBe(a);
    // photo ids do not matter for what visitors see
    const c = clone(DEFAULT_CONTENT);
    c.photos[0]!.id = 99;
    expect(regionSignature('photos', c)).toBe(regionSignature('photos', DEFAULT_CONTENT));
  });
});

describe('fillContentMarkers', () => {
  const page = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
  const servicesPage = readFileSync(resolve(import.meta.dirname, '../services.html'), 'utf8');
  const pricesPage = readFileSync(resolve(import.meta.dirname, '../prices.html'), 'utf8');
  it('fills every region of the home page and stamps its signature', () => {
    const html = fillContentMarkers(page, DEFAULT_CONTENT, urls);
    for (const r of ['photos', 'about', 'faq'] as const)
      expect(html).toContain(
        `data-content="${r}" data-content-sig="${regionSignature(r, DEFAULT_CONTENT)}"`,
      );
    expect(html.match(/class="ba-photo"/g)).toHaveLength(9);
    expect(html).toContain('1 / 9');
    expect(html).not.toMatch(/data-content-section="\w+" hidden/);
  });
  it('fills the tab panels of the procedures page (no prices)', () => {
    const html = fillContentMarkers(servicesPage, DEFAULT_CONTENT, urls);
    expect(html).toContain(
      `data-content="procedures" data-content-sig="${regionSignature('procedures', DEFAULT_CONTENT)}"`,
    );
    expect(html.match(/role="tabpanel"/g)).toHaveLength(3);
    expect(html).toContain('<a href="lash-filler-boyadisvane/">Lash Filler + боядисване</a></h3>');
    expect(html).not.toContain('pricelist__price');
  });
  it('fills the tab panels of the price page', () => {
    const html = fillContentMarkers(pricesPage, DEFAULT_CONTENT, urls);
    expect(html).toContain(
      `data-content="prices" data-content-sig="${regionSignature('prices', DEFAULT_CONTENT)}"`,
    );
    expect(html.match(/role="tabpanel"/g)).toHaveLength(3);
    for (const k of ['brows', 'lashes', 'removal'])
      expect(html).toContain(`aria-controls="panel-${k}"`);
    expect(html).toContain('Lash Filler + боядисване');
  });
  it('hides the sections of empty regions', () => {
    const html = fillContentMarkers(
      page,
      { ...DEFAULT_CONTENT, photos: [], faq: [], prices: [] },
      urls,
    );
    expect(html).toContain('data-content-section="photos" hidden');
    expect(html).toContain('data-content-section="faq" hidden');
  });
});

describe('fetchSiteContent', () => {
  const config = { url: 'https://abc.supabase.co', key: 'sb_publishable_x' };
  it('calls the public RPC anonymously', async () => {
    let seen: [string, RequestInit] | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = [url, init];
      return new Response(JSON.stringify(DEFAULT_CONTENT), { status: 200 });
    }) as unknown as typeof fetch;
    await expect(fetchSiteContent(config, { fetchImpl })).resolves.toEqual(DEFAULT_CONTENT);
    expect(seen![0]).toBe('https://abc.supabase.co/rest/v1/rpc/site_content');
    expect((seen![1].headers as Record<string, string>).Authorization).toBeUndefined();
  });
  it('throws on an HTTP error or a wrong answer', async () => {
    const bad = (body: unknown, status: number) =>
      (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    await expect(fetchSiteContent(config, { fetchImpl: bad({}, 500) })).rejects.toThrow(/500/);
    await expect(fetchSiteContent(config, { fetchImpl: bad([], 200) })).rejects.toThrow(
      /unexpected/,
    );
  });
});

describe('defaults match the database seed', () => {
  it('every default price, FAQ question and point is in the migration', () => {
    for (const g of DEFAULT_CONTENT.prices) {
      expect(migration).toContain(`'${g.title}'`);
      for (const i of g.items)
        expect(migration).toContain(`jsonb_build_array('${i.name}', '${i.price}')`);
    }
    for (const f of DEFAULT_CONTENT.faq) {
      expect(migration).toContain(`'${f.question}'`);
      expect(migration).toContain(`'${f.answer}'`);
    }
    for (const p of DEFAULT_CONTENT.about.points)
      expect(migration).toContain(`'${p.title}', '${p.text}'`);
    expect(migration).toContain(`'${DEFAULT_CONTENT.about.quote}'`);
  });
});

describe('hero, sections, titles and reviews', () => {
  const urls = { assetBase: '/', supabaseUrl: null };

  it('older databases without the new parts keep the built-in ones', () => {
    const c = parseSiteContent({ photos: [], prices: [], faq: [], about: {} })!;
    expect(c.hero).toEqual(DEFAULT_CONTENT.hero);
    expect(c.sections).toEqual(SECTION_KEYS);
    expect(c.titles).toEqual({});
    expect(c.reviews).toEqual(DEFAULT_CONTENT.reviews);
  });

  it('reads the admin settings and drops bad entries', () => {
    const c = parseSiteContent({
      photos: [],
      prices: [],
      faq: [],
      hero: { line1: 'Ред', line2: '', ctaMain: ' ', ctaAlt: 'Б', yearsLabel: 'г' },
      sections: ['faq', 'faq', 'nope', 'about'],
      titles: { faq: ' Въпроси ', marquee: 'x', about: '' },
      reviews: [
        { author: 'А', rating: 5, date: '2026-11-01', text: 'т' },
        { author: 'Б', rating: 7, date: '2026-11-01', text: 'т' },
        { author: 'В', rating: 4, date: 'вчера', text: 'т' },
      ],
    })!;
    expect(c.hero).toEqual({
      line1: 'Ред',
      line2: '',
      ctaMain: 'Запиши час',
      ctaAlt: 'Б',
      yearsLabel: 'г',
    });
    expect(c.sections.slice(0, 3)).toEqual(['faq', 'about', 'results']);
    expect(c.sections).toHaveLength(SECTION_KEYS.length);
    expect(c.titles).toEqual({ faq: 'Въпроси' });
    expect(c.reviews.map((r) => r.author)).toEqual(['А']);
  });

  it('normalizes any section order to all keys once', () => {
    expect(normalizeSectionOrder(null)).toEqual(SECTION_KEYS);
    expect(normalizeSectionOrder(['booking'])[0]).toBe('booking');
  });

  it('renders the hero with formatting, escaped buttons and the years', () => {
    const html = renderHero(
      { line1: '[b]А[/b]<x>', line2: '', ctaMain: '<b>', ctaAlt: 'Б', yearsLabel: 'години' },
      '/base/',
      new Date('2026-12-05T12:00:00Z'),
    );
    expect(html).toContain(
      '<h1 class="hero__line" id="hero-title"><strong class="rt-b">А</strong>&lt;x&gt;</h1></div>',
    );
    expect(html).not.toContain('<p class="hero__line">');
    expect(html).toContain('href="#booking">&lt;b&gt;</a>');
    expect(html).toContain('<strong>1<sup>-во</sup></strong>');
    expect(html).toContain('<span>Шампионат “The\u00a0Queen’s\u00a0Night”</span>');
    expect(html).toMatch(/data-years-since="2022-12-04">4<\/strong> <span>години<\/span>/);
  });

  it('puts the section blocks in the admin order', () => {
    const html =
      'top\n  <!-- section:a -->A<!-- /section:a -->\n  <!-- section:b -->B<!-- /section:b -->\n  <!-- section:c -->C<!-- /section:c -->\nend';
    expect(orderSections(html, ['c', 'a'] as never)).toBe(
      'top\n  <!-- section:c -->C<!-- /section:c -->\n  <!-- section:a -->A<!-- /section:a -->\n  <!-- section:b -->B<!-- /section:b -->\nend',
    );
    // something between the blocks: left as it is
    const broken = html.replace('\n  <!-- section:b', '<p>x</p><!-- section:b');
    expect(orderSections(broken, ['c'] as never)).toBe(broken);
  });

  it('fills the titles: own ones formatted and marked, the rest the site default', () => {
    const html =
      '<h2 class="t" id="faq-title" data-section-title="faq">old</h2>' +
      '<h2 class="t"\n id="results-title" data-section-title="results">\nold\n</h2>';
    const out = fillTitles(html, { faq: 'Въпроси [i]и[/i] "отговори"' });
    expect(out).toContain(
      '<h2 class="t" id="faq-title" data-section-title="faq" data-title="Въпроси [i]и[/i] &quot;отговори&quot;">Въпроси <em class="rt-i">и</em> &quot;отговори&quot;</h2>',
    );
    expect(out).toContain('Реални <em>резултати</em></h2>');
    expect(titleHtml('faq', {})).toBe('Често задавани <em>въпроси</em>');
  });

  it('builds the page parts from the default content', () => {
    const html =
      '<div data-content="hero"><!-- content:hero --><!-- /content:hero --></div>' +
      '<section data-content-section="reviews"><p class="reviews__summary"><!-- content:reviews-summary --></p>' +
      '<ul data-content="reviews"><!-- content:reviews --><!-- /content:reviews --></ul>' +
      '<p><!-- content:review-count --></p></section>';
    const out = fillContentMarkers(html, DEFAULT_CONTENT, urls);
    expect(out).toContain('Микроблейдинг и микропигментация на вежди');
    expect(out).toContain('10 мнения в Google');
    expect(out).toContain('1 / 10');
    expect((out.match(/class="review"/g) ?? []).length).toBe(10);
    const empty = fillContentMarkers(html, { ...DEFAULT_CONTENT, reviews: [] }, urls);
    expect(empty).toContain('data-content-section="reviews" hidden');
  });

  it('formats "Коя съм аз" and FAQ answers but not the questions', () => {
    expect(
      renderAbout({
        quote: '[i]Ц[/i]',
        intro: '[b]А[/b]',
        points: [{ title: '[b]Т', text: '[b]П[/b]' }],
      }),
    ).toBe(
      '<blockquote class="about__quote"><p><em class="rt-i">Ц</em></p></blockquote>' +
        '<div class="about__text"><p><strong class="rt-b">А</strong></p></div>' +
        '<ul class="credentials"><li><strong>[b]Т</strong><span><strong class="rt-b">П</strong></span></li></ul>',
    );
    expect(renderFaq([{ question: '[b]В?', answer: '[b]О[/b]' }])).toContain(
      '<summary>[b]В?</summary><div class="faq-item__answer"><p><strong class="rt-b">О</strong></p></div>',
    );
  });
});

describe('hero layout (arrange mode)', () => {
  it('reads the layout, keeping every part once', () => {
    expect(parseHeroLayout(undefined)).toEqual(DEFAULT_HERO_LAYOUT);
    expect(parseHeroLayout({ blocks: ['facts', 'facts', 'x'], facts: ['years'] })).toEqual({
      blocks: ['facts', 'slogan', 'actions'],
      facts: ['years', 'award'],
    });
  });

  it('renders the hero parts in the saved order', () => {
    const html = renderHero(DEFAULT_CONTENT.hero, '/', new Date('2026-12-05T12:00:00Z'), {
      blocks: ['facts', 'slogan', 'actions'],
      facts: ['years', 'award'],
    });
    const order = [...html.matchAll(/data-(?:block|fact)="(\w+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['facts', 'years', 'award', 'slogan', 'actions']);
  });

  it('a new layout changes the hero signature, so the browser re-renders it', () => {
    const moved = {
      ...DEFAULT_CONTENT,
      heroLayout: { blocks: ['actions', 'slogan', 'facts'], facts: ['award', 'years'] },
    } as typeof DEFAULT_CONTENT;
    expect(regionSignature('hero', moved)).not.toBe(regionSignature('hero', DEFAULT_CONTENT));
  });
});

describe('pages of the procedures', () => {
  const procedures: Procedure[] = [
    { name: 'PhiBrows микроблейдинг', category: 'brows' },
    { name: 'Микроблейдинг + шейдинг', category: 'brows' },
    { name: 'Вежди/устни/очна линия', category: 'removal' },
    { name: 'PhiBrows микроблейдинг', category: 'removal' },
  ];
  it('makes an address in Latin letters from the name', () => {
    expect(slugify('PhiBrows микроблейдинг')).toBe('phibrows-mikrobleyding');
    expect(slugify('Щастие, ЮЖНО & Ъгъл')).toBe('shtastie-yuzhno-agal');
    expect(slugify('Café   №1')).toBe('cafe-no1');
    expect(slugify('!!!')).toBe('protsedura');
    expect(slugify('а'.repeat(200))).toHaveLength(80);
  });
  it('gives every procedure its own address; the same name twice gets "-2"', () => {
    expect(procedureRefs(procedures).map((r) => r.slug)).toEqual([
      'phibrows-mikrobleyding',
      'mikrobleyding-sheyding',
      'vezhdi-ustni-ochna-liniya',
      'phibrows-mikrobleyding-2',
    ]);
    expect(procedureHref('a-b')).toBe('a-b/');
  });

  const seo: Procedure[] = [
    { name: 'Ново име', category: 'brows', slug: 'mikrobleyding' },
    { name: 'Hairstroke', category: 'brows', slug: 'hairstroke' },
    {
      name: 'Ретуш',
      category: 'brows',
      slug: 'retush',
      sectionOf: ['mikrobleyding', 'hairstroke'],
      price: '1 €',
    },
    { name: 'Изгубена', category: 'brows', slug: 'izgubena', sectionOf: ['nyama'] },
  ];
  it('the saved address stays when the name changes; the site keeps some for itself', () => {
    expect(procedureRefs(seo)[0]!.slug).toBe('mikrobleyding');
    const refs = procedureRefs([
      { name: 'Images', category: 'brows' },
      { name: 'Ретуш', category: 'brows' },
      { name: 'Х', category: 'brows', slug: 'retush' },
    ]);
    expect(refs.map((r) => r.slug)).toEqual(['images-2', 'retush-2', 'retush']);
  });
  it('related procedures are on the pages chosen for them; every procedure has its address', () => {
    const pages = procedurePages(seo);
    expect(pages.map((p) => [p.slug, (p.sections ?? []).map((x) => x.slug)])).toEqual([
      ['mikrobleyding', ['retush']],
      ['hairstroke', ['retush']],
      ['izgubena', []],
    ]);
    expect(Object.fromEntries(procedureLinks(seo))).toEqual({
      mikrobleyding: 'mikrobleyding/',
      hairstroke: 'hairstroke/',
      retush: 'retush/',
      izgubena: 'izgubena/',
    });
    expect(procedureSubpages(seo).map((r) => r.slug)).toEqual(['retush']);
  });
  it('the linked price row gives the price of the page; without one the typed price stays', () => {
    const row = (procedure?: string) => [
      { title: 'Г', category: 'brows' as const, items: [{ name: 'Р', price: '79 €', procedure }] },
    ];
    expect(pricedProcedures({ procedures: seo, prices: row('retush') })[2]!.price).toBe('79 €');
    expect(pricedProcedures({ procedures: seo, prices: row() })[2]!.price).toBe('1 €');
    expect(seo[2]!.price).toBe('1 €');
  });
  it('price list: only the name of a linked row is a link, with an arrow', () => {
    const items = [
      { name: 'Ретуш', price: '79 €', procedure: 'retush', description: 'Текст' },
      { name: 'Оформяне', price: '12 €' },
      { name: 'Изтрита', price: '5 €', procedure: 'nyama' },
    ];
    document.body.innerHTML = renderPriceTabs(
      [{ title: 'Г', category: 'brows', items }],
      procedureLinks(seo),
    );
    const links = [...document.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['retush/']);
    expect(links[0]!.querySelector('.pricelist__link-text')!.textContent).toBe('Ретуш');
    expect(links[0]!.querySelector('[aria-hidden="true"]')!.textContent).toContain('→');
    expect(links[0]!.closest('td')).toBeNull();
    expect(document.querySelector('.pricelist__desc')!.closest('a')).toBeNull();
  });
  it('a photo the build copied is shown from the site as AVIF and WebP, described', () => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const opts = { files: { [A]: 'retush-predi-sled-01' }, supabaseUrl: null, assetBase: '/b/' };
    const html = procedurePhotos('Ретуш', [A], opts, 'x');
    expect(html).toContain('/b/images/results/retush-predi-sled-01-800.avif 800w');
    expect(html).toContain('/b/images/results/retush-predi-sled-01.webp 1600w');
    expect(html).toContain('href="/b/images/results/retush-predi-sled-01.webp"');
    expect(html).toContain('alt="Ретуш преди и след – 1"');
    expect(procedurePhotos('Р', [A], opts, 'x', { alts: { [A]: 'Моята <снимка>' } })).toContain(
      'alt="Моята &lt;снимка&gt;"',
    );
  });
  it('reads addresses, sections and descriptions from the server; malformed ones are dropped', () => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const read = (p: Record<string, unknown>) =>
      parseSiteContent({
        photos: [],
        faq: [],
        prices: [{ title: 'Г', items: [{ name: 'Р', price: '1 €', procedure: '../x' }] }],
        procedures: [{ name: 'Р', category: 'brows', ...p }],
      })!;
    const good = { slug: 'a-b', sectionOf: ['c'], photos: [A], photoAlts: { [A]: 'Х' } };
    expect(read(good).procedures[0]).toMatchObject(good);
    const bad = read({ slug: '../x', sectionOf: ['Я'], photoAlts: { [A]: 'няма такава' } });
    expect(bad.procedures[0]).toEqual({ name: 'Р', category: 'brows' });
    expect(bad.prices[0]!.items[0]).toEqual({ name: 'Р', price: '1 €' });
  });
});
