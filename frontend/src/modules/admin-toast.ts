/**
 * Admin page: every success (green) and error (red) message is shown as a notification bubble at
 * the very top of the screen, so it is seen wherever the page is scrolled (Delyan, 16 Dec).
 *
 * The sections keep writing their messages into their own status lines (.form-status with
 * data-kind); this module watches those lines, shows each new success or error message in a
 * bubble and hides the line itself, so a message is shown and announced once. "Info" lines
 * ("Запазвам…") stay where they are. A success bubble closes itself after a few seconds; an
 * error stays until it is closed, so it can be read (or photographed) in peace.
 */

export const TOAST_SUCCESS_MS = 6000;
const MAX_TOASTS = 3;

type Kind = 'success' | 'error';

export interface AdminToasts {
  show(text: string, kind: Kind): void;
  stop(): void;
}

/** The bubbles themselves; also used by the booking form on the home page. */
export function createToasts(root: Document = document) {
  const stack = root.createElement('div');
  stack.className = 'toast-stack';
  stack.dataset.toastStack = '';
  // Live regions exist before anything is put in them, so screen readers announce the bubbles.
  const alerts = root.createElement('div');
  alerts.setAttribute('role', 'alert');
  alerts.className = 'toast-stack__list';
  const notes = root.createElement('div');
  notes.setAttribute('role', 'status');
  notes.className = 'toast-stack__list';
  stack.append(alerts, notes);
  root.body.append(stack);

  function show(text: string, kind: Kind) {
    const list = kind === 'error' ? alerts : notes;
    // The same message again (e.g. a second save): the old bubble goes, the new one is fresh.
    for (const old of stack.querySelectorAll<HTMLElement>('.toast'))
      if (old.dataset.text === text) old.remove();
    const toast = root.createElement('div');
    toast.className = `toast toast--${kind}`;
    toast.dataset.text = text;
    toast.dataset.kind = kind;
    const icon = root.createElement('span');
    icon.className = 'toast__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = kind === 'success' ? '✓' : '!';
    const message = root.createElement('p');
    message.className = 'toast__text';
    message.textContent = text;
    const close = root.createElement('button');
    close.type = 'button';
    close.className = 'toast__close';
    close.setAttribute('aria-label', 'Затвори съобщението');
    close.textContent = '×';
    close.addEventListener('click', () => toast.remove());
    toast.append(icon, message, close);
    list.append(toast);
    const all = stack.querySelectorAll('.toast');
    for (let i = 0; i < all.length - MAX_TOASTS; i++) all[i]!.remove();
    if (kind === 'success') {
      let timer = window.setTimeout(() => toast.remove(), TOAST_SUCCESS_MS);
      // Not while the pointer or the keyboard is on it.
      const hold = () => window.clearTimeout(timer);
      const resume = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => toast.remove(), TOAST_SUCCESS_MS);
      };
      toast.addEventListener('pointerenter', hold);
      toast.addEventListener('pointerleave', resume);
      toast.addEventListener('focusin', hold);
      toast.addEventListener('focusout', resume);
    }
  }

  /** Takes a message off the screen. */
  const hide = (text: string) =>
    stack.querySelector<HTMLElement>(`.toast[data-text="${CSS.escape(text)}"]`)?.remove();

  return { show, hide, remove: () => stack.remove() };
}

export function initAdminToast(scope: HTMLElement, root: Document = document): AdminToasts {
  const { show, hide, remove } = createToasts(root);

  const statusOf = (node: Node | null): HTMLElement | null => {
    const elNode = node instanceof Element ? node : (node?.parentElement ?? null);
    return elNode?.closest<HTMLElement>('.form-status') ?? null;
  };

  const observer = new MutationObserver((records) => {
    const touched = new Set<HTMLElement>();
    for (const r of records) {
      const own = statusOf(r.target);
      if (own) touched.add(own);
      for (const n of r.addedNodes) {
        if (!(n instanceof Element)) continue;
        if (n.matches('.form-status')) touched.add(n as HTMLElement);
        n.querySelectorAll<HTMLElement>('.form-status').forEach((s) => touched.add(s));
      }
    }
    for (const status of touched) {
      const kind = status.dataset.kind;
      const text = status.textContent?.trim() ?? '';
      if ((kind === 'success' || kind === 'error') && text) {
        status.classList.add('is-toasted');
        // An earlier text of this line may still be on screen (e.g. "Запазено" → error).
        const prev = status.dataset.toasted;
        if (prev && prev !== text) hide(prev);
        status.dataset.toasted = text;
        show(text, kind);
      } else {
        status.classList.remove('is-toasted');
        delete status.dataset.toasted;
      }
    }
  });
  observer.observe(scope, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-kind'],
  });

  return {
    show,
    stop: () => {
      observer.disconnect();
      remove();
    },
  };
}
