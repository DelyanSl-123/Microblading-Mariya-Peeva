import { defineConfig, loadEnv, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { readSupabaseConfig } from './src/lib/supabase-config.ts';
import {
  breadcrumbJsonLd,
  extractFaq,
  faqJsonLd,
  INDEXABLE_PAGES,
  isValidVerificationToken,
  jsonLdScript,
  llmsTxt,
  priceCatalogJsonLd,
  robotsTxt,
  sitemapXml,
} from './src/lib/seo.ts';
import { CONTACTS, fillContactMarkers, mapLinks, studioAddress } from './src/lib/contacts.ts';
import { CAREER_START } from './src/lib/studio-time.ts';
import { REVIEWS, safeProfileUrl } from './src/lib/reviews.ts';
import {
  DEFAULT_CONTENT,
  fetchSiteContent,
  fillContentMarkers,
  procedureHref,
  procedureRefs,
  type SiteContent,
} from './src/lib/site-content.ts';
import type { HomeFont } from './src/lib/home-fonts.ts';
import type { SupabaseConfig } from './src/lib/supabase-config.ts';
import { metaDescription, staticProcedureHtml } from './src/lib/procedure-page.ts';

/**
 * Loads what the admin saved in Supabase once per build (shared by the plugins below). When the
 * database cannot be reached (CI with a fake project, no Supabase yet) the built-in defaults are
 * used; the browser then loads the latest content itself (modules/site-content.ts).
 */
function contentLoader(config: SupabaseConfig | null): () => Promise<SiteContent> {
  let content: Promise<SiteContent> | undefined;
  return () =>
    (content ??= (async () => {
      if (!config) return DEFAULT_CONTENT;
      try {
        return await fetchSiteContent(config, { signal: AbortSignal.timeout(8000) });
      } catch (err) {
        console.warn(`[site-content] using the built-in content: ${(err as Error).message}`);
        return DEFAULT_CONTENT;
      }
    })());
}

/**
 * Generates robots.txt, sitemap.xml (indexable pages only) and llms.txt (a plain summary for AI
 * assistants: facts, prices and FAQ from the saved content) with the configured public URL.
 */
function seoFiles(siteUrl: string, load: () => Promise<SiteContent>): Plugin {
  return {
    name: 'seo-files',
    async generateBundle() {
      const lastmod = new Date().toISOString().slice(0, 10);
      const content = await load();
      this.emitFile({
        type: 'asset',
        fileName: 'llms.txt',
        source: llmsTxt(siteUrl, {
          phoneDisplay: CONTACTS.phoneDisplay,
          address: [CONTACTS.studio.name, studioAddress()].filter(Boolean).join(', '),
          mapUrl: mapLinks().link,
          instagram: CONTACTS.instagram,
          prices: content.prices,
          faq: content.faq,
          procedures: procedureRefs(content.procedures).map((r) => ({
            name: r.procedure.name,
            path: procedureHref(r.slug),
            summary: metaDescription(r),
          })),
          highlights: [
            'Отличие: 1-во място, Hairstroke Bulgaria 2026',
            `Практикува от ${CAREER_START.slice(0, 4)} г.`,
          ],
        }),
      });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(siteUrl) });
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: sitemapXml(
          siteUrl,
          lastmod,
          INDEXABLE_PAGES,
          procedureRefs(content.procedures).map((r) => `/${procedureHref(r.slug)}`),
        ),
      });
    },
  };
}

/**
 * Writes every procedure as its own page, procedure/<slug>/index.html, from the built
 * procedure.html with the procedure already in the HTML (see staticProcedureHtml), so search
 * engines and AI assistants read its name, text and structured data without JavaScript.
 * The dev server answers those addresses with procedure.html?p=<slug>.
 */
function procedurePages(
  siteUrl: string,
  base: string,
  config: SupabaseConfig | null,
  load: () => Promise<SiteContent>,
): Plugin {
  return {
    name: 'procedure-pages',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const m = /^(.*?\/)procedure\/([a-z0-9-]+)\/?(?:\?.*)?$/.exec(req.url ?? '');
        if (m) req.url = `${m[1]}procedure.html?p=${m[2]}`;
        next();
      });
    },
    async generateBundle(_options, bundle) {
      const page = bundle['procedure.html'];
      if (!page || page.type !== 'asset') return;
      const template = String(page.source);
      for (const ref of procedureRefs((await load()).procedures)) {
        this.emitFile({
          type: 'asset',
          fileName: `procedure/${ref.slug}/index.html`,
          source: staticProcedureHtml(template, ref, {
            siteUrl,
            base,
            supabaseUrl: config?.url ?? null,
          }),
        });
      }
    },
  };
}

/**
 * Home page structured data built from the visible markup: the FAQPage schema is read from the
 * FAQ accordion, so questions in search results can never drift from the page.
 * Also adds the Google Search Console tag when VITE_GOOGLE_SITE_VERIFICATION is set (free).
 */
/** Inner pages that get a "Начало › <page>" breadcrumb in their structured data. */
const BREADCRUMBS: Record<string, string> = {
  '/services.html': 'Процедури',
  '/prices.html': 'Цени',
  '/procedures.html': 'Информация за процедурите',
};

function seoHead(siteUrl: string, verification: string, load: () => Promise<SiteContent>): Plugin {
  const pageUrl = `${siteUrl.replace(/\/$/, '')}/`;
  return {
    name: 'seo-head',
    transformIndexHtml: {
      order: 'post',
      async handler(html, ctx) {
        const tags: {
          tag: string;
          attrs?: Record<string, string>;
          children?: string;
          injectTo: 'head';
        }[] = [];
        if (ctx.path === '/index.html') {
          const faq = faqJsonLd(extractFaq(html), pageUrl);
          if (faq) {
            tags.push({
              tag: 'script',
              attrs: { type: 'application/ld+json' },
              children: jsonLdScript(faq),
              injectTo: 'head',
            });
          }
        }
        const ld = (data: unknown) =>
          tags.push({
            tag: 'script',
            attrs: { type: 'application/ld+json' },
            children: jsonLdScript(data),
            injectTo: 'head',
          });
        // The price list as Offers with prices, so search and AI answers can quote them.
        if (ctx.path === '/prices.html' || ctx.path === '/index.html') {
          const catalog = priceCatalogJsonLd((await load()).prices, siteUrl);
          if (catalog) ld(catalog);
        }
        const crumb = BREADCRUMBS[ctx.path];
        if (crumb) ld(breadcrumbJsonLd(siteUrl, ctx.path.slice(1), crumb));
        if (verification) {
          if (!isValidVerificationToken(verification)) {
            throw new Error(
              'VITE_GOOGLE_SITE_VERIFICATION must be the bare token from Search Console.',
            );
          }
          tags.push({
            tag: 'meta',
            attrs: { name: 'google-site-verification', content: verification },
            injectTo: 'head',
          });
        }
        return tags;
      },
    },
  };
}

/** Puts the studio contacts from src/lib/contacts.ts into the HTML pages (dev and build). */
/** Link of the "Виж всички в Google" button (the reviews themselves come from site content). */
function reviewsHtml(): Plugin {
  const url = safeProfileUrl(REVIEWS.profileUrl);
  if (!url) throw new Error('REVIEWS.profileUrl must be an https Google link.');
  return {
    name: 'reviews-html',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replaceAll('__REVIEWS_PROFILE_URL__', url.replace(/&/g, '&amp;')),
    },
  };
}

/**
 * Fills the hero, section order and titles, reviews, photos, price list, "Коя съм аз" and FAQ
 * from Supabase (what the admin saved), so
 * search engines and the first paint see the real content (see contentLoader for the fallback).
 */
function siteContentHtml(config: SupabaseConfig | null, load: () => Promise<SiteContent>): Plugin {
  return {
    name: 'site-content-html',
    transformIndexHtml: {
      order: 'pre',
      handler: async (html) =>
        html.includes('<!-- content:')
          ? fillContentMarkers(html, await load(), {
              assetBase: '/',
              supabaseUrl: config?.url ?? null,
            })
          : html,
    },
  };
}

function contactHtml(): Plugin {
  return {
    name: 'contact-html',
    transformIndexHtml: { order: 'pre', handler: (html) => fillContactMarkers(html) },
  };
}

// PLACEHOLDER domain until the real one is known; override with VITE_SITE_URL at build time.
process.env.VITE_SITE_URL ||= 'https://example.com';

/** Cyrillic file of each extra font (src/fonts.ts); the site's own fonts are always preloaded. */
const SLOGAN_FONT_FILES: Partial<Record<HomeFont, RegExp>> = {
  playfair: /playfair-display-cyrillic-wght-normal-.*\.woff2$/,
  lora: /lora-cyrillic-wght-normal-.*\.woff2$/,
  philosopher: /philosopher-cyrillic-400-normal-.*\.woff2$/,
  montserrat: /montserrat-cyrillic-wght-normal-.*\.woff2$/,
  raleway: /raleway-cyrillic-wght-normal-.*\.woff2$/,
  marck: /marck-script-cyrillic-400-normal-.*\.woff2$/,
};

/** Preloads the above-the-fold Cyrillic fonts to avoid layout shift when they swap in. */
function preloadFonts(patterns: RegExp[], base: string, load: () => Promise<SiteContent>): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      async handler(_html, ctx) {
        if (!ctx.bundle) return [];
        // The home page also needs the slogan's font, if the admin chose another one.
        const slogan =
          ctx.path === '/index.html' ? SLOGAN_FONT_FILES[(await load()).fonts.slogan.font] : null;
        const wanted = slogan ? [...patterns, slogan] : patterns;
        return Object.keys(ctx.bundle)
          .filter((f) => wanted.some((p) => p.test(f)))
          .map((f) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: `${base}${f}`,
              crossorigin: '',
            },
            injectTo: 'head' as const,
          }));
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // Sub-path the site is served from, e.g. '/Microblading-Mariya-Peeva/' on GitHub Pages.
  const base = env.VITE_BASE || process.env.VITE_BASE || '/';
  const siteUrl = env.VITE_SITE_URL || process.env.VITE_SITE_URL || 'https://example.com';
  // Fail fast on a half-filled config or a secret (service_role) key before anything is bundled.
  const supabase = readSupabaseConfig({
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY:
      env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });
  const loadContent = contentLoader(supabase);
  return {
    base,
    plugins: [
      contactHtml(),
      reviewsHtml(),
      siteContentHtml(supabase, loadContent),
      seoFiles(siteUrl, loadContent),
      procedurePages(siteUrl, base, supabase, loadContent),
      seoHead(
        siteUrl,
        env.VITE_GOOGLE_SITE_VERIFICATION ?? process.env.VITE_GOOGLE_SITE_VERIFICATION ?? '',
        loadContent,
      ),
      preloadFonts(
        [
          /bona-nova-cyrillic-400-normal-.*\.woff2$/,
          /bona-nova-cyrillic-400-italic-.*\.woff2$/,
          /ysabeau-office-cyrillic-400-normal-.*\.woff2$/,
        ],
        base,
        loadContent,
      ),
    ],
    build: {
      target: 'es2022',
      cssCodeSplit: false,
      rollupOptions: {
        input: {
          main: resolve(import.meta.dirname, 'index.html'),
          services: resolve(import.meta.dirname, 'services.html'),
          prices: resolve(import.meta.dirname, 'prices.html'),
          procedure: resolve(import.meta.dirname, 'procedure.html'),
          privacy: resolve(import.meta.dirname, 'privacy.html'),
          terms: resolve(import.meta.dirname, 'terms.html'),
          cookies: resolve(import.meta.dirname, 'cookies.html'),
          procedures: resolve(import.meta.dirname, 'procedures.html'),
          notFound: resolve(import.meta.dirname, '404.html'),
          login: resolve(import.meta.dirname, 'login.html'),
          account: resolve(import.meta.dirname, 'account.html'),
        },
      },
    },
    server: {
      port: 5173,
      proxy: { '/api': 'http://localhost:3000' },
    },
    preview: {
      proxy: { '/api': 'http://localhost:3000' },
    },
    test: {
      environment: 'jsdom',
      include: ['test/**/*.test.ts'],
    },
  };
});
