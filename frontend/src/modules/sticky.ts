import { api } from './api.ts';
import { BOOKING_ENABLED, type BookingController } from './booking.ts';
import { slotLabel, studioToday } from './format.ts';

/** Mobile sticky bar showing the next free slot; hidden while the booking section is visible. */
export function initStickyCta(
  booking: BookingController | null,
  root: Document = document,
  enabled = BOOKING_ENABLED,
): void {
  const bar = root.querySelector<HTMLElement>('[data-sticky-cta]');
  const text = root.querySelector<HTMLElement>('[data-next-slot]');
  const link = root.querySelector<HTMLAnchorElement>('[data-next-slot-link]');
  const section = root.getElementById('booking');
  const hero = root.getElementById('top');
  if (!bar || !text || !link || !section) return;

  if (!enabled) {
    // No booking server: invite to call instead of showing a free slot.
    const label = bar.querySelector<HTMLElement>('.sticky-cta__text');
    if (label) label.textContent = 'Запази час по телефона';
    link.textContent = 'Обади се';
    link.href = 'tel:+359888000000';
    bar.hidden = false;
  } else
    api
      .nextSlot()
      .then((slot) => {
        text.textContent = slotLabel(slot.date, slot.time, studioToday());
        link.setAttribute('aria-label', `Запази свободния час ${text.textContent}`);
        link.addEventListener('click', () => void booking?.preselect(slot.date, slot.time));
        bar.hidden = false;
        void booking?.prefillDate(slot.date);
      })
      .catch(() => {
        text.textContent = 'запази онлайн';
        bar.hidden = false;
      });

  if ('IntersectionObserver' in window) {
    const visible = new Set<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
        bar.classList.toggle('is-away', visible.size > 0);
      },
      { threshold: 0.05 },
    );
    io.observe(section);
    if (hero) io.observe(hero);
  }
}
