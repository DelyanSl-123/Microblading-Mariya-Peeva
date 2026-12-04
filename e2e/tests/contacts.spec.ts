import { test, expect } from './fixtures';

test.describe('Contacts', () => {
  test("the floating chat button was removed (client's request)", async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-contact-fab]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Бърза връзка' })).toHaveCount(0);
  });

  test('every contact marker in the page was filled at build time', async ({ page }) => {
    await page.goto('/');
    expect(await page.content()).not.toContain('__CONTACT_');
    await expect(page.locator('.site-header__phone')).toHaveAttribute('href', 'tel:+359894434053');
    await expect(page.locator('.contacts__value').first()).toHaveText('+359 894 434 053');
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    // One JSON-LD graph: the studio links to its founder by @id.
    const graph: { '@type': string; '@id': string; [k: string]: unknown }[] = JSON.parse(ld!)[
      '@graph'
    ];
    const salon = graph.find((n) => n['@type'] === 'BeautySalon')!;
    expect(salon.telephone).toBe('+359894434053');
    const founderId = (salon.founder as { '@id': string })['@id'];
    expect(graph.find((n) => n['@id'] === founderId)?.name).toBe('Мария Пеева');
    await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'Мария Пеева');
    await expect(page.locator('.site-footer__bottom')).toContainText('Мария Пеева');
  });
});

test('privacy policy names the owner and the contact phone', async ({ page }) => {
  await page.goto('/privacy.html');
  await expect(page.getByText(/представлявано от Мария Пеева/)).toBeVisible();
  await expect(page.getByRole('link', { name: '+359 894 434 053' }).first()).toHaveAttribute(
    'href',
    'tel:+359894434053',
  );
});
