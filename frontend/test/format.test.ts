import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  isoLocal,
  shortDate,
  shortWeekday,
  slotLabel,
  studioToday,
} from '../src/modules/format.ts';

describe('format helpers', () => {
  it('formats weekday and date in Bulgarian', () => {
    expect(shortWeekday('2026-12-03')).toBe('Четв.');
    expect(shortWeekday('2026-12-06')).toBe('Нед.');
    expect(shortDate('2026-12-04')).toBe('4 дек.');
    expect(shortDate('2027-01-01')).toBe('1 ян.');
  });

  it('builds the sticky-bar slot label', () => {
    expect(slotLabel('2026-12-03', '10:30', '2026-12-02')).toBe('утре 10:30');
    expect(slotLabel('2026-12-04', '09:00', '2026-12-02')).toBe('Пет. 09:00');
    expect(slotLabel('2026-12-20', '13:00', '2026-12-02')).toBe('20 дек. 13:00');
  });

  it('uses the studio time zone for "today", not the visitor\'s clock', () => {
    // 20:00 in New York on Dec 2 is already 03:00 on Dec 3 in Sofia
    expect(studioToday(new Date('2026-12-03T01:00:00Z'))).toBe('2026-12-03');
    expect(studioToday(new Date('2026-12-02T21:59:00Z'))).toBe('2026-12-02');
  });

  it('handles ISO date arithmetic across months and years', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
    expect(isoLocal(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
