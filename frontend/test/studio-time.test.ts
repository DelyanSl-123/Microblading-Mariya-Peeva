import { describe, expect, it } from 'vitest';
import {
  addMonths,
  freeSlotsLabel,
  longDate,
  monthGrid,
  monthTitle,
  studioDateTime,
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
