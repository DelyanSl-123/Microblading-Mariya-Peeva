/** Mobile carousels (CSS scroll-snap) with decorative position dots. */
export function initCarousels(root: Document = document): Array<() => void> {
  const refreshers: Array<() => void> = [];
  root.querySelectorAll<HTMLElement>('[data-carousel-dots]').forEach((dots) => {
    const list = root.getElementById(dots.dataset.carouselDots ?? '');
    if (!list) return;

    const visibleItems = () =>
      Array.from(list.children).filter(
        (c) => !(c as HTMLElement).classList.contains('is-hidden'),
      ) as HTMLElement[];

    const render = () => {
      const items = visibleItems();
      dots.replaceChildren(...items.map(() => document.createElement('span')));
      update();
    };
    const update = () => {
      const items = visibleItems();
      if (!items.length) return;
      const width = items[0]!.getBoundingClientRect().width || 1;
      const index = Math.min(items.length - 1, Math.round(list.scrollLeft / (width + 16)));
      Array.from(dots.children).forEach((d, i) => d.classList.toggle('is-active', i === index));
    };
    list.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
    render();
    refreshers.push(() => {
      list.scrollTo({ left: 0 });
      render();
    });
  });
  return refreshers;
}
