/**
 * Floating quick-contact button (Viber, WhatsApp, Instagram, call).
 * Click toggles the menu; Escape, a click outside, focus leaving it or picking a channel closes it.
 * It steps aside while the booking section (which has the full contacts) is on screen,
 * and while the hero buttons are in the bottom part of the screen next to it.
 */
export function initContactFab(root: Document = document): void {
  const fab = root.querySelector<HTMLElement>('[data-contact-fab]');
  const toggle = fab?.querySelector<HTMLButtonElement>('[data-contact-fab-toggle]');
  const menu = toggle && root.getElementById(toggle.getAttribute('aria-controls') ?? '');
  if (!fab || !toggle || !menu) return;

  const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
  const setOpen = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
    fab.classList.toggle('is-open', open);
  };

  toggle.addEventListener('click', () => setOpen(!isOpen()));
  menu.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) setOpen(false);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      setOpen(false);
      toggle.focus();
    }
  });
  root.addEventListener('click', (e) => {
    if (isOpen() && !fab.contains(e.target as Node)) setOpen(false);
  });
  fab.addEventListener('focusout', (e) => {
    const next = e.relatedTarget as Node | null;
    if (isOpen() && next && !fab.contains(next)) setOpen(false);
  });

  // Step aside over the booking section, and while the hero buttons sit in the bottom
  // part of the screen where the chat button is, so it never covers a call to action.
  const booking = root.getElementById('booking');
  const heroActions = root.querySelector<HTMLElement>('[data-hero-actions]');
  if ('IntersectionObserver' in window) {
    const covering = new Set<Element>();
    const update = (entries: IntersectionObserverEntry[]): void => {
      for (const entry of entries) {
        if (entry.isIntersecting) covering.add(entry.target);
        else covering.delete(entry.target);
      }
      const away = covering.size > 0;
      fab.classList.toggle('is-away', away);
      if (away) setOpen(false);
    };
    if (booking) new IntersectionObserver(update, { threshold: 0.05 }).observe(booking);
    if (heroActions) {
      // Only the bottom 22% of the viewport counts: that is where the chat button sits.
      new IntersectionObserver(update, { rootMargin: '-78% 0px 0px 0px' }).observe(heroActions);
    }
  }
}
