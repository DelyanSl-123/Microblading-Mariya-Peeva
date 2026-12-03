import { describe, expect, it } from 'vitest';
import {
  formatReviewDate,
  renderReviewsSection,
  safeProfileUrl,
  validReviews,
  type Review,
} from '../src/lib/reviews.ts';

const r = (o: Partial<Review> = {}): Review => ({
  author: 'Тест А.',
  rating: 5,
  date: '2026-11-05',
  text: 'Текст',
  ...o,
});
const profileUrl = 'https://www.google.com/maps/place/?q=place_id:TEST';

describe('review dates', () => {
  it('formats full and month-only dates in Bulgarian', () => {
    expect(formatReviewDate('2026-11-05')).toBe('ноември 2026');
    expect(formatReviewDate('2025-01')).toBe('януари 2025');
  });
  it('rejects anything else', () => {
    for (const d of ['', 'преди 2 седмици', '2026-13-01', '2026-00', '05.11.2026'])
      expect(formatReviewDate(d)).toBeNull();
  });
});

describe('review validation', () => {
  it('drops incomplete reviews and ratings outside 1–5', () => {
    const list = [
      r({ author: ' ' }),
      r({ text: '' }),
      r({ rating: 0 }),
      r({ rating: 6 }),
      r({ rating: 4.5 }),
      r({ rating: 1, author: 'Ок' }),
    ];
    expect(validReviews(list).map((x) => x.author)).toEqual(['Ок']);
  });
  it('sorts newest first', () => {
    const list = [r({ date: '2025-01-01', author: 'A' }), r({ date: '2026-02-01', author: 'B' })];
    expect(validReviews(list).map((x) => x.author)).toEqual(['B', 'A']);
  });
});

describe('Google profile link', () => {
  it('accepts https Google links only', () => {
    expect(safeProfileUrl(profileUrl)).toBe(profileUrl);
    expect(safeProfileUrl('https://maps.app.goo.gl/abc')).toBe('https://maps.app.goo.gl/abc');
    expect(safeProfileUrl('https://share.google/abc')).toBe('https://share.google/abc');
  });
  it('rejects other hosts, http and javascript: links', () => {
    for (const u of [
      '',
      'http://www.google.com/maps',
      'javascript:alert(1)',
      'https://google.com.evil.example/maps',
      'https://evil-google.com/',
    ])
      expect(safeProfileUrl(u)).toBeNull();
  });
});

describe('reviews section', () => {
  it('is left out when there are no valid reviews', () => {
    expect(renderReviewsSection({ profileUrl, reviews: [] })).toBe('');
    expect(renderReviewsSection({ profileUrl, reviews: [r({ rating: 0 })] })).toBe('');
  });

  it('shows the text verbatim but HTML-escaped, with paragraphs', () => {
    const html = renderReviewsSection({
      profileUrl,
      reviews: [r({ text: '<b>Супер</b> & "чудесно"\n\nВтори абзац', author: "O'Нея" })],
    });
    expect(html).toContain('&lt;b&gt;Супер&lt;/b&gt; &amp; &quot;чудесно&quot;');
    expect(html).toContain('<p>Втори абзац</p>');
    expect(html).toContain('O&#39;Нея');
    expect(html).not.toContain('<b>');
  });

  it('shows stars, average and count', () => {
    const html = renderReviewsSection({
      profileUrl,
      reviews: [r({ rating: 5 }), r({ rating: 4 })],
    });
    expect(html).toContain('aria-label="4 от 5 звезди"');
    expect(html).toContain('<strong>4,5</strong>');
    expect(html).toContain('2 мнения в Google');
  });

  it('links to Google only when the link is safe', () => {
    const ok = renderReviewsSection({ profileUrl, reviews: [r()] });
    expect(ok).toContain(`href="${profileUrl}"`);
    expect(ok).toContain('rel="noopener noreferrer"');
    const bad = renderReviewsSection({ profileUrl: 'javascript:alert(1)', reviews: [r()] });
    expect(bad).not.toContain('href=');
  });
});
