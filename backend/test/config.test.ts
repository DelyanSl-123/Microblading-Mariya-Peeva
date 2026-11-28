import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';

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
