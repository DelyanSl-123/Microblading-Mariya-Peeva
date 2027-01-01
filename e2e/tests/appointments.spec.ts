import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  ADMIN,
  GOOGLE_KEY,
  dbError,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  test,
} from './fixtures';

// Admin: "Запазени часове" and "Google календар и имейли". The rules of the database are covered
// by supabase/tests/appointments.test.sql, the Google script by frontend/test/google-script.test.ts.

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxDemo12345/exec';
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  d.setUTCHours(10, 0, 0, 0);
  return d.toISOString();
};
const row = (id: string, name: string, days: number, status: string, over: object = {}) => ({
  id,
  createdAt: inDays(-6),
  startsAt: inDays(days),
  name,
  phone: '+359888123456',
  email: 'ana@test.bg',
  status,
  seen: true,
  notified: status !== 'pending',
  ...over,
});
const rows = () => [
  row('past', 'Вяра Колева', -5, 'confirmed'),
  row('new', 'Ана Иванова', 2, 'pending', { seen: false, procedure: 'Ламиниране + боядисване' }),
  row('ok', 'Мила Петрова', 3, 'confirmed'),
  row('no', 'Ива Стоянова', 4, 'rejected'),
];

async function open(
  page: Page,
  { url = SCRIPT_URL, google = { ok: true } as object, decideError = '' } = {},
) {
  let list = rows();
  const sent: Record<string, any>[] = [];
  const g = { answer: google };
  await signInAs(page, ADMIN);
  const calls = await mockSupabase(page, {
    user: ADMIN,
    handler: ({ path, body }) => {
      const fn = path.split('/').pop();
      const patch = (over: object) => {
        list = list.map((r) => (r.id === body?.p_id ? { ...r, ...over } : r));
        return { status: 204 };
      };
      if (fn === 'admin_list_appointments') return { status: 200, body: list };
      if (fn === 'admin_mark_appointments_seen') {
        list = list.map((r) => ({ ...r, seen: true }));
        return { status: 204 };
      }
      if (fn === 'admin_decide_appointment')
        return decideError
          ? dbError(400, decideError)
          : patch({ status: body!.p_status, notified: false });
      if (fn === 'admin_appointment_notified') return patch({ notified: true });
      if (fn === 'admin_delete_appointment') {
        list = list.filter((r) => r.id !== body?.p_id);
        return { status: 204 };
      }
      if (fn === 'admin_google_link') return { status: 200, body: { url, secret: GOOGLE_KEY } };
      if (fn === 'admin_save_google_link') {
        url = String(body!.p_url);
        return { status: 204 };
      }
      return undefined;
    },
  });
  await page.route('https://script.google.com/**', (route) => {
    sent.push(JSON.parse(route.request().postData()!));
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify(g.answer),
    });
  });
  await page.goto('/account.html');
  return { calls, sent, g };
}
const item = (page: Page, id: string) => page.locator(`[data-appointment-id="${id}"]`);
const called = (calls: { path: string; body: unknown }[], fn: string) =>
  calls.filter((c) => c.path.endsWith(`/rpc/${fn}`)).map((c) => c.body);
async function openSection(page: Page) {
  await page.getByRole('button', { name: /^Меню/ }).click();
  await page.locator('.admin-tabs').getByRole('link', { name: 'Запазени часове' }).click();
}

test('the dot shows a new request and goes away once the section is opened', async ({ page }) => {
  const { calls } = await open(page);
  const menu = page.getByRole('button', { name: /^Меню/ });
  await expect(menu.locator('.new-dot')).toBeVisible();
  await expect(menu).toContainText('Има нови запазени часове');
  await openSection(page);
  await expect(item(page, 'new')).toContainText('Ново');
  await expect(item(page, 'new')).toContainText('Процедура: Ламиниране + боядисване');
  await expect(item(page, 'ok')).not.toContainText('Процедура'); // not decided
  await expect(menu.locator('.new-dot')).toBeHidden();
  expect(called(calls, 'admin_mark_appointments_seen')).toEqual([{ p_ids: ['new'] }]);
  // coming ones first, then the past and refused ones
  await expect(page.locator('[data-appointments-active] .appointment__name')).toHaveText([
    'Ана Иванова',
    'Мила Петрова',
  ]);
  await expect(page.locator('[data-appointments-old] .appointment__name')).toHaveText([
    'Ива Стоянова',
    'Вяра Колева',
  ]);
});

test('confirming asks first, then sends the e-mail and the calendar event', async ({ page }) => {
  const { calls, sent } = await open(page);
  await openSection(page);
  const a = item(page, 'new');
  const ask = page.getByRole('dialog', { name: 'Потвърждаване на час' });
  await a.getByRole('button', { name: 'Потвърди' }).click();
  await expect(ask).toContainText('Ана Иванова');
  await ask.getByRole('button', { name: 'Назад' }).click();
  expect(called(calls, 'admin_decide_appointment')).toEqual([]);

  await a.getByRole('button', { name: 'Потвърди' }).click();
  await ask.getByRole('button', { name: 'Да, потвърди часа' }).click();
  await expect(page.locator('.toast--success')).toContainText('Клиентката получи имейл');
  await expect(a.locator('.appointment__state')).toHaveText('Потвърден');
  expect(called(calls, 'admin_decide_appointment')).toEqual([
    { p_id: 'new', p_status: 'confirmed' },
  ]);
  expect(called(calls, 'admin_appointment_notified')).toEqual([
    { p_id: 'new', p_status: 'confirmed' },
  ]);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ key: GOOGLE_KEY, action: 'deliver', id: 'new' });
  expect(sent[0]!.mail.to).toBe('ana@test.bg');
  expect(sent[0]!.event.title).toBe('Ана Иванова – Ламиниране + боядисване');
});

test('a confirmed hour can be cancelled and leaves the calendar', async ({ page }) => {
  const { sent } = await open(page);
  await openSection(page);
  await item(page, 'ok').getByRole('button', { name: 'Откажи часа' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, откажи часа' }).click();
  await expect(page.locator('.toast--success')).toContainText('Часът е отказан');
  await expect(item(page, 'ok').locator('.appointment__state')).toHaveText('Отказан');
  expect(sent[0]).toMatchObject({ status: 'cancelled', event: null });
});

test('refusing a request, then deleting it after a question', async ({ page }) => {
  const { calls, sent } = await open(page);
  await openSection(page);
  const a = item(page, 'new');
  await expect(a.getByRole('button', { name: 'Изтрий' })).toHaveCount(0); // answer first
  await a.getByRole('button', { name: 'Откажи' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, откажи часа' }).click();
  await expect(a.locator('.appointment__state')).toHaveText('Отказан');
  expect(sent[0]).toMatchObject({ status: 'rejected', event: null });
  await a.getByRole('button', { name: 'Изтрий' }).click();
  const ask = page.getByRole('dialog', { name: 'Изтриване на час' });
  await ask.getByRole('button', { name: 'Назад' }).click();
  expect(called(calls, 'admin_delete_appointment')).toEqual([]);
  await a.getByRole('button', { name: 'Изтрий' }).click();
  await ask.getByRole('button', { name: 'Да, изтрий' }).click();
  await expect(a).toHaveCount(0);
});

test('when Google fails the decision stays and can be sent again', async ({ page }) => {
  const { sent, g } = await open(page, { google: { ok: false, error: 'failed', detail: 'quota' } });
  await openSection(page);
  const a = item(page, 'new');
  await a.getByRole('button', { name: 'Потвърди' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, потвърди часа' }).click();
  await expect(page.locator('.toast--error')).toContainText('имейлът не е изпратен');
  await expect(a).toContainText('Клиентката още не е получила имейл');
  g.answer = { ok: true };
  await a.getByRole('button', { name: 'Изпрати пак' }).click();
  await expect(page.locator('.toast--success')).toContainText('Клиентката получи имейл');
  await expect(a).not.toContainText('още не е получила');
  expect(sent.map((s) => s.status)).toEqual(['confirmed', 'confirmed']);
});

test('without Google the admin is told that no e-mail was sent', async ({ page }) => {
  const { sent } = await open(page, { url: '' });
  await openSection(page);
  await item(page, 'new').getByRole('button', { name: 'Потвърди' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, потвърди часа' }).click();
  await expect(page.locator('.toast--error')).toContainText('Google не е свързан');
  expect(sent).toHaveLength(0);
});

test('an hour decided on another device is explained and nothing is sent', async ({ page }) => {
  const { sent } = await open(page, { decideError: 'already_decided' });
  await openSection(page);
  await item(page, 'new').getByRole('button', { name: 'Потвърди' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, потвърди часа' }).click();
  await expect(page.locator('.toast--error')).toContainText('вече е обработен');
  expect(sent).toHaveLength(0);
});

test('Google is connected with the address of the script', async ({ page }) => {
  const { calls, sent, g } = await open(page, { url: '', google: { ok: true, calendar: 'Мария' } });
  await page.goto('/account.html#google');
  const panel = page.locator('[data-admin-google]');
  await expect(panel.locator('[data-google-state]')).toContainText('Не е свързан');
  await expect(panel.getByLabel('Скрипт за Google')).toHaveValue(new RegExp(GOOGLE_KEY));
  const submit = panel.getByRole('button', { name: 'Свържи и провери' });
  await submit.click();
  await expect(panel.getByText('Постави адреса на скрипта.')).toBeVisible();
  await panel.getByLabel('Web app URL').fill(SCRIPT_URL);
  g.answer = { ok: false, error: 'bad_key' };
  await submit.click();
  await expect(page.locator('.toast--error')).toContainText('Ключът');
  expect(called(calls, 'admin_save_google_link').at(-1)).toEqual({ p_url: '' }); // put back
  g.answer = { ok: true, calendar: 'Мария' };
  await submit.click();
  await expect(page.locator('.toast--success')).toContainText('„Мария“');
  await expect(panel.locator('[data-google-state]')).toContainText('Свързан:');
  expect(sent.at(-1)).toEqual({ key: GOOGLE_KEY, action: 'ping' });
  await panel.getByRole('button', { name: 'Прекъсни връзката' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Прекъсни' }).click();
  await expect(panel.locator('[data-google-state]')).toContainText('Не е свързан');
});

for (const theme of ['light', 'dark'] as const)
  test(`fit the screen, no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await open(page);
    const check = async () => {
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    };
    await openSection(page);
    await expect(page.locator('.appointment')).toHaveCount(4);
    await check();
    await item(page, 'new').getByRole('button', { name: 'Потвърди' }).click();
    await check();
    await page.keyboard.press('Escape');
    await page.goto('/account.html#google');
    await expect(page.locator('[data-google-state]')).toContainText('Свързан:');
    await check();
  });
