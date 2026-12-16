/**
 * Admin page sections ("Работни дни", "Начална страница", "Снимки", "Процедури", "Ценоразпис",
 * "Отзиви", "Коя съм аз", "Въпроси", "История на промените", "Парола", "Защита"): one is shown at a time, chosen by a
 * link in the hamburger menu or by the URL hash, so a section can be bookmarked or reloaded.
 *
 * The menu button shows the name of the open section. The menu closes on a link click, Escape
 * (focus goes back to the button) and a click or tap anywhere outside it.
 */
export function initAdminTabs(root: Document = document): void {
  const nav = root.querySelector<HTMLElement>('[data-admin-tabs]');
  const panels = [...root.querySelectorAll<HTMLElement>('[data-admin-panel]')];
  if (!nav || !panels.length) return;
  const links = [...nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
  const menu = nav.closest<HTMLElement>('[data-admin-menu]');
  const toggle = menu?.querySelector<HTMLButtonElement>('[data-admin-menu-toggle]') ?? null;
  const current = menu?.querySelector<HTMLElement>('[data-admin-menu-current]') ?? null;

  const isOpen = () => toggle?.getAttribute('aria-expanded') === 'true';
  const setOpen = (open: boolean) => {
    if (!toggle) return;
    toggle.setAttribute('aria-expanded', String(open));
    nav.hidden = !open;
    menu?.classList.toggle('is-open', open);
  };

  const show = (id: string, moveFocus: boolean) => {
    const target = panels.find((p) => p.id === id) ?? panels[0]!;
    for (const p of panels) p.hidden = p !== target;
    for (const a of links) {
      if (a.hash === `#${target.id}`) {
        a.setAttribute('aria-current', 'page');
        if (current) current.textContent = a.textContent;
      } else a.removeAttribute('aria-current');
    }
    if (moveFocus) target.focus({ preventScroll: true });
  };

  for (const a of links)
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const id = a.hash.slice(1);
      history.replaceState(null, '', `#${id}`);
      setOpen(false);
      show(id, true);
    });

  if (toggle && menu) {
    toggle.addEventListener('click', () => {
      const open = !isOpen();
      setOpen(open);
      if (open) nav.querySelector<HTMLAnchorElement>('[aria-current="page"]')?.focus();
    });
    root.addEventListener('click', (e) => {
      if (isOpen() && !menu.contains(e.target as Node)) setOpen(false);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !isOpen()) return;
      setOpen(false);
      toggle.focus();
    });
    // Tabbing out of the open menu closes it, so it never covers the section below.
    menu.addEventListener('focusout', (e) => {
      const next = e.relatedTarget as Node | null;
      if (isOpen() && next && !menu.contains(next)) setOpen(false);
    });
    setOpen(false);
  } else nav.hidden = false;

  window.addEventListener('hashchange', () => show(location.hash.slice(1), true));
  show(location.hash.slice(1), false);
}
