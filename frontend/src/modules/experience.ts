import { CAREER_START, yearsSince } from '../lib/studio-time.ts';

/** Keeps the hero's "N години опит" in step with the calendar (the HTML holds a no-JS fallback). */
export function initExperience(): void {
  const el = document.querySelector<HTMLElement>('[data-years-since]');
  if (!el) return;
  el.textContent = String(yearsSince(el.dataset.yearsSince ?? CAREER_START));
}
