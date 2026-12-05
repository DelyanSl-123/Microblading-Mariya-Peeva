/**
 * Simple text formatting for the texts the admin edits (Delyan, 2026-12-05): bold, italic,
 * accent colour, one of the two site fonts and a slightly bigger or smaller size.
 *
 * The admin's text is stored as plain text with short tags, e.g. "Здравей, [b]аз съм Мария[/b]".
 * Rendering escapes every character first and only then turns the known tags into a fixed set
 * of elements, so no HTML typed by anyone can reach the page. Unknown "[…]" text stays as it is;
 * a closing tag without its opening tag is dropped; unclosed tags are closed at the end.
 *
 * The choice is deliberately small: only the site's own fonts (Bona Nova for headings, Ysabeau
 * Office for text), one accent colour and two size steps, so the page keeps its design.
 * Pure functions only, unit-tested in test/rich-text.test.ts.
 */

export type FormatTag = 'b' | 'i' | 'accent' | 'serif' | 'sans' | 'big' | 'small';

interface TagSpec {
  open: string;
  close: string;
  /** Button text and accessible name in the admin toolbar. */
  label: string;
  title: string;
}

export const FORMAT_TAGS: Record<FormatTag, TagSpec> = {
  b: { open: '<strong class="rt-b">', close: '</strong>', label: 'Б', title: 'Удебелен' },
  i: { open: '<em class="rt-i">', close: '</em>', label: 'К', title: 'Курсив' },
  accent: {
    open: '<span class="rt-accent">',
    close: '</span>',
    label: 'Акцент',
    title: 'Акцентен цвят',
  },
  serif: {
    open: '<span class="rt-serif">',
    close: '</span>',
    label: 'Заглавен шрифт',
    title: 'Шрифтът на заглавията (Bona Nova)',
  },
  sans: {
    open: '<span class="rt-sans">',
    close: '</span>',
    label: 'Основен шрифт',
    title: 'Шрифтът на текста (Ysabeau Office)',
  },
  big: { open: '<span class="rt-big">', close: '</span>', label: 'A+', title: 'По-голям' },
  small: { open: '<span class="rt-small">', close: '</span>', label: 'A−', title: 'По-малък' },
};

const TAG_NAMES = Object.keys(FORMAT_TAGS) as FormatTag[];
const TOKEN = new RegExp(`\\[(\\/?)(${TAG_NAMES.join('|')})\\]|\\n`, 'g');

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Formatted text → safe HTML (inline elements only; a line break becomes <br />). */
export function renderRich(text: string): string {
  let out = '';
  const stack: FormatTag[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    out += escapeHtml(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[0] === '\n') {
      out += '<br />';
      continue;
    }
    const tag = m[2] as FormatTag;
    if (!m[1]) {
      stack.push(tag);
      out += FORMAT_TAGS[tag].open;
      continue;
    }
    const at = stack.lastIndexOf(tag);
    if (at < 0) continue; // a closing tag without an opening one: dropped
    // Close the tags opened after it, close it, then open those again ([b][i]x[/b]y[/i]).
    const reopen = stack.splice(at);
    reopen.shift();
    out += [...reopen]
      .reverse()
      .map((t) => FORMAT_TAGS[t].close)
      .join('');
    out += FORMAT_TAGS[tag].close;
    out += reopen.map((t) => FORMAT_TAGS[t].open).join('');
    stack.push(...reopen);
  }
  out += escapeHtml(text.slice(last));
  out += [...stack]
    .reverse()
    .map((t) => FORMAT_TAGS[t].close)
    .join('');
  return out;
}

/** The text without its format tags (structured data, accessible names, previews). */
export function plainText(text: string): string {
  return text.replace(new RegExp(`\\[\\/?(?:${TAG_NAMES.join('|')})\\]`, 'g'), '');
}

/** Paragraphs from formatted text: an empty line starts a new <p>, a line break becomes <br />. */
export function richParagraphs(text: string, className = ''): string {
  const cls = className ? ` class="${className}"` : '';
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p${cls}>${renderRich(p)}</p>`)
    .join('');
}

export interface Edit {
  value: string;
  start: number;
  end: number;
}

/**
 * Wraps the selection in a tag (the admin toolbar). With nothing selected the empty pair is
 * inserted and the cursor put between the two halves. The new selection covers the same text.
 */
export function wrapSelection(value: string, start: number, end: number, tag: FormatTag): Edit {
  const [s, e] = start <= end ? [start, end] : [end, start];
  const open = `[${tag}]`;
  const close = `[/${tag}]`;
  // Keep spaces outside the tags, so "[b]дума [/b]" does not happen when a word is double-clicked.
  let a = s;
  let b = e;
  while (a < b && /\s/.test(value[a]!)) a++;
  while (b > a && /\s/.test(value[b - 1]!)) b--;
  return {
    value: value.slice(0, a) + open + value.slice(a, b) + close + value.slice(b),
    start: a + open.length,
    end: b + open.length,
  };
}

/** Removes every format tag inside the selection ("Изчисти"); without a selection, from all. */
export function clearFormatting(value: string, start: number, end: number): Edit {
  const [s, e] = start === end ? [0, value.length] : start < end ? [start, end] : [end, start];
  const inner = plainText(value.slice(s, e));
  return { value: value.slice(0, s) + inner + value.slice(e), start: s, end: s + inner.length };
}
