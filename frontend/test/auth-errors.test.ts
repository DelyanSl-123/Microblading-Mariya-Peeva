import { describe, expect, it } from 'vitest';
import {
  GENERIC_ERROR,
  NETWORK_ERROR,
  authErrorMessage,
  errorFromUrlHash,
} from '../src/lib/auth-errors.ts';

describe('authErrorMessage', () => {
  it.each([
    ['invalid_credentials', 'Грешен имейл или парола.'],
    ['email_not_confirmed', /не е потвърден/],
    ['user_already_exists', /Вече има профил/],
    ['weak_password', /слаба/],
    ['over_email_send_rate_limit', /твърде много имейли/],
    ['42501', /Нямаш права/],
  ])('maps %s', (code, msg) => {
    expect(authErrorMessage({ code })).toMatch(msg);
  });

  it('maps network failures', () => {
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', status: 0 })).toBe(NETWORK_ERROR);
  });

  it('maps HTTP 429 without a code', () => {
    expect(authErrorMessage({ status: 429 })).toMatch(/Твърде много опити/);
  });

  it('never shows raw server text for unknown errors', () => {
    expect(authErrorMessage({ code: 'something_new', message: 'stack trace…' })).toBe(
      GENERIC_ERROR,
    );
    expect(authErrorMessage(null)).toBe(GENERIC_ERROR);
  });
});

describe('errorFromUrlHash', () => {
  it('reads an expired e-mail link', () => {
    expect(
      errorFromUrlHash('#error=access_denied&error_code=otp_expired&error_description=Email+link'),
    ).toMatch(/изтекъл/);
  });
  it('returns null for a normal hash or a session hash', () => {
    expect(errorFromUrlHash('')).toBeNull();
    expect(errorFromUrlHash('#booking')).toBeNull();
    expect(errorFromUrlHash('#access_token=x&type=recovery')).toBeNull();
  });
});
