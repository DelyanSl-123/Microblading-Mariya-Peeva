import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

const LEGAL_PAGES = [
  { path: '/terms.html', h1: 'Общи условия', nav: 'Общи условия' },
  { path: '/privacy.html', h1: 'Политика за поверителност', nav: 'Поверителност' },
  { path: '/cookies.html', h1: 'Политика за бисквитки', nav: 'Бисквитки' },
  {
    path: '/procedures.html',
    h1: 'Процедури и информирано съгласие',
    nav: 'Процедури и съгласие',
  },
] as const;

for (const p of LEGAL_PAGES) {
  test.describe(p.path, () => {
    test('has its own title, canonical, one h1 and marks itself in the legal menu', async ({
      page,
    }) => {
      await page.goto(p.path);
      await expect(page).toHaveTitle(`${p.h1} | Mariya Peeva PMU Studio`);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        new RegExp(`${p.path.replace('.', '\\.')}$`),
      );
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.h1);
      const menu = page.getByRole('navigation', { name: 'Правна информация' });
      await expect(menu.getByRole('link')).toHaveCount(4);
      await expect(menu.getByRole('link', { name: p.nav })).toHaveAttribute('aria-current', 'page');
      await expect(menu.locator('[aria-current]')).toHaveCount(1);
      // Draft notice until a lawyer has reviewed the text.
      await expect(page.getByText(/Проект на текст/)).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
      // No build markers left in the HTML.
      expect(await page.content()).not.toMatch(/__(CONTACT|LEGAL)_[A-Z]+__/);
    });

    test('fits the screen and has no WCAG 2.1 AA violations in both themes', async ({ page }) => {
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await page.goto(p.path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(results.violations.map((v) => v.id)).toEqual([]);
      }
    });
  });
}

test('legal pages show clear placeholders for the missing company details', async ({ page }) => {
  await page.goto('/terms.html');
  const facts = page.locator('.legal-facts');
  await expect(facts).toContainText('[фирма – предстои]');
  await expect(facts).toContainText('[ЕИК – предстои]');
  await expect(facts).toContainText('[адрес – предстои]');
  await expect(facts.getByRole('link', { name: '+359 894 434 053' })).toHaveAttribute(
    'href',
    'tel:+359894434053',
  );
});

test('terms state the online booking rules', async ({ page }) => {
  await page.goto('/terms.html');
  const main = page.locator('main');
  await expect(main).toContainText('заявка, а не потвърден час');
  await expect(main).toContainText('най-малко 2 часа');
  await expect(main).toContainText('до 120 дни напред');
  await expect(main).toContainText('до 3 активни заявки');
  // Vouchers and online payments were dropped: the terms must not promise them.
  await expect(main).not.toContainText(/ваучер/i);
  await expect(main).toContainText('На сайта не се извършват плащания');
});

test('cookie policy lists every key the site stores in the browser', async ({ page }) => {
  await page.goto('/cookies.html');
  for (const key of ['mp-auth', 'mp-booking-draft', 'theme']) {
    await expect(
      page.locator('.legal-table code', { hasText: new RegExp(`^${key}$`) }),
    ).toHaveCount(1);
  }
});

test('home footer links to every legal page, also on phones', async ({ page }) => {
  await page.goto('/');
  const legal = page.locator('footer').getByRole('navigation', { name: 'Правна информация' });
  await legal.scrollIntoViewIfNeeded();
  for (const p of LEGAL_PAGES) {
    const link = legal.getByRole('link', { name: p.nav });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', p.path);
    const box = await link.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(24);
  }
  await legal.getByRole('link', { name: 'Общи условия' }).click();
  await expect(page).toHaveURL(/\/terms\.html$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Общи условия');
});

test('registration asks to accept the terms and the privacy policy', async ({ page }) => {
  await page.goto('/register.html');
  const consent = page.getByLabel(/приемам Общите условия/i);
  await expect(consent).not.toBeChecked();
  const label = page.locator('label[for="reg-consent"]');
  await expect(label.getByRole('link', { name: 'Общите условия' })).toHaveAttribute(
    'href',
    '/terms.html',
  );
  await expect(label.getByRole('link', { name: 'Политиката за поверителност' })).toHaveAttribute(
    'href',
    '/privacy.html',
  );
  await expect(label).toContainText('18 години');
});

test('booking form consent links to the terms', async ({ page }) => {
  await page.goto('/');
  const label = page.locator('label[for="bf-consent"]');
  await expect(label.getByRole('link', { name: 'Общите условия' })).toHaveAttribute(
    'href',
    '/terms.html',
  );
});
