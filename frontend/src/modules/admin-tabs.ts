/**
 * Admin page sections ("Работни дни", "Начална страница", "Снимки", "Отзиви", "Ценоразпис", "Процедури", "Коя съм аз", "Въпроси"): one is shown
 * at a time, chosen by the link / the URL hash, so a section can be bookmarked or reloaded.
 */
export function initAdminTabs(root: Document = document): void {
  const nav = root.querySelector<HTMLElement>('[data-admin-tabs]');
  const panels = [...root.querySelectorAll<HTMLElement>('[data-admin-panel]')];
  if (!nav || !panels.length) return;
  const links = [...nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];

  const show = (id: string, moveFocus: boolean) => {
    const target = panels.find((p) => p.id === id) ?? panels[0]!;
    for (const p of panels) p.hidden = p !== target;
    for (const a of links) {
      if (a.hash === `#${target.id}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (moveFocus) target.focus({ preventScroll: true });
  };

  for (const a of links)
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const id = a.hash.slice(1);
      history.replaceState(null, '', `#${id}`);
      show(id, true);
    });
  window.addEventListener('hashchange', () => show(location.hash.slice(1), true));
  show(location.hash.slice(1), false);
}
