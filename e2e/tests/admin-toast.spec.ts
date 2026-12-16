import AxeBuilder from '@axe-core/playwright';
import { ADMIN, dbError, expect, mockSupabase, signInAs, test } from './fixtures';

// Admin page: success and error messages appear as a bubble at the very top of the screen.

test.describe('admin page: messages as bubbles at the top', () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN);
  });

  test('a save shows a green bubble at the top, even when the page is scrolled down', async ({
    page,
  }) => {
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const form = page.locator('form[data-content-editor="procedures"]');
    await form.getByRole('textbox', { name: 'Текст на страницата' }).first().fill('Нов текст');
    const save = form.getByRole('button', { name: 'Запази процедурите' });
    await save.scrollIntoViewIfNeeded();
    await save.click();

    const toast = page.locator('.toast-stack .toast--success');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('Процедурите са запазени');
    const box = (await toast.boundingBox())!;
    expect(box.y).toBeLessThan(40);
    // shown once: the line in the form is hidden
    await expect(form.locator('[data-form-status]')).toBeHidden();
    const results = await new AxeBuilder({ page })
      .include('.toast-stack')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    // it closes itself
    await expect(toast).toBeHidden({ timeout: 9000 });
  });

  test('an error is shown in the same place and stays until it is closed', async ({ page }) => {
    await mockSupabase(page, {
      user: ADMIN,
      handler: ({ path }) =>
        path.startsWith('/rest/v1/rpc/admin_save_faq')
          ? dbError(400, 'DELETE requires a WHERE clause', '21000')
          : undefined,
    });
    await page.goto('/account.html#faq');
    const form = page.locator('form[data-content-editor="faq"]');
    await form.getByRole('textbox').first().fill('Боли ли изобщо?');
    await form.getByRole('button', { name: /^Запази/ }).click();

    const toast = page.locator('.toast-stack [role="alert"] .toast--error');
    await expect(toast).toContainText(
      'Сървърът върна грешка (21000: DELETE requires a WHERE clause)',
    );
    expect((await toast.boundingBox())!.y).toBeLessThan(40);
    await page.waitForTimeout(7000);
    await expect(toast).toBeVisible();
    await toast.getByRole('button', { name: 'Затвори съобщението' }).click();
    await expect(toast).toBeHidden();
  });
});
