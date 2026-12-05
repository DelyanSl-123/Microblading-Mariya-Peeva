import { CAREER_START, yearsSince } from '../lib/studio-time.ts';

/** Keeps the hero's "N години опит" in step with the calendar (the HTML holds a no-JS fallback). */
export function initExperience(): void {
  const update = () => {
    const el = document.querySelector<HTMLElement>('[data-years-since]');
    if (el) el.textContent = String(yearsSince(el.dataset.yearsSince ?? CAREER_START));
  };
  update();
  // The admin's latest hero text may replace the built one.
  document.addEventListener('content:change', update);
}
