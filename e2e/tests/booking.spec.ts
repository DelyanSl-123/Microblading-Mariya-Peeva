import { test, expect, isolatedFreeSlot, mockAllSlotsFree, nextFreeSlot } from './fixtures';

test.describe('Online booking', () => {
  test('shows validation errors for an empty form', async ({ page }) => {
    const next = page.waitForResponse('**/api/slots/next');
    await page.goto('/#booking');
    await next;
    await page.locator('#bf-date').fill('');
    await page.locator('#bf-date').dispatchEvent('change');
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-error-for="name"]')).toHaveText('Моля, въведи име.');
    await expect(page.locator('[data-error-for="phone"]')).toHaveText('Моля, въведи телефон.');
    await expect(page.locator('[data-error-for="service"]')).toHaveText('Моля, избери услуга.');
    await expect(page.locator('[data-error-for="date"]')).toHaveText('Моля, избери дата.');
    await expect(page.locator('[data-error-for="consent"]')).toContainText('съгласие');
    await expect(page.locator('#bf-name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#bf-name')).toBeFocused();
  });

  test('rejects an invalid phone number and too-short name', async ({ page }) => {
    await page.goto('/#booking');
    await page.locator('#bf-name').fill('А');
    await page.locator('#bf-phone').fill('12345');
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-error-for="name"]')).toContainText('поне 2 символа');
    await expect(page.locator('[data-error-for="phone"]')).toContainText('валиден български номер');
  });

  test('Sunday is rejected by the server with a friendly message', async ({ page }) => {
    await page.goto('/#booking');
    // first Sunday at least 2 days ahead (studio time zone), always inside the booking window
    const iso = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 2);
      while (d.getDay() !== 0) d.setDate(d.getDate() + 1);
      return d.toLocaleDateString('en-CA');
    });
    await page.locator('#bf-date').fill(iso);
    await expect(page.locator('[data-error-for="date"]')).toContainText('неделя');
  });

  test('happy path: books a free slot, which then becomes unavailable', async ({
    page,
  }, testInfo) => {
    const slot = await isolatedFreeSlot(
      page,
      testInfo.project.name === 'mobile' ? 1 : 0,
      'powder-brows',
    );
    await page.goto('/#booking');
    await page.locator('#bf-name').fill('Тест Клиентка');
    await page.locator('#bf-phone').fill('0888 123 456');
    await page.locator('#bf-service').selectOption('powder-brows');
    await page.locator('#bf-date').fill(slot.date);
    await page.locator(`input[name="time"][value="${slot.time}"]`).check({ force: true });
    await page.getByLabel(/Съгласна съм/).check();
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();

    const success = page.locator('[data-booking-success]');
    await expect(success).toBeVisible();
    await expect(success).toContainText('Благодарим ти!');
    await expect(success).toContainText(slot.time);
    await expect(success).toBeFocused();

    const res = await page.request.get(`/api/slots?date=${slot.date}`);
    const body = await res.json();
    expect(body.slots.find((s: { time: string }) => s.time === slot.time).available).toBe(false);

    await page.getByRole('button', { name: 'Нова заявка' }).click();
    await expect(page.locator('#bf-name')).toHaveValue('');
  });

  test('handles a slot taken by someone else (409)', async ({ page }) => {
    const slot = await nextFreeSlot(page);
    await mockAllSlotsFree(page);
    await page.route('**/api/bookings', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'slot_taken',
            message: 'Този час току-що беше зает. Моля, избери друг.',
            fields: { time: 'Този час вече е зает.' },
          },
        }),
      }),
    );
    await page.goto('/#booking');
    await page.locator('#bf-name').fill('Мария');
    await page.locator('#bf-phone').fill('+359 888 000 001');
    await page.locator('#bf-service').selectOption('microblading');
    await page.locator('#bf-date').fill(slot.date);
    await page.locator(`input[name="time"][value="${slot.time}"]`).check({ force: true });
    await page.getByLabel(/Съгласна съм/).check();
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-form-status]')).toContainText('току-що беше зает');
    await expect(page.locator('[data-error-for="time"]')).toContainText('зает');
    await expect(page.locator('[data-booking-form]')).toBeVisible();
  });

  test('shows a clear message when the network fails', async ({ page }) => {
    const slot = await nextFreeSlot(page);
    await mockAllSlotsFree(page);
    await page.route('**/api/bookings', (route) => route.abort('internetdisconnected'));
    await page.goto('/#booking');
    await page.locator('#bf-name').fill('Мария');
    await page.locator('#bf-phone').fill('0878123456');
    await page.locator('#bf-service').selectOption('microblading');
    await page.locator('#bf-date').fill(slot.date);
    await page.locator(`input[name="time"][value="${slot.time}"]`).check({ force: true });
    await page.getByLabel(/Съгласна съм/).check();
    await page.getByRole('button', { name: /Изпрати заявка/ }).click();
    await expect(page.locator('[data-form-status]')).toContainText('Няма връзка');
    await expect(page.getByRole('button', { name: /Изпрати заявка/ })).toBeEnabled();
  });
});
