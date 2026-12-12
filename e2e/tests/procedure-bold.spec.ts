import AxeBuilder from '@axe-core/playwright';
import {
  ADMIN,
  demoContent,
  expect,
  mockSupabase,
  signInAs,
  test,
  type SupabaseCall,
} from './fixtures';

// "Удебели името" (Delyan, 2026-12-11): the admin marks a procedure in "Процедури" and its name is
// shown in bold on the price page and on the procedures page.

const rpc = (calls: SupabaseCall[], name: string) =>
  calls.filter((c) => c.path.startsWith(`/rest/v1/rpc/${name}`));

function boldContent() {
  const c = demoContent();
  (c.prices[0]!.items[0] as { bold?: boolean }).bold = true;
  return c;
}

test.describe('Bold procedure names', () => {
  test('admin: "Удебели името" previews the name in bold and is saved with the price list', async ({
    page,
  }) => {
    await signInAs(page, ADMIN);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const boxes = form.getByRole('checkbox', { name: /Удебели името/ });
    await expect(boxes).toHaveCount(3);
    await expect(boxes.first()).not.toBeChecked();
    const name = form.getByRole('heading', { level: 4 }).first();
    await expect(name).toHaveText('PhiBrows микроблейдинг');
    await expect(name).toHaveCSS('font-weight', '500');

    await boxes.first().check();
    await expect(name).toHaveCSS('font-weight', '700');
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');
    const axe = await new AxeBuilder({ page })
      .include('form[data-content-editor="procedures"]')
      .analyze();
    expect(axe.violations).toEqual([]);

    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: { name: string; bold?: boolean }[];
    }[];
    expect(groups[0]!.items[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      price: '249 €',
      bold: true,
    });
    // the others are left without the flag (not bold)
    expect(groups[0]!.items[1]).toEqual({ name: 'Ретуш', price: '79 €' });

    // unchecking takes the flag away again
    await boxes.first().uncheck();
    await expect(name).toHaveCSS('font-weight', '500');
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect
      .poll(() => {
        const g = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
          items: object[];
        }[];
        return g[0]!.items[0];
      })
      .toEqual({ name: 'PhiBrows микроблейдинг', price: '249 €' });
  });

  test('a bold procedure is bold on the price page; the others are not', async ({ page }) => {
    const c = boldContent();
    await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/prices.html');
    const brows = page.getByRole('tabpanel', { name: 'Вежди' });
    const bold = brows.locator('.pricelist__name.is-bold');
    await expect(bold).toHaveText('PhiBrows микроблейдинг');
    await expect(bold).toHaveCSS('font-weight', '700');
    await expect(brows.getByRole('rowheader', { name: 'Ретуш' })).toHaveCSS('font-weight', '400');
    // the row is still read as name + price
    await expect(brows.getByRole('row', { name: /PhiBrows микроблейдинг/ })).toContainText('249 €');
  });

  test('a bold procedure is bolder on the procedures page', async ({ page }) => {
    const c = boldContent();
    await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/services.html');
    const brows = page.getByRole('tabpanel', { name: 'Вежди' });
    const names = brows.locator('.procedure-card__name');
    await expect(names.first()).toHaveClass(/is-bold/);
    await expect(names.first()).toHaveCSS('font-weight', '800');
    await expect(names.nth(1)).toHaveCSS('font-weight', '600');
  });
});
