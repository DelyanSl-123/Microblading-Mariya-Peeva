import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  CLIENT,
  authError,
  expect,
  expectNoHorizontalScroll,
  fakeJwt,
  mockSupabase,
  signInAs,
  test,
} from './fixtures';

// Admin sign-in against a mocked Supabase (see fixtures.ts). Database rules (RLS, roles,
// invite-only accounts) are covered by the pgTAP tests in supabase/tests.

const recoveryHash = () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `#access_token=${fakeJwt(ADMIN)}&expires_at=${exp}&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery`;
};

test.describe('no public accounts', () => {
  test('the registration page is gone', async ({ page }) => {
    const res = await page.goto('/register.html');
    expect(res?.status()).toBe(404);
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
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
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
    await expect(page).toHaveURL(/account\.html$/);
    await expect(page.getByRole('heading', { name: 'Работни дни' })).toBeVisible();
    await expect(page.getByText('maria@test.bg')).toBeVisible();
    await page.locator('[data-admin-work-days]').getByRole('button', { name: 'Изход' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => localStorage.getItem('mp-auth'))).toBeNull();
  });

  test('returns to a safe "next" page only', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/login.html?next=//evil.example/x');
    await page.getByLabel('Имейл').fill('maria@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();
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
    expect(calls.some((c) => c.path.includes('admin_set_work_days'))).toBe(false);
    await page.getByRole('button', { name: 'Изход' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('password reset', () => {
  test('forgot password always shows the same confirmation', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto('/forgot-password.html');
    await page.getByLabel('Имейл').fill('nobody@test.bg');
    await page.getByRole('button', { name: 'Изпрати линк' }).click();
    await expect(page.getByText(/Ако има профил с/)).toBeVisible();
    const recover = calls.find((c) => c.path.startsWith('/auth/v1/recover'))!;
    expect(recover.body).toMatchObject({ email: 'nobody@test.bg' });
    expect(decodeURIComponent(recover.path)).toContain('reset-password.html');
  });

  test('the password checklist updates while typing', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto(`/reset-password.html${recoveryHash()}`);
    const input = page.getByLabel('Нова парола', { exact: true });
    const rule = (id: string) =>
      page.locator(`[data-password-rules="reset-password"] [data-rule="${id}"]`);
    for (const id of ['length', 'lower', 'upper', 'digit', 'symbol'])
      await expect(rule(id)).toHaveAttribute('data-ok', 'false');
    await input.pressSequentially('parola');
    await expect(rule('lower')).toHaveAttribute('data-ok', 'true');
    await expect(rule('upper')).toHaveAttribute('data-ok', 'false');
    await input.fill('Parola1!');
    for (const id of ['length', 'lower', 'upper', 'digit', 'symbol'])
      await expect(rule(id)).toHaveAttribute('data-ok', 'true');
    // Cyrillic letters do not count for Supabase
    await input.fill('Парола1!');
    await expect(rule('lower')).toHaveAttribute('data-ok', 'false');
  });

  test('a weak or mismatched new password is rejected before calling the server', async ({
    page,
  }) => {
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto(`/reset-password.html${recoveryHash()}`);
    await page.getByLabel('Нова парола', { exact: true }).fill('parola1');
    await page.getByLabel('Повтори паролата').fill('parola2');
    await page.getByRole('button', { name: 'Запази паролата' }).click();
    await expect(page.getByText('Паролите не съвпадат.')).toBeVisible();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  test('sets a new password from the e-mail link', async ({ page }) => {
    const calls = await mockSupabase(page);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await page.goto(
      `/reset-password.html#access_token=${fakeJwt(ADMIN)}&expires_at=${exp}&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery`,
    );
    await page.getByLabel('Нова парола', { exact: true }).fill('NovaParola1#');
    await page.getByLabel('Повтори паролата').fill('NovaParola1#');
    await page.getByRole('button', { name: 'Запази паролата' }).click();
    await expect(page).toHaveURL(/login\.html\?reset=1$/);
    await expect(page.getByText('Паролата е сменена. Влез с новата парола.')).toBeVisible();
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ password: 'NovaParola1#' });
  });

  test('an expired link explains what to do', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/reset-password.html#error=access_denied&error_code=otp_expired');
    await expect(page.getByRole('heading', { name: 'Линкът не е валиден' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Поискай нов линк' })).toBeVisible();
  });
});

test.describe('admin pages – layout and accessibility', () => {
  test('every e-mail field uses the placeholder "email"', async ({ page }) => {
    await mockSupabase(page);
    for (const path of ['/login.html', '/forgot-password.html']) {
      await page.goto(path);
      const email = page.locator('input[type="email"]');
      await expect(email).toHaveCount(1);
      await expect(email).toHaveAttribute('placeholder', 'email');
    }
  });

  for (const path of ['/login.html', '/forgot-password.html']) {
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
