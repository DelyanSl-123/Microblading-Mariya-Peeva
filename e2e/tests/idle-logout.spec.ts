import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  ADMIN,
  AUTH_STORAGE_KEY,
  GOOD_CODE,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  sessionFor,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// The admin's session ends after 30 minutes without activity, in every tab, and also when the
// page is opened again later (Delyan, 2026-12-07). Unit cases: frontend/test/idle-session.test.ts.

const ACTIVITY_KEY = 'mp-last-activity';
const NOTICE = 'Сесията беше прекратена след 30 минути без активност. Моля, влез отново.';

const logouts = (calls: SupabaseCall[]) =>
  calls.filter((c) => c.path.startsWith('/auth/v1/logout'));

/** Stores the last activity `minutesAgo` before the page's own clock (set before any script). */
async function lastActivity(page: Page, minutesAgo: number) {
  await page.addInitScript(
    ([key, ago]) => {
      // Only once: a reload must see what the page itself wrote.
      if (!sessionStorage.getItem('idle-seeded')) {
        sessionStorage.setItem('idle-seeded', '1');
        localStorage.setItem(key as string, String(Date.now() - (ago as number) * 60_000));
      }
    },
    [ACTIVITY_KEY, minutesAgo] as const,
  );
}

/** Like signInAs, but only for the first page: the login page after a sign-out sees the truth. */
async function signInOnce(page: Page) {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('session-seeded')) return;
      sessionStorage.setItem('session-seeded', '1');
      localStorage.setItem(key as string, value as string);
    },
    [AUTH_STORAGE_KEY, JSON.stringify(sessionFor(ADMIN))] as const,
  );
}

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

const adminView = (page: Page) => page.locator('[data-admin]');

test.describe('login page notice', () => {
  test('explains why the admin was signed out', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/login.html?reason=idle&next=account.html');
    const notice = page.getByText(NOTICE);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute('role', 'status');
    await expectNoHorizontalScroll(page);
  });

  for (const theme of ['light', 'dark'] as const)
    test(`has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockSupabase(page, { user: ADMIN });
      await page.goto('/login.html?reason=idle');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByText(NOTICE)).toBeVisible();
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(violations).toEqual([]);
    });

  test('is not shown on a normal visit', async ({ page }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/login.html');
    await expect(page.getByLabel('Имейл')).toBeVisible();
    await expect(page.getByText(NOTICE)).toBeHidden();
  });
});

test.describe('admin page', () => {
  test('signs out after 30 minutes without activity', async ({ page }) => {
    await page.clock.install();
    await signInOnce(page);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(adminView(page)).toBeVisible();

    await page.clock.runFor('29:00');
    await expect(adminView(page)).toBeVisible();
    await page.clock.runFor('01:15');
    await expect(page).toHaveURL(/login\.html\?reason=idle&next=account\.html$/);
    await expect(page.getByText(NOTICE)).toBeVisible();
    expect(logouts(calls)).toHaveLength(1);
    expect(await stored(page, AUTH_STORAGE_KEY)).toBeNull();
  });

  test('typing and moving the mouse keep the session', async ({ page }) => {
    await page.clock.install();
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(adminView(page)).toBeVisible();

    await page.clock.runFor('25:00');
    await page.mouse.move(200, 300);
    await page.mouse.move(260, 340);
    await page.clock.runFor('25:00');
    await page.keyboard.press('Tab');
    await page.clock.runFor('25:00');
    await expect(adminView(page)).toBeVisible();
    await expect(page).toHaveURL(/account\.html$/);
  });

  test('opening the page after 30 idle minutes does not continue the session', async ({ page }) => {
    await signInOnce(page);
    await lastActivity(page, 31);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(page).toHaveURL(/login\.html\?reason=idle/);
    await expect(page.getByText(NOTICE)).toBeVisible();
    expect(logouts(calls)).toHaveLength(1);
    // The old session was not renewed or used to read admin data.
    expect(calls.filter((c) => c.path.startsWith('/auth/v1/token'))).toHaveLength(0);
    expect(calls.filter((c) => c.path.startsWith('/rest/v1/'))).toHaveLength(0);
    expect(await stored(page, AUTH_STORAGE_KEY)).toBeNull();
    expect(await stored(page, ACTIVITY_KEY)).toBeNull();
  });

  test('29 minutes later the session continues', async ({ page }) => {
    await signInAs(page, ADMIN);
    await lastActivity(page, 29);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(adminView(page)).toBeVisible();
  });

  test('a new sign-in starts the 30 minutes again (old activity time is ignored)', async ({
    page,
  }) => {
    await lastActivity(page, 120);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/login.html');
    await page.getByLabel('Имейл').fill('maria@test.bg');
    await page.getByLabel('Парола', { exact: true }).fill('Parola123!');
    await page.getByRole('button', { name: 'Вход' }).click();
    await page.getByLabel('Код от Google Authenticator').filter({ visible: true }).fill(GOOD_CODE);
    await page.getByRole('button', { name: 'Потвърди' }).click();
    await expect(page).toHaveURL(/account\.html$/);
    await expect(adminView(page)).toBeVisible();
  });

  test('activity in another tab keeps this tab signed in', async ({ page, context }) => {
    await page.clock.install();
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html');
    await expect(adminView(page)).toBeVisible();
    await page.clock.runFor('20:00');
    // Another tab of the same site writes its activity to the shared storage.
    const other = await context.newPage();
    await mockSupabase(other, { user: ADMIN });
    await other.goto('/login.html');
    await other.evaluate(([key, at]) => localStorage.setItem(key, String(at)), [
      ACTIVITY_KEY,
      await page.evaluate(() => Date.now()),
    ] as const);
    await page.clock.runFor('20:00');
    await expect(adminView(page)).toBeVisible();
    await page.clock.runFor('10:30');
    await expect(page).toHaveURL(/login\.html\?reason=idle/);
  });
});

test.describe('home page', () => {
  test('after 30 idle minutes the admin link is gone and the session is ended', async ({
    page,
  }) => {
    await signInOnce(page);
    await lastActivity(page, 45);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(() => stored(page, AUTH_STORAGE_KEY)).toBeNull();
    await expect(page.locator('[data-admin-link]')).toHaveCount(0);
    expect(logouts(calls)).toHaveLength(1);
    await expect(page).toHaveURL(/\/$/);
  });

  test('an open home page signs the admin out after 30 minutes', async ({ page }) => {
    await page.clock.install();
    await signInAs(page, ADMIN);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/');
    await expect(page.locator('[data-admin-link]').first()).toBeAttached();
    await page.clock.runFor('30:30');
    await expect(page).toHaveURL(/login\.html\?reason=idle/);
    await expect(page.getByText(NOTICE)).toBeVisible();
    expect(logouts(calls)).toHaveLength(1);
  });
});
