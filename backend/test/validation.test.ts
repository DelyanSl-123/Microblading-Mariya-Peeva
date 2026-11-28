import { describe, expect, it } from 'vitest';
import { bookingSchema, cleanText, fieldErrors, normalizePhone } from '../src/lib/validation.ts';
import { validBooking } from './helpers.ts';

describe('normalizePhone', () => {
  it.each([
    ['0888123456', '+359888123456'],
    ['0888 123 456', '+359888123456'],
    ['+359 88 812 3456', '+359888123456'],
    ['00359878123456', '+359878123456'],
    ['(02) 987-6543', '+35929876543'],
  ])('normalises %s', (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });
  it.each([
    '',
    '123',
    '0888',
    '+44 20 7946 0958',
    '08881234567890',
    '0888abc456',
    '+359 0888 123 456',
  ])('rejects %j', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe('cleanText', () => {
  it('trims, collapses whitespace and removes control characters', () => {
    expect(cleanText('  Мария \n\t Иванова\u0000 ')).toBe('Мария Иванова');
  });
});

describe('bookingSchema', () => {
  it('accepts a valid booking and normalises fields', () => {
    const r = bookingSchema.parse(validBooking({ name: '  Мария   Иванова ' }));
    expect(r.name).toBe('Мария Иванова');
    expect(r.phone).toBe('+359888123456');
    expect(r.message).toBe('');
  });

  it.each([
    ["O'Neil", true],
    ['Мария-Елена', true],
    ['Ана', true],
    ['А', false],
    ['<script>', false],
    ['Мария123', false],
    ['a'.repeat(80), true],
    ['a'.repeat(81), false],
  ])('name %j valid=%s', (name, ok) => {
    expect(bookingSchema.safeParse(validBooking({ name })).success).toBe(ok);
  });

  it('rejects unknown service, invalid time and missing consent', () => {
    const r = bookingSchema.safeParse(
      validBooking({ service: 'botox', time: '11:00', consent: false }),
    );
    expect(r.success).toBe(false);
    const errors = fieldErrors(r.error!);
    expect(Object.keys(errors).sort()).toEqual(['consent', 'service', 'time']);
  });

  it('limits the message to 500 characters', () => {
    expect(bookingSchema.safeParse(validBooking({ message: 'x'.repeat(500) })).success).toBe(true);
    expect(bookingSchema.safeParse(validBooking({ message: 'x'.repeat(501) })).success).toBe(false);
  });

  it('rejects unknown fields (strict)', () => {
    const r = bookingSchema.safeParse({ ...validBooking(), isAdmin: true });
    expect(r.success).toBe(false);
    expect(fieldErrors(r.error!)).toHaveProperty('_');
  });

  it('rejects wrong types', () => {
    const r = bookingSchema.safeParse(validBooking({ name: 42, phone: null }));
    expect(r.success).toBe(false);
    expect(Object.keys(fieldErrors(r.error!))).toEqual(expect.arrayContaining(['name', 'phone']));
  });
});
