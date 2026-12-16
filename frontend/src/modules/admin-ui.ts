/**
 * Small DOM helpers for the admin editors. Typed text never goes through innerHTML, except the
 * format preview, which shows renderRich() output: that escapes everything first.
 */
import {
  FORMAT_TAGS,
  clearFormatting,
  renderRich,
  richParagraphs,
  wrapSelection,
  type Edit,
  type FormatTag,
} from '../lib/rich-text.ts';
import { joinPrice, splitPrice } from '../lib/price-currency.ts';

type Attrs = Record<string, string | number | boolean | undefined>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'text') node.textContent = String(v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

let uid = 0;
const nextId = (prefix: string) => `${prefix}-${++uid}`;

export interface TextFieldOptions {
  /** Path used for errors and focus, e.g. "faq.2.answer". */
  key: string;
  label: string;
  value: string;
  max: number;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  className?: string;
  onInput: (value: string) => void;
}

/** Label + input/textarea + hint + error slot, wired for screen readers. */
export function textField(o: TextFieldOptions): HTMLElement {
  const id = nextId('f');
  const errorId = `${id}-error`;
  const hintId = o.hint ? `${id}-hint` : undefined;
  const common = {
    id,
    class: o.multiline ? 'input input--area' : 'input',
    'data-field': o.key,
    'aria-describedby': [hintId, errorId].filter(Boolean).join(' '),
    // A little over the limit, so the counter can explain instead of silently stopping typing.
    maxlength: o.max + 50,
    required: o.required,
    placeholder: o.placeholder,
    autocomplete: 'off',
  };
  const input = o.multiline
    ? el('textarea', { ...common, rows: o.rows ?? 4 })
    : el('input', { ...common, type: 'text' });
  input.value = o.value;
  input.addEventListener('input', () => o.onInput(input.value));
  return el(
    'div',
    { class: `field${o.className ? ` ${o.className}` : ''}` },
    el('label', { class: 'field__label', for: id, text: o.label }),
    input,
    o.hint ? el('p', { class: 'field__hint', id: hintId, text: o.hint }) : null,
    el('p', { class: 'field__error', id: errorId, 'data-error-for': o.key }),
  );
}

export interface PriceFieldOptions extends Omit<TextFieldOptions, 'multiline' | 'rows'> {}

/**
 * A price field whose currency cannot be deleted (client, 16 Dec): the input holds only the
 * amount and the currency ("€", "лв." …) sits locked inside the field, after it. onInput gets
 * the whole price again, e.g. "249 €", or "" while the amount is empty.
 */
export function priceField(o: PriceFieldOptions): HTMLElement {
  const split = splitPrice(o.value);
  const field = textField({
    ...o,
    value: split.amount,
    placeholder: o.placeholder ? splitPrice(o.placeholder).amount : undefined,
    onInput: (amount) => o.onInput(joinPrice(amount, split.currency, split.position)),
  });
  field.classList.add('field--price');
  const input = field.querySelector('input')!;
  const currencyId = `${input.id}-currency`;
  input.setAttribute('aria-describedby', `${currencyId} ${input.getAttribute('aria-describedby')}`);
  input.inputMode = 'decimal';
  // A currency typed into the amount is taken out again before the field reports it: the
  // locked one is the only one.
  input.addEventListener(
    'input',
    () => {
      const clean = input.value.replace(/\s*(?:[€$£]|лв\.?|EUR|BGN|USD|GBP)/giu, '');
      if (clean === input.value) return;
      const removed = input.value.length - clean.length;
      const caret = Math.max(0, (input.selectionStart ?? input.value.length) - removed);
      input.value = clean;
      input.setSelectionRange(caret, caret);
    },
    { capture: true },
  );
  const currency = el('span', {
    class: `input-currency input-currency--${split.position}`,
    id: currencyId,
    'data-currency': split.currency,
    title: 'Валутата не може да се изтрие',
    text: split.currency,
  });
  const wrap = el('div', { class: `input-wrap input-wrap--price is-${split.position}` });
  input.replaceWith(wrap);
  wrap.append(input, currency);
  return field;
}

export interface RichFieldOptions extends TextFieldOptions {
  /** Extra class of the preview, e.g. 'rich-preview--hero' to look like the hero. */
  previewClass?: string;
}

const TOOLBAR: FormatTag[] = ['b', 'i', 'accent', 'serif', 'sans', 'big', 'small'];

/**
 * A text field with simple formatting: the toolbar wraps the selected text in a format tag
 * (lib/rich-text.ts) and a preview under the field shows how the site will show it.
 */
export function richField(o: RichFieldOptions): HTMLElement {
  const field = textField({
    ...o,
    hint: [o.hint, 'Маркирай текст и избери стил – отдолу виждаш как ще изглежда.']
      .filter(Boolean)
      .join(' '),
  });
  field.classList.add('field--rich');
  const input = field.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
  const preview = el('div', {
    class: `rich-preview${o.previewClass ? ` ${o.previewClass}` : ''}`,
    'aria-hidden': 'true',
    'data-preview-for': o.key,
  });
  // Multi-line fields grow with their text, so nothing is hidden behind a scroll bar.
  let width = 0;
  const fit = () => {
    if (!o.multiline || !input.offsetParent) return; // hidden tab: sized when it is shown
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight + 2}px`;
    width = input.clientWidth;
  };
  const update = () => {
    fit();
    const html = o.multiline ? richParagraphs(input.value) : renderRich(input.value.trim());
    preview.innerHTML = html;
    preview.hidden = !html;
  };

  const apply = (edit: (value: string, start: number, end: number) => Edit) => {
    const r = edit(input.value, input.selectionStart ?? 0, input.selectionEnd ?? 0);
    input.value = r.value;
    input.focus();
    input.setSelectionRange(r.start, r.end);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const tool = (label: string, title: string, className: string, onClick: () => void) => {
    const b = el('button', {
      class: `rich-tool ${className}`,
      type: 'button',
      title,
      // The accessible name starts with the visible text (WCAG 2.5.3).
      'aria-label': `${label} – ${title.toLowerCase()}, ${o.label}`,
      'data-format': className.replace('rich-tool--', ''),
      text: label,
    });
    // Keep the selection in the field while the button is pressed.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', onClick);
    return b;
  };
  const toolbar = el(
    'div',
    { class: 'rich-toolbar', role: 'group', 'aria-label': `Форматиране: ${o.label}` },
    ...TOOLBAR.map((tag) =>
      tool(FORMAT_TAGS[tag].label, FORMAT_TAGS[tag].title, `rich-tool--${tag}`, () =>
        apply((v, s, e) => wrapSelection(v, s, e, tag)),
      ),
    ),
    tool('Изчисти', 'Махни форматирането', 'rich-tool--clear', () => apply(clearFormatting)),
  );
  input.before(toolbar);
  input.after(preview);
  input.addEventListener('input', update);
  update();
  // Sized when the field appears (its tab is opened) and when its width changes.
  if (o.multiline && 'ResizeObserver' in window)
    new ResizeObserver(() => {
      if (input.clientWidth !== width) fit();
    }).observe(input);
  return field;
}

const ICONS = {
  drag: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  remove: 'M6 6l12 12M18 6L6 18',
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M5 12h14M13 6l6 6-6 6',
  add: 'M12 5v14M5 12h14',
};

/** Square icon button with an accessible name. */
export function iconButton(
  icon: keyof typeof ICONS,
  label: string,
  onClick: () => void,
  { disabled = false, focusKey }: { disabled?: boolean; focusKey?: string } = {},
): HTMLButtonElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[icon]);
  svg.append(path);
  const b = el('button', {
    class: `icon-btn${icon === 'remove' ? ' icon-btn--danger' : ''}`,
    type: 'button',
    'aria-label': label,
    title: label,
    disabled,
    'data-focus': focusKey,
  });
  b.append(svg);
  b.addEventListener('click', onClick);
  return b;
}

/** Shows field errors (keys → text), marks inputs invalid and focuses the first one. */
export function showErrors(root: HTMLElement, errors: Record<string, string>): boolean {
  let first: HTMLElement | null = null;
  root.querySelectorAll<HTMLElement>('[data-error-for]').forEach((slot) => {
    const key = slot.dataset.errorFor!;
    const msg = errors[key] ?? '';
    slot.textContent = msg;
    const input = root.querySelector<HTMLElement>(`[data-field="${CSS.escape(key)}"]`);
    if (input) {
      if (msg) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      if (msg && !first) first = input;
    }
    if (msg && !input && !first) first = slot;
  });
  if (first) {
    const f = first as HTMLElement;
    if (!f.matches('input, textarea')) f.tabIndex = -1;
    f.focus();
  }
  return Object.keys(errors).length === 0;
}

export type StatusKind = 'success' | 'error' | 'info';
export function setStatusLine(node: HTMLElement, text: string, kind: StatusKind = 'success') {
  node.dataset.kind = kind;
  node.textContent = text;
}

/**
 * A "delete" button that asks for a second click (no blocking confirm() dialog), like
 * "Изчисти месеца" on the work-day page.
 */
export function armedButton(
  label: string,
  armedLabel: string,
  onConfirm: () => void,
  className = 'btn btn--outline-ink btn--sm',
): HTMLButtonElement {
  const b = el('button', { class: className, type: 'button', text: label });
  let timer: number | undefined;
  const disarm = () => {
    window.clearTimeout(timer);
    b.textContent = label;
    b.classList.remove('is-armed');
    delete b.dataset.armed;
  };
  b.addEventListener('click', () => {
    if (!b.dataset.armed) {
      b.dataset.armed = '1';
      b.textContent = armedLabel;
      b.classList.add('is-armed');
      timer = window.setTimeout(disarm, 5000);
      return;
    }
    disarm();
    onConfirm();
  });
  b.addEventListener('blur', () => {
    // Leaving the button cancels the question, so it can never be confirmed by accident later.
    if (b.dataset.armed) disarm();
  });
  return b;
}
