import { test, expect } from './fixtures';

test.describe('Contacts', () => {
  test("the floating chat button was removed (client's request)", async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-contact-fab]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Бърза връзка' })).toHaveCount(0);
  });

  test('Instagram sits right under the phone; the address is the last row, above the map', async ({
    page,
  }) => {
    await page.goto('/');
    const profile = 'https://www.instagram.com/mariyapeeva_browartist';
    const rows = page.locator('#contact .contacts > li');
    // Delyan, 9 Dec: address and Instagram swapped, so the address is next to the map.
    await expect(rows.last().locator('.contacts__label')).toHaveText('Адрес');
    const row = rows.nth(1);
    // second contact row, built like the others: round icon, label and value
    await expect(row.locator('.contacts__icon svg')).toHaveCount(1);
    await expect(row.locator('.contacts__label')).toHaveText('Instagram');
    const link = row.getByRole('link', { name: /mariyapeeva_browartist/ });
    await expect(link).toHaveAttribute('href', profile);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await row.scrollIntoViewIfNeeded();
    const address = page.locator('#contact .contacts li', { hasText: 'Адрес' });
    const a = await address.boundingBox();
    const r = await row.boundingBox();
    expect(a!.y).toBeGreaterThan(r!.y + r!.height);
    expect(r!.height).toBeGreaterThanOrEqual(44);
    // the whole row is the tap target
    await expect(row.locator('.contacts__icon')).toBeVisible();
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest('a')?.getAttribute('href'),
      [r!.x + 10, r!.y + r!.height / 2],
    );
    expect(hit).toBe(profile);
    // every Instagram link on the page points at the studio's account
    const hrefs = await page
      .locator('a[href*="instagram.com"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(new Set(hrefs)).toEqual(new Set([profile]));
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain(profile);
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
