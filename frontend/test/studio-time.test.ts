import { describe, expect, it } from 'vitest';
import {
  addMonths,
  freeSlotsLabel,
  longDate,
  monthGrid,
  monthTitle,
  studioDateTime,
  yearsSince,
} from '../src/lib/studio-time.ts';

describe('studioDateTime', () => {
  it('converts UTC to Sofia winter time (UTC+2)', () => {
    expect(studioDateTime('2026-12-03T07:00:00+00:00')).toEqual({
      date: '2026-12-03',
      time: '09:00',
    });
  });
  it('converts UTC to Sofia summer time (UTC+3)', () => {
    expect(studioDateTime('2027-07-01T06:30:00Z')).toEqual({ date: '2027-07-01', time: '09:30' });
  });
  it('moves late UTC evenings to the next Sofia day', () => {
    expect(studioDateTime('2026-12-31T22:30:00Z')).toEqual({ date: '2027-01-01', time: '00:30' });
  });
});

describe('calendar helpers', () => {
  it('formats dates and months in Bulgarian', () => {
    expect(longDate('2026-12-03')).toBe('четвъртък, 3 декември');
    expect(monthTitle('2026-12')).toBe('декември 2026');
  });
  it('adds months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
  it('builds a Monday-first grid', () => {
    const grid = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
    expect(grid.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(grid.filter(Boolean)).toHaveLength(31);
    expect(monthGrid('2027-02').filter(Boolean)).toHaveLength(28);
    expect(monthGrid('2027-03')[0]).toBe('2027-03-01'); // a Monday: no padding
  });
  it('pluralises free slot counts', () => {
    expect(freeSlotsLabel(1)).toBe('1 свободен час');
    expect(freeSlotsLabel(3)).toBe('3 свободни часа');
  });
});

describe('yearsSince', () => {
  const start = '2022-12-04';
  it('counts 4 years on the 2026 anniversary', () => {
    expect(yearsSince(start, new Date('2026-12-04T10:00:00Z'))).toBe(4);
  });
  it('stays at 4 the day before the next anniversary', () => {
    expect(yearsSince(start, new Date('2027-12-03T12:00:00Z'))).toBe(4);
  });
  it('turns 5 at Sofia midnight on 4 December 2027', () => {
    expect(yearsSince(start, new Date('2027-12-03T21:59:00Z'))).toBe(4); // 23:59 Sofia
    expect(yearsSince(start, new Date('2027-12-03T22:00:00Z'))).toBe(5); // 00:00 Sofia
  });
  it('was 3 before the 2026 anniversary', () => {
    expect(yearsSince(start, new Date('2026-06-01T00:00:00Z'))).toBe(3);
  });
});
