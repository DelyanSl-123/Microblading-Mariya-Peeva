import { describe, expect, it } from 'vitest';
import {
  emailError,
  normalizeEmail,
  passwordChecks,
  PASSWORD_SYMBOLS,
  passwordError,
  validateChangePassword,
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

describe('passwordError – Supabase "lower, upper, digits, symbols", min 8', () => {
  it.each(['Parola1!', 'P@ssw0rd', 'aB3$aaaa', 'Мария-Peeva2026', 'x Y 1 \\ z', 'aA1`aaaa'])(
    'accepts %s',
    (p) => {
      expect(passwordError(p)).toBeNull();
    },
  );
  it.each([
    ['', /въведи нова парола/],
    ['Pa1!abc', /поне 8 символа\.$/], // boundary: 7, only length missing
    ['parola1!', /главна латинска буква/],
    ['PAROLA1!', /малка латинска буква/],
    ['Parola!!', /цифра/],
    ['Parola12', /символ/],
    ['Парола12!', /малка латинска буква.*главна латинска буква/], // Cyrillic letters do not count
    ['Parola 12', /символ/], // a space is not a symbol for Supabase
    ['Parola12€', /символ/], // nor is €
    ['aA1!'.repeat(19), /до 72/], // 76 bytes
    ['яA1!'.repeat(15), /до 72/], // 75 bytes in UTF-8 (Cyrillic = 2 bytes)
  ])('rejects "%s"', (p, msg) => {
    expect(passwordError(p)).toMatch(msg);
  });
  it('accepts exactly 72 bytes', () => {
    expect(passwordError('aA1!'.repeat(18))).toBeNull();
  });
  it.each([...PASSWORD_SYMBOLS])('counts "%s" as a symbol', (ch) => {
    expect(passwordChecks(`Parola1${ch}`).symbol).toBe(true);
  });
  it('passwordChecks reports each rule for the live checklist', () => {
    expect(Object.values(passwordChecks('')).every((v) => !v)).toBe(true);
    expect(passwordChecks('a')).toMatchObject({ lower: true, upper: false });
    expect(Object.values(passwordChecks('Parola1!')).every(Boolean)).toBe(true);
  });
});

describe('validateChangePassword', () => {
  const ok = { current: 'Stara1!x', password: 'Nova2026!', passwordConfirm: 'Nova2026!' };
  it('accepts a valid change', () => {
    expect(validateChangePassword(ok)).toEqual({});
  });
  it('needs every field', () => {
    expect(validateChangePassword({ current: '', password: '', passwordConfirm: '' })).toEqual({
      current: 'Моля, въведи текущата си парола.',
      password: 'Моля, въведи нова парола.',
      passwordConfirm: 'Моля, повтори новата парола.',
    });
  });
  it('the new password follows the rules, differs from the current one and is repeated', () => {
    expect(
      validateChangePassword({ ...ok, password: 'short1', passwordConfirm: 'short1' }).password,
    ).toMatch(/поне 8/);
    expect(
      validateChangePassword({ ...ok, password: ok.current, passwordConfirm: ok.current }).password,
    ).toBe('Новата парола трябва да е различна от текущата.');
    expect(validateChangePassword({ ...ok, passwordConfirm: 'Nova2026?' }).passwordConfirm).toBe(
      'Паролите не съвпадат.',
    );
  });
});
