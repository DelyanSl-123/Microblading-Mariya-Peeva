export type Theme = 'light' | 'dark';
const STORAGE_KEY = 'theme';

export function readStoredTheme(storage: Pick<Storage, 'getItem'> | null): Theme | null {
  try {
    const v = storage?.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

/** Stored choice wins; otherwise follow the operating system. */
export function resolveTheme(stored: Theme | null, systemPrefersDark: boolean): Theme {
  return stored ?? (systemPrefersDark ? 'dark' : 'light');
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function initTheme(root: Document = document): void {
  const toggle = root.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const html = root.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  const apply = (theme: Theme) => {
    html.setAttribute('data-theme', theme);
    toggle?.setAttribute('aria-pressed', String(theme === 'dark'));
  };

  apply(resolveTheme(readStoredTheme(safeStorage()), media.matches));

  toggle?.addEventListener('click', () => {
    const next: Theme = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(next);
    try {
      safeStorage()?.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  });

  media.addEventListener('change', (e) => {
    if (!readStoredTheme(safeStorage())) apply(e.matches ? 'dark' : 'light');
  });
}
