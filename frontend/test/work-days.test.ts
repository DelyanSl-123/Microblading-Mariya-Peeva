import { describe, expect, it } from 'vitest';
import {
  fetchWorkDays,
  usualWorkDays,
  workDaysErrorMessage,
  workDaysLabel,
} from '../src/lib/work-days.ts';

const config = { url: 'https://demo.supabase.co', key: 'sb_publishable_demo' };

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

describe('workDaysErrorMessage', () => {
  it('translates database errors', () => {
    expect(workDaysErrorMessage({ message: 'admin_only' })).toMatch(/права/);
    expect(workDaysErrorMessage({ message: 'date_out_of_range' })).toMatch(/година/);
    expect(workDaysErrorMessage({ message: 'invalid_input' })).toMatch(/62/);
    expect(workDaysErrorMessage({ code: 'PGRST303', message: 'JWT expired' })).toMatch(/Влез/);
    expect(workDaysErrorMessage({ name: 'TypeError', message: 'Failed to fetch' })).toMatch(
      /връзка/,
    );
    expect(workDaysErrorMessage({ message: 'something else' })).toMatch(/Нещо се обърка/);
    expect(workDaysErrorMessage(null)).toMatch(/Нещо се обърка/);
  });
});

describe('fetchWorkDays', () => {
  it('posts anonymously to list_work_days and keeps only valid dates', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const days = await fetchWorkDays(config, (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return Response.json(['2026-12-10', '<script>', null, '2026-12-11']);
    }) as unknown as typeof fetch);
    expect(days).toEqual(['2026-12-10', '2026-12-11']);
    expect(seen!.url).toBe('https://demo.supabase.co/rest/v1/rpc/list_work_days');
    expect(seen!.init.method).toBe('POST');
    expect(seen!.init.headers).toMatchObject({ apikey: 'sb_publishable_demo' });
  });
  it('a network failure becomes a friendly error', async () => {
    await expect(
      fetchWorkDays(config, (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof fetch),
    ).rejects.toThrow(/Няма връзка/);
  });
  it('an HTTP error or a wrong body is rejected', async () => {
    await expect(
      fetchWorkDays(config, (async () =>
        Response.json({ message: 'boom' }, { status: 500 })) as typeof fetch),
    ).rejects.toThrow(/Нещо се обърка/);
    await expect(
      fetchWorkDays(config, (async () => Response.json({ not: 'an array' })) as typeof fetch),
    ).rejects.toThrow();
  });
});
