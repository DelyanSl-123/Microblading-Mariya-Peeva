import { defineConfig, loadEnv, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { readSupabaseConfig } from './src/lib/supabase-config.ts';
import { fillContactMarkers } from './src/lib/contacts.ts';

/** Generates robots.txt and sitemap.xml with the configured public URL. */
function seoFiles(siteUrl: string): Plugin {
  const base = siteUrl.replace(/\/$/, '');
  return {
    name: 'seo-files',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`,
      });
      const urls = ['/', '/privacy.html', '/login.html', '/register.html'];
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source:
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          urls.map((u) => `  <url><loc>${base}${u}</loc></url>`).join('\n') +
          `\n</urlset>\n`,
      });
    },
  };
}

/** Puts the studio contacts from src/lib/contacts.ts into the HTML pages (dev and build). */
function contactHtml(): Plugin {
  return {
    name: 'contact-html',
    transformIndexHtml: { order: 'pre', handler: (html) => fillContactMarkers(html) },
  };
}

// PLACEHOLDER domain until the real one is known; override with VITE_SITE_URL at build time.
process.env.VITE_SITE_URL ||= 'https://example.com';

/** Preloads the above-the-fold Cyrillic fonts to avoid layout shift when they swap in. */
function preloadFonts(patterns: RegExp[], base: string): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        return Object.keys(ctx.bundle)
          .filter((f) => patterns.some((p) => p.test(f)))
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
  // Fail fast on a half-filled config or a secret (service_role) key before anything is bundled.
  readSupabaseConfig({
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY:
      env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });
  return {
    base,
    plugins: [
      contactHtml(),
      seoFiles(env.VITE_SITE_URL || 'https://example.com'),
      preloadFonts(
        [
          /bona-nova-cyrillic-400-normal-.*\.woff2$/,
          /bona-nova-cyrillic-400-italic-.*\.woff2$/,
          /ysabeau-office-cyrillic-400-normal-.*\.woff2$/,
        ],
        base,
      ),
    ],
    build: {
      target: 'es2022',
      cssCodeSplit: false,
      rollupOptions: {
        input: {
          main: resolve(import.meta.dirname, 'index.html'),
          privacy: resolve(import.meta.dirname, 'privacy.html'),
          notFound: resolve(import.meta.dirname, '404.html'),
          login: resolve(import.meta.dirname, 'login.html'),
          register: resolve(import.meta.dirname, 'register.html'),
          forgotPassword: resolve(import.meta.dirname, 'forgot-password.html'),
          resetPassword: resolve(import.meta.dirname, 'reset-password.html'),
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
