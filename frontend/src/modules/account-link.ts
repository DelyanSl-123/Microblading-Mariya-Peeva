import { AUTH_STORAGE_KEY } from '../lib/auth-storage.ts';

/** True when a (possibly expired) Supabase session is stored – no SDK download needed. */
export function hasStoredSession(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const raw = storage?.getItem(AUTH_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return typeof parsed?.refresh_token === 'string' && parsed.refresh_token.length > 0;
  } catch {
    return false;
  }
}

/**
 * Header account link: "Вход" → login page, or "Моят профил" → account page when signed in.
 * The account page itself verifies the session with Supabase.
 */
export function initAccountLink(root: Document = document): void {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    /* storage blocked */
  }
  const signedIn = hasStoredSession(storage);
  const base = import.meta.env.BASE_URL;
  root.querySelectorAll<HTMLAnchorElement>('[data-account-link]').forEach((link) => {
    link.href = `${base}${signedIn ? 'account.html' : 'login.html'}`;
    const label = signedIn ? 'Моят профил' : 'Вход';
    link.setAttribute('aria-label', label);
    link.title = label;
    const text = link.querySelector('[data-account-label]');
    if (text) text.textContent = label;
    link.dataset.state = signedIn ? 'in' : 'out';
  });
}
