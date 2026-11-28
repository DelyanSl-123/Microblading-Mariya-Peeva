import { test as base, expect, type Page } from '@playwright/test';

/** Fails the test on any console error or uncaught page error. */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        // HTTP 4xx responses are expected in negative tests; only real JS errors fail the test.
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
          errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await use(errors);
      expect(errors, 'no console errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

export async function expectNoHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** Next free slot straight from the API, so tests never depend on today's date. */
export async function nextFreeSlot(page: Page): Promise<{ date: string; time: string }> {
  const res = await page.request.get('/api/slots/next');
  expect(res.ok()).toBeTruthy();
  return res.json();
}

/**
 * A free slot for `service` that no parallel test will use: each project searches its own 3-week window.
 */
export async function isolatedFreeSlot(
  page: Page,
  projectIndex: number,
  service: string,
): Promise<{ date: string; time: string }> {
  const first = await nextFreeSlot(page);
  const start = new Date(`${first.date}T12:00:00Z`);
  // disjoint 21-day windows per project, so parallel projects never pick the same slot
  for (let i = projectIndex * 21; i < projectIndex * 21 + 21; i++) {
    const d = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    const res = await page.request.get(`/api/slots?date=${d}&service=${service}`);
    if (!res.ok()) continue;
    const free = (await res.json()).slots.find((s: { available: boolean }) => s.available);
    if (free) return { date: d, time: free.time };
  }
  throw new Error('No free slot found for test');
}

/** Makes every slot look free so mocked-submit tests do not depend on real bookings. */
export async function mockAllSlotsFree(page: Page) {
  await page.route('**/api/slots?*', (route) => {
    const date = new URL(route.request().url()).searchParams.get('date');
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        date,
        slots: ['09:00', '10:30', '13:00', '15:30', '17:00'].map((time) => ({
          time,
          available: true,
        })),
      }),
    });
  });
}
