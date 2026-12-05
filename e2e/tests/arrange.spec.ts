import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  ADMIN,
  expect,
  expectNoHorizontalScroll,
  isMobile,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// Arrange mode on the home page: the admin drags the hero parts and the sections into a new
// order right on the page. Database rules: supabase/tests/hero_layout.test.sql.

const toggle = (page: Page) => page.locator('.arrange-toggle--header');
/** "Подреди": in the header, on phones in the menu. */
async function startArranging(page: Page) {
  if (isMobile(page)) {
    await page.locator('[data-menu-toggle]').click();
    await page.locator('.site-nav').getByRole('button', { name: 'Подреди' }).click();
    await expect(page.locator('[data-menu-toggle]')).toHaveAttribute('aria-expanded', 'false');
  } else await toggle(page).click();
}
const handle = (page: Page, name: string) =>
  page.getByRole('button', { name: `Премести: ${name}`, exact: true });
const keys = (page: Page, sel: string, attr: string) =>
  page.locator(sel).evaluateAll((els, a) => els.map((e) => e.getAttribute(a)), attr);
const blocks = (page: Page) => keys(page, '.hero [data-block]', 'data-block');
const facts = (page: Page) => keys(page, '.hero [data-fact]', 'data-fact');
const sections = (page: Page) => keys(page, 'main [data-section]', 'data-section');
const saves = (calls: SupabaseCall[]) =>
  calls.filter((c) => c.path.startsWith('/rest/v1/rpc/admin_save_layout'));

const DEFAULT_SECTIONS = [
  'results',
  'reviews',
  'marquee',
  'services',
  'about',
  'process',
  'faq',
  'booking',
];

async function openAsAdmin(page: Page) {
  const calls = await mockSupabase(page, { user: ADMIN });
  await signInAs(page, ADMIN);
  await page.goto('/');
  await expect(toggle(page)).toBeAttached();
  return calls;
}

test.describe('arrange mode on the home page', () => {
  test('visitors never get the "Подреди" button', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[data-arrange-toggle]')).toHaveCount(0);
    await expect(page.locator('[data-arrange-handle]')).toHaveCount(0);
  });

  test('drag the hero parts, move with the keyboard, then save', async ({ page }) => {
    const calls = await openAsAdmin(page);
    await startArranging(page);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-arrange-bar]')).toBeVisible();
    await expect(page.locator('[data-arrange-save]')).toBeDisabled();

    // drag "Бутони" above "Слоган"
    await page.evaluate(() => window.scrollTo(0, 0));
    const grip = handle(page, 'Бутони');
    const from = (await grip.boundingBox())!;
    const slogan = (await page.locator('.hero [data-block="slogan"]').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, slogan.y + 4, { steps: 10 });
    await page.mouse.up();
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
    await expect(page.locator('[data-arrange-status]')).toHaveText('Бутони – място 1 от 3.');

    // the award and the years swap with the arrow keys
    await handle(page, 'Години опит').press('ArrowLeft');
    expect(await facts(page)).toEqual(['years', 'award']);
    await expect(handle(page, 'Години опит')).toBeFocused();

    // a section moves up with the keyboard
    await handle(page, 'Често задавани въпроси').press('ArrowUp');
    await handle(page, 'Често задавани въпроси').press('ArrowUp');
    const order = [
      'results',
      'reviews',
      'marquee',
      'services',
      'faq',
      'about',
      'process',
      'booking',
    ];
    expect(await sections(page)).toEqual(order);

    // links do nothing while arranging
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.hero').getByRole('link', { name: 'Запиши час' }).click();
    await expect(page).not.toHaveURL(/#booking/);

    await page.locator('[data-arrange-save]').click();
    await expect(page.locator('.arrange-saved')).toHaveText('Подредбата е запазена.');
    await expect(page.locator('[data-arrange-bar]')).toHaveCount(0);
    await expect(page.locator('[data-arrange-handle]')).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    expect(saves(calls)).toHaveLength(1);
    expect(saves(calls)[0]!.body).toEqual({
      p_sections: order,
      p_blocks: ['actions', 'slogan', 'facts'],
      p_facts: ['years', 'award'],
    });
    // the page keeps the new order
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
    await expectNoHorizontalScroll(page);
  });

  test('the block itself can be grabbed with the mouse and follows the pointer', async ({
    page,
  }) => {
    test.skip(isMobile(page), 'a finger drags by the label, so the page still scrolls');
    await openAsAdmin(page);
    await startArranging(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const slogan = page.locator('.hero [data-block="slogan"]');
    const box = (await slogan.boundingBox())!;
    const actions = (await page.locator('.hero [data-block="actions"]').boundingBox())!;
    // a click without movement moves nothing
    await slogan.click({ position: { x: box.width / 2, y: box.height / 2 } });
    expect(await blocks(page)).toEqual(['slogan', 'actions', 'facts']);

    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 30, { steps: 5 });
    // it is lifted and moves with the pointer, before it has changed places
    await expect(slogan).toHaveClass(/is-dragging/);
    const lifted = (await slogan.boundingBox())!;
    expect(lifted.y - box.y).toBeGreaterThan(20);
    expect(await blocks(page)).toEqual(['slogan', 'actions', 'facts']);
    await page.mouse.move(x, actions.y + actions.height + 10, { steps: 10 });
    await page.mouse.up();
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
    await expect(slogan).not.toHaveClass(/is-dragging/);
    expect(await slogan.evaluate((el) => el.style.transform)).toBe('');
    await expect(page.locator('[data-arrange-status]')).toHaveText('Слоган – място 2 от 3.');
    await expect(page.locator('[data-arrange-save]')).toBeEnabled();

    // the award inside the facts row moves on its own, not the whole row
    const years = (await page.locator('.hero [data-fact="years"]').boundingBox())!;
    const award = (await page.locator('.hero [data-fact="award"]').boundingBox())!;
    await page.mouse.move(award.x + award.width / 2, award.y + award.height / 2);
    await page.mouse.down();
    await page.mouse.move(years.x + years.width - 5, years.y + years.height / 2, { steps: 10 });
    await page.mouse.up();
    expect(await facts(page)).toEqual(['years', 'award']);
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
  });

  test('a finger drags a block by its label', async ({ page, context }) => {
    test.skip(!isMobile(page), 'touch only');
    await openAsAdmin(page);
    await startArranging(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const grip = (await handle(page, 'Бутони').boundingBox())!;
    const slogan = (await page.locator('.hero [data-block="slogan"]').boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const x = grip.x + grip.width / 2;
    const y0 = grip.y + grip.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: y0 }],
    });
    for (let i = 1; i <= 10; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y0 + ((slogan.y + 4 - y0) * i) / 10 }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('[data-arrange-save]')).toBeEnabled();
  });

  test('drag a section to a new place', async ({ page }) => {
    await openAsAdmin(page);
    await startArranging(page);
    const grip = handle(page, 'Коя съм аз');
    await grip.scrollIntoViewIfNeeded();
    const from = (await grip.boundingBox())!;
    // drag it to the top of the screen: the page scrolls up by itself while it is held there
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, 8, { steps: 12 });
    // hold it there until it has passed "Услуги и ценоразпис" (at most 8 s)
    for (let i = 0; i < 80; i++) {
      const now = await sections(page);
      if (now.indexOf('about') < now.indexOf('services')) break;
      await page.mouse.move(from.x + 10 + (i % 2), 6);
      await page.waitForTimeout(100);
    }
    await page.mouse.up();
    const order = await sections(page);
    expect(order.indexOf('about')).toBeLessThan(order.indexOf('services'));
    await expect(page.locator('[data-arrange-save]')).toBeEnabled();
  });

  test('"Отказ" puts everything back and saves nothing', async ({ page }) => {
    const calls = await openAsAdmin(page);
    await startArranging(page);
    await handle(page, 'Слоган').press('ArrowDown');
    await handle(page, 'Реални резултати (снимки)').press('ArrowDown');
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
    await page.locator('[data-arrange-cancel]').click();
    expect(await blocks(page)).toEqual(['slogan', 'actions', 'facts']);
    expect(await sections(page)).toEqual(DEFAULT_SECTIONS);
    await expect(page.locator('[data-arrange-bar]')).toHaveCount(0);
    expect(saves(calls)).toHaveLength(0);
  });

  test('a refused save keeps the mode open and explains why', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/rest/v1/rpc/admin_save_layout')
          ? { status: 400, body: { message: 'invalid_input' } }
          : undefined,
    });
    await signInAs(page, ADMIN);
    await page.goto('/');
    await expect(toggle(page)).toBeAttached();
    await startArranging(page);
    await handle(page, 'Слоган').press('ArrowDown');
    await page.locator('[data-arrange-save]').click();
    await expect(page.locator('[data-arrange-status]')).toHaveText(
      'Подредбата не можа да се запази. Опитай отново.',
    );
    await expect(page.locator('[data-arrange-bar]')).toBeVisible();
    expect(await blocks(page)).toEqual(['actions', 'slogan', 'facts']);
  });

  test('an expired session is renewed before saving', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.addInitScript((user) => {
      const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
      localStorage.setItem(
        'mp-auth',
        JSON.stringify({
          access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: user.id, exp: 10 })}.c2ln`,
          refresh_token: 'refresh-old',
          expires_at: 10,
          user: { id: user.id },
        }),
      );
    }, ADMIN);
    await page.goto('/');
    await expect(toggle(page)).toBeAttached();
    await startArranging(page);
    await handle(page, 'Слоган').press('ArrowDown');
    await page.locator('[data-arrange-save]').click();
    await expect(page.locator('.arrange-saved')).toBeVisible();
    const refresh = calls.find((c) => c.path.startsWith('/auth/v1/token'));
    expect(refresh?.body).toEqual({ refresh_token: 'refresh-old' });
    expect(saves(calls)).toHaveLength(1);
  });

  for (const theme of ['light', 'dark'] as const)
    test(`arrange mode fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openAsAdmin(page);
      await startArranging(page);
      await expect(page.locator('[data-arrange-handle]').first()).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .exclude('.marquee')
        .analyze();
      expect(
        results.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`),
      ).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});
