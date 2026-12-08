/**
 * Before/after carousel on the home page: a CSS scroll-snap track (swipe, trackpad, keyboard via
 * the links inside) plus "previous / next" buttons and a "3 / 9" counter.
 * The buttons loop: "previous" on the first photo jumps to the last one and "next" on the last
 * jumps back to the first, so neither is ever disabled.
 * Without JavaScript the track still scrolls; the buttons simply do nothing.
 * The slides are read live, so the admin's latest photos (modules/site-content.ts) just work.
 * When every photo is already in view the carousel gets data-carousel-fits (arrows hidden).
 * Also used for the photos of each procedure (services.html); calling it again only wires up
 * carousels that are new since the last call.
 */
import { CONTENT_CHANGE } from './site-content.ts';

export function initBaCarousel(root: Document = document): void {
  root
    .querySelectorAll<HTMLElement>('[data-ba-carousel]:not([data-carousel-ready])')
    .forEach((carousel) => {
      const track = carousel.querySelector<HTMLElement>('.ba-carousel__track');
      const prev = carousel.querySelector<HTMLButtonElement>('[data-carousel-prev]');
      const next = carousel.querySelector<HTMLButtonElement>('[data-carousel-next]');
      const count = carousel.querySelector<HTMLElement>('[data-carousel-count]');
      if (!track || !prev || !next) return;
      carousel.dataset.carouselReady = '';
      const slides = track.children as HTMLCollectionOf<HTMLElement>;

      const step = () => {
        if (!slides.length) return 1;
        const first = slides[0]!.getBoundingClientRect();
        const second = slides[1]?.getBoundingClientRect();
        return second ? second.left - first.left : first.width;
      };
      const index = () => Math.round(track.scrollLeft / (step() || 1));

      const update = () => {
        // every photo already in view (e.g. 2 photos on a wide screen): no arrows, no counter
        carousel.toggleAttribute('data-carousel-fits', track.scrollWidth <= track.clientWidth + 1);
        if (count && slides.length)
          count.textContent = `${Math.min(index() + 1, slides.length)} / ${slides.length}`;
      };

      const go = (dir: 1 | -1) => {
        const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const behavior: ScrollBehavior = smooth ? 'smooth' : 'auto';
        const max = track.scrollWidth - track.clientWidth;
        // "at the start/end" = less than half a photo away (also while a smooth scroll is settling)
        const half = step() / 2;
        if (dir === 1 && track.scrollLeft >= max - half) track.scrollTo({ left: 0, behavior });
        else if (dir === -1 && track.scrollLeft < half) track.scrollTo({ left: max, behavior });
        else track.scrollBy({ left: dir * step(), behavior });
      };
      prev.addEventListener('click', () => go(-1));
      next.addEventListener('click', () => go(1));
      let frame = 0;
      track.addEventListener(
        'scroll',
        () => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(update);
        },
        { passive: true },
      );
      window.addEventListener('resize', update, { passive: true });
      track.addEventListener(CONTENT_CHANGE, () => {
        track.scrollLeft = 0;
        update();
      });
      update();
    });
}
