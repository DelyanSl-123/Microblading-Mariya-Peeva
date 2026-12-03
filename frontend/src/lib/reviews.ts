/*
 * Client reviews from Мария's Google Business Profile – the ONE place to edit them.
 * Copy each review VERBATIM from Google (name as shown there, stars, date, text). Never edit,
 * shorten or invent a review. index.html receives the section at build time (see reviewsHtml()
 * in vite.config.ts); with no reviews the section is left out of the page.
 */
export interface Review {
  /** Author name exactly as Google shows it (first name / initial is fine). */
  author: string;
  /** Star rating, 1–5. */
  rating: number;
  /** ISO date (YYYY-MM-DD) or YYYY-MM when Google only shows a relative date. */
  date: string;
  /** Review text, verbatim. Blank lines split it into paragraphs. */
  text: string;
}

export interface ReviewsConfig {
  /** Public Google Maps / Business Profile link where people read and leave reviews. */
  profileUrl: string;
  reviews: Review[];
}

export const REVIEWS: ReviewsConfig = {
  profileUrl: '',
  reviews: [],
};

const MONTHS = [
  'януари',
  'февруари',
  'март',
  'април',
  'май',
  'юни',
  'юли',
  'август',
  'септември',
  'октомври',
  'ноември',
  'декември',
];

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** "2026-11-05" → "ноември 2026"; anything else that is not YYYY-MM[-DD] → null. */
export function formatReviewDate(date: string): string | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date.trim());
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return `${MONTHS[month - 1]} ${m[1]}`;
}

/** Keeps only reviews that are complete and have a 1–5 rating, newest first. */
export function validReviews(list: Review[]): Review[] {
  return list
    .filter(
      (r) =>
        r.author.trim() !== '' &&
        r.text.trim() !== '' &&
        Number.isInteger(r.rating) &&
        r.rating >= 1 &&
        r.rating <= 5,
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Only https links on Google hosts are allowed for the "see on Google" button. */
export function safeProfileUrl(url: string): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase();
    const google =
      host === 'g.page' ||
      host === 'share.google' ||
      host === 'maps.app.goo.gl' ||
      host === 'goo.gl' ||
      /(^|\.)google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host);
    return u.protocol === 'https:' && google ? u.toString() : null;
  } catch {
    return null;
  }
}

function stars(rating: number): string {
  const full = '★'.repeat(rating);
  const empty = '★'.repeat(5 - rating);
  return (
    `<p class="review__stars" role="img" aria-label="${rating} от 5 звезди">` +
    `<span aria-hidden="true">${full}</span>` +
    (empty ? `<span class="review__stars-off" aria-hidden="true">${empty}</span>` : '') +
    `</p>`
  );
}

function paragraphs(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

/** The full "Какво казват хората" section, or '' when there is nothing real to show. */
export function renderReviewsSection(cfg: ReviewsConfig = REVIEWS): string {
  const list = validReviews(cfg.reviews);
  if (list.length === 0) return '';
  const url = safeProfileUrl(cfg.profileUrl);
  const avg = list.reduce((s, r) => s + r.rating, 0) / list.length;
  const avgText = avg.toFixed(1).replace('.', ',');
  const count = list.length === 1 ? '1 мнение' : `${list.length} мнения`;

  const cards = list
    .map((r) => {
      const when = formatReviewDate(r.date);
      return (
        `<li class="review"><figure>` +
        stars(r.rating) +
        `<blockquote class="review__text">${paragraphs(r.text)}</blockquote>` +
        `<figcaption class="review__meta"><span class="review__author">${esc(r.author.trim())}</span>` +
        (when ? `<time class="review__date" datetime="${esc(r.date.trim())}">${when}</time>` : '') +
        `</figcaption></figure></li>`
      );
    })
    .join('');

  const cta = url
    ? `<a class="btn btn--outline-ink reviews__cta" href="${esc(url)}" target="_blank" rel="noopener noreferrer">` +
      `Виж всички в Google <span class="visually-hidden">(отваря се в нов раздел)</span><span aria-hidden="true">↗</span></a>`
    : '';

  return (
    `<section class="section section--tint" id="reviews" aria-labelledby="reviews-title">` +
    `<div class="container">` +
    `<div class="reviews__head">` +
    `<div><p class="eyebrow">Мнения от Google</p>` +
    `<h2 class="section-title" id="reviews-title">Какво казват <em>хората</em></h2>` +
    `<p class="section-lead">Резултатите говорят, но най-силно говорят клиентите.</p></div>` +
    `<div class="reviews__summary"><p class="reviews__score"><strong>${avgText}</strong> ` +
    `<span aria-hidden="true">★</span><span class="visually-hidden">от 5</span></p>` +
    `<p class="reviews__count">${count} в Google</p>${cta}</div>` +
    `</div>` +
    `<ul class="reviews" role="list">${cards}</ul>` +
    `</div></section>`
  );
}
