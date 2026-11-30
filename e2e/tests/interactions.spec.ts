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
  test('filter chips show only matching cards', async ({ page }) => {
    await page.goto('/');
    const cards = page.locator('#results-list > li:not(.is-hidden)');
    await expect(cards).toHaveCount(6);
    await page.getByRole('button', { name: 'Устни', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Устни', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('Акварелни устни');
    await page.getByRole('button', { name: 'Вежди', exact: true }).click();
    await expect(cards).toHaveCount(4);
    await page.getByRole('button', { name: 'Всички', exact: true }).click();
    await expect(cards).toHaveCount(6);
  });

  test('before/after slider moves with the keyboard', async ({ page }) => {
    await page.goto('/');
    const slider = page.getByRole('slider', { name: /Микроблейдинг/ });
    await slider.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveValue('55');
    const pos = await page
      .locator('[data-compare]')
      .first()
      .evaluate((el) => (el as HTMLElement).style.getPropertyValue('--pos'));
    expect(pos).toBe('55%');
    await page.keyboard.press('Home');
    await expect(slider).toHaveValue('0');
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
      .getByRole('link', { name: 'За мен' })
      .click();
    await expect(page).toHaveURL(/#about$/);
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
