import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  AUTH_STORAGE_KEY,
  CLIENT,
  GOOD_CODE,
  authError,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  sessionFor,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// The admin's link from the home page to the admin page, and changing the password.

const adminLink = (page: import('@playwright/test').Page) =>
  page.locator('.site-header').getByRole('link', { name: 'Админ' });

test.describe('home page: link to the admin page', () => {
  test('a signed-in admin sees "Админ" in the header and it opens the admin page', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await signInAs(page, ADMIN);
    await page.goto('/');
    await expect(adminLink(page)).toBeVisible();
    await expect(adminLink(page)).toHaveAttribute('href', /account\.html$/);
    const profile = calls.find((c) => c.path.startsWith('/rest/v1/profiles'));
    expect(profile?.path).toContain(`id=eq.${ADMIN.id}`);
    await adminLink(page).click();
    await expect(page).toHaveURL(/account\.html$/);
    await expect(page.getByRole('heading', { name: 'Управление на сайта' })).toBeVisible();
  });

  test('visitors and non-admin accounts get no link', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-admin-link], a[href*="account.html"]')).toHaveCount(0);

    await mockSupabase(page, { user: CLIENT });
    await signInAs(page, CLIENT);
    await page.goto('/');
    await expect(page.locator('#results .ba-photo').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[data-admin-link]')).toHaveCount(0);
  });

  test('a failed role check shows no link', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/rest/v1/profiles') ? { status: 500, body: {} } : undefined,
    });
    await signInAs(page, ADMIN);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[data-admin-link]')).toHaveCount(0);
  });

  test('with an expired session the link is still shown (the admin page renews it)', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    const expired = { ...sessionFor(ADMIN), expires_at: Math.floor(Date.now() / 1000) - 3600 };
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key!, value!),
      [AUTH_STORAGE_KEY, JSON.stringify(expired)],
    );
    await page.goto('/');
    await expect(adminLink(page)).toBeVisible();
    expect(calls.some((c) => c.path.startsWith('/rest/v1/profiles'))).toBe(false);
  });

  for (const theme of ['light', 'dark'] as const)
    test(`header with the link fits and has no WCAG 2.1 AA violations (${theme})`, async ({
      page,
    }) => {
      await mockSupabase(page, { user: ADMIN });
      await signInAs(page, ADMIN);
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/');
      await expect(adminLink(page)).toBeVisible();
      const box = await adminLink(page).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const results = await new AxeBuilder({ page })
        .include('.site-header')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});

test.describe('admin page: change the password', () => {
  const tokenCalls = (calls: SupabaseCall[]) =>
    calls.filter((c) => c.path.startsWith('/auth/v1/token'));
  const updates = (calls: SupabaseCall[]) =>
    calls.filter((c) => c.path.startsWith('/auth/v1/user') && c.method === 'PUT');

  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  async function fill(
    page: import('@playwright/test').Page,
    current: string,
    next: string,
    again = next,
    code = GOOD_CODE,
  ) {
    const form = page.locator('form[data-change-password]');
    await form.getByLabel('Текуща парола').fill(current);
    await form.getByLabel('Код от Google Authenticator').fill(code);
    await form.getByLabel('Нова парола', { exact: true }).fill(next);
    await form.getByLabel('Повтори новата парола').fill(again);
    await form.getByRole('button', { name: 'Смени паролата' }).click();
    return form;
  }

  test('checks the current password, then sets the new one', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#password');
    const rules = page.locator('[data-password-rules] [data-ok="true"]');
    await page.getByLabel('Нова парола', { exact: true }).fill('Nova2026!');
    await expect(rules).toHaveCount(5);
    const form = await fill(page, 'Stara2025!', 'Nova2026!');
    await expect(form.locator('[data-form-status]')).toHaveText(
      'Паролата е сменена. Следващия път влизай с новата.',
    );
    expect(tokenCalls(calls).at(-1)!.body).toMatchObject({
      email: ADMIN.email,
      password: 'Stara2025!',
    });
    // The re-sign-in drops the session to aal1; the code brings it back before the change.
    const verify = calls.findIndex((c) => /\/factors\/factor-1\/verify$/.test(c.path));
    expect(calls[verify]!.body).toMatchObject({ code: GOOD_CODE });
    expect(verify).toBeLessThan(calls.indexOf(updates(calls).at(-1)!));
    expect(updates(calls).at(-1)!.body).toMatchObject({ password: 'Nova2026!' });
    await expect(form.getByLabel('Текуща парола')).toHaveValue('');
    await expect(form.getByLabel('Код от Google Authenticator')).toHaveValue('');
    await expect(rules).toHaveCount(0);
  });

  test('empty, weak and mismatched passwords are explained and nothing is sent', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#password');
    let form = await fill(page, '', '', '', '');
    await expect(form.locator('[data-error-for="current"]')).toHaveText(
      'Моля, въведи текущата си парола.',
    );
    await expect(form.locator('[data-error-for="code"]')).toHaveText(
      'Моля, въведи 6-цифрения код от Google Authenticator.',
    );
    await expect(form.getByLabel('Текуща парола')).toBeFocused();
    form = await fill(page, 'Stara2025!', 'Nova2026!', 'Nova2026!', '12345');
    await expect(form.locator('[data-error-for="code"]')).toHaveText('Кодът е от 6 цифри.');
    form = await fill(page, 'Stara2025!', 'parola', 'parola');
    await expect(form.locator('[data-error-for="password"]')).toContainText('поне 8 символа');
    form = await fill(page, 'Stara2025!', 'Nova2026!', 'Nova2026?');
    await expect(form.locator('[data-error-for="passwordConfirm"]')).toHaveText(
      'Паролите не съвпадат.',
    );
    form = await fill(page, 'Stara2025!', 'Stara2025!');
    await expect(form.locator('[data-error-for="password"]')).toHaveText(
      'Новата парола трябва да е различна от текущата.',
    );
    expect(tokenCalls(calls)).toHaveLength(0);
    expect(updates(calls)).toHaveLength(0);
  });

  test('a wrong current password stops the change', async ({ page }) => {
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/auth/v1/token') ? authError(400, 'invalid_credentials') : undefined,
    });
    await page.goto('/account.html#password');
    const form = await fill(page, 'Grешна1!', 'Nova2026!');
    await expect(form.locator('[data-error-for="current"]')).toHaveText(
      'Текущата парола е грешна.',
    );
    await expect(form.getByLabel('Текуща парола')).toHaveAttribute('aria-invalid', 'true');
    expect(updates(calls)).toHaveLength(0);
  });

  test('a wrong code stops the change', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#password');
    const form = await fill(page, 'Stara2025!', 'Nova2026!', 'Nova2026!', '654321');
    await expect(form.locator('[data-error-for="code"]')).toContainText('Грешен код');
    await expect(form.getByLabel('Код от Google Authenticator')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(updates(calls)).toHaveLength(0);
  });

  test('a password Supabase finds weak is explained at the field', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/auth/v1/user') && c.method === 'PUT'
          ? authError(422, 'weak_password')
          : undefined,
    });
    await page.goto('/account.html#password');
    const form = await fill(page, 'Stara2025!', 'Nova2026!');
    await expect(form.locator('[data-error-for="password"]')).toContainText(
      'Паролата е твърде слаба',
    );
  });

  for (const theme of ['light', 'dark'] as const)
    test(`fits the screen and has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await mockSupabase(page, { user: ADMIN });
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/account.html#password');
      await expect(page.locator('#password')).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
});
