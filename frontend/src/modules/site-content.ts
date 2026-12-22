/**
 * Home page: loads the latest hero text, section order, photos, price list, "Коя съм аз" and
 * FAQ that the admin saved (plain fetch, no SDK) and replaces a region only when it differs from
 * what the build put in the HTML. If the request fails, the built content simply stays.
 *
 * It loads again when the visitor comes back to the page: the browser's back/forward cache shows
 * a page exactly as it was left, without running it again, so a change saved in the admin in the
 * meantime would not show (Delyan, 16 Dec).
 */
import { supabaseConfig } from '../lib/supabase.ts';
import { reloadOnReturn } from './reload-on-return.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { faqJsonLd, jsonLdScript, priceCatalogJsonLd } from '../lib/seo.ts';
import { fontAttributes, type HomeFonts } from '../lib/home-fonts.ts';
import { plainText } from '../lib/rich-text.ts';
import { renderReviewsSummary, validReviews } from '../lib/reviews.ts';
import {
  CONTENT_REGIONS,
  fetchSiteContent,
  isRegionEmpty,
  regionSignature,
  renderRegion,
  titleHtml,
  TITLED_SECTIONS,
  type SectionTitles,
  type FaqItem,
  type PhotoUrls,
  type SectionKey,
  type SiteContent,
} from '../lib/site-content.ts';

/** Fired on a region element after its content was replaced. */
export const CONTENT_CHANGE = 'content:change';

export async function initSiteContent(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  if (!config || !root.querySelector('[data-content]')) return;
  const load = async () => {
    let content: SiteContent;
    try {
      content = await fetchSiteContent(config, { fetchImpl });
    } catch {
      return; // keep what is shown
    }
    applySiteContent(root, content, {
      assetBase: import.meta.env.BASE_URL,
      supabaseUrl: config.url,
    });
  };
  await load();
  reloadOnReturn(() => void load(), root.defaultView ?? window);
}

/** Replaces the regions whose data changed; returns the regions that were updated. */
export function applySiteContent(root: Document, content: SiteContent, urls: PhotoUrls): string[] {
  const changed: string[] = [];
  if (applySectionOrder(root, content.sections)) changed.push('sections');
  if (applyTitles(root, content.titles)) changed.push('titles');
  if (applyFonts(root, content.fonts)) changed.push('fonts');
  for (const region of CONTENT_REGIONS) {
    const el = root.querySelector<HTMLElement>(`[data-content="${region}"]`);
    if (!el) continue;
    const sig = regionSignature(region, content);
    if (el.dataset.contentSig === sig) continue;
    el.innerHTML = renderRegion(region, content, urls);
    el.dataset.contentSig = sig;
    const section = root.querySelector<HTMLElement>(`[data-content-section="${region}"]`);
    if (section) section.hidden = isRegionEmpty(region, content, urls);
    if (region === 'faq') updateFaqSchema(root, content.faq);
    if (region === 'prices') updatePriceSchema(root, content.prices);
    if (region === 'reviews') {
      const summary = root.querySelector<HTMLElement>('.reviews__summary');
      if (summary) summary.innerHTML = renderReviewsSummary(validReviews(content.reviews));
    }
    el.dispatchEvent(new CustomEvent(CONTENT_CHANGE, { bubbles: true }));
    changed.push(region);
  }
  return changed;
}

/** The admin's fonts; the build already set them, so usually nothing changes. */
export function applyFonts(root: Document, fonts: HomeFonts): boolean {
  const main = root.querySelector<HTMLElement>('[data-home-fonts]');
  if (!main) return false;
  let changed = false;
  for (const [name, value] of Object.entries(fontAttributes(fonts))) {
    if (main.getAttribute(name) === value) continue;
    main.setAttribute(name, value);
    changed = true;
  }
  // The slogan is fitted to its width again (modules/fit-title.ts).
  if (changed) main.dispatchEvent(new CustomEvent(CONTENT_CHANGE, { bubbles: true }));
  return changed;
}

/** Section titles: the admin's own (data-title holds it) or the site's. */
export function applyTitles(root: Document, titles: SectionTitles): boolean {
  let changed = false;
  for (const key of TITLED_SECTIONS) {
    const h2 = root.querySelector<HTMLElement>(`[data-section-title="${key}"]`);
    if (!h2) continue;
    const own = titles[key]?.trim() ?? '';
    if ((h2.dataset.title ?? '') === own && h2.hasChildNodes()) continue;
    h2.innerHTML = titleHtml(key, titles);
    if (own) h2.dataset.title = own;
    else delete h2.dataset.title;
    changed = true;
  }
  return changed;
}

/**
 * Puts the home page sections in the admin's order, right after the hero. Returns false when
 * they already are (the build put them in that order), so nothing moves in the usual case.
 */
export function applySectionOrder(root: Document, order: SectionKey[]): boolean {
  const anchor = root.querySelector<HTMLElement>('[data-section-anchor]');
  if (!anchor) return false;
  const current = [...root.querySelectorAll<HTMLElement>('[data-section]')];
  const wanted = [
    ...order.flatMap((k) => current.filter((el) => el.dataset.section === k)),
    ...current.filter((el) => !(order as string[]).includes(el.dataset.section ?? '')),
  ];
  if (wanted.every((el, i) => el === current[i])) return false;
  anchor.after(...wanted);
  return true;
}

/** Keeps the price catalog in the structured data in step with the visible price list. */
function updatePriceSchema(root: Document, groups: SiteContent['prices']): void {
  const script = [
    ...root.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]'),
  ].find((s) => s.textContent?.includes('#catalog"'));
  if (!script) return;
  let id = '';
  try {
    id = (JSON.parse(script.textContent ?? '') as { '@id'?: string })['@id'] ?? '';
  } catch {
    return;
  }
  const m = id.match(/^(.*\/)([^/]+)#catalog$/);
  if (!m) return;
  const data = priceCatalogJsonLd(groups, m[1]!, m[2]!);
  if (data) script.textContent = jsonLdScript(data);
  else script.remove();
}

/** Keeps the FAQPage structured data in step with the visible questions. */
function updateFaqSchema(root: Document, items: FaqItem[]): void {
  const scripts = [
    ...root.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]'),
  ];
  let script = scripts.find((s) => s.textContent?.includes('"FAQPage"'));
  let pageUrl = `${root.location?.origin ?? ''}${import.meta.env.BASE_URL}`;
  if (script) {
    try {
      const id = (JSON.parse(script.textContent ?? '') as { '@id'?: string })['@id'];
      if (id) pageUrl = id.replace(/#faq$/, '');
    } catch {
      /* rebuilt below */
    }
  }
  const data = faqJsonLd(
    items.map((i) => ({ question: plainText(i.question), answer: plainText(i.answer) })),
    pageUrl,
  );
  if (!data) {
    script?.remove();
    return;
  }
  if (!script) {
    script = root.createElement('script');
    script.type = 'application/ld+json';
    root.head.append(script);
  }
  script.textContent = jsonLdScript(data);
}
