/**
 * Contacts map: the Google Maps frame is created only when the visitor presses "Покажи картата",
 * so the page makes no request to Google (and Google sets no cookies) before that choice.
 */
const ALLOWED = /^https:\/\/www\.google\.com\/maps\?[^"'<>\s]+output=embed$/;

export function initMapEmbed(root: ParentNode = document): void {
  for (const card of root.querySelectorAll<HTMLElement>('[data-map]')) {
    const button = card.querySelector<HTMLButtonElement>('[data-map-load]');
    const cover = card.querySelector<HTMLElement>('[data-map-cover]');
    const src = button?.dataset.mapSrc ?? '';
    if (!button || !cover || !ALLOWED.test(src)) continue;
    button.addEventListener('click', () => {
      const frame = document.createElement('iframe');
      frame.src = src;
      frame.title = button.dataset.mapTitle ?? 'Карта';
      frame.loading = 'lazy';
      frame.referrerPolicy = 'no-referrer-when-downgrade';
      frame.allowFullscreen = true;
      card.prepend(frame);
      cover.hidden = true;
      card.dataset.mapLoaded = '';
      frame.focus();
    });
  }
}
