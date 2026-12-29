/**
 * Keeps the hero headline on exactly two lines. Some browsers enlarge text on their own
 * (in-app browsers such as Messenger, or the phone's text-size setting), which made the
 * first line run off the screen. This shrinks the font just enough for the longest line
 * to fit. Without JS the CSS lets the lines wrap instead, so nothing is ever cut off.
 *
 * The admin's own "A+" / "A−" sizes are left out of that calculation: otherwise a bigger h1 was
 * shrunk back to the size it had and only the slogan got smaller, so the change never showed
 * (Delyan, 29 Dec). A line that is too wide because of them wraps instead.
 */
export function initFitTitle(root: Document = document): void {
  if (!root.querySelector('[data-hero-title]')) return;

  const lineWidth = (el: HTMLElement): number => {
    const range = root.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width;
  };

  const fit = (): void => {
    // Looked up every time: the admin's latest slogan may replace the built one.
    const title = root.querySelector<HTMLElement>('[data-hero-title]');
    const lines = title ? [...title.querySelectorAll<HTMLElement>('.hero__line')] : [];
    if (!title || !lines.length) return;
    title.style.fontSize = '';
    for (const line of lines) line.classList.remove('is-wrapped');
    title.classList.add('is-fit', 'is-measuring');
    const style = getComputedStyle(title);
    // The slogan is indented a little (padding), so measure the content box only.
    const available =
      title.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const widest = Math.max(...lines.map(lineWidth));
    if (available > 0 && widest > available) {
      const current = parseFloat(style.fontSize);
      title.style.fontSize = `${Math.floor(current * (available / widest) * 0.98 * 10) / 10}px`;
    }
    title.classList.remove('is-measuring');
    for (const line of lines)
      line.classList.toggle('is-wrapped', available > 0 && lineWidth(line) > available + 1);
  };

  fit();
  void root.fonts?.ready.then(fit);
  root.addEventListener('content:change', fit);
  let frame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  });
}
