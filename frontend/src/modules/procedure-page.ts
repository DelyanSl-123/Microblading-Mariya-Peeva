/**
 * procedure.html?p=<slug>: renders the procedure at once from the price list the build put in
 * the page (#price-data), then loads the admin's latest one and renders again if it changed.
 * Title, description and canonical address follow the procedure, for sharing and search.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import {
  fetchSiteContent,
  parseSiteContent,
  procedureHref,
  type PriceGroup,
} from '../lib/site-content.ts';
import {
  findProcedure,
  metaDescription,
  renderProcedureMissing,
  renderProcedurePage,
} from '../lib/procedure-page.ts';
import { initBaCarousel } from './ba-carousel.ts';

const SITE = 'Mariya Peeva PMU Studio';

/** The built-in price list of the page, or null. */
export function builtPrices(root: Document): PriceGroup[] | null {
  const raw = root.getElementById('price-data')?.textContent;
  if (!raw) return null;
  try {
    return parseSiteContent({ photos: [], faq: [], prices: JSON.parse(raw) })?.prices ?? null;
  } catch {
    return null;
  }
}

function setMeta(root: Document, selector: string, value: string): void {
  root
    .querySelector<HTMLMetaElement | HTMLLinkElement>(selector)
    ?.setAttribute(selector.startsWith('link') ? 'href' : 'content', value);
}

/** Renders the procedure named by ?p= (or "not found"); returns true when it was found. */
export function showProcedure(
  root: Document,
  groups: PriceGroup[],
  slug: string,
  { base, supabaseUrl }: { base: string; supabaseUrl: string | null },
): boolean {
  const box = root.querySelector<HTMLElement>('[data-procedure]');
  if (!box) return false;
  const ref = slug ? findProcedure(groups, slug) : null;
  const sig = JSON.stringify(ref ? { slug, item: ref.item, cat: ref.group.category } : null);
  if (box.dataset.sig === sig) return !!ref;
  box.dataset.sig = sig;
  box.innerHTML = ref
    ? renderProcedurePage(ref, { base, supabaseUrl })
    : renderProcedureMissing(base);
  box.closest('[aria-busy]')?.setAttribute('aria-busy', 'false');
  if (ref) {
    const title = `${ref.item.name} | ${SITE}`;
    const description = metaDescription(ref);
    root.title = title;
    setMeta(root, 'meta[name="description"]', description);
    setMeta(root, 'meta[property="og:title"]', title);
    setMeta(root, 'meta[property="og:description"]', description);
    const canonical = root.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      const href = canonical.href.replace(/procedure\.html.*$/, procedureHref(slug));
      canonical.href = href;
      setMeta(root, 'meta[property="og:url"]', href);
    }
  } else {
    root.title = `Процедурата не е намерена | ${SITE}`;
    let robots = root.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) {
      robots = root.createElement('meta');
      robots.name = 'robots';
      root.head.append(robots);
    }
    robots.content = 'noindex';
  }
  initBaCarousel(root);
  return !!ref;
}

export async function initProcedurePage(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const slug = new URLSearchParams(root.location?.search ?? '').get('p')?.trim() ?? '';
  const urls = { base: import.meta.env.BASE_URL, supabaseUrl: config?.url ?? null };
  const built = builtPrices(root);
  if (built) showProcedure(root, built, slug, urls);
  if (!config) {
    if (!built) showProcedure(root, [], slug, urls);
    return;
  }
  try {
    const latest = await fetchSiteContent(config, { fetchImpl });
    showProcedure(root, latest.prices, slug, urls);
  } catch {
    if (!built) showProcedure(root, [], slug, urls);
  }
}
