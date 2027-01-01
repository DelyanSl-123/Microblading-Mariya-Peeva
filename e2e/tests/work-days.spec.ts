import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import {
  ADMIN,
  SUPABASE_URL,
  dbError,
  demoOpenHours,
  demoWorkDays,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  studioDay,
  test,
  type SupabaseCall,
} from './fixtures';

// Work days and their hours: visitors pick a free hour and ask for it, the admin opens the hours.
// Database rules are covered by supabase/tests/work_days.test.sql and appointments.test.sql.

const routeOpenHours = (page: Page, body: unknown, status = 200) =>
  page.route(`${SUPABASE_URL}/rest/v1/rpc/list_open_hours`, (route) =>
    route.fulfill({
      status,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

/** Pages the calendar to the month of `date` (at most two months ahead) and returns the day. */
async function dayIn(card: Locator, date: string): Promise<Locator> {
  const cell = card.locator(`[data-date="${date}"]`);
  const months =
    Number(date.slice(0, 4)) * 12 +
    Number(date.slice(5, 7)) -
    (Number(studioDay(0).slice(0, 4)) * 12 + Number(studioDay(0).slice(5, 7)));
  while ((await card.locator('[data-cal-prev]').isEnabled()) && !(await cell.count()))
    await card.locator('[data-cal-prev]').click();
  if (!(await cell.count()))
    for (let i = 0; i < months; i++) await card.locator('[data-cal-next]').click();
  return cell;
}

const [FIRST, SECOND, FULL] = demoWorkDays() as [string, string, string];
const axe = (page: Page) =>
  new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);

test.describe('home page: booking an hour', () => {
  const isBook = (c: SupabaseCall) => c.path.endsWith('/rpc/book_appointment');

  async function openForm(page: Page) {
    await page.goto('/#booking');
    const card = page.locator('.work-days');
    await (await dayIn(card, FIRST)).click();
    await card.getByRole('button', { name: '14:00' }).click();
    await card.getByRole('button', { name: 'Запази час' }).click();
    const dialog = page.getByRole('dialog', { name: 'Запази час' });
    await expect(dialog).toBeVisible();
    return { card, dialog };
  }
  async function fill(dialog: Locator) {
    await dialog.getByLabel('Име и фамилия').fill('Ана Иванова');
    await dialog.getByLabel('Телефон').fill('0888 123 456');
    await dialog.getByLabel('Имейл').fill('ana@test.bg');
  }

  test('day → hour → form → green message, and the hour is no longer free', async ({ page }) => {
    let open = demoOpenHours();
    const calls = await mockSupabase(page, {
      handler: (c) => {
        if (c.path.endsWith('/list_open_hours')) return { status: 200, body: open };
        if (!isBook(c)) return undefined;
        open = open.map((d) =>
          d.day === c.body!.p_day
            ? { ...d, hours: d.hours.filter((h) => h !== c.body!.p_hour) }
            : d,
        );
        return { status: 204 };
      },
    });
    await page.goto('/#booking');
    const card = page.locator('.work-days');
    await expect(card.getByRole('heading', { name: 'Кога работя' })).toBeVisible();
    await expect(card.locator('[data-hour-picker]')).toBeHidden();
    // only the work days can be pressed
    const pressable = await card.locator('.cal__days button').count();
    expect(pressable).toBe(
      demoWorkDays().filter((d) => d.startsWith(studioDay(0).slice(0, 7))).length,
    );

    const { dialog } = await openForm(page);
    await fill(dialog);
    const procedure = dialog.getByLabel('Процедура');
    await expect(procedure).toHaveValue(''); // optional
    await procedure.selectOption('PhiBrows микроблейдинг');
    await dialog.getByRole('button', { name: 'Запази час' }).click();

    await expect(dialog).toBeHidden();
    const toast = page.locator('.toast--success');
    await expect(toast).toHaveText(
      /Часът е запазен\. За окончателното му потвърждение ще се свържем с Вас по телефон или Viber\./,
    );
    await expect(card.locator('[data-work-status]')).toContainText('14:00 ч. е запазен');
    expect(calls.filter(isBook).map((c) => c.body)).toEqual([
      {
        p_day: FIRST,
        p_hour: 14,
        p_name: 'Ана Иванова',
        p_phone: '0888 123 456',
        p_email: 'ana@test.bg',
        p_website: '',
        p_procedure: 'PhiBrows микроблейдинг',
      },
    ]);
    await (await dayIn(card, FIRST)).click();
    await expect(card.locator('.hour:enabled')).toHaveText(['10:00', '11:00', '18:00']);
  });

  test('the button appears only after an hour is picked; another day starts over', async ({
    page,
  }) => {
    await page.goto('/#booking');
    const card = page.locator('.work-days');
    const book = card.getByRole('button', { name: 'Запази час' });
    await (await dayIn(card, FIRST)).click();
    // every hour of the day is shown, only the free ones can be pressed
    await expect(card.locator('.hour')).toHaveText(
      [10, 11, 12, 13, 14, 15, 16, 17, 18].map((h) => `${h}:00`),
    );
    await expect(card.locator('.hour:enabled')).toHaveText(['10:00', '11:00', '14:00', '18:00']);
    await expect(card).toContainText('Задрасканите часове не са свободни.');
    await expect(book).toBeHidden();
    await card.getByRole('button', { name: '10:00' }).click();
    await expect(book).toBeVisible();
    await (await dayIn(card, SECOND)).click();
    await expect(book).toBeHidden();
    await (await dayIn(card, FULL)).click();
    await expect(card).toContainText('Няма свободни часове онлайн за този ден');
    await expect(card.locator('.hour:disabled')).toHaveCount(9);
  });

  test('explains missing and wrong fields and sends nothing', async ({ page }) => {
    const calls = await mockSupabase(page);
    const { dialog } = await openForm(page);
    const submit = dialog.getByRole('button', { name: 'Запази час' });
    await submit.click();
    await expect(dialog.getByText('Въведи име и фамилия.')).toBeVisible();
    await expect(dialog.getByText('Въведи телефон.')).toBeVisible();
    await expect(dialog.getByText('Въведи имейл.')).toBeVisible();
    await expect(dialog.getByLabel('Име и фамилия')).toBeFocused();
    await dialog.getByLabel('Име и фамилия').fill('Ана');
    await dialog.getByLabel('Телефон').fill('123');
    await dialog.getByLabel('Имейл').fill('ana@');
    await submit.click();
    await expect(dialog.getByText('Въведи и фамилията си.')).toBeVisible();
    await expect(dialog.getByText(/валиден телефон/)).toBeVisible();
    await expect(dialog.getByText(/валиден имейл/)).toBeVisible();
    expect(calls.filter(isBook)).toHaveLength(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('an hour taken meanwhile keeps what was typed and refreshes the hours', async ({ page }) => {
    let open = demoOpenHours();
    await mockSupabase(page, {
      handler: (c) => {
        if (c.path.endsWith('/list_open_hours')) return { status: 200, body: open };
        if (!isBook(c)) return undefined;
        open = open.map((d) => ({ ...d, hours: d.hours.filter((h) => h !== 14) }));
        return dbError(400, 'hour_taken');
      },
    });
    const { card, dialog } = await openForm(page);
    await fill(dialog);
    await dialog.getByRole('button', { name: 'Запази час' }).click();
    await expect(dialog.getByRole('alert')).toContainText('току-що беше зает');
    await dialog.getByRole('button', { name: 'Назад' }).click();
    await expect(card.locator('.hour:enabled')).toHaveText(['10:00', '11:00', '18:00']);
    await card.getByRole('button', { name: '18:00' }).click();
    await card.getByRole('button', { name: 'Запази час' }).click();
    await expect(dialog.getByLabel('Име и фамилия')).toHaveValue('Ана Иванова');
    await expect(dialog.getByRole('alert')).toBeHidden();
  });

  test('the free hours are read anonymously and the next months can be paged', async ({ page }) => {
    const req = page.waitForRequest(/rpc\/list_open_hours/);
    await page.goto('/#booking');
    expect((await req).headers()['authorization'] ?? '').not.toMatch(/Bearer ey/);
    const card = page.locator('.work-days');
    const next = card.locator('[data-cal-next]');
    await expect(card.locator('[data-cal-prev]')).toBeDisabled();
    for (let i = 0; i < 5; i++) await next.click();
    await expect(next).toBeDisabled(); // five months ahead at most
  });

  test('no work days and a load error are explained; the phone still works', async ({ page }) => {
    await routeOpenHours(page, []);
    await page.goto('/#booking');
    const status = page.locator('[data-work-status]');
    await expect(status).toContainText('Все още няма отбелязани работни дни.');
    await routeOpenHours(page, { message: 'boom' }, 500);
    await page.reload();
    await expect(status).toHaveAttribute('data-kind', 'error');
    await expect(status).toContainText('Можеш да се обадиш директно.');
    await expect(page.getByRole('link', { name: 'Обади се: +359 894 434 053' })).toHaveAttribute(
      'href',
      'tel:+359894434053',
    );
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      const { dialog } = await openForm(page);
      await dialog.getByRole('button', { name: 'Запази час' }).click();
      const inDialog = await axe(page).include('[data-booking-dialog]').analyze();
      expect(inDialog.violations.map((v) => v.id)).toEqual([]);
      await expectNoHorizontalScroll(page);
      await page.keyboard.press('Escape');
      const results = await axe(page).include('#booking').analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });
});

test.describe('admin page: "Работни дни"', () => {
  const setCalls = (calls: SupabaseCall[]) =>
    calls.filter((c) => c.path.endsWith('/rpc/admin_set_work_hours')).map((c) => c.body);

  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  async function open(page: Page, refuse?: string) {
    let saved = demoWorkDays().map((day, i) => ({
      day,
      hours: [10, 11, 12],
      booked: i === 0 ? [12] : [],
    }));
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: (c) => {
        if (c.path.endsWith('/admin_work_hours')) return { status: 200, body: saved };
        if (!c.path.endsWith('/admin_set_work_hours')) return undefined;
        if (refuse) return dbError(400, refuse);
        const { p_days, p_hours } = c.body as { p_days: string[]; p_hours: number[] };
        saved = saved.filter((d) => !p_days.includes(d.day));
        if (p_hours.length)
          saved.push(...p_days.map((day) => ({ day, hours: p_hours, booked: [] as number[] })));
        return { status: 204 };
      },
    });
    await page.goto('/account.html');
    const panel = page.locator('[data-admin-work-days]');
    await expect(panel.locator('[data-work-count]')).not.toBeEmpty();
    return { calls, panel };
  }

  test('a day shows the hours 10:00–18:00 next to the calendar; they are saved together', async ({
    page,
  }) => {
    const { calls, panel } = await open(page);
    await expect(panel.locator('[data-day-editor]')).toBeHidden();
    const date = studioDay(4); // not a work day yet
    await (await dayIn(panel, date)).click();
    const hours = panel.locator('.hour');
    await expect(hours).toHaveText([10, 11, 12, 13, 14, 15, 16, 17, 18].map((h) => `${h}:00`));
    await expect(panel.locator('.hour[aria-pressed="true"]')).toHaveCount(0);
    if ((page.viewportSize()?.width ?? 0) > 900) {
      const cal = (await panel.locator('[data-admin-calendar]').boundingBox())!;
      const box = (await panel.locator('[data-day-hours]').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(cal.x + cal.width);
    }

    await panel.getByRole('button', { name: 'Запази работните часове' }).click();
    await expect(page.locator('.toast--error')).toContainText('Избери поне един час.');
    expect(setCalls(calls)).toHaveLength(0);

    await panel.getByRole('button', { name: '10:00' }).click();
    await panel.getByRole('button', { name: '15:00' }).click();
    expect(setCalls(calls)).toHaveLength(0); // nothing before "Запази"
    await panel.getByRole('button', { name: 'Запази работните часове' }).click();
    await expect(page.locator('.toast--success')).toContainText('10:00, 15:00');
    expect(setCalls(calls)).toEqual([{ p_days: [date], p_hours: [10, 15] }]);
    await expect(panel.locator(`[data-date="${date}"]`)).toHaveClass(/is-work/);
  });

  test('a booked hour is locked; leaving unsaved hours asks first', async ({ page }) => {
    const { calls, panel } = await open(page);
    await (await dayIn(panel, FIRST)).click();
    const booked = panel.locator('.hour[data-hour="12"]');
    await expect(booked).toBeDisabled();
    await expect(booked).toContainText('запазен');
    // requests are answered only in the other section
    await expect(panel.getByRole('button', { name: /Потвърди|Откажи/ })).toHaveCount(0);
    await expect(panel.getByRole('link', { name: 'Запазени часове' })).toHaveAttribute(
      'href',
      '#appointments',
    );
    await panel.getByRole('button', { name: '10:00' }).click();
    await (await dayIn(panel, SECOND)).click();
    const ask = page.getByRole('dialog', { name: 'Незапазени часове' });
    await ask.getByRole('button', { name: 'Остани на деня' }).click();
    await expect(panel.locator('.hour[data-hour="10"]')).toHaveAttribute('aria-pressed', 'false');
    await (await dayIn(panel, SECOND)).click();
    await ask.getByRole('button', { name: 'Продължи без запазване' }).click();
    await expect(panel.locator('.hour[aria-pressed="true"]')).toHaveCount(3);
    expect(setCalls(calls)).toHaveLength(0);
  });

  test('a work day is removed after a question', async ({ page }) => {
    const { calls, panel } = await open(page);
    await (await dayIn(panel, SECOND)).click();
    await panel.getByRole('button', { name: 'Направи деня почивен' }).click();
    const ask = page.getByRole('dialog', { name: 'Почивен ден' });
    await ask.getByRole('button', { name: 'Назад' }).click();
    expect(setCalls(calls)).toHaveLength(0);
    await panel.getByRole('button', { name: 'Направи деня почивен' }).click();
    await ask.getByRole('button', { name: 'Да, направи го почивен' }).click();
    await expect(page.locator('.toast--success')).toContainText('вече не е работен ден');
    expect(setCalls(calls)).toEqual([{ p_days: [SECOND], p_hours: [] }]);
    await expect(panel.locator(`[data-date="${SECOND}"]`)).not.toHaveClass(/is-work/);
  });

  test('marks Monday–Saturday of a month and clears it with a second click', async ({ page }) => {
    const { calls, panel } = await open(page);
    await panel.locator('[data-cal-next]').click();
    await panel.locator('[data-cal-next]').click(); // every day is free and in the future
    await panel.getByRole('button', { name: 'Отвори Пн – Сб' }).click();
    await expect(page.locator('.toast--success')).toContainText('от 10:00 до 18:00');
    const body = setCalls(calls)[0] as { p_days: string[]; p_hours: number[] };
    expect(body.p_hours).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(body.p_days.length).toBeGreaterThanOrEqual(23);
    expect(body.p_days.every((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0)).toBe(true);
    await expect(panel.locator('.cal__day.is-work')).toHaveCount(body.p_days.length);

    const clear = panel.locator('[data-clear-month]');
    await clear.click();
    await expect(clear).toHaveText(/Махни \d+ работни дни\?/);
    expect(setCalls(calls)).toHaveLength(1);
    await clear.click();
    await expect(panel.locator('.cal__day.is-work')).toHaveCount(0);
    expect(setCalls(calls)[1]).toMatchObject({ p_hours: [] });
  });

  test('a refused change is explained in Bulgarian and the choice stays', async ({ page }) => {
    const { panel } = await open(page, 'has_bookings');
    await (await dayIn(panel, SECOND)).click();
    await panel.getByRole('button', { name: '10:00' }).click();
    await panel.getByRole('button', { name: 'Запази работните часове' }).click();
    await expect(page.locator('.toast--error')).toContainText('има запазени часове');
    await expect(panel.locator('.hour[data-hour="10"]')).toHaveAttribute('aria-pressed', 'false');
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      const { panel } = await open(page);
      await (await dayIn(panel, FIRST)).click();
      const results = await axe(page).analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});
