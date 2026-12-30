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

// The own page of every procedure (/<slug>/, built; procedure.html?p=… until the next build) and how the admin fills it in "Процедури".

const A = 'uploads/0123456789abcdef0123456789abcdef';
const B = 'uploads/fedcba9876543210fedcba9876543210';

type Block = { title?: string; text: string; collapse?: boolean; accent?: boolean };
type Item = {
  pageTitle?: string;
  price?: string;
  duration?: string;
  lasting?: string;
  details?: string;
  cover?: string;
  photos?: string[];
  blocks?: Block[];
};
// example values, only for the tests
const facts = {
  pageTitle: 'Микроблейдинг на вежди по метода PhiBrows',
  price: '249 €',
  duration: '2 часа и 30 минути',
  lasting: '12–18 месеца',
};
function content() {
  const c = demoContent();
  Object.assign(c.procedures[0]!, {
    details: 'Косъм по косъм.\nДо 18 месеца.\n\nВтори абзац.',
    cover: A,
    photos: [A, B],
    blocks: [
      { title: 'Как да се подготвя?', text: 'Без кафе в деня на процедурата.' },
      { title: 'Колко трае?', text: 'Около 2 часа.\n\nРетушът е след 6 седмици.', collapse: true },
      { title: 'Важно', text: 'Не се препоръчва при бременност.', collapse: true, accent: true },
      { text: 'Безплатна консултация по снимка.', accent: true },
    ],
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
    await expect(link).toHaveAttribute('href', 'mikrobleyding/');
    // only its first photo, on top of the card; no photo carousels on this page
    await expect(card.locator('.procedure-card__img')).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/site-photos/${A}-800.jpg`,
    );
    await expect(page.locator('#panel-brows .procedure-card__img')).toHaveCount(1);
    await expect(page.locator('[data-ba-carousel]')).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(/\/mikrobleyding\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Микроблейдинг на вежди в София',
    );
    // the browser changes neither the title, the H1 nor the address of the built page
    await expect(page.locator('.procedure__text').first()).toContainText('Косъм по косъм.');
    await expect(page).toHaveTitle(
      'Микроблейдинг на вежди в София – цена и резултати | Mariya Peeva PMU Studio',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /\/mikrobleyding\/$/,
    );
    // the price comes from the price list, next to "Запиши час"
    const box = page.locator('.procedure__facts');
    await expect(box.locator('dd')).toHaveText(['249 €']);
    await expect(box.getByRole('link', { name: 'Запиши час' })).toBeVisible();
    // the touch-up is a card at the end of this page, with its own price
    await expect(page.locator('.related #retush')).toContainText('79 €');
    expect(await page.locator('.procedure__text').innerHTML()).toBe(
      '<p>Косъм по косъм.<br>До 18 месеца.</p><p>Втори абзац.</p>',
    );
    // the photos in a carousel at the very top; the main photo is only for the card (17 Dec)
    const carousel = page.locator('.procedure__gallery [data-ba-carousel]');
    // the photos are swiped or scrolled: no arrows and no "1 / 2" counter
    await expect(carousel.locator('button')).toHaveCount(0);
    const track = carousel.locator('.ba-carousel__track');
    await expect(track).toHaveCSS('overflow-x', 'auto');
    await expect(carousel.locator('[data-carousel-count]')).toHaveCount(0);
    await expect(carousel.locator('img')).toHaveCount(1);
    await expect(carousel.locator('img').first()).toHaveAttribute(
      'src',
      `${SUPABASE_URL}/storage/v1/object/public/site-photos/${B}-800.jpg`,
    );
    await expect(carousel.locator('img').first()).toHaveAttribute(
      'alt',
      'PhiBrows микроблейдинг преди и след – 1',
    );
    await expect(page.locator(`img[src*="${A}"]`)).toHaveCount(0);
    // every slide is the same full-width square: the middle of the photo, no blurred bands
    const slideLink = carousel.locator('.ba-photo__link').first();
    const slide = (await slideLink.boundingBox())!;
    expect(slide.height).toBeCloseTo(slide.width, 0);
    const photo = (await carousel.locator('img').first().boundingBox())!;
    expect(photo.width).toBeCloseTo(slide.width, 0);
    expect(photo.height).toBeCloseTo(slide.height, 0);
    await expect(carousel.locator('img').first()).toHaveCSS('object-fit', 'cover');
    for (const pseudo of ['::before', '::after'])
      expect(await slideLink.evaluate((el, p) => getComputedStyle(el, p).content, pseudo)).toBe(
        'none',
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

  test('one box with price, duration and how long it lasts', async ({ page }) => {
    const c = content();
    Object.assign(c.procedures[0]!, facts);
    await routeContent(page, c);
    await page.goto('/services.html#brows');
    // outside: the name
    await expect(page.locator('#panel-brows .procedure-card__name').first()).toHaveText(
      'PhiBrows микроблейдинг',
    );
    await expect(page.locator('main')).not.toContainText(facts.pageTitle);
    await page.getByRole('link', { name: 'Виж детайли – PhiBrows микроблейдинг' }).click();
    // inside: the title of the build; a new one comes with the next build, minutes later
    await expect(page).toHaveURL(/\/mikrobleyding\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Микроблейдинг на вежди в София',
    );

    const box = page.locator('.procedure__facts');
    await expect(box.locator('dt')).toHaveText(['Цена', 'Времетраене', 'Трайност']);
    await expect(box.locator('dd')).toHaveText([facts.price, facts.duration, facts.lasting]);
    await expect(box.locator('svg')).toHaveCount(3);
    // the three side by side, the button under them, everything under the title
    const boxes = await Promise.all(
      (await box.locator('.procedure__fact').all()).map(async (f) => (await f.boundingBox())!),
    );
    expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(1);
    expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
    expect(boxes[1]!.x).toBeLessThan(boxes[2]!.x);
    const book = page.locator('main').getByRole('link', { name: 'Запиши час' });
    await expect(book).toHaveCount(1);
    expect((await book.boundingBox())!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height);
    await expectNoHorizontalScroll(page);
    await book.click();
    await expect(page).toHaveURL(/\/#booking$/);
  });

  test('the box fits a 320px phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const c = content();
    Object.assign(c.procedures[0]!, facts, { duration: '2 часа и 30 минути' });
    c.prices[0]!.items[0]!.price = '89–139 €';
    await routeContent(page, c);
    await page.goto('/mikrobleyding/');
    await expect(page.locator('.procedure__fact')).toHaveCount(3);
    for (const el of await page.locator('.procedure__facts :is(dt, dd)').all())
      expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expectNoHorizontalScroll(page);
  });

  test('text blocks: plain, FAQ-like open/close and on the plum background', async ({ page }) => {
    await routeContent(page, content());
    await page.goto('/mikrobleyding/');
    const blocks = page.locator('.procedure__blocks > *');
    await expect(blocks).toHaveCount(4);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Как да се подготвя?' }),
    ).toBeVisible();
    // collapsible: closed at first, like the FAQ; a click opens and closes it
    const item = page.locator('details.procedure-block', { hasText: 'Колко трае?' });
    const answer = item.getByText('Ретушът е след 6 седмици.');
    await expect(answer).toBeHidden();
    await item.locator('summary').click();
    await expect(answer).toBeVisible();
    await item.locator('summary').click();
    await expect(answer).toBeHidden();
    // looks like an FAQ item of the home page
    await expect(item).toHaveClass(/faq-item/);
    // plum like the booking calendar: rgb(124, 49, 101) = #7c3165 in the light theme
    for (const n of [2, 3])
      await expect(blocks.nth(n)).toHaveCSS('background-color', 'rgb(124, 49, 101)');
    await expect(blocks.nth(0)).not.toHaveCSS('background-color', 'rgb(124, 49, 101)');
    await expect(blocks.nth(3)).toHaveText('Безплатна консултация по снимка.');
  });

  test('without the server the page shows the procedures of the build', async ({ page }) => {
    await page.route(`${SUPABASE_URL}/**`, (r) => r.abort());
    await page.goto('/mikrobleyding/#retush');
    await expect(
      page.getByRole('heading', { level: 3, name: 'Ретуш (до 8 седмици след процедура)' }),
    ).toBeInViewport();
    await expect(page.locator('[data-ba-carousel]')).toHaveCount(0);
  });

  test('the built page has the procedure in the HTML, also without JavaScript', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const res = await page.goto('/mikrobleyding/');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Микроблейдинг на вежди в София',
    );
    await expect(page).toHaveTitle(
      'Микроблейдинг на вежди в София – цена и резултати | Mariya Peeva PMU Studio',
    );
    await expect(page.locator('.procedure__facts dd')).toHaveText(['249 €']);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /\/mikrobleyding\/$/,
    );
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(ld.join('')).toContain('"@type":"Service"');
    await expect(page.locator('main').getByRole('link', { name: 'Запиши час' })).toBeVisible();
    await context.close();
  });

  test('related procedures: a carousel of cards, each opens its own page', async ({
    page,
    isMobile,
  }) => {
    const c = content();
    const more = (name: string, slug: string, extra: Item = {}) =>
      c.procedures.push({
        name,
        category: 'brows',
        slug,
        sectionOf: ['mikrobleyding'],
        ...extra,
      });
    Object.assign(c.procedures[1]!, { cover: B, details: 'До 8 седмици след процедурата.' });
    more('Годишна поддръжка', 'poddrazhka', { price: '169 €' });
    more('Годишна поддръжка за нови клиенти', 'poddrazhka-novi-klienti', { price: '199 €' });
    await routeContent(page, c);
    await page.goto('/mikrobleyding/');
    const related = page.getByRole('region', { name: 'Свързани процедури' });
    const cards = related.getByRole('listitem');
    await expect(cards).toHaveCount(3);
    await expect(cards.first().getByRole('heading', { level: 3 })).toHaveText('Ретуш');
    await expect(cards.first().locator('.related__price')).toHaveText('79 €');
    await expect(cards.first().locator('img')).toHaveAttribute('alt', 'Ретуш преди и след');
    await expect(related).not.toContainText('До 8 седмици');
    // a phone: the next card peeks in and is swiped to; a computer: all of them side by side
    const track = related.getByRole('list');
    const [boxOne, boxTwo, trackBox] = await Promise.all(
      [cards.nth(0), cards.nth(1), track].map(async (l) => (await l.boundingBox())!),
    );
    expect(boxTwo!.y).toBeCloseTo(boxOne!.y, 0);
    // the cards start on the same left edge as the title above them
    const title = (await related.getByRole('heading', { level: 2 }).boundingBox())!;
    expect(boxOne!.x).toBeCloseTo(title.x, 0);
    const right = trackBox!.x + trackBox!.width;
    const overflows = await track.evaluate((e) => e.scrollWidth > e.clientWidth);
    expect(overflows).toBe(isMobile);
    if (isMobile) {
      expect(boxTwo!.x).toBeLessThan(right - 40);
      expect(boxTwo!.x + boxTwo!.width).toBeGreaterThan(right);
      await cards.last().scrollIntoViewIfNeeded();
      await expect(cards.last()).toBeInViewport({ ratio: 0.9 });
      await cards.first().scrollIntoViewIfNeeded();
    }
    await expectNoHorizontalScroll(page);
    // anywhere on the card, also on the photo
    await cards.first().click({ position: { x: 30, y: 30 } });
    await expect(page).toHaveURL(/\/retush\/$/);
    await expect(page.locator('.procedure__text')).toHaveText('До 8 седмици след процедурата.');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^noindex/);
    await expect(page.locator('.related')).toHaveCount(0);
    const sitemap = await (await page.request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('/mikrobleyding/');
    expect(sitemap).not.toContain('/retush/');
  });

  test('a related card is reached and opened with the keyboard', async ({ page }) => {
    await routeContent(page, content());
    await page.goto('/mikrobleyding/');
    const link = page.locator('.related').getByRole('link', { name: 'Ретуш' });
    await page.getByRole('link', { name: 'Всички цени' }).focus();
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(page.locator('.related #retush')).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/retush\/$/);
  });

  test('a procedure newer than the build opens through procedure.html?p=', async ({ page }) => {
    const c = content();
    c.procedures.push({ name: 'Нова процедура', category: 'lashes', details: 'Съвсем нова.' });
    await routeContent(page, c);
    await page.goto('/nova-protsedura/');
    await expect(page).toHaveURL(/\/procedure\.html\?p=nova-protsedura$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Нова процедура');
    // not for search engines: the next build gives it its own page
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^noindex/);
  });

  test('procedure.html?p= and the old addresses go on to the new ones', async ({ page }) => {
    await routeContent(page, content());
    for (const [from, to] of [
      ['/procedure.html?p=mikrobleyding', /\/mikrobleyding\/$/],
      ['/procedure.html?p=retush', /\/retush\/$/],
      ['/procedure/mikrobleyding-na-vezhdi/', /\/mikrobleyding\/$/],
      ['/procedure/godishna-poddrazhka/', /\/poddrazhka\/$/],
      ['/procedure/laminirane-i-boyadisvane-na-migli/', /\/laminirane-na-migli\/$/],
    ] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
  });

  test('price list: the name of a linked row leads to the page, without the usual link look', async ({
    page,
  }) => {
    await routeContent(page, demoContent());
    await page.goto('/prices.html#brows');
    const link = page.getByRole('link', { name: 'PhiBrows микроблейдинг' });
    const plain = page.locator('.pricelist__price').first();
    await expect(link).toHaveAttribute('href', 'mikrobleyding/');
    await expect(page.getByRole('link', { name: 'Ретуш' })).toHaveAttribute('href', 'retush/');
    // same colour as the rest of the row, no underline until hovered or focused
    const color = await plain.evaluate((e) => getComputedStyle(e).color);
    await expect(link).toHaveCSS('color', color);
    await expect(link).toHaveCSS('text-decoration-line', 'none');
    const text = link.locator('.pricelist__link-text');
    await expect(text).toHaveCSS('text-decoration-color', 'rgba(0, 0, 0, 0)');
    await link.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(text).toHaveCSS('text-decoration-color', 'rgb(124, 49, 101)');
    await expect(link.locator('.pricelist__arrow')).toHaveCSS('color', 'rgb(124, 49, 101)');
    await link.click();
    await expect(page).toHaveURL(/\/mikrobleyding\/$/);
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
      const c = content();
      Object.assign(c.procedures[0]!, facts);
      await routeContent(page, c);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/mikrobleyding/');
      await expect(page.locator('.procedure__gallery img').first()).toBeVisible();
      // the collapsible text blocks open, so their texts are checked too
      for (const s of await page.locator('details.procedure-block summary').all()) await s.click();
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

  test('main photo and text are saved with the procedures', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const block = form.locator('.edit-row__page').first();
    await expect(
      form.getByRole('group', { name: 'Страница на процедурата' }).first(),
    ).toBeVisible();
    await expect(block.getByRole('link', { name: /Отвори страницата/ })).toHaveAttribute(
      'href',
      '/mikrobleyding/',
    );

    await block
      .locator('[data-procedure-cover-input="procedures.0.cover"]')
      .setInputFiles(resolve(__dirname, '../../frontend/public/icon-512.png'));
    await expect(form.locator('[data-photo-status="procedures.0.cover"]')).toHaveText(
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
    const saved = rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as Item[];
    expect(saved[0]).toMatchObject({
      name: 'PhiBrows микроблейдинг',
      category: 'brows',
      cover: uploaded,
      details: 'Първи ред\n\nВтори абзац',
    });
    expect(saved[1]!.cover).toBeUndefined();
    // the price list is not touched
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(0);

    // take the main photo out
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
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    // the files stay in Storage: "История на промените" can put the photo back
    expect(calls.filter((x) => x.method === 'DELETE')).toHaveLength(0);
  });

  test('own title and the facts of the box are saved; emptied ones are left out', async ({
    page,
  }) => {
    // not linked to a price row, so its price is typed here
    const c = demoContent();
    delete (c.prices[0]!.items[0] as { procedure?: string }).procedure;
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const block = form.locator('.edit-row__page').first();
    const box = block.getByRole('group', { name: 'Поле с иконки' });
    const save = async () => {
      const n = rpc(calls, 'admin_save_procedures').length;
      await form.getByRole('button', { name: 'Запази процедурите' }).click();
      await expect.poll(() => rpc(calls, 'admin_save_procedures').length).toBe(n + 1);
      return (rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as Item[])[0]!;
    };
    await block.getByRole('textbox', { name: 'Заглавие вътре в страницата' }).fill(facts.pageTitle);
    await box.getByRole('textbox', { name: 'Цена' }).fill('249');
    await box.getByRole('textbox', { name: 'Времетраене' }).fill(facts.duration);
    await box.getByRole('textbox', { name: 'Трайност' }).fill(facts.lasting);
    expect(await save()).toEqual({
      name: 'PhiBrows микроблейдинг',
      category: 'brows',
      slug: 'mikrobleyding',
      ...facts,
    });

    await box.getByRole('textbox', { name: 'Цена' }).fill('');
    await box.getByRole('textbox', { name: 'Трайност' }).fill('х'.repeat(61));
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(box.getByRole('textbox', { name: 'Трайност' })).toBeFocused();
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(1);
    await box.getByRole('textbox', { name: 'Трайност' }).fill(' ');
    const saved = await save();
    expect(saved).not.toHaveProperty('price');
    expect(saved).not.toHaveProperty('lasting');
    expect(saved.duration).toBe(facts.duration);
    await expectNoHorizontalScroll(page);
    const axe = await new AxeBuilder({ page }).include('#procedures').analyze();
    expect(axe.violations).toEqual([]);
  });

  test('"+" adds text blocks with "Сгъваемо" and "Лилав фон", saved with the procedures', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const block = form.locator('.edit-row__page').first();
    const plus = block.getByRole('button', { name: 'Добави текстово блокче' });
    // the "+" is next to the label "Текст на страницата"
    await expect(block.locator('.field__label-row')).toContainText('Текст на страницата');
    await plus.click();
    const texts = block.getByRole('textbox', { name: 'Текст', exact: true });
    await expect(texts.first()).toBeFocused();
    await texts.first().fill('Обикновен текст.');
    await plus.click();
    await expect(texts.nth(1)).toBeFocused();
    await texts.nth(1).fill('Без кафе.\n\nБез алкохол.');
    const blocks = block.locator('.edit-block');
    await blocks
      .nth(1)
      .getByRole('checkbox', { name: /Сгъваемо/ })
      .check();
    await blocks
      .nth(1)
      .getByRole('checkbox', { name: /Лилав фон/ })
      .check();
    await expect(blocks.nth(1)).toHaveClass(/is-accent/);

    // a collapsible block opens by its title: nothing is sent without one
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    const title2 = blocks.nth(1).getByRole('textbox', { name: 'Заглавие' });
    await expect(title2).toBeFocused();
    await expect(
      blocks
        .nth(1)
        .locator('.field__error')
        .filter({ hasText: 'Сгъваемото блокче се отваря от заглавието' }),
    ).toHaveCount(1);
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(0);
    await title2.fill('Как да се подготвя?');

    // a third one, moved up and removed again
    await plus.click();
    await texts.nth(2).fill('Ще го махна');
    await block.getByRole('button', { name: 'Премести нагоре: блокче 3' }).click();
    await expect(texts.nth(1)).toHaveValue('Ще го махна');
    await block.getByRole('button', { name: 'Изтрий: блокче 2' }).click();
    await expect(texts).toHaveCount(2);

    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const saved = rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as Item[];
    expect(saved[0]!.blocks).toEqual([
      { text: 'Обикновен текст.' },
      {
        text: 'Без кафе.\n\nБез алкохол.',
        collapse: true,
        accent: true,
        title: 'Как да се подготвя?',
      },
    ]);
    expect(saved[1]!.blocks).toBeUndefined();
    const axe = await new AxeBuilder({ page }).include('#procedures').analyze();
    expect(axe.violations).toEqual([]);
  });

  test('photo descriptions, the page it is a card on, and the price from the price list', async ({
    page,
  }) => {
    const c = content();
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const first = form.locator('.edit-row__page').first();
    await expect(first).toContainText('Адрес: /mikrobleyding/.');
    await expect(first.getByRole('textbox', { name: 'Цена (от „Ценоразпис“)' })).toHaveValue(
      '249 €',
    );
    const alt = first.getByRole('textbox', { name: 'Описание на снимка 2' });
    await expect(alt).toHaveAttribute('placeholder', 'PhiBrows микроблейдинг преди и след – 1');
    await alt.fill('Естествени вежди');
    // another name does not change the address
    await form
      .getByRole('textbox', { name: 'Име на процедурата' })
      .first()
      .fill('Микроблейдинг 2027');
    // the touch-up: also on the lashes' page
    const second = form.locator('.edit-row__page').nth(1);
    const pages = second.getByRole('group', { name: 'Показвай в „Свързани процедури“ на' });
    await expect(pages.getByRole('checkbox', { name: /икроблейдинг/ })).toBeChecked();
    await pages.getByRole('checkbox', { name: 'Ламиниране + боядисване' }).check();
    const axe = await new AxeBuilder({ page }).include('#procedures').analyze();
    expect(axe.violations).toEqual([]);
    await expectNoHorizontalScroll(page);
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const saved = rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as object[];
    expect(saved[0]).toMatchObject({
      name: 'Микроблейдинг 2027',
      slug: 'mikrobleyding',
      photoAlts: { [B]: 'Естествени вежди' },
    });
    expect(saved[1]).toMatchObject({ sectionOf: ['mikrobleyding', 'laminirane-na-migli'] });
  });

  test('"Ценоразпис": the procedure a row leads to, or none', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    const link = form.getByRole('combobox', { name: 'Води към процедура' });
    await expect(link.first()).toHaveValue('mikrobleyding');
    await link.first().selectOption({ label: 'Без линк' });
    await link.nth(1).selectOption({ label: 'Ламиниране + боядисване' });
    const axe = await new AxeBuilder({ page }).include('#prices').analyze();
    expect(axe.violations).toEqual([]);
    await expectNoHorizontalScroll(page);
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: { procedure: string }[];
    }[];
    expect(groups[0]!.items.map((i) => i.procedure)).toEqual(['', 'laminirane-na-migli']);
  });

  test('saving the price list leaves the procedures alone, and the other way round', async ({
    page,
  }) => {
    const c = content();
    (c.prices[0]!.items[0] as { description?: string }).description = 'Кратко';
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/account.html#prices');
    const prices = page.locator('form[data-content-editor="prices"]');
    await prices.getByRole('button', { name: 'Махни описанието' }).first().click();
    await prices.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(prices.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: Record<string, unknown>[];
    }[];
    // only what the price page shows: no photos or page texts in the price list
    expect(groups[0]!.items[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      price: '249 €',
      procedure: 'mikrobleyding',
    });
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(0);

    await page.goto('/account.html#procedures');
    const procs = page.locator('form[data-content-editor="procedures"]');
    await procs.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(procs.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const saved = rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as Item[];
    expect(saved[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      category: 'brows',
      slug: 'mikrobleyding',
      details: 'Косъм по косъм.\nДо 18 месеца.\n\nВтори абзац.',
      cover: A,
      photos: [A, B],
      blocks: content().procedures[0]!.blocks,
    });
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(1);
  });
});
