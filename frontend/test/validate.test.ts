import { describe, expect, it } from 'vitest';
import {
  cleanPhone,
  isValidBgPhone,
  validateBookingRequest,
  type BookingRequestValues,
} from '../src/modules/validate.ts';

const valid: BookingRequestValues = {
  slotId: 12,
  service: 'microblading',
  phone: '0888 123 456',
  note: '',
  consent: true,
};

describe('isValidBgPhone', () => {
  it.each(['0888123456', '+359 888 123 456', '00359 87 812 3456', '02 987 6543'])(
    'accepts %s',
    (p) => {
      expect(isValidBgPhone(p)).toBe(true);
    },
  );
  it.each(['', '123', '+44 20 7946 0958', '0888 12', 'abc'])('rejects %j', (p) => {
    expect(isValidBgPhone(p)).toBe(false);
  });
});

describe('validateBookingRequest', () => {
  it('passes for valid input', () => {
    expect(validateBookingRequest(valid)).toEqual({});
  });
  it('reports every missing field', () => {
    const errors = validateBookingRequest({
      slotId: null,
      service: '',
      phone: '',
      note: '',
      consent: false,
    });
    expect(Object.keys(errors).sort()).toEqual(['consent', 'phone', 'service', 'slot']);
  });
  it('rejects an invalid phone number', () => {
    expect(validateBookingRequest({ ...valid, phone: '12345' }).phone).toMatch(/валиден/);
  });
  it('checks the note length boundary (500)', () => {
    expect(validateBookingRequest({ ...valid, note: 'я'.repeat(500) }).note).toBeUndefined();
    expect(validateBookingRequest({ ...valid, note: 'я'.repeat(501) }).note).toMatch(/до 500/);
    expect(
      validateBookingRequest({ ...valid, note: `  ${'я'.repeat(500)}  ` }).note,
    ).toBeUndefined();
  });
});

describe('cleanPhone', () => {
  it.each([
    ['0888 123 456', '0888 123 456'],
    [' 0888-123-456 ', '0888 123 456'],
    ['+359 (888) 123 456', '+359 888 123 456'],
    ['00359 888 123 456', '+359 888 123 456'],
  ])('%j -> %j (accepted by the database format)', (raw, out) => {
    expect(cleanPhone(raw)).toBe(out);
    expect(out).toMatch(/^\+?[0-9 ]{6,20}$/);
  });
});
