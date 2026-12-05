import { describe, expect, it } from 'vitest';
import { isFresh, parseStoredSession } from '../src/lib/admin-session';

describe('parseStoredSession', () => {
  it('reads the token, user id and expiry of a stored Supabase session', () => {
    const raw = JSON.stringify({ access_token: 't', expires_at: 100, user: { id: 'u' } });
    expect(parseStoredSession(raw)).toEqual({ accessToken: 't', userId: 'u', expiresAt: 100 });
  });
  it.each([null, '', 'not json', '{}', '{"access_token":"t"}', '{"user":{"id":"u"}}', '[]'])(
    'returns null for %s',
    (raw) => {
      expect(parseStoredSession(raw)).toBeNull();
    },
  );
});

describe('isFresh', () => {
  const s = { accessToken: 't', userId: 'u', expiresAt: 1_000 };
  it('is fresh until a minute before expiry', () => {
    expect(isFresh(s, 900_000)).toBe(true);
    expect(isFresh(s, 940_000)).toBe(false);
    expect(isFresh({ ...s, expiresAt: 0 }, 0)).toBe(false);
  });
});
