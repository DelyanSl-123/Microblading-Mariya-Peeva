import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  CLIENT,
  authError,
  expect,
  expectNoHorizontalScroll,
  GOOD_CODE,
  mockSupabase,
  signInAs,
  test,
} from './fixtures';

// Admin sign-in against a mocked Supabase (see fixtures.ts). Database rules (RLS, roles,
// invite-only accounts) are covered by the pgTAP tests in supabase/tests.

test.describe('no public accounts', () => {
  test('the registration and password-reset pages are gone', async ({ page }) => {
    for (const path of ['/register.html', '/forgot-password.html', '/reset-password.html']) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(404);
    }
  });

  test('the site has no link to the login page and no account icon', async ({ page }) => {
    for (const path of ['/', '/privacy.html', '/terms.html', '/cookies.html', '/procedures.html']) {
      await page.goto(path);
      await expect(page.locator('a[href*="login.html"], a[href*="register.html"]')).toHaveCount(0);
      await expect(page.locator('a[href*="account.html"], [data-account-link]')).toHaveCount(0);
    }
  });

  test('the login page offers no sign-up', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/login.html');
    await expect(page.getByRole('heading', { name: 'Вход за администратора' })).toBeVisible();
    await expect(page.getByText(/Регистрирай|Нямаш профил|Нов профил/)).toHaveCount(0);
    await expect(page.getByText(/Забравена парола/)).toHaveCount(0);
    await expect(page.locator('a[href*="forgot-password"]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('the login page shows only the form, centred', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/login.html');
    await expect(page.locator('main aside, .auth__aside')).toHaveCount(0);
    await expect(page.getByText('Работните дни')).toHaveCount(0);
    const card = (await page.locator('.auth__card').boundingBox())!;
    const width = page.viewportSize()!.width;
    const left = card.x;
    const right = width - (card.x + card.width);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
  });
});

test.describe('login', () => {
  test('wrong credentials show an error and keep the user on the page', async ({ page }) => {
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/auth/v1/token') ? authError(400, 'invalid_credentials') : undefined,
    });
    await page.goto('/login.html');
    await page.getByLabel('Имейл').fill('maria@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('wrong-pass1');
    await page.getByRole('button', { name: 'Вход' }).click();
    await expect(page.getByText('Грешен имейл или парола.')).toBeVisible();
    await expect(page).toHaveURL(/login\.html$/);
  });

  test('shows every error for an empty form and calls nothing', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto('/login.html');
    await page.getByRole('button', { name: 'Вход' }).click();
    await expect(page.getByText('Моля, въведи имейл.')).toBeVisible();
    await expect(page.getByText('Моля, въведи парола.')).toBeVisible();
    await expect(page.getByLabel('Имейл')).toBeFocused();
    expect(calls.filter((c) => c.path.startsWith('/auth/v1/token'))).toEqual([]);
  });

  test('password can be shown and hidden', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/login.html');
    const input = page.getByLabel('Парола', { exact: true });
    await input.fill('Parola123!');
    const toggle = page.locator('[data-toggle-password="login-password"]');
    await toggle.click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(toggle).toHaveAccessibleName('Скрий паролата');
    await toggle.click();
    await expect(input).toHaveAttribute('type', 'password');
  });

  test('the admin signs in, lands on "Работни дни" and signs out', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/login.html');
    await page.getByLabel('Имейл').fill('maria@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();
    await page.getByLabel('Код от Google Authenticator').fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page).toHaveURL(/account\.html$/);
    await expect(page.getByRole('heading', { name: 'Работни дни' })).toBeVisible();
    await expect(page.getByText('maria@test.bg')).toBeVisible();
    await page.locator('[data-admin]').getByRole('button', { name: 'Изход' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => localStorage.getItem('mp-auth'))).toBeNull();
  });

  test('returns to a safe "next" page only', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/login.html?next=//evil.example/x');
    await page.getByLabel('Имейл').fill('maria@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();
    await page.getByLabel('Код от Google Authenticator').fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page).toHaveURL(/\/account\.html$/);
  });
});

test.describe('admin page access', () => {
  test('redirects to the login page when signed out', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/account.html');
    await expect(page).toHaveURL(/login\.html\?next=account\.html$/);
  });

  test('an expired session is cleared and sends the user to log in', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, {
      user: ADMIN,
      handler: (c) =>
        c.path.startsWith('/auth/v1/user') ? authError(403, 'session_not_found') : undefined,
    });
    await page.goto('/account.html');
    await expect(page).toHaveURL(/login\.html\?next=account\.html$/);
  });

  test('an old client account sees "no access" and no admin tools', async ({ page }) => {
    const calls = await mockSupabase(page, { user: CLIENT });
    await signInAs(page, CLIENT);
    await page.goto('/account.html');
    await expect(page.getByRole('heading', { name: 'Нямаш достъп' })).toBeVisible();
    await expect(page.locator('[data-admin-work-days]')).toBeHidden();
    expect(calls.some((c) => c.path.includes('admin_set_work_hours'))).toBe(false);
    await page.getByRole('button', { name: 'Изход' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('admin pages – layout and accessibility', () => {
  test('the e-mail field uses the placeholder "email"', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/login.html');
    const email = page.locator('input[type="email"]');
    await expect(email).toHaveCount(1);
    await expect(email).toHaveAttribute('placeholder', 'email');
  });

  for (const path of ['/login.html']) {
    for (const theme of ['light', 'dark'] as const) {
      test(`${path} has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
        await mockSupabase(page);
        await page.emulateMedia({ colorScheme: theme });
        await page.goto(path);
        await expect(page.locator('[type="submit"]').first()).toBeEnabled();
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(results.violations.map((v) => v.id)).toEqual([]);
        await expectNoHorizontalScroll(page);
      });
    }
  }
});
