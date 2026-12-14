/**
 * The own page of a procedure (procedure.html?p=<slug>): its photos in a carousel at the top
 * (the main photo first), then its name and text (no price: it is on prices.html). Everything comes from the procedures the admin edits ("Процедури", separate from the price list); pure functions,
 * rendered in the browser by modules/procedure-page.ts.
 */
import {
  escapeHtml,
  paragraphs,
  PRICE_CATEGORIES,
  PRICES_PAGE,
  PROCEDURES_PAGE,
  procedurePhotos,
  procedureRefs,
  uploadUrl,
  type Procedure,
  type ProcedureBlock,
  type ProcedureRef,
} from './site-content.ts';

export function findProcedure(procedures: Procedure[], slug: string): ProcedureRef | null {
  return procedureRefs(procedures).find((r) => r.slug === slug) ?? null;
}

/** The text of the procedure's page. */
export function procedureText(ref: ProcedureRef): string {
  return ref.procedure.details?.trim() ?? '';
}

/** Up to ~155 characters of the text for the meta description, cut at a word. */
export function metaDescription(ref: ProcedureRef): string {
  const text = procedureText(ref).replace(/\s+/g, ' ').trim();
  const fallback = `${ref.procedure.name} при Мария Пеева – Mariya Peeva PMU Studio.`;
  if (!text) return fallback;
  if (text.length <= 155) return text;
  const cut = text.slice(0, 154);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : 154)}…`;
}

/**
 * The extra text blocks under the page text: a collapsible one is an open/close item that looks
 * like the FAQ (closed at first), an accented one sits on the plum booking background.
 */
export function renderProcedureBlocks(blocks: ProcedureBlock[] | undefined): string {
  if (!blocks?.length) return '';
  const items = blocks.map((b) => {
    const accent = b.accent ? ' procedure-block--accent' : '';
    if (b.collapse && b.title)
      return (
        `<details class="faq-item procedure-block procedure-block--collapse${accent}">` +
        `<summary>${escapeHtml(b.title)}</summary>` +
        `<div class="faq-item__answer">${paragraphs(b.text)}</div></details>`
      );
    return (
      `<div class="procedure-block${accent}">` +
      (b.title ? `<h2 class="procedure-block__title">${escapeHtml(b.title)}</h2>` : '') +
      `<div class="procedure-block__text">${paragraphs(b.text)}</div></div>`
    );
  });
  return `<div class="procedure__blocks">${items.join('')}</div>`;
}

const categoryLabel = (ref: ProcedureRef): string =>
  PRICE_CATEGORIES.find((c) => c.key === ref.procedure.category)?.label ?? '';

/**
 * Inside of <article data-procedure>: the photos (main photo first), breadcrumb, name (h1),
 * text and buttons. `base` is the site's base path (links), `supabaseUrl` the photos' host.
 */
export function renderProcedurePage(
  ref: ProcedureRef,
  { base, supabaseUrl }: { base: string; supabaseUrl: string | null },
): string {
  const item = ref.procedure;
  const name = escapeHtml(item.name);
  const cat = categoryLabel(ref);
  const text = procedureText(ref);
  // the main photo is the first slide of the carousel, then the other photos (without it again)
  const slides = [
    ...(item.cover ? [item.cover] : []),
    ...(item.photos ?? []).filter((p) => p !== item.cover),
  ];
  const photos =
    supabaseUrl && slides.length
      ? `<section class="procedure__gallery" aria-label="${escapeHtml(`Снимки: ${item.name}`)}">` +
        procedurePhotos(item.name, slides, supabaseUrl, 'procedure-photos', {
          coverFirst: !!item.cover,
          sizes: '(max-width: 639px) 85vw, 360px',
        }) +
        `</section>`
      : '';
  const catHref = `${base}${PROCEDURES_PAGE}#${item.category}`;
  return (
    // the photos come first, at the very top of the page (client, 10 Dec)
    photos +
    `<nav class="procedure__crumbs" aria-label="Път до страницата"><ol>` +
    `<li><a href="${escapeHtml(`${base}${PROCEDURES_PAGE}`)}">Процедури</a></li>` +
    (cat ? `<li><a href="${escapeHtml(catHref)}">${escapeHtml(cat)}</a></li>` : '') +
    `<li><span aria-current="page">${name}</span></li></ol></nav>` +
    `<div class="procedure__body">` +
    `<h1 class="section-title procedure__title">${name}</h1>` +
    (text ? `<div class="procedure__text">${paragraphs(text)}</div>` : '') +
    renderProcedureBlocks(item.blocks) +
    `<div class="procedure__actions">` +
    `<a class="btn btn--primary" href="${escapeHtml(`${base}#booking`)}">Запази час</a>` +
    `<a class="btn btn--outline" href="${escapeHtml(`${base}${PRICES_PAGE}#${item.category}`)}">Всички цени</a>` +
    `</div></div>`
  );
}

/** Shown when the address names no procedure (renamed, removed or mistyped). */
export function renderProcedureMissing(base: string): string {
  return (
    `<h1 class="section-title procedure__title">Процедурата не е намерена</h1>` +
    `<p class="procedure__missing">Може да е преименувана или вече да не се предлага.</p>` +
    `<div class="procedure__actions">` +
    `<a class="btn btn--primary" href="${escapeHtml(`${base}${PROCEDURES_PAGE}`)}">Всички процедури</a>` +
    `</div>`
  );
}
