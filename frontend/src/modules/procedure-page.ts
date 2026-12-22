/**
 * procedure/<slug>/ (built with the procedure already in it) and procedure.html?p=<slug> (a
 * procedure added after the last build): renders the procedure at once from the procedures the build put in
 * the page (#procedure-data), then loads the admin's latest ones and renders again if they changed
 * (also when the visitor comes back to the page, see reloadOnReturn).
 * Title, description and canonical address follow the procedure, for sharing and search.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import { reloadOnReturn } from './reload-on-return.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import {
  fetchSiteContent,
  parseSiteContent,
  procedureHref,
  type Procedure,
} from '../lib/site-content.ts';
import {
  findProcedure,
  metaDescription,
  procedureTitle,
  renderProcedureMissing,
  renderProcedurePage,
  slugFromLocation,
} from '../lib/procedure-page.ts';

const SITE = 'Mariya Peeva PMU Studio';

/** The built-in procedures of the page, or null. */
export function builtProcedures(root: Document): Procedure[] | null {
  const raw = root.getElementById('procedure-data')?.textContent;
  if (!raw) return null;
  try {
    const procedures: unknown = JSON.parse(raw);
    return parseSiteContent({ photos: [], faq: [], prices: [], procedures })?.procedures ?? null;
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
  procedures: Procedure[],
  slug: string,
  { base, supabaseUrl }: { base: string; supabaseUrl: string | null },
): boolean {
  const box = root.querySelector<HTMLElement>('[data-procedure]');
  if (!box) return false;
  const ref = slug ? findProcedure(procedures, slug) : null;
  const sig = JSON.stringify(ref ? { slug, procedure: ref.procedure } : null);
  if (box.dataset.sig === sig) return !!ref;
  box.dataset.sig = sig;
  box.innerHTML = ref
    ? renderProcedurePage(ref, { base, supabaseUrl })
    : renderProcedureMissing(base);
  box.closest('[aria-busy]')?.setAttribute('aria-busy', 'false');
  if (ref) {
    const title = procedureTitle(ref);
    const description = metaDescription(ref);
    root.title = title;
    setMeta(root, 'meta[name="description"]', description);
    setMeta(root, 'meta[property="og:title"]', title);
    setMeta(root, 'meta[property="og:description"]', description);
    const canonical = root.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      // always the procedure's own built page, also when shown via procedure.html?p=
      const href = canonical.href.replace(/procedure(?:\.html|\/).*$/, procedureHref(slug));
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
  return !!ref;
}

export async function initProcedurePage(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const slug = root.location ? slugFromLocation(root.location) : '';
  const urls = { base: import.meta.env.BASE_URL, supabaseUrl: config?.url ?? null };
  const built = builtProcedures(root);
  if (built) showProcedure(root, built, slug, urls);
  if (!config) {
    if (!built) showProcedure(root, [], slug, urls);
    return;
  }
  let shown = false;
  const load = async () => {
    try {
      const latest = await fetchSiteContent(config, { fetchImpl });
      showProcedure(root, latest.procedures, slug, urls);
      shown = true;
    } catch {
      if (!built && !shown) showProcedure(root, [], slug, urls);
    }
  };
  await load();
  // Back/forward cache or a tab shown again: the admin may have changed it meanwhile.
  reloadOnReturn(() => void load(), root.defaultView ?? window);
}
