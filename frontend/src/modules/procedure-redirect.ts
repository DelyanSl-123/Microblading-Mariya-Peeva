/**
 * "Not found" page: a procedure the admin added after the last build has no page at /<slug>/ yet
 * (the next build, minutes later, writes it). When the admin's latest content has a procedure
 * with that address, the visitor goes on to procedure.html?p=<slug>, which shows it; any other
 * address stays "not found".
 */
import { findProcedure, slugFromLocation } from '../lib/procedure-page.ts';
import { fetchSiteContent, PROCEDURE_PAGE } from '../lib/site-content.ts';
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import { supabaseConfig } from '../lib/supabase.ts';

export async function redirectMissingProcedure(
  loc: { pathname: string } = window.location,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  redirect: (url: string) => void = (url) => window.location.replace(url),
): Promise<void> {
  const slug = slugFromLocation({ pathname: loc.pathname, search: '' });
  if (!slug || !config) return;
  try {
    const { procedures } = await fetchSiteContent(config, { fetchImpl });
    const ref = findProcedure(procedures, slug);
    if (ref) redirect(`${import.meta.env.BASE_URL}${PROCEDURE_PAGE}?p=${ref.slug}`);
  } catch {
    /* the "not found" text stays */
  }
}
