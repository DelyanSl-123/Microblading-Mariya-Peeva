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

// "Моите часове" (client) and "График и заявки" (admin) on the account page, against a mocked
// Supabase. Permissions themselves are tested in supabase/tests/bookings.test.sql.

const day3 = studioDay(3);
const day5 = studioDay(5);

function myBookings() {
  return [
    {
      id: 11,
      starts_at: sofiaIso(day3, '10:30'),
      service: 'microblading',
      note: 'Първа процедура',
      status: 'pending',
      created_at: '2026-11-30T10:00:00Z',
    },
    {
      id: 10,
      starts_at: sofiaIso(day5, '13:00'),
      service: 'aquarelle-lips',
      note: '',
      status: 'confirmed',
      created_at: '2026-11-29T10:00:00Z',
    },
    {
      id: 9,
      starts_at: sofiaIso(studioDay(-20), '09:00'),
      service: 'refresh',
      note: '',
      status: 'cancelled',
      created_at: '2026-11-01T10:00:00Z',
    },
  ];
}

type Row = Record<string, string | number | null>;

/** Applies the admin RPCs to the mocked schedule rows, like the database functions do. */
function applyAdminCall(rows: Row[], path: string, body: Record<string, unknown> | null): Row[] {
  const clearBooking = (r: Row, state: string): Row => ({
    ...r,
    slot_state: state,
    booking_id: null,
    status: null,
    service: null,
    note: null,
    client_name: null,
    client_phone: null,
    client_email: null,
  });
  if (path.startsWith('/rest/v1/rpc/admin_set_booking_status'))
    return rows.map((r) =>
      r.booking_id !== body?.p_booking_id
        ? r
        : body?.p_status === 'cancelled'
          ? clearBooking(r, body?.p_release === false ? 'blocked' : 'open')
          : { ...r, status: String(body?.p_status) },
    );
  if (path.startsWith('/rest/v1/rpc/admin_set_slot_state'))
    return rows.map((r) =>
      r.slot_id === body?.p_slot_id ? { ...r, slot_state: String(body?.p_state) } : r,
    );
  if (path.startsWith('/rest/v1/rpc/admin_delete_slot'))
    return rows.filter((r) => r.slot_id !== body?.p_slot_id);
  return rows;
}

function schedule(): Row[] {
  const free = (id: number, date: string, time: string): Row => ({
    slot_id: id,
    starts_at: sofiaIso(date, time),
    slot_state: 'open',
    booking_id: null,
    status: null,
    service: null,
    note: null,
    client_name: null,
    client_phone: null,
    client_email: null,
    booked_at: null,
  });
  return [
    free(1, day3, '09:00'),
    {
      ...free(2, day3, '10:30'),
      booking_id: 11,
      status: 'pending',
      service: 'microblading',
      note: 'Първа процедура',
      client_name: 'Ана Иванова',
      client_phone: '0888 123 456',
      client_email: 'ana@test.bg',
      booked_at: '2026-11-30T10:00:00Z',
    },
    {
      ...free(3, day5, '13:00'),
      booking_id: 10,
      status: 'confirmed',
      service: 'aquarelle-lips',
      client_name: 'Боби Петрова',
      client_phone: '+359 877 111 222',
      client_email: 'bobi@test.bg',
      booked_at: '2026-11-29T10:00:00Z',
    },
  ];
}

const rpc = (calls: SupabaseCall[], name: string) =>
  calls.filter((c) => c.path.startsWith(`/rest/v1/rpc/${name}`));

test.describe('client: my bookings', () => {
  test('lists her upcoming bookings and cancels a future one', async ({ page }) => {
    let rows = myBookings();
    await signInAs(page, CLIENT);
    const calls = await mockSupabase(page, {
      user: CLIENT,
      handler: ({ path, body }) => {
        if (path.startsWith('/rest/v1/rpc/my_bookings')) return { status: 200, body: rows };
        if (path.startsWith('/rest/v1/rpc/cancel_my_booking')) {
          rows = rows.map((r) => (r.id === body?.p_booking_id ? { ...r, status: 'cancelled' } : r));
          return { status: 200, body: {} };
        }
        return undefined;
      },
    });
    await page.goto('/account.html#my-bookings');
    const panel = page.locator('[data-my-bookings]');
    await expect(panel).toBeVisible();
    await expect(page.locator('[data-admin-schedule]')).toBeHidden();

    // upcoming: only future pending / confirmed, soonest first
    const items = panel.locator('.booking-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('10:30 ч.');
    await expect(items.nth(0)).toContainText('Микроблейдинг');
    await expect(items.nth(0)).toContainText('Първа процедура');
    await expect(items.nth(0).locator('.status-badge')).toHaveText('Чака потвърждение');
    await expect(items.nth(1).locator('.status-badge')).toHaveText('Потвърден');
    // the cancelled one is in the history panel, without a cancel button
    const other = page.locator('[data-history-other]');
    await expect(other.locator('summary')).toContainText('(1)');
    await other.locator('summary').click();
    await expect(other.locator('.booking-item .status-badge')).toHaveText('Отказан');
    await expect(other.getByRole('button')).toHaveCount(0);

    // two-step cancel (no blocking dialog)
    const cancel = items.nth(0).getByRole('button', { name: 'Откажи' });
    await cancel.click();
    await expect(items.nth(0).getByRole('button')).toHaveText('Сигурна ли си? Откажи');
    expect(rpc(calls, 'cancel_my_booking')).toHaveLength(0);
    await items.nth(0).getByRole('button').click();
    await expect(panel.locator('[data-list-status]')).toContainText('Часът е отказан.');
    await expect(items).toHaveCount(1);
    await expect(other.locator('summary')).toContainText('(2)');
    expect(rpc(calls, 'cancel_my_booking')[0]!.body).toEqual({ p_booking_id: 11 });
  });

  test('empty state links to the calendar', async ({ page }) => {
    await signInAs(page, CLIENT);
    await mockSupabase(page, { user: CLIENT });
    await page.goto('/account.html');
    const panel = page.locator('[data-my-bookings]');
    await expect(panel).toContainText('Нямаш предстоящи часове');
    await expect(panel.getByRole('link', { name: 'Избери свободен час' })).toHaveAttribute(
      'href',
      '/#booking',
    );
  });
});

test.describe('admin: schedule and approvals', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('sees slots with client contacts and confirms / cancels / removes', async ({ page }) => {
    let rows = schedule();
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path, body }) => {
        if (path.startsWith('/rest/v1/rpc/admin_schedule')) return { status: 200, body: rows };
        if (
          path.startsWith('/rest/v1/rpc/admin_') &&
          !path.includes('admin_procedures') &&
          !path.includes('admin_vouchers')
        ) {
          rows = applyAdminCall(rows, path, body);
          return { status: 200, body: {} };
        }
        return undefined;
      },
    });
    await page.goto('/account.html#schedule');
    const panel = page.locator('[data-admin-schedule]');
    await expect(panel).toBeVisible();
    await expect(page.locator('[data-my-bookings]')).toBeHidden();
    await expect(panel.locator('[data-pending-count]')).toHaveText('1 заявка чака потвърждение');
    await expect(panel.locator('.schedule-day')).toHaveCount(2);

    const pending = panel.locator('.schedule-row[data-state="pending"]');
    await expect(pending).toContainText('Ана Иванова');
    await expect(pending).toContainText('Микроблейдинг');
    await expect(pending).toContainText('„Първа процедура“');
    await expect(pending.getByRole('link', { name: '0888 123 456' })).toHaveAttribute(
      'href',
      'tel:0888123456',
    );
    await expect(pending.getByRole('link', { name: 'ana@test.bg' })).toHaveAttribute(
      'href',
      'mailto:ana@test.bg',
    );

    // approve
    await pending.getByRole('button', { name: 'Потвърди' }).click();
    await expect(panel.locator('[data-list-status]')).toContainText('10:30 е потвърден');
    await expect(panel.locator('[data-pending-count]')).toHaveText('Няма чакащи заявки');
    expect(rpc(calls, 'admin_set_booking_status')[0]!.body).toEqual({
      p_booking_id: 11,
      p_status: 'confirmed',
    });

    // cancel a confirmed booking: the admin is asked "free or busy?"
    const confirmed = panel.locator('.schedule-row[data-slot-id="3"]');
    await confirmed.getByRole('button', { name: 'Откажи' }).click();
    const question = confirmed.getByRole('group', { name: /Как да се показва след това/ });
    await expect(question).toBeVisible();
    await expect(question.getByRole('button', { name: 'Като свободен' })).toBeFocused();
    // "Назад" keeps the booking
    await question.getByRole('button', { name: 'Назад' }).click();
    await expect(confirmed.getByRole('button', { name: 'Откажи' })).toBeFocused();
    expect(rpc(calls, 'admin_set_booking_status')).toHaveLength(1);
    await confirmed.getByRole('button', { name: 'Откажи' }).click();
    await confirmed.getByRole('button', { name: 'Като зает' }).click();
    await expect(panel.locator('[data-list-status]')).toContainText('часът остава зает');
    expect(rpc(calls, 'admin_set_booking_status')[1]!.body).toEqual({
      p_booking_id: 10,
      p_status: 'cancelled',
      p_release: false,
    });
    const blocked = panel.locator('.schedule-row[data-slot-id="3"]');
    await expect(blocked).toHaveAttribute('data-state', 'blocked');
    await expect(blocked.locator('.status-badge')).toHaveText('Зает');
    // …and can free it later
    await blocked.getByRole('button', { name: 'Освободи' }).click();
    await expect(blocked).toHaveAttribute('data-state', 'free');
    expect(rpc(calls, 'admin_set_slot_state')[0]!.body).toEqual({ p_slot_id: 3, p_state: 'open' });

    // remove a free slot
    const free = panel.locator('.schedule-row[data-slot-id="1"]');
    await free.getByRole('button', { name: 'Премахни' }).click();
    await free.getByRole('button', { name: 'Сигурна ли си? Премахни' }).click();
    await expect(panel.locator('.schedule-row[data-slot-id="1"]')).toHaveCount(0);
    expect(rpc(calls, 'admin_delete_slot')[0]!.body).toEqual({ p_slot_id: 1 });
  });

  test('decides about a confirmed time the client cancelled; marks a free slot busy', async ({
    page,
  }) => {
    let rows: Row[] = schedule().map((r) =>
      r.slot_id === 3
        ? applyAdminCall([r], '/rest/v1/rpc/admin_set_booking_status', {
            p_booking_id: 10,
            p_status: 'cancelled',
          })[0]!
        : r,
    );
    rows = rows.map((r) => (r.slot_id === 3 ? { ...r, slot_state: 'review' } : r));
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path, body }) => {
        if (path.startsWith('/rest/v1/rpc/admin_schedule')) return { status: 200, body: rows };
        if (
          path.startsWith('/rest/v1/rpc/admin_') &&
          !path.includes('admin_procedures') &&
          !path.includes('admin_vouchers')
        ) {
          rows = applyAdminCall(rows, path, body);
          return { status: 200, body: {} };
        }
        return undefined;
      },
    });
    await page.goto('/account.html');
    const panel = page.locator('[data-admin-schedule]');
    await expect(panel.locator('[data-pending-count]')).toHaveText(
      '1 заявка чака потвърждение · 1 отказан час чака решение',
    );
    const review = panel.locator('.schedule-row[data-slot-id="3"]');
    await expect(review).toHaveAttribute('data-state', 'review');
    await expect(review.locator('.status-badge')).toHaveText('Отказан от клиентката');
    await review.getByRole('button', { name: 'Не, остави зает' }).click();
    await expect(review).toHaveAttribute('data-state', 'blocked');
    expect(rpc(calls, 'admin_set_slot_state')[0]!.body).toEqual({
      p_slot_id: 3,
      p_state: 'blocked',
    });

    const open = panel.locator('.schedule-row[data-slot-id="1"]');
    await open.getByRole('button', { name: 'Маркирай зает' }).click();
    await expect(open).toHaveAttribute('data-state', 'blocked');
    await expect(panel.locator('[data-list-status]')).toContainText('маркиран като зает');
  });

  test('adds slots for a date (preset + custom time) and validates the form', async ({ page }) => {
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/admin_add_slots') ? { status: 200, body: 2 } : undefined,
    });
    await page.goto('/account.html');
    const form = page.locator('form[data-add-slots]');
    await expect(form).toBeVisible();
    await expect(page.locator('[data-schedule]')).toContainText('Още няма добавени');

    await form.getByRole('button', { name: 'Добави часовете' }).click();
    await expect(form.locator('[data-error-for="date"]')).toHaveText('Избери дата.');
    await expect(form.locator('[data-error-for="time"]')).toHaveText('Избери поне един час.');
    await expect(form.getByLabel('Дата')).toBeFocused();
    expect(rpc(calls, 'admin_add_slots')).toHaveLength(0);

    await form.getByLabel('Дата').fill(day5);
    await form.locator('.slot', { hasText: '09:00' }).click();
    await form.getByLabel('Друг час (по желание)').fill('18:15');
    await form.getByRole('button', { name: 'Добави часовете' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Добавени: 2 часа');
    expect(rpc(calls, 'admin_add_slots')[0]!.body).toEqual({
      p_date: day5,
      p_times: ['09:00', '18:15'],
    });
    await expect(form.locator('input[name="time"]:checked')).toHaveCount(0);
  });

  test('shows the database error in plain Bulgarian', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/admin_add_slots')
          ? dbError(400, 'date_out_of_range', '22023')
          : undefined,
    });
    await page.goto('/account.html');
    const form = page.locator('form[data-add-slots]');
    await form.getByLabel('Дата').fill(day3);
    await form.locator('.slot', { hasText: '17:00' }).click();
    await form.getByRole('button', { name: 'Добави часовете' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('120 дни напред');
  });

  for (const theme of ['light', 'dark'] as const)
    test(`admin schedule has no WCAG 2.1 AA violations and fits the screen (${theme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockSupabase(page, {
        user: ADMIN,
        handler: ({ path }) =>
          path.startsWith('/rest/v1/rpc/admin_schedule')
            ? { status: 200, body: schedule() }
            : undefined,
      });
      await page.goto('/account.html');
      await expect(page.locator('.schedule-row')).toHaveCount(3);
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
});
