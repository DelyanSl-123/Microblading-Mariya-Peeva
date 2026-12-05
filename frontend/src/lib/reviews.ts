/*
 * Client reviews from Мария's Google Business Profile. Since 2026-12-05 the admin edits them
 * (admin page "Отзиви", table site_reviews); the list below is the built-in fallback and the
 * database seed. Copy each review VERBATIM from Google (name as shown there, stars, text).
 * Never edit, shorten or invent a review. With no reviews the section is hidden.
 *
 * Google only shows a relative time ("преди месец"), so `date` is the approximate publish date
 * worked out from it on the day the review was copied. The page turns it back into a relative
 * label in the browser (modules/review-dates.ts), so it keeps counting up by itself:
 * "преди месец" → "преди 2 месеца" → "преди 3 месеца" …
 */
import { parseReviewDate, relativeReviewDate } from './review-date.ts';

export { relativeReviewDate };

export interface Review {
  /** Author name exactly as Google shows it. */
  author: string;
  /** Star rating, 1–5. */
  rating: number;
  /** Approximate publish date, YYYY-MM-DD. */
  date: string;
  /** Review text, verbatim. Line breaks are kept; blank lines start a new paragraph. */
  text: string;
}

export interface ReviewsConfig {
  /** Public Google link where people read and leave reviews. */
  profileUrl: string;
  reviews: Review[];
}

/* Copied from the user's screenshots of the Google profile on 2026-12-04 ("2 days ago" →
   2026-12-02, "a week ago" → 2026-11-27, "a month ago" → 2026-11-04, "2 months ago" → 2026-10-04). */
export const REVIEWS: ReviewsConfig = {
  profileUrl: 'https://share.google/2YgWO5hd8UdZJPYrA',
  reviews: [
    {
      author: 'Кристина Асенова',
      rating: 5,
      date: '2026-12-02',
      text: 'Мария е невероятен професионалист с много внимание към детайла. Още преди да започнем, ми обясни всичко стъпка по стъпка и съобрази формата и цвета на веждите изцяло с чертите на лицето ми. Резултатът е супер естествен и нежен, точно какъвто исках.\nБлагодаря за търпението, вниманието и прекрасната атмосфера!\nПрепоръчвам я с две ръце!',
    },
    {
      author: 'Velizara Kamenova',
      rating: 5,
      date: '2026-11-27',
      text: 'Мария е чудесен човек и специалист! Спокойна, прецизна и с много опит. Отговори на всичките ми въпроси без да се изнерви, напротив почувствах се истински разбрана. А веждите станаха изключително естествени без да си личи, че са правени 🔝🔝🔝',
    },
    {
      author: 'Monica Gerova',
      rating: 5,
      date: '2026-11-04',
      text: 'За втора година си правя веждите при Мария. Чудесен професионалист, препоръчвам',
    },
    {
      author: 'Petya Petkova-Pencheva',
      rating: 5,
      date: '2026-11-04',
      text: 'Мария е страхотна! Вече две години не използвам молив за веждите си, благодарение на нея. Прецизна е в работата и много деликатна като човек.',
    },
    {
      author: 'Bilqna Boncheva',
      rating: 5,
      date: '2026-11-04',
      text: 'Мария е изключителен професионалист с усет към детайла и прецизност във всяко движение! Работи с внимание, търпение и истинска отдаденост към съвършения резултат. Истински артист, на когото можеш да се довериш!',
    },
    {
      author: 'ina chaslavova',
      rating: 5,
      date: '2026-11-04',
      text: 'Мария е изключителна и като професионалист и като човек, който разбира точно какво искаш и го прави по перфектен начин. Не се бях замисляла да си правя вежди, докато не видях направени от нея на приятелка. Естествени, оформени, изобщо не може да разбереш, че са рисувани, а така променят лицето и се чувстваш толкова красива и щастлива! Благодаря от сърце!❤️',
    },
    {
      author: 'Maria Borisova',
      rating: 5,
      date: '2026-11-04',
      text: 'Мария е уникална, разбираща, истинска, човек на когото можеш да се довериш от първия миг.\nС прекрасното си отношение, с изключителния си професионализъм, с цялото си старание и опит, с чаровната си усмивка тя прави веждите да изглеждат перфектни.\nОбичам нещата да са близки до естествените линии, а тя ги прави точно такива.\nМомичета не се колебайте, доверете й се! Страхотна е!\nАз започнах да се харесвам повече, защото тя омекоти формата и строгостта в погледа ми и цялото ми излъчване.\nВинаги е готова да обясни, да избере най правилното решение за всеки и да сътвори чудеса.\nБлагодара, Мария!',
    },
    {
      author: 'Надежда Димова',
      rating: 5,
      date: '2026-10-04',
      text: 'Мария е страхотен специалист. Благодарение на нея сега имам по-плътни и гъсти вежди и разбира се, естествени. Съобрази формата спрямо пропорциите на лицето ми. Постоянно търси обратна връзка от клиента, с което също много ме спечели. За нея наистина е важно клиентките ѝ да са доволни. Изключително внимателно работи.',
    },
    {
      author: 'Диана Стойнова',
      rating: 5,
      date: '2026-10-04',
      text: 'Страхотен професионалист! Намерих я съвсем случайно преди, може би вече 4 години, и от тогава се доверявам само на нея за веждите си, както и за миглите. За мен е важно отношението и точно то ме спечели в нея - не само, че е добра в това, което прави, но е и прекрасен слънчев човек. ☀️\nХаресвам естествено изглеждащите вежди, а тя ми ги прави точно такива. И ги прави ПЕРФЕКТНИ!\nПрепоръчвам я с две ръце 👐',
    },
    {
      author: 'Eli Petrova',
      rating: 5,
      date: '2026-10-04',
      text: 'Дълги години не харесвах веждите си и все имах чувството, че нещо в тях не е както трябва. По препоръка попаднах при Мария и това се оказа едно от най-добрите решения, които съм взимала за себе си.\n\nТя не просто ми направи вежди, а ми даде точно тези, които винаги съм искала. Толкова естествени, красиви и съобразени с лицето ми, че за първи път се погледнах в огледалото и наистина ги харесах.\n\nМария е невероятен професионалист и истински перфекционист. Работи с огромно внимание към всеки детайл и личи колко много обича това, което прави. Благодаря ти, Мария, че ми даде увереност и резултат, който ме радва всеки ден!',
    },
  ],
};

/** Keeps only reviews that are complete, with a 1–5 rating and a valid date, newest first. */
export function validReviews(list: Review[]): Review[] {
  return list
    .filter(
      (r) =>
        r.author.trim() !== '' &&
        r.text.trim() !== '' &&
        Number.isInteger(r.rating) &&
        r.rating >= 1 &&
        r.rating <= 5 &&
        parseReviewDate(r.date) !== null,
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

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function stars(rating: number): string {
  const empty = 5 - rating;
  return (
    `<p class="review__stars" role="img" aria-label="${rating} от 5 звезди">` +
    `<span aria-hidden="true">${'★'.repeat(rating)}</span>` +
    (empty
      ? `<span class="review__stars-off" aria-hidden="true">${'★'.repeat(empty)}</span>`
      : '') +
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

function arrowButton(dir: 'prev' | 'next'): string {
  const label = dir === 'prev' ? 'Предишно мнение' : 'Следващо мнение';
  const path = dir === 'prev' ? 'M19 12H5M11 6l-6 6 6 6' : 'M5 12h14M13 6l6 6-6 6';
  return (
    `<button class="ba-carousel__btn" type="button" aria-label="${label}" aria-controls="reviews-list" data-carousel-${dir}>` +
    `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}" /></svg>` +
    `</button>`
  );
}

/** The review cards (`list` already checked with validReviews, newest first). */
export function renderReviewCards(list: Review[], now: Date = new Date()): string {
  return list
    .map(
      (r, i) =>
        `<li class="review" aria-label="${i + 1} от ${list.length}"><figure>` +
        `<div class="review__top">${stars(r.rating)}` +
        `<time class="review__date" datetime="${r.date}" data-review-date>${relativeReviewDate(r.date, now)}</time></div>` +
        `<blockquote class="review__text">${paragraphs(r.text)}</blockquote>` +
        `<figcaption class="review__author">${esc(r.author.trim())}</figcaption>` +
        `</figure></li>`,
    )
    .join('');
}

/** "4,9 ★ от 5, 10 мнения в Google" (the inside of .reviews__summary). */
export function renderReviewsSummary(list: Review[]): string {
  if (!list.length) return '';
  const avg = list.reduce((s, r) => s + r.rating, 0) / list.length;
  const avgText = avg.toFixed(1).replace('.', ',');
  const count = list.length === 1 ? '1 мнение' : `${list.length} мнения`;
  return (
    `<span class="reviews__score">${avgText}</span>` +
    `<span class="reviews__star" aria-hidden="true">★</span>` +
    `<span class="visually-hidden">от 5,</span> <span class="reviews__count">${count} в Google</span>`
  );
}

/**
 * The "Какво казват хората" section as a horizontal carousel (one review per card), or '' when
 * there is nothing real to show. `now` gives the relative dates in the static HTML; the browser
 * refreshes them on load. index.html has the same markup with content markers, so the admin's
 * reviews fill it (lib/site-content.ts).
 */
export function renderReviewsSection(cfg: ReviewsConfig = REVIEWS, now: Date = new Date()): string {
  const list = validReviews(cfg.reviews);
  if (list.length === 0) return '';
  const url = safeProfileUrl(cfg.profileUrl);
  const cta = url
    ? `<a class="btn btn--outline-ink reviews__cta" href="${esc(url)}" target="_blank" rel="noopener noreferrer">` +
      `Виж всички в Google <span class="visually-hidden">(отваря се в нов раздел)</span><span aria-hidden="true">↗</span></a>`
    : '';

  return (
    `<section class="section" id="reviews" aria-labelledby="reviews-title" data-section="reviews">` +
    `<div class="container">` +
    `<div class="section-head section-head--center reviews__head">` +
    `<h2 class="section-title" id="reviews-title" data-section-title="reviews">Какво казват <em>хората</em></h2>` +
    `<p class="reviews__summary">${renderReviewsSummary(list)}</p>` +
    `</div>` +
    `<div class="ba-carousel reviews-carousel" data-ba-carousel>` +
    `<ul class="ba-carousel__track reviews" id="reviews-list" role="list" tabindex="0" aria-label="Мнения на клиенти от Google">${renderReviewCards(list, now)}</ul>` +
    `<div class="ba-carousel__controls">${arrowButton('prev')}` +
    `<p class="ba-carousel__count" aria-live="polite" data-carousel-count>1 / ${list.length}</p>` +
    `${arrowButton('next')}</div>` +
    `</div>` +
    (cta ? `<p class="reviews__more">${cta}</p>` : '') +
    `</div></section>`
  );
}
