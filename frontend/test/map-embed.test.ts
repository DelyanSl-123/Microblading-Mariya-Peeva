import { beforeEach, describe, expect, it } from 'vitest';
import { initMapEmbed } from '../src/modules/map-embed.ts';
import { readConsent, saveConsent } from '../src/lib/consent.ts';

const OK = 'https://www.google.com/maps?q=%D1%83%D0%BB&z=16&hl=bg&output=embed';
const card = (src: string) => `
  <div data-map>
    <div data-map-cover>
      <button type="button" data-map-load data-map-src="${src.replace(/&/g, '&amp;')}"
        data-map-title="Карта: Студио">Покажи картата</button>
    </div>
  </div>`;

describe('initMapEmbed', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('adds no frame before the click', () => {
    document.body.innerHTML = card(OK);
    initMapEmbed();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('loads Google Maps on click and hides the cover', () => {
    document.body.innerHTML = card(OK);
    initMapEmbed();
    document.querySelector<HTMLButtonElement>('[data-map-load]')!.click();
    const frame = document.querySelector('iframe')!;
    expect(frame.src).toBe(OK);
    expect(frame.title).toBe('Карта: Студио');
    expect(document.querySelector<HTMLElement>('[data-map-cover]')!.hidden).toBe(true);
    expect(document.activeElement).toBe(frame);
    // Pressing the button is a choice: the map loads by itself next time.
    expect(readConsent()).toBe('maps');
  });

  it('loads by itself when the map was accepted before', () => {
    localStorage.setItem('mp-consent', 'maps');
    document.body.innerHTML = card(OK);
    initMapEmbed();
    expect(document.querySelector('iframe')?.src).toBe(OK);
  });

  it('stays closed after "Само необходимите" and opens when the banner is accepted', () => {
    localStorage.setItem('mp-consent', 'none');
    document.body.innerHTML = card(OK);
    initMapEmbed();
    expect(document.querySelector('iframe')).toBeNull();
    saveConsent('maps');
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    saveConsent('maps');
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it.each([
    'https://evil.example/maps?q=x&output=embed',
    'javascript:alert(1)',
    'https://www.google.com/maps?q=x',
    'https://www.google.com.evil.bg/maps?q=x&output=embed',
    '',
  ])('ignores a source that is not the Google Maps embed: %j', (src) => {
    document.body.innerHTML = card(src);
    initMapEmbed();
    document.querySelector<HTMLButtonElement>('[data-map-load]')!.click();
    expect(document.querySelector('iframe')).toBeNull();
  });
});
