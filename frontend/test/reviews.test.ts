import { describe, expect, it } from 'vitest';
import {
  REVIEWS,
  relativeReviewDate,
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

describe('relative review dates', () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00`);
  it('counts days, weeks, months and years like Google', () => {
    const d = '2026-11-04';
    expect(relativeReviewDate(d, at('2026-11-04'))).toBe('днес');
    expect(relativeReviewDate(d, at('2026-11-05'))).toBe('вчера');
    expect(relativeReviewDate(d, at('2026-11-10'))).toBe('преди 6 дни');
    expect(relativeReviewDate(d, at('2026-11-11'))).toBe('преди седмица');
    expect(relativeReviewDate(d, at('2026-11-25'))).toBe('преди 3 седмици');
    expect(relativeReviewDate(d, at('2026-12-03'))).toBe('преди 4 седмици');
    expect(relativeReviewDate(d, at('2026-12-04'))).toBe('преди месец');
    expect(relativeReviewDate(d, at('2027-01-03'))).toBe('преди месец');
    expect(relativeReviewDate(d, at('2027-01-04'))).toBe('преди 2 месеца');
    expect(relativeReviewDate(d, at('2027-02-04'))).toBe('преди 3 месеца');
    expect(relativeReviewDate(d, at('2027-11-03'))).toBe('преди 11 месеца');
    expect(relativeReviewDate(d, at('2027-11-04'))).toBe('преди година');
    expect(relativeReviewDate(d, at('2028-11-04'))).toBe('преди 2 години');
  });
  it('handles month ends and future dates', () => {
    expect(relativeReviewDate('2026-01-31', at('2026-02-28'))).toBe('преди 4 седмици');
    expect(relativeReviewDate('2026-01-31', at('2026-03-31'))).toBe('преди 2 месеца');
    expect(relativeReviewDate('2026-12-10', at('2026-12-04'))).toBe('днес');
  });
  it('rejects invalid dates', () => {
    for (const d of ['', 'преди месец', '2026-13-01', '2026-02-30', '2026-11'])
      expect(relativeReviewDate(d, at('2026-12-04'))).toBeNull();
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
      r({ date: '2026-02-30' }),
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

  it('renders the real reviews as a carousel with relative dates', () => {
    const html = renderReviewsSection(REVIEWS, new Date('2026-12-04T12:00:00'));
    expect(REVIEWS.reviews).toHaveLength(10);
    expect((html.match(/class="review"/g) ?? []).length).toBe(10);
    expect(html).toContain('data-ba-carousel');
    expect(html).toContain('1 / 10');
    expect(html).toContain('>преди 2 дни</time>');
    expect(html).toContain('>преди 2 месеца</time>');
    expect(html).toContain('5,0');
  });

  it('shows stars, average and count', () => {
    const html = renderReviewsSection({
      profileUrl,
      reviews: [r({ rating: 5 }), r({ rating: 4 })],
    });
    expect(html).toContain('aria-label="4 от 5 звезди"');
    expect(html).toContain('>4,5</span>');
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
