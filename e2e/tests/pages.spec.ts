import { test, expect, expectNoHorizontalScroll } from './fixtures';

// Static GitHub Pages build: served under a sub-path and without the booking server.
test.describe('GitHub Pages build', () => {
  test('loads every asset from the sub-path and never calls the API', async ({ page }) => {
    const failed: string[] = [];
    const apiCalls: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
    });
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.includes('/api/')) apiCalls.push(r.url());
    });

    await page.goto('./');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('h1')).toBeVisible();

    // All images in the page (lazy ones included) resolve.
    await page.evaluate(() =>
      document.querySelectorAll('img').forEach((img) => (img.loading = 'eager')),
    );
    await page.waitForLoadState('networkidle');
    const broken = await page
      .locator('img')
      .evaluateAll((imgs) =>
        (imgs as HTMLImageElement[])
          .filter((i) => !i.complete || i.naturalWidth === 0)
          .map((i) => i.src),
      );
    expect(broken).toEqual([]);

    // Fonts and styles are applied (a missing stylesheet would leave the serif fallback).
    // The hero h1 uses the same font as the buttons; section headings keep Bona Nova.
    const font = await page.locator('h1').evaluate((h) => getComputedStyle(h).fontFamily);
    expect(font).toMatch(/Ysabeau Office/);
    const h2Font = await page
      .locator('#services h2')
      .evaluate((h) => getComputedStyle(h).fontFamily);
    expect(h2Font).toMatch(/Bona Nova/);
    expect(
      await page.evaluate(async () => {
        await document.fonts.ready;
        return document.fonts.check('16px "Ysabeau Office"');
      }),
    ).toBe(true);
    expect(await page.evaluate(() => document.fonts.check('16px "Ysabeau Office"'))).toBe(true);

    expect(failed).toEqual([]);
    expect(apiCalls).toEqual([]);
    await expectNoHorizontalScroll(page);
  });

  test('booking: no calendar without Supabase, only the call button', async ({ page }) => {
    await page.goto('./#booking');
    const card = page.locator('.work-days');
    await expect(card).toBeVisible();
    await expect(page.locator('[data-work-calendar]')).toBeHidden();
    await expect(card).toContainText('Обади се, за да разбереш кои дни са свободни.');
    await expect(card.getByRole('link', { name: /Обади се/ })).toHaveAttribute(
      'href',
      /^tel:\+359/,
    );
  });

  test('links to the privacy page and back stay inside the sub-path', async ({ page }) => {
    await page.goto('./');
    // The footer link is hidden on mobile, so follow its href the way a browser would.
    const href = await page.locator('footer a[href$="privacy.html"]').first().getAttribute('href');
    expect(href).toBe('/Microblading-Mariya-Peeva/privacy.html');
    await page.goto(href!);
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/privacy\.html$/);
    await expect(page.locator('h1')).toBeVisible();
    await page.getByRole('link', { name: 'Към началото' }).click();
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/$/);
  });
});

test.describe('Admin pages on GitHub Pages (Supabase not configured in this build)', () => {
  test('the site has no login link; the login page is not active yet', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('a[href*="login.html"], [data-account-link]')).toHaveCount(0);
    for (const path of ['login.html', 'forgot-password.html']) {
      await page.goto(`./${path}`);
      await expect(page.locator('[data-form-status]')).toHaveText(/не е активиран/);
      await expect(page.locator('form [type="submit"]')).toBeDisabled();
    }
    await page.goto('./account.html');
    await expect(page.locator('[data-view="signed-out"]')).toBeVisible();
  });
});

test('contact links are filled in on the static build', async ({ page }) => {
  await page.goto('./');
  expect(await page.content()).not.toContain('__CONTACT_');
});
