import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

for (const theme of ['light', 'dark'] as const) {
  test(`no WCAG 2.1 AA violations (${theme} theme)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Open a day of the calendar so the dynamic content is included in the scan.
    await page.locator('.cal__day.is-free').first().click();
    await expect(page.locator('[data-slots] .slot').first()).toBeAttached();
    await page.locator('[data-slots] .slot').first().click();
    await expect(page.locator('[data-booking-signin]')).toBeVisible(); // guest note
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      // The marquee is decorative (aria-hidden) and continuously animated.
      .exclude('.marquee')
      .analyze();
    const summary = results.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
    expect(summary).toEqual([]);
  });
}

test('keyboard users can skip to content and see focus', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Към съдържанието' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

for (const theme of ['light', 'dark'] as const) {
  test(`gallery page has no WCAG 2.1 AA violations (${theme} theme)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/gallery.html');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
}
