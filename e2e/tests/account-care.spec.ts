import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  CLIENT,
  dbError,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  sofiaIso,
  studioDay,
  test,
  type SupabaseCall,
} from './fixtures';

// Client care in "Моят профил" (history, last procedure, correction reminder, preferences) and
// the admin's "Проведени процедури", against a mocked Supabase. Permissions are tested in
// supabase/tests/client_care.test.sql, the reminder rules in frontend/test/client-care.test.ts.

const NOTES = 'Форма: мека дъга, пигмент топъл кафяв.\nПървите 7 дни без грим и сауна.';

function careBookings() {
  return [
    {
      id: 21,
      starts_at: sofiaIso(studioDay(6), '13:00'),
      service: 'consultation',
      note: '',
      status: 'confirmed',
      created_at: '2026-11-30T10:00:00Z',
      procedure_notes: '',
      completed_at: null,
    },
    {
      id: 20,
      starts_at: sofiaIso(studioDay(-30), '10:30'),
      service: 'microblading',
      note: 'Първа процедура',
      status: 'completed',
      created_at: '2026-10-01T10:00:00Z',
      procedure_notes: NOTES,
      completed_at: '2026-10-31T12:00:00Z',
    },
    {
      id: 19,
      starts_at: sofiaIso(studioDay(-40), '09:00'),
      service: 'consultation',
      note: '',
      status: 'completed',
      created_at: '2026-10-01T10:00:00Z',
      procedure_notes: '',
      completed_at: '2026-10-21T12:00:00Z',
    },
    {
      id: 18,
      starts_at: sofiaIso(studioDay(-45), '09:00'),
      service: 'eyeliner',
      note: '',
      status: 'cancelled',
      created_at: '2026-10-01T10:00:00Z',
      procedure_notes: '',
      completed_at: null,
    },
  ];
}

const SAVED_PREFS = {
  brow_shape: 'soft-arch',
  color_tone: 'medium',
  preferred_time: 'morning',
  contact_channel: 'viber',
  allergies: 'Алергия към никел',
  notes: '',
  reminders: true,
};

const calls = (all: SupabaseCall[], path: string, method?: string) =>
  all.filter((c) => c.path.startsWith(path) && (!method || c.method === method));

async function mockClient(
  page: import('@playwright/test').Page,
  { bookings = careBookings(), prefs = [SAVED_PREFS] as unknown[] } = {},
) {
  await signInAs(page, CLIENT);
  return mockSupabase(page, {
    user: CLIENT,
    handler: ({ path, method }) => {
      if (path.startsWith('/rest/v1/rpc/my_bookings')) return { status: 200, body: bookings };
      if (path.startsWith('/rest/v1/client_preferences') && method === 'GET')
        return { status: 200, body: prefs };
      return undefined;
    },
  });
}

test.describe('client care', () => {
  test('shows the correction reminder, last procedure and history', async ({ page }) => {
    await mockClient(page);
    await page.goto('/account.html');

    // correction reminder: microblading 30 days ago → inside the 4–6 week window
    const reminder = page.locator('[data-care-reminder]');
    await expect(reminder).toBeVisible();
    await expect(reminder).toHaveAttribute('data-kind', 'correction-due');
    await expect(reminder.getByRole('heading', { level: 2 })).toHaveText('Време е за корекция');
    await expect(reminder.getByRole('link', { name: 'Запази час за корекция' })).toHaveAttribute(
      'href',
      '/?service=correction#booking',
    );

    // upcoming: the future consultation only
    const upcoming = page.locator('[data-my-bookings]');
    await expect(upcoming.getByRole('heading', { name: 'Предстоящи часове' })).toBeVisible();
    await expect(upcoming.locator('.booking-item')).toHaveCount(1);
    await expect(upcoming.locator('.booking-item')).toContainText('Безплатна консултация');

    // last procedure with Maria's notes
    const last = page.locator('[data-last-procedure]');
    await expect(last.locator('[data-slot="service"]')).toHaveText('Микроблейдинг на вежди');
    await expect(last.locator('[data-slot="notes"]')).toContainText('Форма: мека дъга');
    await expect(last.locator('[data-slot="notes"]')).toContainText('Първите 7 дни');

    // history: 2 completed (newest first), the cancelled one tucked away
    const history = page.locator('[data-history]');
    await expect(history.locator('[data-history-count]')).toHaveText('2 процедури');
    const done = history.locator('[data-history-list] .booking-item');
    await expect(done).toHaveCount(2);
    await expect(done.nth(0)).toContainText('Микроблейдинг');
    await expect(done.nth(0)).toContainText('Бележки: Форма');
    await expect(done.nth(0).locator('.status-badge')).toHaveText('Проведена');
    await expect(done.nth(1)).toContainText('Безплатна консултация');
    await expect(history.locator('[data-history-other] summary')).toContainText('(1)');
  });

  test('the reminder CTA opens the booking form with "Корекция" preselected', async ({ page }) => {
    await mockClient(page);
    await page.goto('/account.html');
    await page.getByRole('link', { name: 'Запази час за корекция' }).click();
    await expect(page).toHaveURL(/\?service=correction#booking$/);
    await expect(page.locator('#bf-service')).toHaveValue('correction');
  });

  test('a correction already booked replaces the CTA with its date', async ({ page }) => {
    const bookings = [
      ...careBookings(),
      {
        id: 22,
        starts_at: sofiaIso(studioDay(4), '15:30'),
        service: 'correction',
        note: '',
        status: 'pending',
        created_at: '2026-11-30T10:00:00Z',
        procedure_notes: '',
        completed_at: null,
      },
    ];
    await mockClient(page, { bookings });
    await page.goto('/account.html');
    const reminder = page.locator('[data-care-reminder]');
    await expect(reminder).toHaveAttribute('data-kind', 'correction-booked');
    await expect(reminder.locator('[data-care-date]')).toContainText('15:30 ч.');
    await expect(reminder.getByRole('link')).toHaveCount(0);
  });

  test('a new client sees empty states and no reminder', async ({ page }) => {
    await mockClient(page, { bookings: [], prefs: [] });
    await page.goto('/account.html');
    await expect(page.locator('[data-my-bookings]')).toContainText('Нямаш предстоящи часове');
    await expect(page.locator('[data-history]')).toContainText('Тук ще виждаш всяка проведена');
    await expect(page.locator('[data-care-reminder]')).toBeHidden();
    await expect(page.locator('[data-last-procedure]')).toBeHidden();
    await expect(page.locator('[data-history-other]')).toBeHidden();
    const form = page.locator('form[data-preferences-form]');
    await expect(form.locator('input[type="radio"]:checked')).toHaveCount(0);
    await expect(form.getByLabel(/Искам напомняне/)).toBeChecked();
  });

  test('loads, edits and saves preferences', async ({ page }) => {
    const all = await mockClient(page);
    await page.goto('/account.html#preferences');
    const form = page.locator('form[data-preferences-form]');
    await expect(form.getByRole('radio', { name: 'Мека дъга' })).toBeChecked();
    await expect(form.getByLabel('Удобно време')).toHaveValue('morning');
    await expect(form.getByLabel(/Алергии/)).toHaveValue('Алергия към никел');

    await form.locator('.slot', { hasText: 'Права' }).click();
    await form.getByLabel('Предпочитана връзка').selectOption('email');
    await form.getByLabel('Други пожелания').fill('  Предпочитам по-естествен ефект  ');
    await form.getByLabel(/Искам напомняне/).uncheck();
    await form.getByRole('button', { name: 'Запази предпочитанията' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText('Предпочитанията са запазени.');

    const saved = calls(all, '/rest/v1/client_preferences', 'POST');
    expect(saved).toHaveLength(1);
    expect(saved[0]!.path).toContain('on_conflict=client_id');
    expect(saved[0]!.body).toEqual({
      client_id: CLIENT.id,
      brow_shape: 'straight',
      color_tone: 'medium',
      preferred_time: 'morning',
      contact_channel: 'email',
      allergies: 'Алергия към никел',
      notes: 'Предпочитам по-естествен ефект',
      reminders: false,
    });
  });

  test('shows a database error in plain Bulgarian', async ({ page }) => {
    await signInAs(page, CLIENT);
    await mockSupabase(page, {
      user: CLIENT,
      handler: ({ path, method }) =>
        path.startsWith('/rest/v1/client_preferences') && method === 'POST'
          ? dbError(400, 'new row violates check constraint', '23514')
          : undefined,
    });
    await page.goto('/account.html');
    const form = page.locator('form[data-preferences-form]');
    await form.getByRole('button', { name: 'Запази предпочитанията' }).click();
    await expect(form.locator('[data-form-status]')).toHaveText('Провери въведените данни.');
  });

  for (const theme of ['light', 'dark'] as const)
    test(`client care has no WCAG 2.1 AA violations and fits the screen (${theme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockClient(page);
      await page.goto('/account.html');
      await expect(page.locator('[data-care-reminder]')).toBeVisible();
      await expect(page.locator('form[data-preferences-form] input[type="radio"]')).toHaveCount(9);
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
});

// ------------------------------------------------------------------------------ admin

function procedures() {
  return [
    {
      booking_id: 31,
      starts_at: sofiaIso(studioDay(-1), '10:30'),
      status: 'confirmed',
      service: 'powder-brows',
      note: '',
      procedure_notes: '',
      completed_at: null as string | null,
      client_name: 'Ана Иванова',
      client_phone: '0888 123 456',
      client_email: 'ana@test.bg',
      client_preferences: { ...SAVED_PREFS },
    },
    {
      booking_id: 30,
      starts_at: sofiaIso(studioDay(-20), '09:00'),
      status: 'completed',
      service: 'microblading',
      note: '',
      procedure_notes: 'Стара бележка',
      completed_at: '2026-11-10T10:00:00Z',
      client_name: 'Боби Петрова',
      client_phone: null,
      client_email: 'bobi@test.bg',
      client_preferences: null,
    },
  ];
}

test.describe('admin: carried-out procedures', () => {
  test('marks a procedure as carried out with notes and edits a note', async ({ page }) => {
    let rows = procedures();
    await signInAs(page, ADMIN);
    const all = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path, body }) => {
        if (path.startsWith('/rest/v1/rpc/admin_procedures')) return { status: 200, body: rows };
        if (path.startsWith('/rest/v1/rpc/admin_complete_booking')) {
          rows = rows.map((r) =>
            r.booking_id === body?.p_booking_id
              ? {
                  ...r,
                  status: 'completed',
                  completed_at: '2026-12-01T10:00:00Z',
                  procedure_notes: String(body?.p_notes ?? ''),
                }
              : r,
          );
          return { status: 200, body: {} };
        }
        return undefined;
      },
    });
    await page.goto('/account.html#procedures');
    const panel = page.locator('[data-admin-procedures]');
    await expect(panel).toBeVisible();
    await expect(page.locator('[data-preferences]')).toBeHidden();
    await expect(panel.locator('[data-todo-count]')).toHaveText('1 час чака отбелязване');

    const todo = panel.locator('.procedure-item[data-booking-id="31"]');
    await expect(todo.locator('.status-badge')).toHaveText('За отбелязване');
    await expect(todo.locator('.client-allergies')).toHaveText('Алергии: Алергия към никел');
    await expect(todo.locator('.client-prefs')).toContainText('Форма: Мека дъга');
    await todo.getByLabel('Бележка за клиентката (по желание)').fill('Пудра, тон 2. Мехлем 7 дни.');
    await todo.getByRole('button', { name: 'Отбележи като проведена' }).click();
    await expect(panel.locator('[data-list-status]')).toHaveText(
      'Процедурата на Ана Иванова е отбелязана като проведена.',
    );
    await expect(panel.locator('[data-todo-count]')).toHaveText('Всичко е отбелязано');
    expect(calls(all, '/rest/v1/rpc/admin_complete_booking')[0]!.body).toEqual({
      p_booking_id: 31,
      p_notes: 'Пудра, тон 2. Мехлем 7 дни.',
    });

    // edit an existing note: "Назад" keeps it, then save a new one
    const done = panel.locator('.procedure-item[data-booking-id="30"]');
    await expect(done).toContainText('Бележка: Стара бележка');
    await done.getByRole('button', { name: 'Редактирай бележката' }).click();
    const area = done.getByLabel('Бележка за клиентката (по желание)');
    await expect(area).toBeFocused();
    await expect(area).toHaveValue('Стара бележка');
    await done.getByRole('button', { name: 'Назад' }).click();
    await expect(done.getByRole('button', { name: 'Редактирай бележката' })).toBeFocused();
    expect(calls(all, '/rest/v1/rpc/admin_complete_booking')).toHaveLength(1);

    await done.getByRole('button', { name: 'Редактирай бележката' }).click();
    await done.getByLabel('Бележка за клиентката (по желание)').fill('Нова бележка');
    await done.getByRole('button', { name: 'Запази бележката' }).click();
    await expect(panel.locator('[data-list-status]')).toHaveText(
      'Бележката за Боби Петрова е обновена.',
    );
    await expect(panel.locator('.procedure-item[data-booking-id="30"]')).toContainText(
      'Бележка: Нова бележка',
    );
  });

  test('a booking that has not started yet cannot be marked (database error)', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) => {
        if (path.startsWith('/rest/v1/rpc/admin_procedures'))
          return { status: 200, body: procedures().slice(0, 1) };
        if (path.startsWith('/rest/v1/rpc/admin_complete_booking'))
          return dbError(400, 'not_started_yet');
        return undefined;
      },
    });
    await page.goto('/account.html');
    const panel = page.locator('[data-admin-procedures]');
    await panel.getByRole('button', { name: 'Отбележи като проведена' }).click();
    await expect(panel.locator('[data-list-status]')).toContainText('още не е започнала');
  });

  test('empty state', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(page.locator('[data-admin-procedures]')).toContainText('Още няма минали часове');
  });

  for (const theme of ['light', 'dark'] as const)
    test(`procedures panel has no WCAG 2.1 AA violations and fits the screen (${theme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await signInAs(page, ADMIN);
      await mockSupabase(page, {
        user: ADMIN,
        handler: ({ path }) =>
          path.startsWith('/rest/v1/rpc/admin_procedures')
            ? { status: 200, body: procedures() }
            : undefined,
      });
      await page.goto('/account.html');
      await expect(page.locator('.procedure-item')).toHaveCount(2);
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
});
