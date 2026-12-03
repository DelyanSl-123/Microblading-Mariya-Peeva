/**
 * Before/after carousel on the home page: a CSS scroll-snap track (swipe, trackpad, keyboard via
 * the links inside) plus "previous / next" buttons and a "3 / 9" counter.
 * Without JavaScript the track still scrolls; the buttons simply do nothing.
 */
export function initBaCarousel(root: Document = document): void {
  root.querySelectorAll<HTMLElement>('[data-ba-carousel]').forEach((carousel) => {
    const track = carousel.querySelector<HTMLElement>('.ba-carousel__track');
    const prev = carousel.querySelector<HTMLButtonElement>('[data-carousel-prev]');
    const next = carousel.querySelector<HTMLButtonElement>('[data-carousel-next]');
    const count = carousel.querySelector<HTMLElement>('[data-carousel-count]');
    if (!track || !prev || !next) return;
    const slides = Array.from(track.children) as HTMLElement[];
    if (!slides.length) return;

    const step = () => {
      const first = slides[0]!.getBoundingClientRect();
      const second = slides[1]?.getBoundingClientRect();
      return second ? second.left - first.left : first.width;
    };
    const index = () => Math.round(track.scrollLeft / (step() || 1));

    const update = () => {
      const max = track.scrollWidth - track.clientWidth;
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft >= max - 2;
      if (count) count.textContent = `${Math.min(index() + 1, slides.length)} / ${slides.length}`;
    };

    const go = (dir: 1 | -1) => {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollBy({ left: dir * step(), behavior: smooth ? 'smooth' : 'auto' });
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
    update();
  });
}
