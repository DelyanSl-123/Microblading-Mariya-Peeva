import { expect, test } from '@playwright/test';

// Procedures moved from the home page to their own pages (client, 2026-12-08): "Процедури"
// (information only, no prices) and "Цени" (the price list, prices only; separate lists since 14 Dec). Both have three
// tabs – Вежди, Мигли, Премахване на стар пигмент – each shows the procedures of its category.

test.describe('Procedures page', () => {
  test('menu and hero lead to the page', async ({ page }) => {
    await page.goto('/');
    const nav = page.locator('#site-nav');
    // (on phones the menu is closed, so look the links up without the accessibility tree)
    await expect(nav.locator('a', { hasText: 'Процедури' })).toHaveAttribute(
      'href',
      /services\.html$/,
    );
    await expect(nav.locator('a', { hasText: /^Цени$/ })).toHaveAttribute('href', /prices\.html$/);
    await expect(nav.locator('a', { hasText: /^Услуги$/ })).toHaveCount(0);
    await page.locator('.hero').getByRole('link', { name: 'Процедури' }).click();
    await expect(page).toHaveURL(/\/services\.html$/);
    await expect(page).toHaveTitle(/^Процедури – /);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Процедури за вежди и мигли в София',
    );
  });

  test('procedures page: a card per procedure with its name, no price', async ({ page }) => {
    await page.goto('/services.html');
    await expect(page.getByRole('tab')).toHaveText([
      'Вежди',
      'Мигли',
      'Премахване на стар пигмент',
    ]);
    const brows = page.getByRole('tabpanel', { name: 'Вежди' });
    await expect(
      brows.getByRole('heading', { level: 3, name: 'PhiBrows микроблейдинг' }),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Мигли' }).click();
    const lashes = page.getByRole('tabpanel', { name: 'Мигли' });
    await expect(lashes.getByRole('heading', { level: 3 })).toHaveText([
      'Ламиниране + боядисване',
      'Кератинова терапия Lash Filler',
      'Lash Filler + боядисване',
    ]);
    // cards without prices (prices only on prices.html) and no price table
    await expect(lashes.locator('.procedure-card__price')).toHaveCount(0);
    await expect(lashes).not.toContainText('€');
    await expect(page.locator('main table')).toHaveCount(0);
    // from the information to the prices
    await page.getByRole('link', { name: 'Виж цените' }).click();
    await expect(page).toHaveURL(/\/prices\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Цени на микроблейдинг, Hairstroke и ламиниране на мигли',
    );
  });

  test('procedures page: title and tabs stay in place while the cards scroll', async ({ page }) => {
    // client, 2026-12-17: less room above "Процедури"; the title and the tabs do not move,
    // only the procedures scroll
    await page.goto('/services.html');
    const title = page.getByRole('heading', { level: 1, name: /^Процедури/ });
    const tabs = page.getByRole('tablist');
    const header = await page.locator('[data-header]').boundingBox();
    const titleBefore = (await title.boundingBox())!;
    // the title starts close under the site header
    expect(titleBefore.y - (header!.y + header!.height)).toBeLessThan(60);

    await page.mouse.wheel(0, 900);
    await expect(page.locator('[data-pinned-head]')).toHaveClass(/is-stuck/);
    const titleAfter = (await title.boundingBox())!;
    const tabsAfter = (await tabs.boundingBox())!;
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
    expect(Math.abs(titleAfter.y - titleBefore.y)).toBeLessThan(2);
    expect(tabsAfter.y).toBeGreaterThan(titleAfter.y);
    // what lies under the tabs is the bar itself, not a card showing through
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('[data-pinned-head]') !== null,
      [tabsAfter.x + 4, tabsAfter.y + tabsAfter.height / 2],
    );
    expect(hit).toBe(true);

    // another tab after scrolling down: its cards start from the top, below the pinned bar
    await page.getByRole('tab', { name: 'Мигли' }).click();
    const firstCard = page
      .getByRole('tabpanel', { name: 'Мигли' })
      .locator('.procedure-card')
      .first();
    await expect
      .poll(async () => (await firstCard.boundingBox())!.y)
      .toBeGreaterThanOrEqual(tabsAfter.y + tabsAfter.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });

  test('price page: three tabs; a click shows only that category', async ({ page }) => {
    await page.goto('/prices.html');
    await expect(page).toHaveTitle(/^Цени – /);
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveText(['Вежди', 'Мигли', 'Премахване на стар пигмент']);
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

    const brows = page.getByRole('tabpanel', { name: 'Вежди' });
    await expect(brows).toBeVisible();
    await expect(brows.getByRole('row', { name: /PhiBrows микроблейдинг/ })).toContainText('249 €');
    await expect(page.getByRole('tabpanel')).toHaveCount(1);

    await page.getByRole('tab', { name: 'Мигли' }).click();
    const lashes = page.getByRole('tabpanel', { name: 'Мигли' });
    await expect(lashes).toBeVisible();
    await expect(lashes.getByRole('row', { name: /Ламиниране \+ боядисване/ })).toContainText(
      '59 €',
    );
    await expect(lashes).not.toContainText('PhiBrows');
    await expect(page).toHaveURL(/#lashes$/);

    await page.getByRole('tab', { name: 'Премахване на стар пигмент' }).click();
    const removal = page.getByRole('tabpanel', { name: 'Премахване на стар пигмент' });
    await expect(removal.getByRole('row', { name: /Татуировка от 10 до 20 см/ })).toContainText(
      '89–139 €',
    );
    await expect(page.getByRole('tabpanel')).toHaveCount(1);
    await expect(page.locator('main')).toContainText('Всички цени са с включено ДДС.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });

  test('keyboard: arrows move between the tabs, Tab goes into the panel', async ({ page }) => {
    await page.goto('/services.html');
    await page.getByRole('tab', { name: 'Вежди' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Мигли' })).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'Мигли' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'Премахване на стар пигмент' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#panel-removal')).toBeFocused();
  });

  test('a link to a category opens its tab', async ({ page }) => {
    await page.goto('/services.html#removal');
    await expect(page.getByRole('tab', { name: 'Премахване на стар пигмент' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.locator('#panel-removal')).toBeVisible();
  });

  test('"Запази час" leads to the booking section of the home page', async ({ page }) => {
    await page.goto('/services.html');
    await page.locator('main').getByRole('link', { name: 'Запази час' }).click();
    await expect(page).toHaveURL(/\/#booking$/);
  });

  test('without JavaScript every category is listed', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/services.html');
    await expect(page.locator('[data-tabs]')).toBeHidden();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Вежди',
      'Мигли',
      'Премахване на стар пигмент',
    ]);
    await ctx.close();
  });
});
