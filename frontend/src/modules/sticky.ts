import { api } from './api.ts';
import type { BookingController } from './booking.ts';
import { isoLocal, slotLabel } from './format.ts';

/** Mobile sticky bar showing the next free slot; hidden while the booking section is visible. */
export function initStickyCta(booking: BookingController | null, root: Document = document): void {
  const bar = root.querySelector<HTMLElement>('[data-sticky-cta]');
  const text = root.querySelector<HTMLElement>('[data-next-slot]');
  const link = root.querySelector<HTMLAnchorElement>('[data-next-slot-link]');
  const section = root.getElementById('booking');
  const hero = root.getElementById('top');
  if (!bar || !text || !link || !section) return;

  api
    .nextSlot()
    .then((slot) => {
      text.textContent = slotLabel(slot.date, slot.time, isoLocal(new Date()));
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
