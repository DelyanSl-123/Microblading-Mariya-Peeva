// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findProcedure,
  metaDescription,
  procedureText,
  renderProcedureMissing,
  renderProcedurePage,
} from '../src/lib/procedure-page';
import { builtProcedures, initProcedurePage, showProcedure } from '../src/modules/procedure-page';
import { parseSiteContent, scriptJson, type Procedure } from '../src/lib/site-content';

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
    expect(metaDescription(retush)).toBe('Ретуш при Мария Пеева – Mariya Peeva PMU Studio.');
  });
  it('cuts a long text for the meta description at a word', () => {
    const ref = findProcedure(procedures(), 'retush')!;
    ref.procedure.details = 'дума '.repeat(60);
    const d = metaDescription(ref);
    expect(d.length).toBeLessThanOrEqual(156);
    expect(d.endsWith('дума…')).toBe(true);
  });
  it('renders name, text, buttons and the photos – escaped, without price or counter', () => {
    const html = renderProcedurePage(findProcedure(procedures(), 'phibrows-mikrobleyding')!, {
      base: '/b/',
      supabaseUrl: SB,
    });
    expect(html).toContain(
      '<h1 class="section-title procedure__title">PhiBrows &lt;микроблейдинг&gt;</h1>',
    );
    expect(html).toContain(`${SB}/storage/v1/object/public/site-photos/${B}-1600.jpg 1600w`);
    expect(html).toContain('alt="PhiBrows &lt;микроблейдинг&gt; – снимка 1"');
    expect(html).toContain('<p>Абзац 1<br />ред 2</p><p>Абзац 2</p>');
    expect(html).toContain('<a href="/b/services.html#brows">Вежди</a>');
    expect(html).toContain('href="/b/prices.html#brows">Всички цени</a>');
    expect(html).toContain('href="/b/#booking">Запази час</a>');
    expect(html).toContain('data-ba-carousel');
    // no price (it lives on prices.html); the photos are swiped: no arrows, no "1 / 2" counter
    expect(html).not.toContain('procedure__price');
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
    expect(imgs[0]).toContain('alt="PhiBrows &lt;микроблейдинг&gt; – снимка 1"');
    expect(imgs[0]).not.toContain('loading="lazy"');
    expect(imgs[1]).toContain('loading="lazy"');
    expect(imgs[1]).toContain('– снимка 2"');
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
    expect(document.title).toBe('Ретуш | Mariya Peeva PMU Studio');
    expect(document.querySelector('h1')?.textContent).toBe('Ретуш');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://site.bg/procedure.html?p=retush',
    );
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
    window.history.replaceState(null, '', '/procedure.html?p=retush');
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
    window.history.replaceState(null, '', '/procedure.html?p=retush');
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
    window.history.replaceState(null, '', '/procedure.html?p=retush');
    await initProcedurePage(document, { url: SB, key: 'k' }, async () => {
      throw new Error('offline');
    });
    expect(document.querySelector('h1')?.textContent).toBe('Ретуш');
    expect(document.querySelector('.procedure__text')).toBeNull();
  });
});
