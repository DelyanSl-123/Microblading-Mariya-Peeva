import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SupabaseConfigError,
  assertProjectUrl,
  assertPublicKey,
  readSupabaseConfig,
} from '../src/lib/supabase-config.ts';

/** Builds an unsigned JWT-shaped key with the given role (only the payload matters here). */
function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: object) =>
    btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`;
}

const URL_OK = 'https://abcd1234.supabase.co';
const KEY_OK = 'sb_publishable_AbCdEf123456';

describe('readSupabaseConfig', () => {
  it('returns null when Supabase is not configured (site works as before)', () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: '  ', VITE_SUPABASE_PUBLISHABLE_KEY: '' }),
    ).toBeNull();
  });

  it('accepts a publishable key and normalises the URL to its origin', () => {
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: `${URL_OK}/`,
        VITE_SUPABASE_PUBLISHABLE_KEY: ` ${KEY_OK} `,
      }),
    ).toEqual({ url: URL_OK, key: KEY_OK });
  });

  it('accepts the legacy anon JWT', () => {
    const anon = jwt({ role: 'anon', ref: 'abcd1234' });
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: anon })?.key,
    ).toBe(anon);
  });

  it.each([[{ VITE_SUPABASE_URL: URL_OK }], [{ VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK }]])(
    'rejects a half-filled config %#',
    (env) => {
      expect(() => readSupabaseConfig(env)).toThrow(/both/);
    },
  );
});

describe('assertPublicKey – never ship a secret key', () => {
  it('rejects the new secret key format', () => {
    expect(() => assertPublicKey('sb_secret_AbCdEf123456')).toThrow(SupabaseConfigError);
    expect(() => assertPublicKey('sb_secret_AbCdEf123456')).toThrow(/SECRET/);
  });

  it('rejects the legacy service_role JWT', () => {
    expect(() => assertPublicKey(jwt({ role: 'service_role' }))).toThrow(/SECRET/);
  });

  it.each([
    'random-string',
    'a.b.c',
    jwt({ role: 'authenticated' }),
    jwt({ sub: 'x' }),
    'sb_publishable',
  ])('rejects unknown key %s', (key) => {
    expect(() => assertPublicKey(key)).toThrow(/publishable/);
  });

  it('accepts publishable and anon keys', () => {
    expect(() => assertPublicKey(KEY_OK)).not.toThrow();
    expect(() => assertPublicKey(jwt({ role: 'anon' }))).not.toThrow();
  });
});

describe('assertProjectUrl', () => {
  it('allows https and local http', () => {
    expect(assertProjectUrl(URL_OK)).toBe(URL_OK);
    expect(assertProjectUrl('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321');
    expect(assertProjectUrl('http://localhost:54321/')).toBe('http://localhost:54321');
  });

  it.each([
    ['not a url', /valid URL/],
    ['http://abcd1234.supabase.co', /https/],
    ['ftp://abcd1234.supabase.co', /https/],
    [`${URL_OK}/rest/v1`, /bare Project URL/],
    [`${URL_OK}?x=1`, /bare Project URL/],
    ['https://user:pass@abcd1234.supabase.co', /bare Project URL/],
  ])('rejects %s', (url, msg) => {
    expect(() => assertProjectUrl(url)).toThrow(msg);
  });
});

describe('getSupabase', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('resolves to null when not configured', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    const mod = await import('../src/lib/supabase.ts');
    expect(mod.isSupabaseEnabled).toBe(false);
    expect(await mod.getSupabase()).toBeNull();
  });

  it('creates one shared client when configured', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', URL_OK);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', KEY_OK);
    const mod = await import('../src/lib/supabase.ts');
    expect(mod.isSupabaseEnabled).toBe(true);
    const a = await mod.getSupabase();
    const b = await mod.getSupabase();
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    expect(typeof a?.from).toBe('function');
  });
});
