/** On mobile the full price list is collapsed behind a button (design: "Пълен ценоразпис"). */
export function initPricelist(root: Document = document): void {
  const btn = root.querySelector<HTMLButtonElement>('[data-pricelist-toggle]');
  const list = root.querySelector<HTMLElement>('[data-pricelist]');
  if (!btn || !list) return;
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    list.classList.toggle('is-open', open);
    btn.textContent = open ? 'Скрий ценоразписа' : 'Пълен ценоразпис';
  });
  // Links to #prices (e.g. from the menu) should reveal the list.
  root.querySelectorAll<HTMLAnchorElement>('a[href="#prices"]').forEach((a) =>
    a.addEventListener('click', () => {
      btn.setAttribute('aria-expanded', 'true');
      list.classList.add('is-open');
      btn.textContent = 'Скрий ценоразписа';
    }),
  );
}
