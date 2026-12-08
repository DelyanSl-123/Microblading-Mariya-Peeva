/**
 * Ends the admin's session after 30 minutes without activity (Delyan, 2026-12-07).
 *
 * The time of the last activity is kept in localStorage, so all open tabs share it: working in
 * one tab keeps the others signed in, and when the limit passes every tab signs out. The same
 * check runs when a page opens, so a tab closed and reopened later (or a computer that slept)
 * does not continue an old session.
 *
 * This runs in the browser. Supabase Free has no server-side inactivity timeout (it is a Pro
 * feature), so a stolen token is still limited only by its own expiry (1 hour).
 */

export const IDLE_LIMIT_MS = 30 * 60_000;
export const ACTIVITY_KEY = 'mp-last-activity';
/** How often the timer looks at the shared time (also checked on tab focus). */
const CHECK_EVERY_MS = 15_000;
/** Activity is written to localStorage at most this often. */
const WRITE_EVERY_MS = 5_000;
const ACTIVITY_EVENTS = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'touchstart',
  'scroll',
  'input',
] as const;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function safeStorage(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The stored time of the last activity (ms), or null when missing or unreadable. */
export function readLastActivity(storage: Store | null = safeStorage()): number | null {
  try {
    const value = Number(storage?.getItem(ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function markActivity(storage: Store | null = safeStorage(), now = Date.now()): void {
  try {
    storage?.setItem(ACTIVITY_KEY, String(now));
  } catch {
    /* private mode: the in-page timer still works */
  }
}

export function clearActivity(storage: Store | null = safeStorage()): void {
  try {
    storage?.removeItem(ACTIVITY_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * True when the limit has passed since `last`. Unknown (null) is not idle: the watch starts
 * counting from now. A time in the future (clock changed) is not idle either.
 */
export function isIdle(last: number | null, now: number, limitMs = IDLE_LIMIT_MS): boolean {
  return last !== null && now - last >= limitMs;
}

/** Login page address after an idle sign-out; the page shows a notice for `reason=idle`. */
export function idleLoginUrl(base: string, next = 'account.html'): string {
  return `${base}login.html?reason=idle&next=${encodeURIComponent(next)}`;
}

export interface IdleWatchOptions {
  /** Called once, when the limit has passed (also right away if it already has). */
  onIdle: () => void;
  limitMs?: number;
  storage?: Store | null;
  now?: () => number;
  target?: Window;
}

/**
 * Watches for activity and calls `onIdle` after `limitMs` without any, in any tab.
 * Returns a function that stops watching.
 */
export function watchIdle({
  onIdle,
  limitMs = IDLE_LIMIT_MS,
  storage = safeStorage(),
  now = Date.now,
  target = window,
}: IdleWatchOptions): () => void {
  let done = false;
  let local = readLastActivity(storage);
  let written = 0;

  const last = () => Math.max(readLastActivity(storage) ?? 0, local ?? 0) || null;

  const stop = () => {
    done = true;
    target.clearInterval(timer);
    for (const type of ACTIVITY_EVENTS) target.removeEventListener(type, onActivity, true);
    target.removeEventListener('focus', check);
    target.removeEventListener('pageshow', check);
    target.document.removeEventListener('visibilitychange', check);
  };

  function check(): boolean {
    if (done) return true;
    if (!isIdle(last(), now(), limitMs)) return false;
    stop();
    onIdle();
    return true;
  }

  function onActivity(): void {
    const t = now();
    // A tab woken after the limit must not count the first touch as activity.
    if (t - (local ?? 0) >= 1_000 && check()) return;
    local = t;
    if (t - written >= WRITE_EVERY_MS) {
      written = t;
      markActivity(storage, t);
    }
  }

  const timer = target.setInterval(check, CHECK_EVERY_MS);
  if (check()) return stop;
  if (local === null) {
    local = now();
    written = local;
    markActivity(storage, local);
  }
  for (const type of ACTIVITY_EVENTS)
    target.addEventListener(type, onActivity, { capture: true, passive: true });
  target.addEventListener('focus', check);
  target.addEventListener('pageshow', check);
  target.document.addEventListener('visibilitychange', check);
  return stop;
}
