import { describe, expect, it } from 'vitest';
import {
  aalFromToken,
  factorDate,
  factorName,
  formatSecret,
  mfaStep,
  normalizeTotpCode,
  qrImageSrc,
  totpCodeError,
  verifiedTotpFactors,
} from '../src/lib/mfa.ts';
import { authErrorMessage } from '../src/lib/auth-errors.ts';

const totp = (status: string, id = status) => ({ id, factor_type: 'totp', status });
const jwt = (payload: object) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

describe('mfaStep', () => {
  it('asks to set up the app when there is no verified factor', () => {
    expect(mfaStep('aal1', [])).toBe('enroll');
    expect(mfaStep('aal1', null)).toBe('enroll');
    expect(mfaStep('aal1', [totp('unverified')])).toBe('enroll');
    expect(mfaStep(null, undefined)).toBe('enroll');
  });
  it('ignores other factor types (e.g. phone)', () => {
    expect(mfaStep('aal1', [{ id: 'p', factor_type: 'phone', status: 'verified' }])).toBe('enroll');
  });
  it('asks for the code when the session has only the password', () => {
    expect(mfaStep('aal1', [totp('verified')])).toBe('verify');
    expect(mfaStep(null, [totp('verified')])).toBe('verify');
    expect(mfaStep('AAL2', [totp('verified')])).toBe('verify');
  });
  it('is ready with an aal2 session', () => {
    expect(mfaStep('aal2', [totp('unverified', 'a'), totp('verified', 'b')])).toBe('ready');
  });
  it('lists only verified TOTP factors', () => {
    expect(verifiedTotpFactors([totp('unverified', 'a'), totp('verified', 'b')])).toEqual([
      totp('verified', 'b'),
    ]);
  });
});

describe('aalFromToken', () => {
  it('reads the aal claim', () => {
    expect(aalFromToken(jwt({ aal: 'aal2', sub: 'x' }))).toBe('aal2');
    expect(aalFromToken(jwt({ aal: 'aal1' }))).toBe('aal1');
  });
  it('handles base64url characters and Cyrillic claims', () => {
    expect(aalFromToken(jwt({ aal: 'aal2', name: 'Мария ???>>>' }))).toBe('aal2');
  });
  it.each([null, undefined, '', 'abc', 'a.%%%.c', jwt({}), jwt({ aal: 2 })])(
    'returns null for %s',
    (t) => {
      expect(aalFromToken(t as string)).toBeNull();
    },
  );
});

describe('TOTP code', () => {
  it.each([
    ['123456', '123456'],
    [' 123 456 ', '123456'],
    ['123-456', '123456'],
  ])('normalizes "%s"', (raw, code) => {
    expect(normalizeTotpCode(raw)).toBe(code);
    expect(totpCodeError(raw)).toBeNull();
  });
  it.each([
    ['', /въведи 6-цифрения код/],
    ['   ', /въведи 6-цифрения код/],
    ['12345', /от 6 цифри/],
    ['1234567', /от 6 цифри/],
    ['12a456', /само цифри/],
    ['１２３４５６', /само цифри/],
    ['<script>', /само цифри/],
  ])('rejects "%s"', (raw, msg) => {
    expect(totpCodeError(raw)).toMatch(msg);
  });
});

describe('setup key and names', () => {
  it('groups the key by four', () => {
    expect(formatSecret('abcdefghijklmnopq')).toBe('ABCD EFGH IJKL MNOP Q');
    expect(formatSecret('ABCD EFGH')).toBe('ABCD EFGH');
    expect(formatSecret('')).toBe('');
  });
  it('names a factor with the studio-local time', () => {
    expect(factorName(new Date('2026-12-07T19:42:05Z'))).toBe('Телефон 07.12.2026 21:42:05');
  });
  it('formats the enrolment date', () => {
    expect(factorDate('2026-12-07T23:30:00Z')).toBe('08.12.2026');
    expect(factorDate(undefined)).toBe('');
    expect(factorDate('nope')).toBe('');
  });
});

describe('MFA error messages', () => {
  it('explains a wrong or expired code in Bulgarian', () => {
    expect(authErrorMessage({ code: 'mfa_verification_failed' })).toMatch(/Грешен код/);
    expect(authErrorMessage({ code: 'mfa_challenge_expired' })).toMatch(/изтече/);
    expect(authErrorMessage({ code: 'mfa_totp_enroll_not_enabled' })).toMatch(/Supabase/);
  });
});

describe('qrImageSrc', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path fill="#000" d="M0 0h1v1z"/></svg>';
  it('encodes the SVG from supabase-js so "#" does not cut it off', () => {
    const src = qrImageSrc(`data:image/svg+xml;utf-8,${svg}`);
    expect(src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(src).not.toContain('#');
    expect(decodeURIComponent(src.split(',')[1]!)).toBe(svg);
  });
  it('accepts a raw SVG too', () => {
    expect(decodeURIComponent(qrImageSrc(svg).split(',')[1]!)).toBe(svg);
  });
  it.each(['', 'javascript:alert(1)', 'data:text/html,<svg>', 'https://x.test/qr.svg'])(
    'refuses %s',
    (v) => {
      expect(qrImageSrc(v)).toBe('');
    },
  );
});
