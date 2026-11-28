import { describe, expect, it } from 'vitest';
import {
  BOOKING_HORIZON_DAYS,
  addDays,
  checkBookableDate,
  freeSlots,
  isSlotFree,
  isSlotTime,
  isSunday,
  parseIsoDate,
  studioToday,
} from '../src/lib/slots.ts';

describe('parseIsoDate', () => {
  it.each(['2026-12-03', '2028-02-29'])('accepts real date %s', (d) => {
    expect(parseIsoDate(d)).not.toBeNull();
  });
  it.each(['2026-02-30', '2026-13-01', '2026-1-1', '03.12.2026', '', '2026-12-03T10:00', 'abc'])(
    'rejects %j',
    (d) => {
      expect(parseIsoDate(d)).toBeNull();
    },
  );
});

describe('studioToday', () => {
  it('uses the Sofia time zone (UTC+2 in winter)', () => {
    // 23:30 UTC on Dec 2 is already Dec 3 in Sofia
    expect(studioToday(new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-03');
    expect(studioToday(new Date('2026-12-02T21:59:00Z'))).toBe('2026-12-02');
  });
});

describe('addDays / isSunday', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('throws on invalid input', () => {
    expect(() => addDays('nope', 1)).toThrow();
  });
  it('detects Sundays', () => {
    expect(isSunday('2026-12-06')).toBe(true);
    expect(isSunday('2026-12-05')).toBe(false);
  });
});

describe('checkBookableDate', () => {
  const today = '2026-12-02';
  it('rejects today and the past', () => {
    expect(checkBookableDate(today, today)).toEqual({ ok: false, reason: 'past' });
    expect(checkBookableDate('2026-11-30', today)).toEqual({ ok: false, reason: 'past' });
  });
  it('accepts tomorrow (lower boundary)', () => {
    expect(checkBookableDate('2026-12-03', today)).toEqual({ ok: true });
  });
  it('accepts the last day of the horizon and rejects the day after (upper boundary)', () => {
    // today + 60 = 2027-01-31, which is a Sunday -> in range but closed
    expect(checkBookableDate(addDays(today, BOOKING_HORIZON_DAYS), today)).toEqual({
      ok: false,
      reason: 'closed',
    });
    expect(checkBookableDate(addDays(today, BOOKING_HORIZON_DAYS + 1), today)).toEqual({
      ok: false,
      reason: 'too_far',
    });
    expect(checkBookableDate(addDays(today, BOOKING_HORIZON_DAYS - 1), today)).toEqual({
      ok: true,
    });
  });
  it('rejects Sundays and invalid dates', () => {
    expect(checkBookableDate('2026-12-06', today)).toEqual({ ok: false, reason: 'closed' });
    expect(checkBookableDate('2026-02-31', today)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('slot times', () => {
  it('knows valid slot times', () => {
    expect(isSlotTime('10:30')).toBe(true);
    expect(isSlotTime('10:31')).toBe(false);
  });
  it('returns all slots for short appointments on an empty day', () => {
    expect(freeSlots(30, [])).toEqual(['09:00', '10:30', '13:00', '15:30', '17:00']);
  });
  it('excludes slots that would end after closing time (19:00)', () => {
    expect(freeSlots(150, [])).toEqual(['09:00', '10:30', '13:00', '15:30']); // 17:00 + 2,5 ч. = 19:30
    expect(isSlotFree('17:00', 120, [])).toBe(true); // ends exactly at 19:00
  });
  it('blocks slots that overlap an existing longer appointment', () => {
    const existing = [{ time: '09:00', durationMinutes: 150 }]; // 09:00–11:30
    expect(isSlotFree('10:30', 30, existing)).toBe(false);
    expect(isSlotFree('13:00', 150, existing)).toBe(true);
    expect(freeSlots(30, existing)).toEqual(['13:00', '15:30', '17:00']);
  });
  it('blocks a long appointment that would run into a later one', () => {
    const existing = [{ time: '10:30', durationMinutes: 30 }]; // 10:30–11:00
    expect(isSlotFree('09:00', 150, existing)).toBe(false); // 09:00–11:30 overlaps
    expect(isSlotFree('09:00', 90, existing)).toBe(true); // 09:00–10:30 touches, no overlap
  });
});
