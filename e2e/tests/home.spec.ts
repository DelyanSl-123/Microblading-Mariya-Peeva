import type { Page } from '@playwright/test';
import { test, expect, expectNoHorizontalScroll } from './fixtures';

/** Whether the round chat button sits over a hero button or one of the hero facts. */
const fabCoversHero = (page: Page) =>
  page.evaluate(() => {
    const f = document.querySelector<HTMLElement>('.contact-fab')!;
    const t = f.querySelector<HTMLElement>('[data-contact-fab-toggle]')!;
    const x = f.offsetLeft + t.offsetLeft;
    const y = f.offsetTop + t.offsetTop;
    const targets = document.querySelectorAll('[data-hero-actions] a, [data-fab-avoid]');
    return [...targets].some((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.right > x && r.left < x + t.offsetWidth && r.bottom > y && r.top < y + t.offsetHeight
      );
    });
  });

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
    // No invented street address in the schema until the owner gives the real one.
    expect(salon.address.streetAddress).toBeUndefined();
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

  test('private pages are kept out of search results', async ({ page }) => {
    for (const path of ['/login.html', '/register.html', '/account.html']) {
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

  test('sections follow the client-approved order', async ({ page }) => {
    await page.goto('/');
    const ids = await page.locator('main > section').evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual(['top', 'results', 'services', 'about', 'process', 'faq', 'booking']);
    // 3.1: no reviews section until there are real reviews.
    await expect(page.locator('#reviews')).toHaveCount(0);
    await expect(page.locator('a[href="#reviews"]')).toHaveCount(0);
    await expect(page.locator('#about h2')).toHaveText('Коя съм аз и защо да ми се довериш');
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
    // Top menu: only three items, each on a single line.
    await expect(page.locator('.site-nav__list a')).toHaveText(['Услуги', 'Цени', 'Преди/след']);
    if ((page.viewportSize()?.width ?? 0) >= 1100) {
      for (const link of await page.locator('.site-nav__list a').all()) {
        const lines = await link.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        });
        expect(lines).toBe(1);
      }
    }
    await expect(page.locator('#results .eyebrow')).toHaveText('Реални резултати');
    await expect(page.locator('#about .credentials strong')).toHaveText([
      'Индивидуален подход',
      'Планиране преди процедура',
      'Грижа след процедурата',
    ]);
    // Invented numbers from earlier versions must be gone.
    await expect(page.locator('main')).not.toContainText(/1 200|8 години|4\.9/);
  });

  test('services: brows and lash lamination now, brow lamination coming soon', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#services .service-card__title')).toHaveText([
      'Микроблейдинг на вежди',
      'Ламиниране на мигли',
      'Ламиниране на вежди',
    ]);
    const soon = page.locator('#services .service-card--soon');
    await expect(soon).toHaveCount(1);
    await expect(soon).toContainText('Очаквай скоро');
    await expect(soon.locator('.service-card__price')).toHaveCount(0);
    // removed services are gone from the page, brow lamination cannot be booked yet
    await expect(page.locator('main')).not.toContainText(/Акварелни устни|Очна линия|Пудрови/);
    await expect(page.locator('#bf-service option:not([value=""])')).toHaveText([
      'Вежди – микроблейдинг',
      'Ламиниране на мигли',
      'Корекция на вежди (включена в цената)',
      'Годишно освежаване на вежди',
    ]);
  });

  test('result and service photos load', async ({ page }) => {
    await page.goto('/');
    const imgs = page.locator('#results .ba-photo img, #services .service-card__img img');
    // 9 real before/after photos + 3 service cards.
    await expect(imgs).toHaveCount(12);
    for (const img of await imgs.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect(img).toHaveAttribute('loading', 'lazy');
      await expect(img).toHaveAttribute('alt', /\S{3,}/);
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
        .toBeGreaterThan(0);
    }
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
    await expect(links.nth(1)).toHaveAttribute('href', '#services');
    await expect(hero.locator('.hero__title em')).toHaveCSS('font-style', 'normal');
    await expect(hero.locator('.hero__fact')).toHaveText([/^\s*$/, /^\s*\d+\s+години опит\s*$/]);
    // The divider between the facts lines up with the gap between the two buttons.
    const [gapCentre, divider] = await hero.evaluate((el) => {
      const [a, b] = [...el.querySelectorAll('.hero__btn')].map((x) => x.getBoundingClientRect());
      const second = el.querySelectorAll('.hero__fact')[1].getBoundingClientRect();
      return [(a.right + b.left) / 2, second.left];
    });
    expect(Math.abs(gapCentre - divider)).toBeLessThan(2);
    // Only the award logo stands for 1st place (no text next to it), and it loads.
    const award = hero.locator('.hero__fact--award img.hero__award');
    await expect(award).toHaveAttribute('alt', /HairStrokes Bulgaria/);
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

  test('hero headline fits even when the browser enlarges text; chat button stays off the buttons', async ({
    page,
  }, testInfo) => {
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
    // The floating chat button steps aside while a hero button is right under it, and
    // comes back when the buttons move away.
    const fab = page.locator('.contact-fab');
    // On page load it only steps aside if something in the hero is really under it.
    await expect(fab).toHaveClass((await fabCoversHero(page)) ? /is-away/ : /^(?!.*is-away)/);
    // A short screen (in-app browser with toolbars) so the buttons can reach the chat button.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.hero__content')!.style.maxWidth = '';
    });
    const { width } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 640 });
    const overlapsAtFabHeight = await page.evaluate(() => {
      const f = document.querySelector<HTMLElement>('.contact-fab')!;
      const a = document.querySelector('[data-hero-actions]')!.getBoundingClientRect();
      window.scrollBy(0, a.top - f.offsetTop);
      const fl = f.offsetLeft;
      const fr = fl + f.offsetWidth;
      return [...document.querySelectorAll('[data-hero-actions] a')].some((b) => {
        const r = b.getBoundingClientRect();
        return r.right > fl && r.left < fr;
      });
    });
    if (overlapsAtFabHeight) await expect(fab).toHaveClass(/is-away/);
    else await expect(fab).not.toHaveClass(/is-away/);
    if (testInfo.project.name === 'mobile') expect(overlapsAtFabHeight).toBe(true); // centred buttons
    // Scrolled past the hero, nothing is under it any more.
    await page.evaluate(() =>
      window.scrollTo(
        0,
        document.querySelector('.hero')!.getBoundingClientRect().bottom + window.scrollY,
      ),
    );
    await expect(fab).not.toHaveClass(/is-away/);
  });

  test('chat button never covers the award or the years of experience', async ({ page }) => {
    await page.goto('/');
    const fab = page.locator('.contact-fab');
    for (const y of [0, 40, 80, 120]) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await expect
        .poll(
          async () =>
            (await fabCoversHero(page)) ===
            (await fab.evaluate((el) => el.classList.contains('is-away'))),
        )
        .toBe(true);
    }
  });

  test('hero CTA scrolls to the booking form', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero').getByRole('link', { name: 'Запиши час' }).click();
    await expect(page).toHaveURL(/#booking$/);
    await expect(page.getByRole('heading', { name: 'Онлайн записване' })).toBeInViewport();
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
