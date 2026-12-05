import { describe, expect, it } from 'vitest';
import { studioToday } from '../src/modules/format.ts';

describe('format helpers', () => {
  it('uses the studio time zone for "today", not the visitor\'s clock', () => {
    // 20:00 in New York on Dec 2 is already 03:00 on Dec 3 in Sofia
    expect(studioToday(new Date('2026-12-03T01:00:00Z'))).toBe('2026-12-03');
    expect(studioToday(new Date('2026-12-02T21:59:00Z'))).toBe('2026-12-02');
  });
});
