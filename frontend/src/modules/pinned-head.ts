/**
 * Procedures page: the title and the tabs are pinned under the site header (CSS position: sticky)
 * while the procedure cards scroll. This adds a thin line under the bar once it is pinned, and,
 * when another tab is chosen after scrolling down, brings the new cards back to their start so
 * they are not hidden half-way under the pinned bar.
 */
export function initPinnedHead(root: Document = document): void {
  const head = root.querySelector<HTMLElement>('[data-pinned-head]');
  const box = head?.parentElement;
  const win = root.defaultView;
  if (!head || !box || !win) return;

  const headerHeight = () => parseFloat(win.getComputedStyle(head).top) || 0;
  // Where the page is when the bar has only just become pinned (its place in the page, less the header).
  const pinPoint = () => box.getBoundingClientRect().top + win.scrollY - headerHeight();

  const update = () => head.classList.toggle('is-stuck', win.scrollY > pinPoint() + 1);
  win.addEventListener('scroll', update, { passive: true });
  win.addEventListener('resize', update);
  update();

  head.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[role="tab"]')) return;
    const target = pinPoint();
    if (win.scrollY > target) win.scrollTo({ top: target, behavior: 'instant' });
  });
}
