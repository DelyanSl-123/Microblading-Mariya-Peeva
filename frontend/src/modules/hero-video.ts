/**
 * Plays the short hero clip (Maria tilts her head and smiles) in the hero.
 *
 * - The still under the clip is the clip's own first frame, so the switch is invisible.
 * - Starts as soon as that still is on screen (not after the whole page), so the clip begins
 *   almost at once, while the still stays the fast first paint (LCP).
 * - Skipped for prefers-reduced-motion and for data saver; the still first frame then stays.
 * - Each round fades out into the plum hero background over its last second and fades back in
 *   from the start (client's request), so the restart is never a hard cut. The very first
 *   round starts on the still without a fade-in.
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

/** Seconds of the fade-out at the end of each round and of the fade-in after a restart. */
export const HERO_FADE_OUT = 1;
export const HERO_FADE_IN = 0.8;

const smooth = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/**
 * How visible the portrait is (1 = fully, 0 = only the plum background) at `time` seconds into
 * a clip of `duration` seconds. `restarted` is false for the first round, which needs no fade-in.
 */
export function heroFadeOpacity(time: number, duration: number, restarted: boolean): number {
  if (!Number.isFinite(duration) || duration <= HERO_FADE_OUT + HERO_FADE_IN) return 1;
  const fadeOut = smooth((duration - time) / HERO_FADE_OUT);
  const fadeIn = restarted ? smooth(time / HERO_FADE_IN) : 1;
  return Math.min(fadeOut, fadeIn);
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

  // The fade is set on the hero media (photo + clip together), so the still underneath
  // fades too and only the plum background shows at the dip.
  const media = video.closest<HTMLElement>('.hero__media') ?? video;
  let lastTime = 0;
  let restarted = false;
  let ticking = false;
  const setFade = (value: number) => media.style.setProperty('--hero-fade', value.toFixed(3));
  const tick = () => {
    const t = video.currentTime;
    if (t + 1 < lastTime) restarted = true; // the loop jumped back to the start
    lastTime = t;
    setFade(heroFadeOpacity(t, video.duration, restarted));
    if (video.paused || video.ended) {
      ticking = false;
      return;
    }
    requestAnimationFrame(tick);
  };
  video.addEventListener('playing', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(tick);
  });

  motion.addEventListener('change', () => {
    if (motion.matches) {
      video.pause();
      video.classList.remove('is-playing');
      setFade(1);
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
