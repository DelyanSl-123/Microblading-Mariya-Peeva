import { describe, expect, it } from 'vitest';
import {
  cleanLength,
  contentErrorMessage,
  framePhoto,
  move,
  newUploadPath,
  validateAbout,
  validateFaq,
  validatePhotoAlt,
  validatePrices,
  validateProcedures,
  formToHero,
  heroToForm,
  moveTo,
  todayInSofia,
  validateHero,
  validateReviews,
  validateSectionTitles,
} from '../src/lib/content-admin';
import { DEFAULT_CONTENT, LIMITS, UPLOAD_PATH } from '../src/lib/site-content';

describe('validation (mirrors the database)', () => {
  it('the default content is valid', () => {
    expect(validatePrices(DEFAULT_CONTENT.prices)).toEqual({});
    expect(validateAbout(DEFAULT_CONTENT.about)).toEqual({});
    expect(validateFaq(DEFAULT_CONTENT.faq)).toEqual({});
  });
  it('counts length like the database (spaces collapsed, trimmed)', () => {
    expect(cleanLength('  а   б  ')).toBe(3);
    expect(cleanLength('а\n\n\n\nб', true)).toBe(4);
  });
  it('prices: empty fields, empty groups and too long texts', () => {
    const e = validatePrices([
      { title: ' ', category: 'brows', items: [{ name: '', price: 'x'.repeat(LIMITS.price + 1) }] },
      { title: 'Празна', category: 'brows', items: [] },
    ]);
    expect(e).toEqual({
      'groups.0.title': 'Попълни полето.',
      'groups.0.items.0.name': 'Попълни полето.',
      'groups.0.items.0.price': `Най-много ${LIMITS.price} знака.`,
      'groups.1.items': 'Добави поне един ред или изтрий групата.',
    });
  });
  it('prices: the description is optional and at most 600 characters', () => {
    const row = (description?: string) => [
      { title: 'Г', category: 'brows' as const, items: [{ name: 'Р', price: '1 €', description }] },
    ];
    expect(validatePrices(row())).toEqual({});
    expect(validatePrices(row(''))).toEqual({});
    expect(validatePrices(row('х'.repeat(LIMITS.itemDescription)))).toEqual({});
    expect(validatePrices(row('х'.repeat(LIMITS.itemDescription + 1)))).toEqual({
      'groups.0.items.0.description': `Най-много ${LIMITS.itemDescription} знака.`,
    });
  });
  it('procedures: own title and facts are optional, with a limit', () => {
    const row = (p: object) => [{ name: 'Р', category: 'brows' as const, ...p }];
    const fill = (extra: number) => ({
      pageTitle: 'х'.repeat(LIMITS.itemName + extra),
      price: '1'.repeat(LIMITS.price + extra),
      duration: 'х'.repeat(LIMITS.itemFact + extra),
      lasting: 'х'.repeat(LIMITS.itemFact + extra),
    });
    expect(validateProcedures(row({}))).toEqual({});
    expect(validateProcedures(row(fill(0)))).toEqual({});
    expect(Object.keys(validateProcedures(row(fill(1))))).toEqual([
      'procedures.0.pageTitle',
      'procedures.0.price',
      'procedures.0.duration',
      'procedures.0.lasting',
    ]);
  });
  it('procedures: text blocks need a text; a collapsible one also a title', () => {
    const row = (
      blocks: { title?: string; text: string; collapse?: boolean; accent?: boolean }[],
    ) => [{ name: 'Р', category: 'brows' as const, blocks }];
    expect(
      validateProcedures(
        row([{ text: 'Т' }, { title: 'В', text: 'О', collapse: true, accent: true }]),
      ),
    ).toEqual({});
    expect(
      validateProcedures(
        row([{ text: ' ' }, { text: 'О', collapse: true }, { title: 'х'.repeat(201), text: 'О' }]),
      ),
    ).toEqual({
      'procedures.0.blocks.0.text': 'Попълни полето.',
      'procedures.0.blocks.1.title': 'Сгъваемото блокче се отваря от заглавието – напиши го.',
      'procedures.0.blocks.2.title': `Най-много ${LIMITS.blockTitle} знака.`,
    });
    expect(validateProcedures(row(Array.from({ length: 11 }, () => ({ text: 'Т' }))))).toEqual({
      'procedures.0.blocks': `Най-много ${LIMITS.itemBlocks} блокчета.`,
    });
  });
  it('procedures: a name is required, the page text has a limit, at most 60', () => {
    expect(validateProcedures([{ name: ' ', category: 'lashes' }])).toEqual({
      'procedures.0.name': 'Попълни полето.',
    });
    expect(
      validateProcedures([
        { name: 'Р', category: 'brows', details: 'х'.repeat(LIMITS.itemDetails + 1) },
      ]),
    ).toEqual({ 'procedures.0.details': `Най-много ${LIMITS.itemDetails} знака.` });
    const many = Array.from({ length: 61 }, () => ({ name: 'Р', category: 'brows' as const }));
    expect(validateProcedures(many).list).toMatch(/60/);
  });
  it('prices: the boundary length is allowed', () => {
    expect(
      validatePrices([
        { title: 'Г', category: 'brows', items: [{ name: 'Р', price: 'x'.repeat(LIMITS.price) }] },
      ]),
    ).toEqual({});
  });
  it('about: quote and text are optional, points need a title, at most 6', () => {
    expect(validateAbout({ quote: '', intro: '', points: [] })).toEqual({});
    const many = Array.from({ length: 7 }, () => ({ title: 'Т', text: '' }));
    expect(validateAbout({ quote: '', intro: '', points: many }).list).toMatch(/6/);
    expect(validateAbout({ quote: '', intro: '', points: [{ title: '', text: 'x' }] })).toEqual({
      'points.0.title': 'Попълни полето.',
    });
  });
  it('FAQ: question and answer need at least 3 characters, at most 30 entries', () => {
    expect(validateFaq([{ question: 'В?', answer: 'Да' }])).toEqual({
      'faq.0.question': 'Попълни полето.',
      'faq.0.answer': 'Попълни полето.',
    });
    const many = Array.from({ length: 31 }, () => ({ question: 'Въпрос?', answer: 'Отговор' }));
    expect(validateFaq(many).list).toMatch(/30/);
  });
  it('photo description', () => {
    expect(validatePhotoAlt('  ')).toMatch(/описание/);
    expect(validatePhotoAlt('x'.repeat(201))).toMatch(/200/);
    expect(validatePhotoAlt('Вежди преди и след')).toBeNull();
  });
});

describe('move', () => {
  it('moves up and down and ignores moves past the ends', () => {
    expect(move([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 1, 1)).toEqual([1, 3, 2]);
    const list = [1, 2];
    expect(move(list, 0, -1)).toBe(list);
    expect(move(list, 1, 1)).toBe(list);
  });
});

describe('framePhoto (whole photo in a 4:5 frame, never cropped)', () => {
  it('a landscape photo fits the width and is centred vertically', () => {
    const f = framePhoto(1600, 900, 800);
    expect(f).toMatchObject({ width: 800, height: 1000 });
    expect(f.contain).toEqual({ x: 0, y: 275, w: 800, h: 450 });
    expect(f.cover.h).toBe(1000);
  });
  it('a tall photo fits the height', () => {
    const f = framePhoto(900, 1600, 800);
    expect(f.contain.h).toBe(1000);
    expect(f.contain.w).toBeCloseTo(562.5);
    expect(f.contain.y).toBe(0);
  });
  it('a 4:5 photo fills the frame exactly', () => {
    expect(framePhoto(1200, 1500, 1600).contain).toEqual({ x: 0, y: 0, w: 1600, h: 2000 });
  });
});

describe('errors and names', () => {
  it('maps database errors to Bulgarian texts', () => {
    expect(contentErrorMessage({ message: 'admin_only' })).toBe('Нямаш права за това действие.');
    expect(contentErrorMessage({ message: 'text_too_long' })).toMatch(/твърде дълъг/);
    expect(contentErrorMessage({ code: 'PGRST303', message: 'JWT expired' })).toMatch(/Влез/);
    expect(contentErrorMessage({ name: 'TypeError', message: 'Failed to fetch' })).toMatch(
      /връзка/,
    );
    expect(contentErrorMessage({ message: '' })).toMatch(/Нещо се обърка/);
    expect(contentErrorMessage(null)).toMatch(/Нещо се обърка/);
  });

  it('keeps the code and text of an unexpected server error', () => {
    const text = contentErrorMessage({ code: '21000', message: 'DELETE requires a WHERE clause' });
    expect(text).toBe(
      'Сървърът върна грешка (21000: DELETE requires a WHERE clause). Опитай отново, а ако се повтаря – изпрати снимка на това съобщение.',
    );
    expect(contentErrorMessage({ message: 'something   else' })).toMatch(/\(something else\)/);
    expect(contentErrorMessage({ message: 'x'.repeat(500) })).toContain('x'.repeat(120) + ')');
  });
  it('new upload names match the database rule', () => {
    expect(newUploadPath()).toMatch(UPLOAD_PATH);
    expect(newUploadPath(() => 'ABCDEF01-2345-6789-ABCD-EF0123456789')).toBe(
      'uploads/abcdef0123456789abcdef0123456789',
    );
  });
});

describe('home page editors', () => {
  it('validates the hero: one slogan field of at most two lines', () => {
    const form = { slogan: 'А\nБ', ctaMain: 'В', ctaAlt: 'Г', yearsLabel: 'Д' };
    expect(validateHero(form)).toEqual({});
    expect(validateHero({ ...form, slogan: ' \n ', ctaMain: '' })).toEqual({
      slogan: 'Попълни полето.',
      ctaMain: 'Попълни полето.',
    });
    expect(validateHero({ ...form, slogan: 'а\nб\nв' })).toEqual({
      slogan: 'Слоганът е най-много на 2 реда.',
    });
    expect(validateHero({ ...form, slogan: `а\n${'x'.repeat(121)}` })).toEqual({
      slogan: 'Най-много 120 знака на ред.',
    });
  });

  it('turns the slogan field into the two lines and back', () => {
    const hero = { line1: 'Ред 1', line2: 'Ред 2', ctaMain: 'В', ctaAlt: 'Г', yearsLabel: 'Д' };
    expect(heroToForm(hero).slogan).toBe('Ред 1\nРед 2');
    expect(heroToForm({ ...hero, line2: '' }).slogan).toBe('Ред 1');
    expect(formToHero({ ...heroToForm(hero), slogan: '  [b]А[/b] \n\n Б ' })).toEqual({
      ...hero,
      line1: '[b]А[/b]',
      line2: 'Б',
    });
    expect(formToHero({ ...heroToForm(hero), slogan: 'Само един' }).line2).toBe('');
  });

  it('section titles may be empty but not too long', () => {
    expect(validateSectionTitles({ faq: '', about: 'x'.repeat(121) })).toEqual({
      'titles.about': 'Най-много 120 знака.',
    });
  });

  it('moves an item to any position (drag and drop)', () => {
    expect(moveTo(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveTo(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    const same = ['a'];
    expect(moveTo(same, 0, 5)).toBe(same);
  });

  it('validates reviews: name, text, 1–5 stars and a real date not in the future', () => {
    const ok = { author: 'А', rating: 5, date: '2026-12-01', text: 'т' };
    expect(validateReviews([ok], '2026-12-05')).toEqual({});
    expect(
      validateReviews(
        [
          { ...ok, author: ' ', text: '' },
          { ...ok, rating: 0 },
          { ...ok, date: '2026-02-30' },
          { ...ok, date: '2026-12-06' },
        ],
        '2026-12-05',
      ),
    ).toEqual({
      'reviews.0.author': 'Попълни полето.',
      'reviews.0.text': 'Попълни полето.',
      'reviews.1.rating': 'Избери от 1 до 5 звезди.',
      'reviews.2.date': 'Избери дата.',
      'reviews.3.date': 'Датата не може да е в бъдещето.',
    });
  });

  it('knows today in Sofia', () => {
    expect(todayInSofia(new Date('2026-12-05T22:30:00Z'))).toBe('2026-12-06');
  });
});
