import { beforeEach, describe, expect, it } from 'vitest';
import { hasStoredSession, initAccountLink } from '../src/modules/account-link.ts';
import { AUTH_STORAGE_KEY } from '../src/lib/auth-storage.ts';

const store = (value: string | null) => ({ getItem: () => value });

describe('hasStoredSession', () => {
  it('is true only for a stored session with a refresh token', () => {
    expect(hasStoredSession(store(JSON.stringify({ refresh_token: 'r' })))).toBe(true);
    expect(hasStoredSession(store(JSON.stringify({ refresh_token: '' })))).toBe(false);
    expect(hasStoredSession(store('{not json'))).toBe(false);
    expect(hasStoredSession(store(null))).toBe(false);
    expect(hasStoredSession(null)).toBe(false);
  });
  it('survives a storage that throws', () => {
    expect(
      hasStoredSession({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBe(false);
  });
});

describe('initAccountLink', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML =
      '<a data-account-link href="#"><span data-account-label>Вход</span></a>';
  });

  it('points to the login page when signed out', () => {
    initAccountLink();
    const link = document.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/login.html');
    expect(link.getAttribute('aria-label')).toBe('Вход');
  });

  it('points to the account page when a session is stored', () => {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ refresh_token: 'r' }));
    initAccountLink();
    const link = document.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/account.html');
    expect(link.textContent).toBe('Моят профил');
    expect(link.dataset.state).toBe('in');
  });
});
