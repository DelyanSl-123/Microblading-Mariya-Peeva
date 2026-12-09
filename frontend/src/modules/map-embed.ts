import { CONSENT_CHANGE, readConsent, saveConsent } from '../lib/consent.ts';

/**
 * Contacts map. Google Maps sets its own cookies, so the frame is created only with consent:
 * right away when the visitor accepted the map (banner or an earlier visit), otherwise when
 * she presses "Покажи картата" (which also remembers the choice). Before that no request goes
 * to Google.
 */
const ALLOWED = /^https:\/\/www\.google\.com\/maps\?[^"'<>\s]+output=embed$/;

export function initMapEmbed(root: ParentNode = document): void {
  for (const card of root.querySelectorAll<HTMLElement>('[data-map]')) {
    const button = card.querySelector<HTMLButtonElement>('[data-map-load]');
    const cover = card.querySelector<HTMLElement>('[data-map-cover]');
    const src = button?.dataset.mapSrc ?? '';
    if (!button || !cover || !ALLOWED.test(src)) continue;

    const load = (focus: boolean) => {
      if (card.querySelector('iframe')) return;
      const frame = document.createElement('iframe');
      frame.src = src;
      frame.title = button.dataset.mapTitle ?? 'Карта';
      frame.loading = 'lazy';
      frame.referrerPolicy = 'no-referrer-when-downgrade';
      frame.allowFullscreen = true;
      card.prepend(frame);
      cover.hidden = true;
      card.dataset.mapLoaded = '';
      if (focus) frame.focus();
    };

    if (readConsent() === 'maps') load(false);
    button.addEventListener('click', () => {
      load(true);
      saveConsent('maps');
    });
    document.addEventListener(CONSENT_CHANGE, (e) => {
      if ((e as CustomEvent).detail === 'maps') load(false);
    });
  }
}
