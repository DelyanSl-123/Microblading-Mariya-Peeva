import { describe, expect, it, vi } from 'vitest';
import {
  appointmentErrorMessage,
  bookAppointment,
  BookingError,
  bookingErrors,
  deliveryFor,
  fetchOpenHours,
  parseAppointments,
  parseWorkHours,
  splitAppointments,
  statusLabel,
  whenLabel,
  WORK_HOURS,
  type Appointment,
} from '../src/lib/appointments.ts';
import { describeChanges } from '../src/lib/content-history.ts';

const config = { url: 'https://demo.supabase.co', key: 'sb_publishable_demo' };
const NOW = Date.parse('2026-12-30T08:00:00Z');
const appt = (over: Partial<Appointment> = {}): Appointment => ({
  id: 'a1',
  createdAt: '2026-12-29T10:00:00Z',
  startsAt: '2026-12-31T08:00:00Z',
  name: 'Ана Иванова',
  phone: '+359888123456',
  email: 'ana@test.bg',
  procedure: '',
  status: 'pending',
  seen: false,
  notified: false,
  ...over,
});

it('the working hours are 10:00 to 18:00, every whole hour', () =>
  expect(WORK_HOURS).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]));

describe('bookingErrors', () => {
  const good = { name: 'Ана Иванова', phone: '0888 123 456', email: 'ana@test.bg' };
  it('accepts a complete form', () => {
    expect(bookingErrors(good)).toEqual({});
    expect(
      bookingErrors({ ...good, name: '  Анна-Мария   дел Рио ', email: ' a.b+c@d.co.uk ' }),
    ).toEqual({});
  });
  it.each([
    ['name', ''],
    ['name', 'Ана'],
    ['name', `Ана ${'я'.repeat(100)}`],
    ['name', 'Ана <b>'],
    ['phone', ''],
    ['phone', '12345'],
    ['email', ''],
    ['email', 'ana'],
    ['email', 'ana@test'],
    ['email', 'ana@test.bg, b@test.bg'],
    ['email', `${'a'.repeat(250)}@test.bg`],
  ])('%s „%s“ is refused', (field, value) =>
    expect(Object.keys(bookingErrors({ ...good, [field]: value }))).toEqual([field]),
  );
});

describe('home page calls', () => {
  it('reads the free hours anonymously and drops broken rows', async () => {
    const f = vi.fn(async (_u: string, _i: RequestInit) =>
      Response.json([
        { day: '2027-01-05', hours: [14, 10, 'x', 25] },
        { day: '<b>', hours: [10] },
        null,
        { day: '2027-01-06' },
      ]),
    );
    const days = await fetchOpenHours(config, f as unknown as typeof fetch);
    expect([...days]).toEqual([
      ['2027-01-05', [10, 14]],
      ['2027-01-06', []],
    ]);
    expect(f.mock.calls[0]![0]).toBe('https://demo.supabase.co/rest/v1/rpc/list_open_hours');
    expect(f.mock.calls[0]![1].headers).not.toHaveProperty('Authorization');
  });

  const request = {
    day: '2027-01-05',
    hour: 10,
    name: 'Ана Иванова',
    phone: '0888123456',
    email: 'ana@test.bg',
    procedure: '',
    website: '',
  };
  it('a taken hour is told apart from other errors', async () => {
    const refuse = (message: string) =>
      bookAppointment(config, request, (async () =>
        Response.json({ message }, { status: 400 })) as typeof fetch).catch((e) => e);
    const taken = await refuse('hour_taken');
    expect(taken).toBeInstanceOf(BookingError);
    expect(taken.taken).toBe(true);
    expect(taken.message).toMatch(/зает/);
    const many = await refuse('too_many_requests');
    expect(many.taken).toBe(false);
    expect(many.message).toMatch(/няколко заявки/);
    expect((await refuse('boom')).message).toMatch(/Нещо се обърка/);
  });
  it('an empty 204 answer is a success; no network is explained', async () => {
    await expect(
      bookAppointment(
        config,
        request,
        (async () => new Response(null, { status: 204 })) as typeof fetch,
      ),
    ).resolves.toBeUndefined();
    await expect(
      bookAppointment(config, request, (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof fetch),
    ).rejects.toThrow(/Няма връзка/);
  });
});

describe('admin list', () => {
  it('leaves out broken rows', () => {
    const row = { ...appt() };
    expect(
      parseAppointments([row, null, { ...row, status: 'x' }, { ...row, startsAt: '?' }]),
    ).toEqual([row]);
    expect(parseAppointments('x')).toEqual([]);
    expect(
      parseWorkHours([{ day: '2027-01-05', hours: [11, 10], booked: [10] }, 5]).get('2027-01-05'),
    ).toEqual({
      hours: [10, 11],
      booked: [10],
    });
  });
  it('coming ones first, nearest on top; the rest latest first', () => {
    const list = [
      appt({ id: 'later', startsAt: '2027-01-10T08:00:00Z' }),
      appt({ id: 'refused', status: 'rejected', startsAt: '2027-01-09T08:00:00Z' }),
      appt({ id: 'soon', status: 'confirmed' }),
      appt({ id: 'past', status: 'confirmed', startsAt: '2026-12-20T08:00:00Z' }),
    ];
    const { active, old } = splitAppointments(list, NOW);
    expect(active.map((a) => a.id)).toEqual(['soon', 'later']);
    expect(old.map((a) => a.id)).toEqual(['refused', 'past']);
  });
  it.each([
    ['pending', '2026-12-31T08:00:00Z', 'Чака потвърждение'],
    ['pending', '2026-12-29T08:00:00Z', 'Без отговор'],
    ['confirmed', '2026-12-31T08:00:00Z', 'Потвърден'],
    ['confirmed', '2026-12-29T08:00:00Z', 'Минал'],
    ['rejected', '2026-12-31T08:00:00Z', 'Отказан'],
    ['cancelled', '2026-12-31T08:00:00Z', 'Отказан'],
  ] as const)('%s at %s → %s', (status, startsAt, label) =>
    expect(statusLabel(appt({ status, startsAt }), NOW)).toBe(label),
  );
  it('explains database errors', () => {
    expect(appointmentErrorMessage({ message: 'has_bookings' })).toMatch(/запазени часове/);
    expect(appointmentErrorMessage({ code: 'PGRST303', message: 'JWT expired' })).toMatch(/Влез/);
    expect(appointmentErrorMessage(null)).toMatch(/Нещо се обърка/);
  });
});

describe('deliveryFor', () => {
  const site = 'https://studio.bg/';
  it('the chosen procedure is in the e-mail and in the calendar', () => {
    const d = deliveryFor(appt({ procedure: 'Лифтинг <b>' }), 'confirmed', site);
    expect(d.mail.text).toContain('Процедура: Лифтинг <b>');
    expect(d.mail.html).toContain('Процедура: Лифтинг &lt;b&gt;');
    expect(d.event).toMatchObject({ title: 'Ана Иванова – Лифтинг <b>' });
    const none = deliveryFor(appt(), 'confirmed', site);
    expect(none.mail.text + none.event!.description).not.toContain('Процедура');
    expect(none.event!.title).toBe('Ана Иванова');
  });
  it('times are studio time, in winter and in summer', () => {
    expect(whenLabel('2026-12-31T08:00:00Z')).toBe('четвъртък, 31 декември, 10:00 ч.');
    expect(whenLabel('2027-07-01T07:00:00+00:00')).toBe('четвъртък, 1 юли, 10:00 ч.');
  });
  it('confirmed: an e-mail with time and address, and a one-hour event', () => {
    const d = deliveryFor(appt({ name: 'Ана <b> Иванова' }), 'confirmed', site);
    expect(d.mail.to).toBe('ana@test.bg');
    expect(d.mail.subject).toBe('Часът ти е потвърден: четвъртък, 31 декември, 10:00 ч.');
    expect(d.mail.text).toMatch(/Тодор Колев/);
    expect(d.mail.html).toContain('Ана &lt;b&gt; Иванова');
    expect(d.start).toBe('2026-12-31T08:00:00.000Z');
    expect(d.end).toBe('2026-12-31T09:00:00.000Z');
    expect(d.event!.title).toContain('Ана');
    expect(d.event!.description).toContain('+359888123456');
  });
  it.each(['rejected', 'cancelled'] as const)(
    '%s: no event and a way to pick another hour',
    (s) => {
      const d = deliveryFor(appt(), s, site);
      expect(d.event).toBeNull();
      expect(d.mail.text).toContain('https://studio.bg/#booking');
    },
  );
});

it('the history of changes tells which hours were changed', () => {
  const day = { day: '2027-01-05' };
  const hours = (...h: number[]) => h.map((hour) => ({ ...day, hour }));
  expect(
    describeChanges({
      section: 'work_days',
      before: { work_days: [day], work_hours: hours(10, 11) },
      after: { work_days: [day], work_hours: hours(10, 12) },
    }),
  ).toEqual(['Часове за 5 януари: 10:00, 11:00 → 10:00, 12:00']);
});
