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

// "Удебели името" (Delyan, 2026-12-11): the admin marks a name and it is shown in bold. Since
// procedures and prices are separate (14 Dec), the flag is set on its own in each list: in
// "Ценоразпис" for the price page, in "Процедури" for the procedures page.

const rpc = (calls: SupabaseCall[], name: string) =>
  calls.filter((c) => c.path.startsWith(`/rest/v1/rpc/${name}`));

/** The first price row is bold; on the procedures page only the second procedure is. */
function boldContent() {
  const c = demoContent();
  (c.prices[0]!.items[0] as { bold?: boolean }).bold = true;
  c.procedures[1]!.bold = true;
  return c;
}

test.describe('Bold procedure names', () => {
  test('admin "Процедури": "Удебели името" previews the name in bold, saved with the procedures', async ({
    page,
  }) => {
    await signInAs(page, ADMIN);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    const boxes = form.getByRole('checkbox', { name: /Удебели името/ });
    await expect(boxes).toHaveCount(3);
    await expect(boxes.first()).not.toBeChecked();
    const name = form.getByRole('textbox', { name: 'Име на процедурата' }).first();
    await expect(name).toHaveValue('PhiBrows микроблейдинг');
    await expect(name).not.toHaveCSS('font-weight', '700');

    await boxes.first().check();
    await expect(name).toHaveCSS('font-weight', '700');
    await expect(form.locator('.save-bar__note')).toHaveText('Има незапазени промени.');
    const axe = await new AxeBuilder({ page })
      .include('form[data-content-editor="procedures"]')
      .analyze();
    expect(axe.violations).toEqual([]);

    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Процедурите са запазени');
    const saved = () =>
      rpc(calls, 'admin_save_procedures').at(-1)!.body!.p_items as {
        name: string;
        bold?: boolean;
      }[];
    expect(saved()[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      category: 'brows',
      slug: 'mikrobleyding',
      bold: true,
    });
    // the others are left without the flag (not bold), and the price list is not saved
    expect(saved()[1]).toEqual({
      name: 'Ретуш',
      category: 'brows',
      slug: 'retush',
      sectionOf: ['mikrobleyding'],
    });
    expect(rpc(calls, 'admin_save_prices')).toHaveLength(0);

    // unchecking takes the flag away again
    await boxes.first().uncheck();
    await expect(name).not.toHaveCSS('font-weight', '700');
    await form.getByRole('button', { name: 'Запази процедурите' }).click();
    await expect
      .poll(() => saved()[0])
      .toEqual({
        name: 'PhiBrows микроблейдинг',
        category: 'brows',
        slug: 'mikrobleyding',
      });
  });

  test('admin "Ценоразпис": "Удебели името" is saved with the price list only', async ({
    page,
  }) => {
    await signInAs(page, ADMIN);
    const calls = await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const form = page.locator('form[data-content-editor="prices"]');
    const boxes = form.getByRole('checkbox', { name: /Удебели името/ });
    await expect(boxes).toHaveCount(3);
    await boxes.nth(1).check();
    await expect(form.getByRole('textbox', { name: 'Процедура' }).nth(1)).toHaveCSS(
      'font-weight',
      '700',
    );
    await form.getByRole('button', { name: 'Запази ценоразписа' }).click();
    await expect(form.locator('[data-form-status]')).toContainText('Ценоразписът е запазен');
    const groups = rpc(calls, 'admin_save_prices').at(-1)!.body!.p_groups as {
      items: object[];
    }[];
    expect(groups[0]!.items[1]).toEqual({
      name: 'Ретуш',
      price: '79 €',
      procedure: 'retush',
      bold: true,
    });
    expect(groups[0]!.items[0]).toEqual({
      name: 'PhiBrows микроблейдинг',
      price: '249 €',
      procedure: 'mikrobleyding',
    });
    expect(rpc(calls, 'admin_save_procedures')).toHaveLength(0);
  });

  test('a bold price row is bold on the price page; the others are not', async ({ page }) => {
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

  test('a bold procedure is bolder on the procedures page, whatever the price list says', async ({
    page,
  }) => {
    const c = boldContent();
    await mockSupabase(page, {
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/site_content') ? { status: 200, body: c } : undefined,
    });
    await page.goto('/services.html');
    const brows = page.getByRole('tabpanel', { name: 'Вежди' });
    const names = brows.locator('.procedure-card__name');
    await expect(names.nth(1)).toHaveClass(/is-bold/);
    await expect(names.nth(1)).toHaveCSS('font-weight', '800');
    // bold in the price list only: normal here
    await expect(names.first()).not.toHaveClass(/is-bold/);
    await expect(names.first()).toHaveCSS('font-weight', '600');
  });
});
