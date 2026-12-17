import { ADMIN, expect, mockSupabase, signInAs, test } from './fixtures';

// Delyan (2026-12-17): on the phone the admin "Процедури" card had a big empty space between
// "Раздел" and the ↑ ↓ ✕ buttons. The "Раздел" / "Категория" field must be only as tall as it is.

test.describe('Admin cards without empty space', () => {
  test('"Процедури": the buttons follow "Раздел" right away', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#procedures');
    const row = page.locator('form[data-content-editor="procedures"] .edit-row--proc').first();
    const field = row.locator('.edit-group__category');
    const tools = row.locator('.edit-row__proc-head .row-tools');
    await expect(field).toBeVisible();
    const f = (await field.boundingBox())!;
    const t = (await tools.boundingBox())!;
    // the field holds a label and a select, well under 120px
    expect(f.height).toBeLessThan(120);
    // the buttons start no more than one gap below the field (column on phones, same row on desktop)
    expect(t.y - (f.y + f.height)).toBeLessThan(24);
  });

  test('"Ценоразпис": the "Категория" field is only as tall as its content', async ({ page }) => {
    await signInAs(page, ADMIN);
    await mockSupabase(page, { user: ADMIN });
    await page.goto('/account.html#prices');
    const field = page.locator('form[data-content-editor="prices"] .edit-group__category').first();
    await expect(field).toBeVisible();
    expect((await field.boundingBox())!.height).toBeLessThan(120);
  });
});
