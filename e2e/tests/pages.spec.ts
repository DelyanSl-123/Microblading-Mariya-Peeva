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
    // The hero h1 and the section headings use the buttons' font (client's request, 5 Dec).
    const font = await page.locator('h1').evaluate((h) => getComputedStyle(h).fontFamily);
    expect(font).toMatch(/Ysabeau Office/);
    const h2Font = await page
      .locator('#results h2')
      .evaluate((h) => getComputedStyle(h).fontFamily);
    expect(h2Font).toMatch(/Ysabeau Office/);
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

  test('the built page of a procedure loads everything from the sub-path', async ({ page }) => {
    const failed: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
    });
    await page.goto('./mikrobleyding/');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Микроблейдинг на вежди в София',
    );
    const font = await page.locator('h1').evaluate((h) => getComputedStyle(h).fontFamily);
    expect(font).toMatch(/Ysabeau Office/);
    // the way back to the procedures page stays under the sub-path
    await page
      .getByRole('navigation', { name: 'Път до страницата' })
      .getByRole('link', { name: 'Процедури' })
      .click();
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/services\.html$/);
    // the old address and the price list lead to it too, all under the sub-path
    await page.goto('./procedure/hairstroke-vezhdi/');
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/hairstroke\/$/);
    await page.goto('./prices.html');
    await page.getByRole('link', { name: 'PhiBrows микроблейдинг' }).click();
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/mikrobleyding\/$/);
    expect(failed).toEqual([]);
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

  test('the procedures page stays inside the sub-path and shows its tabs', async ({ page }) => {
    await page.goto('./');
    await page.locator('.hero').getByRole('link', { name: 'Процедури' }).click();
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/services\.html$/);
    await page.getByRole('tab', { name: 'Мигли' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Мигли' })).toContainText('Lash Filler');
    await expectNoHorizontalScroll(page);
    await page.locator('main').getByRole('link', { name: 'Запази час' }).click();
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/#booking$/);
  });
});

test.describe('Admin pages on GitHub Pages (Supabase not configured in this build)', () => {
  test('the site has no login link; the login page is not active yet', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('a[href*="login.html"], [data-account-link]')).toHaveCount(0);
    await page.goto('./login.html');
    // The login form (the code step of two-factor sign-in stays hidden).
    const login = page.locator('form[data-auth-form="login"]');
    await expect(login.locator('[data-form-status]')).toHaveText(/не е активиран/);
    await expect(login.locator('[type="submit"]')).toBeDisabled();
    await expect(page.locator('[data-view="mfa"]')).toBeHidden();
    await page.goto('./account.html');
    await expect(page.locator('[data-view="signed-out"]')).toBeVisible();
  });
});

test('contact links are filled in on the static build', async ({ page }) => {
  await page.goto('./');
  expect(await page.content()).not.toContain('__CONTACT_');
});
