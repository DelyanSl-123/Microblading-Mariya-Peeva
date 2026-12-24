import AxeBuilder from '@axe-core/playwright';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import {
  ADMIN,
  DEMO_UPLOAD,
  SUPABASE_URL,
  dbError,
  demoContent,
  expect,
  expectNoHorizontalScroll,
  isMobile,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// Content the admin edits: photos, price list, "Коя съм аз", FAQ.
// Database rules are covered by supabase/tests/site_content.test.sql.

const routeContent = (page: Page, body: unknown) =>
  page.route(`${SUPABASE_URL}/rest/v1/rpc/site_content`, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

const rpc = (calls: SupabaseCall[], name: string) =>
  calls.filter((c) => c.path.startsWith(`/rest/v1/rpc/${name}`));

const faqSchema = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((s) => s.textContent ?? '')
      .find((t) => t.includes('"FAQPage"')),
  );

test.describe('home page shows the admin content', () => {
  test('the price structured data follows the latest saved prices', async ({ page }) => {
    const c = demoContent();
    c.prices[0]!.items[0]!.price = '269 €';
    await routeContent(page, c);
    await page.goto('/prices.html');
    await expect(page.locator('.pricelist__price').first()).toHaveText('269 €');
    const catalog = await page.evaluate(() =>
      [...document.querySelectorAll('script[type="application/ld+json"]')]
        .map((s) => JSON.parse(s.textContent ?? '{}'))
        .find((d) => d['@type'] === 'OfferCatalog'),
    );
    expect(catalog['@id']).toMatch(/\/prices\.html#catalog$/);
    const offers = catalog.itemListElement.flatMap(
      (g: { itemListElement: unknown[] }) => g.itemListElement,
    );
    expect(offers).toHaveLength(3);
    expect(offers[0]).toMatchObject({
      price: '269',
      itemOffered: { name: 'PhiBrows микроблейдинг' },
    });
    expect(offers[2].itemOffered.description).toBe(
      'Повдигнати мигли до 8 седмици. Без удължаване.',
    );
  });

  test('without an answer from Supabase the built content stays', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#results .ba-photo')).toHaveCount(9);
    await expect(page.locator('[data-carousel-count]').first()).toHaveText('1 / 9');
    await expect(page.locator('#faq .faq-item')).toHaveCount(6);
    expect(await faqSchema(page)).toContain('Боли ли процедурата?');
    await page.goto('/prices.html');
    await expect(page.locator('[data-panel] tbody')).toHaveCount(3);
  });

  test('the latest photos, prices, texts and questions replace the built ones', async ({
    page,
  }) => {
    const c = demoContent();
    c.about.intro = 'Първи абзац.\n\nВтори абзац <b>без HTML</b>.';
    c.faq.push({ question: 'Нов въпрос от админа?', answer: 'Нов отговор.' });
    await routeContent(page, c);
    await page.goto('/');

    const photos = page.locator('#results .ba-photo');
    await expect(photos).toHaveCount(3);
    await expect(page.locator('#results [data-carousel-count]')).toHaveText('1 / 3');
    await expect(photos.nth(2).locator('img')).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/site-photos/${DEMO_UPLOAD}-800.jpg`,
    );
    await expect(photos.nth(2).locator('img')).toHaveAttribute('alt', 'Качена снимка');

    const about = page.locator('#about');
    await expect(about.locator('.about__quote')).toHaveText(c.about.quote);
    await expect(about.locator('.about__text p')).toHaveCount(2);
    await expect(about.locator('.about__text')).toContainText('Втори абзац <b>без HTML</b>.');
    await expect(about.locator('.credentials li')).toHaveCount(1);

    await expect(page.locator('#faq .faq-item')).toHaveCount(3);
    await expect(page.locator('#faq .faq-item').first()).toHaveAttribute('open', '');
    await expect(page.getByText('Нов въпрос от админа?')).toBeVisible();
    const schema = await faqSchema(page);
    expect(schema).toContain('Нов въпрос от админа?');
    expect(schema).not.toContain('Как да се подготвя');

    // the carousel works with the new photos
    // (on desktop all three photos fit side by side, so there is nothing to scroll)
    if (isMobile(page)) {
      await page.locator('#results [data-carousel-next]').click();
      await expect(page.locator('#results [data-carousel-count]')).toHaveText(/2 \/ 3|3 \/ 3/);
    }
  });

  test('sections without content are hidden', async ({ page }) => {
    await routeContent(page, { ...demoContent(), photos: [], faq: [] });
    await page.goto('/');
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#faq')).toBeHidden();
    expect(await faqSchema(page)).toBeUndefined();
    await expect(page.locator('#about .credentials')).toBeVisible();
  });
});

test.describe('procedures and price pages show the admin lists', () => {
  test('procedures page: the procedure names, no prices or texts', async ({ page }) => {
    await routeContent(page, demoContent());
    await page.goto('/services.html#lashes');
    const lashes = page.locator('#panel-lashes');
    await expect(lashes).toBeVisible();
    await expect(lashes).toContainText('Ламиниране');
    // the texts are on the price page now
    await expect(lashes).not.toContainText('Повдигнати мигли');
    await expect(page.locator('#panel-brows')).toHaveText(/PhiBrows микроблейдинг/);
    // the cards show no prices (those are on prices.html)
    await expect(lashes).not.toContainText('€');
  });

  test('procedures page: each procedure is a card with its first photo', async ({ page }) => {
    const c = demoContent();
    c.procedures[0]!.photos = [
      'uploads/0123456789abcdef0123456789abcdef',
      'uploads/fedcba9876543210fedcba9876543210',
    ];
    await routeContent(page, c);
    await page.goto('/services.html');
    // no carousels: every procedure is a card with only its first photo on top
    await expect(page.locator('#panel-brows [data-ba-carousel]')).toHaveCount(0);
    // one photo, no blurred copy behind it
    await expect(page.locator('#panel-brows .procedure-card__img')).toHaveCount(1);
    await expect(page.locator('#panel-brows .procedure-card__backdrop')).toHaveCount(0);
    const card = page.locator('#panel-brows .procedure-card').first();
    const photo = card.locator('.procedure-card__img');
    await expect(photo).toHaveAttribute('src', /0123456789abcdef0123456789abcdef-800\.jpg$/);
    // the frame is half as tall as the 4:5 photo, and the photo fills it edge to edge
    await expect(photo).toHaveCSS('object-fit', 'cover');
    const img = await photo.boundingBox();
    const frame = await card.locator('.procedure-card__photo').boundingBox();
    expect(Math.abs(frame!.height - (frame!.width * 5) / 8)).toBeLessThanOrEqual(1);
    expect(Math.abs(img!.height - frame!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(img!.width - frame!.width)).toBeLessThanOrEqual(1);
    // name (no price), "Запиши час" to the booking form and "Виж детайли" to its own page
    await expect(card).not.toContainText(c.prices[0]!.items[0]!.price);
    await expect(card.getByRole('link', { name: /^Запиши час/ })).toHaveAttribute(
      'href',
      './#booking',
    );
    await expect(card.getByRole('link', { name: /^Виж детайли/ })).toHaveAttribute(
      'href',
      'mikrobleyding/',
    );
    // two cards side by side, also on phones
    const boxes = await page
      .locator('#panel-brows .procedure-card')
      .evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().top));
    expect(boxes[0]).toBe(boxes[1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    // photos are only on the information page, not with the prices
    await page.goto('/prices.html');
    await expect(page.locator('[data-ba-carousel]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });

  test('price page: the latest prices, each group under its tab, with the texts', async ({
    page,
  }) => {
    const c = demoContent();
    c.prices[1]!.items[0]!.price = '65 €';
    await routeContent(page, c);
    await page.goto('/prices.html#lashes');
    const lashes = page.locator('#panel-lashes');
    await expect(lashes).toBeVisible();
    await expect(lashes).toContainText('65 €');
    // the admin's text about the procedure, with its line break, under the name
    const desc = lashes.locator('.pricelist__desc');
    await expect(desc).toHaveCount(1);
    expect(await desc.innerHTML()).toBe('<p>Повдигнати мигли до 8 седмици.<br>Без удължаване.</p>');
    await expect(page.locator('#panel-brows')).toBeHidden();
    // a category without groups says so instead of showing an empty table
    await page.getByRole('tab', { name: 'Премахване на стар пигмент' }).click();
    await expect(page.locator('#panel-removal')).toHaveText(
      /Скоро ще добавим процедури в тази категория\./,
    );
    await expect(page.locator('#panel-removal table')).toHaveCount(0);
  });
});

test.describe('admin page: content', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('sections are switched from the hamburger menu and remembered in the URL', async ({
    page,
  }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    const toggle = page.getByRole('button', { name: /^Меню/ });
    const tabs = page.getByRole('navigation', { name: 'Раздели' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toContainText('Работни дни');
    await expect(tabs).toBeHidden();
    await expect(page.locator('#work-days')).toBeVisible();

    await toggle.click();
    await expect(tabs).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Работни дни' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(tabs.getByRole('link', { name: 'Работни дни' })).toBeFocused();
    await expect(tabs.getByText('Съдържание на сайта')).toBeVisible();
    await expect(tabs.getByRole('link')).toHaveCount(12);

    await tabs.getByRole('link', { name: 'Ценоразпис' }).click();
    await expect(page).toHaveURL(/#prices$/);
    await expect(tabs).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toContainText('Ценоразпис');
    await expect(page.locator('#prices')).toBeVisible();
    await expect(page.locator('#work-days')).toBeHidden();
    await expect(page.locator('[data-admin-tabs] a[aria-current="page"]')).toHaveText('Ценоразпис');

    await page.reload();
    await expect(page.locator('#prices')).toBeVisible();
    await expect(toggle).toContainText('Ценоразпис');
    await expect(page.getByRole('heading', { name: 'Ценоразпис', level: 2 })).toBeVisible();

    // Escape closes the menu and gives focus back to the button
    await toggle.click();
    await expect(tabs).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tabs).toBeHidden();
    await expect(toggle).toBeFocused();

    // a click outside the menu closes it without changing the section
    await toggle.click();
    await page.getByRole('heading', { level: 1 }).click();
    await expect(tabs).toBeHidden();
    await expect(page.locator('#prices')).toBeVisible();

    // price list and procedures are two separate pages of the menu
    await toggle.click();
    await tabs.getByRole('link', { name: 'Процедури' }).click();
    await expect(page).toHaveURL(/#procedures$/);
    await expect(page.locator('#procedures')).toBeVisible();
    await expect(page.locator('#prices')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Процедури', level: 2 })).toBeVisible();
  });

  test('the section menu fits small phones without page-wide scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#faq');
    const toggle = page.getByRole('button', { name: /^Меню/ });
    await expect(toggle).toContainText('Въпроси');
    await toggle.click();
    const tabs = page.getByRole('navigation', { name: 'Раздели' });
    // a long menu scrolls inside itself; the button stays on screen to close it
    await tabs.getByRole('link', { name: 'Защита' }).scrollIntoViewIfNeeded();
    await expect(tabs.getByRole('link', { name: 'Защита' })).toBeInViewport();
    await expect(toggle).toBeInViewport();
    for (const link of await tabs.getByRole('link').all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });

  test('price list: change, add and remove rows, then save it as a whole', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    await expect(form.getByRole('textbox', { name: 'Група 1', exact: true })).toHaveValue(
      'Перманентен грим',
    );
    await expect(form.locator('.save-bar__note')).toHaveText('Всичко е запазено.');

    await form.getByRole('textbox', { name: 'Цена', exact: true }).nth(1).fill('85 €');
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');
    await form.getByRole('button', { name: 'Добави ред' }).first().click();
    await expect(
      form.getByRole('textbox', { name: 'Процедура', exact: true }).nth(2),
    ).toBeFocused();

    // empty new row: nothing is sent, the fields say why
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(
      form.getByRole('textbox', { name: 'Процедура', exact: true }).nth(2),
    ).toBeFocused();
    await expect(form.locator('.field__error').filter({ hasText: 'Попълни полето.' })).toHaveCount(
      2,
    );
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(0);

    await form
      .getByRole('textbox', { name: 'Процедура', exact: true })
      .nth(2)
      .fill('Оформяне на вежди');
    await form.getByRole('textbox', { name: 'Цена', exact: true }).nth(2).fill('12 €');
    // the group's tab on the price page
    const category = form.getByRole('combobox', { name: 'Категория', exact: true });
    await expect(category).toHaveCount(2);
    await expect(category.first()).toHaveValue('brows');
    await expect(category.nth(1)).toHaveValue('lashes');
    await category.first().selectOption({ label: 'Премахване на стар пигмент' });
    await form.getByRole('button', { name: 'Изтрий: група 2' }).click();
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    await expect(form.locator('.save-bar__note')).toHaveText('Всичко е запазено.');
    expect(rpc(calls, 'admin_save_prices').at(-1)!.body).toEqual({
      p_groups: [
        {
          title: 'Перманентен грим',
          category: 'removal',
          items: [
            { name: 'PhiBrows микроблейдинг', price: '249 €', procedure: 'mikrobleyding' },
            { name: 'Ретуш', price: '85 €', procedure: 'retush' },
            { name: 'Оформяне на вежди', price: '12 €', procedure: '' },
          ],
        },
      ],
    });
    // a new price row needs no procedure: the procedures are not saved or changed
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(0);
  });

  test('price list: add, edit and remove the text under a procedure', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    const desc = form.getByRole('textbox', { name: 'Описание', exact: true });
    // only the lash procedure has a text yet; the others offer to add one
    await expect(desc).toHaveCount(1);
    await expect(desc).toHaveValue('Повдигнати мигли до 8 седмици.\nБез удължаване.');
    await expect(form.getByRole('button', { name: 'Добави описание' })).toHaveCount(2);

    // add a text to the first procedure (brows)
    await form.getByRole('button', { name: 'Добави описание' }).first().click();
    await expect(desc.first()).toBeFocused();
    await desc.first().fill('Естествен ефект косъм по косъм.');
    // too long: nothing is sent, the field says why
    await desc.nth(1).fill('х'.repeat(601));
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(desc.nth(1)).toBeFocused();
    await expect(
      form.locator('.field__error').filter({ hasText: 'Най-много 600 знака.' }),
    ).toHaveCount(1);
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(0);
    // edit it back, then remove it
    await desc.nth(1).fill('Ново описание');
    await form.getByRole('button', { name: 'Махни описанието' }).nth(1).click();
    await expect(desc).toHaveCount(1);
    await expect(form.getByRole('button', { name: 'Добави описание' }).nth(1)).toBeFocused();

    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: { name: string; description?: string }[];
    }[];
    expect(groups[0]!.items[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      price: '249 €',
      procedure: 'mikrobleyding',
      description: 'Естествен ефект косъм по косъм.',
    });
    expect(groups[0]!.items[1]).toEqual({
      name: 'Ретуш',
      price: '79 €',
      procedure: 'retush',
    });
    expect(groups[1]!.items[0]).toEqual({
      name: 'Ламиниране + боядисване',
      price: '59 €',
      procedure: 'laminirane-na-migli',
    });
  });

  test('procedure photos: upload, reorder and remove, then save with the procedures', async ({
    page,
  }) => {
    const A = 'uploads/0123456789abcdef0123456789abcdef';
    const B = 'uploads/fedcba9876543210fedcba9876543210';
    const c = demoContent();
    c.procedures[0]!.photos = [A, B];
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const row = form.locator('.edit-row').first();
    await expect(row.getByText('Снимки (2 от 12)')).toBeVisible();
    await expect(row.locator('.proc-photos__img')).toHaveCount(2);
    await expect(row.locator('.proc-photos__img').first()).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/site-photos/${A}-800.jpg`,
    );

    // reorder: the second photo goes first
    await row.getByRole('button', { name: 'Премести наляво: снимка 2' }).click();
    // the moved photo is now first, so focus goes to its enabled "right" arrow
    await expect(
      form.getByRole('button', { name: 'Премести надясно: снимка 1' }).first(),
    ).toBeFocused();

    // upload one more: two framed JPEGs go to Storage at once
    await form
      .locator('[data-procedure-photo-input="procedures.0.photos"]')
      .setInputFiles(resolve(__dirname, '../../frontend/public/icon-512.png'));
    await expect(form.locator('[data-photo-status="procedures.0.photos"]')).toHaveText(
      'Снимката е добавена. Запази процедурите, за да се покаже на сайта.',
    );
    await expect(row.getByText('Снимки (3 от 12)')).toBeVisible();
    const uploads = calls.filter(
      (x) => x.method === 'POST' && x.path.includes('/storage/v1/object/'),
    );
    expect(uploads.map((x) => x.path)).toEqual([
      expect.stringMatching(/^\/storage\/v1\/object\/site-photos\/uploads\/[0-9a-f]{32}-800\.jpg$/),
      expect.stringMatching(
        /^\/storage\/v1\/object\/site-photos\/uploads\/[0-9a-f]{32}-1600\.jpg$/,
      ),
    ]);
    const added = uploads[0]!.path.match(/uploads\/[0-9a-f]{32}/)![0];

    // a file that is not a photo is explained, nothing changes
    await form.locator('[data-procedure-photo-input="procedures.0.photos"]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not a photo'),
    });
    await expect(form.locator('[data-photo-status="procedures.0.photos"]')).toHaveText(
      '„notes.txt“ не е снимка.',
    );
    await expect(row.getByText('Снимки (3 от 12)')).toBeVisible();

    // remove the first one (B)
    await row.getByRole('button', { name: 'Махни снимка 1' }).click();
    await expect(row.getByText('Снимки (2 от 12)')).toBeVisible();
    expect(calls.filter((x) => x.method === 'DELETE')).toHaveLength(0);

    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const saved = rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as {
      photos?: string[];
    }[];
    expect(saved[0]!.photos).toEqual([A, added]);
    expect(saved[1]!.photos).toBeUndefined();
    // the removed photo keeps its files: "История на промените" can put it back
    await page.waitForTimeout(300);
    expect(calls.filter((x) => x.method === 'DELETE')).toHaveLength(0);
  });

  test('procedure photos: "Отмени промените" deletes the photos uploaded since', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    await form
      .locator('[data-procedure-photo-input="procedures.1.photos"]')
      .setInputFiles(resolve(__dirname, '../../frontend/public/icon-512.png'));
    await expect(form.locator('.edit-row').nth(1).getByText('Снимки (1 от 12)')).toBeVisible();
    await form.getByRole('button', { name: 'Отмени промените' }).click();
    await expect(form.locator('.proc-photos__img')).toHaveCount(0);
    await expect.poll(() => calls.filter((x) => x.method === 'DELETE').length).toBe(1);
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(0);
  });

  test('price list: an unexpected server error shows its code, the edits stay', async ({
    page,
  }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/admin_save_prices')
          ? dbError(400, 'DELETE requires a WHERE clause', '21000')
          : undefined,
    });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    await form.getByRole('textbox', { name: 'Цена', exact: true }).first().fill('259 €');
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText(
      'Сървърът върна грешка (21000: DELETE requires a WHERE clause)',
    );
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');
    // the field holds the amount; the € is locked next to it
    await expect(form.getByRole('textbox', { name: 'Цена', exact: true }).first()).toHaveValue(
      '259',
    );
  });

  test('price list: the currency cannot be deleted, only the amount is typed', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    const price = form.getByRole('textbox', { name: 'Цена', exact: true }).first();
    const currency = form.locator('.input-currency').first();
    await expect(price).toHaveValue('249');
    await expect(currency).toHaveText('€');
    await expect(currency).toBeVisible();
    await expect(price).toHaveAccessibleDescription(/€/);

    // Backspace on everything removes the amount, never the €
    await price.click();
    await price.press('End');
    for (let i = 0; i < 6; i++) await price.press('Backspace');
    await expect(price).toHaveValue('');
    await expect(currency).toHaveText('€');
    // an empty amount is still required
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(price).toBeFocused();
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(0);

    // a typed € is not doubled; a new row gets the € too
    await price.pressSequentially('269 €');
    await expect(price).toHaveValue('269');
    await form.getByRole('button', { name: 'Добави ред' }).first().click();
    await expect(form.locator('.input-currency')).toHaveCount(4);
    await expect(form.locator('.input-currency').nth(2)).toHaveText('€');
    await form.getByRole('textbox', { name: 'Процедура', exact: true }).nth(2).fill('Нова');
    await form.getByRole('textbox', { name: 'Цена', exact: true }).nth(2).fill('15');
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    const items = (
      rpc(calls, 'admin_save_prices').at(-1)!.body as {
        p_groups: { items: { price: string }[] }[];
      }
    ).p_groups[0]!.items.map((it) => it.price);
    expect(items).toEqual(['269 €', '79 €', '15 €']);
  });

  test('price list: "Отмени промените" brings back the saved list', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    await form.getByRole('textbox', { name: 'Група 2', exact: true }).fill('Мигли');
    await form.getByRole('button', { name: 'Отмени промените' }).click();
    await expect(form.getByRole('textbox', { name: 'Група 2', exact: true })).toHaveValue(
      'Процедури за мигли',
    );
    await expect(form.getByRole('button', { name: 'Отмени промените' })).toBeDisabled();
  });

  test('"Процедури": a procedure without a price – add, name, move to another tab, remove', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const procs = page.locator('form[data-content-editor="procedures"]');
    // one section per tab of the procedures page
    await expect(procs.getByRole('heading', { level: 3 })).toHaveText([
      'Вежди',
      'Мигли',
      'Премахване на стар пигмент',
    ]);
    // all three are linked from the price list, so their price is shown from there, not typed
    const pagePrices = procs.getByRole('textbox', { name: 'Цена (от „Ценоразпис“)' });
    await expect(pagePrices).toHaveCount(3);
    for (const [i, price] of ['249 €', '79 €', '59 €'].entries()) {
      await expect(pagePrices.nth(i)).toHaveValue(price);
      await expect(pagePrices.nth(i)).not.toBeEditable();
    }
    const names = procs.getByRole('textbox', { name: 'Име на процедурата' });
    await expect(names).toHaveCount(3);
    await expect(procs.getByText('Няма процедури в този раздел.')).toBeVisible();

    // a new procedure that is not in the price list, in "Мигли"
    const lashes = procs.getByRole('region', { name: 'Мигли' });
    await lashes.getByRole('button', { name: 'Добави процедура' }).click();
    await expect(names).toHaveCount(4);
    await expect(lashes.getByRole('textbox', { name: 'Име на процедурата' }).nth(1)).toBeFocused();
    // without a name nothing is sent
    await procs.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(procs.locator('[data-form-status]')).toHaveText('Поправи отбелязаните полета.');
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(0);
    await lashes.getByRole('textbox', { name: 'Име на процедурата' }).nth(1).fill('Lash lift');

    // "Ретуш" moves to the last tab, then the first procedure goes away
    await procs
      .getByRole('combobox', { name: 'Раздел' })
      .nth(1)
      .selectOption({ label: 'Премахване на стар пигмент' });
    const removal = procs.getByRole('region', { name: 'Премахване на стар пигмент' });
    await expect(removal.getByRole('textbox', { name: 'Име на процедурата' })).toHaveValue('Ретуш');
    await procs.getByRole('button', { name: 'Изтрий: PhiBrows микроблейдинг' }).click();
    await expect(procs.getByRole('region', { name: 'Вежди' })).toContainText(
      'Няма процедури в този раздел.',
    );
    // up and down move a procedure among those of its own tab
    await expect(lashes.getByRole('button', { name: 'Премести нагоре: Lash lift' })).toBeEnabled();
    await lashes.getByRole('button', { name: 'Премести нагоре: Lash lift' }).click();
    await expect(lashes.getByRole('textbox', { name: 'Име на процедурата' }).first()).toHaveValue(
      'Lash lift',
    );
    const axe = await new AxeBuilder({ page }).include('#procedures').analyze();
    expect(axe.violations).toEqual([]);

    await procs.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(procs.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    expect(rpc(calls, 'admin_save_procedures').at(-1)!.body).toEqual({
      p_items: [
        { name: 'Ретуш', category: 'removal', slug: 'retush', sectionOf: ['mikrobleyding'] },
        // a new procedure gets its permanent address with its first save
        { name: 'Lash lift', category: 'lashes', slug: 'lash-lift' },
        { name: 'Ламиниране + боядисване', category: 'lashes', slug: 'laminirane-na-migli' },
      ],
    });
    // the price list keeps "PhiBrows микроблейдинг" and has no "Lash lift": nothing was sent
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(0);
    await page.getByRole('button', { name: /^Меню/ }).click();
    await page
      .getByRole('navigation', { name: 'Раздели' })
      .getByRole('link', { name: 'Ценоразпис' })
      .click();
    const prices = page.locator('form[data-content-editor="prices"]');
    await expect(prices.locator('.save-bar__note')).toHaveText('Всичко е запазено.');
    await expect(
      prices.getByRole('textbox', { name: 'Процедура', exact: true }).first(),
    ).toHaveValue('PhiBrows микроблейдинг');
    // the price list has no photos or page texts
    await expect(prices.locator('.edit-row__page, .proc-photos')).toHaveCount(0);
  });

  test('a procedure without a price and a price without a procedure, on the site', async ({
    page,
  }) => {
    const c = demoContent();
    c.procedures.push({ name: 'Lash lift', category: 'lashes' });
    (c.prices[0]!.items as { name: string; price: string }[]).push({
      name: 'Само цена',
      price: '10 €',
    });
    await routeContent(page, c);
    await page.goto('/services.html#lashes');
    await expect(page.locator('#panel-lashes .procedure-card__name')).toHaveText([
      'Ламиниране + боядисване',
      'Lash lift',
    ]);
    await expect(page.locator('main')).not.toContainText('Само цена');
    await page
      .locator('#panel-lashes')
      .getByRole('link', { name: 'Lash lift', exact: true })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lash lift');
    await page.goto('/prices.html#brows');
    await expect(page.locator('#panel-brows')).toContainText('Само цена');
    await page.goto('/prices.html#lashes');
    await expect(page.locator('#panel-lashes')).not.toContainText('Lash lift');
  });

  test('"Коя съм аз": edit the texts and the points', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#about');
    const form = page.locator('form[data-content-editor="about"]');
    await form
      .getByRole('textbox', { name: 'Текст за мен', exact: true })
      .fill('Сертифициран PhiBrows артист.\n\nОпит от 2022 г.');
    await form.getByRole('button', { name: 'Добави точка' }).click();
    await form.getByRole('textbox', { name: 'Точка 2', exact: true }).fill('Стерилни инструменти');
    await form.getByRole('button', { name: 'Премести нагоре: точка 2' }).click();
    await expect(form.getByRole('textbox', { name: 'Точка 1', exact: true })).toHaveValue(
      'Стерилни инструменти',
    );
    await form.getByRole('button', { name: 'Запази' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Секцията „Коя съм аз“ е запазена.',
    );
    expect(rpc(calls, 'admin_save_about').at(-1)!.body).toEqual({
      p_about: {
        quote: '„Естествената красота е най-хубава.“',
        intro: 'Сертифициран PhiBrows артист.\n\nОпит от 2022 г.',
        points: [
          { title: 'Стерилни инструменти', text: '' },
          { title: 'Индивидуален подход', text: 'Форма и нюанс според чертите ти' },
        ],
      },
    });
  });

  test('FAQ: add, reorder and delete questions', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#faq');
    const form = page.locator('form[data-content-editor="faq"]');
    await form.getByRole('button', { name: 'Добави въпрос' }).click();
    await expect(form.getByRole('textbox', { name: 'Въпрос 3', exact: true })).toBeFocused();
    await form
      .getByRole('textbox', { name: 'Въпрос 3', exact: true })
      .fill('Мога ли да спортувам след процедурата?');
    await form.getByRole('textbox', { name: 'Отговор', exact: true }).nth(2).fill('След 7 дни.');
    await form
      .getByRole('button', {
        name: 'Премести нагоре: въпрос 3',
      })
      .click();
    await form.getByRole('button', { name: 'Изтрий: въпрос 1' }).click();
    await form.getByRole('button', { name: 'Запази въпросите' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText('Въпросите са запазени.');
    expect(rpc(calls, 'admin_save_faq').at(-1)!.body).toEqual({
      p_items: [
        { question: 'Мога ли да спортувам след процедурата?', answer: 'След 7 дни.' },
        { question: 'Колко трае ефектът?', answer: 'Между 12 и 24 месеца.' },
      ],
    });
  });

  test('FAQ: a refused save keeps the changes and explains why', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/rest/v1/rpc/admin_save_faq')
          ? dbError(400, 'text_too_long', '22023')
          : undefined,
    });
    await page.goto('/account.html#faq');
    const form = page.locator('form[data-content-editor="faq"]');
    await form.getByRole('textbox', { name: 'Въпрос 1', exact: true }).fill('Боли ли много?');
    await form.getByRole('button', { name: 'Запази въпросите' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Някой от текстовете е твърде дълъг.',
    );
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');
    await expect(form.getByRole('textbox', { name: 'Въпрос 1', exact: true })).toHaveValue(
      'Боли ли много?',
    );
  });

  test('photos: upload, describe, reorder and delete', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#photos');
    const panel = page.locator('[data-admin-photos]');
    await expect(panel.locator('.photo-row')).toHaveCount(3);

    // upload: two framed JPEGs go to Storage, then the photo is added at the end
    await panel
      .locator('[data-photo-input]')
      .setInputFiles(resolve(__dirname, '../../frontend/public/icon-512.png'));
    await expect(panel.locator('[data-form-status]')).toHaveText(
      'Снимката е добавена най-отзад. Напиши кратко описание.',
    );
    await expect(panel.locator('.photo-row')).toHaveCount(4);
    await expect(
      panel.getByRole('textbox', { name: 'Описание на снимка 4', exact: true }),
    ).toBeFocused();
    const uploads = calls.filter(
      (c) => c.method === 'POST' && c.path.includes('/storage/v1/object/'),
    );
    expect(uploads.map((c) => c.path)).toEqual([
      expect.stringMatching(/^\/storage\/v1\/object\/site-photos\/uploads\/[0-9a-f]{32}-800\.jpg$/),
      expect.stringMatching(
        /^\/storage\/v1\/object\/site-photos\/uploads\/[0-9a-f]{32}-1600\.jpg$/,
      ),
    ]);
    const added = rpc(calls, 'admin_add_photo').at(-1)!.body!;
    expect(uploads[0]!.path).toContain(`${added.p_path as string}-800.jpg`);

    // describe
    const alt = panel.getByRole('textbox', { name: 'Описание на снимка 4', exact: true });
    await alt.fill('Вежди след PhiBrows, клиентка 10');
    await panel
      .locator('.photo-row')
      .nth(3)
      .getByRole('button', { name: 'Запази описанието' })
      .click();
    await expect(panel.locator('[data-form-status]')).toHaveText('Описанието е запазено.');
    expect(rpc(calls, 'admin_update_photo').at(-1)!.body).toEqual({
      p_id: 101,
      p_alt: 'Вежди след PhiBrows, клиентка 10',
    });

    // reorder
    await panel.getByRole('button', { name: 'Премести снимка 2 напред' }).click();
    await expect(panel.locator('[data-form-status]')).toHaveText('Редът на снимките е запазен.');
    expect(rpc(calls, 'admin_order_photos').at(-1)!.body).toEqual({ p_ids: [2, 1, 3, 101] });

    // delete an upload: asks once more, then removes the row but keeps its files (history)
    const del = panel.locator('.photo-row').nth(2).getByRole('button', { name: 'Изтрий' });
    await del.click();
    await expect(
      panel.locator('.photo-row').nth(2).getByRole('button', { name: 'Наистина ли?' }),
    ).toBeVisible();
    expect(rpc(calls, 'admin_delete_photo')).toHaveLength(0);
    await panel.locator('.photo-row').nth(2).getByRole('button', { name: 'Наистина ли?' }).click();
    await expect(panel.locator('[data-form-status]')).toHaveText('Снимката е изтрита.');
    await expect(panel.locator('.photo-row')).toHaveCount(3);
    expect(rpc(calls, 'admin_delete_photo').at(-1)!.body).toEqual({ p_id: 3 });
    expect(calls.filter((c) => c.method === 'DELETE' && c.path.includes('/storage/'))).toEqual([]);
  });

  test('photos: a file that is not a photo is refused', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#photos');
    const panel = page.locator('[data-admin-photos]');
    await expect(panel.locator('.photo-row')).toHaveCount(3);
    await panel.locator('[data-photo-input]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not a photo'),
    });
    await expect(panel.locator('[data-form-status]')).toHaveText('„notes.txt“ не е снимка.');
    expect(rpc(calls, 'admin_add_photo')).toHaveLength(0);
    await expect(panel.locator('.photo-row')).toHaveCount(3);
  });

  test('photos: an empty description is not saved', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#photos');
    const alt = page.getByRole('textbox', { name: 'Описание на снимка 1', exact: true });
    await alt.fill(' ');
    await alt.press('Enter');
    await expect(page.locator('.photo-row').first().locator('.field__error')).toHaveText(
      'Напиши кратко описание (поне 3 знака).',
    );
    await expect(alt).toHaveAttribute('aria-invalid', '');
    expect(rpc(calls, 'admin_update_photo')).toHaveLength(0);
  });

  for (const theme of ['light', 'dark'] as const)
    test(`every section fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({
      page,
    }) => {
      await mockSupabase(page, { user: ADMIN });
      await page.emulateMedia({ colorScheme: theme });
      for (const id of ['home', 'photos', 'reviews', 'prices', 'about', 'faq']) {
        await page.goto(`/account.html#${id}`);
        await expect(page.locator(`#${id}`)).toBeVisible();
        await expect(
          page.locator(`#${id} .photo-row, #${id} .edit-row, #${id} .sort-item`).first(),
        ).toBeVisible();
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(
          results.violations.map((v) => `${id}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`),
        ).toEqual([]);
        await expectNoHorizontalScroll(page);
      }
    });
});
