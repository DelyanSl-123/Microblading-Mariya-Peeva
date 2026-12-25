/**
 * /<slug>/ (built with the procedure already in it): loads the admin's latest content and renders
 * the body again only if it changed since the build (also when the visitor comes back to the page,
 * see reloadOnReturn). Its title, description, address and H1 stay as built, so search engines
 * always see one version; a change there comes with the next build, minutes later.
 *
 * procedure.html?p=<slug>: goes on to the procedure's page; only a procedure added after the last
 * build, which has no page yet, is rendered here.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import { readPhotoFiles } from './photo-files.ts';
import { reloadOnReturn } from './reload-on-return.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import {
  fetchSiteContent,
  parseSiteContent,
  pricedProcedures,
  type PhotoFiles,
  type Procedure,
} from '../lib/site-content.ts';
import {
  findProcedure,
  metaDescription,
  procedureSig,
  procedureTarget,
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
  root.querySelector<HTMLMetaElement>(selector)?.setAttribute('content', value);
}

interface PageUrls {
  base: string;
  supabaseUrl: string | null;
  files?: PhotoFiles;
}

/**
 * Renders the procedure (or "not found"); returns true when it was found. On a built page
 * (data-slug) the head and the H1 are left alone.
 */
export function showProcedure(
  root: Document,
  procedures: Procedure[],
  slug: string,
  urls: PageUrls,
): boolean {
  const box = root.querySelector<HTMLElement>('[data-procedure]');
  if (!box) return false;
  const ref = slug ? findProcedure(procedures, slug) : null;
  const sig = ref ? procedureSig(ref) : 'null';
  if (box.dataset.sig === sig) return !!ref;
  box.dataset.sig = sig;
  const built = box.dataset.slug !== undefined;
  const heading = built ? box.querySelector('h1')?.textContent : null;
  box.innerHTML = ref ? renderProcedurePage(ref, urls) : renderProcedureMissing(urls.base);
  box.closest('[aria-busy]')?.setAttribute('aria-busy', 'false');
  if (ref) {
    if (built) {
      if (heading) box.querySelector('h1')!.textContent = heading;
      return true;
    }
    const title = procedureTitle(ref);
    const description = metaDescription(ref);
    root.title = title;
    setMeta(root, 'meta[name="description"]', description);
    setMeta(root, 'meta[property="og:title"]', title);
    setMeta(root, 'meta[property="og:description"]', description);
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

/**
 * Where procedure.html?p=<slug> goes on to: the page the build made for the procedure (or for the
 * one it is a section of), or null while there is none.
 */
export function builtTarget(built: Procedure[], latest: Procedure[], slug: string): string | null {
  const target = procedureTarget(built, slug) ?? procedureTarget(latest, slug);
  const page = target?.replace(/\/.*$/, '');
  return page && procedureTarget(built, page) === `${page}/` ? target : null;
}

export async function initProcedurePage(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  redirect: (url: string) => void = (url) => window.location.replace(url),
): Promise<void> {
  const box = root.querySelector<HTMLElement>('[data-procedure]');
  const isBuilt = box?.dataset.slug !== undefined;
  const slug = box?.dataset.slug ?? (root.location ? slugFromLocation(root.location) : '');
  const base = import.meta.env.BASE_URL;
  const urls: PageUrls = { base, supabaseUrl: config?.url ?? null, files: readPhotoFiles(root) };
  const built = builtProcedures(root);
  // only procedure.html?p= goes on; the dev server shows every /<slug>/ with this same page
  const goOn = (latest: Procedure[]): boolean => {
    if (isBuilt || !new URLSearchParams(root.location?.search ?? '').get('p')) return false;
    const target = builtTarget(built ?? [], latest, slug);
    if (target) redirect(`${base}${target}`);
    return !!target;
  };
  if (goOn([])) return;
  if (built && !isBuilt && findProcedure(built, slug)) showProcedure(root, built, slug, urls);
  if (!config) {
    if (!isBuilt) showProcedure(root, built ?? [], slug, urls);
    return;
  }
  let shown = false;
  const load = async () => {
    try {
      const latest = pricedProcedures(await fetchSiteContent(config, { fetchImpl }));
      if (goOn(latest)) return;
      showProcedure(root, latest, slug, urls);
      shown = true;
    } catch {
      if (!isBuilt && !shown) showProcedure(root, built ?? [], slug, urls);
    }
  };
  await load();
  // Back/forward cache or a tab shown again: the admin may have changed it meanwhile.
  reloadOnReturn(() => void load(), root.defaultView ?? window);
}
