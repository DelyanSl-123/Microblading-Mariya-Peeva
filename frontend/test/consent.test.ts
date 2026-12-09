import { beforeEach, describe, expect, it } from 'vitest';
import { CONSENT_CHANGE, readConsent, saveConsent } from '../src/lib/consent.ts';
import { initConsentBanner, initConsentReset } from '../src/modules/consent-banner.ts';

const BANNER = `
  <div data-map></div>
  <section data-consent hidden>
    <button data-consent-accept>Приемам</button>
    <button data-consent-decline>Само необходимите</button>
  </section>`;

beforeEach(() => {
  document.body.innerHTML = '';
  document.documentElement.className = '';
  localStorage.clear();
});

describe('consent storage', () => {
  it('reads only known values', () => {
    expect(readConsent()).toBeNull();
    localStorage.setItem('mp-consent', 'yes');
    expect(readConsent()).toBeNull();
    localStorage.setItem('mp-consent', 'none');
    expect(readConsent()).toBe('none');
  });
  it('saves, clears and tells the page', () => {
    const seen: unknown[] = [];
    document.addEventListener(CONSENT_CHANGE, (e) => seen.push((e as CustomEvent).detail));
    saveConsent('maps');
    expect(localStorage.getItem('mp-consent')).toBe('maps');
    saveConsent(null);
    expect(localStorage.getItem('mp-consent')).toBeNull();
    expect(seen).toEqual(['maps', null]);
  });
  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {},
    };
    expect(readConsent(broken)).toBeNull();
    expect(() => saveConsent('maps', broken)).not.toThrow();
  });
});

describe('consent banner', () => {
  const banner = () => document.querySelector<HTMLElement>('[data-consent]')!;

  it('asks once on a page with the map', () => {
    document.body.innerHTML = BANNER;
    initConsentBanner();
    expect(banner().hidden).toBe(false);
    expect(document.documentElement.classList).toContain('has-consent-banner');
  });
  it.each([
    ['[data-consent-accept]', 'maps'],
    ['[data-consent-decline]', 'none'],
  ])('%s saves %s and closes', (sel, value) => {
    document.body.innerHTML = BANNER;
    initConsentBanner();
    document.querySelector<HTMLButtonElement>(sel)!.click();
    expect(readConsent()).toBe(value);
    expect(banner().hidden).toBe(true);
    expect(document.documentElement.classList).not.toContain('has-consent-banner');
  });
  it('stays hidden after a choice or on a page without the map', () => {
    localStorage.setItem('mp-consent', 'none');
    document.body.innerHTML = BANNER;
    initConsentBanner();
    expect(banner().hidden).toBe(true);
    localStorage.clear();
    document.body.innerHTML = BANNER.replace('<div data-map></div>', '');
    initConsentBanner();
    expect(banner().hidden).toBe(true);
  });
});

describe('consent reset on the cookie page', () => {
  it('shows the current choice and clears it', () => {
    localStorage.setItem('mp-consent', 'maps');
    document.body.innerHTML = '<p data-consent-status></p><button data-consent-reset></button>';
    initConsentReset();
    const status = document.querySelector('[data-consent-status]')!;
    expect(status.textContent).toMatch(/зарежда сама/);
    document.querySelector<HTMLButtonElement>('[data-consent-reset]')!.click();
    expect(readConsent()).toBeNull();
    expect(status.textContent).toMatch(/Още не си избрала/);
  });
});
