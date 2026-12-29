import { afterEach, describe, expect, it, vi } from 'vitest';
import { announceContentSaved, reloadOnReturn } from '../src/modules/reload-on-return';

const setVisibility = (state: DocumentVisibilityState) =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });

const pageshow = (persisted: boolean) => {
  const e = new Event('pageshow') as PageTransitionEvent;
  Object.defineProperty(e, 'persisted', { value: persisted });
  window.dispatchEvent(e);
};

describe('reloadOnReturn', () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    vi.useRealTimers();
    setVisibility('visible');
  });

  it('reloads when the page comes back from the back/forward cache', () => {
    const reload = vi.fn();
    stop = reloadOnReturn(reload);
    pageshow(false); // a normal load: the page already loads its content
    expect(reload).not.toHaveBeenCalled();
    pageshow(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads when the tab is shown again after a while, not on every quick switch', () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    stop = reloadOnReturn(reload, window, 30_000);
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(31_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).toHaveBeenCalledTimes(1);
    // right after a reload, another quick switch does nothing
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads at once when the admin saved something in the meantime', () => {
    const reload = vi.fn();
    stop = reloadOnReturn(reload);
    announceContentSaved();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).toHaveBeenCalledTimes(1);
    // the same save does not reload again
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads a page open next to the admin (storage event), for that key only', () => {
    const reload = vi.fn();
    stop = reloadOnReturn(reload);
    window.dispatchEvent(new StorageEvent('storage', { key: 'theme' }));
    expect(reload).not.toHaveBeenCalled();
    announceContentSaved();
    window.dispatchEvent(new StorageEvent('storage', { key: 'mp-content-saved' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stops listening', () => {
    const reload = vi.fn();
    reloadOnReturn(reload)();
    pageshow(true);
    announceContentSaved();
    window.dispatchEvent(new StorageEvent('storage', { key: 'mp-content-saved' }));
    expect(reload).not.toHaveBeenCalled();
  });
});
