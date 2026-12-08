/**
 * Plays the short hero clip (Maria tilts her head and smiles) over the hero photo.
 *
 * - Starts only after the page has fully loaded, so the photo stays the fast first paint (LCP).
 * - Skipped for prefers-reduced-motion and for data saver; the photo is then all people see.
 * - Plays once and holds the last frame (the smile); plays again when the hero comes back
 *   into view after the visitor scrolled away.
 */
type NetworkInfo = { saveData?: boolean };

export function shouldPlayHeroVideo(
  reducedMotion: boolean,
  connection: NetworkInfo | undefined,
): boolean {
  return !reducedMotion && connection?.saveData !== true;
}

export function initHeroVideo(): void {
  const video = document.querySelector<HTMLVideoElement>('[data-hero-video]');
  if (!video) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const connection = (navigator as Navigator & { connection?: NetworkInfo }).connection;
  if (!shouldPlayHeroVideo(motion.matches, connection)) {
    video.remove();
    return;
  }

  video.muted = true; // required for autoplay on iOS/Chrome, even with the attribute
  video.addEventListener('playing', () => video.classList.add('is-playing'));
  // When the last source fails too, the clip is dropped and the photo simply stays.
  const sources = video.querySelectorAll('source');
  sources[sources.length - 1]?.addEventListener('error', () => video.remove());

  const play = (fromStart: boolean) => {
    if (motion.matches) return;
    if (fromStart) video.currentTime = 0;
    video.play().catch(() => {
      /* autoplay refused (e.g. low-power mode): keep the photo */
    });
  };

  motion.addEventListener('change', () => {
    if (motion.matches) {
      video.pause();
      video.classList.remove('is-playing');
    }
  });

  const start = () => {
    video.preload = 'auto';
    play(false);
    let wasHidden = false;
    new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (!entry.isIntersecting) {
          wasHidden = true;
          video.pause();
        } else if (wasHidden) {
          wasHidden = false;
          play(true);
        }
      },
      { threshold: 0.25 },
    ).observe(video);
  };

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
