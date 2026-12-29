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

describe('booking on the home page', () => {
  const config = { url: 'https://demo.supabase.co', key: 'sb_publishable_demo' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date());
  const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
  const answer = (body: unknown) =>
    vi.fn(async () => Response.json(body)) as unknown as typeof fetch;

  beforeEach(() => {
    document.body.innerHTML = `
      <section id="booking">
        <div data-work-calendar></div>
        <p data-work-legend></p>
        <p data-work-status></p>
        <div data-hour-picker hidden>
          <h4 data-hours-title></h4><div data-hours></div>
          <p data-hours-legend hidden></p><p data-hours-none hidden></p>
          <button data-book hidden>Запази час</button>
        </div>
        <a href="tel:+359894434053" data-call-button>Обади се</a>
      </section>
      <div data-sticky-cta hidden><a href="tel:+359894434053">Обади се</a></div>`;
  });

  it('without Supabase shows only the call button and never calls the API', async () => {
    const fetchSpy = vi.fn();
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, null, fetchSpy);
    expect($('[data-work-calendar]').hidden).toBe(true);
    expect($('[data-work-status]').textContent).toMatch(/Обади се/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('picking a work day shows all its hours, picking a free one shows the button', async () => {
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, answer([{ day: today, hours: [17, 10] }]));
    expect(document.querySelectorAll('.cal__days button')).toHaveLength(1);
    expect($('[data-hour-picker]').hidden).toBe(true);
    $(`[data-date="${today}"]`).click();
    expect($(`[data-date="${today}"]`).getAttribute('aria-pressed')).toBe('true');
    const hours = [...document.querySelectorAll<HTMLButtonElement>('[data-hour]')];
    expect(hours.map((h) => h.dataset.hour).join()).toBe('10,11,12,13,14,15,16,17,18');
    const free = hours.filter((h) => !h.disabled);
    expect(free.map((h) => h.textContent)).toEqual(['10:00', '17:00']);
    expect($('[data-hours-legend]').hidden).toBe(false);
    expect($('[data-book]').hidden).toBe(true);
    $('[data-hour="11"]').click(); // not free
    expect($('[data-book]').hidden).toBe(true);
    free[1]!.click();
    expect($('[data-hour="17"]').getAttribute('aria-pressed')).toBe('true');
    expect($('[data-book]').hidden).toBe(false);
  });

  it('a full day says so and no hour can be picked', async () => {
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, answer([{ day: today, hours: [] }]));
    const day = $(`[data-date="${today}"]`);
    expect(day.classList.contains('is-full')).toBe(true);
    expect(day.getAttribute('aria-label')).toMatch(/няма свободни часове/);
    day.click();
    expect($('[data-hours-none]').hidden).toBe(false);
    expect($('[data-hours-legend]').hidden).toBe(true);
    expect(document.querySelectorAll('[data-hour]:not(:disabled)')).toHaveLength(0);
    expect($('[data-book]').hidden).toBe(true);
  });

  it('explains when no day is marked yet', async () => {
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, answer([]));
    expect($('[data-work-status]').textContent).toMatch(/Все още няма отбелязани работни дни/);
  });

  it('shows a clear error when the days cannot be loaded', async () => {
    const { initWorkCalendar } = await import('../src/modules/work-calendar.ts');
    await initWorkCalendar(document, config, (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch);
    const status = $('[data-work-status]');
    expect(status.dataset.kind).toBe('error');
    expect(status.textContent).toMatch(/Няма връзка.*обадиш/);
  });

  it('the sticky bar is a phone link and is shown', async () => {
    const { initStickyCta } = await import('../src/modules/sticky.ts');
    initStickyCta(document);
    expect($('[data-sticky-cta]').hidden).toBe(false);
    expect($('[data-sticky-cta] a').getAttribute('href')).toMatch(/^tel:/);
  });
});

describe('admin calendar (every day can be picked)', () => {
  it('every day from today on is a button; past days are not', async () => {
    const { createCalendar } = await import('../src/modules/calendar.ts');
    const box = document.createElement('div');
    document.body.replaceChildren(box);
    const picked: string[] = [];
    const cal = createCalendar(box, {
      today: '2026-12-10',
      marked: new Set(['2026-12-12']),
      lastMonth: '2027-05',
      pickAll: true,
      onPick: (d) => picked.push(d),
    });
    const day = (d: string) => box.querySelector<HTMLButtonElement>(`[data-date="${d}"]`)!;
    expect(box.querySelectorAll('.cal__days button')).toHaveLength(22); // 10..31 December
    expect(day('2026-12-12').getAttribute('aria-label')).toMatch(/работен ден/);
    expect(day('2026-12-11').getAttribute('aria-label')).not.toMatch(/работен ден/);
    day('2026-12-11').click();
    expect(picked).toEqual(['2026-12-11']);
    expect(day('2026-12-11').getAttribute('aria-pressed')).toBe('false');
    cal.setPicked('2026-12-11');
    expect(day('2026-12-11').getAttribute('aria-pressed')).toBe('true');
    expect(box.querySelector<HTMLButtonElement>('[data-cal-prev]')!.disabled).toBe(true);
  });
});
