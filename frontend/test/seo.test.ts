import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  extractFaq,
  faqJsonLd,
  htmlToText,
  isValidVerificationToken,
  jsonLdScript,
  robotsTxt,
  sitemapXml,
} from '../src/lib/seo';
import { DEFAULT_CONTENT, fillContentMarkers } from '../src/lib/site-content';

describe('htmlToText', () => {
  it('strips tags, decodes entities and collapses whitespace', () => {
    expect(htmlToText('<p>\n  Да &amp; не <em>сега</em> .\n</p>')).toBe('Да & не сега.');
  });
  it('returns an empty string for markup without text', () => {
    expect(htmlToText('<div> <br /> </div>')).toBe('');
  });
});

describe('extractFaq', () => {
  it('reads question and answer from each FAQ accordion item', () => {
    const html = `
      <details class="faq-item" name="faq" open>
        <summary>Боли ли?</summary>
        <div class="faq-item__answer"><p>Почти не.</p></div>
      </details>
      <details class="faq-item"><summary>Колко трае?</summary><p>12–24 месеца.</p></details>`;
    expect(extractFaq(html)).toEqual([
      { question: 'Боли ли?', answer: 'Почти не.' },
      { question: 'Колко трае?', answer: '12–24 месеца.' },
    ]);
  });
  it('ignores other <details> and items without an answer', () => {
    const html = `<details class="other"><summary>X</summary><p>Y</p></details>
      <details class="faq-item"><summary>Празен</summary></details>`;
    expect(extractFaq(html)).toEqual([]);
  });
  it('finds every question of the real home page (built with the default content)', () => {
    const html = fillContentMarkers(
      readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8'),
      DEFAULT_CONTENT,
      { assetBase: '/', supabaseUrl: null },
    );
    const faq = extractFaq(html);
    const visible = html.match(/class="faq-item"/g)?.length ?? 0;
    expect(visible).toBeGreaterThan(0);
    expect(faq).toHaveLength(visible);
    for (const f of faq) {
      expect(f.question).toMatch(/\?$/);
      expect(f.answer.length).toBeGreaterThan(20);
      expect(f.answer).not.toMatch(/[<>]/);
    }
  });
});

describe('faqJsonLd', () => {
  it('returns null without questions', () => {
    expect(faqJsonLd([], 'https://x.bg/')).toBeNull();
  });
  it('builds a FAQPage with Question/Answer pairs', () => {
    const ld = faqJsonLd([{ question: 'В?', answer: 'О.' }], 'https://x.bg/');
    expect(ld).toMatchObject({
      '@type': 'FAQPage',
      '@id': 'https://x.bg/#faq',
      mainEntity: [{ '@type': 'Question', name: 'В?', acceptedAnswer: { text: 'О.' } }],
    });
  });
});

describe('jsonLdScript', () => {
  it('cannot be closed early by text in the data', () => {
    const out = jsonLdScript({ text: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('</script>');
    expect(JSON.parse(out).text).toBe('</script><script>alert(1)</script>');
  });
});

describe('sitemap and robots', () => {
  it('lists only indexable pages with lastmod, without a double slash', () => {
    const xml = sitemapXml('https://x.github.io/Repo/', '2026-11-30');
    expect(xml).toContain('<loc>https://x.github.io/Repo/</loc>');
    for (const page of ['privacy', 'terms', 'cookies', 'procedures']) {
      expect(xml).toContain(`<loc>https://x.github.io/Repo/${page}.html</loc>`);
    }
    expect(xml).toContain('<lastmod>2026-11-30</lastmod>');
    expect(xml).not.toMatch(/login|register|account|gallery|Repo\/\//);
  });
  it('points robots.txt at the sitemap and keeps the API out', () => {
    const txt = robotsTxt('https://studio.bg');
    expect(txt).toContain('Sitemap: https://studio.bg/sitemap.xml');
    expect(txt).toContain('Disallow: /api/');
  });
});

describe('isValidVerificationToken', () => {
  it.each(['abcDEF123_-xyz0987654321', 'a'.repeat(43)])('accepts %s', (t) =>
    expect(isValidVerificationToken(t)).toBe(true),
  );
  it.each(['', 'short', '<meta name="x">', 'abc def ghi jkl', 'a'.repeat(101)])('rejects %j', (t) =>
    expect(isValidVerificationToken(t)).toBe(false),
  );
});
