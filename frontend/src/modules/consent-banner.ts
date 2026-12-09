import { readConsent, saveConsent } from '../lib/consent.ts';

/**
 * Asks once, on pages that have third-party content (the map), whether it may load.
 * "Приемам" loads the map now and on later visits; "Само необходимите" keeps the button.
 */
export function initConsentBanner(root: Document = document): void {
  const banner = root.querySelector<HTMLElement>('[data-consent]');
  if (!banner || !root.querySelector('[data-map]') || readConsent()) return;
  const close = () => {
    banner.hidden = true;
    root.documentElement.classList.remove('has-consent-banner');
  };
  banner.querySelector('[data-consent-accept]')?.addEventListener('click', () => {
    saveConsent('maps');
    close();
  });
  banner.querySelector('[data-consent-decline]')?.addEventListener('click', () => {
    saveConsent('none');
    close();
  });
  banner.hidden = false;
  root.documentElement.classList.add('has-consent-banner');
}

/** The "Промени избора" button on the cookie policy page. */
export function initConsentReset(root: Document = document): void {
  const button = root.querySelector<HTMLButtonElement>('[data-consent-reset]');
  const status = root.querySelector<HTMLElement>('[data-consent-status]');
  if (!button || !status) return;
  const show = () => {
    const c = readConsent();
    status.textContent =
      c === 'maps'
        ? 'Сега: картата от Google Maps се зарежда сама.'
        : c === 'none'
          ? 'Сега: картата се зарежда само ако натиснеш „Покажи картата“.'
          : 'Още не си избрала – ще те попитаме на началната страница.';
  };
  show();
  button.addEventListener('click', () => {
    saveConsent(null);
    show();
  });
}
