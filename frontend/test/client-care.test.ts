import { describe, expect, it } from 'vitest';
import type { MyBooking } from '../src/lib/booking-api.ts';
import {
  addDays,
  addMonthsToDate,
  careReminder,
  lastProcedure,
  parsePreferences,
  preferencesSummary,
  splitBookings,
} from '../src/lib/client-care.ts';
import { niceDate, reminderView } from '../src/modules/account-care.ts';

// 09:00 Sofia (winter, UTC+2) on a given date.
const at = (date: string, hhmm = '07:00') => `${date}T${hhmm}:00Z`;
let nextId = 1;
function b(date: string, service: string, status: MyBooking['status'], notes = ''): MyBooking {
  return {
    id: nextId++,
    starts_at: at(date),
    service,
    note: '',
    status,
    created_at: at(date),
    procedure_notes: notes,
    completed_at: status === 'completed' ? at(date, '09:00') : null,
  };
}
const NOW = new Date('2026-12-01T10:00:00Z');

describe('date helpers', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-12-20', 28)).toBe('2027-01-17');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('adds months and clamps to the last day of the month', () => {
    expect(addMonthsToDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsToDate('2028-02-29', 12)).toBe('2029-02-28');
    expect(addMonthsToDate('2026-12-01', 12)).toBe('2027-12-01');
  });
  it('formats a date with the year only when it is not the current one', () => {
    expect(niceDate('2026-12-28', NOW)).toBe('28 декември');
    expect(niceDate('2027-01-11', NOW)).toBe('11 януари 2027');
  });
});

describe('splitBookings', () => {
  it('splits into upcoming (soonest first), history and other', () => {
    const rows = [
      b('2026-12-20', 'microblading', 'confirmed'),
      b('2026-12-05', 'consultation', 'pending'),
      b('2026-10-01', 'microblading', 'completed'),
      b('2026-11-01', 'correction', 'completed'),
      b('2026-12-10', 'eyeliner', 'cancelled'),
      b('2026-11-20', 'eyeliner', 'confirmed'), // past, never marked as carried out
    ];
    const { upcoming, history, other } = splitBookings(rows, NOW);
    expect(upcoming.map((x) => x.service)).toEqual(['consultation', 'microblading']);
    expect(history.map((x) => x.service)).toEqual(['correction', 'microblading']);
    expect(other.map((x) => x.status)).toEqual(['cancelled', 'confirmed']);
  });
  it('handles an empty list', () => {
    expect(splitBookings([], NOW)).toEqual({ upcoming: [], history: [], other: [] });
    expect(lastProcedure([])).toBeNull();
  });
  it('lastProcedure is the newest completed booking', () => {
    const rows = [
      b('2026-10-01', 'microblading', 'completed'),
      b('2026-11-01', 'correction', 'completed', 'Добре зарасна'),
    ];
    expect(lastProcedure(rows)?.procedure_notes).toBe('Добре зарасна');
  });
});

describe('careReminder', () => {
  it('is null without a completed procedure', () => {
    expect(careReminder([], NOW)).toBeNull();
    expect(careReminder([b('2026-11-20', 'consultation', 'completed')], NOW)).toBeNull();
    expect(careReminder([b('2026-12-20', 'microblading', 'confirmed')], NOW)).toBeNull();
  });
  it('correction-soon before 4 weeks, with the 4–6 week window', () => {
    const r = careReminder([b('2026-11-20', 'microblading', 'completed')], NOW);
    expect(r).toMatchObject({ kind: 'correction-soon', from: '2026-12-18', to: '2027-01-01' });
  });
  it('correction-due on the first and on the last day of the window (boundaries)', () => {
    const rows = [b('2026-11-03', 'powder-brows', 'completed')]; // +28 = 2026-12-01
    expect(careReminder(rows, NOW)?.kind).toBe('correction-due');
    const last = [b('2026-10-20', 'powder-brows', 'completed')]; // +42 = 2026-12-01
    expect(careReminder(last, NOW)?.kind).toBe('correction-due');
  });
  it('correction-late after 6 weeks', () => {
    const r = careReminder([b('2026-10-19', 'aquarelle-lips', 'completed')], NOW);
    expect(r?.kind).toBe('correction-late');
  });
  it('correction-booked when a future correction is pending or confirmed', () => {
    const rows = [
      b('2026-11-03', 'microblading', 'completed'),
      b('2026-12-08', 'correction', 'pending'),
    ];
    const r = careReminder(rows, NOW);
    expect(r?.kind).toBe('correction-booked');
    expect(r && 'booking' in r && r.booking.service).toBe('correction');
  });
  it('a cancelled correction does not count as booked', () => {
    const rows = [
      b('2026-11-03', 'microblading', 'completed'),
      b('2026-12-08', 'correction', 'cancelled'),
    ];
    expect(careReminder(rows, NOW)?.kind).toBe('correction-due');
  });
  it('a correction before the latest procedure does not count', () => {
    const rows = [
      b('2025-06-01', 'correction', 'completed'),
      b('2026-11-20', 'eyeliner', 'completed'),
    ];
    expect(careReminder(rows, NOW)?.kind).toBe('correction-soon');
  });
  it('after the correction: yearly refresh later, then due 30 days before', () => {
    const rows = [
      b('2026-09-01', 'microblading', 'completed'),
      b('2026-10-10', 'correction', 'completed'),
    ];
    expect(careReminder(rows, NOW)).toMatchObject({ kind: 'refresh-later', due: '2027-10-10' });
    expect(careReminder(rows, new Date('2027-09-10T10:00:00Z'))?.kind).toBe('refresh-due');
    expect(careReminder(rows, new Date('2027-09-09T10:00:00Z'))?.kind).toBe('refresh-later');
  });
  it('refresh-booked when a future refresh is booked', () => {
    const rows = [
      b('2025-09-01', 'microblading', 'completed'),
      b('2025-10-10', 'correction', 'completed'),
      b('2026-12-15', 'refresh', 'confirmed'),
    ];
    expect(careReminder(rows, NOW)?.kind).toBe('refresh-booked');
  });
});

describe('reminderView', () => {
  it('links the correction CTA to the booking form with the service preselected', () => {
    const r = careReminder([b('2026-11-03', 'microblading', 'completed')], NOW)!;
    const v = reminderView(r, NOW);
    expect(v.title).toBe('Време е за корекция');
    expect(v.cta?.href).toBe('/?service=correction#booking');
    expect(v.text).toContain('15 декември');
  });
  it('shows the booked date instead of a CTA', () => {
    const r = careReminder(
      [b('2026-11-03', 'microblading', 'completed'), b('2026-12-08', 'correction', 'confirmed')],
      NOW,
    )!;
    const v = reminderView(r, NOW);
    expect(v.cta).toBeUndefined();
    expect(v.date).toMatch(/8 декември, 09:00 ч\./);
    expect(v.text).toContain('потвърден');
  });
  it('offers to book a refresh when it is due', () => {
    const rows = [
      b('2025-09-01', 'microblading', 'completed'),
      b('2025-10-10', 'correction', 'completed'),
    ];
    const v = reminderView(careReminder(rows, NOW)!, NOW);
    expect(v.title).toBe('Време е за годишно освежаване');
    expect(v.cta?.href).toBe('/?service=refresh#booking');
  });
});

describe('parsePreferences', () => {
  it('accepts known values, trims text and reads the checkbox', () => {
    const { value, errors } = parsePreferences({
      brow_shape: 'soft-arch',
      color_tone: '',
      preferred_time: 'morning',
      contact_channel: 'viber',
      allergies: '  никел  ',
      notes: '',
      reminders: 'on',
    });
    expect(errors).toEqual({});
    expect(value).toEqual({
      brow_shape: 'soft-arch',
      color_tone: null,
      preferred_time: 'morning',
      contact_channel: 'viber',
      allergies: 'никел',
      notes: '',
      reminders: true,
    });
  });
  it('rejects unknown choices and text over 500 characters (boundary 500 is ok)', () => {
    const ok = parsePreferences({ notes: 'я'.repeat(500) });
    expect(ok.errors).toEqual({});
    expect(ok.value.reminders).toBe(false);
    const bad = parsePreferences({ brow_shape: 'tattoo', allergies: 'я'.repeat(501) });
    expect(bad.errors.brow_shape).toBe('Избери от списъка.');
    expect(bad.errors.allergies).toMatch(/500 знака/);
    expect(bad.value.brow_shape).toBeNull();
  });
  it('treats special characters as plain text', () => {
    const { value } = parsePreferences({ notes: '<script>alert(1)</script>' });
    expect(value.notes).toBe('<script>alert(1)</script>');
  });
});

describe('preferencesSummary', () => {
  it('summarises the chosen values for the admin', () => {
    expect(
      preferencesSummary({ brow_shape: 'straight', contact_channel: 'sms', notes: 'Без бързане' }),
    ).toEqual(['Форма: Права', 'Връзка: SMS', 'Пожелания: Без бързане']);
    expect(preferencesSummary(null)).toEqual([]);
    expect(preferencesSummary({ brow_shape: 'unknown' })).toEqual([]);
  });
});
