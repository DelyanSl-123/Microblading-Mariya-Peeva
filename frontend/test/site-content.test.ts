import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_CONTENT,
  escapeHtml,
  fetchSiteContent,
  fillContentMarkers,
  isRegionEmpty,
  paragraphs,
  parseSiteContent,
  regionSignature,
  renderAbout,
  renderFaq,
  renderPhotos,
  renderPrices,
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
    expect(renderPrices([{ title: evil, items: [{ name: evil, price: evil }] }])).not.toContain(
      '<script>',
    );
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
  it('renders one tbody per price group', () => {
    const html = renderPrices(DEFAULT_CONTENT.prices);
    expect(html.match(/<tbody>/g)).toHaveLength(3);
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
  it('fills every region of the home page and stamps its signature', () => {
    const html = fillContentMarkers(page, DEFAULT_CONTENT, urls);
    for (const r of ['photos', 'prices', 'about', 'faq'] as const)
      expect(html).toContain(
        `data-content="${r}" data-content-sig="${regionSignature(r, DEFAULT_CONTENT)}"`,
      );
    expect(html.match(/class="ba-photo"/g)).toHaveLength(9);
    expect(html).toContain('1 / 9');
    expect(html).not.toMatch(/data-content-section="\w+" hidden/);
  });
  it('hides the sections of empty regions', () => {
    const html = fillContentMarkers(
      page,
      { ...DEFAULT_CONTENT, photos: [], faq: [], prices: [] },
      urls,
    );
    expect(html).toContain('data-content-section="photos" hidden');
    expect(html).toContain('data-content-section="faq" hidden');
    expect(html).toContain('data-content-section="prices" hidden');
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
