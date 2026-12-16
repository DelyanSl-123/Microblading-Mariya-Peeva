import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  dbError,
  demoHistory,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// Admin page "История на промените": who changed what and when, and putting a section back.
// Database rules are covered by supabase/tests/content_history.test.sql.

const rpc = (calls: SupabaseCall[], name: string) =>
  calls.filter((c) => c.path.startsWith(`/rest/v1/rpc/${name}`));

test.describe('admin page: history of changes', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('is in the menu and lists the changes, newest first, with who and when', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await page.getByRole('button', { name: /^Меню/ }).click();
    await page
      .locator('[data-admin-tabs]')
      .getByRole('link', { name: 'История на промените' })
      .click();
    await expect(page).toHaveURL(/#history$/);

    const items = page.locator('#history .history-item');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('Ценоразпис');
    await expect(items.nth(0)).toContainText('16 декември 2026');
    await expect(items.nth(0)).toContainText('08:19');
    await expect(items.nth(0)).toContainText('от maria@test.bg');
    await expect(items.nth(1)).toContainText('Процедури');
    await expect(items.nth(2)).toContainText('от извън админа (база данни)');
    expect(rpc(calls, 'admin_list_history').at(-1)!.body).toEqual({
      p_section: null,
      p_before: null,
      p_limit: 30,
    });
    await expect(page.locator('[data-history-more]')).toBeHidden();

    const results = await new AxeBuilder({ page })
      .include('#history')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    await expectNoHorizontalScroll(page);
  });

  test('shows what a change did and puts the section back after a second click', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#history');
    const item = page.locator('#history .history-item').nth(1);
    const open = item.getByRole('button', { name: 'Какво е променено' });
    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    await expect(item.locator('.history-item__changes li')).toHaveText([
      '„Hairstroke“: текстът е изтрит, снимки (2 → 0), блокове с текст (1 → 0)',
    ]);
    expect(rpc(calls, 'admin_history_entry').at(-1)!.body).toEqual({ p_id: 40 });

    const restore = item.getByRole('button', { name: 'Върни както беше преди тази промяна' });
    await restore.click();
    await expect(item.getByRole('button', { name: 'Сигурна ли си? Натисни пак' })).toBeVisible();
    expect(rpc(calls, 'admin_restore_history')).toHaveLength(0);
    await item.getByRole('button', { name: 'Сигурна ли си? Натисни пак' }).click();

    // the page reloads (all editors get the restored content) and says what was put back
    await expect(page.locator('#history [data-form-status]')).toHaveText(
      'Раздел „Процедури“ е върнат както беше преди промяната. Връщането също е записано тук, така че може да се отмени.',
    );
    expect(rpc(calls, 'admin_restore_history').at(-1)!.body).toEqual({ p_id: 40 });
    await expect(page.locator('#history .history-item')).toHaveCount(3);

    // closing hides the details again
    await page
      .locator('#history .history-item')
      .nth(0)
      .getByRole('button', { name: 'Какво е променено' })
      .click();
    await expect(
      page.locator('#history .history-item').nth(0).locator('.history-item__changes li'),
    ).toHaveText(['Група „Вежди“ → „Перманентен грим“', '„Микроблейдинг“: описанието е добавено']);
    await page
      .locator('#history .history-item')
      .nth(0)
      .getByRole('button', { name: 'Какво е променено' })
      .click();
    await expect(
      page.locator('#history .history-item').nth(0).locator('.history-item__body'),
    ).toBeHidden();
  });

  test('a failed restore is explained and nothing reloads', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/admin_restore_history')
          ? dbError(403, 'admin_only', '42501')
          : undefined,
    });
    await page.goto('/account.html#history');
    const item = page.locator('#history .history-item').nth(2);
    await item.getByRole('button', { name: 'Какво е променено' }).click();
    await expect(item.locator('.history-item__changes li')).toHaveText([
      'Изтрит въпрос „Боли ли?“',
    ]);
    await item.getByRole('button', { name: 'Върни както беше преди тази промяна' }).click();
    await item.getByRole('button', { name: 'Сигурна ли си? Натисни пак' }).click();
    await expect(page.locator('#history [data-form-status]')).toHaveText(
      'Не можа да се върне. Нямаш права за това действие.',
    );
    await expect(
      item.getByRole('button', { name: 'Върни както беше преди тази промяна' }),
    ).toBeEnabled();
  });

  test('filters by section and loads older changes page by page', async ({ page }) => {
    const page1 = Array.from({ length: 30 }, (_, i) => ({
      id: 100 - i,
      section: 'procedures',
      changedAt: '2026-12-15T10:00:00Z',
      by: 'maria@test.bg',
    }));
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path, body }) =>
        path.startsWith('/rest/v1/rpc/admin_list_history') && body?.p_section === 'procedures'
          ? { status: 200, body: body.p_before ? demoHistory().slice(1, 2) : page1 }
          : undefined,
    });
    await page.goto('/account.html#history');
    await expect(page.locator('#history .history-item')).toHaveCount(3);

    await page.locator('#history').getByLabel('Раздел').selectOption({ label: 'Процедури' });
    await expect(page.locator('#history .history-item')).toHaveCount(30);
    const more = page.getByRole('button', { name: 'Покажи по-стари промени' });
    await more.click();
    await expect(page.locator('#history .history-item')).toHaveCount(31);
    expect(rpc(calls, 'admin_list_history').at(-1)!.body).toEqual({
      p_section: 'procedures',
      p_before: 71,
      p_limit: 30,
    });
    await expect(more).toBeHidden();
  });

  test('an empty history and a failed load are explained', async ({ page }) => {
    let fail = false;
    await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/admin_list_history')
          ? fail
            ? dbError(500, 'boom', 'XX000')
            : { status: 200, body: [] }
          : undefined,
    });
    await page.goto('/account.html#history');
    await expect(page.locator('[data-history-empty]')).toHaveText(
      'Още няма записани промени. Отсега нататък всяка промяна ще се вижда тук.',
    );
    fail = true;
    await page.locator('#history').getByLabel('Раздел').selectOption({ label: 'Отзиви' });
    await expect(page.locator('#history [data-form-status]')).toContainText(
      'Историята не можа да се зареди.',
    );
  });
});
