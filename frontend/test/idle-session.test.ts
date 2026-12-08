import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_KEY,
  IDLE_LIMIT_MS,
  idleLoginUrl,
  isIdle,
  readLastActivity,
  watchIdle,
} from '../src/lib/idle-session';
import { signOutStored } from '../src/lib/admin-session';

const MIN = 60_000;

describe('isIdle', () => {
  it('is idle from exactly 30 minutes without activity', () => {
    expect(IDLE_LIMIT_MS).toBe(30 * MIN);
    expect(isIdle(1, 30 * MIN, 30 * MIN)).toBe(false);
    expect(isIdle(1, 30 * MIN + 1)).toBe(true);
    expect(isIdle(1_000, 1_000 + 29 * MIN + 59_999)).toBe(false);
  });
  it('unknown or future activity is not idle', () => {
    expect(isIdle(null, 10 * 60 * MIN)).toBe(false);
    expect(isIdle(5 * MIN, 0)).toBe(false);
  });
});

describe('readLastActivity', () => {
  it.each([null, '', 'abc', '-5', '0', 'NaN'])('ignores %s', (value) => {
    expect(readLastActivity({ getItem: () => value, setItem() {}, removeItem() {} })).toBeNull();
  });
  it('reads a stored time and survives blocked storage', () => {
    expect(readLastActivity({ getItem: () => '1234', setItem() {}, removeItem() {} })).toBe(1234);
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem() {},
      removeItem() {},
    };
    expect(readLastActivity(blocked)).toBeNull();
  });
});

describe('idleLoginUrl', () => {
  it('points to the login page with the idle reason', () => {
    expect(idleLoginUrl('/Microblading-Mariya-Peeva/')).toBe(
      '/Microblading-Mariya-Peeva/login.html?reason=idle&next=account.html',
    );
  });
});

describe('watchIdle', () => {
  let t = 0;
  const now = () => t;
  beforeEach(() => {
    vi.useFakeTimers();
    t = 1_800_000_000_000;
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  const advance = (ms: number) => {
    t += ms;
    vi.advanceTimersByTime(ms);
  };

  it('starts counting now when nothing is stored, and signs out after 30 minutes', () => {
    const onIdle = vi.fn();
    const stop = watchIdle({ onIdle, now });
    expect(localStorage.getItem(ACTIVITY_KEY)).toBe(String(t));
    advance(29 * MIN);
    expect(onIdle).not.toHaveBeenCalled();
    advance(MIN);
    expect(onIdle).toHaveBeenCalledTimes(1);
    advance(10 * MIN);
    expect(onIdle).toHaveBeenCalledTimes(1);
    stop();
  });

  it('activity (mouse, keys, scrolling) keeps the session and is shared', () => {
    const onIdle = vi.fn();
    const stop = watchIdle({ onIdle, now });
    advance(25 * MIN);
    window.dispatchEvent(new KeyboardEvent('keydown'));
    expect(localStorage.getItem(ACTIVITY_KEY)).toBe(String(t));
    advance(25 * MIN);
    window.dispatchEvent(new Event('scroll'));
    advance(25 * MIN);
    expect(onIdle).not.toHaveBeenCalled();
    advance(5 * MIN);
    expect(onIdle).toHaveBeenCalledTimes(1);
    stop();
  });

  it('activity in another tab (shared storage) keeps this tab signed in', () => {
    const onIdle = vi.fn();
    const stop = watchIdle({ onIdle, now });
    advance(20 * MIN);
    localStorage.setItem(ACTIVITY_KEY, String(t)); // the other tab
    advance(20 * MIN);
    expect(onIdle).not.toHaveBeenCalled();
    advance(10 * MIN);
    expect(onIdle).toHaveBeenCalledTimes(1);
    stop();
  });

  it('signs out at once when the page opens after 30 idle minutes', () => {
    localStorage.setItem(ACTIVITY_KEY, String(t - 31 * MIN));
    const onIdle = vi.fn();
    watchIdle({ onIdle, now });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('a tab that wakes after the limit does not count the first touch as activity', () => {
    const onIdle = vi.fn();
    const stop = watchIdle({ onIdle, now });
    t += 45 * MIN; // timers were frozen (sleeping computer)
    window.dispatchEvent(new Event('pointerdown'));
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(Number(localStorage.getItem(ACTIVITY_KEY))).toBeLessThan(t - 30 * MIN);
    stop();
  });

  it('checks when the tab becomes visible again', () => {
    const onIdle = vi.fn();
    const stop = watchIdle({ onIdle, now });
    t += 31 * MIN;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onIdle).toHaveBeenCalledTimes(1);
    stop();
  });

  it('stop() removes the timer and listeners', () => {
    const onIdle = vi.fn();
    const stop = watchIdle({ onIdle, now });
    stop();
    advance(60 * MIN);
    window.dispatchEvent(new Event('focus'));
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe('signOutStored', () => {
  const config = { url: 'https://x.supabase.co', key: 'sb_publishable_k' };
  beforeEach(() => localStorage.clear());

  it('ends the session on the server and removes it from the browser', async () => {
    localStorage.setItem(
      'mp-auth',
      JSON.stringify({ access_token: 'tok', expires_at: 2_000, user: { id: 'u' } }),
    );
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    await signOutStored(config, 'mp-auth', fetchImpl, 1_000_000);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://x.supabase.co/auth/v1/logout?scope=local',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );
    expect(localStorage.getItem('mp-auth')).toBeNull();
  });

  it('still removes the session when the server cannot be reached', async () => {
    localStorage.setItem(
      'mp-auth',
      JSON.stringify({ access_token: 'tok', expires_at: 2_000, user: { id: 'u' } }),
    );
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('offline');
    });
    await signOutStored(config, 'mp-auth', fetchImpl, 1_000_000);
    expect(localStorage.getItem('mp-auth')).toBeNull();
  });
});
