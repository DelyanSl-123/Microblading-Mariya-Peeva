/**
 * Reads the admin's stored Supabase session (localStorage 'mp-auth') without loading the SDK,
 * so the home page can offer a link to the admin page. Visitors never have a session: there is
 * no public registration, only invited admins can sign in.
 */
export interface StoredSession {
  accessToken: string;
  /** For a new access token when this one has expired ('' when missing). */
  refreshToken: string;
  userId: string;
  /** Unix seconds. */
  expiresAt: number;
}

/** The session in localStorage, or null when there is none or it is unreadable. */
export function parseStoredSession(raw: string | null): StoredSession | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_at?: unknown;
      user?: { id?: unknown };
    };
    const accessToken = s.access_token;
    const userId = s.user?.id;
    if (typeof accessToken !== 'string' || typeof userId !== 'string' || !accessToken || !userId)
      return null;
    return {
      accessToken,
      refreshToken: typeof s.refresh_token === 'string' ? s.refresh_token : '',
      userId,
      expiresAt: typeof s.expires_at === 'number' ? s.expires_at : 0,
    };
  } catch {
    return null;
  }
}

/** True while the access token can still be used (with a minute of margin). */
export function isFresh(session: StoredSession, nowMs: number = Date.now()): boolean {
  return session.expiresAt * 1000 - 60_000 > nowMs;
}

/**
 * A usable access token for the admin's calls from the home page (no SDK): the stored one while
 * it is fresh, otherwise a new one from Supabase Auth with the refresh token. The new session is
 * written back in the same place and shape the SDK uses, so the admin page keeps working.
 * Returns null when there is no session or it cannot be renewed (then the admin signs in again).
 */
export async function usableToken(
  config: { url: string; key: string },
  storageKey: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  nowMs: number = Date.now(),
): Promise<string | null> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storageKey);
  } catch {
    return null;
  }
  const session = parseStoredSession(raw);
  if (!session) return null;
  if (isFresh(session, nowMs)) return session.accessToken;
  if (!session.refreshToken) return null;
  try {
    const res = await fetchImpl(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    });
    if (!res.ok) return null;
    const next = (await res.json()) as Record<string, unknown>;
    if (typeof next.access_token !== 'string') return null;
    if (typeof next.expires_at !== 'number' && typeof next.expires_in === 'number')
      next.expires_at = Math.floor(nowMs / 1000) + next.expires_in;
    localStorage.setItem(storageKey, JSON.stringify(next));
    return next.access_token;
  } catch {
    return null;
  }
}

/**
 * Signs the stored session out without the SDK (home page): the session is ended on the
 * Supabase Auth server when possible (renewing an expired token first), and always removed
 * from this browser.
 */
export async function signOutStored(
  config: { url: string; key: string },
  storageKey: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  nowMs: number = Date.now(),
): Promise<void> {
  const token = await usableToken(config, storageKey, fetchImpl, nowMs);
  if (token)
    try {
      await fetchImpl(`${config.url}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: config.key, Authorization: `Bearer ${token}` },
      });
    } catch {
      /* offline: the local copy is removed below anyway */
    }
  try {
    localStorage.removeItem(storageKey);
  } catch {
    /* ignore */
  }
}
