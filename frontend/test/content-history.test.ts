import { describe, expect, it } from 'vitest';
import {
  describeChanges,
  formatChangedAt,
  historyAuthor,
  historySectionLabel,
  parseHistoryEntry,
  parseHistoryList,
  type Snapshot,
} from '../src/lib/content-history';

const proc = (over: Record<string, unknown> = {}) => ({
  id: 1,
  name: 'Hairstroke',
  category: 'brows',
  bold: false,
  details: 'Машинна техника',
  cover: 'uploads/a',
  photos: ['uploads/b', 'uploads/c'],
  blocks: [{ text: 'Трайност' }],
  position: 1,
  ...over,
});

describe('parseHistoryList', () => {
  it('keeps valid entries and drops broken ones', () => {
    expect(
      parseHistoryList([
        { id: 3, section: 'faq', changedAt: '2026-12-16T06:19:09Z', by: 'maria@test.bg' },
        { id: 2, section: 'procedures', changedAt: '2026-12-15T06:19:09Z', by: null },
        { id: 'x', section: 'faq', changedAt: 'y' },
        { id: 1, section: 'unknown', changedAt: '2026-12-15T06:19:09Z' },
        null,
      ]),
    ).toEqual([
      { id: 3, section: 'faq', changedAt: '2026-12-16T06:19:09Z', by: 'maria@test.bg' },
      { id: 2, section: 'procedures', changedAt: '2026-12-15T06:19:09Z', by: null },
    ]);
  });
  it('is empty for anything but a list', () => {
    expect(parseHistoryList(null)).toEqual([]);
    expect(parseHistoryList({})).toEqual([]);
  });
});

describe('parseHistoryEntry', () => {
  it('reads the states before and after', () => {
    const e = parseHistoryEntry({
      id: 5,
      section: 'procedures',
      changedAt: '2026-12-16T06:19:09Z',
      by: '',
      before: { procedures: [proc(), 'junk'] },
      after: { procedures: 'not a list' },
    });
    expect(e?.by).toBeNull();
    expect(e?.before.procedures).toHaveLength(1);
    expect(e?.after).toEqual({});
  });
  it('is null for a broken answer', () => expect(parseHistoryEntry({ id: 1 })).toBeNull());
});

describe('labels', () => {
  it('formats the time in Sofia', () => {
    // 06:19 UTC = 08:19 in Sofia (winter)
    expect(formatChangedAt('2026-12-16T06:19:09Z')).toMatch(/16 декември 2026.*08:19/);
    expect(formatChangedAt('nonsense')).toBe('nonsense');
  });
  it('names the author or says the change was outside the admin', () => {
    expect(historyAuthor('maria@test.bg')).toBe('maria@test.bg');
    expect(historyAuthor(null)).toBe('извън админа (база данни)');
  });
  it('names the sections in Bulgarian', () => {
    expect(historySectionLabel('procedures')).toBe('Процедури');
    expect(historySectionLabel('work_days')).toBe('Работни дни');
  });
});

describe('describeChanges', () => {
  const entry = (
    section: Parameters<typeof describeChanges>[0]['section'],
    before: Snapshot,
    after: Snapshot,
  ) => describeChanges({ section, before, after });

  it('procedures: says what was emptied on a page', () => {
    expect(
      entry(
        'procedures',
        { procedures: [proc()] },
        { procedures: [proc({ id: 9, details: '', photos: [], blocks: [], cover: null })] },
      ),
    ).toEqual([
      '„Hairstroke“: текстът е изтрит, главната снимка е махната, снимки (2 → 0), блокове с текст (1 → 0)',
    ]);
  });

  it('procedures: title and facts of the page, also against a state from before they existed', () => {
    const facts = { page_title: 'Микроблейдинг', price: '249 €', duration: null, lasting: null };
    expect(
      entry('procedures', { procedures: [proc()] }, { procedures: [proc({ ...facts })] }),
    ).toEqual(['„Hairstroke“: заглавието на страницата е добавено, цена (празно) → 249 €']);
    const none = { page_title: null, price: null, duration: null, lasting: null };
    expect(
      entry(
        'procedures',
        { procedures: [proc()] },
        { procedures: [proc({ ...none, bold: true })] },
      ),
    ).toEqual(['„Hairstroke“: удебеляване']);
  });

  it('procedures: added, removed, renamed-as-new and moved', () => {
    const a = proc({ name: 'А', position: 1 });
    const b = proc({ name: 'Б', position: 2 });
    expect(entry('procedures', { procedures: [a, b] }, { procedures: [b, a] })).toEqual([
      'Променена е подредбата',
    ]);
    expect(entry('procedures', { procedures: [a] }, { procedures: [b] })).toEqual([
      'Изтрита процедура „А“',
      'Добавена процедура „Б“',
    ]);
  });

  it('procedures: text edited, tab and bold changed', () => {
    expect(
      entry(
        'procedures',
        { procedures: [proc()] },
        { procedures: [proc({ details: 'Нов', category: 'lashes', bold: true })] },
      ),
    ).toEqual(['„Hairstroke“: текстът е променен, раздел, удебеляване']);
  });

  it('prices: renamed groups, new price, description added', () => {
    const before: Snapshot = {
      price_groups: [{ id: 1, title: 'Вежди' }],
      price_items: [
        { id: 1, group_id: 1, name: 'Микроблейдинг', price: '249 €', description: '', bold: false },
      ],
    };
    const after: Snapshot = {
      price_groups: [{ id: 7, title: 'Перманентен грим' }],
      price_items: [
        {
          id: 8,
          group_id: 7,
          name: 'Микроблейдинг',
          price: '259 €',
          description: 'Ръчна техника',
          bold: false,
        },
        { id: 9, group_id: 7, name: 'Оформяне', price: '12 €', description: '', bold: false },
      ],
    };
    expect(entry('prices', before, after)).toEqual([
      'Група „Вежди“ → „Перманентен грим“',
      'Добавен ред „Оформяне“',
      '„Микроблейдинг“: цена 249 € → 259 €, описанието е добавено',
    ]);
  });

  it('photos: removed, added, described and reordered', () => {
    const p = (path: string, alt: string) => ({ id: 1, path, alt, position: 1 });
    expect(
      entry(
        'photos',
        { site_photos: [p('a', 'А'), p('b', 'Б'), p('c', 'В')] },
        { site_photos: [p('c', 'В'), p('b', 'Нова'), p('d', 'Г')] },
      ),
    ).toEqual([
      'Изтрити снимки: 1',
      'Добавени снимки: 1',
      'Описание „Б“ → „Нова“',
      'Променена е подредбата',
    ]);
  });

  it('about, FAQ and reviews', () => {
    expect(
      entry(
        'about',
        { about_content: [{ id: 1, quote: 'Цитат', intro: 'Текст' }], about_points: [] },
        {
          about_content: [{ id: 1, quote: '', intro: 'Друг' }],
          about_points: [{ title: 'Опит', text: '' }],
        },
      ),
    ).toEqual(['Цитатът е изтрит', 'Текстът е променен', 'Добавена точка „Опит“']);
    expect(
      entry(
        'faq',
        { faq_items: [{ question: 'Боли ли?', answer: 'Не.' }] },
        { faq_items: [{ question: 'Боли ли?', answer: 'Почти не.' }] },
      ),
    ).toEqual(['„Боли ли?“: отговорът е променен']);
    expect(
      entry(
        'reviews',
        { site_reviews: [{ author: 'Ива', review_date: '2026-11-01', text: 'Супер', rating: 5 }] },
        { site_reviews: [] },
      ),
    ).toEqual(['Изтрит отзив от „Ива (2026-11-01)“']);
  });

  it('home page and work days', () => {
    expect(
      entry(
        'home',
        { home_content: [{ id: 1, hero_line1: 'А', hero_line2: 'Б', section_order: ['a', 'b'] }] },
        { home_content: [{ id: 1, hero_line1: 'В', hero_line2: 'Г', section_order: ['b', 'a'] }] },
      ),
    ).toEqual([
      'Променено е главното заглавие',
      'Променен е слоганът',
      'Променен е редът на секциите',
    ]);
    expect(
      entry(
        'work_days',
        { work_days: [{ day: '2026-12-17' }, { day: '2026-12-18' }] },
        { work_days: [{ day: '2026-12-18' }, { day: '2026-12-19' }] },
      ),
    ).toEqual(['Добавени работни дни: 19 декември', 'Махнати работни дни: 17 декември']);
  });

  it('says so when nothing visible changed', () => {
    expect(entry('faq', { faq_items: [] }, { faq_items: [] })).toEqual(['Няма видима разлика.']);
  });

  it('shortens very long names', () => {
    const long = 'Д'.repeat(80);
    expect(
      entry('faq', { faq_items: [{ question: long, answer: '' }] }, { faq_items: [] })[0],
    ).toBe(`Изтрит въпрос „${'Д'.repeat(59)}…“`);
  });
});
