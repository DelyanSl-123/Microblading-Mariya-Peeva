// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findProcedure,
  metaDescription,
  oldAddresses,
  procedureTarget,
  redirectHtml,
  procedureJsonLd,
  slugFromLocation,
  staticProcedureHtml,
  pageHeading,
  procedureText,
  renderProcedureMissing,
  renderProcedurePage,
} from '../src/lib/procedure-page';
import { redirectMissingProcedure } from '../src/modules/procedure-redirect';
import {
  builtProcedures,
  builtTarget,
  initProcedurePage,
  showProcedure,
} from '../src/modules/procedure-page';
import {
  parseSiteContent,
  renderProcedureTabs,
  scriptJson,
  type Procedure,
} from '../src/lib/site-content';

const A = 'uploads/0123456789abcdef0123456789abcdef';
const B = 'uploads/fedcba9876543210fedcba9876543210';
const SB = 'https://x.supabase.co';
const procedures = (): Procedure[] => [
  {
    name: 'PhiBrows <микроблейдинг>',
    category: 'brows',
    details: 'Абзац 1\nред 2\n\nАбзац 2',
    cover: A,
    photos: [A, B],
  },
  { name: 'Ретуш', category: 'brows' },
];

describe('the page of a procedure', () => {
  it('shows the text blocks: plain, collapsible like the FAQ (closed), plum – escaped', () => {
    const ref = findProcedure(procedures(), 'retush')!;
    ref.procedure.blocks = [
      { title: 'Защо <ретуш>?', text: 'Ред 1\nред 2\n\nАбзац 2' },
      { title: 'Подготовка', text: 'Без кафе.', collapse: true, accent: true },
      { text: 'Само лилав', accent: true },
    ];
    document.body.innerHTML = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    const blocks = [...document.querySelectorAll('.procedure__blocks > *')];
    expect(blocks).toHaveLength(3);
    expect(blocks[0]!.querySelector('h2')!.textContent).toBe('Защо <ретуш>?');
    expect(blocks[0]!.querySelectorAll('p')).toHaveLength(2);
    expect(blocks[0]!.classList.contains('procedure-block--accent')).toBe(false);
    const faq = blocks[1] as HTMLDetailsElement;
    expect(faq.tagName).toBe('DETAILS');
    expect(faq.classList.contains('faq-item')).toBe(true);
    expect(faq.classList.contains('procedure-block--accent')).toBe(true);
    expect(faq.open).toBe(false);
    expect(faq.querySelector('summary')!.textContent).toBe('Подготовка');
    expect(blocks[2]!.tagName).toBe('DIV');
    expect(blocks[2]!.querySelector('h2')).toBeNull();
    expect(blocks[2]!.classList.contains('procedure-block--accent')).toBe(true);
    // they come after the page text and before the buttons
    expect(document.querySelector('.procedure__blocks + .procedure__actions')).not.toBeNull();
  });
  it('has its own title inside the page; the name stays for the card and the address', () => {
    const list = procedures();
    list[1]!.pageTitle = 'Ретуш <след> 6 седмици';
    const ref = findProcedure(list, 'retush')!;
    document.body.innerHTML = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    expect(document.querySelector('h1')!.textContent).toBe('Ретуш <след> 6 седмици');
    expect(document.querySelector('[aria-current="page"]')!.textContent).toBe(
      'Ретуш <след> 6 седмици',
    );
    expect(metaDescription(ref)).toContain('Ретуш <след> 6 седмици в София при Мария Пеева');
    const cards = renderProcedureTabs(list, { assetBase: '/', supabaseUrl: SB });
    expect(cards).toContain('Ретуш');
    expect(cards).not.toContain('6 седмици');
    // a blank title means the name
    list[1]!.pageTitle = '  ';
    expect(pageHeading(ref)).toBe('Ретуш');
  });
  it('one box with price, duration and how long it lasts, "Запиши час" under them', () => {
    const ref = findProcedure(procedures(), 'retush')!;
    Object.assign(ref.procedure, {
      price: '79 €',
      duration: '<1 час>',
      lasting: 'до 18 месеца',
    });
    document.body.innerHTML = renderProcedurePage(ref, { base: '/b/', supabaseUrl: SB });
    const box = document.querySelector('.procedure__facts')!;
    expect([...box.querySelectorAll('dt, dd')].map((e) => e.textContent)).toEqual([
      'Цена',
      '79 €',
      'Времетраене',
      '<1 час>',
      'Трайност',
      'до 18 месеца',
    ]);
    expect(box.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(3);
    expect(document.querySelector('h1 + .procedure__facts')).not.toBeNull();
    // the only booking button of the page is the one in the box
    const book = document.querySelectorAll('a[href="/b/#booking"]');
    expect(book).toHaveLength(1);
    expect(box.lastElementChild).toBe(book[0]);
    expect(book[0]!.textContent).toBe('Запиши час');
  });
  it('an empty fact is left out; none at all: no box, the button stays at the end', () => {
    const ref = findProcedure(procedures(), 'retush')!;
    Object.assign(ref.procedure, { duration: '1 час', price: ' ' });
    document.body.innerHTML = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    expect(document.querySelectorAll('.procedure__fact')).toHaveLength(1);
    delete ref.procedure.duration;
    document.body.innerHTML = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    expect(document.querySelector('.procedure__facts')).toBeNull();
    expect(document.querySelector('.procedure__actions a')!.textContent).toBe('Запиши час');
  });
  it('reads the title and the facts from the server; blank or too long ones are dropped', () => {
    const read = (p: Record<string, unknown>) =>
      parseSiteContent({
        photos: [],
        faq: [],
        prices: [],
        procedures: [{ name: 'Р', category: 'brows', ...p }],
      })!.procedures[0];
    const all = { pageTitle: 'Т', price: '79 €', duration: '1 час', lasting: '1 г.' };
    expect(read(all)).toEqual({ name: 'Р', category: 'brows', ...all });
    expect(read({ pageTitle: '', price: ' ', duration: 5, lasting: 'а'.repeat(61) })).toEqual({
      name: 'Р',
      category: 'brows',
    });
  });
  it('keeps only well-formed blocks from the server', () => {
    const c = parseSiteContent({
      photos: [],
      faq: [],
      prices: [],
      procedures: [
        {
          name: 'Р',
          category: 'brows',
          blocks: [
            { text: ' Т ', accent: 'yes' },
            { text: 'Без заглавие', collapse: true },
            { title: 'З', text: '' },
            'x',
            { title: 'З', text: 'О', collapse: true, accent: true },
          ],
        },
      ],
    });
    expect(c!.procedures[0]!.blocks).toEqual([
      { text: 'Т' },
      { text: 'Без заглавие' },
      { title: 'З', text: 'О', collapse: true, accent: true },
    ]);
  });
  it('finds the procedure by its address', () => {
    expect(findProcedure(procedures(), 'phibrows-mikrobleyding')?.procedure.cover).toBe(A);
    expect(findProcedure(procedures(), 'retush')?.procedure.name).toBe('Ретуш');
    expect(findProcedure(procedures(), 'nyama')).toBeNull();
  });
  it('shows the page text (the price list has nothing to do with it)', () => {
    const [phi, retush] = [
      findProcedure(procedures(), 'phibrows-mikrobleyding')!,
      findProcedure(procedures(), 'retush')!,
    ];
    expect(procedureText(phi)).toBe('Абзац 1\nред 2\n\nАбзац 2');
    delete phi.procedure.details;
    expect(procedureText(phi)).toBe('');
    expect(procedureText(retush)).toBe('');
    expect(metaDescription(retush)).toBe('Ретуш в София при Мария Пеева.');
  });
  it('cuts a long text for the meta description at a word', () => {
    const ref = findProcedure(procedures(), 'retush')!;
    ref.procedure.details = 'дума '.repeat(60);
    const d = metaDescription(ref);
    expect(d.length).toBeLessThanOrEqual(156);
    expect(d.endsWith('дума…')).toBe(true);
  });
  it('renders name, text, buttons and the photos – escaped, without a facts box or counter', () => {
    const html = renderProcedurePage(findProcedure(procedures(), 'phibrows-mikrobleyding')!, {
      base: '/b/',
      supabaseUrl: SB,
    });
    expect(html).toContain(
      '<h1 class="section-title procedure__title">PhiBrows &lt;микроблейдинг&gt;</h1>',
    );
    expect(html).toContain(`${SB}/storage/v1/object/public/site-photos/${B}-1600.jpg 1600w`);
    expect(html).toContain('alt="PhiBrows &lt;микроблейдинг&gt; преди и след – 1"');
    expect(html).toContain('<p>Абзац 1<br />ред 2</p><p>Абзац 2</p>');
    expect(html).toContain('<a href="/b/services.html#brows">Вежди</a>');
    expect(html).toContain('href="/b/prices.html#brows">Всички цени</a>');
    expect(html).toContain('href="/b/#booking">Запиши час</a>');
    expect(html).toMatch(/href="\/b\/consultation\.html\?p=[a-z0-9-]+">Безплатна консултация<\/a>/);
    expect(html).toContain('data-ba-carousel');
    // no facts filled in: no box; the photos are swiped: no arrows, no "1 / 2" counter
    expect(html).not.toContain('procedure__fact');
    expect(html).not.toContain('249 €');
    expect(html).not.toContain('data-carousel-count');
    expect(html).not.toContain('data-carousel-next');
    expect(html).not.toContain('data-carousel-prev');
    expect(html).not.toContain('<button');
    // the main photo is only for the card on the procedures page: not here (client, 17 Dec)
    expect(html.match(/class="ba-photo"/g)).toHaveLength(1);
    expect(html).not.toContain(`${A}-800.jpg`);
    expect(html).not.toContain('главна снимка');
    // the carousel is at the very top, before the breadcrumb and the name
    expect(html.indexOf('data-ba-carousel')).toBeLessThan(html.indexOf('procedure__crumbs'));
  });
  it('the main photo is not shown; the first other photo is loaded at once', () => {
    const ref = findProcedure(procedures(), 'phibrows-mikrobleyding')!;
    const C = 'uploads/00000000000000000000000000000000';
    ref.procedure.cover = C;
    const html = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    const srcs = [...html.matchAll(/<img src="[^"]*(uploads\/[0-9a-f]{32})-800\.jpg"/g)].map(
      (m) => m[1],
    );
    expect(srcs).toEqual([A, B]);
    const imgs = html.match(/<img [^>]*>/g)!;
    expect(imgs[0]).toContain('fetchpriority="high"');
    expect(imgs[0]).toContain('alt="PhiBrows &lt;микроблейдинг&gt; преди и след – 1"');
    expect(imgs[0]).not.toContain('loading="lazy"');
    expect(imgs[1]).toContain('loading="lazy"');
    expect(imgs[1]).toContain('преди и след – 2"');
  });
  it('only a main photo: no photos and no carousel on the page', () => {
    const ref = findProcedure(procedures(), 'phibrows-mikrobleyding')!;
    delete ref.procedure.photos;
    const html = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('data-ba-carousel');
    expect(html).not.toContain('procedure__gallery');
  });
  it('photos without a main photo: no photo is called the main one', () => {
    const ref = findProcedure(procedures(), 'phibrows-mikrobleyding')!;
    delete ref.procedure.cover;
    const html = renderProcedurePage(ref, { base: '/', supabaseUrl: SB });
    expect(html.match(/class="ba-photo"/g)).toHaveLength(2);
    expect(html).not.toContain('главна снимка');
    expect(html).toContain('fetchpriority');
  });
  it('without photos: no main photo, no carousel', () => {
    const html = renderProcedurePage(findProcedure(procedures(), 'retush')!, {
      base: '/',
      supabaseUrl: SB,
    });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('data-ba-carousel');
    expect(html).not.toContain('procedure__text');
  });
  it('says when the procedure is not found', () => {
    expect(renderProcedureMissing('/')).toContain('Процедурата не е намерена');
  });
});

describe('procedure.html in the browser', () => {
  beforeEach(() => {
    document.head.innerHTML =
      '<title>Процедура</title><meta name="description" content="x" />' +
      '<meta name="robots" content="index, follow" />' +
      '<link rel="canonical" href="https://site.bg/procedure.html" />' +
      '<meta property="og:url" content="https://site.bg/procedure.html" />';
    document.body.innerHTML =
      '<article aria-busy="true"><div data-procedure><h1>Процедура</h1></div></article>' +
      `<script type="application/json" id="procedure-data">${scriptJson(procedures())}</script>`;
  });

  it('reads the procedures the build put in the page', () => {
    expect(builtProcedures(document)?.[0]?.cover).toBe(A);
    document.getElementById('procedure-data')!.textContent = '<!-- content:procedure-data -->';
    expect(builtProcedures(document)).toBeNull();
  });
  it('shows the procedure and sets the title, description and address', () => {
    expect(showProcedure(document, procedures(), 'retush', { base: '/', supabaseUrl: SB })).toBe(
      true,
    );
    expect(document.title).toBe('Ретуш в София – цена и резултати | Mariya Peeva PMU Studio');
    expect(document.querySelector('h1')?.textContent).toBe('Ретуш');
    expect(document.querySelector('article')?.getAttribute('aria-busy')).toBe('false');
  });
  it('an unknown address: "not found" and noindex', () => {
    expect(showProcedure(document, procedures(), 'nyama', { base: '/', supabaseUrl: SB })).toBe(
      false,
    );
    expect(document.querySelector('h1')?.textContent).toBe('Процедурата не е намерена');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
  });
  it('first the built list, then the latest one from the server', async () => {
    window.history.replaceState(null, '', '/retush/');
    const latest = procedures();
    latest[1]!.details = 'Нов текст';
    const content = {
      ...parseSiteContent({ photos: [], faq: [], prices: [], procedures: latest })!,
    };
    let calls = 0;
    await initProcedurePage(document, { url: SB, key: 'k' }, async () => {
      calls++;
      expect(document.querySelector('.procedure__text')).toBeNull();
      return new Response(JSON.stringify(content));
    });
    expect(calls).toBe(1);
    expect(document.querySelector('.procedure__text')?.textContent).toBe('Нов текст');
  });
  it('loads again when the page comes back from the back/forward cache', async () => {
    window.history.replaceState(null, '', '/retush/');
    const latest = procedures();
    latest[1]!.blocks = [{ title: 'Тест', text: 'Тест тест' }];
    let answer = latest;
    let calls = 0;
    await initProcedurePage(document, { url: SB, key: 'k' }, async () => {
      calls++;
      return new Response(
        JSON.stringify(parseSiteContent({ photos: [], faq: [], prices: [], procedures: answer })),
      );
    });
    expect(document.body.textContent).toContain('Тест тест');
    // the admin removes the block, the visitor goes back to the page
    answer = procedures();
    const e = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(e, 'persisted', { value: true });
    window.dispatchEvent(e);
    await vi.waitFor(() => expect(calls).toBe(2));
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('Тест тест'));
  });
  it('the server fails: the built list stays', async () => {
    window.history.replaceState(null, '', '/retush/');
    await initProcedurePage(document, { url: SB, key: 'k' }, async () => {
      throw new Error('offline');
    });
    expect(document.querySelector('h1')?.textContent).toBe('Ретуш');
    expect(document.querySelector('.procedure__text')).toBeNull();
  });
});

describe('the built page of a procedure (procedure/<slug>/)', () => {
  const template =
    '<html><head>\n<title>Процедура | Mariya Peeva PMU Studio</title>\n' +
    '<meta\n      name="description"\n      content="общо" />\n' +
    '<meta name="robots" content="noindex, follow" />\n' +
    '<link rel="canonical" href="https://site.bg/Repo/procedure.html" />\n' +
    '<meta property="og:title" content="Процедура" />\n' +
    '<meta property="og:description" content="общо" />\n' +
    '<meta property="og:url" content="https://site.bg/Repo/procedure.html" />\n' +
    '<meta name="twitter:title" content="Процедура" />\n' +
    '<meta name="twitter:description" content="общо" />\n' +
    '</head><body><main><article class="section procedure" aria-busy="true">\n' +
    '<div class="container" data-procedure>\n<h1>Процедура</h1><noscript><p>JS</p></noscript>\n' +
    '</div>\n</article></main></body></html>';
  const opts = { siteUrl: 'https://site.bg/Repo', base: '/Repo/', supabaseUrl: SB };
  const ref = () => findProcedure(procedures(), 'phibrows-mikrobleyding')!;

  it('has the procedure in the HTML: title, description, address, text – indexable', () => {
    const html = staticProcedureHtml(template, ref(), opts);
    document.documentElement.innerHTML = html;
    const meta = (sel: string) => document.querySelector(sel)?.getAttribute('content');
    expect(document.title).toBe(
      'PhiBrows <микроблейдинг> в София – цена и резултати | Mariya Peeva PMU Studio',
    );
    expect(meta('meta[name="description"]')).toBe(
      'PhiBrows <микроблейдинг> в София при Мария Пеева. Абзац 1 ред 2 Абзац 2',
    );
    expect(meta('meta[name="robots"]')).toBe('index, follow, max-image-preview:large');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://site.bg/Repo/phibrows-mikrobleyding/',
    );
    expect(meta('meta[property="og:url"]')).toBe('https://site.bg/Repo/phibrows-mikrobleyding/');
    expect(meta('meta[property="og:title"]')).toBe(document.title);
    expect(meta('meta[name="twitter:description"]')).toBe(
      'PhiBrows <микроблейдинг> в София при Мария Пеева. Абзац 1 ред 2 Абзац 2',
    );
    expect(document.querySelector('h1')?.textContent).toBe('PhiBrows <микроблейдинг>');
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelector('.procedure__text')?.textContent).toContain('Абзац 2');
    expect(document.querySelector('noscript')).toBeNull();
    expect(document.querySelector('article')?.getAttribute('aria-busy')).toBe('false');
    // the browser sees the same procedure and does not render it again
    const box = document.querySelector<HTMLElement>('[data-procedure]')!;
    expect(box.dataset.sig).toBe(JSON.stringify({ slug: ref().slug, procedure: ref().procedure }));
    const ld = JSON.parse(
      document.querySelector('script[type="application/ld+json"]')!.textContent!,
    ) as { '@graph': { '@type': string }[] };
    expect(ld['@graph'].map((n) => n['@type'])).toEqual(['WebPage', 'Service', 'BreadcrumbList']);
  });
  it('escapes the name in the head and cannot close the structured data script', () => {
    const r = ref();
    r.procedure.name = '</script><b>"x"</b>';
    const html = staticProcedureHtml(template, r, opts);
    expect(html).not.toContain('</script><b>');
    expect(html).toContain('<title>&lt;/script&gt;&lt;b&gt;&quot;x&quot;&lt;/b&gt; в София –');
  });
  it('structured data: the procedure as a service of the studio, photos, breadcrumb', () => {
    const ld = procedureJsonLd(ref(), opts) as { '@graph': Record<string, unknown>[] };
    const [page, service, crumbs] = ld['@graph'];
    const url = 'https://site.bg/Repo/phibrows-mikrobleyding/';
    expect(page).toMatchObject({
      url,
      inLanguage: 'bg',
      isPartOf: { '@id': 'https://site.bg/Repo/#website' },
    });
    expect(service).toMatchObject({
      '@id': `${url}#service`,
      name: 'PhiBrows <микроблейдинг>',
      serviceType: 'Вежди',
      description: 'Абзац 1 ред 2 Абзац 2',
      provider: { '@id': 'https://site.bg/Repo/#studio' },
    });
    // the main photo and the carousel photos, each once
    expect(service!.image).toEqual([
      `${SB}/storage/v1/object/public/site-photos/${A}-1600.jpg`,
      `${SB}/storage/v1/object/public/site-photos/${B}-1600.jpg`,
    ]);
    expect(
      (crumbs!.itemListElement as { name: string; position: number }[]).map((c) => c.name),
    ).toEqual(['Начало', 'Процедури', 'Вежди', 'PhiBrows <микроблейдинг>']);
    const bare = procedureJsonLd(findProcedure(procedures(), 'retush')!, {
      ...opts,
      supabaseUrl: null,
    });
    expect((bare['@graph'] as Record<string, unknown>[])[1]).not.toHaveProperty('image');
    expect((bare['@graph'] as Record<string, unknown>[])[1]).not.toHaveProperty('description');
  });
  it('structured data: the own title and the shown price', () => {
    const service = (price: string) => {
      const r = findProcedure(procedures(), 'retush')!;
      Object.assign(r.procedure, { pageTitle: 'Ретуш на вежди', price });
      return (procedureJsonLd(r, opts) as { '@graph': Record<string, unknown>[] })['@graph'][1]!;
    };
    expect(service('79 €')).toMatchObject({
      name: 'Ретуш на вежди',
      offers: { '@type': 'Offer', price: '79', priceCurrency: 'EUR' },
    });
    expect(service('89–139 €')).toMatchObject({
      offers: { priceSpecification: { minPrice: '89', maxPrice: '139' } },
    });
    expect(service('по договаряне €')).not.toHaveProperty('offers');
  });
  it('reads the procedure from either address', () => {
    expect(slugFromLocation({ pathname: '/Repo/procedure.html', search: '?p=retush' })).toBe(
      'retush',
    );
    expect(slugFromLocation({ pathname: '/Repo/procedure/retush/', search: '' })).toBe('retush');
    expect(slugFromLocation({ pathname: '/Repo/retush', search: '' })).toBe('retush');
    expect(slugFromLocation({ pathname: '/Repo/procedure.html', search: '' })).toBe('');
    expect(slugFromLocation({ pathname: '/procedure/%E0%A4%A/', search: '' })).toBe('');
  });
  it('a procedure newer than the build: the "not found" page goes on to procedure.html?p=', async () => {
    const body = JSON.stringify({ photos: [], faq: [], prices: [], procedures: procedures() });
    const go = async (pathname: string) => {
      const to: string[] = [];
      await redirectMissingProcedure(
        { pathname },
        { url: SB, key: 'k' },
        async () => new Response(body),
        (u) => to.push(u),
      );
      return to;
    };
    expect(await go('/retush/')).toEqual(['/procedure.html?p=retush']);
    expect(await go('/procedure/retush/')).toEqual(['/procedure.html?p=retush']);
    expect(await go('/nyama-takava/')).toEqual([]);
    expect(await go('/nyama.html')).toEqual([]);
  });
});

describe('related procedures, addresses and redirects', () => {
  const list = (): Procedure[] => [
    {
      name: 'Микроблейдинг на вежди',
      pageTitle: 'Микроблейдинг на вежди в София',
      category: 'brows',
      slug: 'mikrobleyding',
      price: '249 €',
      blocks: [
        { title: 'ТРАЙНОСТ', text: 'Т', collapse: true },
        { title: 'Боли ли?', text: 'Не.', collapse: true },
      ],
    },
    {
      name: 'Ретуш',
      category: 'brows',
      slug: 'retush',
      sectionOf: ['mikrobleyding'],
      price: '79 €',
      details: 'До 8 седмици.',
      blocks: [{ title: 'Кога?', text: 'Скоро.' }],
    },
  ];
  const opts = { siteUrl: 'https://site.bg', base: '/', supabaseUrl: null };
  it('shows a related procedure as a card: title and price as text, the card opens its page', () => {
    document.body.innerHTML = renderProcedurePage(findProcedure(list(), 'mikrobleyding')!, opts);
    expect(document.querySelector('details > summary > h2')!.textContent).toBe('ТРАЙНОСТ');
    expect(document.querySelector('.related h2')!.textContent).toBe('Свързани процедури');
    const card = document.querySelector('.related li#retush')!;
    expect(card.querySelector('h3 a')!.textContent).toBe('Ретуш');
    expect(card.querySelector('h3 a')!.getAttribute('href')).toBe('/retush/');
    // only photo, title and price; its text is on its own page
    expect(card.textContent).toBe('Ретуш79 €');
    // the last thing on the page
    expect(document.querySelector('.procedure__body')!.lastElementChild!.className).toBe('related');
    expect(document.querySelectorAll('h1')).toHaveLength(1);
  });
  it('the card shows the main photo with a description; without a photo the first letter', () => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const items = list();
    const page = () =>
      renderProcedurePage(findProcedure(items, 'mikrobleyding')!, {
        base: '/b/',
        supabaseUrl: null,
        files: { [A]: 'retush-predi-sled-01' },
      });
    document.body.innerHTML = page();
    expect(document.querySelector<HTMLElement>('#retush [data-letter]')!.dataset.letter).toBe('Р');
    items[1]!.cover = A;
    document.body.innerHTML = page();
    const img = document.querySelector('#retush img')!;
    expect(img.getAttribute('src')).toBe('/b/images/results/retush-predi-sled-01-800.jpg');
    expect(img.getAttribute('alt')).toBe('Ретуш преди и след');
    expect(document.querySelector('#retush a')!.getAttribute('href')).toBe('/b/retush/');
  });
  it('a card without a price has only the title; no related procedures, no carousel', () => {
    const items = list();
    delete items[1]!.price;
    document.body.innerHTML = renderProcedurePage(findProcedure(items, 'mikrobleyding')!, opts);
    expect(document.querySelector('#retush')!.textContent).toBe('Ретуш');
    document.body.innerHTML = renderProcedurePage(findProcedure(items, 'retush')!, opts);
    expect(document.querySelector('.related')).toBeNull();
    expect(document.querySelector('.procedure__text')!.textContent).toBe('До 8 седмици.');
  });
  it('the page of a related procedure is not for search engines', () => {
    const template = '<html><head><meta name="robots" content="x" /></head></html>';
    const ref = findProcedure(list(), 'retush')!;
    expect(staticProcedureHtml(template, ref, { ...opts, index: false })).toContain(
      'content="noindex, follow"',
    );
    expect(staticProcedureHtml(template, ref, opts)).toContain('content="index, follow');
  });
  it('structured data: both prices, and an FAQPage only of the questions on the page', () => {
    const ref = findProcedure(list(), 'mikrobleyding')!;
    const graph = procedureJsonLd(ref, opts)['@graph'] as Record<string, unknown>[];
    expect(graph[1]!.offers).toMatchObject([
      { price: '249', url: 'https://site.bg/mikrobleyding/' },
      { name: 'Ретуш', price: '79', url: 'https://site.bg/mikrobleyding/#retush' },
    ]);
    const faq = graph.find((n) => n['@type'] === 'FAQPage')!;
    expect((faq.mainEntity as { name: string }[]).map((x) => x.name)).toEqual(['Боли ли?']);
  });
  it('the title has "в София" once', () => {
    expect(procedureJsonLd(findProcedure(list(), 'mikrobleyding')!, opts)['@graph']).toMatchObject([
      { name: 'Микроблейдинг на вежди в София – цена и резултати | Mariya Peeva PMU Studio' },
      {},
      {},
      {},
    ]);
  });
  it('old addresses lead to the new ones, also of a related procedure', () => {
    expect(procedureTarget(list(), 'mikrobleyding-na-vezhdi')).toBe('mikrobleyding/');
    const old = oldAddresses(list());
    expect(old.get('mikrobleyding-na-vezhdi')).toBe('mikrobleyding/');
    expect(old.get('retush-na-vezhdi-do-8-sedmitsi-sled-protsedura')).toBe('retush/');
    expect(old.has('hairstroke-vezhdi')).toBe(false);
    const html = redirectHtml('retush/', { siteUrl: 'https://s.bg/R/', base: '/R/' });
    expect(html).toContain('content="0; url=/R/retush/"');
    expect(html).toContain('rel="canonical" href="https://s.bg/R/retush/"');
  });
  it('procedure.html?p= goes on only to a page the build has', () => {
    const built = list();
    expect(builtTarget(built, [], 'retush')).toBe('retush/');
    const added: Procedure = { name: 'Нова', category: 'brows', slug: 'nova' };
    expect(builtTarget(built, [...built, added], 'nova')).toBeNull();
  });
  it('on a built page the browser changes the body but not the title, address and H1', () => {
    document.documentElement.innerHTML =
      '<head><title>Т</title><link rel="canonical" href="https://site.bg/mikrobleyding/" /></head>' +
      '<body><div data-procedure data-slug="mikrobleyding" data-sig="x"><h1>Стар H1</h1></div></body>';
    const latest = list();
    latest[0]!.price = '260 €';
    latest[0]!.pageTitle = 'Нов H1';
    expect(showProcedure(document, latest, 'mikrobleyding', opts)).toBe(true);
    expect(document.querySelector('.procedure__facts')!.textContent).toContain('260 €');
    expect(document.querySelector('h1')!.textContent).toBe('Стар H1');
    expect(document.title).toBe('Т');
  });
});
