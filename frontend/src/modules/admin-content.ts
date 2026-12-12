/**
 * Admin editors for the hero texts, the order of the home page sections, the price list,
 * "Коя съм аз" and the FAQ. Each is edited in the page and saved as a whole with one call
 * (admin_save_hero / _sections / _prices / _about / _faq), so a half-saved state can never
 * reach the site. The database checks everything again.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Review } from '../lib/reviews.ts';
import {
  DEFAULT_PHONE_TITLES,
  DEFAULT_TITLES,
  LIMITS,
  PRICE_CATEGORIES,
  hasTitle,
  procedureHref,
  procedureRefs,
  uploadUrl,
  sectionLabel,
  type AboutContent,
  type FaqItem,
  type PriceGroup,
  type PriceItem,
  type ProcedureBlock,
  type SectionKey,
  type SiteContent,
} from '../lib/site-content.ts';
import {
  contentErrorMessage,
  formToHero,
  heroToForm,
  move,
  moveTo,
  validateAbout,
  validateFaq,
  todayInSofia,
  validateHero,
  validatePrices,
  validateReviews,
  validateSectionTitles,
  type ContentErrors,
  type HeroForm,
} from '../lib/content-admin.ts';
import { dragToSort } from './drag-sort.ts';
import { PhotoError, removeUploads, uploadPhoto } from './photo-upload.ts';
import { supabaseConfig } from '../lib/supabase.ts';
import { el, iconButton, richField, setStatusLine, showErrors, textField } from './admin-ui.ts';

type Kind = 'hero' | 'sections' | 'reviews' | 'prices' | 'about' | 'faq';

interface EditorApi<S> {
  state: S;
  supabase: SupabaseClient;
  /** Typing: changes the state without re-rendering. */
  edit(mutate: (s: S) => void): void;
  /** Adding, removing, moving: new state, re-render, then focus the element with data-focus=key. */
  change(next: S, focusKey?: string): void;
}

interface EditorSpec<S> {
  from(c: SiteContent): S;
  render(api: EditorApi<S>): Node[];
  validate(s: S): ContentErrors;
  save(supabase: SupabaseClient, s: S): PromiseLike<{ error: unknown }>;
  saveLabel: string;
  savedText: string;
  /** After a save: e.g. delete the photos that are no longer used. */
  onSaved?(supabase: SupabaseClient, before: S, after: S): void;
  /** After "Отмени промените": e.g. delete photos uploaded for the discarded changes. */
  onDiscard?(supabase: SupabaseClient, discarded: S, kept: S): void;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Editors with unsaved changes – the page warns before it is closed. */
const dirtyEditors = new Set<string>();
export const hasUnsavedChanges = () => dirtyEditors.size > 0;

/**
 * Another view of the same data in its own admin tab (e.g. "Процедури" shows the photos and
 * pages of the price list). Every view edits one shared state and saves it as a whole, so a
 * save in one tab never undoes the changes made in the other.
 */
interface EditorView<S> {
  kind: string;
  /** Tab name, used when the fields to fix are in this view. */
  tab: string;
  render(api: EditorApi<S>): Node[];
  saveLabel: string;
  savedText: string;
}

function mountEditor<S>(
  forms: HTMLFormElement[],
  supabase: SupabaseClient,
  content: SiteContent,
  spec: EditorSpec<S>,
  views: EditorView<S>[],
  kind: string,
): void {
  let saved = spec.from(content);
  let state = clone(saved);
  let busy = false;

  const parts = views.map((view, i) => {
    const form = forms[i]!;
    const body = el('div', { class: 'content-form__body' });
    const note = el('p', { class: 'save-bar__note', 'aria-live': 'polite' });
    const status = el('p', {
      class: 'form-status',
      role: 'status',
      'aria-live': 'polite',
      'data-form-status': true,
    });
    const submit = el('button', {
      class: 'btn btn--primary',
      type: 'submit',
      text: view.saveLabel,
    });
    const reset = el('button', {
      class: 'btn btn--outline-ink',
      type: 'button',
      text: 'Отмени промените',
      disabled: true,
    });
    form.replaceChildren(
      body,
      el(
        'div',
        { class: 'save-bar' },
        note,
        el('div', { class: 'save-bar__actions' }, reset, submit),
      ),
      status,
    );
    return { view, form, body, note, status, submit, reset };
  });

  const refreshDirty = () => {
    const dirty = JSON.stringify(state) !== JSON.stringify(saved);
    if (dirty) dirtyEditors.add(kind);
    else dirtyEditors.delete(kind);
    for (const p of parts) {
      p.note.textContent = dirty ? 'Има незапазени промени.' : 'Всичко е запазено.';
      p.form.classList.toggle('is-dirty', dirty);
      p.reset.disabled = !dirty || busy;
    }
  };

  const api: EditorApi<S> = {
    get state() {
      return state;
    },
    supabase,
    edit(mutate) {
      mutate(state);
      // the other tabs show the change too (e.g. a renamed procedure in "Процедури")
      for (const p of parts)
        if (parts.length > 1 && !p.body.contains(document.activeElement))
          p.body.replaceChildren(...p.view.render(api));
      refreshDirty();
    },
    change(next, focusKey) {
      state = next;
      render();
      refreshDirty();
      if (focusKey) {
        // the visible view first: the same key can be in a hidden tab too
        const bodies = parts
          .map((p) => p.body)
          .sort((a, b) => +!!a.closest('[hidden]') - +!!b.closest('[hidden]'));
        for (const body of bodies) {
          const target =
            body.querySelector<HTMLElement>(
              `[data-focus="${CSS.escape(focusKey)}"]:not([disabled])`,
            ) ?? body.querySelector<HTMLElement>(`[data-field="${CSS.escape(focusKey)}"]`);
          if (target) {
            target.focus();
            break;
          }
        }
      }
    },
  };

  function render() {
    for (const p of parts) p.body.replaceChildren(...p.view.render(api));
  }

  for (const part of parts) {
    const { form, status, view } = part;
    part.reset.addEventListener('click', () => {
      const discarded = state;
      api.change(clone(saved));
      spec.onDiscard?.(supabase, discarded, saved);
      for (const p of parts) setStatusLine(p.status, '');
      setStatusLine(status, 'Промените са отменени.', 'info');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      for (const p of parts) setStatusLine(p.status, '');
      const errors = spec.validate(state);
      // marks the fields in every tab; this tab last, so its first wrong field gets the focus
      for (const p of parts) if (p !== part) showErrors(p.form, errors);
      if (!showErrors(form, errors)) {
        const here = Object.keys(errors).some((k) =>
          form.querySelector(`[data-error-for="${CSS.escape(k)}"]`),
        );
        const elsewhere = parts.filter(
          (p) =>
            p !== part &&
            Object.keys(errors).some((k) =>
              p.form.querySelector(`[data-error-for="${CSS.escape(k)}"]`),
            ),
        );
        const tabs = elsewhere.map((p) => `„${p.view.tab}“`).join(' и ');
        setStatusLine(
          status,
          here
            ? `Поправи отбелязаните полета${tabs ? ` (и в ${tabs})` : ''}.`
            : `Поправи отбелязаните полета в ${tabs || 'формата'}.`,
          'error',
        );
        return;
      }
      busy = true;
      for (const p of parts) {
        p.submit.disabled = true;
        p.form.setAttribute('aria-busy', 'true');
      }
      const { error } = await spec.save(supabase, state);
      busy = false;
      for (const p of parts) {
        p.submit.disabled = false;
        p.form.removeAttribute('aria-busy');
      }
      if (error) {
        setStatusLine(status, contentErrorMessage(error as { message?: string }), 'error');
        refreshDirty();
        return;
      }
      const before = saved;
      saved = clone(state);
      spec.onSaved?.(supabase, before, saved);
      refreshDirty();
      setStatusLine(status, view.savedText, 'success');
    });
  }

  render();
  refreshDirty();
}

// ------------------------------------------------------------------------------ shared bits

/** "↑ ↓ ✕" tools of a list row. */
function rowTools<T>(
  api: EditorApi<T[]> | { list: T[]; set: (l: T[], focus?: string) => void },
  i: number,
  name: string,
  keyPrefix: string,
): HTMLElement {
  const { list, set } =
    'list' in api ? api : { list: api.state, set: (l: T[], f?: string) => api.change(l, f) };
  return el(
    'div',
    { class: 'row-tools' },
    iconButton(
      'up',
      `Премести нагоре: ${name}`,
      () => set(move(list, i, -1), `${keyPrefix}.${i - 1}.up`),
      {
        disabled: i === 0,
        focusKey: `${keyPrefix}.${i}.up`,
      },
    ),
    iconButton(
      'down',
      `Премести надолу: ${name}`,
      () => set(move(list, i, 1), `${keyPrefix}.${i + 1}.down`),
      { disabled: i === list.length - 1, focusKey: `${keyPrefix}.${i}.down` },
    ),
    iconButton(
      'remove',
      `Изтрий: ${name}`,
      () =>
        set(
          list.filter((_, j) => j !== i),
          list.length > 1 ? `${keyPrefix}.${Math.max(0, i - 1)}.up` : `${keyPrefix}.add`,
        ),
      { focusKey: `${keyPrefix}.${i}.remove` },
    ),
  );
}

const addButton = (label: string, focusKey: string, onClick: () => void, disabled = false) => {
  const b = el('button', {
    class: 'btn btn--outline btn--sm add-btn',
    type: 'button',
    'data-focus': focusKey,
    disabled,
  });
  b.append(el('span', { 'aria-hidden': 'true', text: '+' }), ` ${label}`);
  b.addEventListener('click', onClick);
  return b;
};

const listError = (key: string) => el('p', { class: 'field__error', 'data-error-for': key });

// ------------------------------------------------------------------------------ hero

const heroSpec: EditorSpec<HeroForm> = {
  from: (c) => heroToForm(c.hero),
  saveLabel: 'Запази',
  savedText: 'Първата секция е запазена. Сайтът вече показва новия текст.',
  validate: validateHero,
  save: (sb, form) => sb.rpc('admin_save_hero', { p_hero: formToHero(form) }),
  render(api) {
    const h = api.state;
    return [
      richField({
        key: 'slogan',
        label: 'Слоган',
        value: h.slogan,
        max: LIMITS.heroLine * 2 + 1,
        multiline: true,
        rows: 2,
        required: true,
        hint: 'Нов ред (Enter) = втори ред на сайта. Най-много 2 реда.',
        previewClass: 'rich-preview--hero',
        onInput: (v) => api.edit((s) => (s.slogan = v)),
      }),
      el(
        'div',
        { class: 'edit-grid' },
        textField({
          key: 'ctaMain',
          label: 'Главен бутон',
          value: h.ctaMain,
          max: LIMITS.cta,
          required: true,
          hint: 'Води към „Кога работя“.',
          onInput: (v) => api.edit((s) => (s.ctaMain = v)),
        }),
        textField({
          key: 'ctaAlt',
          label: 'Втори бутон',
          value: h.ctaAlt,
          max: LIMITS.cta,
          required: true,
          hint: 'Води към процедурите.',
          onInput: (v) => api.edit((s) => (s.ctaAlt = v)),
        }),
        textField({
          key: 'yearsLabel',
          label: 'Текст под годините',
          value: h.yearsLabel,
          max: LIMITS.yearsLabel,
          required: true,
          hint: 'Числото се смята само.',
          onInput: (v) => api.edit((s) => (s.yearsLabel = v)),
        }),
      ),
    ];
  },
};

// ------------------------------------------------------------------------------ section order

/** Screen reader message after a move ("Коя съм аз – място 2 от 8."). */
let announce: (text: string) => void = () => {};

interface SectionsState {
  order: SectionKey[];
  /** Title per section as the admin sees it (the site's own title when not changed). */
  titles: Partial<Record<SectionKey, string>>;
}

const sectionsSpec: EditorSpec<SectionsState> = {
  from: (c) => ({
    order: [...c.sections],
    titles: Object.fromEntries(
      c.sections.filter(hasTitle).map((k) => [k, c.titles[k] ?? DEFAULT_TITLES[k]]),
    ),
  }),
  saveLabel: 'Запази',
  savedText: 'Секциите са запазени. Сайтът вече ги показва в новия ред и с новите заглавия.',
  validate: (s) => validateSectionTitles(s.titles),
  save: (sb, s) =>
    sb.rpc('admin_save_sections', {
      p_sections: s.order,
      // The site's own title (or an empty field) is not stored, so the page keeps its own markup.
      p_titles: Object.fromEntries(
        Object.entries(s.titles).map(([k, t]) => {
          const v = (t ?? '').trim();
          return [k, hasTitle(k as SectionKey) && v === DEFAULT_TITLES[k as TitledKey] ? '' : v];
        }),
      ),
    }),
  render(api) {
    const { order, titles } = api.state;
    const moved = (next: SectionKey[], key: SectionKey, focus: string) => {
      api.change({ ...api.state, order: next }, focus);
      announce(`${sectionLabel(key)} – място ${next.indexOf(key) + 1} от ${next.length}.`);
    };
    const list = el('ol', { class: 'sort-list', 'data-sort-list': true });
    order.forEach((key, i) => {
      const label = sectionLabel(key);
      const handle = iconButton('drag', `Плъзни, за да преместиш: ${label}`, () => {}, {
        focusKey: `sections.${i}.handle`,
      });
      handle.classList.add('sort-handle');
      handle.setAttribute('aria-describedby', 'sort-help');
      // Arrow keys on the handle move the section too.
      handle.addEventListener('keydown', (e) => {
        const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (!dir) return;
        e.preventDefault();
        const next = move(order, i, dir);
        if (next !== order) moved(next, key, `sections.${i + dir}.handle`);
      });
      const li = el('li', { class: 'sort-item', 'data-key': key });
      dragToSort({
        handle,
        item: li,
        siblings: () => [...list.children] as HTMLElement[],
        onDrop: (_, to) => {
          if (to !== i) moved(moveTo(order, i, to), key, `sections.${to}.handle`);
        },
      });
      list.append(li);
      li.append(
        handle,
        el('span', { class: 'sort-item__pos', 'aria-hidden': 'true', text: String(i + 1) }),
        el(
          'div',
          { class: 'sort-item__main' },
          hasTitle(key)
            ? textField({
                key: `titles.${key}`,
                label: `Заглавие: ${label}`,
                value: titles[key] ?? '',
                max: LIMITS.sectionTitle,
                placeholder: DEFAULT_TITLES[key],
                hint: DEFAULT_PHONE_TITLES[key]
                  ? `На телефон сайтът показва „${DEFAULT_PHONE_TITLES[key]}“. Ако смениш заглавието, новото ще се вижда навсякъде.`
                  : undefined,
                onInput: (v) => api.edit((s) => (s.titles[key] = v)),
              })
            : el('p', { class: 'sort-item__label', text: `${label} (без заглавие)` }),
        ),
        el(
          'div',
          { class: 'row-tools' },
          iconButton(
            'up',
            `Премести нагоре: ${label}`,
            () => moved(move(order, i, -1), key, `sections.${i - 1}.up`),
            { disabled: i === 0, focusKey: `sections.${i}.up` },
          ),
          iconButton(
            'down',
            `Премести надолу: ${label}`,
            () => moved(move(order, i, 1), key, `sections.${i + 1}.down`),
            { disabled: i === order.length - 1, focusKey: `sections.${i}.down` },
          ),
        ),
      );
    });
    return [
      el(
        'p',
        { class: 'field__hint', id: 'sort-help' },
        'Хвани секция за дръжката ⠿ и я плъзни на новото място, или използвай стрелките. ' +
          'Първата секция (със снимката) винаги остава най-отгоре. Празно заглавие = заглавието ' +
          'по подразбиране.',
      ),
      list,
    ];
  },
};

type TitledKey = keyof typeof DEFAULT_TITLES;

// ------------------------------------------------------------------------------ reviews

const STAR_WORDS = ['1 звезда', '2 звезди', '3 звезди', '4 звезди', '5 звезди'];

/** Five star radio buttons (a real radio group: arrow keys, one tab stop). */
function starPicker(key: string, label: string, value: number, onPick: (n: number) => void) {
  const name = `stars-${key}`;
  const group = el(
    'fieldset',
    { class: 'star-picker', 'data-field': key },
    el('legend', { class: 'field__label', text: label }),
  );
  const paint = (n: number) =>
    group.querySelectorAll<HTMLElement>('.star-picker__star').forEach((s, i) => {
      s.classList.toggle('is-on', i < n);
    });
  for (let n = 1; n <= 5; n++) {
    const input = el('input', {
      class: 'visually-hidden',
      type: 'radio',
      name,
      value: n,
      checked: n === value,
      'aria-label': STAR_WORDS[n - 1],
    });
    input.addEventListener('change', () => {
      paint(n);
      onPick(n);
    });
    group.append(
      el(
        'label',
        { class: 'star-picker__opt' },
        input,
        el('span', { class: 'star-picker__star', 'aria-hidden': 'true', text: '★' }),
      ),
    );
  }
  group.append(el('p', { class: 'field__error', 'data-error-for': key }));
  paint(value);
  return group;
}

const byDateDesc = (a: Review, b: Review) => b.date.localeCompare(a.date);

const reviewsSpec: EditorSpec<Review[]> = {
  from: (c) => clone(c.reviews).sort(byDateDesc),
  saveLabel: 'Запази отзивите',
  savedText: 'Отзивите са запазени. На сайта се показват от най-новия към най-стария.',
  validate: (list) => validateReviews(list),
  save: (sb, list) => sb.rpc('admin_save_reviews', { p_reviews: list }),
  render(api) {
    const reviews = api.state;
    const today = todayInSofia();
    const nodes: Node[] = [
      addButton(
        'Добави отзив',
        'reviews.add',
        () =>
          api.change(
            [{ author: '', rating: 5, date: today, text: '' }, ...reviews],
            'reviews.0.author',
          ),
        reviews.length >= LIMITS.reviews,
      ),
      el(
        'ol',
        { class: 'edit-rows' },
        ...reviews.map((r, i) =>
          el(
            'li',
            { class: 'edit-row edit-row--review' },
            el(
              'div',
              { class: 'edit-row__fields' },
              el(
                'div',
                { class: 'edit-grid edit-grid--review' },
                textField({
                  key: `reviews.${i}.author`,
                  label: `Име (отзив ${i + 1})`,
                  value: r.author,
                  max: LIMITS.reviewAuthor,
                  required: true,
                  onInput: (v) => api.edit((s) => (s[i]!.author = v)),
                }),
                dateField(`reviews.${i}.date`, 'Дата', r.date, today, (v) =>
                  api.edit((s) => (s[i]!.date = v)),
                ),
                starPicker(`reviews.${i}.rating`, 'Звезди', r.rating, (n) =>
                  api.edit((s) => (s[i]!.rating = n)),
                ),
              ),
              textField({
                key: `reviews.${i}.text`,
                label: 'Текст',
                value: r.text,
                max: LIMITS.reviewText,
                multiline: true,
                rows: 4,
                required: true,
                hint: 'Копирай текста дословно от Google. Празен ред започва нов абзац.',
                onInput: (v) => api.edit((s) => (s[i]!.text = v)),
              }),
            ),
            el(
              'div',
              { class: 'row-tools' },
              iconButton(
                'remove',
                `Изтрий: отзив ${i + 1}`,
                () =>
                  api.change(
                    reviews.filter((_, j) => j !== i),
                    reviews.length > 1 ? `reviews.${Math.max(0, i - 1)}.author` : 'reviews.add',
                  ),
                { focusKey: `reviews.${i}.remove` },
              ),
            ),
          ),
        ),
      ),
      listError('list'),
    ];
    if (!reviews.length)
      nodes.splice(
        1,
        0,
        el('p', { class: 'panel__empty', text: 'Няма отзиви – на сайта секцията е скрита.' }),
      );
    return nodes;
  },
};

function dateField(
  key: string,
  label: string,
  value: string,
  max: string,
  onInput: (v: string) => void,
): HTMLElement {
  const field = textField({ key, label, value, max: 10, required: true, onInput });
  const input = field.querySelector('input')!;
  input.type = 'date';
  input.max = max;
  input.min = '2000-01-01';
  input.removeAttribute('maxlength');
  input.addEventListener('change', () => onInput(input.value));
  return field;
}

// ------------------------------------------------------------------------------ price list

/** Which tab of the procedures page the group is shown under. */
function categoryField(
  gi: number,
  value: PriceGroup['category'],
  onChange: (v: PriceGroup['category']) => void,
): HTMLElement {
  const id = `price-cat-${gi}`;
  const select = el(
    'select',
    { id, class: 'input', 'data-field': `groups.${gi}.category` },
    ...PRICE_CATEGORIES.map((c) => el('option', { value: c.key, text: c.label })),
  );
  select.value = value;
  select.addEventListener('change', () => onChange(select.value as PriceGroup['category']));
  return el(
    'div',
    { class: 'field edit-group__category' },
    el('label', { class: 'field__label', for: id, text: 'Категория' }),
    select,
  );
}

/**
 * "Удебели": the procedure's name is shown in bold on the price and procedures pages. The name
 * field above turns bold too, as a preview. Unchecked, the flag is left out of the saved list.
 */
function boldToggle(api: EditorApi<PriceGroup[]>, gi: number, ii: number, item: PriceItem) {
  const key = `groups.${gi}.items.${ii}.bold`;
  const input = el('input', {
    class: 'edit-row__check-input',
    type: 'checkbox',
    'data-focus': key,
    'data-field': key,
  });
  input.checked = item.bold === true;
  input.addEventListener('change', () => {
    api.edit((s) => {
      const it = s[gi]!.items[ii]!;
      if (input.checked) it.bold = true;
      else delete it.bold;
    });
    input
      .closest('.edit-row')
      ?.querySelector('.edit-row__name, .edit-row__proc-name')
      ?.classList.toggle('is-bold', input.checked);
  });
  return el(
    'label',
    { class: 'edit-row__check' },
    input,
    el('span', { text: 'Удебели името' }),
    el('span', { class: 'edit-row__check-hint', text: '(на „Цени“ и „Процедури“)' }),
  );
}

/**
 * The optional text under a procedure: "Добави описание" opens the field, "Махни описанието"
 * removes it (the procedures page then shows only the name and the price).
 */
function descriptionEditor(
  api: EditorApi<PriceGroup[]>,
  gi: number,
  ii: number,
  item: PriceItem,
  items: PriceItem[],
  setItems: (items: PriceItem[], focusKey?: string) => void,
): HTMLElement {
  const key = `groups.${gi}.items.${ii}.description`;
  const box = el('div', { class: 'edit-row__desc' });
  if (item.description === undefined) {
    box.append(
      addButton('Добави описание', `${key}.add`, () =>
        setItems(
          items.map((x, j) => (j === ii ? { ...x, description: '' } : x)),
          key,
        ),
      ),
    );
    return box;
  }
  const remove = el('button', {
    class: 'btn btn--outline-ink btn--sm',
    type: 'button',
    text: 'Махни описанието',
  });
  remove.addEventListener('click', () =>
    setItems(
      items.map((x, j) => {
        if (j !== ii) return x;
        const rest = { ...x };
        delete rest.description;
        return rest;
      }),
      `${key}.add`,
    ),
  );
  box.append(
    textField({
      key,
      label: 'Описание',
      value: item.description,
      max: LIMITS.itemDescription,
      multiline: true,
      rows: 3,
      hint: 'Текст под процедурата на страница „Цени“.',
      onInput: (v) => api.edit((s) => (s[gi]!.items[ii]!.description = v)),
    }),
    remove,
  );
  return box;
}

/** Every photo path used by a price list. */
const photoPaths = (groups: PriceGroup[]): Set<string> =>
  new Set(
    groups.flatMap((g) =>
      g.items.flatMap((i) => [...(i.photos ?? []), ...(i.cover ? [i.cover] : [])]),
    ),
  );
/** Photos in `a` that `b` no longer uses. */
const droppedPhotos = (a: PriceGroup[], b: PriceGroup[]): string[] => {
  const keep = photoPaths(b);
  return [...photoPaths(a)].filter((p) => !keep.has(p));
};

/**
 * Photos of a procedure: "Добави снимки" uploads them at once (whole photo in a 4:5 frame,
 * like the gallery), the arrows reorder them and ✕ takes one out. Everything is saved with the
 * price list; photos taken out are deleted from Storage only after that save.
 */
function photosEditor(
  api: EditorApi<PriceGroup[]>,
  gi: number,
  ii: number,
  item: PriceItem,
): HTMLElement {
  const key = `groups.${gi}.items.${ii}.photos`;
  const photos = item.photos ?? [];
  const setPhotos = (next: string[], focusKey?: string) => {
    const state = clone(api.state);
    const target = state[gi]?.items[ii];
    if (!target) return;
    if (next.length) target.photos = next;
    else delete target.photos;
    api.change(state, focusKey);
  };
  const status = el('p', {
    class: 'form-status edit-row__photo-status',
    role: 'status',
    'aria-live': 'polite',
    'data-photo-status': key,
  });
  const base = supabaseConfig?.url ?? '';
  const list = el(
    'ul',
    { class: 'proc-photos', 'aria-label': `Снимки: ${item.name || 'процедура'}` },
    ...photos.map((path, k) =>
      el(
        'li',
        { class: 'proc-photos__item' },
        el('img', {
          class: 'proc-photos__img',
          src: base ? uploadUrl(base, path, 800) : '',
          alt: `Снимка ${k + 1}`,
          width: 96,
          height: 120,
          loading: 'lazy',
        }),
        el(
          'div',
          { class: 'proc-photos__tools' },
          iconButton(
            'left',
            `Премести наляво: снимка ${k + 1}`,
            // at the edge the arrow is disabled, so focus stays on the photo's other arrow
            () =>
              setPhotos(
                move(photos, k, -1),
                k - 1 === 0 ? `${key}.0.right` : `${key}.${k - 1}.left`,
              ),
            {
              disabled: k === 0,
              focusKey: `${key}.${k}.left`,
            },
          ),
          iconButton(
            'right',
            `Премести надясно: снимка ${k + 1}`,
            () =>
              setPhotos(
                move(photos, k, 1),
                k + 1 === photos.length - 1 ? `${key}.${k + 1}.left` : `${key}.${k + 1}.right`,
              ),
            {
              disabled: k === photos.length - 1,
              focusKey: `${key}.${k}.right`,
            },
          ),
          iconButton('remove', `Махни снимка ${k + 1}`, () =>
            setPhotos(
              photos.filter((_, j) => j !== k),
              `${key}.add`,
            ),
          ),
        ),
      ),
    ),
  );
  const input = el('input', {
    type: 'file',
    accept: 'image/*',
    multiple: true,
    class: 'visually-hidden',
    tabindex: '-1',
    'aria-hidden': 'true',
    'data-procedure-photo-input': key,
  });
  const full = photos.length >= LIMITS.itemPhotos;
  const add = addButton(
    full ? 'Най-много 12 снимки' : 'Добави снимки',
    `${key}.add`,
    () => input.click(),
    full,
  );
  input.addEventListener('change', async () => {
    const files = [...(input.files ?? [])].slice(0, LIMITS.itemPhotos - photos.length);
    input.value = '';
    if (!files.length) return;
    add.disabled = true;
    const added: string[] = [];
    const problems: string[] = [];
    for (const [n, file] of files.entries()) {
      setStatusLine(status, `Качвам снимка ${n + 1} от ${files.length}…`, 'info');
      try {
        added.push(await uploadPhoto(api.supabase, file));
      } catch (err) {
        problems.push(
          err instanceof PhotoError
            ? err.message
            : contentErrorMessage(err as { message?: string }),
        );
      }
    }
    const now = api.state[gi]?.items[ii]?.photos ?? [];
    if (added.length) setPhotos([...now, ...added], `${key}.add`);
    const done = added.length
      ? `${added.length === 1 ? 'Снимката е добавена' : `Добавени са ${added.length} снимки`}. Запази процедурите, за да се покаже на сайта.`
      : '';
    const line =
      document.querySelector<HTMLElement>(`[data-photo-status="${CSS.escape(key)}"]`) ?? status;
    add.disabled = full;
    if (problems.length)
      setStatusLine(line, [done, ...new Set(problems)].filter(Boolean).join(' '), 'error');
    else setStatusLine(line, done);
  });
  return el(
    'div',
    { class: 'edit-row__photos' },
    el('p', { class: 'field__label', text: `Снимки (${photos.length} от ${LIMITS.itemPhotos})` }),
    photos.length ? list : null,
    add,
    input,
    status,
  );
}

/**
 * Main photo of the procedure's own page: one upload (whole photo in a 4:5 frame), replaced or
 * taken out; saved with the price list like the other photos.
 */
function coverEditor(api: EditorApi<PriceGroup[]>, gi: number, ii: number, item: PriceItem) {
  const key = `groups.${gi}.items.${ii}.cover`;
  const setCover = (cover: string | undefined, focusKey: string) => {
    const state = clone(api.state);
    const target = state[gi]?.items[ii];
    if (!target) return;
    if (cover) target.cover = cover;
    else delete target.cover;
    api.change(state, focusKey);
  };
  const status = el('p', {
    class: 'form-status edit-row__photo-status',
    role: 'status',
    'aria-live': 'polite',
    'data-photo-status': key,
  });
  const input = el('input', {
    type: 'file',
    accept: 'image/*',
    class: 'visually-hidden',
    tabindex: '-1',
    'aria-hidden': 'true',
    'data-procedure-cover-input': key,
  });
  const pick = addButton(
    item.cover ? 'Смени главната снимка' : 'Добави главна снимка',
    `${key}.add`,
    () => input.click(),
  );
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    pick.disabled = true;
    setStatusLine(status, 'Качвам снимката…', 'info');
    try {
      const path = await uploadPhoto(api.supabase, file);
      setCover(path, `${key}.add`);
      const line =
        document.querySelector<HTMLElement>(`[data-photo-status="${CSS.escape(key)}"]`) ?? status;
      setStatusLine(
        line,
        'Главната снимка е добавена. Запази процедурите, за да се покаже на сайта.',
      );
    } catch (err) {
      pick.disabled = false;
      setStatusLine(
        status,
        err instanceof PhotoError ? err.message : contentErrorMessage(err as { message?: string }),
        'error',
      );
    }
  });
  const base = supabaseConfig?.url ?? '';
  return el(
    'div',
    { class: 'edit-row__cover' },
    el('p', { class: 'field__label', text: 'Главна снимка' }),
    item.cover
      ? el(
          'div',
          { class: 'proc-photos__item proc-cover' },
          el('img', {
            class: 'proc-photos__img',
            src: base ? uploadUrl(base, item.cover, 800) : '',
            alt: `Главна снимка: ${item.name || 'процедура'}`,
            width: '160',
            height: '200',
            loading: 'lazy',
          }),
          el(
            'div',
            { class: 'proc-photos__tools' },
            iconButton('remove', 'Махни главната снимка', () => setCover(undefined, `${key}.add`), {
              focusKey: `${key}.remove`,
            }),
          ),
        )
      : null,
    pick,
    input,
    status,
  );
}

/**
 * Everything on the procedure's own page (procedure.html?p=…): main photo, its text and the
 * photos (also shown on the procedures page). The page's title is the procedure's name.
 */
function pageEditor(api: EditorApi<PriceGroup[]>, gi: number, ii: number, item: PriceItem) {
  const slug = procedureRefs(api.state).find((r) => r.item === item)?.slug;
  const link =
    slug && item.name.trim()
      ? el('a', {
          class: 'edit-row__page-link',
          href: `${import.meta.env.BASE_URL}${procedureHref(slug)}`,
          target: '_blank',
          rel: 'noopener',
          text: 'Отвори страницата (нов прозорец)',
        })
      : null;
  return el(
    'fieldset',
    { class: 'edit-row__page' },
    el('legend', { class: 'edit-row__page-title', text: 'Страница на процедурата' }),
    el('p', {
      class: 'field__hint',
      text: 'Отваря се при клик върху процедурата на страница „Процедури“. Заглавието е името на процедурата.',
    }),
    coverEditor(api, gi, ii, item),
    detailsField(api, gi, ii, item),
    blocksEditor(api, gi, ii, item),
    photosEditor(api, gi, ii, item),
    link,
  );
}

/** "Текст на страницата" with the "+" that adds a text block under it. */
function detailsField(api: EditorApi<PriceGroup[]>, gi: number, ii: number, item: PriceItem) {
  const blocks = item.blocks ?? [];
  const key = `groups.${gi}.items.${ii}.blocks`;
  const field = textField({
    key: `groups.${gi}.items.${ii}.details`,
    label: 'Текст на страницата',
    value: item.details ?? '',
    max: LIMITS.itemDetails,
    multiline: true,
    rows: 6,
    hint: 'Празен ред = нов абзац. Ако е празно, се показва описанието от „Ценоразпис“.',
    onInput: (v) =>
      api.edit((s) => {
        const it = s[gi]!.items[ii]!;
        if (v.trim()) it.details = v;
        else delete it.details;
      }),
  });
  const full = blocks.length >= LIMITS.itemBlocks;
  const add = iconButton(
    'add',
    full ? `Най-много ${LIMITS.itemBlocks} блокчета` : 'Добави текстово блокче',
    () => {
      const state = clone(api.state);
      const target = state[gi]?.items[ii];
      if (!target) return;
      target.blocks = [...blocks, { text: '' }];
      api.change(state, `${key}.${blocks.length}.text`);
    },
    { disabled: full, focusKey: `${key}.add` },
  );
  add.classList.add('icon-btn--add');
  const label = field.querySelector('.field__label')!;
  const row = el('div', { class: 'field__label-row' });
  label.replaceWith(row);
  row.append(label, add);
  return field;
}

/** Checkbox of a text block ("Сгъваемо", "Лилав фон"). */
function blockCheck(key: string, label: string, checked: boolean, onChange: (v: boolean) => void) {
  const input = el('input', {
    class: 'edit-row__check-input',
    type: 'checkbox',
    'data-focus': key,
    'data-field': key,
  });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return el(
    'label',
    { class: 'edit-row__check edit-block__check' },
    input,
    el('span', { text: label }),
  );
}

/**
 * The extra text blocks of a procedure's page, added with the "+" next to its text. Each has an
 * optional title, a text and two checkboxes: "Сгъваемо" (open/close like the FAQ; the title is
 * then required) and "Лилав фон" (the plum background of the booking calendar).
 */
function blocksEditor(api: EditorApi<PriceGroup[]>, gi: number, ii: number, item: PriceItem) {
  const key = `groups.${gi}.items.${ii}.blocks`;
  const blocks = item.blocks ?? [];
  const setBlocks = (next: ProcedureBlock[], focusKey?: string) => {
    const state = clone(api.state);
    const target = state[gi]?.items[ii];
    if (!target) return;
    if (next.length) target.blocks = next;
    else delete target.blocks;
    api.change(state, focusKey);
  };
  const editBlock = (bi: number, mutate: (b: ProcedureBlock) => void) =>
    api.edit((s) => {
      const b = s[gi]?.items[ii]?.blocks?.[bi];
      if (b) mutate(b);
    });
  if (!blocks.length) return listError(key);
  return el(
    'div',
    { class: 'edit-blocks' },
    el(
      'ol',
      {
        class: 'edit-blocks__list',
        'aria-label': `Текстови блокчета: ${item.name || 'процедура'}`,
      },
      ...blocks.map((b, bi) => {
        const k = `${key}.${bi}`;
        const li = el(
          'li',
          { class: `edit-block${b.accent ? ' is-accent' : ''}${b.collapse ? ' is-collapse' : ''}` },
          el(
            'div',
            { class: 'edit-block__head' },
            el('p', { class: 'edit-block__name', text: `Блокче ${bi + 1}` }),
            rowTools({ list: blocks, set: setBlocks }, bi, `блокче ${bi + 1}`, key),
          ),
          textField({
            key: `${k}.title`,
            label: 'Заглавие',
            value: b.title ?? '',
            max: LIMITS.blockTitle,
            hint: 'По желание. При сгъваемо блокче е задължително – по него се отваря.',
            onInput: (v) =>
              editBlock(bi, (x) => {
                if (v.trim()) x.title = v;
                else delete x.title;
              }),
          }),
          textField({
            key: `${k}.text`,
            label: 'Текст',
            value: b.text,
            max: LIMITS.blockText,
            multiline: true,
            rows: 4,
            required: true,
            hint: 'Празен ред = нов абзац.',
            onInput: (v) => editBlock(bi, (x) => (x.text = v)),
          }),
          el(
            'div',
            { class: 'edit-block__checks' },
            blockCheck(
              `${k}.collapse`,
              'Сгъваемо (отваря се и се затваря като „Често задавани въпроси“)',
              b.collapse === true,
              (v) => {
                editBlock(bi, (x) => {
                  if (v) x.collapse = true;
                  else delete x.collapse;
                });
                li.classList.toggle('is-collapse', v);
              },
            ),
            blockCheck(`${k}.accent`, 'Лилав фон (като зад календара)', b.accent === true, (v) => {
              editBlock(bi, (x) => {
                if (v) x.accent = true;
                else delete x.accent;
              });
              li.classList.toggle('is-accent', v);
            }),
          ),
        );
        return li;
      }),
    ),
    listError(key),
  );
}

/**
 * One price list, two admin tabs: "Ценоразпис" (groups, names, prices, texts) and "Процедури"
 * (bold names, main photo, page text and photos of each procedure). Both edit the same list
 * and save it as a whole with admin_save_prices, so neither tab can wipe the other's fields.
 */
const pricesSpec: EditorSpec<PriceGroup[]> = {
  onSaved: (sb, before, after) => void removeUploads(sb, droppedPhotos(before, after)),
  onDiscard: (sb, discarded, kept) => void removeUploads(sb, droppedPhotos(discarded, kept)),
  from: (c) => clone(c.prices),
  saveLabel: 'Запази ценоразписа',
  savedText: 'Ценоразписът е запазен. Сайтът вече показва новите цени.',
  validate: validatePrices,
  save: (sb, groups) => sb.rpc('admin_save_prices', { p_groups: groups }),
  render: (api) => renderPriceList(api),
};

function renderPriceList(api: EditorApi<PriceGroup[]>): Node[] {
  const groups = api.state;
  const setGroups = (l: PriceGroup[], f?: string) => api.change(l, f);
  const nodes: Node[] = groups.map((g, gi) => {
    const setItems = (items: PriceGroup['items'], f?: string) =>
      api.change(
        groups.map((x, j) => (j === gi ? { ...x, items } : x)),
        f,
      );
    return el(
      'fieldset',
      { class: 'edit-group' },
      el('legend', { class: 'visually-hidden', text: `Група ${gi + 1}` }),
      el(
        'div',
        { class: 'edit-group__head' },
        textField({
          key: `groups.${gi}.title`,
          label: `Група ${gi + 1}`,
          value: g.title,
          max: LIMITS.groupTitle,
          required: true,
          className: 'edit-group__title',
          onInput: (v) => api.edit((s) => (s[gi]!.title = v)),
        }),
        categoryField(gi, g.category, (v) => api.edit((s) => (s[gi]!.category = v))),
        rowTools({ list: groups, set: setGroups }, gi, `група ${gi + 1}`, 'groups'),
      ),
      el(
        'ol',
        { class: 'edit-rows' },
        ...g.items.map((it, ii) =>
          el(
            'li',
            { class: 'edit-row edit-row--price' },
            textField({
              key: `groups.${gi}.items.${ii}.name`,
              label: 'Процедура',
              value: it.name,
              max: LIMITS.itemName,
              required: true,
              className: `edit-row__name${it.bold ? ' is-bold' : ''}`,
              onInput: (v) => api.edit((s) => (s[gi]!.items[ii]!.name = v)),
            }),
            textField({
              key: `groups.${gi}.items.${ii}.price`,
              label: 'Цена',
              value: it.price,
              max: LIMITS.price,
              required: true,
              placeholder: '249 €',
              className: 'edit-row__price',
              onInput: (v) => api.edit((s) => (s[gi]!.items[ii]!.price = v)),
            }),
            rowTools(
              { list: g.items, set: setItems },
              ii,
              `ред ${ii + 1} от група ${gi + 1}`,
              `groups.${gi}.items`,
            ),
            descriptionEditor(api, gi, ii, it, g.items, setItems),
          ),
        ),
      ),
      listError(`groups.${gi}.items`),
      addButton(
        'Добави ред',
        `groups.${gi}.items.add`,
        () =>
          setItems(
            [...g.items, { name: '', price: '' }],
            `groups.${gi}.items.${g.items.length}.name`,
          ),
        g.items.length >= LIMITS.priceItems,
      ),
    );
  });
  nodes.push(
    listError('list'),
    addButton(
      'Добави група',
      'groups.add',
      () =>
        setGroups(
          [...groups, { title: '', category: 'brows', items: [{ name: '', price: '' }] }],
          `groups.${groups.length}.title`,
        ),
      groups.length >= LIMITS.priceGroups,
    ),
  );
  if (!groups.length)
    nodes.unshift(
      el('p', { class: 'panel__empty', text: 'Няма цени – на сайта ценоразписът е скрит.' }),
    );
  return nodes;
}

/** "Процедури": per procedure of the price list, its bold flag and everything on its page. */
function renderProcedures(api: EditorApi<PriceGroup[]>): Node[] {
  const groups = api.state;
  if (!groups.some((g) => g.items.length))
    return [
      el('p', {
        class: 'panel__empty',
        text: 'Няма процедури. Добави ги в „Ценоразпис“ – тук се появяват веднага.',
      }),
    ];
  return groups.map((g, gi) => {
    const category = PRICE_CATEGORIES.find((c) => c.key === g.category)?.label ?? '';
    const titleId = `proc-group-${gi}`;
    return el(
      'section',
      { class: 'edit-group', 'aria-labelledby': titleId },
      el(
        'div',
        { class: 'edit-group__head edit-group__head--proc' },
        el('h3', {
          class: 'edit-group__name',
          id: titleId,
          text: g.title.trim() || `Група ${gi + 1}`,
        }),
        category ? el('span', { class: 'edit-group__tag', text: category }) : null,
      ),
      el(
        'ol',
        { class: 'edit-rows' },
        ...g.items.map((it, ii) =>
          el(
            'li',
            { class: 'edit-row edit-row--proc' },
            el(
              'div',
              { class: 'edit-row__proc-head' },
              el('h4', {
                class: `edit-row__proc-name${it.bold ? ' is-bold' : ''}`,
                text: it.name.trim() || `Ред ${ii + 1} (без име)`,
              }),
              it.price.trim()
                ? el('span', { class: 'edit-row__proc-price', text: it.price })
                : null,
            ),
            boldToggle(api, gi, ii, it),
            pageEditor(api, gi, ii, it),
          ),
        ),
      ),
    );
  });
}

// ------------------------------------------------------------------------------ "Коя съм аз"

const aboutSpec: EditorSpec<AboutContent> = {
  from: (c) => clone(c.about),
  saveLabel: 'Запази',
  savedText: 'Секцията „Коя съм аз“ е запазена.',
  validate: validateAbout,
  save: (sb, about) => sb.rpc('admin_save_about', { p_about: about }),
  render(api) {
    const a = api.state;
    const setPoints = (points: AboutContent['points'], f?: string) =>
      api.change({ ...a, points }, f);
    return [
      richField({
        key: 'quote',
        label: 'Цитат',
        value: a.quote,
        max: LIMITS.quote,
        multiline: true,
        rows: 2,
        hint: 'Показва се с курсив. Остави празно, ако не искаш цитат.',
        onInput: (v) => api.edit((s) => (s.quote = v)),
      }),
      richField({
        key: 'intro',
        label: 'Текст за мен',
        value: a.intro,
        max: LIMITS.intro,
        multiline: true,
        rows: 6,
        hint: 'По желание: опит, обучения, отличия. Празен ред започва нов абзац.',
        onInput: (v) => api.edit((s) => (s.intro = v)),
      }),
      el('h3', { class: 'panel__subtitle', text: 'Кратки точки' }),
      el(
        'ol',
        { class: 'edit-rows' },
        ...a.points.map((p, i) =>
          el(
            'li',
            { class: 'edit-row edit-row--point' },
            textField({
              key: `points.${i}.title`,
              label: `Точка ${i + 1}`,
              value: p.title,
              max: LIMITS.pointTitle,
              required: true,
              onInput: (v) => api.edit((s) => (s.points[i]!.title = v)),
            }),
            richField({
              key: `points.${i}.text`,
              label: 'Пояснение',
              value: p.text,
              max: LIMITS.pointText,
              onInput: (v) => api.edit((s) => (s.points[i]!.text = v)),
            }),
            rowTools({ list: a.points, set: setPoints }, i, `точка ${i + 1}`, 'points'),
          ),
        ),
      ),
      listError('list'),
      addButton(
        'Добави точка',
        'points.add',
        () => setPoints([...a.points, { title: '', text: '' }], `points.${a.points.length}.title`),
        a.points.length >= LIMITS.points,
      ),
    ];
  },
};

// ------------------------------------------------------------------------------ FAQ

const faqSpec: EditorSpec<FaqItem[]> = {
  from: (c) => clone(c.faq),
  saveLabel: 'Запази въпросите',
  savedText: 'Въпросите са запазени.',
  validate: validateFaq,
  save: (sb, items) => sb.rpc('admin_save_faq', { p_items: items }),
  render(api) {
    const items = api.state;
    const nodes: Node[] = [
      el(
        'ol',
        { class: 'edit-rows' },
        ...items.map((f, i) =>
          el(
            'li',
            { class: 'edit-row edit-row--faq' },
            el(
              'div',
              { class: 'edit-row__fields' },
              textField({
                key: `faq.${i}.question`,
                label: `Въпрос ${i + 1}`,
                value: f.question,
                max: LIMITS.question,
                required: true,
                onInput: (v) => api.edit((s) => (s[i]!.question = v)),
              }),
              richField({
                key: `faq.${i}.answer`,
                label: 'Отговор',
                value: f.answer,
                max: LIMITS.answer,
                multiline: true,
                rows: 4,
                required: true,
                onInput: (v) => api.edit((s) => (s[i]!.answer = v)),
              }),
            ),
            rowTools(api, i, `въпрос ${i + 1}`, 'faq'),
          ),
        ),
      ),
      listError('list'),
      addButton(
        'Добави въпрос',
        'faq.add',
        () => api.change([...items, { question: '', answer: '' }], `faq.${items.length}.question`),
        items.length >= LIMITS.faq,
      ),
    ];
    if (!items.length)
      nodes.unshift(
        el('p', { class: 'panel__empty', text: 'Няма въпроси – на сайта секцията е скрита.' }),
      );
    return nodes;
  },
};

// ------------------------------------------------------------------------------ mount

export function initContentEditors(
  supabase: SupabaseClient,
  content: SiteContent,
  root: Document = document,
): void {
  const specs = {
    hero: heroSpec,
    sections: sectionsSpec,
    reviews: reviewsSpec,
    prices: pricesSpec,
    about: aboutSpec,
    faq: faqSpec,
  } as const;
  const live = root.querySelector<HTMLElement>('[data-sort-announce]');
  if (live) announce = (text) => (live.textContent = text);
  const formOf = (kind: string) =>
    root.querySelector<HTMLFormElement>(`form[data-content-editor="${kind}"]`);
  for (const kind of Object.keys(specs) as Kind[]) {
    const spec = specs[kind] as EditorSpec<unknown>;
    const views: EditorView<unknown>[] = [
      { kind, tab: '', render: spec.render, saveLabel: spec.saveLabel, savedText: spec.savedText },
    ];
    if (kind === 'prices') {
      views[0]!.tab = 'Ценоразпис';
      views.push({
        kind: 'procedures',
        tab: 'Процедури',
        render: renderProcedures as EditorView<unknown>['render'],
        saveLabel: 'Запази процедурите',
        savedText: 'Процедурите са запазени. Сайтът вече показва новите снимки и текстове.',
      });
    }
    const pairs = views.map((v) => [v, formOf(v.kind)] as const).filter(([, f]) => f);
    if (pairs.length)
      mountEditor(
        pairs.map(([, f]) => f!),
        supabase,
        content,
        spec,
        pairs.map(([v]) => v),
        kind,
      );
  }
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedChanges()) e.preventDefault();
  });
}
