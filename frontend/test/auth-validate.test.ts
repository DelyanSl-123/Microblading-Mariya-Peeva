import { describe, expect, it } from 'vitest';
import {
  emailError,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  passwordChecks,
  PASSWORD_SYMBOLS,
  passwordError,
  safeNextPath,
  validateForgot,
  validateLogin,
  validateNewPassword,
  validateProfile,
  validateRegister,
} from '../src/modules/auth-validate.ts';

const okRegister = {
  fullName: 'Мария Пеева',
  email: 'maria@abv.bg',
  phone: '',
  password: 'Parola123!',
  passwordConfirm: 'Parola123!',
  consent: true,
};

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

describe('passwordError – Supabase "lower, upper, digits, symbols", min 8', () => {
  it.each(['Parola1!', 'P@ssw0rd', 'aB3$aaaa', 'Мария-Peeva2026', 'x Y 1 \\ z', 'aA1`aaaa'])(
    'accepts %s',
    (p) => {
      expect(passwordError(p)).toBeNull();
    },
  );
  it.each([
    ['', /въведи парола/],
    ['Pa1!abc', /поне 8 символа\.$/], // boundary: 7, only length missing
    ['parola1!', /главна латинска буква/],
    ['PAROLA1!', /малка латинска буква/],
    ['Parola!!', /цифра/],
    ['Parola12', /символ/],
    ['Парола12!', /малка латинска буква.*главна латинска буква/], // Cyrillic letters do not count
    ['Parola 12', /символ/], // a space is not a symbol for Supabase
    ['Parola12€', /символ/], // nor is €
    ['abc', /поне 8 символа, главна латинска буква \(A–Z\), цифра/],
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
    expect(passwordChecks('')).toEqual({
      length: false,
      lower: false,
      upper: false,
      digit: false,
      symbol: false,
    });
    expect(passwordChecks('a')).toMatchObject({ lower: true, upper: false });
    expect(passwordChecks('Parola1!')).toEqual({
      length: true,
      lower: true,
      upper: true,
      digit: true,
      symbol: true,
    });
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

describe('validateRegister', () => {
  it('passes a valid form; phone is optional', () => {
    expect(validateRegister(okRegister)).toEqual({});
    expect(validateRegister({ ...okRegister, phone: '0888 123 456' })).toEqual({});
  });
  it('rejects an invalid phone when given', () => {
    expect(validateRegister({ ...okRegister, phone: '12345' }).phone).toMatch(/български номер/);
  });
  it('requires matching passwords', () => {
    expect(validateRegister({ ...okRegister, passwordConfirm: 'Parola124!' }).passwordConfirm).toBe(
      'Паролите не съвпадат.',
    );
    expect(validateRegister({ ...okRegister, passwordConfirm: '' }).passwordConfirm).toMatch(
      /повтори/,
    );
  });
  it('requires consent', () => {
    expect(validateRegister({ ...okRegister, consent: false }).consent).toMatch(/Общите условия/);
  });
  it.each([
    ['', /въведи име/],
    ['А', /поне 2/],
    ['А'.repeat(81), /до 80/],
    ['<script>', /само букви/],
    ['Ана 123', /само букви/],
  ])('rejects name "%s"', (fullName, msg) => {
    expect(validateRegister({ ...okRegister, fullName }).fullName).toMatch(msg);
  });
  it('accepts names with hyphen and apostrophe', () => {
    expect(validateRegister({ ...okRegister, fullName: "Анна-Мария O'Нийл" })).toEqual({});
  });
  it('reports every invalid field of an empty form', () => {
    expect(
      Object.keys(
        validateRegister({
          fullName: '',
          email: '',
          phone: '',
          password: '',
          passwordConfirm: '',
          consent: false,
        }),
      ),
    ).toEqual(['fullName', 'email', 'password', 'passwordConfirm', 'consent']);
  });
});

describe('other forms', () => {
  it('forgot password needs a valid email', () => {
    expect(validateForgot({ email: 'x' }).email).toBeTruthy();
    expect(validateForgot({ email: 'x@y.bg' })).toEqual({});
  });
  it('new password follows the password rules', () => {
    expect(validateNewPassword({ password: 'short1', passwordConfirm: 'short1' }).password).toMatch(
      /поне 8/,
    );
    expect(validateNewPassword({ password: 'Parola123!', passwordConfirm: 'Parola123!' })).toEqual(
      {},
    );
  });
  it('profile: name required, phone optional', () => {
    expect(validateProfile({ fullName: 'Ана', phone: '' })).toEqual({});
    expect(Object.keys(validateProfile({ fullName: '', phone: 'abc' }))).toEqual([
      'fullName',
      'phone',
    ]);
  });
});

describe('normalizers', () => {
  it.each([
    ['0888 123 456', '0888123456'],
    ['+359 (888) 123-456', '+359888123456'],
    ['  ', ''],
  ])('normalizePhone(%s) = %s', (raw, out) => {
    expect(normalizePhone(raw)).toBe(out);
  });
  it('normalized phones match the database format', () => {
    expect(normalizePhone('+359 888-123-456')).toMatch(/^\+?[0-9 ]{6,20}$/);
  });
  it('collapses whitespace in names', () => {
    expect(normalizeName('  Ана   Иванова ')).toBe('Ана Иванова');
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
