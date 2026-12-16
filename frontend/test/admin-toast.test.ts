// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOAST_SUCCESS_MS, initAdminToast, type AdminToasts } from '../src/modules/admin-toast';
import { setStatusLine } from '../src/modules/admin-ui';

const tick = () => new Promise((r) => setTimeout(r, 0));
const toasts = () =>
  [...document.querySelectorAll<HTMLElement>('.toast')].map((t) => [
    t.dataset.kind,
    t.querySelector('.toast__text')?.textContent,
  ]);

describe('admin messages as bubbles at the top', () => {
  let api: AdminToasts;
  let status: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML =
      '<div data-admin><p class="form-status" role="status" data-form-status></p></div>';
    status = document.querySelector('.form-status')!;
    api = initAdminToast(document.querySelector('[data-admin]')!);
  });
  afterEach(() => {
    api.stop();
    vi.useRealTimers();
  });

  it('shows a success message in a bubble and hides the line', async () => {
    setStatusLine(status, 'Процедурите са запазени.', 'success');
    await tick();
    expect(toasts()).toEqual([['success', 'Процедурите са запазени.']]);
    expect(status.classList.contains('is-toasted')).toBe(true);
    expect(document.querySelector('.toast-stack [role="status"] .toast')).not.toBeNull();
  });

  it('shows an error in the same place, announced as an alert, until it is closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setStatusLine(status, 'Няма връзка със сървъра.', 'error');
    await vi.waitFor(() => expect(toasts()).toEqual([['error', 'Няма връзка със сървъра.']]));
    expect(document.querySelector('.toast-stack [role="alert"] .toast')).not.toBeNull();
    vi.advanceTimersByTime(TOAST_SUCCESS_MS * 3);
    expect(toasts()).toHaveLength(1);
    document.querySelector<HTMLButtonElement>('.toast__close')!.click();
    expect(toasts()).toEqual([]);
  });

  it('a success bubble closes itself', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setStatusLine(status, 'Запазено.', 'success');
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));
    vi.advanceTimersByTime(TOAST_SUCCESS_MS + 10);
    expect(toasts()).toEqual([]);
  });

  it('"info" lines ("Запазвам…") stay in place, without a bubble', async () => {
    setStatusLine(status, 'Запазено.', 'success');
    await tick();
    setStatusLine(status, 'Запазвам…', 'info');
    await tick();
    expect(status.classList.contains('is-toasted')).toBe(false);
    expect(toasts()).toEqual([['success', 'Запазено.']]);
  });

  it('a new text of the same line replaces its bubble; the same text again shows it afresh', async () => {
    setStatusLine(status, 'Запазено.', 'success');
    await tick();
    setStatusLine(status, 'Грешка при запис.', 'error');
    await tick();
    expect(toasts()).toEqual([['error', 'Грешка при запис.']]);
    setStatusLine(status, 'Грешка при запис.', 'error');
    await tick();
    expect(toasts()).toEqual([['error', 'Грешка при запис.']]);
  });

  it('also a message line added later (e.g. inside a history entry), at most 3 bubbles', async () => {
    const box = document.querySelector('[data-admin]')!;
    for (const n of [1, 2, 3, 4]) {
      const p = document.createElement('p');
      p.className = 'form-status';
      p.dataset.kind = 'error';
      p.textContent = `Грешка ${n}`;
      box.append(p);
    }
    await tick();
    expect(toasts().map((t) => t[1])).toEqual(['Грешка 2', 'Грешка 3', 'Грешка 4']);
  });
});
