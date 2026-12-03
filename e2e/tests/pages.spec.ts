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

  test('booking shows the call-us card instead of the form', async ({ page }) => {
    await page.goto('./#booking');
    await expect(page.locator('[data-booking-form]')).toBeHidden();
    const card = page.locator('[data-booking-offline]');
    await expect(card).toBeVisible();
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

test.describe('Account pages on GitHub Pages (Supabase not configured in this build)', () => {
  test('header links to the login page inside the sub-path', async ({ page }) => {
    await page.goto('./');
    const link = page.locator('[data-account-link]');
    await expect(link).toHaveAttribute('href', '/Microblading-Mariya-Peeva/login.html');
    await link.click();
    await expect(page).toHaveURL(/\/Microblading-Mariya-Peeva\/login\.html$/);
    await expect(page.locator('h1')).toContainText('Добре дошла');
  });

  test('forms explain that accounts are not active yet and cannot be submitted', async ({
    page,
  }) => {
    for (const path of ['login.html', 'register.html', 'forgot-password.html']) {
      await page.goto(`./${path}`);
      await expect(page.locator('[data-form-status]')).toHaveText(/все още не са активирани/);
      await expect(page.locator('form [type="submit"]')).toBeDisabled();
    }
    await page.goto('./account.html');
    await expect(page.locator('[data-view="signed-out"]')).toBeVisible();
  });
});

test('quick contact button works on the static build', async ({ page }) => {
  await page.goto('./');
  // On short phone screens the chat button steps aside while the hero buttons are next
  // to it, so scroll past the hero first.
  await page.locator('#services').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Бърза връзка' }).click();
  await expect(page.locator('[data-contact-fab]').getByRole('link')).toHaveCount(4);
  expect(await page.content()).not.toContain('__CONTACT_');
});
