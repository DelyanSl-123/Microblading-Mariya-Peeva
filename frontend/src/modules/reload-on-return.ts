/** localStorage key: when the admin last saved content in this browser. */
const SAVED_KEY = 'mp-content-saved';

const savedStamp = (win: Window): string | null => {
  try {
    return win.localStorage.getItem(SAVED_KEY);
  } catch {
    return null; // storage is blocked: the other triggers still work
  }
};

/** Called after every successful save in the admin, so open pages of the site load it at once. */
export function announceContentSaved(win: Window = window): void {
  try {
    win.localStorage.setItem(SAVED_KEY, `${Date.now()}-${Math.random()}`);
  } catch {
    /* storage is blocked */
  }
}

/**
 * Calls `reload` when the page comes back: restored from the back/forward cache, or the tab is
 * shown again after at least `minGapMs` (switching apps on a phone). A save in the admin in the
 * same browser reloads at once: in a page next to it, or as soon as the tab is shown. Returns a
 * function that stops it.
 */
export function reloadOnReturn(
  reload: () => void,
  win: Window = window,
  minGapMs = 30_000,
): () => void {
  let last = Date.now();
  let seen = savedStamp(win);
  const run = () => {
    last = Date.now();
    seen = savedStamp(win);
    reload();
  };
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) run();
  };
  const onVisible = () => {
    if (win.document.visibilityState !== 'visible') return;
    if (Date.now() - last >= minGapMs || savedStamp(win) !== seen) run();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === SAVED_KEY && savedStamp(win) !== seen) run();
  };
  win.addEventListener('pageshow', onShow);
  win.addEventListener('storage', onStorage);
  win.document.addEventListener('visibilitychange', onVisible);
  return () => {
    win.removeEventListener('pageshow', onShow);
    win.removeEventListener('storage', onStorage);
    win.document.removeEventListener('visibilitychange', onVisible);
  };
}
