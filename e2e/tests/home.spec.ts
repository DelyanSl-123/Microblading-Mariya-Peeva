import { test, expect, expectNoHorizontalScroll } from './fixtures';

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
    const ld = await page.locator('script[type="application/ld+json"]').textContent();
    expect(JSON.parse(ld!)['@type']).toBe('BeautySalon');
  });

  test('sections follow the client-approved order', async ({ page }) => {
    await page.goto('/');
    const ids = await page.locator('main > section').evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual([
      'top',
      'results',
      'services',
      'reviews',
      'about',
      'process',
      'faq',
      'booking',
    ]);
    await expect(page.locator('#reviews h2')).toHaveText('Какво казват хората');
    await expect(page.locator('#reviews')).toContainText(
      'Резултатите говорят, но най-силно говорят клиентите.',
    );
    await expect(page.locator('#about h2')).toHaveText('Коя съм аз и защо да ми се довериш');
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

  test('result and service photos load (Figma 3.1 photos)', async ({ page }) => {
    await page.goto('/');
    const imgs = page.locator('#results .compare__img img, #services .service-card__img img');
    // 4 brow before/after pairs + 4 service cards.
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

  test('hero CTA scrolls to the booking form', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /Запази консултация/ }).click();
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
