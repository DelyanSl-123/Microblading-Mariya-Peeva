/**
 * Plays the short hero clip (Maria tilts her head and smiles) in the hero.
 *
 * - The still under the clip is the clip's own first frame, so the switch is invisible.
 * - Starts as soon as that still is on screen (not after the whole page), so the clip begins
 *   almost at once, while the still stays the fast first paint (LCP).
 * - Skipped for prefers-reduced-motion and for data saver; the still first frame then stays.
 * - Loops endlessly; the clip itself ends with a short fade back to its first frame, so the
 *   loop has no visible jump. Paused while the hero is scrolled out of view (saves battery).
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

  const play = () => {
    if (motion.matches) return;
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
    video.loop = true;
    video.preload = 'auto';
    play();
    new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) play();
        else video.pause();
      },
      { threshold: 0.1 },
    ).observe(video);
  };

  const still = video.parentElement?.querySelector('img');
  if (!still || still.complete) start();
  else {
    still.addEventListener('load', start, { once: true });
    still.addEventListener('error', start, { once: true });
  }
}
