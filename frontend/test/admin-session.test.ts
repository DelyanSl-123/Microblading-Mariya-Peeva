import { describe, expect, it } from 'vitest';
import { afterEach, vi } from 'vitest';
import { isFresh, parseStoredSession, usableToken } from '../src/lib/admin-session';

describe('parseStoredSession', () => {
  it('reads the token, user id and expiry of a stored Supabase session', () => {
    const raw = JSON.stringify({ access_token: 't', expires_at: 100, user: { id: 'u' } });
    expect(parseStoredSession(raw)).toEqual({
      accessToken: 't',
      refreshToken: '',
      userId: 'u',
      expiresAt: 100,
    });
  });
  it.each([null, '', 'not json', '{}', '{"access_token":"t"}', '{"user":{"id":"u"}}', '[]'])(
    'returns null for %s',
    (raw) => {
      expect(parseStoredSession(raw)).toBeNull();
    },
  );
});

describe('isFresh', () => {
  const s = { accessToken: 't', refreshToken: 'r', userId: 'u', expiresAt: 1_000 };
  it('is fresh until a minute before expiry', () => {
    expect(isFresh(s, 900_000)).toBe(true);
    expect(isFresh(s, 940_000)).toBe(false);
    expect(isFresh({ ...s, expiresAt: 0 }, 0)).toBe(false);
  });
});

describe('usableToken', () => {
  const config = { url: 'https://x.supabase.co', key: 'sb_publishable_x' };
  const KEY = 'mp-auth';
  afterEach(() => localStorage.clear());

  it('uses the stored token while it is fresh, without any request', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        access_token: 'a',
        refresh_token: 'r',
        expires_at: 2000,
        user: { id: 'u' },
      }),
    );
    const f = vi.fn();
    expect(await usableToken(config, KEY, f, 1_000_000)).toBe('a');
    expect(f).not.toHaveBeenCalled();
  });

  it('renews an expired token and stores the new session', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        access_token: 'old',
        refresh_token: 'r1',
        expires_at: 10,
        user: { id: 'u' },
      }),
    );
    const f = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: 'new',
            refresh_token: 'r2',
            expires_in: 3600,
            user: { id: 'u' },
          }),
        ),
    );
    expect(await usableToken(config, KEY, f as unknown as typeof fetch, 1_000_000)).toBe('new');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.supabase.co/auth/v1/token?grant_type=refresh_token');
    expect(JSON.parse(String(init.body))).toEqual({ refresh_token: 'r1' });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({
      access_token: 'new',
      expires_at: 4600,
    });
  });

  it('gives up when there is no session or the renewal is refused', async () => {
    expect(await usableToken(config, KEY, vi.fn())).toBeNull();
    localStorage.setItem(
      KEY,
      JSON.stringify({
        access_token: 'old',
        refresh_token: 'r1',
        expires_at: 10,
        user: { id: 'u' },
      }),
    );
    const refused = vi.fn(async () => new Response('{}', { status: 400 }));
    expect(
      await usableToken(config, KEY, refused as unknown as typeof fetch, 1_000_000),
    ).toBeNull();
  });
});
