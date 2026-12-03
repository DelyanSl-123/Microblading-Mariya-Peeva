import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readStoredTheme, resolveTheme } from '../src/modules/theme.ts';

describe('theme resolution', () => {
  it('prefers the stored choice, otherwise the system setting', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
  });
  it('ignores invalid or inaccessible storage', () => {
    expect(readStoredTheme({ getItem: () => 'purple' })).toBeNull();
    expect(readStoredTheme({ getItem: () => 'dark' })).toBe('dark');
    expect(
      readStoredTheme({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBeNull();
    expect(readStoredTheme(null)).toBeNull();
  });
});

describe('static hosting (no booking server)', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <section id="booking">
        <form data-booking-form></form>
        <div data-booking-success hidden></div>
        <div data-booking-offline hidden></div>
      </section>
      <div data-sticky-cta hidden>
        <p class="sticky-cta__text">Свободен час: <strong data-next-slot>…</strong></p>
        <a href="#booking" data-next-slot-link>Запази</a>
      </div>`;
  });

  it('replaces the booking form with the call-us card', async () => {
    const { initBooking } = await import('../src/modules/booking.ts');
    expect(initBooking(document, null)).toBeNull();
    expect(document.querySelector<HTMLElement>('[data-booking-form]')!.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-booking-offline]')!.hidden).toBe(false);
  });

  it('turns the sticky bar into a phone link without calling the API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { initStickyCta } = await import('../src/modules/sticky.ts');
    initStickyCta(null, document, false);
    const link = document.querySelector<HTMLAnchorElement>('[data-next-slot-link]')!;
    expect(link.getAttribute('href')).toMatch(/^tel:/);
    expect(document.querySelector<HTMLElement>('[data-sticky-cta]')!.hidden).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
