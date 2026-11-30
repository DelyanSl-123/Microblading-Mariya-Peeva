import {
  CLIENT,
  dbError,
  demoFreeSlots,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  SUPABASE_URL,
  test,
} from './fixtures';
import type { Page } from '@playwright/test';

// Booking on the home page against a mocked Supabase. The database rules (who may book,
// double booking, RLS) are covered by supabase/tests/bookings.test.sql.

async function pickFirstSlot(page: Page, timeIndex = 0) {
  await page.goto('/#booking');
  const day = page.locator('.cal__day.is-free').first();
  await expect(day).toBeVisible();
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  const times = page.locator('[data-slots] .slot');
  await expect(times).toHaveCount(3);
  await times.nth(timeIndex).click();
}

test.describe('Public calendar', () => {
  test('anyone sees the days with free slots and their times', async ({ page }) => {
    await page.goto('/#booking');
    const days = page.locator('.cal__day.is-free');
    await expect(days.first()).toBeVisible();
    expect(await days.count()).toBeGreaterThanOrEqual(1);
    await expect(days.first()).toHaveAccessibleName(/– 3 свободни часа$/);
    await days.first().click();
    await expect(page.locator('[data-slots] .slot')).toHaveText(['09:00', '13:00', '15:30']);
    await expectNoHorizontalScroll(page);
  });

  test('the calendar request is anonymous and returns no personal data', async ({ page }) => {
    const req = page.waitForRequest(`${SUPABASE_URL}/rest/v1/rpc/free_slots`);
    await page.goto('/');
    const r = await req;
    expect(r.headers()['authorization']).toBeUndefined();
    expect(r.headers()['apikey']).toMatch(/^sb_publishable_/);
  });

  test('months can be paged and past months are disabled', async ({ page }) => {
    await page.goto('/#booking');
    const title = page.locator('[data-cal-title]');
    await expect(title).not.toHaveText('');
    const prev = page.getByRole('button', { name: 'Предишен месец' });
    const next = page.getByRole('button', { name: 'Следващ месец' });
    const first = (await title.textContent())!;
    await next.click();
    await expect(title).not.toHaveText(first);
    await prev.click();
    await expect(title).toHaveText(first);
    if (await prev.isEnabled()) await prev.click(); // the first free day may be next month
    await expect(prev).toBeDisabled();
  });

  test('the whole booking form is on the home page right away', async ({ page }) => {
    await page.goto('/#booking');
    const form = page.locator('[data-booking-form]');
    await expect(form.getByRole('heading', { name: 'Онлайн записване' })).toBeVisible();
    await expect(form.locator('.cal__day.is-free').first()).toBeVisible();
    await expect(form.locator('[data-slots]')).toContainText('Избери ден от календара');
    await expect(form.getByLabel('Услуга')).toBeVisible();
    await expect(form.getByLabel('Телефон')).toBeVisible();
    await expect(form.getByLabel('Бележка (по желание)')).toBeVisible();
    await expect(form.getByLabel(/приемам Общите условия/i)).toBeVisible();
    await expect(form.getByRole('button', { name: /Влез и изпрати заявка/ })).toBeVisible();
    await expect(form.locator('[data-booking-signin]')).toContainText('нужен профил');
  });

  test('a guest gets validation errors before being sent to sign in', async ({ page }) => {
    await page.goto('/#booking');
    await page.getByRole('button', { name: /Влез и изпрати заявка/ }).click();
    await expect(page.locator('[data-error-for="slot"]')).toHaveText('Моля, избери свободен час.');
    await expect(page.locator('[data-error-for="service"]')).toHaveText('Моля, избери услуга.');
    await expect(page.locator('[data-error-for="phone"]')).toHaveText('Моля, въведи телефон.');
    await expect(page).toHaveURL(/#booking$/);
  });

  test('a guest fills the form, signs in and finds her choices kept', async ({ page }) => {
    await pickFirstSlot(page, 1);
    await page.getByLabel('Услуга').selectOption('combo-brows');
    await page.getByLabel('Телефон').fill('0877 555 666');
    await page.getByLabel('Бележка (по желание)').fill('Имам въпрос');
    await page.getByLabel(/приемам Общите условия/i).check();
    await page.getByRole('button', { name: /Влез и изпрати заявка/ }).click();
    await expect(page).toHaveURL(/login\.html\?next=index\.html%23booking$/);

    // signing in brings her back to index.html#booking
    await signInAs(page, CLIENT);
    const calls = await mockSupabase(page, { user: CLIENT });
    await page.goto('/index.html#booking');
    await expect(page.locator('[data-form-status]')).toContainText('Влезе успешно');
    await expect(page.locator('input[name="slot"]:checked')).toHaveValue(
      String(demoFreeSlots()[1]!.slot_id),
    );
    await expect(page.getByLabel('Услуга')).toHaveValue('combo-brows');
    await expect(page.getByLabel('Телефон')).toHaveValue('0877 555 666');
    await expect(page.getByLabel('Бележка (по желание)')).toHaveValue('Имам въпрос');
    await expect(page.getByLabel(/приемам Общите условия/i)).toBeChecked();
    await page.getByRole('button', { name: /^Изпрати заявка/ }).click();
    await expect(page.locator('[data-booking-success]')).toBeVisible();
    expect(calls.find((c) => c.path.includes('book_slot'))?.body).toMatchObject({
      p_slot_id: demoFreeSlots()[1]!.slot_id,
      p_service: 'combo-brows',
      p_phone: '0877 555 666',
    });
  });

  test('explains when there are no free slots', async ({ page }) => {
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/free_slots`, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
        body: '[]',
      }),
    );
    await page.goto('/#booking');
    await expect(page.locator('[data-calendar-status]')).toContainText('няма свободни часове');
    await expect(page.locator('.cal__day.is-free')).toHaveCount(0);
  });

  test('shows a clear message when the calendar cannot be loaded', async ({ page }) => {
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/free_slots`, (route) =>
      route.abort('internetdisconnected'),
    );
    await page.goto('/#booking');
    await expect(page.locator('[data-calendar-status]')).toContainText('Няма връзка');
  });
});

test.describe('Booking with an account', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, CLIENT);
  });

  test('happy path: a signed-in client requests a slot', async ({ page }) => {
    const calls = await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/book_slot')
          ? { status: 200, body: { id: 55, status: 'pending' } }
          : undefined,
    });
    await pickFirstSlot(page, 0);
    const details = page.locator('[data-booking-details]');
    await expect(details).toBeVisible();
    await expect(page.locator('[data-booking-signin]')).toBeHidden();
    await expect(page.getByRole('button', { name: /^Изпрати заявка/ })).toBeVisible();
    // phone comes from the profile
    await expect(page.getByLabel('Телефон')).toHaveValue(CLIENT.phone!);
    await page.getByLabel('Услуга').selectOption('powder-brows');
    await page.getByLabel('Бележка (по желание)').fill('  Първа процедура  ');
    await page.getByLabel(/приемам Общите условия/i).check();
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();

    const success = page.locator('[data-booking-success]');
    await expect(success).toBeVisible();
    await expect(success).toBeFocused();
    await expect(success).toContainText('09:00 ч.');
    await expect(success).toContainText('чака потвърждение');
    await expect(success.getByRole('link', { name: 'Моите часове' })).toHaveAttribute(
      'href',
      '/account.html#my-bookings',
    );

    const booking = calls.find((c) => c.path.startsWith('/rest/v1/rpc/book_slot'));
    expect(booking?.body).toEqual({
      p_slot_id: demoFreeSlots()[0]!.slot_id,
      p_service: 'powder-brows',
      p_phone: CLIENT.phone,
      p_note: 'Първа процедура',
    });

    await page.getByRole('button', { name: 'Нова заявка' }).click();
    await expect(page.locator('[data-booking-form]')).toBeVisible();
    await expect(page.locator('input[name="slot"]')).toHaveCount(0);
  });

  test('shows validation errors and does not call the database', async ({ page }) => {
    const calls = await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/profiles')
          ? { status: 200, body: { full_name: 'Ана', phone: null, role: 'client' } }
          : undefined,
    });
    await pickFirstSlot(page);
    await page.getByLabel('Бележка (по желание)').fill('я'.repeat(10));
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-error-for="service"]')).toHaveText('Моля, избери услуга.');
    await expect(page.locator('[data-error-for="phone"]')).toHaveText('Моля, въведи телефон.');
    await expect(page.locator('[data-error-for="consent"]')).toContainText('съгласие');
    await expect(page.getByLabel('Услуга')).toBeFocused();
    await page.getByLabel('Телефон').fill('12345');
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-error-for="phone"]')).toContainText('валиден български');
    expect(calls.filter((c) => c.path.includes('book_slot'))).toEqual([]);
  });

  test('a slot taken meanwhile: friendly message and fresh calendar', async ({ page }) => {
    const calls = await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/book_slot') ? dbError(400, 'slot_taken') : undefined,
    });
    await pickFirstSlot(page);
    await page.getByLabel('Услуга').selectOption('microblading');
    await page.getByLabel(/приемам Общите условия/i).check();
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    const status = page.locator('[data-calendar-status]');
    await expect(status).toContainText('току-що беше зает');
    await expect(status).toBeFocused();
    await expect(page.locator('[data-booking-success]')).toBeHidden();
    await expect
      .poll(() => calls.filter((c) => c.path.includes('free_slots')).length)
      .toBeGreaterThanOrEqual(2);
    // the visitor picks another time and continues
    await page.locator('[data-slots] .slot').nth(1).click();
    await expect(status).toHaveText('');
    await expect(page.getByRole('button', { name: /Изпрати заявка/ })).toBeEnabled();
  });

  test('too many active bookings is explained', async ({ page }) => {
    await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/book_slot') ? dbError(400, 'too_many_bookings') : undefined,
    });
    await pickFirstSlot(page);
    await page.getByLabel('Услуга').selectOption('eyeliner');
    await page.getByLabel(/приемам Общите условия/i).check();
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-form-status]')).toContainText('3 активни заявки');
  });
});
