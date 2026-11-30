import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bookingErrorMessage, fetchFreeSlots } from '../src/lib/booking-api.ts';
import { createCalendar } from '../src/modules/calendar.ts';
import { groupSlots, initBooking } from '../src/modules/booking.ts';

const config = { url: 'https://abc.supabase.co', key: 'sb_publishable_test' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('fetchFreeSlots', () => {
  it('calls the public RPC with the publishable key only', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json([{ slot_id: 1, starts_at: 'x' }]));
    const slots = await fetchFreeSlots(config, { from: '2026-12-01' }, fetchImpl);
    expect(slots).toEqual([{ slot_id: 1, starts_at: 'x' }]);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://abc.supabase.co/rest/v1/rpc/free_slots');
    expect(init.method).toBe('POST');
    expect(init.headers.apikey).toBe('sb_publishable_test');
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({ p_from: '2026-12-01', p_to: null });
  });
  it('throws a friendly error on network failure', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(fetchFreeSlots(config, {}, fetchImpl)).rejects.toThrow(/Няма връзка/);
  });
  it('throws on an HTTP error or a non-array body', async () => {
    await expect(
      fetchFreeSlots(config, {}, vi.fn().mockResolvedValue(json({}, 500))),
    ).rejects.toThrow();
    await expect(
      fetchFreeSlots(config, {}, vi.fn().mockResolvedValue(json({ a: 1 }))),
    ).rejects.toThrow();
  });
});

describe('bookingErrorMessage', () => {
  it.each([
    [{ message: 'slot_taken', code: 'P0001' }, /току-що беше зает/],
    [{ message: 'too_many_bookings', code: 'P0001' }, /3 активни заявки/],
    [{ message: 'admin_only', code: '42501' }, /Нямаш права/],
    [{ message: 'JWT expired', code: 'PGRST303' }, /Сесията ти е изтекла/],
    [{ message: 'new row violates check constraint', code: '23514' }, /Провери въведените/],
    [{ message: 'Failed to fetch', name: 'TypeError' }, /Няма връзка/],
    [{ message: 'something odd' }, /Нещо се обърка/],
    [null, /Нещо се обърка/],
  ])('%j', (err, re) => {
    expect(bookingErrorMessage(err)).toMatch(re);
  });
});

describe('groupSlots', () => {
  it('groups by Sofia date and sorts by time', () => {
    const map = groupSlots([
      { slot_id: 3, starts_at: '2026-12-03T11:00:00Z' },
      { slot_id: 1, starts_at: '2026-12-03T07:00:00Z' },
      { slot_id: 9, starts_at: '2026-12-04T22:30:00Z' }, // 00:30 on 5 Dec in Sofia
    ]);
    expect([...map.keys()]).toEqual(['2026-12-03', '2026-12-05']);
    expect(map.get('2026-12-03')!.map((s) => s.time)).toEqual(['09:00', '13:00']);
  });
});

describe('calendar', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="c"></div>';
  });

  it('makes only days with free slots clickable and labels them', () => {
    const onSelect = vi.fn();
    createCalendar(document.getElementById('c')!, {
      today: '2026-12-01',
      counts: new Map([
        ['2026-12-03', 2],
        ['2026-11-30', 4], // in the past: ignored
      ]),
      lastMonth: '2027-03',
      onSelect,
    });
    const buttons = document.querySelectorAll<HTMLButtonElement>('.cal__day.is-free');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute('aria-label')).toBe('четвъртък, 3 декември – 2 свободни часа');
    buttons[0]!.click();
    expect(onSelect).toHaveBeenCalledWith('2026-12-03');
    expect(document.querySelector('.cal__day.is-free')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens on the month of the first free day and limits paging', () => {
    const cal = createCalendar(document.getElementById('c')!, {
      today: '2026-12-20',
      counts: new Map([['2027-01-05', 1]]),
      lastMonth: '2027-01',
      onSelect: () => {},
    });
    expect(cal.month).toBe('2027-01');
    expect(document.querySelector<HTMLButtonElement>('[data-cal-next]')!.disabled).toBe(true);
    document.querySelector<HTMLButtonElement>('[data-cal-prev]')!.click();
    expect(cal.month).toBe('2026-12');
    expect(document.querySelector<HTMLButtonElement>('[data-cal-prev]')!.disabled).toBe(true);
    expect(document.querySelector('[data-cal-title]')!.textContent).toBe('декември 2026');
  });
});

describe('initBooking (signed out)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `
      <form data-booking-form>
        <div data-calendar></div><p data-calendar-status></p>
        <fieldset data-slots-wrap><span data-slots-date></span><div data-slots></div>
          <p data-error-for="slot"></p></fieldset>
        <div data-booking-signin hidden>
          <a data-login-link href="login.html">Вход</a></div>
        <div data-booking-details>
          <select name="service"><option value="">-</option></select>
          <input name="phone"><textarea name="note"></textarea><input type="checkbox" name="consent">
          <p data-form-status></p><button type="submit" data-submit><span data-submit-label>Изпрати</span></button>
        </div>
      </form>
      <div data-booking-success hidden></div>
      <div data-booking-offline hidden></div>`;
  });

  it('shows the calendar, the times of a day and asks a guest to sign in', async () => {
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const fetchImpl = vi.fn().mockResolvedValue(
      json([
        { slot_id: 7, starts_at: `${future}T08:00:00Z` },
        { slot_id: 8, starts_at: `${future}T12:00:00Z` },
      ]),
    );
    const ctrl = initBooking(document, config, fetchImpl)!;
    const first = await ctrl.firstFree;
    expect(first?.id).toBe(7);

    document.querySelector<HTMLButtonElement>('.cal__day.is-free')!.click();
    const radios = document.querySelectorAll<HTMLInputElement>('input[name="slot"]');
    expect(radios).toHaveLength(2);
    expect(document.querySelector<HTMLElement>('[data-slots-wrap]')!.hidden).toBe(false);

    radios[1]!.click();
    // the whole form stays visible; a guest just sees the sign-in note
    expect(document.querySelector<HTMLElement>('[data-booking-signin]')!.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-booking-details]')!.hidden).toBe(false);
    expect(document.querySelector('[data-login-link]')!.getAttribute('href')).toMatch(
      /login\.html\?next=index\.html%23booking$/,
    );
    expect(document.querySelector('[data-submit-label]')!.textContent).toMatch(/^Влез и изпрати/);
  });

  it('preselect() picks a slot for the sticky bar', async () => {
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const ctrl = initBooking(
      document,
      config,
      vi.fn().mockResolvedValue(json([{ slot_id: 4, starts_at: `${future}T08:00:00Z` }])),
    )!;
    await ctrl.firstFree;
    ctrl.preselect(4);
    expect(document.querySelector<HTMLInputElement>('input[name="slot"]')!.checked).toBe(true);
    expect(document.querySelector('.cal__day[aria-pressed="true"]')).not.toBeNull();
  });

  it('explains when there are no free slots or the request fails', async () => {
    const empty = initBooking(document, config, vi.fn().mockResolvedValue(json([])))!;
    expect(await empty.firstFree).toBeNull();
    expect(document.querySelector('[data-calendar-status]')!.textContent).toMatch(/няма свободни/i);

    const failing = initBooking(document, config, vi.fn().mockRejectedValue(new TypeError('x')))!;
    await failing.firstFree;
    expect(document.querySelector('[data-calendar-status]')!.textContent).toMatch(/Няма връзка/);
  });
});
