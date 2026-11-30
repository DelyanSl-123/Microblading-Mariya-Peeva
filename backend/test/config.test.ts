import { describe, expect, it } from 'vitest';
import { loadConfig, supabaseOrigin } from '../src/config.ts';

describe('loadConfig', () => {
  it('has safe defaults', () => {
    const c = loadConfig({});
    expect(c.env).toBe('development');
    expect(c.port).toBe(3000);
    expect(c.bookingRateLimit).toBe(5);
    expect(c.adminToken).toBe('');
  });
  it('reads values and ignores invalid numbers', () => {
    const c = loadConfig({
      NODE_ENV: 'production',
      PORT: '8080',
      BOOKING_RATE_LIMIT: 'abc',
      TRUST_PROXY: 'true',
    });
    expect(c.env).toBe('production');
    expect(c.port).toBe(8080);
    expect(c.bookingRateLimit).toBe(5);
    expect(c.trustProxy).toBe(true);
  });
});

describe('supabaseOrigin', () => {
  it('is empty when Supabase is not configured', () => {
    expect(loadConfig({}).supabaseOrigin).toBe('');
    expect(supabaseOrigin(undefined)).toBe('');
    expect(supabaseOrigin('')).toBe('');
  });
  it('keeps only the https origin of the Project URL', () => {
    expect(supabaseOrigin('https://abcd1234.supabase.co/')).toBe('https://abcd1234.supabase.co');
    expect(supabaseOrigin('https://abcd1234.supabase.co/rest/v1?x=1')).toBe(
      'https://abcd1234.supabase.co',
    );
    expect(loadConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co' }).supabaseOrigin).toBe(
      'https://x.supabase.co',
    );
    expect(
      loadConfig({
        SUPABASE_URL: 'https://a.supabase.co',
        VITE_SUPABASE_URL: 'https://b.supabase.co',
      }).supabaseOrigin,
    ).toBe('https://a.supabase.co');
  });
  it('allows http only for a local stack and rejects anything else', () => {
    expect(supabaseOrigin('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321');
    expect(supabaseOrigin('http://localhost:54321')).toBe('http://localhost:54321');
    expect(supabaseOrigin('http://abcd.supabase.co')).toBe('');
    expect(supabaseOrigin('javascript:alert(1)')).toBe('');
    expect(supabaseOrigin('not a url')).toBe('');
    expect(supabaseOrigin("https://x.supabase.co' 'unsafe-inline")).toBe('');
  });
});
