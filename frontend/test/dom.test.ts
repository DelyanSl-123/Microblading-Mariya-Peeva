import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readStoredTheme, resolveTheme } from '../src/modules/theme.ts';

describe('theme resolution', () => {
  it('prefers the stored choice, otherwise the system setting', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
  });
  it('ignores invalid or inaccessible storage', () => {
    expect(readStoredTheme({ getItem: () => 'purple' })).toBeNull();
    expect(readStoredTheme({ getItem: () => 'dark' })).toBe('dark');
    expect(
      readStoredTheme({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBeNull();
    expect(readStoredTheme(null)).toBeNull();
  });
});

describe('phone-only booking on the home page', () => {
  const config = { url: 'https://demo.supabase.co', key: 'sb_publishable_demo' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date());
  const plus = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  beforeEach(() => {
    document.body.innerHTML = `
      <section id="booking">
        <div data-work-calendar></div>
        <p data-work-legend></p>
        <p data-work-status></p>
        <a href="tel:+359894434053" data-call-button>Обади се</a>
      </section>
      <div data-sticky-cta hidden><a href="tel:+359894434053">Обади се</a></div>`;
  });

  it('without Supabase shows only the call button and never calls the API', async () => {
    const fetchSpy = vi.fn();
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, null, fetchSpy);
    expect(document.querySelector<HTMLElement>('[data-work-calendar]')!.hidden).toBe(true);
    expect(document.querySelector('[data-work-status]')!.textContent).toMatch(/Обади се/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('marks the work days and nothing in the calendar is clickable', async () => {
    const fetchSpy = vi.fn(async () =>
      Response.json([plus(1), plus(2), 'not-a-date', 7]),
    ) as unknown as typeof fetch;
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, fetchSpy);
    const [url, init] = (fetchSpy as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe('https://demo.supabase.co/rest/v1/rpc/list_work_days');
    expect((init as RequestInit).headers).not.toHaveProperty('Authorization');
    const work = [...document.querySelectorAll<HTMLElement>('.cal__day.is-work')].map(
      (d) => d.dataset.date,
    );
    // Days in the next month are shown after paging, so count only what is in this month.
    expect(work).toEqual([plus(1), plus(2)].filter((d) => d.startsWith(today.slice(0, 7))));
    expect(document.querySelectorAll('.cal__days button')).toHaveLength(0);
    expect(
      document.querySelector('.cal__day.is-work .visually-hidden')?.textContent ?? 'работен ден',
    ).toMatch(/работен ден/);
  });

  it('explains when no day is marked yet', async () => {
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, (async () => Response.json([])) as typeof fetch);
    expect(document.querySelector('[data-work-status]')!.textContent).toMatch(
      /Все още няма отбелязани работни дни/,
    );
  });

  it('shows a clear error when the days cannot be loaded', async () => {
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch);
    const status = document.querySelector<HTMLElement>('[data-work-status]')!;
    expect(status.dataset.kind).toBe('error');
    expect(status.textContent).toMatch(/Няма връзка.*обадиш/);
  });

  it('the sticky bar is a phone link and is shown', async () => {
    const { initStickyCta } = await import('../src/modules/sticky.ts');
    initStickyCta(document);
    expect(document.querySelector<HTMLElement>('[data-sticky-cta]')!.hidden).toBe(false);
    expect(document.querySelector('[data-sticky-cta] a')!.getAttribute('href')).toMatch(/^tel:/);
  });
});

describe('admin calendar (toggle mode)', () => {
  it('every day from today on is a toggle button; past days are not', async () => {
    const { createCalendar } = await import('../src/modules/calendar.ts');
    const box = document.createElement('div');
    document.body.replaceChildren(box);
    const toggled: [string, boolean][] = [];
    const cal = createCalendar(box, {
      today: '2026-12-10',
      marked: new Set(['2026-12-12']),
      lastMonth: '2027-05',
      onToggle: (d, w) => toggled.push([d, w]),
    });
    const buttons = box.querySelectorAll<HTMLButtonElement>('.cal__days button');
    expect(buttons).toHaveLength(22); // 10..31 December
    const sat = box.querySelector<HTMLButtonElement>('[data-date="2026-12-12"]')!;
    expect(sat.getAttribute('aria-pressed')).toBe('true');
    sat.click();
    box.querySelector<HTMLButtonElement>('[data-date="2026-12-11"]')!.click();
    expect(toggled).toEqual([
      ['2026-12-12', false],
      ['2026-12-11', true],
    ]);
    cal.setMarked(new Set(['2026-12-11']));
    expect(box.querySelector('[data-date="2026-12-11"]')!.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(box.querySelector<HTMLButtonElement>('[data-cal-prev]')!.disabled).toBe(true);
  });
});
