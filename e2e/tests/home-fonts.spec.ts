import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  SUPABASE_URL,
  demoContent,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  test,
} from './fixtures';

// Fonts of the home page chosen in the admin (Delyan, 2026-12-22).
// Database rules are covered by supabase/tests/home_fonts.test.sql.

const FONTS = {
  slogan: { font: 'playfair', size: 'huge' },
  titles: { font: 'marck', size: 'big' },
  accents: { font: 'philosopher', size: 'normal' },
  text: { font: 'montserrat', size: 'big' },
};

const routeFonts = (page: Page, fonts: unknown) =>
  page.route(`${SUPABASE_URL}/rest/v1/rpc/site_content`, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ ...demoContent(), fonts }),
    }),
  );

const family = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => getComputedStyle(e).fontFamily);

test.describe('home page', () => {
  test('keeps the site fonts until others are chosen', async ({ page }) => {
    await page.goto('/');
    expect(await family(page, '.hero__title')).toContain('Ysabeau Office');
    expect(await family(page, '#results-title')).toContain('Ysabeau Office');
    expect(await family(page, '.faq-item summary')).toContain('Bona Nova');
    expect(await family(page, '.faq-item__answer')).toContain('Ysabeau Office');
  });

  test('shows the chosen fonts, the slogan still fits, header and footer stay', async ({
    page,
  }) => {
    await routeFonts(page, FONTS);
    await page.goto('/');
    await expect(page.locator('#main')).toHaveAttribute('data-font-slogan', 'playfair');
    expect(await family(page, '.hero__title')).toContain('Playfair Display');
    expect(await family(page, '#results-title')).toContain('Marck Script');
    expect(await family(page, '.faq-item summary')).toContain('Philosopher');
    expect(await family(page, '.faq-item__answer')).toContain('Montserrat');
    expect(await family(page, 'main .btn')).toContain('Montserrat');
    expect(await family(page, '.site-header .btn')).toContain('Ysabeau Office');
    expect(await family(page, '.logo__name')).toContain('Bona Nova');
    // the files are really there (Bulgarian letters included), not a fallback font
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
    );
    expect(loaded.join()).toContain('Playfair Display Variable');

    const fits = () =>
      page.locator('.hero__title').evaluate((h1) => {
        const box = h1.getBoundingClientRect();
        return [...h1.querySelectorAll('.hero__line')].every((l) => {
          const r = document.createRange();
          r.selectNodeContents(l);
          return r.getBoundingClientRect().right <= box.right + 1;
        });
      });
    await expect.poll(fits).toBe(true);
    await expectNoHorizontalScroll(page);
  });

  test('the slogan has the same size on every visit, and a smaller step makes it smaller', async ({
    page,
  }) => {
    const size = async () => {
      await page.evaluate(() => document.fonts.ready);
      // a font that arrives late is measured again
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))),
      );
      return page.locator('.hero__title').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    };
    await page.emulateMedia({ reducedMotion: 'reduce' }); // the harder case, see .hero__title
    await page.goto('/');
    const first = await size();
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    expect(await size()).toBe(first);
    await page.reload();
    expect(await size()).toBe(first);

    await routeFonts(page, { slogan: { font: 'ysabeau', size: 'small' } });
    await page.goto('/');
    await expect(page.locator('#main')).toHaveAttribute('data-size-slogan', 'small');
    expect(await size()).toBeLessThan(first);
  });

  test('the widest font in the largest size fits a 320 px phone', async ({ page }) => {
    const widest = { font: 'montserrat', size: 'huge' };
    await routeFonts(page, { slogan: widest, titles: widest, accents: widest, text: widest });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    await expect(page.locator('#main')).toHaveAttribute('data-font-text', 'montserrat');
    await page.evaluate(() => document.fonts.ready);
    await expectNoHorizontalScroll(page);
  });

  test('an unknown font is ignored', async ({ page }) => {
    await routeFonts(page, { slogan: { font: 'comic', size: 'big' }, titles: 'x' });
    await page.goto('/');
    await expect(page.locator('#main')).toHaveAttribute('data-size-slogan', 'big');
    expect(await family(page, '.hero__title')).toContain('Ysabeau Office');
  });
});

test.describe('admin page: fonts', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('choosing shows a preview; saving sends all parts; undo works', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#home');
    const form = page.locator('form[data-content-editor="fonts"]');
    const slogan = form.getByRole('group', { name: 'Слоган' });
    const font = slogan.getByLabel('Шрифт');
    await expect(font).toHaveValue('ysabeau');
    const preview = form.locator('[data-preview-for="slogan"] .font-preview__text');
    await expect(preview).toContainText('Не за да бъдеш различна,');

    await font.selectOption('lora');
    await expect(preview).toHaveCSS('font-family', /Lora/);
    const before = await preview.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    await slogan.getByLabel('Размер').selectOption('huge');
    const after = await preview.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(after).toBeCloseTo(before * 1.25, 1);
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');

    await form.getByRole('button', { name: 'Отмени промените' }).click();
    await expect(font).toHaveValue('ysabeau');
    await font.selectOption('lora');
    // no handwritten font for the long texts
    const text = form.getByRole('group', { name: 'Текст и бутони' }).getByLabel('Шрифт');
    await expect(text.locator('option[value="marck"]')).toHaveCount(0);

    await form.getByRole('button', { name: 'Запази шрифтовете' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Шрифтовете са запазени. Началната страница вече ги показва.',
    );
    const saved = calls.filter((c) => c.path.startsWith('/rest/v1/rpc/admin_save_fonts'));
    expect(saved.at(-1)!.body).toEqual({
      p_fonts: {
        slogan: { font: 'lora', size: 'normal' },
        titles: { font: 'ysabeau', size: 'normal' },
        accents: { font: 'bona', size: 'normal' },
        text: { font: 'ysabeau', size: 'normal' },
      },
    });
    await expectNoHorizontalScroll(page);
  });

  test('has no accessibility problems', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#home');
    await expect(page.locator('.font-part')).toHaveCount(4);
    const { violations } = await new AxeBuilder({ page })
      .include('form[data-content-editor="fonts"]')
      .analyze();
    expect(violations).toEqual([]);
  });
});
