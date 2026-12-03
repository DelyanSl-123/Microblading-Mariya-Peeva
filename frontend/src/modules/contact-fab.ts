/**
 * Floating quick-contact button (Viber, WhatsApp, Instagram, call).
 * Click toggles the menu; Escape, a click outside, focus leaving it or picking a channel closes it.
 * It steps aside while the booking section (which has the full contacts) is on screen,
 * and while a hero button is right under it.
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

  // Step aside over the booking section, and whenever a hero button is right under the
  // chat button, so it never covers a call to action.
  const booking = root.getElementById('booking');
  const heroActions = root.querySelector<HTMLElement>('[data-hero-actions]');
  const covering = new Set<Element>();
  const apply = (): void => {
    const away = covering.size > 0;
    fab.classList.toggle('is-away', away);
    if (away) setOpen(false);
  };
  if ('IntersectionObserver' in window && booking) {
    new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) covering.add(entry.target);
          else covering.delete(entry.target);
        }
        apply();
      },
      { threshold: 0.05 },
    ).observe(booking);
  }
  if (heroActions) {
    const buttons = [...heroActions.querySelectorAll<HTMLElement>('a, button')];
    const gap = 8;
    const check = (): void => {
      // offset* ignore the hide animation's transform, so the check does not flicker.
      const left = fab.offsetLeft - gap;
      const top = fab.offsetTop - gap;
      const right = fab.offsetLeft + fab.offsetWidth + gap;
      const bottom = fab.offsetTop + fab.offsetHeight + gap;
      const overlaps = buttons.some((b) => {
        const r = b.getBoundingClientRect();
        return r.right > left && r.left < right && r.bottom > top && r.top < bottom;
      });
      if (overlaps === covering.has(heroActions)) return;
      if (overlaps) covering.add(heroActions);
      else covering.delete(heroActions);
      apply();
    };
    let frame = 0;
    const schedule = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    check();
  }
}
