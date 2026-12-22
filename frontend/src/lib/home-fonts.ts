/**
 * Fonts of the home page the admin can choose (Delyan, 2026-12-22): one font and one size step
 * for each part of the page. Only fonts with Bulgarian letters that are shipped with the site
 * (src/fonts.ts), so nothing is loaded from other servers; the browser downloads a font only
 * when the page uses it.
 *
 * The choice is written as data attributes on <main data-home-fonts>, and styles/home-fonts.css
 * turns them into the font variables. No inline styles, so the CSP stays strict. The header and
 * the footer are outside <main>: they stay the same on every page.
 * Pure functions only, unit-tested in test/home-fonts.test.ts.
 */

export const HOME_FONTS = [
  { key: 'ysabeau', label: 'Ysabeau Office', note: 'изчистен, лек' },
  { key: 'bona', label: 'Bona Nova', note: 'класически, с извивки' },
  { key: 'playfair', label: 'Playfair Display', note: 'елегантен, като в списание' },
  { key: 'lora', label: 'Lora', note: 'мек, лесен за четене' },
  { key: 'philosopher', label: 'Philosopher', note: 'женствен, с характер' },
  { key: 'montserrat', label: 'Montserrat', note: 'модерен, широк' },
  { key: 'raleway', label: 'Raleway', note: 'модерен, тънък' },
  { key: 'marck', label: 'Marck Script', note: 'ръкописен' },
] as const;
export type HomeFont = (typeof HOME_FONTS)[number]['key'];

export const FONT_SIZES = [
  { key: 'small', label: 'По-малък' },
  { key: 'normal', label: 'Нормален' },
  { key: 'big', label: 'По-голям' },
  { key: 'huge', label: 'Най-голям' },
] as const;
export type FontSize = (typeof FONT_SIZES)[number]['key'];

/** Parts of the home page with a font of their own; the database knows the same keys. */
export const FONT_PARTS = [
  {
    key: 'slogan',
    label: 'Слоган',
    hint: 'Първата секция: слоганът, наградата и годините опит. Слоганът винаги се събира на два реда и сега запълва цялото място, затова по-голям размер се вижда само при по-кратък текст.',
  },
  { key: 'titles', label: 'Заглавия на секциите', hint: 'Например „Реални резултати“.' },
  {
    key: 'accents',
    label: 'Въпроси, цитат и лента',
    hint: 'Въпросите, цитатът в „Коя съм аз“, движещата се лента и календарът.',
  },
  { key: 'text', label: 'Текст и бутони', hint: 'Всички останали текстове.' },
] as const;
export type FontPart = (typeof FONT_PARTS)[number]['key'];

export interface FontChoice {
  font: HomeFont;
  size: FontSize;
}
export type HomeFonts = Record<FontPart, FontChoice>;

/** The site's own fonts, used until the admin chooses others. */
export const DEFAULT_FONTS: HomeFonts = {
  slogan: { font: 'ysabeau', size: 'normal' },
  titles: { font: 'ysabeau', size: 'normal' },
  accents: { font: 'bona', size: 'normal' },
  text: { font: 'ysabeau', size: 'normal' },
};

/** The handwritten font is hard to read in long or small text, so not for the text. */
export const fontsFor = (part: FontPart) =>
  HOME_FONTS.filter((f) => part !== 'text' || f.key !== 'marck');

/** The saved choice; a missing part or an unknown font or size becomes the site's own. */
export function parseHomeFonts(raw: unknown): HomeFonts {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const choice = (part: FontPart): FontChoice => {
    const c = (o[part] && typeof o[part] === 'object' ? o[part] : {}) as Record<string, unknown>;
    const own = DEFAULT_FONTS[part];
    return {
      font: fontsFor(part).find((f) => f.key === c.font)?.key ?? own.font,
      size: FONT_SIZES.find((s) => s.key === c.size)?.key ?? own.size,
    };
  };
  return {
    slogan: choice('slogan'),
    titles: choice('titles'),
    accents: choice('accents'),
    text: choice('text'),
  };
}

/** Attributes of the element whose fonts are set, e.g. data-font-slogan="lora". */
export function fontAttributes(fonts: HomeFonts): Record<string, string> {
  return Object.fromEntries(
    FONT_PARTS.flatMap(({ key }) => [
      [`data-font-${key}`, fonts[key].font],
      [`data-size-${key}`, fonts[key].size],
    ]),
  );
}

/** Build time: puts the attributes on <main data-home-fonts>. */
export function fillFonts(html: string, fonts: HomeFonts): string {
  const attrs = Object.entries(fontAttributes(fonts))
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
  return html.replace(/\bdata-home-fonts(?=[\s>])/, `data-home-fonts ${attrs}`);
}
