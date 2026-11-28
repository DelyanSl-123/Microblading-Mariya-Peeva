import { describe, expect, it } from 'vitest';
import {
  isValidBgPhone,
  validateBooking,
  type BookingFormValues,
} from '../src/modules/validate.ts';

const valid: BookingFormValues = {
  name: 'Мария Иванова',
  phone: '0888 123 456',
  service: 'microblading',
  date: '2026-12-03',
  time: '10:30',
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

describe('validateBooking', () => {
  it('passes for valid input', () => {
    expect(validateBooking(valid)).toEqual({});
  });
  it('reports every missing field', () => {
    const errors = validateBooking({
      name: '',
      phone: '',
      service: '',
      date: '',
      time: '',
      consent: false,
    });
    expect(Object.keys(errors).sort()).toEqual([
      'consent',
      'date',
      'name',
      'phone',
      'service',
      'time',
    ]);
  });
  it('checks name length boundaries and characters', () => {
    expect(validateBooking({ ...valid, name: 'Ан' }).name).toBeUndefined();
    expect(validateBooking({ ...valid, name: 'А' }).name).toMatch(/поне 2/);
    expect(validateBooking({ ...valid, name: 'a'.repeat(80) }).name).toBeUndefined();
    expect(validateBooking({ ...valid, name: 'a'.repeat(81) }).name).toMatch(/до 80/);
    expect(validateBooking({ ...valid, name: '<script>' }).name).toMatch(/само букви/);
  });
  it('rejects Sundays', () => {
    expect(validateBooking({ ...valid, date: '2026-12-06' }).date).toMatch(/неделя/i);
  });
});
