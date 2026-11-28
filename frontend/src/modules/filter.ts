/** Category filter for the results gallery. */
export function initFilter(root: Document = document, onChange?: () => void): void {
  const group = root.querySelector<HTMLElement>('[data-filter]');
  if (!group) return;
  const cards = Array.from(root.querySelectorAll<HTMLElement>('#results-list > [data-category]'));
  const empty = root.querySelector<HTMLElement>('[data-filter-empty]');

  group.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-filter-value]');
    if (!btn) return;
    const value = btn.dataset.filterValue ?? 'all';
    group
      .querySelectorAll('[data-filter-value]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    let visible = 0;
    for (const card of cards) {
      const show = value === 'all' || card.dataset.category === value;
      card.classList.toggle('is-hidden', !show);
      if (show) visible++;
    }
    if (empty) empty.hidden = visible > 0;
    onChange?.();
  });
}
