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

// Account flows against a mocked Supabase (see fixtures.ts). Database rules (RLS, roles)
// are covered by the pgTAP tests in supabase/tests.

test.describe('registration', () => {
  test('shows every error for an empty form and focuses the first field', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto('/register.html');
    await page.getByRole('button', { name: 'Създай профил' }).click();
    await expect(page.getByLabel('Име и фамилия')).toBeFocused();
    await expect(page.getByText('Моля, въведи име.')).toBeVisible();
    await expect(page.getByText('Моля, въведи имейл.')).toBeVisible();
    await expect(page.getByText('Моля, въведи парола.')).toBeVisible();
    await expect(
      page.getByText('Нужно е да приемеш Общите условия и Политиката за поверителност.'),
    ).toBeVisible();
    await expect(page.getByLabel('Име и фамилия')).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toEqual([]);
  });

  test('rejects a weak password and mismatched confirmation', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/register.html');
    await page.getByLabel('Парола', { exact: true }).fill('parola1');
    await page.getByLabel('Повтори паролата').fill('parola2');
    await page.getByRole('button', { name: 'Създай профил' }).click();
    await expect(
      page.getByText(
        'Паролата трябва да съдържа: поне 8 символа, главна латинска буква (A–Z), символ, напр. ! ? @ # $ %.',
      ),
    ).toBeVisible();
    await expect(page.getByText('Паролите не съвпадат.')).toBeVisible();
  });

  test('the password checklist updates while typing', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/register.html');
    const input = page.getByLabel('Парола', { exact: true });
    const rules = page.locator('[data-password-rules="reg-password"]');
    const rule = (id: string) => rules.locator(`[data-rule="${id}"]`);
    await expect(input).toHaveAccessibleDescription(/Поне 8 символа\s*: липсва/);
    for (const id of ['length', 'lower', 'upper', 'digit', 'symbol'])
      await expect(rule(id)).toHaveAttribute('data-ok', 'false');

    await input.pressSequentially('parola');
    await expect(rule('lower')).toHaveAttribute('data-ok', 'true');
    await expect(rule('upper')).toHaveAttribute('data-ok', 'false');
    await input.fill('Parola1');
    await expect(rule('upper')).toHaveAttribute('data-ok', 'true');
    await expect(rule('digit')).toHaveAttribute('data-ok', 'true');
    await expect(rule('length')).toHaveAttribute('data-ok', 'false');
    await input.fill('Parola1!');
    for (const id of ['length', 'lower', 'upper', 'digit', 'symbol'])
      await expect(rule(id)).toHaveAttribute('data-ok', 'true');
    await expect(rule('symbol')).toContainText('изпълнено');
    // Cyrillic letters do not count for Supabase
    await input.fill('Парола1!');
    await expect(rule('lower')).toHaveAttribute('data-ok', 'false');
    await expect(rule('upper')).toHaveAttribute('data-ok', 'false');
  });

  test('the reset page shows the same checklist', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/reset-password.html');
    await expect(page.locator('[data-password-rules="reset-password"] li')).toHaveCount(5);
  });

  test('signs up and asks to confirm the e-mail', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto('/register.html');
    await page.getByLabel('Име и фамилия').fill('  Ана   Иванова ');
    await page.getByLabel('Имейл').fill(' Ana@Test.BG ');
    await page.getByLabel('Телефон (по желание)').fill('0888 123-456');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByLabel('Повтори паролата').fill('Parola123!');
    await page.getByLabel(/приемам Общите условия/i).check();
    await page.getByRole('button', { name: 'Създай профил' }).click();

    const panel = page.locator('[data-view="check-email"]');
    await expect(panel).toBeVisible();
    await expect(panel).toBeFocused();
    await expect(panel.getByText('ana@test.bg')).toBeVisible();

    const signup = calls.find((c) => c.path.startsWith('/auth/v1/signup'))!;
    expect(signup.body).toMatchObject({
      email: 'ana@test.bg',
      password: 'Parola123!',
      data: { full_name: 'Ана Иванова', phone: '0888123456' },
    });
    expect(signup.body?.data).not.toHaveProperty('role');
    expect(signup.path).toContain('redirect_to=');
  });

  test('shows a friendly message when the e-mail is taken', async ({ page }) => {
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/auth/v1/signup') ? authError(422, 'user_already_exists') : undefined,
    });
    await page.goto('/register.html');
    await page.getByLabel('Име и фамилия').fill('Ана');
    await page.getByLabel('Имейл').fill('ana@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByLabel('Повтори паролата').fill('Parola123!');
    await page.getByLabel(/приемам Общите условия/i).check();
    await page.getByRole('button', { name: 'Създай профил' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Вече има профил' })).toBeVisible();
  });

  test('password can be shown and hidden', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/register.html');
    const input = page.getByLabel('Парола', { exact: true });
    await input.fill('Parola123!');
    const toggle = page.locator('[data-toggle-password="reg-password"]');
    await toggle.click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAccessibleName('Скрий паролата');
    await toggle.click();
    await expect(input).toHaveAttribute('type', 'password');
  });
});

test.describe('login', () => {
  test('wrong credentials show an error and keep the user on the page', async ({ page }) => {
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/auth/v1/token') ? authError(400, 'invalid_credentials') : undefined,
    });
    await page.goto('/login.html');
    await page.getByLabel('Имейл').fill('ana@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('wrong-pass1');
    await page.getByRole('button', { name: 'Вход' }).click();
    await expect(page.getByText('Грешен имейл или парола.')).toBeVisible();
    await expect(page).toHaveURL(/login\.html$/);
  });

  test('unconfirmed e-mail offers to resend the link', async ({ page }) => {
    const calls = await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/auth/v1/token') ? authError(400, 'email_not_confirmed') : undefined,
    });
    await page.goto('/login.html');
    await page.getByLabel('Имейл').fill('ana@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();
    await expect(page.getByText(/Имейлът още не е потвърден/)).toBeVisible();
    await page.getByRole('button', { name: /Изпрати отново/ }).click();
    await expect(page.getByText(/Изпратихме ти нов линк/)).toBeVisible();
    expect(calls.some((c) => c.path.startsWith('/auth/v1/resend'))).toBe(true);
  });

  test('signs in, edits the profile and signs out', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto('/login.html');
    await page.getByLabel('Имейл').fill('ana@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();

    await expect(page).toHaveURL(/account\.html$/);
    await expect(page.getByRole('heading', { name: 'Здравей, Ана!' })).toBeVisible();
    await expect(page.getByText('ana@test.bg')).toBeVisible();
    await expect(page.locator('[data-slot="role"]')).toHaveText('Клиент');
    await expect(page.getByText('Администраторски достъп')).toBeHidden();
    await expect(page.getByLabel('Име и фамилия')).toHaveValue('Ана Иванова');

    await page.getByLabel('Име и фамилия').fill('Анна Петрова');
    await page.getByLabel('Телефон (по желание)').fill('+359 888 111 222');
    await page.getByRole('button', { name: 'Запази промените' }).click();
    await expect(page.getByText('Промените са запазени.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Здравей, Анна!' })).toBeVisible();
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toContain(`id=eq.${CLIENT.id}`);
    expect(patch.body).toEqual({ full_name: 'Анна Петрова', phone: '+359888111222' });

    await page.getByRole('button', { name: 'Изход' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-account-link]')).toHaveAccessibleName('Вход');
    expect(await page.evaluate(() => localStorage.getItem('mp-auth'))).toBeNull();
  });

  test('returns to a safe "next" page only', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/login.html?next=//evil.example/x');
    await page.getByLabel('Имейл').fill('ana@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();
    await expect(page).toHaveURL(/\/account\.html$/);
  });
});

test.describe('account page', () => {
  test('redirects to the login page when signed out', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/account.html');
    await expect(page).toHaveURL(/login\.html\?next=account\.html$/);
  });

  test('an expired session is cleared and sends the user to log in', async ({ page }) => {
    await signInAs(page, CLIENT);
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/auth/v1/user') ? authError(403, 'session_not_found') : undefined,
    });
    await page.goto('/account.html');
    await expect(page).toHaveURL(/login\.html\?next=account\.html$/);
  });

  test('the admin sees the admin badge', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(page.locator('[data-slot="role"]')).toHaveText('Администратор');
    await expect(page.getByText('Администраторски достъп')).toBeVisible();
  });

  test('a database error on save is shown, not swallowed', async ({ page }) => {
    await signInAs(page, CLIENT);
    await mockSupabase(page, {
      handler: (c) =>
        c.method === 'PATCH'
          ? { status: 403, body: { code: '42501', message: 'permission denied' } }
          : undefined,
    });
    await page.goto('/account.html');
    await page.getByRole('button', { name: 'Запази промените' }).click();
    await expect(page.getByText('Нямаш права за това действие.')).toBeVisible();
  });

  test('the header shows "Моят профил" when signed in', async ({ page }) => {
    await signInAs(page, CLIENT);
    await page.goto('/');
    const link = page.locator('[data-account-link]');
    await expect(link).toHaveAttribute('href', '/account.html');
    await expect(link).toHaveAccessibleName('Моят профил');
  });

  test('the header shows "Вход" when signed out', async ({ page }) => {
    await page.goto('/');
    const link = page.locator('[data-account-link]');
    await expect(link).toHaveAttribute('href', '/login.html');
    await expect(link).toHaveAccessibleName('Вход');
    await expect(link).toBeVisible();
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

  test('sets a new password from the e-mail link', async ({ page }) => {
    const calls = await mockSupabase(page);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await page.goto(
      `/reset-password.html#access_token=${fakeJwt(CLIENT)}&expires_at=${exp}&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery`,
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

test.describe('account pages – layout and accessibility', () => {
  test('every e-mail field uses the placeholder "email"', async ({ page }) => {
    await mockSupabase(page);
    for (const path of ['/login.html', '/register.html', '/forgot-password.html']) {
      await page.goto(path);
      const email = page.locator('input[type="email"]');
      await expect(email).toHaveCount(1);
      await expect(email).toHaveAttribute('placeholder', 'email');
    }
  });

  for (const path of ['/login.html', '/register.html', '/forgot-password.html']) {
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

  test('account page has no WCAG 2.1 AA violations', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(page.getByText('Администраторски достъп')).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    await expectNoHorizontalScroll(page);
  });
});
