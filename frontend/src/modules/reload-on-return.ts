/**
 * Calls `reload` when the page comes back: restored from the back/forward cache, or the tab is
 * shown again after at least `minGapMs` (switching apps on a phone). Returns a function that
 * stops it.
 */
export function reloadOnReturn(
  reload: () => void,
  win: Window = window,
  minGapMs = 30_000,
): () => void {
  let last = Date.now();
  const run = () => {
    last = Date.now();
    reload();
  };
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) run();
  };
  const onVisible = () => {
    if (win.document.visibilityState === 'visible' && Date.now() - last >= minGapMs) run();
  };
  win.addEventListener('pageshow', onShow);
  win.document.addEventListener('visibilitychange', onVisible);
  return () => {
    win.removeEventListener('pageshow', onShow);
    win.document.removeEventListener('visibilitychange', onVisible);
  };
}
