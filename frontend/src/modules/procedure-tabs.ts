/**
 * Procedures and price pages: the tabs Вежди / Мигли / Премахване на стар пигмент show one panel at a time
 * (WAI-ARIA tabs pattern: arrow keys, Home and End move between the tabs). The chosen tab is
 * kept in the address (#brows, #lashes, #removal), so it can be linked and survives a reload.
 * Without JavaScript the tab bar stays hidden and every panel is shown, one under the other.
 */
export function initProcedureTabs(root: Document = document): void {
  const list = root.querySelector<HTMLElement>('[data-tabs]');
  const panels = root.querySelector<HTMLElement>('[data-tab-panels]');
  if (!list || !panels) return;
  const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  if (!tabs.length) return;
  const keys = tabs.map((t) => t.dataset.tab ?? '');
  const fromHash = () => {
    const k = root.location?.hash.slice(1) ?? '';
    return keys.includes(k) ? k : null;
  };
  let current = fromHash() ?? keys[0]!;

  const show = (key: string) => {
    current = key;
    for (const tab of tabs) {
      const on = tab.dataset.tab === key;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    // Panels are re-rendered when the admin's latest price list arrives, so look them up anew.
    for (const panel of panels.querySelectorAll<HTMLElement>('[data-panel]'))
      panel.hidden = panel.dataset.panel !== key;
  };

  const select = (key: string, focus = false) => {
    show(key);
    if (focus) tabs.find((t) => t.dataset.tab === key)?.focus();
    // replaceState: switching tabs should not fill the back button's history.
    root.defaultView?.history.replaceState(null, '', `#${key}`);
  };

  list.hidden = false;
  panels.classList.add('has-tabs');
  show(current);

  list.addEventListener('click', (e) => {
    const tab = (e.target as HTMLElement).closest<HTMLButtonElement>('[role="tab"]');
    if (tab?.dataset.tab) select(tab.dataset.tab);
  });
  list.addEventListener('keydown', (e) => {
    const i = keys.indexOf(current);
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? (i + 1) % keys.length
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? (i - 1 + keys.length) % keys.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? keys.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    select(keys[next]!, true);
  });
  root.defaultView?.addEventListener('hashchange', () => {
    const k = fromHash();
    if (k && k !== current) show(k);
  });
  panels.addEventListener('content:change', () => show(current));
}
