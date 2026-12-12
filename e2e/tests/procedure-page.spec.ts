import AxeBuilder from '@axe-core/playwright';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import {
  ADMIN,
  SUPABASE_URL,
  demoContent,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// The own page of every procedure (procedure.html?p=…) and how the admin fills it in "Цени".

const A = 'uploads/0123456789abcdef0123456789abcdef';
const B = 'uploads/fedcba9876543210fedcba9876543210';

type Item = { details?: string; cover?: string; photos?: string[] };
function content() {
  const c = demoContent();
  Object.assign(c.prices[0]!.items[0] as Item, {
    details: 'Косъм по косъм.\nДо 18 месеца.\n\nВтори абзац.',
    cover: A,
    photos: [A, B],
  });
  return c;
}

const routeContent = (page: Page, body: unknown) =>
  mockSupabase(page, {
    handler: ({ path }) =>
      path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body } : undefined,
  });

const rpc = (calls: SupabaseCall[], name: string) =>
  calls.filter((c) => c.path.startsWith(`/rest/v1/rpc/${name}`));

test.describe('page of a procedure', () => {
  test('a procedure on the procedures page opens its own page', async ({ page }) => {
    await routeContent(page, content());
    await page.goto('/services.html#brows');
    const card = page.locator('#panel-brows .procedure-card', {
      hasText: 'PhiBrows микроблейдинг',
    });
    const link = card.getByRole('link', { name: 'Виж детайли – PhiBrows микроблейдинг' });
    await expect(link).toHaveAttribute('href', 'procedure.html?p=phibrows-mikrobleyding');
    // only its first photo, on top of the card; no photo carousels on this page
    await expect(card.locator('.procedure-card__img')).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/site-photos/${A}-800.jpg`,
    );
    await expect(page.locator('#panel-brows .procedure-card__img')).toHaveCount(1);
    await expect(page.locator('[data-ba-carousel]')).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(/\/procedure\.html\?p=phibrows-mikrobleyding$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('PhiBrows микроблейдинг');
    await expect(page).toHaveTitle('PhiBrows микроблейдинг | Mariya Peeva PMU Studio');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'Косъм по косъм. До 18 месеца. Втори абзац.',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /\/procedure\.html\?p=phibrows-mikrobleyding$/,
    );
    // no price on the procedure's page (prices.html has them)
    await expect(page.locator('main')).not.toContainText('249 €');
    expect(await page.locator('.procedure__text').innerHTML()).toBe(
      '<p>Косъм по косъм.<br>До 18 месеца.</p><p>Втори абзац.</p>',
    );
    // the photos in a carousel at the very top: the main photo first, not shown twice
    const carousel = page.locator('.procedure__gallery [data-ba-carousel]');
    // the photos are swiped or scrolled: no arrows and no "1 / 2" counter
    await expect(carousel.locator('button')).toHaveCount(0);
    const track = carousel.locator('.ba-carousel__track');
    await expect(track).toHaveCSS('overflow-x', 'auto');
    await expect(carousel.locator('[data-carousel-count]')).toHaveCount(0);
    await expect(carousel.locator('img')).toHaveCount(2);
    await expect(carousel.locator('img').first()).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/site-photos/${A}-800.jpg`,
    );
    await expect(carousel.locator('img').first()).toHaveAttribute(
      'alt',
      'PhiBrows микроблейдинг – главна снимка',
    );
    const top = async (sel: string) => (await page.locator(sel).boundingBox())!.y;
    expect(await top('.procedure__gallery')).toBeLessThan(await top('.procedure__crumbs'));
    expect(await top('.procedure__crumbs')).toBeLessThan(await top('h1'));
    // the way back
    await page
      .getByRole('navigation', { name: 'Път до страницата' })
      .getByRole('link', { name: 'Вежди' })
      .click();
    await expect(page).toHaveURL(/\/services\.html#brows$/);
  });

  test('without the server the page shows the price list of the build', async ({ page }) => {
    await page.route(`${SUPABASE_URL}/**`, (r) => r.abort());
    await page.goto('/procedure.html?p=retush-do-8-sedmitsi-sled-protsedura');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Ретуш (до 8 седмици след процедура)',
    );
    await expect(page.locator('[data-ba-carousel]')).toHaveCount(0);
  });

  test('an unknown address says so and is not indexed', async ({ page }) => {
    await routeContent(page, content());
    await page.goto('/procedure.html?p=nyama-takava');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Процедурата не е намерена');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await page.getByRole('link', { name: 'Всички процедури' }).click();
    await expect(page).toHaveURL(/\/services\.html$/);
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await routeContent(page, content());
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/procedure.html?p=phibrows-mikrobleyding');
      await expect(page.locator('.procedure__gallery img').first()).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target)}`)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});

test.describe('admin: the page of a procedure', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('main photo and text are saved with the price list', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const block = form.locator('.edit-row__page').first();
    await expect(
      form.getByRole('group', { name: 'Страница на процедурата' }).first(),
    ).toBeVisible();
    await expect(block.getByRole('link', { name: /Отвори страницата/ })).toHaveAttribute(
      'href',
      '/procedure.html?p=phibrows-mikrobleyding',
    );

    await block
      .locator('[data-procedure-cover-input="groups.0.items.0.cover"]')
      .setInputFiles(resolve(__dirname, '../../frontend/public/icon-512.png'));
    await expect(form.locator('[data-photo-status="groups.0.items.0.cover"]')).toHaveText(
      'Главната снимка е добавена. Запази процедурите, за да се покаже на сайта.',
    );
    const block2 = form.locator('.edit-row__page').first();
    await expect(
      block2.getByRole('img', { name: 'Главна снимка: PhiBrows микроблейдинг' }),
    ).toBeVisible();
    await expect(block2.getByRole('button', { name: 'Смени главната снимка' })).toBeFocused();
    const uploaded = calls
      .filter((x) => x.method === 'POST' && x.path.includes('/storage/v1/object/'))[0]!
      .path.match(/uploads\/[0-9a-f]{32}/)![0];

    await block2
      .getByRole('textbox', { name: 'Текст на страницата' })
      .fill('Първи ред\n\nВтори абзац');
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: Item[];
    }[];
    expect(groups[0]!.items[0]).toMatchObject({
      cover: uploaded,
      details: 'Първи ред\n\nВтори абзац',
    });
    expect(groups[0]!.items[1]!.cover).toBeUndefined();

    // take the main photo out: deleted from Storage only after the next save
    await form
      .locator('.edit-row__page')
      .first()
      .getByRole('button', { name: 'Махни главната снимка' })
      .click();
    await expect(
      form.locator('.edit-row__page').first().getByRole('button', { name: 'Добави главна снимка' }),
    ).toBeFocused();
    expect(calls.filter((x) => x.method === 'DELETE')).toHaveLength(0);
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect
      .poll(() => calls.filter((x) => x.method === 'DELETE').map((x) => JSON.stringify(x.body)))
      .toEqual([JSON.stringify({ prefixes: [`${uploaded}-800.jpg`, `${uploaded}-1600.jpg`] })]);
  });

  test('"Махни описанието" keeps the photos and the page of the procedure', async ({ page }) => {
    const c = content();
    (c.prices[0]!.items[0] as Item & { description?: string }).description = 'Кратко';
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    await form.getByRole('button', { name: 'Махни описанието' }).first().click();
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: (Item & { description?: string })[];
    }[];
    expect(groups[0]!.items[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      price: '249 €',
      details: 'Косъм по косъм.\nДо 18 месеца.\n\nВтори абзац.',
      cover: A,
      photos: [A, B],
    });
  });
});
