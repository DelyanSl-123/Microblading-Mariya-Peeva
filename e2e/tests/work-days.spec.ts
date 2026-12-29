import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  SUPABASE_URL,
  dbError,
  demoWorkDays,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  studioDay,
  test,
  type SupabaseCall,
} from './fixtures';

// Phone-only booking: visitors see the days Maria works, the admin marks them.
// Database rules are covered by supabase/tests/work_days.test.sql.

const routeWorkDays = (page: import('@playwright/test').Page, body: unknown, status = 200) =>
  page.route(`${SUPABASE_URL}/rest/v1/rpc/list_work_days`, (route) =>
    route.fulfill({
      status,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

/** Work days the calendar shows in the current month (the rest are after paging). */
const thisMonth = () => demoWorkDays().filter((d) => d.startsWith(studioDay(0).slice(0, 7)));

test.describe('home page: "Кога работя"', () => {
  test('shows the work days and a call button, and nothing to book online', async ({ page }) => {
    await page.goto('/#booking');
    const card = page.locator('.work-days');
    await expect(card.getByRole('heading', { name: 'Кога работя' })).toBeVisible();
    await expect(card).toContainText('Час се запазва само по телефона');
    const work = card.locator('.cal__day.is-work');
    await expect(work).toHaveCount(thisMonth().length);
    for (const d of thisMonth())
      await expect(card.locator(`.cal__day.is-work[data-date="${d}"]`)).toContainText(
        'работен ден',
      );
    // Read-only: no day can be clicked, and there is no form.
    await expect(card.locator('.cal__days button')).toHaveCount(0);
    await expect(page.locator('#booking form, #booking input, #booking select')).toHaveCount(0);
    await expect(card.getByRole('link', { name: 'Обади се: +359 894 434 053' })).toHaveAttribute(
      'href',
      'tel:+359894434053',
    );
  });

  test('the request is anonymous and the next months can be paged', async ({ page }) => {
    const req = page.waitForRequest(/rpc\/list_work_days/);
    await page.goto('/#booking');
    const r = await req;
    expect(r.method()).toBe('POST');
    expect(r.headers()['authorization'] ?? '').not.toMatch(/Bearer ey/);

    const card = page.locator('.work-days');
    const prev = card.locator('[data-cal-prev]');
    const next = card.locator('[data-cal-next]');
    await expect(prev).toBeDisabled();
    const before = await card.locator('[data-cal-title]').textContent();
    await next.click();
    await expect(card.locator('[data-cal-title]')).not.toHaveText(before!);
    await expect(prev).toBeEnabled();
    for (let i = 0; i < 4; i++) await next.click();
    await expect(next).toBeDisabled(); // five months ahead at most
  });

  test('a month without marked days and an empty calendar are explained', async ({ page }) => {
    await routeWorkDays(page, []);
    await page.goto('/#booking');
    await expect(page.locator('[data-work-status]')).toHaveText(
      'Все още няма отбелязани работни дни. Обади се – ще намерим удобен ден.',
    );
  });

  test('a load error is shown and the call button still works', async ({ page }) => {
    await routeWorkDays(page, { message: 'boom' }, 500);
    await page.goto('/#booking');
    const status = page.locator('[data-work-status]');
    await expect(status).toHaveAttribute('data-kind', 'error');
    await expect(status).toContainText('Можеш да се обадиш директно.');
    await expect(page.locator('[data-call-button]')).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/#booking');
      await expect(page.locator('.cal__day.is-work').first()).toBeAttached();
      const results = await new AxeBuilder({ page })
        .include('#booking')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});

test.describe('admin page: "Работни дни"', () => {
  const setCalls = (calls: SupabaseCall[]) =>
    calls.filter((c) => c.path.startsWith('/rest/v1/rpc/admin_set_work_days'));

  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('switches a day on and off', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    const panel = page.locator('[data-admin-work-days]');
    await expect(panel.getByRole('heading', { name: 'Работни дни' })).toBeVisible();

    const marked = panel.locator(`[data-date="${thisMonth()[0] ?? studioDay(1)}"]`);
    if (thisMonth().length) await expect(marked).toHaveAttribute('aria-pressed', 'true');

    // Pick a future day of this month that is not marked (or page on if the month is over).
    const free = panel.locator('.cal__day.is-editable[aria-pressed="false"]').first();
    const date = (await free.getAttribute('data-date'))!;
    await free.click();
    await expect(panel.locator(`[data-date="${date}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('[data-form-status]')).toContainText('отбелязан като работен ден');
    expect(setCalls(calls).at(-1)!.body).toEqual({ p_days: [date], p_working: true });

    await panel.locator(`[data-date="${date}"]`).click();
    await expect(panel.locator(`[data-date="${date}"]`)).toHaveAttribute('aria-pressed', 'false');
    await expect(panel.locator('[data-form-status]')).toContainText('вече не е работен ден');
    expect(setCalls(calls).at(-1)!.body).toEqual({ p_days: [date], p_working: false });
  });

  test('marks Monday–Saturday of a month and clears it with a second click', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    const panel = page.locator('[data-admin-work-days]');
    await expect(panel.locator('.cal__day.is-editable').first()).toBeVisible();
    await panel.locator('[data-cal-next]').click(); // next month: every day is in the future

    await panel.getByRole('button', { name: 'Отбележи Пн – Сб' }).click();
    const body = setCalls(calls).at(-1)!.body!;
    const days = body.p_days as string[];
    expect(body.p_working).toBe(true);
    // Every Monday–Saturday of that month, except the demo days that are marked already.
    const month = days[0]!.slice(0, 7);
    const expected = Array.from(
      { length: 31 },
      (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
    )
      .filter((d) => {
        const t = new Date(`${d}T12:00:00Z`);
        return t.toISOString().slice(0, 7) === month && t.getUTCDay() !== 0;
      })
      .filter((d) => !demoWorkDays().includes(d));
    expect([...days].sort()).toEqual(expected);
    await expect(panel.locator('[data-work-count]')).toContainText(/работни дни/);
    // late in a month some of the demo days are already in the next one and are not sent again
    const marked = new Set([
      ...days,
      ...demoWorkDays().filter((d) => d.slice(0, 7) === days[0]!.slice(0, 7)),
    ]);
    await expect(panel.locator('.cal__day[aria-pressed="true"]')).toHaveCount(marked.size);

    const clear = panel.locator('[data-clear-month]');
    await clear.click();
    await expect(clear).toHaveText(/Махни \d+ работни дни\?/);
    expect(setCalls(calls)).toHaveLength(1); // nothing cleared yet
    await clear.click();
    await expect(panel.locator('.cal__day[aria-pressed="true"]')).toHaveCount(0);
    expect(setCalls(calls).at(-1)!.body).toMatchObject({ p_working: false });
    await expect(panel.locator('[data-work-count]')).toContainText('няма работни дни');
  });

  test('a refused change is undone and explained in Bulgarian', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/rest/v1/rpc/admin_set_work_days')
          ? dbError(403, 'admin_only', '42501')
          : undefined,
    });
    await page.goto('/account.html');
    const panel = page.locator('[data-admin-work-days]');
    const free = panel.locator('.cal__day.is-editable[aria-pressed="false"]').first();
    const date = (await free.getAttribute('data-date'))!;
    await free.click();
    await expect(panel.locator('[data-form-status]')).toHaveText('Нямаш права за това действие.');
    await expect(panel.locator(`[data-date="${date}"]`)).toHaveAttribute('aria-pressed', 'false');
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await mockSupabase(page, { user: ADMIN });
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/account.html');
      await expect(page.locator('.cal__day.is-editable').first()).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});
