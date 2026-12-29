import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import {
  DEMO_PNG,
  test,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  dbError,
  ADMIN,
} from './fixtures';

const PHOTO = resolve(__dirname, '../../frontend/public/images/og-image.jpg');
const PATH = '/consultation.html';
const isSend = (path: string) => path.startsWith('/rest/v1/rpc/send_consultation');

test.describe('free consultation form', () => {
  test('the strip on the home page opens the form', async ({ page }) => {
    await page.goto('/');
    const strip = page.getByRole('link', { name: 'Безплатна консултация по снимка' });
    await strip.scrollIntoViewIfNeeded();
    // the text moves, so press the middle of the strip as a visitor would
    const box = (await strip.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(/\/consultation\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Безплатна консултация по снимка',
    );
  });

  test('every procedure ends with a button that opens the form with its name', async ({ page }) => {
    await page.goto('/mikrobleyding/');
    const name = await page.getByRole('heading', { level: 1 }).innerText();
    await page.locator('main').getByRole('link', { name: 'Безплатна консултация' }).click();
    await expect(page).toHaveURL(/consultation\.html\?p=mikrobleyding$/);
    await expect(page.locator('[data-consultation-procedure]')).toHaveText(`Процедура: ${name}`);
  });

  test('sends a small JPEG and the phone, then promises an answer on Viber', async ({ page }) => {
    const calls = await mockSupabase(page, {
      handler: ({ path }) => (isSend(path) ? { status: 204 } : undefined),
    });
    await page.goto(`${PATH}?p=mikrobleyding`);
    await page.getByLabel(/Снимка/).setInputFiles(PHOTO);
    await expect(page.locator('[data-photo-preview]')).toBeVisible();
    await expect(page.getByText('Смени снимката')).toBeVisible();
    await page.getByLabel('Телефон с Viber').fill('0888 123 456');
    await page.getByLabel(/Съобщение/).fill('Искам по-плътни вежди.');
    await page.getByRole('button', { name: 'Изпрати' }).click();

    const done = page.locator('[data-consultation-done]');
    await expect(done).toBeFocused();
    await expect(done).toContainText(
      'Ще се свържем с теб във Viber на +359 888 123 456 в рамките на деня.',
    );
    await expect(page.locator('[data-consultation-form]')).toBeHidden();

    const sent = calls.filter((c) => isSend(c.path));
    expect(sent).toHaveLength(1);
    const body = sent[0]!.body as Record<string, string>;
    expect(body).toMatchObject({
      p_phone: '0888 123 456',
      p_message: 'Искам по-плътни вежди.',
      p_website: '',
    });
    expect(body.p_procedure).toMatch(/микроблейдинг/i);
    const jpeg = Buffer.from(body.p_photo!, 'base64');
    expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(jpeg.length).toBeLessThanOrEqual(512_000);
  });

  test('a photo of exactly 10 MB is accepted', async ({ page }) => {
    await page.goto(PATH);
    // a real JPEG, padded after its end
    const jpeg = Buffer.concat([readFileSync(PHOTO), Buffer.alloc(10 * 1024 * 1024)]);
    await page.getByLabel(/Снимка/).setInputFiles({
      name: 'снимка.jpg',
      mimeType: 'image/jpeg',
      buffer: jpeg.subarray(0, 10 * 1024 * 1024),
    });
    await expect(page.locator('[data-photo-preview]')).toBeVisible();
  });

  test('explains missing and wrong fields and sends nothing', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto(PATH);
    await page.getByRole('button', { name: 'Изпрати' }).click();
    await expect(page.getByText('Избери снимка.', { exact: true })).toBeVisible();
    await expect(page.getByText('Въведи телефона, на който имаш Viber.')).toBeVisible();
    await expect(page.getByLabel(/Снимка/)).toBeFocused();

    await page.getByLabel(/Снимка/).setInputFiles({
      name: 'договор.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
    await expect(page.getByText('„договор.pdf“ не е снимка.')).toBeVisible();
    await page.getByLabel(/Снимка/).setInputFiles({
      name: 'голяма.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    await expect(page.getByText('„голяма.jpg“ е по-голяма от 10 MB.')).toBeVisible();
    await page.getByLabel(/Снимка/).setInputFiles({
      name: 'малка.png',
      mimeType: 'image/png',
      buffer: DEMO_PNG,
    });
    await expect(page.locator('#consultation-photo-error')).toHaveText(
      'Снимката е твърде малка (1 × 1 px). Избери такава, която е поне 400 × 400 px.',
    );
    await expect(page.locator('[data-photo-preview]')).toBeHidden();
    await expect(page.locator('#consultation-photo-hint')).toContainText('JPG или PNG, до 10 MB');
    await page.getByLabel('Телефон с Viber').fill('123');
    await page.getByRole('button', { name: 'Изпрати' }).click();
    await expect(page.getByText('Въведи валиден телефон, напр. 0888 123 456.')).toBeVisible();
    expect(calls.filter((c) => isSend(c.path))).toHaveLength(0);
  });

  test('a refused request keeps what was filled in', async ({ page }) => {
    await mockSupabase(page, {
      handler: ({ path }) => (isSend(path) ? dbError(400, 'too_many_requests') : undefined),
    });
    await page.goto(PATH);
    await page.getByLabel(/Снимка/).setInputFiles(PHOTO);
    await page.getByLabel('Телефон с Viber').fill('0888123456');
    await page.getByRole('button', { name: 'Изпрати' }).click();
    await expect(page.locator('[data-form-status]')).toContainText('няколко запитвания');
    await expect(page.getByLabel('Телефон с Viber')).toHaveValue('0888123456');
    await expect(page.locator('[data-photo-preview]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Изпрати' })).toBeEnabled();
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen, no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(PATH);
      await page.getByRole('button', { name: 'Изпрати' }).click();
      await expect(page.getByText('Избери снимка.', { exact: true })).toBeVisible();
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });
});

test.describe('admin: requests', () => {
  const rows = () => [
    {
      id: 7,
      createdAt: '2026-12-22T09:15:00Z',
      phone: '+359888123456',
      message: 'Искам по-плътни вежди. <b>x</b>',
      procedure: 'PhiBrows микроблейдинг',
      handled: false,
      seen: false,
    },
    {
      id: 5,
      createdAt: '2026-12-21T15:40:00Z',
      phone: '+359877000111',
      message: '',
      procedure: '',
      handled: true,
      seen: true,
    },
  ];

  async function open(page: import('@playwright/test').Page) {
    let list = rows();
    await signInAs(page, ADMIN);
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path, body }) => {
        if (path.endsWith('/admin_list_consultations')) return { status: 200, body: list };
        if (path.endsWith('/admin_consultation_photo'))
          return { status: 200, body: readFileSync(PHOTO).toString('base64') };
        if (path.endsWith('/admin_set_consultation_handled')) {
          list = list.map((r) =>
            r.id === body?.p_id ? { ...r, handled: body.p_handled as boolean } : r,
          );
          return { status: 204 };
        }
        if (path.endsWith('/admin_mark_consultations_seen')) {
          list = list.map((r) => ({ ...r, seen: true }));
          return { status: 204 };
        }
        if (path.endsWith('/admin_delete_consultation')) {
          list = list.filter((r) => r.id !== body?.p_id);
          return { status: 204 };
        }
        return undefined;
      },
    });
    await page.goto('/account.html');
    return calls;
  }

  test('new requests are counted on the menu; Viber, answered and delete work', async ({
    page,
  }) => {
    const calls = await open(page);
    const menu = page.getByRole('button', { name: /^Меню/ });
    await expect(menu).toContainText('1 ново');
    // photos are only loaded when the section is opened
    expect(calls.some((c) => c.path.endsWith('/admin_consultation_photo'))).toBe(false);
    await menu.click();
    await page.getByRole('link', { name: 'Запитвания' }).click();

    const first = page.locator('[data-consultation-id="7"]');
    await expect(first.getByRole('img')).toBeVisible();
    await expect(first).toContainText('Процедура: PhiBrows микроблейдинг');
    await expect(first).toContainText('<b>x</b>');
    await expect(first.getByRole('link', { name: 'Пиши във Viber' })).toHaveAttribute(
      'href',
      'viber://chat?number=%2B359888123456',
    );
    await first.getByRole('button', { name: 'Отговорих' }).click();
    await expect(first).toContainText('Отговорено');
    await expect(menu).not.toContainText('ново');

    const second = page.locator('[data-consultation-id="5"]');
    await second.getByRole('button', { name: 'Изтрий' }).click();
    expect(calls.some((c) => c.path.endsWith('/admin_delete_consultation'))).toBe(false);
    await second.getByRole('button', { name: /Сигурна ли си/ }).click();
    await expect(second).toHaveCount(0);
  });

  test('a red dot shows an unread request until the section is opened', async ({ page }) => {
    const calls = await open(page);
    const menu = page.getByRole('button', { name: /^Меню/ });
    const dot = page.locator('.admin-tabs .new-dot[data-consultations-unread]');
    await expect(menu.locator('.new-dot')).toBeVisible();
    await expect(menu).toHaveAccessibleName(/Има непрочетени запитвания/);
    await expect(menu).not.toHaveAccessibleName(/запазени часове/);
    await menu.click();
    await expect(dot).toBeVisible();
    await page.getByRole('link', { name: 'Запитвания' }).click();
    await expect(menu.locator('.new-dot')).toBeHidden();
    await expect(menu).toContainText('1 ново'); // read, but still not answered
    const seen = calls.filter((c) => c.path.endsWith('/admin_mark_consultations_seen'));
    expect(seen.map((c) => c.body)).toEqual([{ p_ids: [7] }]);
    await page.reload();
    await expect(menu).toContainText('1 ново');
    await expect(menu.locator('.new-dot')).toBeHidden();
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen, no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await open(page);
      await page.goto('/account.html#consultations');
      await expect(page.locator('.consultation-item img')).toHaveCount(2);
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });
});
