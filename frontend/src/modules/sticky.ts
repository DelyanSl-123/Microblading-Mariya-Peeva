/**
 * Mobile sticky bar "Запази час по телефона · Обади се"; hidden while the hero or the
 * "Кога работя" section is on screen (they have their own call buttons).
 */
export function initStickyCta(root: Document = document): void {
  const bar = root.querySelector<HTMLElement>('[data-sticky-cta]');
  const section = root.getElementById('booking');
  const hero = root.getElementById('top');
  if (!bar || !section) return;
  bar.hidden = false;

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
