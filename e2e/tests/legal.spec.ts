import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

const LEGAL_PAGES = [
  { path: '/terms.html', h1: 'Общи условия', nav: 'Общи условия' },
  { path: '/privacy.html', h1: 'Политика за поверителност', nav: 'Поверителност' },
  { path: '/cookies.html', h1: 'Политика за бисквитки', nav: 'Бисквитки' },
  {
    path: '/procedures.html',
    h1: 'Подготовка и грижа след перманентен грим',
    nav: 'Процедури и съгласие',
    // The search title names what people look for; the h1 stays the page's own heading.
    title: 'Противопоказания, подготовка и грижа след перманентен грим',
  },
] as const;

for (const p of LEGAL_PAGES) {
  test.describe(p.path, () => {
    test('has its own title, canonical, one h1 and marks itself in the legal menu', async ({
      page,
    }) => {
      await page.goto(p.path);
      const title = 'title' in p ? p.title : p.h1;
      await expect(page).toHaveTitle(`${title} | Mariya Peeva PMU Studio`);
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
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        'content',
        /^index, follow/,
      );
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

test('terms say how to book, with no accounts', async ({ page }) => {
  await page.goto('/terms.html');
  const main = page.locator('main');
  await expect(main).toContainText('Заявката от сайта не е потвърден час');
  await expect(main.getByRole('link', { name: '+359 894 434 053' }).first()).toHaveAttribute(
    'href',
    'tel:+359894434053',
  );
  await expect(main).not.toContainText(/онлайн заявк|активни заявки|създаваш профил/i);
  // Vouchers and online payments were dropped: the terms must not promise them.
  await expect(main).not.toContainText(/ваучер/i);
  await expect(main).toContainText('На сайта не се извършват плащания');
});

test('privacy policy describes the booking form and Google, not accounts', async ({ page }) => {
  await page.goto('/privacy.html');
  const main = page.locator('main');
  await expect(main).toContainText('На сайта няма регистрация');
  await expect(main).toContainText('При запазване на час от сайта: име и фамилия, телефон, имейл');
  await expect(main).toContainText('30 дни след датата на часа');
  await expect(main).toContainText('Google календар');
  await expect(main).not.toContainText(/Предпочитания в профила|Resend/);
});

test('cookie policy lists every key the site stores in the browser', async ({ page }) => {
  await page.goto('/cookies.html');
  await expect(page.locator('main')).not.toContainText('mp-booking-draft');
  for (const key of ['mp-auth', 'theme']) {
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
