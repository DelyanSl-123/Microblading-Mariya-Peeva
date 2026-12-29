import { describe, expect, it } from 'vitest';
import { usualWorkDays, workDaysLabel } from '../src/lib/work-days.ts';

describe('usualWorkDays – the "Пн – Сб" shortcut', () => {
  it('takes Monday to Saturday from today on, never Sunday', () => {
    const days = usualWorkDays('2026-12', '2026-12-24');
    // 24 Thu, 25 Fri, 26 Sat, (27 Sun), 28 Mon … 31 Thu
    expect(days).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ]);
  });
  it('a future month is taken whole; a past month gives nothing', () => {
    expect(usualWorkDays('2027-02', '2026-12-05')).toHaveLength(24);
    expect(usualWorkDays('2026-11', '2026-12-05')).toEqual([]);
  });
});

describe('workDaysLabel', () => {
  it.each([
    [1, '1 работен ден'],
    [2, '2 работни дни'],
    [21, '21 работни дни'],
  ])('%i → %s', (n, text) => expect(workDaysLabel(n)).toBe(text));
});
