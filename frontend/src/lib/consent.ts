/**
 * The visitor's choice about third-party content that sets cookies (today only the Google map
 * in Контакти). Kept in localStorage; no choice = ask with the banner (modules/consent-banner.ts).
 */
export type Consent = 'maps' | 'none';
export const CONSENT_KEY = 'mp-consent';
/** Fired on document when the choice changes (detail: Consent | null). */
export const CONSENT_CHANGE = 'consent:change';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function safeStorage(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readConsent(
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): Consent | null {
  try {
    const v = storage?.getItem(CONSENT_KEY);
    return v === 'maps' || v === 'none' ? v : null;
  } catch {
    return null;
  }
}

export function saveConsent(value: Consent | null, storage: Store | null = safeStorage()): void {
  try {
    if (value) storage?.setItem(CONSENT_KEY, value);
    else storage?.removeItem(CONSENT_KEY);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  document.dispatchEvent(new CustomEvent(CONSENT_CHANGE, { detail: value }));
}
