import type { Page } from '@playwright/test';
import {
  test,
  expect,
  expectNoHorizontalScroll,
  isMobile,
  mockSupabase,
  demoContent,
} from './fixtures';

test.describe('Home page', () => {
  test('has SEO essentials', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Mariya Peeva PMU Studio/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{50,}/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /^https?:\/\/.+\/$/,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /og-image\.jpg$/,
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
    await expect(page.locator('h1')).toHaveCount(1);
    // The h1 is the client's slogan only; the service keywords live in the title and description.
    await expect(page).toHaveTitle(/Микроблейдинг/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /Микроблейдинг/,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index, follow/);
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', /og-image/);
  });

  test('structured data describes the studio and mirrors the visible FAQ', async ({ page }) => {
    await page.goto('/');
    const blocks = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((els) => els.map((e) => JSON.parse(e.textContent ?? '')));
    const nodes = blocks.flatMap((b) => b['@graph'] ?? [b]);
    const salon = nodes.find((n) => n['@type'] === 'BeautySalon');
    expect(salon.telephone).toMatch(/^\+359\d{9}$/);
    expect(salon.address.addressCountry).toBe('BG');
    // The real studio address (given 2026-12-09), as shown in Контакти.
    expect(salon.address.streetAddress).toBe('ул. „Тодор Колев“ 5, кв. Витоша');
    expect(salon.address.addressLocality).toBe('София');
    expect(salon.hasMap).toMatch(/^https:\/\/maps\.google\.com\/\?q=[^&]+$/);
    expect(nodes.map((n) => n['@type'])).toEqual(
      expect.arrayContaining(['WebSite', 'BeautySalon', 'Person']),
    );

    // FAQPage is generated at build time from the accordion below.
    const faq = nodes.find((n) => n['@type'] === 'FAQPage');
    expect(faq).toBeDefined();
    const questions = await page.locator('.faq-item summary').allTextContents();
    expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(
      questions.map((q) => q.trim()),
    );
  });

  test('llms.txt sums up the studio, prices and FAQ for AI assistants', async ({ request }) => {
    const res = await request.get('/llms.txt');
    expect(res.ok()).toBe(true);
    expect(res.headers()['content-type']).toMatch(/text\/plain/);
    const txt = await res.text();
    expect(txt).toMatch(/^# Mariya Peeva PMU Studio\n\n> /);
    expect(txt).toMatch(/Телефон за записване: \+359/);
    expect(txt).toContain('PhiBrows микроблейдинг: 249 €');
    expect(txt).toContain('### Боли ли процедурата?');
    expect(txt).toMatch(/\]\(https?:\/\/.+\/prices\.html\)/);
  });

  test('robots.txt names the AI search crawlers', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    for (const bot of ['OAI-SearchBot', 'PerplexityBot', 'ClaudeBot', 'Google-Extended']) {
      expect(robots).toContain(`User-agent: ${bot}`);
    }
  });

  test('the price page describes every visible price in its structured data', async ({ page }) => {
    await page.goto('/prices.html');
    const blocks = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((els) => els.map((e) => JSON.parse(e.textContent ?? '')));
    const catalog = blocks.find((b) => b['@type'] === 'OfferCatalog');
    const crumbs = blocks.find((b) => b['@type'] === 'BreadcrumbList');
    expect(crumbs.itemListElement.map((i: { name: string }) => i.name)).toEqual(['Начало', 'Цени']);
    const offers = catalog.itemListElement.flatMap(
      (c: { itemListElement: unknown[] }) => c.itemListElement,
    ) as { itemOffered: { name: string }; price?: string; priceCurrency?: string }[];
    const names = await page
      .locator('[data-panel] tbody tr th[scope="row"]')
      .evaluateAll((ths) => ths.map((th) => th.firstChild?.textContent?.trim() ?? ''));
    expect(offers.map((o) => o.itemOffered.name)).toEqual(names);
    const phibrows = offers.find((o) => o.itemOffered.name === 'PhiBrows микроблейдинг');
    expect(phibrows).toMatchObject({ price: '249', priceCurrency: 'EUR' });
  });

  test('inner pages carry their own social preview and index rules', async ({ page }) => {
    for (const path of ['/services.html', '/prices.html', '/procedures.html', '/privacy.html']) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        'content',
        /^index, follow/,
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        new RegExp(`${path}$`),
      );
      await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content', /.{10,}/);
      await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /.+/);
    }
  });

  const routeGoogle = async (page: Page) => {
    const google: string[] = [];
    await page.route(/^https:\/\/(www|maps)\.google\.com\//, (route) => {
      google.push(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: '<p>map</p>' });
    });
    return google;
  };

  test('contacts show the address; without consent the map waits for a click', async ({ page }) => {
    const google = await routeGoogle(page);
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Карта в „Контакти“' });
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Само необходимите' }).click();
    await expect(banner).toBeHidden();

    const contacts = page.locator('#contact');
    await contacts.scrollIntoViewIfNeeded();
    await expect(contacts.getByRole('link', { name: /Тодор Колев/ })).toHaveAttribute(
      'href',
      /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/,
    );
    const map = page.locator('[data-map]');
    await expect(map).toContainText('Студио Amaya');
    await expect(map.getByRole('link', { name: /Отвори в Google Maps/ })).toBeVisible();
    await expect(map.locator('iframe')).toHaveCount(0);
    expect(google).toEqual([]);

    await map.getByRole('button', { name: 'Покажи картата' }).click();
    const frame = map.locator('iframe');
    await expect(frame).toHaveAttribute('src', /output=embed$/);
    await expect(frame).toHaveAttribute('title', /Студио Amaya/);
    await expect(map.locator('[data-map-cover]')).toBeHidden();
    await expect.poll(() => google.length).toBeGreaterThan(0);
    // Google's own controls and credits take over; ours must not cover them.
    await expect(map.getByRole('link', { name: /Отвори в Google Maps/ })).toBeHidden();
    await expectNoHorizontalScroll(page);
  });

  test('after "Приемам" the map loads by itself, also on the next visit', async ({ page }) => {
    const google = await routeGoogle(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Приемам' }).click();
    await expect(page.locator('[data-map] iframe')).toHaveCount(1);
    await page.locator('[data-map]').scrollIntoViewIfNeeded();
    await expect.poll(() => google.length).toBeGreaterThan(0);

    await page.reload();
    await expect(page.locator('[data-consent]')).toBeHidden();
    await expect(page.locator('[data-map] iframe')).toHaveCount(1);
    await expect(page.locator('[data-map-cover]')).toBeHidden();

    // The cookie policy can take the choice back.
    await page.goto('/cookies.html');
    await expect(page.locator('[data-consent-status]')).toContainText('зарежда сама');
    await page.getByRole('button', { name: 'Промени избора' }).click();
    await expect(page.locator('[data-consent-status]')).toContainText('Още не си избрала');
    await page.goto('/');
    await expect(page.locator('[data-consent]')).toBeVisible();
    await expect(page.locator('[data-map] iframe')).toHaveCount(0);
  });

  test('private pages are kept out of search results', async ({ page }) => {
    for (const path of ['/login.html', '/account.html']) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    }
  });

  test('serves robots.txt, sitemap.xml and the web manifest', async ({ request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.ok()).toBe(true);
    expect(await robots.text()).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<urlset');
    expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(sitemap).not.toMatch(/login|register|account/);
    const manifest = await (await request.get('/site.webmanifest')).json();
    expect(manifest.lang).toBe('bg');
  });

  test('does not load the Supabase SDK or call Supabase on the home page', async ({ page }) => {
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(urls.filter((u) => /supabase/i.test(u))).toEqual([]);
  });

  test('years of experience grow by one on every 4 December (Sofia time)', async ({ page }) => {
    const years = page.locator('.hero__fact--years strong');
    await page.clock.setFixedTime(new Date('2027-12-03T21:59:00Z')); // 23:59 in Sofia
    await page.goto('/');
    await expect(years).toHaveText('4');
    await page.clock.setFixedTime(new Date('2027-12-03T22:00:00Z')); // midnight in Sofia
    await page.reload();
    await expect(years).toHaveText('5');
  });

  test('section headings use the slogan font in one colour, without an italic accent word', async ({
    page,
  }) => {
    await page.goto('/');
    const heroFont = await page
      .locator('.hero__title')
      .evaluate((el) => getComputedStyle(el).fontFamily);
    const titles = page.locator('h2.section-title');
    expect(await titles.count()).toBeGreaterThan(4);
    for (const t of await titles.all()) {
      await expect(t).toHaveCSS('font-family', heroFont);
      const colours = await t.evaluate((el) => {
        const own = getComputedStyle(el).color;
        return [...el.querySelectorAll('*')]
          .map((c) => [getComputedStyle(c).color, getComputedStyle(c).fontStyle])
          .concat([[own, 'normal']]);
      });
      expect(new Set(colours.map(([c]) => c)).size).toBe(1);
      expect(colours.every(([, style]) => style === 'normal')).toBe(true);
    }
    // Headings over a full-width block start on the section's left edge, with the cards below
    // them, on every screen.
    for (const id of ['#results-title', '#reviews-title']) {
      const title = page.locator(id);
      await expect(title).toHaveCSS('text-align', 'left');
      const box = title.locator('xpath=ancestor::section').locator('.container').first();
      const [t, c] = [(await title.boundingBox())!, (await box.boundingBox())!];
      const pad = parseFloat(await box.evaluate((el) => getComputedStyle(el).paddingLeft));
      expect(Math.abs(t.x - c.x - pad)).toBeLessThan(2);
    }
  });

  test('the moving strip only says "Безплатна консултация по снимка"', async ({ page }) => {
    await page.goto('/');
    const items = page.locator('.marquee__track > span');
    await expect(items).toHaveCount(8);
    for (const text of await items.allTextContents())
      expect(text).toBe('Безплатна консултация по снимка');
    // the strip is long enough to loop without a gap at this screen width
    const [track, view] = await page
      .locator('.marquee__track')
      .evaluate((el) => [el.scrollWidth, window.innerWidth]);
    expect(track / 2).toBeGreaterThanOrEqual(view);
  });

  test('sections follow the client-approved order', async ({ page }) => {
    await page.goto('/');
    const ids = await page.locator('main > section').evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual(['top', 'results', 'reviews', 'about', 'faq', 'booking']);
    // the procedures have their own page now
    await expect(page.locator('#services, #prices, .service-card')).toHaveCount(0);
  });

  test('"about": phones show their own title, the first paragraph, then the photo', async ({
    page,
  }) => {
    await mockSupabase(page, {
      handler: ({ path }) => {
        if (!path.startsWith('/rest/v1/rpc/site_content')) return undefined;
        const c = demoContent();
        c.about.intro = 'Първи абзац за сертификата.\n\nВтори абзац за подхода.';
        return { status: 200, body: c };
      },
    });
    await page.goto('/');
    const title = page.locator('#about h2');
    const phone = isMobile(page);
    expect((await title.innerText()).replace(/\s+/g, ' ').trim()).toBe(
      phone ? 'Експертът зад естествените вежди' : 'Коя съм аз и защо да ми се довериш',
    );
    const paragraphs = page.locator('.about__text > p');
    await expect(paragraphs).toHaveCount(2);
    // Client request: 5px less space per line than the usual 1.75 line height.
    for (const p of await paragraphs.all()) {
      const [size, lineHeight] = await p.evaluate((el) => {
        const cs = getComputedStyle(el);
        return [parseFloat(cs.fontSize), parseFloat(cs.lineHeight)];
      });
      expect(lineHeight).toBeCloseTo(size * 1.75 - 5, 1);
    }
    const box = async (sel: string | ReturnType<Page['locator']>) =>
      (await (typeof sel === 'string' ? page.locator(sel) : sel).boundingBox())!;
    const photo = await box('.about__portrait');
    const first = await box(paragraphs.first());
    const second = await box(paragraphs.nth(1));
    if (phone) {
      // Phone order: title, first paragraph (certificate), photo, quote, other paragraphs.
      const heading = await box('#about h2');
      const quote = await box('.about__quote');
      expect(first.y).toBeGreaterThanOrEqual(heading.y + heading.height);
      expect(photo.y).toBeGreaterThanOrEqual(first.y + first.height);
      expect(quote.y).toBeGreaterThanOrEqual(photo.y + photo.height);
      expect(second.y).toBeGreaterThanOrEqual(quote.y + quote.height);
    } else {
      expect(photo.x + photo.width).toBeLessThanOrEqual(first.x);
    }
  });

  test('footer credits Delio Technology with a safe external link', async ({ page }) => {
    await page.goto('/');
    const credit = page.locator('footer .site-footer__credit');
    await expect(credit).toBeVisible();
    await expect(credit).toContainText('Сайтът е изработен от Delio Technology');
    const link = credit.getByRole('link', { name: /Delio Technology/ });
    await expect(link).toHaveAttribute('href', 'https://delio.bg');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    // Comfortable tap target, also on mobile.
    const box = await link.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test('has no horizontal scroll and all images have alt text and dimensions', async ({ page }) => {
    await page.goto('/');
    await expectNoHorizontalScroll(page);
    const imgs = await page.locator('img').evaluateAll((els) =>
      els.map((i) => ({
        alt: i.getAttribute('alt'),
        w: i.getAttribute('width'),
        h: i.getAttribute('height'),
      })),
    );
    for (const img of imgs) {
      expect(img.alt).toBeTruthy();
      expect(img.w).toBeTruthy();
      expect(img.h).toBeTruthy();
    }
  });

  test('Figma 3.1 content: hero without stats row, illustrative gallery, about without invented stats', async ({
    page,
  }) => {
    await page.goto('/');
    // The old stats row stays removed; the hero now has the client's own facts row.
    await expect(page.locator('.hero__stats, .stat__value')).toHaveCount(0);
    // Menu = every section of the page, in page order, plus "Процедури" and "Цени" (own pages
    // since 2026-12-08); the desktop bar shows the main ones (same as the footer). The
    // hamburger menu leaves out "Реални резултати" and "За мен" (client, 2026-12-08).
    const all = [
      'Реални резултати',
      'Процедури',
      'Цени',
      'За мен',
      'Често задавани въпроси',
      'Контакти',
    ];
    const main = ['Реални резултати', 'Процедури', 'Цени', 'За мен', 'Контакти'];
    const hamburger = ['Процедури', 'Цени', 'Често задавани въпроси', 'Контакти'];
    await expect(page.locator('.site-nav__list a')).toHaveText(all);
    await expect(page.locator('.site-footer__nav a')).toHaveText(main);
    const ids: string[] = [];
    for (const link of await page.locator('.site-nav__list a[href^="#"]').all()) {
      const id = (await link.getAttribute('href'))!.slice(1);
      await expect(page.locator(`#${id}`)).toHaveCount(1);
      ids.push(id);
    }
    // links follow the order of the sections on the page
    const tops = await page.evaluate(
      (list) =>
        list.map((id) => {
          return document.getElementById(id)!.getBoundingClientRect().top + scrollY;
        }),
      ids,
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    const desktop = (page.viewportSize()?.width ?? 0) >= 1100;
    if (desktop) {
      await expect(page.locator('.site-nav__list a:visible')).toHaveText(main);
    } else {
      await page.locator('[aria-controls="site-nav"]').click();
      await expect(page.locator('.site-nav__list a:visible')).toHaveText(hamburger);
      await page.locator('[aria-controls="site-nav"]').click();
    }
    // header never overflows; the menu button is fully on screen; on desktop the logo is one line
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    if (!desktop) {
      const t = (await page.locator('[aria-controls="site-nav"]').boundingBox())!;
      expect(t.x + t.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    if (desktop) {
      const logoLines = await page
        .locator('.site-header .logo__name')
        .evaluate((el) =>
          Math.round(
            el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
          ),
        );
      expect(logoLines).toBe(1);
    }
    if (desktop) {
      for (const link of await page.locator('.site-nav__list a:visible').all()) {
        const lines = await link.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        });
        expect(lines).toBe(1);
      }
    }
    // sections show only their titles: no small labels above them and no intro texts
    await expect(page.locator('main .eyebrow')).toHaveCount(0);
    await expect(
      page.locator('main .section-lead, .booking__lead, .about__text, .pricelist__text'),
    ).toHaveCount(0);
    for (const id of ['results', 'reviews', 'about', 'faq', 'booking']) {
      await expect(page.locator(`#${id} h2`)).toHaveCount(1);
    }
    await expect(page.locator('#about .credentials strong')).toHaveText([
      'Индивидуален подход',
      'Планиране преди процедура',
      'Грижа след процедурата',
    ]);
    // Invented numbers from earlier versions must be gone.
    await expect(page.locator('main')).not.toContainText(/1 200|8 години|4\.9/);
  });

  test('no removed services and no free correction', async ({ page }) => {
    await page.goto('/');
    // removed services are gone from the page
    await expect(page.locator('main')).not.toContainText(/Акварелни устни|Очна линия|Пудрови/);
    // the retouch (correction) is paid – 79 € – so nothing promises it for free
    expect(await page.content()).not.toMatch(
      /[Кк]орекция[^<]{0,20}включена в цената|включена корекция/,
    );
    await expect(page.locator('#faq')).toContainText(
      'Ретушът до 8 седмици след процедурата е 79 €',
    );
  });

  test('result and service photos load', async ({ page }) => {
    await page.goto('/');
    const imgs = page.locator('#results .ba-photo img');
    // 9 real before/after photos.
    await expect(imgs).toHaveCount(9);
    for (const img of await imgs.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect(img).toHaveAttribute('loading', 'lazy');
      await expect(img).toHaveAttribute('alt', /\S{3,}/);
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
        .toBeGreaterThan(0);
    }
  });

  test('hero clip starts on its own first frame, with no fade', async ({ page }) => {
    await page.goto('/');
    const img = page.locator('.hero__media img');
    // The still is the clip's first frame (the old, different photo made the start look like a glitch).
    await expect(img).toHaveAttribute('src', /hero-maria-clip-720\.webp$/);
    // The photo itself never moves (client removed the CSS head-turn).
    await expect(img).toHaveCSS('transform', 'none');
    const video = page.locator('[data-hero-video]');
    await expect(video).toHaveJSProperty('muted', true);
    await expect(video).toHaveAttribute('aria-hidden', 'true');
    await expect(video).toHaveClass(/is-playing/, { timeout: 15_000 });
    await expect(video).toHaveCSS('opacity', '1');
    await expect(video).toHaveCSS('transition-duration', '0s');
    await expect(video).toHaveJSProperty('loop', true);
    // Each round fades into the plum background over its last second (photo + clip together).
    const picture = page.locator('.hero__media picture');
    await expect(picture).toHaveCSS('opacity', '1');
    await video.evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 0.3));
    await expect
      .poll(async () => Number(await picture.evaluate((el) => getComputedStyle(el).opacity)))
      .toBeLessThan(0.5);
    // Same size as the still, so the clip covers it pixel for pixel.
    expect(await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight])).toEqual([
      720, 900,
    ]);
    await expectNoHorizontalScroll(page);
  });

  test('hero clip is not loaded for people who prefer less motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const videoRequests: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/video/')) videoRequests.push(r.url());
    });
    await page.goto('/');
    await page.waitForLoadState('load');
    await expect(page.locator('.hero__media img')).toBeVisible();
    await expect(page.locator('[data-hero-video]')).toHaveCount(0);
    expect(videoRequests).toEqual([]);
  });

  test('hero follows the client mockup: slogan, two buttons and facts row', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('.hero');
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText(
      /Не за да бъдеш различна,\s*а за да бъдеш себе си!/,
    );
    const links = hero.getByRole('link');
    await expect(links).toHaveText(['Запиши час', 'Процедури']);
    await expect(links.nth(0)).toHaveAttribute('href', '#booking');
    await expect(links.nth(1)).toHaveAttribute('href', 'services.html');
    await expect(hero.locator('.hero__title em')).toHaveCSS('font-style', 'normal');
    await expect(hero.locator('.hero__fact')).toHaveText([/^\s*$/, /^\s*\d+\s+години опит\s*$/]);
    // The divider between the facts lines up with the gap between the two buttons.
    const [gapCentre, divider] = await hero.evaluate((el) => {
      const [a, b] = [...el.querySelectorAll('.hero__btn')].map((x) => x.getBoundingClientRect());
      const second = el.querySelectorAll('.hero__fact')[1].getBoundingClientRect();
      return [(a.right + b.left) / 2, second.left];
    });
    expect(Math.abs(gapCentre - divider)).toBeLessThan(2);
    // Slogan and buttons form one block; the facts sit clearly further down (client, 5 Dec).
    const [above, below] = await hero.evaluate((el) => {
      const r = (s: string) => el.querySelector(s)!.getBoundingClientRect();
      return [
        r('.hero__actions').top - r('.hero__title').bottom,
        r('.hero__facts').top - r('.hero__actions').bottom,
      ];
    });
    expect(above).toBeLessThanOrEqual(44);
    expect(below).toBeGreaterThan(above);
    // The slogan starts a little further in than the buttons.
    const [titleText, button] = await hero.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('.hero__line')!);
      return [
        range.getBoundingClientRect().left,
        el.querySelector('.hero__btn')!.getBoundingClientRect().left,
      ];
    });
    expect(titleText - button).toBeGreaterThan(4);
    // Only the award logo stands for 1st place (no text next to it), and it loads.
    const award = hero.locator('.hero__fact--award img.hero__award');
    await expect(award).toHaveAttribute('alt', /Hairstroke Bulgaria 2026/);
    await expect
      .poll(() => award.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
      .toBeGreaterThan(0);
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const img = hero.locator('.hero__media img');
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
      .toBeGreaterThan(0);
  });

  test('hero headline fits even when the browser enlarges text', async ({ page }) => {
    await page.goto('/');
    // In-app browsers (e.g. Messenger) can enlarge text. Simulate "text too big for the
    // space" by squeezing the headline's box, then check it is refitted, not clipped.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.hero__content')!.style.maxWidth = '220px';
      window.dispatchEvent(new Event('resize'));
    });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const t = document.querySelector<HTMLElement>('[data-hero-title]')!;
          return [...t.querySelectorAll<HTMLElement>('.hero__line')].every((l) => {
            const r = document.createRange();
            r.selectNodeContents(l);
            return r.getBoundingClientRect().right <= t.getBoundingClientRect().right + 1;
          });
        }),
      )
      .toBe(true);
  });

  test('hero CTA scrolls to the work-day calendar', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero').getByRole('link', { name: 'Запиши час' }).click();
    await expect(page).toHaveURL(/#booking$/);
    await expect(page.getByRole('heading', { name: 'Кога работя' })).toBeInViewport();
  });

  test('robots.txt, sitemap.xml, privacy and 404 pages are served', async ({ page, request }) => {
    expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:');
    expect(await (await request.get('/sitemap.xml')).text()).toContain('<urlset');
    await page.goto('/privacy.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Политика за поверителност');
    const res = await page.goto('/does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Тази страница не съществува');
  });

  test('sends security headers', async ({ request }) => {
    const res = await request.get('/');
    expect(res.headers()['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
  });
});
