/**
 * Home page: when the admin is signed in on this device, a link "Админ" to the admin page
 * appears in the header. It is created only then, so visitors never see it in the page.
 *
 * With a fresh token the role is checked (profiles, RLS: own row only), so an old non-admin
 * account gets no link. With an expired token the link is shown anyway: the admin page renews
 * the session or asks to sign in, and it is where access is really enforced.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { AUTH_STORAGE_KEY } from '../lib/auth-storage.ts';
import { isFresh, parseStoredSession, signOutStored } from '../lib/admin-session.ts';
import {
  clearActivity,
  idleLoginUrl,
  isIdle,
  readLastActivity,
  watchIdle,
} from '../lib/idle-session.ts';

async function isAdmin(
  config: SupabaseConfig,
  token: string,
  userId: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(
      `${config.url}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(userId)}`,
      {
        headers: {
          apikey: config.key,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      },
    );
    if (!res.ok) return false;
    const body = (await res.json()) as { role?: string }[] | { role?: string } | null;
    const row = Array.isArray(body) ? body[0] : body;
    return row?.role === 'admin';
  } catch {
    return false;
  }
}

export async function initAdminLink(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const actions = root.querySelector<HTMLElement>('.site-header__actions');
  if (!config || !actions) return;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
  } catch {
    return;
  }
  const session = parseStoredSession(raw);
  if (!session) return;
  // Back after more than 30 minutes without activity: the session ends and the page stays public.
  if (isIdle(readLastActivity(), Date.now())) {
    await signOutStored(config, AUTH_STORAGE_KEY, fetchImpl);
    clearActivity();
    return;
  }
  if (isFresh(session) && !(await isAdmin(config, session.accessToken, session.userId, fetchImpl)))
    return;

  const link = root.createElement('a');
  link.className = 'admin-link';
  link.href = `${import.meta.env.BASE_URL}account.html`;
  link.dataset.adminLink = '';
  link.title = 'Администрация на сайта';
  link.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
    '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/>' +
    '<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>' +
    '</svg><span class="admin-link__text">Админ</span>';
  actions.prepend(link);
  // "Подреди" (arrange mode): loaded only now, so visitors never download it.
  void import('./arrange-mode.ts').then((m) => m.initArrangeMode(config));

  watchIdle({
    onIdle: () =>
      void signOutStored(config, AUTH_STORAGE_KEY, fetchImpl).then(() => {
        clearActivity();
        window.location.replace(idleLoginUrl(import.meta.env.BASE_URL));
      }),
  });
}
