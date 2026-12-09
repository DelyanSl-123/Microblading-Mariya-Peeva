/**
 * The own page of a procedure (procedure.html?p=<slug>): its name, main photo, text, price and
 * its photos in a carousel. Everything comes from the price list the admin edits; pure functions,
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
  type PriceGroup,
  type ProcedureRef,
} from './site-content.ts';

export function findProcedure(groups: PriceGroup[], slug: string): ProcedureRef | null {
  return procedureRefs(groups).find((r) => r.slug === slug) ?? null;
}

/** The page text, or the short price-page text while the admin has written none. */
export function procedureText(ref: ProcedureRef): string {
  return ref.item.details?.trim() || ref.item.description?.trim() || '';
}

/** Up to ~155 characters of the text for the meta description, cut at a word. */
export function metaDescription(ref: ProcedureRef): string {
  const text = procedureText(ref).replace(/\s+/g, ' ').trim();
  const fallback = `${ref.item.name} при Мария Пеева – Mariya Peeva PMU Studio. Цена: ${ref.item.price}.`;
  if (!text) return fallback;
  if (text.length <= 155) return text;
  const cut = text.slice(0, 154);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : 154)}…`;
}

const categoryLabel = (ref: ProcedureRef): string =>
  PRICE_CATEGORIES.find((c) => c.key === ref.group.category)?.label ?? '';

/**
 * Inside of <article data-procedure>: breadcrumb, name (h1), main photo, price, text, buttons
 * and the photos. `base` is the site's base path (links), `supabaseUrl` the photos' host.
 */
export function renderProcedurePage(
  ref: ProcedureRef,
  { base, supabaseUrl }: { base: string; supabaseUrl: string | null },
): string {
  const { item, group } = ref;
  const name = escapeHtml(item.name);
  const cat = categoryLabel(ref);
  const text = procedureText(ref);
  const cover =
    supabaseUrl && item.cover
      ? (() => {
          const s800 = uploadUrl(supabaseUrl, item.cover, 800);
          const s1600 = uploadUrl(supabaseUrl, item.cover, 1600);
          return (
            `<figure class="procedure__cover">` +
            `<img src="${escapeHtml(s800)}" srcset="${escapeHtml(s800)} 800w, ${escapeHtml(s1600)} 1600w" ` +
            `sizes="(max-width: 899px) 92vw, 520px" width="800" height="1000" fetchpriority="high" ` +
            `decoding="async" alt="${escapeHtml(`${item.name} – главна снимка`)}" /></figure>`
          );
        })()
      : '';
  const photos =
    supabaseUrl && item.photos?.length
      ? `<section class="procedure__gallery" aria-labelledby="procedure-photos-title">` +
        `<h2 class="procedure__subtitle" id="procedure-photos-title">Снимки</h2>` +
        procedurePhotos(item.name, item.photos, supabaseUrl, 'procedure-photos') +
        `</section>`
      : '';
  const catHref = `${base}${PROCEDURES_PAGE}#${group.category}`;
  return (
    `<nav class="procedure__crumbs" aria-label="Път до страницата"><ol>` +
    `<li><a href="${escapeHtml(`${base}${PROCEDURES_PAGE}`)}">Процедури</a></li>` +
    (cat ? `<li><a href="${escapeHtml(catHref)}">${escapeHtml(cat)}</a></li>` : '') +
    `<li><span aria-current="page">${name}</span></li></ol></nav>` +
    `<div class="procedure__main${cover ? '' : ' procedure__main--no-cover'}">` +
    cover +
    `<div class="procedure__body">` +
    `<h1 class="section-title procedure__title">${name}</h1>` +
    `<p class="procedure__price"><span class="visually-hidden">Цена: </span>${escapeHtml(item.price)}</p>` +
    (text ? `<div class="procedure__text">${paragraphs(text)}</div>` : '') +
    `<div class="procedure__actions">` +
    `<a class="btn btn--primary" href="${escapeHtml(`${base}#booking`)}">Запази час</a>` +
    `<a class="btn btn--outline" href="${escapeHtml(`${base}${PRICES_PAGE}#${group.category}`)}">Всички цени</a>` +
    `</div></div></div>` +
    photos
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
