/**
 * Mobile navigation: hamburger toggles the menu; Escape, link clicks and a tap
 * anywhere outside the header (e.g. on the hero below the open menu) close it.
 */
export function initNav(root: Document = document): void {
  const button = root.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const nav = root.querySelector<HTMLElement>('[data-nav]');
  if (!button || !nav) return;

  const header = button.closest<HTMLElement>('[data-header]') ?? nav;
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';

  const setOpen = (open: boolean) => {
    nav.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Затвори менюто' : 'Отвори менюто');
  };

  button.addEventListener('click', () => setOpen(!isOpen()));
  nav.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) setOpen(false);
  });
  // Tap/click outside: the header bar (logo, theme switch, toggle) still counts as
  // part of the menu, so switching the theme does not close it.
  root.addEventListener('click', (e) => {
    if (!isOpen() || header.contains(e.target as Node)) return;
    const focusWasInMenu = nav.contains(root.activeElement);
    setOpen(false);
    // Keep keyboard users from losing focus inside the now hidden menu.
    if (focusWasInMenu && nav.contains(root.activeElement)) button.focus();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      setOpen(false);
      button.focus();
    }
  });
  window.matchMedia('(min-width: 1100px)').addEventListener('change', (e) => {
    if (e.matches) setOpen(false);
  });
}
