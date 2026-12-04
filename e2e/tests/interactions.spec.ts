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
  test('carousel of real photos right after the hero, without intro text', async ({ page }) => {
    await page.goto('/');
    const next = await page.locator('#top').evaluate((hero) => hero.nextElementSibling?.id ?? null);
    expect(next).toBe('results');
    const title = page.locator('#results-title');
    await expect(title).toHaveText('Реални резултати');
    expect(await title.evaluate((el) => getComputedStyle(el).textAlign)).toBe('center');
    // the heading sits in the middle of the section
    const tb = (await title.boundingBox())!;
    const sb = (await page.locator('#results .container').boundingBox())!;
    expect(Math.abs(tb.x + tb.width / 2 - (sb.x + sb.width / 2))).toBeLessThan(2);
    await expect(page.locator('#results .section-lead')).toHaveCount(0);
    await expect(page.locator('.site-nav__list a[href="#results"]')).toHaveText('Реални резултати');

    const track = page.locator('#results-list');
    const photos = track.locator('> li');
    await expect(photos).toHaveCount(9);
    expect(await track.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    // all slides have the same size
    const sizes = await photos
      .locator('img')
      .evaluateAll((imgs) =>
        imgs.map((i) => `${Math.round(i.clientWidth)}x${Math.round(i.clientHeight)}`),
      );
    expect(new Set(sizes).size).toBe(1);

    const prev = page.getByRole('button', { name: 'Предишна снимка' });
    const nextBtn = page.getByRole('button', { name: 'Следваща снимка' });
    const count = page.locator('[data-carousel-count]');
    // both buttons always look and work the same; the carousel loops
    await expect(prev).toBeEnabled();
    await expect(nextBtn).toBeEnabled();
    const look = (b: typeof prev) =>
      b.evaluate((el) => {
        const cs = getComputedStyle(el);
        const svg = el.querySelector('svg')!.getBoundingClientRect();
        return [cs.opacity, cs.color, cs.borderColor, svg.width, svg.height].join('|');
      });
    expect(await look(prev)).toBe(await look(nextBtn));
    await expect(count).toHaveText('1 / 9');
    await nextBtn.click();
    await expect(count).toHaveText('2 / 9');
    await prev.click();
    await expect(count).toHaveText('1 / 9');
    // "previous" on the first photo goes to the end, "next" at the end back to the first
    await prev.click();
    await expect
      .poll(() => track.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft))
      .toBeLessThan(3);
    await expect(count).not.toHaveText('1 / 9');
    await nextBtn.click();
    await expect(count).toHaveText('1 / 9');

    // every photo opens in full size; there is no separate gallery page any more
    for (const link of await photos.locator('a').all()) {
      await expect(link).toHaveAttribute('href', /^images\/results\/ba-\d{2}-full\.webp$/);
    }
    await expect(page.getByRole('link', { name: 'Виж всички резултати' })).toHaveCount(0);
    await expect(page.locator('#results a[href*="instagram"]')).toHaveCount(0);
    await expect(page.locator('a[href*="gallery.html"]')).toHaveCount(0);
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
    // the studio's real price list, in three groups, prices with VAT
    await expect(table.locator('.pricelist__group th')).toHaveText([
      'Перманентен грим',
      'Процедури за мигли',
      'Nano Removal',
    ]);
    await expect(table.locator('tbody tr:not(.pricelist__group)')).toHaveCount(14);
    await expect(table.getByRole('row', { name: /PhiBrows микроблейдинг/ })).toContainText('249 €');
    await expect(table.getByRole('row', { name: /Ламиниране \+ боядисване/ })).toContainText(
      '59 €',
    );
    await expect(table.getByRole('row', { name: /Татуировка от 10 до 20 см/ })).toContainText(
      '89–139 €',
    );
    await expect(page.locator('#prices')).toContainText('Всички цени са с включено ДДС.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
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
