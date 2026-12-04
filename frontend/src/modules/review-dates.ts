import { relativeReviewDate } from '../lib/review-date.ts';

/**
 * Turns each review's stored publish date into a relative label ("преди 2 месеца") as of today,
 * so the labels keep counting up after the site is built. Without JavaScript the label from
 * build time stays.
 */
export function initReviewDates(root: Document = document, now: Date = new Date()): void {
  root.querySelectorAll<HTMLTimeElement>('time[data-review-date]').forEach((el) => {
    const label = relativeReviewDate(el.dateTime, now);
    if (label) el.textContent = label;
  });
}

/**
 * Long reviews start shortened with a "Прочети още" button, so one long review does not make
 * every card in the carousel tall. Without JavaScript every review is shown in full.
 */
export function initReviewMore(root: Document = document): void {
  root.querySelectorAll<HTMLElement>('.review__text').forEach((text, i) => {
    text.classList.add('is-clamped');
    if (text.scrollHeight <= text.clientHeight + 2) {
      text.classList.remove('is-clamped');
      return;
    }
    text.id ||= `review-text-${i + 1}`;
    const btn = root.createElement('button');
    btn.type = 'button';
    btn.className = 'review__more';
    btn.setAttribute('aria-controls', text.id);
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = 'Прочети още';
    btn.addEventListener('click', () => {
      const open = text.classList.toggle('is-clamped') === false;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Скрий' : 'Прочети още';
    });
    text.after(btn);
  });
}
