import AxeBuilder from '@axe-core/playwright';
import { demoWorkDays, expect, studioDay, test } from './fixtures';

for (const theme of ['light', 'dark'] as const) {
  test(`no WCAG 2.1 AA violations (${theme} theme)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Wait for the work days so the dynamic calendar is included in the scan.
    // On the last day of a month they are all in the next one.
    if (demoWorkDays()[0]!.slice(0, 7) !== studioDay(0).slice(0, 7))
      await page.locator('[data-work-calendar] [data-cal-next]').click();
    await expect(page.locator('.cal__day.is-work').first()).toBeAttached();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      // The marquee is one named link; its text is aria-hidden and continuously animated.
      .exclude('.marquee')
      .analyze();
    const summary = results.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
    expect(summary).toEqual([]);
  });
}

for (const [theme, path] of [
  ['light', '/services.html'],
  ['dark', '/services.html'],
  ['light', '/prices.html'],
  ['dark', '/prices.html'],
] as const) {
  test(`${path}: no WCAG 2.1 AA violations (${theme} theme)`, async ({ page }) => {
    // no colour transitions, so axe never measures a tab halfway through its change
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const tab of ['Вежди', 'Мигли', 'Премахване на стар пигмент']) {
      await page.getByRole('tab', { name: tab }).click();
      await page.mouse.move(0, 0); // no hover colours either
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const summary = results.violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
      expect(summary).toEqual([]);
    }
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
