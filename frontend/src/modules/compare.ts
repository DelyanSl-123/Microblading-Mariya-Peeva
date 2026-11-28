/** Before/after comparison: an invisible native range input drives the divider (keyboard + touch accessible). */
export function initCompare(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-compare]').forEach((el) => {
    const range = el.querySelector<HTMLInputElement>('input[type="range"]');
    if (!range) return;
    const update = () => {
      el.style.setProperty('--pos', `${range.value}%`);
      range.setAttribute('aria-valuetext', `${range.value}% показано „преди“`);
    };
    range.addEventListener('input', update);
    update();
  });
}
