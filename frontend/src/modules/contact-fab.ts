/**
 * Floating quick-contact button (Viber, WhatsApp, Instagram, call).
 * Click toggles the menu; Escape, a click outside, focus leaving it or picking a channel closes it.
 * It steps aside while the booking section (which has the full contacts) or the hero
 * buttons are on screen.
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

  // Step aside over the booking section and over the hero buttons, so it never
  // covers a call to action.
  const targets = [
    root.getElementById('booking'),
    root.querySelector<HTMLElement>('[data-hero-actions]'),
  ].filter((el): el is HTMLElement => !!el);
  if (targets.length && 'IntersectionObserver' in window) {
    const visible = new Set<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        const away = visible.size > 0;
        fab.classList.toggle('is-away', away);
        if (away) setOpen(false);
      },
      { threshold: 0.05 },
    );
    targets.forEach((el) => io.observe(el));
  }
}
