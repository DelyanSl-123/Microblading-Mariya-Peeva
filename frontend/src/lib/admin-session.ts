/**
 * Reads the admin's stored Supabase session (localStorage 'mp-auth') without loading the SDK,
 * so the home page can offer a link to the admin page. Visitors never have a session: there is
 * no public registration, only invited admins can sign in.
 */
export interface StoredSession {
  accessToken: string;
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
      expires_at?: unknown;
      user?: { id?: unknown };
    };
    const accessToken = s.access_token;
    const userId = s.user?.id;
    if (typeof accessToken !== 'string' || typeof userId !== 'string' || !accessToken || !userId)
      return null;
    return {
      accessToken,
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
