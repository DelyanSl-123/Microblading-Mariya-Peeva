import { test, expect, isMobile } from './fixtures';

test.describe('FAQ accordion', () => {
  test('first item is open and opening another closes it', async ({ page }) => {
    await page.goto('/');
    const items = page.locator('#faq details');
    await expect(items).toHaveCount(6);
    await expect(items.nth(0)).toHaveAttribute('open', '');
    await items.nth(1).locator('summary').click();
    await expect(items.nth(1)).toHaveAttribute('open', '');
    await expect(items.nth(0)).not.toHaveAttribute('open');
    await expect(items.nth(1).getByText(/12 и 24 месеца/)).toBeVisible();
  });

  test('works with the keyboard', async ({ page }) => {
    await page.goto('/');
    const summary = page.locator('#faq summary').nth(2);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#faq details').nth(2)).toHaveAttribute('open', '');
  });
});

test.describe('Results gallery', () => {
  test('is a static grid of real photos right after the hero, in one column of equal photos, with no slider or carousel', async ({
    page,
  }) => {
    await page.goto('/');
    // directly after the hero
    const next = await page.locator('#top').evaluate((hero) => hero.nextElementSibling?.id ?? null);
    expect(next).toBe('results');
    await expect(page.locator('#results-title')).toHaveText('Преди и след');
    await expect(page.locator('.site-nav__list a[href="#results"]')).toHaveText('Преди/след');

    const photos = page.locator('#results-list > li');
    await expect(photos).toHaveCount(9);
    // the old slider, carousel and filter chips are gone
    await expect(page.locator('#results [data-compare], #results input[type="range"]')).toHaveCount(
      0,
    );
    await expect(page.locator('[data-carousel], [data-carousel-dots], [data-filter]')).toHaveCount(
      0,
    );
    const overflowX = await page
      .locator('#results-list')
      .evaluate((el) => getComputedStyle(el).overflowX);
    expect(overflowX).toBe('visible');

    // all photos have the same size and sit one under another
    const boxes = await photos.locator('img').evaluateAll((imgs) =>
      imgs.map((i) => {
        const r = i.getBoundingClientRect();
        return { x: Math.round(r.x), y: r.y, w: Math.round(r.width), h: Math.round(r.height) };
      }),
    );
    for (const b of boxes) {
      expect(b).toMatchObject({ x: boxes[0]!.x, w: boxes[0]!.w, h: boxes[0]!.h });
      expect(b.w).toBeGreaterThan(200);
    }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y);

    // every photo opens in full size
    for (const link of await photos.locator('a').all()) {
      await expect(link).toHaveAttribute('href', /^images\/results\/ba-\d{2}-full\.webp$/);
    }
  });
});

test.describe('Mobile only', () => {
  test.skip(({ page }) => !isMobile(page), 'mobile layout');

  test('hamburger menu opens, navigates and closes with Escape', async ({ page }) => {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Отвори менюто' });
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeHidden();
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Затвори менюто' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeHidden();
    await toggle.click();
    await page
      .getByRole('navigation', { name: 'Основна навигация' })
      .getByRole('link', { name: 'Цени' })
      .click();
    await expect(page).toHaveURL(/#prices$/);
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeHidden();
  });

  test('price list is collapsed behind "Пълен ценоразпис"', async ({ page }) => {
    await page.goto('/');
    const table = page.locator('#prices table');
    await expect(table).toBeHidden();
    await page.getByRole('button', { name: 'Пълен ценоразпис' }).click();
    await expect(table).toBeVisible();
    await expect(table).toContainText('190 €');
  });

  test('sticky bar shows the next free slot and preselects it', async ({ page }) => {
    await page.goto('/');
    const bar = page.locator('[data-sticky-cta]');
    await page.mouse.wheel(0, 1200);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText(/\d{2}:\d{2}/);
    await bar.getByRole('link').click();
    await expect(page.locator('.cal__day[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator('input[name="slot"]:checked')).toHaveCount(1);
    await expect(bar).toHaveClass(/is-away/);
  });

  test('touch targets are at least 44px', async ({ page }) => {
    await page.goto('/');
    const small = await page
      .locator('header button, header a, .btn, .chip, .socials a, summary')
      .evaluateAll((els) =>
        els
          .filter((e) => (e as HTMLElement).offsetParent !== null)
          .map((e) => ({
            t: (e.textContent ?? '').trim().slice(0, 20),
            h: e.getBoundingClientRect().height,
          }))
          .filter((r) => r.h < 44),
      );
    expect(small).toEqual([]);
  });
});
