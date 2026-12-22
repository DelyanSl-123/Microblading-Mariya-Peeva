import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONTS,
  FONT_PARTS,
  FONT_SIZES,
  fillFonts,
  fontAttributes,
  fontsFor,
  parseHomeFonts,
} from '../src/lib/home-fonts.ts';
import { describeChanges } from '../src/lib/content-history.ts';
import { applyFonts } from '../src/modules/site-content.ts';

const css = readFileSync(resolve(import.meta.dirname, '../src/styles/home-fonts.css'), 'utf8');

describe('parseHomeFonts', () => {
  it('gives the site fonts for a missing, empty or malformed answer', () => {
    for (const raw of [undefined, null, {}, [], 'lora', { slogan: 'lora' }, { text: null }])
      expect(parseHomeFonts(raw)).toEqual(DEFAULT_FONTS);
  });

  it('keeps known values and replaces only the unknown ones', () => {
    const fonts = parseHomeFonts({
      slogan: { font: 'playfair', size: 'big' },
      titles: { font: 'comic', size: 'huge' },
      accents: { font: 'lora', size: '99px' },
      footer: { font: 'lora', size: 'big' },
    });
    expect(fonts).toEqual({
      slogan: { font: 'playfair', size: 'big' },
      titles: { font: 'ysabeau', size: 'huge' },
      accents: { font: 'lora', size: 'normal' },
      text: DEFAULT_FONTS.text,
    });
  });

  it('does not allow the handwritten font for the text', () => {
    expect(fontsFor('text').map((f) => f.key)).not.toContain('marck');
    expect(parseHomeFonts({ text: { font: 'marck', size: 'big' } }).text.font).toBe('ysabeau');
    expect(parseHomeFonts({ slogan: { font: 'marck', size: 'big' } }).slogan.font).toBe('marck');
  });
});

describe('the fonts on the page', () => {
  it('has a CSS rule for every font and size of every part', () => {
    for (const { key } of FONT_PARTS) {
      for (const f of fontsFor(key)) expect(css).toContain(`[data-font-${key}='${f.key}']`);
      for (const s of FONT_SIZES)
        if (s.key !== 'normal') expect(css).toContain(`[data-size-${key}='${s.key}']`);
    }
  });

  it('fills the attributes at build time, only where they belong', () => {
    const html = fillFonts('<main id="main" data-home-fonts><p>data</p></main>', DEFAULT_FONTS);
    expect(html).toContain('data-home-fonts data-font-slogan="ysabeau" data-size-slogan="normal"');
    expect(fillFonts('<main id="main">', DEFAULT_FONTS)).toBe('<main id="main">');
  });

  it('changes the page only when the choice differs, and reports it', () => {
    document.body.innerHTML = fillFonts('<main data-home-fonts></main>', DEFAULT_FONTS);
    let events = 0;
    document.addEventListener('content:change', () => events++);
    expect(applyFonts(document, DEFAULT_FONTS)).toBe(false);
    const fonts = { ...DEFAULT_FONTS, titles: { font: 'lora', size: 'big' } as const };
    expect(applyFonts(document, fonts)).toBe(true);
    const main = document.querySelector('main')!;
    for (const [k, v] of Object.entries(fontAttributes(fonts)))
      expect(main.getAttribute(k)).toBe(v);
    expect(events).toBe(1);
  });
});

describe('the change history', () => {
  const entry = (before: object, after: object) =>
    describeChanges({
      section: 'home',
      before: { home_content: [{ id: 1, ...before }] },
      after: { home_content: [{ id: 1, ...after }] },
    });
  it('names a change of fonts; an entry from before the column is not one', () => {
    expect(entry({ fonts: null }, { fonts: DEFAULT_FONTS })).toEqual(['Променени са шрифтовете']);
    expect(entry({}, { fonts: null })).toEqual(['Няма видима разлика.']);
  });
});
