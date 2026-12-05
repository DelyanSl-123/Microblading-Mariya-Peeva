/**
 * Admin editors for the price list, "Коя съм аз" and the FAQ. Each is edited in the page and
 * saved as a whole with one call (admin_save_prices / admin_save_about / admin_save_faq), so a
 * half-saved state can never reach the site. The database checks everything again.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  LIMITS,
  type AboutContent,
  type FaqItem,
  type PriceGroup,
  type SiteContent,
} from '../lib/site-content.ts';
import {
  contentErrorMessage,
  move,
  validateAbout,
  validateFaq,
  validatePrices,
  type ContentErrors,
} from '../lib/content-admin.ts';
import { el, iconButton, setStatusLine, showErrors, textField } from './admin-ui.ts';

type Kind = 'prices' | 'about' | 'faq';

interface EditorApi<S> {
  state: S;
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
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Editors with unsaved changes – the page warns before it is closed. */
const dirtyEditors = new Set<string>();
export const hasUnsavedChanges = () => dirtyEditors.size > 0;

function mountEditor<S>(
  kind: Kind,
  form: HTMLFormElement,
  supabase: SupabaseClient,
  content: SiteContent,
  spec: EditorSpec<S>,
): void {
  let saved = spec.from(content);
  let state = clone(saved);
  let busy = false;

  const body = el('div', { class: 'content-form__body' });
  const note = el('p', { class: 'save-bar__note', 'aria-live': 'polite' });
  const status = el('p', {
    class: 'form-status',
    role: 'status',
    'aria-live': 'polite',
    'data-form-status': true,
  });
  const submit = el('button', { class: 'btn btn--primary', type: 'submit', text: spec.saveLabel });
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

  const refreshDirty = () => {
    const dirty = JSON.stringify(state) !== JSON.stringify(saved);
    if (dirty) dirtyEditors.add(kind);
    else dirtyEditors.delete(kind);
    note.textContent = dirty ? 'Има незапазени промени.' : 'Всичко е запазено.';
    form.classList.toggle('is-dirty', dirty);
    reset.disabled = !dirty || busy;
  };

  const api: EditorApi<S> = {
    get state() {
      return state;
    },
    edit(mutate) {
      mutate(state);
      refreshDirty();
    },
    change(next, focusKey) {
      state = next;
      render();
      refreshDirty();
      if (focusKey) {
        const target =
          body.querySelector<HTMLElement>(
            `[data-focus="${CSS.escape(focusKey)}"]:not([disabled])`,
          ) ?? body.querySelector<HTMLElement>(`[data-field="${CSS.escape(focusKey)}"]`);
        target?.focus();
      }
    },
  };

  function render() {
    body.replaceChildren(...spec.render(api));
  }

  reset.addEventListener('click', () => {
    api.change(clone(saved));
    setStatusLine(status, 'Промените са отменени.', 'info');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    setStatusLine(status, '');
    if (!showErrors(form, spec.validate(state))) {
      setStatusLine(status, 'Поправи отбелязаните полета.', 'error');
      return;
    }
    busy = true;
    submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    const { error } = await spec.save(supabase, state);
    busy = false;
    submit.disabled = false;
    form.removeAttribute('aria-busy');
    if (error) {
      setStatusLine(status, contentErrorMessage(error as { message?: string }), 'error');
      refreshDirty();
      return;
    }
    saved = clone(state);
    refreshDirty();
    setStatusLine(status, spec.savedText, 'success');
  });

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

// ------------------------------------------------------------------------------ price list

const pricesSpec: EditorSpec<PriceGroup[]> = {
  from: (c) => clone(c.prices),
  saveLabel: 'Запази ценоразписа',
  savedText: 'Ценоразписът е запазен. Сайтът вече показва новите цени.',
  validate: validatePrices,
  save: (sb, groups) => sb.rpc('admin_save_prices', { p_groups: groups }),
  render(api) {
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
            [...groups, { title: '', items: [{ name: '', price: '' }] }],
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
  },
};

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
      textField({
        key: 'quote',
        label: 'Цитат',
        value: a.quote,
        max: LIMITS.quote,
        multiline: true,
        rows: 2,
        hint: 'Показва се с курсив. Остави празно, ако не искаш цитат.',
        onInput: (v) => api.edit((s) => (s.quote = v)),
      }),
      textField({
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
            textField({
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
              textField({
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
  const specs = { prices: pricesSpec, about: aboutSpec, faq: faqSpec } as const;
  for (const kind of Object.keys(specs) as Kind[]) {
    const form = root.querySelector<HTMLFormElement>(`form[data-content-editor="${kind}"]`);
    if (form) mountEditor(kind, form, supabase, content, specs[kind] as EditorSpec<unknown>);
  }
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedChanges()) e.preventDefault();
  });
}
