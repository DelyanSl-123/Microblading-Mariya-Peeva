import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  ADMIN_NO_MFA,
  DEMO_SECRET,
  GOOD_CODE,
  authError,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// Two-factor sign-in with Google Authenticator (Supabase Auth MFA, TOTP), against a mocked
// Supabase. That the database refuses admin changes without the code (aal2) is covered by
// supabase/tests/admin_mfa.test.sql.

const verifies = (calls: SupabaseCall[]) => calls.filter((c) => /\/verify$/.test(c.path));
const codeField = (page: import('@playwright/test').Page) =>
  page.getByLabel('Код от Google Authenticator').filter({ visible: true });

async function passwordStep(page: import('@playwright/test').Page) {
  await page.goto('/login.html');
  await page.getByLabel('Имейл').fill('maria@test.bg');
  await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
  await page.getByRole('button', { name: 'Вход' }).click();
}

test.describe('sign-in code', () => {
  test('after the password the login page asks for the code', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await passwordStep(page);
    await expect(page.getByRole('heading', { name: 'Код за вход' })).toBeVisible();
    await expect(page.getByLabel('Имейл')).toBeHidden();
    await expect(codeField(page)).toBeFocused();
    await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(codeField(page)).toHaveAttribute('inputmode', 'numeric');
    await expect(page).toHaveURL(/login\.html$/);
    expect(verifies(calls)).toHaveLength(0);
  });

  test('empty, short and non-digit codes are explained and nothing is sent', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await passwordStep(page);
    const submit = page.getByRole('button', { name: 'Потвърди' });
    await submit.click();
    await expect(
      page.getByText('Моля, въведи 6-цифрения код от Google Authenticator.'),
    ).toBeVisible();
    await codeField(page).fill('12345');
    await submit.click();
    await expect(page.getByText('Кодът е от 6 цифри.')).toBeVisible();
    await codeField(page).fill('12a456');
    await submit.click();
    await expect(page.getByText('Кодът съдържа само цифри.')).toBeVisible();
    await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
    expect(verifies(calls)).toHaveLength(0);
  });

  test('a wrong code keeps the admin on the code step; the right one lets in', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await passwordStep(page);
    await codeField(page).fill('654321');
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page.getByText(/Грешен код/)).toBeVisible();
    await expect(page).toHaveURL(/login\.html$/);
    // Typing again clears the error; spaces from "123 456" are fine.
    await codeField(page).fill('123 456');
    await expect(page.getByText(/Грешен код/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page).toHaveURL(/account\.html$/);
    await expect(page.getByRole('heading', { name: 'Работни дни' })).toBeVisible();
    expect(verifies(calls).map((c) => c.body?.code)).toEqual(['654321', GOOD_CODE]);
    expect(verifies(calls)[0]!.path).toBe('/auth/v1/factors/factor-1/verify');
  });

  test('an expired code is explained', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.endsWith('/verify') ? authError(422, 'mfa_challenge_expired') : undefined,
    });
    await passwordStep(page);
    await codeField(page).fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page.getByText('Кодът изтече. Въведи новия код от приложението.')).toBeVisible();
  });

  test('"Вход с друг профил" signs out', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await passwordStep(page);
    await page.getByRole('button', { name: 'Вход с друг профил' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => localStorage.getItem('mp-auth'))).toBeNull();
  });

  test('a session with only the password gets the code step on the admin page', async ({
    page,
  }) => {
    await signInAs(page, ADMIN, 'aal1');
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#faq');
    await expect(page.getByRole('heading', { name: 'Код за вход' })).toBeVisible();
    await expect(page.locator('[data-admin]')).toBeHidden();
    expect(calls.filter((c) => c.path.startsWith('/rest/v1/rpc/'))).toEqual([]);
    await codeField(page).fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page.getByRole('heading', { name: 'Често задавани въпроси' })).toBeVisible();
  });
});

test.describe('setting up Google Authenticator', () => {
  test('an admin without it must set it up before the admin page opens', async ({ page }) => {
    const calls = await mockSupabase(page, { user: ADMIN_NO_MFA });
    await passwordStep(page);
    await expect(page).toHaveURL(/account\.html$/);
    await expect(page.getByRole('heading', { name: 'Двуфакторен вход' })).toBeVisible();
    await expect(page.locator('[data-admin]')).toBeHidden();
    const qr = page.getByRole('img', { name: 'QR код за Google Authenticator' });
    await expect(qr).toBeVisible();
    expect(await qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    // The QR code really draws (a broken image has no natural size).
    await expect
      .poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(page.locator('[data-mfa-secret]')).toHaveText(
      DEMO_SECRET.replace(/(.{4})(?=.)/g, '$1 '),
    );
    const enroll = calls.find((c) => c.path === '/auth/v1/factors' && c.method === 'POST')!;
    expect(enroll.body).toMatchObject({ factor_type: 'totp', issuer: 'Mariya Peeva PMU' });
    expect(String(enroll.body?.friendly_name)).toMatch(/^Телефон \d\d\.\d\d\.\d{4} /);

    await codeField(page).fill('000000');
    await page.getByRole('button', { name: 'Потвърди и включи' }).click();
    await expect(page.getByText(/Грешен код/)).toBeVisible();
    await expect(page.locator('[data-admin]')).toBeHidden();
    await codeField(page).fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди и включи' }).click();
    await expect(page.getByRole('heading', { name: 'Работни дни' })).toBeVisible();
    expect(verifies(calls).at(-1)!.path).toBe('/auth/v1/factors/factor-new/verify');
  });

  test('a half-finished setup is removed before a new QR code', async ({ page }) => {
    const user = { ...ADMIN_NO_MFA };
    const calls = await mockSupabase(page, {
      user,
      handler: (c) =>
        c.path.startsWith('/auth/v1/user') && c.method === 'GET'
          ? {
              status: 200,
              body: {
                id: user.id,
                email: user.email,
                aud: 'authenticated',
                role: 'authenticated',
                app_metadata: {},
                user_metadata: {},
                created_at: '2026-11-30T10:00:00Z',
                factors: [{ id: 'factor-old', factor_type: 'totp', status: 'unverified' }],
              },
            }
          : undefined,
    });
    await signInAs(page, user, 'aal1');
    await page.goto('/account.html');
    await expect(page.getByRole('img', { name: 'QR код за Google Authenticator' })).toBeVisible();
    const del = calls.findIndex((c) => c.method === 'DELETE' && c.path.endsWith('/factor-old'));
    const add = calls.findIndex((c) => c.method === 'POST' && c.path === '/auth/v1/factors');
    expect(del).toBeGreaterThanOrEqual(0);
    expect(del).toBeLessThan(add);
  });

  test('Supabase with MFA switched off is explained', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN_NO_MFA,
      handler: (c) =>
        c.path === '/auth/v1/factors' && c.method === 'POST'
          ? authError(422, 'mfa_totp_enroll_not_enabled')
          : undefined,
    });
    await signInAs(page, ADMIN_NO_MFA, 'aal1');
    await page.goto('/account.html');
    await expect(page.getByText(/Двуфакторният вход е изключен в Supabase/)).toBeVisible();
  });
});

test.describe('"Защита" tab', () => {
  test('shows the status and moves the code to a new phone', async ({ page }) => {
    await signInAs(page, ADMIN);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#security');
    await expect(page.locator('[data-mfa-status]')).toHaveText(/Включен от 01\.12\.2026/);
    await page.getByRole('button', { name: 'Смени телефона' }).click();
    await expect(page.getByRole('img', { name: 'QR код за Google Authenticator' })).toBeVisible();
    await expect(page.locator('[data-mfa-status]')).toBeHidden();

    // "Отказ" closes the setup and keeps the old phone.
    await page.getByRole('button', { name: 'Отказ' }).click();
    await expect(page.locator('[data-mfa-status]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Смени телефона' })).toBeFocused();
    expect(calls.filter((c) => c.method === 'DELETE' && c.path.endsWith('/factor-1'))).toEqual([]);

    await page.getByRole('button', { name: 'Смени телефона' }).click();
    await codeField(page).fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди и включи' }).click();
    await expect(page.getByText('Готово: новият телефон е свързан.')).toBeVisible();
    const verify = calls.findIndex((c) => c.path === '/auth/v1/factors/factor-new/verify');
    const drop = calls.findIndex((c) => c.method === 'DELETE' && c.path.endsWith('/factor-1'));
    expect(verify).toBeGreaterThanOrEqual(0);
    expect(drop).toBeGreaterThan(verify);
  });
});

test.describe('look and accessibility', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`code step: no WCAG 2.1 AA violations, fits the screen (${theme})`, async ({ page }) => {
      await mockSupabase(page, { user: ADMIN });
      await page.emulateMedia({ colorScheme: theme });
      await passwordStep(page);
      await expect(codeField(page)).toBeVisible();
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });

    test(`setup: no WCAG 2.1 AA violations, fits the screen (${theme})`, async ({ page }) => {
      await signInAs(page, ADMIN_NO_MFA, 'aal1');
      await mockSupabase(page, { user: ADMIN_NO_MFA });
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/account.html');
      await expect(page.getByRole('img', { name: 'QR код за Google Authenticator' })).toBeVisible();
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });

    test(`"Защита" tab: no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await signInAs(page, ADMIN);
      await mockSupabase(page, { user: ADMIN });
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/account.html#security');
      await expect(page.locator('[data-mfa-status]')).toBeVisible();
      await expectNoHorizontalScroll(page);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
