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

// Hero text, section order and titles, Google reviews and text formatting (Delyan, 2026-12-05).
// Database rules are covered by supabase/tests/home_content.test.sql.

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

const sectionOrder = (page: Page) =>
  page
    .locator('main [data-section]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.section));

const DEFAULT_ORDER = ['results', 'reviews', 'marquee', 'about', 'faq', 'booking'];

test.describe('home page shows the admin settings', () => {
  test('a bigger or smaller hero text changes its own size only', async ({ page }) => {
    const plain = 'Микроблейдинг и микропигментация на вежди';
    const slogan = 'Не за да бъдеш различна, а за да бъдеш себе си!';
    const sizes = async (line1: string, line2: string) => {
      const c = demoContent();
      c.hero = { ...c.hero, line1, line2 };
      await routeContent(page, c);
      await page.goto('/');
      await expect(page.locator('.hero__title h1')).toHaveText(plain);
      await expect(page.locator('.hero__title p')).toHaveText(slogan);
      await expectNoHorizontalScroll(page);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return page.evaluate(() =>
        ['h1', 'p'].map((s) => {
          const line = document.querySelector<HTMLElement>(`.hero__title ${s}`)!;
          const text = line.querySelector('.rt-big, .rt-small') ?? line;
          const box = document.querySelector('[data-hero-title]')!.getBoundingClientRect();
          const r = document.createRange();
          r.selectNodeContents(line);
          return {
            px: parseFloat(getComputedStyle(text).fontSize),
            inside: r.getBoundingClientRect().right <= box.right + 1,
          };
        }),
      );
    };
    const [h1, p] = await sizes(plain, slogan);
    const [bigH1, sameP] = await sizes(`[big]${plain}[/big]`, slogan);
    expect(bigH1!.px / h1!.px).toBeCloseTo(1.2, 1);
    expect(sameP!.px).toBeCloseTo(p!.px, 1);
    const [sameH1, bigP] = await sizes(plain, `[big]${slogan}[/big]`);
    expect(bigP!.px / p!.px).toBeCloseTo(1.2, 1);
    expect(sameH1!.px).toBeCloseTo(h1!.px, 1);
    const [smallH1] = await sizes(`[small]${plain}[/small]`, slogan);
    expect(smallH1!.px / h1!.px).toBeCloseTo(0.85, 1);
    for (const l of [h1, p, bigH1, sameP, sameH1, bigP, smallH1]) expect(l!.inside).toBe(true);
  });

  test('an open home page shows a change as soon as it is saved in the admin', async ({
    page,
    context,
  }) => {
    const c = demoContent();
    await routeContent(page, c);
    await page.goto('/');
    await expect(page.locator('#faq-title')).toHaveText('Често задавани въпроси');

    const admin = await context.newPage();
    await mockSupabase(admin, { user: ADMIN });
    await signInAs(admin, ADMIN);
    await admin.goto('/account.html#about');
    await admin.locator('[data-preview-for="quote"]').waitFor();
    c.titles = { faq: '[big]Въпроси[/big]' };
    c.about.quote = '[big]Нов цитат[/big]';
    await routeContent(page, c);
    const quote = admin.locator('.field--rich', {
      has: admin.locator('[data-preview-for="quote"]'),
    });
    await quote.locator('textarea, input').first().fill('[big]Нов цитат[/big]');
    await admin
      .locator('#about')
      .getByRole('button', { name: /^Запази/ })
      .click();

    await expect(page.locator('#faq-title')).toHaveText('Въпроси');
    await expect(page.locator('.about__quote .rt-big')).toHaveText('Нов цитат');
  });

  test('the built page has the default hero, order and titles', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Микроблейдинг и микропигментация на вежди',
    );
    expect(await sectionOrder(page)).toEqual(DEFAULT_ORDER);
    await expect(page.locator('#results-title')).toHaveText('Реални резултати');
    await expect(page.locator('#reviews .review')).toHaveCount(10);
  });

  test('hero text, section order, titles and reviews from the admin', async ({ page }) => {
    const c = demoContent();
    c.hero = {
      line1: 'Красотата е в [b]детайлите[/b]',
      line2: '',
      ctaMain: 'Обади се',
      ctaAlt: 'Услуги',
      yearsLabel: 'години с вас',
    };
    c.sections = ['about', 'faq', 'results', 'reviews', 'marquee', 'booking'];
    c.titles = { faq: 'Въпроси [i]и отговори[/i]', reviews: 'Мнения' };
    c.faq[0]!.answer = 'Почти [b]не[/b] боли.';
    await routeContent(page, c);
    await page.goto('/');

    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText('Красотата е в детайлите');
    await expect(page.locator('.hero__title p')).toHaveCount(0);
    await expect(h1.locator('strong')).toHaveText('детайлите');
    await expect(page.locator('.hero').getByRole('link')).toHaveText(['Обади се', 'Услуги']);
    await expect(page.locator('.hero__fact--years')).toHaveText(/^\s*\d+\s+години с вас\s*$/);

    await expect.poll(() => sectionOrder(page)).toEqual(c.sections);
    // the page still reads in this order (headings follow the sections)
    await expect(page.locator('#faq-title')).toHaveText('Въпроси и отговори');
    await expect(page.locator('#faq-title em')).toHaveCSS('font-style', 'italic');
    await expect(page.locator('#reviews-title')).toHaveText('Мнения');
    await expect(page.locator('#about-title')).toHaveText(/Коя съм аз/);

    await expect(page.locator('#reviews .review')).toHaveCount(2);
    await expect(page.locator('#reviews .review').first()).toContainText('Ана Петрова');
    await expect(page.locator('#reviews .reviews__count')).toHaveText('2 мнения в Google');
    await expect(page.locator('#reviews [data-carousel-count]')).toHaveText('1 / 2');
    await expect(page.locator('#reviews .review time').first()).toHaveText(/^преди /);

    await expect(page.locator('#faq .faq-item').first().locator('strong')).toHaveText('не');
    const schema = await page.evaluate(() =>
      [...document.querySelectorAll('script[type="application/ld+json"]')]
        .map((s) => s.textContent ?? '')
        .find((t) => t.includes('"FAQPage"')),
    );
    expect(schema).toContain('Почти не боли.');
    expect(schema).not.toContain('[b]');
    await expectNoHorizontalScroll(page);
  });

  test('typed HTML is shown as text, never run', async ({ page }) => {
    const c = demoContent();
    c.hero.line1 = '<img src=x onerror="window.__xss=1">[b]Смело[/b]';
    c.titles = { about: '<script>window.__xss=1</script>За мен' };
    c.reviews = [{ author: '<b>Ина</b>', rating: 5, date: '2026-11-01', text: '<i>Супер</i>' }];
    await routeContent(page, c);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('<img src=x');
    await expect(page.locator('#about-title')).toHaveText('<script>window.__xss=1</script>За мен');
    await expect(page.locator('#reviews .review__author')).toHaveText('<b>Ина</b>');
    expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  });

  test('without reviews the section is hidden', async ({ page }) => {
    await routeContent(page, { ...demoContent(), reviews: [] });
    await page.goto('/');
    await expect(page.locator('#reviews')).toBeHidden();
  });
});

test.describe('admin page: home page, sections and reviews', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('hero: the main title (h1) and the slogan are separate fields', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#home');
    const form = page.locator('form[data-content-editor="hero"]');
    const title = form.getByRole('textbox', { name: 'Главно заглавие (H1)', exact: true });
    const slogan = form.getByRole('textbox', { name: 'Слоган', exact: true });
    await expect(title).toHaveValue(
      '[serif][b]Микроблейдинг и микропигментация на вежди[/b][/serif]',
    );
    await expect(slogan).toHaveValue(
      '[accent]Не за да бъдеш различна, а за да бъдеш себе си![/accent]',
    );
    await expect(form.getByRole('textbox')).toHaveCount(5);

    await title.fill('Микроблейдинг в София');
    // select "София" and make it bold with the toolbar
    await title.evaluate((el: HTMLInputElement) => el.setSelectionRange(16, 21));
    await form.getByRole('button', { name: 'Б – удебелен, Главно заглавие (H1)' }).click();
    await expect(title).toHaveValue('Микроблейдинг в [b]София[/b]');
    await expect(form.locator('[data-preview-for="line1"] strong')).toHaveText('София');
    // no selection: an empty pair with the cursor inside
    await slogan.fill('Красотата е в теб');
    await slogan.evaluate((el: HTMLInputElement) =>
      el.setSelectionRange(el.value.length, el.value.length),
    );
    await form.getByRole('button', { name: 'Акцент – акцентен цвят, Слоган' }).click();
    await page.keyboard.type('!');
    await expect(slogan).toHaveValue('Красотата е в теб[accent]![/accent]');

    await form.getByRole('textbox', { name: 'Главен бутон', exact: true }).fill('Обади се');
    await form.getByRole('button', { name: 'Запази' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Първата секция е запазена. Сайтът вече показва новия текст.',
    );
    expect(rpc(calls, 'admin_save_hero').at(-1)!.body).toEqual({
      p_hero: {
        line1: 'Микроблейдинг в [b]София[/b]',
        line2: 'Красотата е в теб[accent]![/accent]',
        ctaMain: 'Обади се',
        ctaAlt: 'Процедури',
        yearsLabel: 'години опит',
      },
    });
  });

  test('hero: the main title and the buttons are required, the slogan is not', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#home');
    const form = page.locator('form[data-content-editor="hero"]');
    const title = form.getByRole('textbox', { name: 'Главно заглавие (H1)', exact: true });
    await title.fill('[b][/b]');
    await form.getByRole('textbox', { name: 'Слоган', exact: true }).fill('');
    const second = form.getByRole('textbox', { name: 'Втори бутон', exact: true });
    await second.fill('');
    await form.getByRole('button', { name: 'Запази' }).click();
    await expect(form.locator('[data-error-for="line1"]')).toHaveText('Попълни полето.');
    await expect(form.locator('[data-error-for="ctaAlt"]')).toHaveText('Попълни полето.');
    await expect(form.locator('[data-error-for="line2"]')).toHaveText('');
    expect(rpc(calls, 'admin_save_hero')).toHaveLength(0);
    await title.fill('Микроблейдинг');
    await second.fill('Процедури');
    await form.getByRole('button', { name: 'Запази' }).click();
    await expect.poll(() => rpc(calls, 'admin_save_hero').length).toBe(1);
  });

  test('sections: drag and drop, arrows, keyboard and own titles', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#home');
    const form = page.locator('form[data-content-editor="sections"]');
    const items = form.locator('.sort-item');
    await expect(items).toHaveCount(6);

    // drag "Отзиви от Google" (2nd) above the first one with the pointer
    const handle = form.getByRole('button', { name: 'Плъзни, за да преместиш: Отзиви от Google' });
    await items.first().scrollIntoViewIfNeeded();
    const from = (await handle.boundingBox())!;
    const first = (await items.first().boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, first.y + 4, { steps: 12 });
    await page.mouse.up();
    await expect(items.first()).toHaveAttribute('data-key', 'reviews');
    await expect(
      form.getByRole('button', { name: 'Плъзни, за да преместиш: Отзиви от Google' }),
    ).toBeFocused();
    await expect(page.locator('[data-sort-announce]')).toHaveText(
      'Отзиви от Google – място 1 от 6.',
    );

    // arrow buttons and the keyboard on the handle
    await form.getByRole('button', { name: 'Премести нагоре: Често задавани въпроси' }).click();
    await form
      .getByRole('button', { name: 'Плъзни, за да преместиш: Лента с процедурите' })
      .press('ArrowDown');
    expect(
      await items.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key)),
    ).toEqual(['reviews', 'results', 'faq', 'marquee', 'about', 'booking']);

    await form
      .getByRole('textbox', { name: 'Заглавие: Често задавани въпроси', exact: true })
      .fill('Въпроси и отговори');
    await form.getByRole('textbox', { name: 'Заглавие: Отзиви от Google', exact: true }).fill('');
    await form.getByRole('button', { name: 'Запази' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Секциите са запазени. Сайтът вече ги показва в новия ред и с новите заглавия.',
    );
    const body = rpc(calls, 'admin_save_sections').at(-1)!.body!;
    expect(body.p_sections).toEqual(['reviews', 'results', 'faq', 'marquee', 'about', 'booking']);
    // unchanged titles are not stored, so the page keeps its own
    expect(body.p_titles).toEqual({
      about: '',
      results: '',
      reviews: '',
      faq: 'Въпроси и отговори',
      booking: '',
    });
  });

  test('reviews: add one with stars and a date, edit and delete', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#reviews');
    const form = page.locator('form[data-content-editor="reviews"]');
    await expect(form.locator('.edit-row')).toHaveCount(2);

    await form.getByRole('button', { name: 'Добави отзив' }).click();
    await expect(form.getByRole('textbox', { name: 'Име (отзив 1)', exact: true })).toBeFocused();
    await form.getByRole('textbox', { name: 'Име (отзив 1)', exact: true }).fill('Мира');
    await form.locator('[data-field="reviews.0.date"]').fill('2026-12-01');
    await form.locator('[data-field="reviews.0.rating"]').getByText('★').nth(3).click();
    await expect(form.locator('[data-field="reviews.0.rating"] .is-on')).toHaveCount(4);
    await form.getByRole('textbox', { name: 'Текст', exact: true }).first().fill('Чудесно!');
    await form.getByRole('button', { name: 'Изтрий: отзив 3' }).click();
    await form.getByRole('button', { name: 'Запази отзивите' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Отзивите са запазени. На сайта се показват от най-новия към най-стария.',
    );
    expect(rpc(calls, 'admin_save_reviews').at(-1)!.body).toEqual({
      p_reviews: [
        { author: 'Мира', rating: 4, date: '2026-12-01', text: 'Чудесно!' },
        { author: 'Ана Петрова', rating: 5, date: '2026-11-20', text: 'Прекрасни вежди!' },
      ],
    });
  });

  test('reviews: a future date and an empty text are not saved', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#reviews');
    const form = page.locator('form[data-content-editor="reviews"]');
    await form.locator('[data-field="reviews.0.date"]').evaluate((el: HTMLInputElement) => {
      el.removeAttribute('max');
    });
    await form.locator('[data-field="reviews.0.date"]').fill('2099-01-01');
    await form.getByRole('textbox', { name: 'Текст', exact: true }).nth(1).fill('');
    await form.getByRole('button', { name: 'Запази отзивите' }).click();
    await expect(form.locator('[data-error-for="reviews.0.date"]')).toHaveText(
      'Датата не може да е в бъдещето.',
    );
    await expect(form.locator('[data-error-for="reviews.1.text"]')).toHaveText('Попълни полето.');
    expect(rpc(calls, 'admin_save_reviews')).toHaveLength(0);
  });

  test('"Коя съм аз" and FAQ texts can be formatted too', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#faq');
    const form = page.locator('form[data-content-editor="faq"]');
    const answer = form.getByRole('textbox', { name: 'Отговор', exact: true }).first();
    await answer.fill('Почти не боли.');
    await answer.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(6, 8));
    await form.getByRole('button', { name: 'К – курсив, Отговор' }).first().click();
    await expect(answer).toHaveValue('Почти [i]не[/i] боли.');
    await expect(form.locator('[data-preview-for="faq.0.answer"] em')).toHaveText('не');
    await form.getByRole('button', { name: 'Запази въпросите' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText('Въпросите са запазени.');
    expect(
      (rpc(calls, 'admin_save_faq').at(-1)!.body!.p_items as { answer: string }[])[0]!.answer,
    ).toBe('Почти [i]не[/i] боли.');
  });
});
