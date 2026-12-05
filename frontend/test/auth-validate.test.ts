import { describe, expect, it } from 'vitest';
import {
  emailError,
  normalizeEmail,
  safeNextPath,
  validateLogin,
} from '../src/modules/auth-validate.ts';

describe('emailError', () => {
  it.each(['ana@abv.bg', '  Ana.Ivanova+pmu@Gmail.com ', 'a@b.co'])('accepts %s', (e) => {
    expect(emailError(e)).toBeNull();
  });
  it.each([
    ['', /въведи имейл/],
    ['   ', /въведи имейл/],
    ['ana', /валиден/],
    ['ana@abv', /валиден/],
    ['ana@abv.b', /валиден/],
    ['ana @abv.bg', /валиден/],
    ['@abv.bg', /валиден/],
    [`${'a'.repeat(250)}@abv.bg`, /валиден/],
  ])('rejects "%s"', (e, msg) => {
    expect(emailError(e)).toMatch(msg);
  });
  it('normalizes case and spaces', () => {
    expect(normalizeEmail('  Ana@ABV.bg ')).toBe('ana@abv.bg');
  });
});

describe('validateLogin', () => {
  it('passes with email and any password (server decides)', () => {
    expect(validateLogin({ email: 'a@b.bg', password: 'x' })).toEqual({});
  });
  it('flags both empty fields', () => {
    expect(Object.keys(validateLogin({ email: '', password: '' }))).toEqual(['email', 'password']);
  });
});

describe('safeNextPath – no open redirect', () => {
  it.each(['account.html', 'account.html#hours'])('allows %s', (p) => {
    expect(safeNextPath(p)).toBe(p);
  });
  it.each([
    null,
    '',
    '//evil.com',
    'https://evil.com/account.html',
    'javascript:alert(1)',
    '/account.html',
    '../account.html',
    'account.html?x=1',
  ])('rejects %s', (p) => {
    expect(safeNextPath(p)).toBeNull();
  });
});
