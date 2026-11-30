import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  dbError,
  expect,
  expectNoHorizontalScroll,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// Gift vouchers against a mocked Supabase + Stripe. The payment rules (only the signed webhook
// marks a voucher paid, codes, limits) are tested in supabase/tests/gift_vouchers.test.sql and
// frontend/test/vouchers.test.ts.

const TOKEN = '6c9179c4-ab2d-41b6-9449-1e387effb1e9';
const STRIPE_URL = 'https://checkout.stripe.com/c/pay/cs_test_e2e';

function voucher(patch: Record<string, unknown> = {}) {
  return {
    status: 'paid',
    code: 'MP-7KQ4-XN2P',
    amount_cents: 15000,
    recipient_name: 'Мама',
    message: 'Честит рожден ден!\nПодари си време за себе си.',
    buyer_name: 'Ана',
    paid_at: '2026-11-30T12:00:00Z',
    expires_at: '2027-11-30T12:00:00Z',
    redeemed_at: null,
    ...patch,
  };
}

test.describe('buy page', () => {
  test('live preview, custom amount and message counter', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('gift.html');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Подари');
    const card = page.locator('[data-voucher-card]');
    await expect(page.getByRole('radio', { name: '100 €' })).toBeChecked();
    await expect(card.locator('[data-v="amount"]')).toHaveText('100 €');

    await page.getByRole('radio', { name: '150 €' }).check();
    await expect(card.locator('[data-v="amount"]')).toHaveText('150 €');
    await expect(page.getByRole('button', { name: /Плати 150 €/ })).toBeVisible();

    await page.getByRole('radio', { name: 'Друга сума' }).check();
    const custom = page.getByLabel('Друга сума в евро');
    await expect(custom).toBeFocused();
    await custom.fill('75');
    await expect(card.locator('[data-v="amount"]')).toHaveText('75 €');

    await page.getByLabel('За кого е подаръкът').fill('Ния');
    await page.getByLabel('Лично пожелание (по желание)').fill('Обичам те 💖');
    await page.getByLabel('Твоето име').fill('Ана Иванова');
    await expect(card.locator('[data-v="recipient"]')).toHaveText('Ния');
    await expect(card.locator('[data-v="message"]')).toHaveText('Обичам те 💖');
    await expect(card.locator('[data-v="from"]')).toHaveText('С обич, Ана');
    await expect(page.locator('[data-count]')).toHaveText('11 / 300');
    await expectNoHorizontalScroll(page);
  });

  test('shows errors for an empty form and an amount out of range', async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto('gift.html');
    await page.getByRole('radio', { name: 'Друга сума' }).check();
    await page.getByLabel('Друга сума в евро').fill('5');
    await page.getByRole('button', { name: /Плати/ }).click();
    await expect(page.locator('[data-error-for="amount"]')).toHaveText(
      'Сумата трябва да е между 20 и 500 €.',
    );
    await expect(page.locator('[data-error-for="recipientName"]')).not.toBeEmpty();
    await expect(page.locator('[data-error-for="buyerName"]')).not.toBeEmpty();
    await expect(page.locator('[data-error-for="buyerEmail"]')).not.toBeEmpty();
    await expect(page.getByLabel('Друга сума в евро')).toBeFocused();
    await expect(page.getByLabel('Друга сума в евро')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.filter((c) => c.path.includes('voucher-checkout'))).toEqual([]);

    await page.getByLabel('Друга сума в евро').fill('20');
    await expect(page.locator('[data-error-for="amount"]')).toBeEmpty();
  });

  test('pays with Stripe and shows the voucher after the payment', async ({ page }) => {
    let polls = 0;
    const calls = await mockSupabase(page, {
      handler: (c: SupabaseCall) => {
        if (c.path.startsWith('/functions/v1/voucher-checkout'))
          return { status: 200, body: { url: STRIPE_URL } };
        if (c.path.startsWith('/rest/v1/rpc/voucher_public'))
          // The webhook arrives a moment after the redirect: first "pending", then "paid".
          return {
            status: 200,
            body: [polls++ === 0 ? voucher({ status: 'pending', code: null }) : voucher()],
          };
        return undefined;
      },
    });
    // Stand-in for the Stripe page: "pays" and returns to the success URL.
    await page.route('https://checkout.stripe.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Stripe</title><a href="${page
          .url()
          .replace(/gift\.html.*$/, '')}voucher.html?t=${TOKEN}&paid=1">Pay</a>`,
      }),
    );
    await page.goto('gift.html');
    await page.getByRole('radio', { name: '150 €' }).check();
    await page.getByLabel('За кого е подаръкът').fill('Мама');
    await page
      .getByLabel('Лично пожелание (по желание)')
      .fill('Честит рожден ден!\nПодари си време за себе си.');
    await page.getByLabel('Твоето име').fill('Ана Иванова');
    await page.getByLabel('Имейл').fill('Ana@Test.bg');
    await page.getByRole('button', { name: /Плати 150 €/ }).click();
    await page.waitForURL(STRIPE_URL);

    const checkout = calls.find((c) => c.path.startsWith('/functions/v1/voucher-checkout'));
    expect(checkout?.body).toEqual({
      amount: 150,
      recipientName: 'Мама',
      message: 'Честит рожден ден!\nПодари си време за себе си.',
      buyerName: 'Ана Иванова',
      buyerEmail: 'ana@test.bg',
    });

    await page.getByRole('link', { name: 'Pay' }).click();
    await expect(page.getByText('Плащането е успешно')).toBeVisible({ timeout: 10_000 });
    const card = page.locator('[data-voucher-card]');
    await expect(card.locator('[data-v="code"]')).toHaveText('MP-7KQ4-XN2P');
    await expect(card.locator('[data-v="amount"]')).toHaveText('150 €');
    await expect(card.locator('[data-v="expires"]')).toHaveText('30.11.2027');
    await expect(card.locator('[data-v="from"]')).toHaveText('С обич, Ана');
    expect(polls).toBeGreaterThanOrEqual(2);
    await expectNoHorizontalScroll(page);
  });

  test('payments not configured yet: a clear message, the form stays', async ({ page }) => {
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/functions/v1/voucher-checkout')
          ? { status: 503, body: { error: 'payments_not_configured' } }
          : undefined,
    });
    await page.goto('gift.html');
    await page.getByLabel('За кого е подаръкът').fill('Мама');
    await page.getByLabel('Твоето име').fill('Ана Иванова');
    await page.getByLabel('Имейл').fill('ana@test.bg');
    await page.getByRole('button', { name: /Плати/ }).click();
    await expect(page.locator('[data-form-status]')).toContainText('все още не е активирано');
    await expect(page.getByRole('button', { name: /Плати 100 €/ })).toBeEnabled();
  });

  test('a cancelled payment brings back the filled form', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('gift.html');
    await page.evaluate(() =>
      sessionStorage.setItem(
        'mp-gift-draft',
        JSON.stringify({
          amountChoice: '200',
          recipientName: 'Ина',
          message: 'Здравей',
          buyerName: 'Ана',
          buyerEmail: 'ana@test.bg',
        }),
      ),
    );
    await page.goto('gift.html?cancelled=1');
    await expect(page.locator('[data-form-status]')).toContainText('нищо не е таксувано');
    await expect(page.getByRole('radio', { name: '200 €' })).toBeChecked();
    await expect(page.getByLabel('За кого е подаръкът')).toHaveValue('Ина');
  });
});

test.describe('voucher page', () => {
  const view = async (page: import('@playwright/test').Page, body: unknown, status = 200) => {
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/rest/v1/rpc/voucher_public') ? { status, body } : undefined,
    });
  };

  test('opened later from the shared link', async ({ page }) => {
    await view(page, [voucher()]);
    await page.goto(`voucher.html?t=${TOKEN}`);
    await expect(page.locator('[data-view-eyebrow]')).toHaveText('Подаръчен ваучер');
    await expect(page.getByRole('button', { name: 'Принтирай или запази PDF' })).toBeVisible();
    await expect(page.locator('[data-v="stamp"]')).toBeHidden();
  });

  test('used and expired vouchers are stamped', async ({ page }) => {
    await view(page, [voucher({ status: 'redeemed', redeemed_at: '2026-12-10T10:00:00Z' })]);
    await page.goto(`voucher.html?t=${TOKEN}`);
    await expect(page.locator('[data-v="stamp"]')).toHaveText('Използван');
    await expect(page.locator('[data-view-lead]')).toContainText('10.12.2026');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await view(page, [voucher({ expires_at: '2026-01-01T10:00:00Z' })]);
    await page.goto(`voucher.html?t=${TOKEN}`);
    await expect(page.locator('[data-v="stamp"]')).toHaveText('Изтекъл');
  });

  test('broken, unknown and unpaid links', async ({ page }) => {
    await page.goto('voucher.html?t=abc');
    await expect(page.locator('[data-view-status]')).toContainText('непълен или грешен');

    await view(page, []);
    await page.goto(`voucher.html?t=${TOKEN}`);
    await expect(page.locator('[data-view-status]')).toContainText('Не намираме такъв ваучер');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await view(page, [voucher({ status: 'cancelled', code: null })]);
    await page.goto(`voucher.html?t=${TOKEN}`);
    await expect(page.locator('[data-view-status]')).toContainText('не е завършено');
    await expect(page.locator('[data-view-body]')).toBeHidden();
  });

  test('copy link removes the "just paid" flag', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await view(page, [voucher()]);
    await page.goto(`voucher.html?t=${TOKEN}&paid=1`);
    await page.getByRole('button', { name: 'Копирай линка' }).click();
    await expect(page.locator('[data-copy-status]')).toContainText('Линкът е копиран');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(new RegExp(`voucher\\.html\\?t=${TOKEN}$`));
  });
});

test.describe('admin', () => {
  const rows = () => [
    {
      id: 'a1',
      code: 'MP-7KQ4-XN2P',
      view_token: TOKEN,
      amount_cents: 15000,
      status: 'paid',
      recipient_name: 'Мама',
      message: '',
      buyer_name: 'Ана Иванова',
      buyer_email: 'ana@test.bg',
      created_at: '2026-11-30T11:59:00Z',
      paid_at: '2026-11-30T12:00:00Z',
      expires_at: '2099-11-30T12:00:00Z',
      redeemed_at: null,
      redeemed_note: '',
    },
    {
      id: 'a2',
      code: 'MP-AAAA-BBBB',
      view_token: '02e8bcec-114f-45b6-bcd6-c77cc3d28ae9',
      amount_cents: 5000,
      status: 'redeemed',
      recipient_name: 'Ина',
      message: '',
      buyer_name: 'Боби',
      buyer_email: 'b@test.bg',
      created_at: '2026-10-30T11:59:00Z',
      paid_at: '2026-10-30T12:00:00Z',
      expires_at: '2027-10-30T12:00:00Z',
      redeemed_at: '2026-11-15T12:00:00Z',
      redeemed_note: 'Микроблейдинг',
    },
  ];

  test('lists vouchers and marks one as used', async ({ page }) => {
    await signInAs(page, ADMIN);
    let redeemed = false;
    const calls = await mockSupabase(page, {
      user: ADMIN,
      handler: (c) => {
        if (c.path.startsWith('/rest/v1/rpc/admin_vouchers'))
          return {
            status: 200,
            body: rows().map((r) =>
              r.id === 'a1' && redeemed
                ? { ...r, status: 'redeemed', redeemed_at: '2026-12-01T10:00:00Z' }
                : r,
            ),
          };
        if (c.path.startsWith('/rest/v1/rpc/admin_redeem_voucher')) {
          if (c.body?.p_code === 'MP-AAAA-BBBB') return dbError(400, 'voucher_already_redeemed');
          redeemed = true;
          return { status: 200, body: {} };
        }
        return undefined;
      },
    });
    await page.goto('account.html#vouchers');
    const panel = page.locator('[data-admin-vouchers]');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-active-count]')).toHaveText('Активни: 1');
    const first = panel.locator('.voucher-row[data-code="MP-7KQ4-XN2P"]');
    await expect(first.locator('.status-badge')).toHaveText('Активен');
    await expect(panel.locator('.voucher-row[data-code="MP-AAAA-BBBB"]')).toContainText(
      'Микроблейдинг',
    );

    // A used voucher cannot be used again (typed in lower case with spaces).
    await panel.getByLabel('Код на ваучера').fill(' mp aaaa bbbb ');
    await panel.getByRole('button', { name: 'Маркирай като използван' }).click();
    await expect(panel.locator('[data-redeem-form] [data-form-status]')).toHaveText(
      'Този ваучер вече е използван.',
    );

    // Invalid code format is caught before calling the server.
    await panel.getByLabel('Код на ваучера').fill('MP-12');
    await panel.getByRole('button', { name: 'Маркирай като използван' }).click();
    await expect(panel.locator('[data-error-for="code"]')).toHaveText(
      'Кодът е във вида MP-XXXX-XXXX.',
    );

    // The row button asks first; "Назад" leaves it unchanged.
    await first.getByRole('button', { name: /Маркирай ваучер MP-7KQ4-XN2P/ }).click();
    await first.getByRole('button', { name: 'Назад' }).click();
    expect(redeemed).toBe(false);
    await first.getByRole('button', { name: /Маркирай ваучер MP-7KQ4-XN2P/ }).click();
    await first.getByRole('button', { name: 'Да, използван' }).click();
    await expect(panel.locator('> [data-list-status]')).toHaveText(
      'Ваучер MP-7KQ4-XN2P е отбелязан като използван.',
    );
    await expect(panel.locator('.voucher-row[data-code="MP-7KQ4-XN2P"] .status-badge')).toHaveText(
      'Използван',
    );
    const redeemCalls = calls.filter((c) => c.path.startsWith('/rest/v1/rpc/admin_redeem_voucher'));
    expect(redeemCalls.map((c) => c.body?.p_code)).toEqual(['MP-AAAA-BBBB', 'MP-7KQ4-XN2P']);
    await expectNoHorizontalScroll(page);
  });
});

test('home page links to the gift vouchers', async ({ page }) => {
  await page.goto('/');
  await page.locator('#gift').getByRole('link', { name: 'Подари ваучер' }).click();
  await expect(page).toHaveURL(/gift\.html$/);
});

for (const theme of ['light', 'dark'] as const) {
  test(`gift pages have no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await mockSupabase(page, {
      handler: (c) =>
        c.path.startsWith('/rest/v1/rpc/voucher_public')
          ? { status: 200, body: [voucher()] }
          : undefined,
    });
    for (const url of ['gift.html', `voucher.html?t=${TOKEN}`]) {
      await page.goto(url);
      await expect(page.locator('[data-voucher-card]').first()).toBeVisible();
      await page
        .getByRole('button', { name: /Плати|Принтирай/ })
        .first()
        .waitFor();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        results.violations.map((v) => `${url} ${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
      ).toEqual([]);
    }
  });
}
