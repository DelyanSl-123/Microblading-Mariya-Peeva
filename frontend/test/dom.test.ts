import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initCompare } from '../src/modules/compare.ts';
import { initFilter } from '../src/modules/filter.ts';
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

describe('compare slider', () => {
  it('maps the range value to the --pos custom property', () => {
    document.body.innerHTML = `<div data-compare><input type="range" min="0" max="100" value="50"></div>`;
    initCompare(document);
    const el = document.querySelector<HTMLElement>('[data-compare]')!;
    const range = el.querySelector('input')!;
    expect(el.style.getPropertyValue('--pos')).toBe('50%');
    range.value = '80';
    range.dispatchEvent(new Event('input'));
    expect(el.style.getPropertyValue('--pos')).toBe('80%');
    expect(range.getAttribute('aria-valuetext')).toContain('80%');
  });
});

describe('results filter', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div data-filter>
        <button data-filter-value="all" aria-pressed="true">Всички</button>
        <button data-filter-value="lips" aria-pressed="false">Устни</button>
        <button data-filter-value="eyes" aria-pressed="false">Очи</button>
        <button data-filter-value="none" aria-pressed="false">Няма</button>
      </div>
      <ul id="results-list">
        <li data-category="brows"></li><li data-category="lips"></li><li data-category="eyes"></li>
      </ul>
      <p data-filter-empty hidden></p>`;
  });

  it('shows only matching cards and updates aria-pressed', () => {
    const onChange = vi.fn();
    initFilter(document, onChange);
    document.querySelector<HTMLButtonElement>('[data-filter-value="lips"]')!.click();
    const hidden = Array.from(document.querySelectorAll('#results-list li')).map((li) =>
      li.classList.contains('is-hidden'),
    );
    expect(hidden).toEqual([true, false, true]);
    expect(document.querySelector('[data-filter-value="lips"]')!.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.querySelector('[data-filter-value="all"]')!.getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('shows the empty state when nothing matches', () => {
    initFilter(document);
    document.querySelector<HTMLButtonElement>('[data-filter-value="none"]')!.click();
    expect(document.querySelector<HTMLElement>('[data-filter-empty]')!.hidden).toBe(false);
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
    expect(initBooking(document, false)).toBeNull();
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
