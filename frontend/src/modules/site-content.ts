/**
 * Home page: loads the latest photos, price list, "Коя съм аз" and FAQ that the admin saved
 * (plain fetch, no SDK) and replaces a region only when it differs from what the build put in
 * the HTML. If the request fails, the built content simply stays.
 */
import { supabaseConfig } from '../lib/supabase.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { faqJsonLd, jsonLdScript } from '../lib/seo.ts';
import {
  CONTENT_REGIONS,
  fetchSiteContent,
  isRegionEmpty,
  regionSignature,
  renderRegion,
  type FaqItem,
  type PhotoUrls,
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
  let content: SiteContent;
  try {
    content = await fetchSiteContent(config, { fetchImpl });
  } catch {
    return; // keep what the build rendered
  }
  applySiteContent(root, content, { assetBase: import.meta.env.BASE_URL, supabaseUrl: config.url });
}

/** Replaces the regions whose data changed; returns the regions that were updated. */
export function applySiteContent(root: Document, content: SiteContent, urls: PhotoUrls): string[] {
  const changed: string[] = [];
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
    el.dispatchEvent(new CustomEvent(CONTENT_CHANGE, { bubbles: true }));
    changed.push(region);
  }
  return changed;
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
  const data = faqJsonLd(items, pageUrl);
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
