import AxeBuilder from '@axe-core/playwright';
import { test, expect, isMobile } from './fixtures';

const fab = (page: import('@playwright/test').Page) => page.locator('[data-contact-fab]');
const toggle = (page: import('@playwright/test').Page) =>
  page.getByRole('button', { name: 'Бърза връзка' });

/** Opens the home page with the chat button in view. On phones it starts hidden while it
 * sits over the hero facts, so scroll a little, as a visitor would. */
const openHome = async (page: import('@playwright/test').Page) => {
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, 150));
  await expect(fab(page)).not.toHaveClass(/is-away/);
};

test.describe('Quick contact button', () => {
  test('opens the four channels with working links', async ({ page }) => {
    await openHome(page);
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(fab(page).getByRole('link')).toHaveCount(0); // menu hidden

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    const links = fab(page).getByRole('link');
    await expect(links).toHaveCount(4);

    await expect(fab(page).getByRole('link', { name: 'Viber' })).toHaveAttribute(
      'href',
      /^viber:\/\/chat\?number=%2B359\d{9}$/,
    );
    const wa = fab(page).getByRole('link', { name: /WhatsApp/ });
    await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/359\d{9}\?text=/);
    await expect(wa).toHaveAttribute('target', '_blank');
    await expect(wa).toHaveAttribute('rel', /noopener/);
    const ig = fab(page).getByRole('link', { name: /Instagram/ });
    await expect(ig).toHaveAttribute('href', /^https:\/\/(ig\.me\/m\/|www\.instagram\.com\/)/);
    await expect(ig).toHaveAttribute('target', '_blank');
    await expect(fab(page).getByRole('link', { name: /Обади се/ })).toHaveAttribute(
      'href',
      /^tel:\+359\d{9}$/,
    );
  });

  test('every contact marker in the page was filled at build time', async ({ page }) => {
    await page.goto('/');
    expect(await page.content()).not.toContain('__CONTACT_');
    await expect(page.locator('.site-header__phone')).toHaveAttribute('href', 'tel:+359894434053');
    await expect(page.locator('.contacts__value').first()).toHaveText('+359 894 434 053');
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    // One JSON-LD graph: the studio links to its founder by @id.
    const graph: { '@type': string; '@id': string; [k: string]: unknown }[] = JSON.parse(ld!)[
      '@graph'
    ];
    const salon = graph.find((n) => n['@type'] === 'BeautySalon')!;
    expect(salon.telephone).toBe('+359894434053');
    const founderId = (salon.founder as { '@id': string })['@id'];
    expect(graph.find((n) => n['@id'] === founderId)?.name).toBe('Мария Пеева');
    await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'Мария Пеева');
    await expect(page.locator('.site-footer__bottom')).toContainText('Мария Пеева');
  });

  test('closes with Escape, a click outside or after choosing a channel', async ({ page }) => {
    await openHome(page);
    await toggle(page).click();
    await page.keyboard.press('Escape');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page)).toBeFocused();

    await toggle(page).click();
    await page.locator('h1').click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');

    await toggle(page).click();
    // Do not leave the page: answer the tel: navigation in place.
    await page.evaluate(() =>
      document
        .querySelectorAll('[data-contact-fab] a')
        .forEach((a) => a.addEventListener('click', (e) => e.preventDefault())),
    );
    await fab(page)
      .getByRole('link', { name: /Обади се/ })
      .click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('works with the keyboard and closes when focus leaves it', async ({ page }) => {
    await openHome(page);
    await toggle(page).focus();
    await page.keyboard.press('Enter');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Shift+Tab');
    await expect(fab(page).getByRole('link', { name: /Обади се/ })).toBeFocused();
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('steps aside over the booking section', async ({ page }) => {
    await openHome(page);
    await page.locator('#booking').scrollIntoViewIfNeeded();
    await expect(fab(page)).toHaveClass(/is-away/);
    await expect(toggle(page)).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 150));
    await expect(toggle(page)).toBeVisible();
  });

  test('touch targets are at least 44px and nothing leaves the screen', async ({ page }) => {
    await openHome(page);
    await toggle(page).click();
    const vw = page.viewportSize()!.width;
    const boxes = await fab(page)
      .locator('button, a')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    expect(boxes).toHaveLength(5);
    for (const b of boxes) {
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(vw);
    }
  });

  test('does not cover the mobile booking bar', async ({ page }) => {
    test.skip(!isMobile(page), 'the booking bar exists only on mobile');
    await page.goto('/');
    await page.mouse.wheel(0, 1200);
    const bar = page.locator('[data-sticky-cta]');
    await expect(bar).toBeVisible();
    await expect(bar).not.toHaveClass(/is-away/);
    await expect
      .poll(async () => {
        const f = (await toggle(page).boundingBox())!;
        const b = (await bar.boundingBox())!;
        return f.y + f.height <= b.y;
      })
      .toBe(true);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`open menu has no WCAG 2.1 AA violations (${theme} theme)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openHome(page);
      await toggle(page).click();
      // The menu fades in (0.2s); check contrast once it is fully shown, not mid-fade.
      await fab(page).evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
      );
      const results = await new AxeBuilder({ page })
        .include('[data-contact-fab]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });
  }
});

test('privacy policy names the owner and the contact phone', async ({ page }) => {
  await page.goto('/privacy.html');
  await expect(page.getByText(/представлявано от Мария Пеева/)).toBeVisible();
  await expect(page.getByRole('link', { name: '+359 894 434 053' }).first()).toHaveAttribute(
    'href',
    'tel:+359894434053',
  );
});
