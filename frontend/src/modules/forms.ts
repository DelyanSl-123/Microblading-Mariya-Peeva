/** Small helpers shared by the account forms: field errors, status line and busy state. */
import { passwordChecks, type FieldErrors } from './auth-validate.ts';

export function fieldValue(form: HTMLFormElement, name: string): string {
  const el = form.elements.namedItem(name);
  return el instanceof HTMLInputElement ? el.value : '';
}

export function fieldChecked(form: HTMLFormElement, name: string): boolean {
  const el = form.elements.namedItem(name);
  return el instanceof HTMLInputElement && el.checked;
}

/** Shows errors next to fields, marks them aria-invalid and focuses the first invalid one. */
export function showFieldErrors(form: HTMLFormElement, errors: FieldErrors): boolean {
  let first: HTMLElement | null = null;
  form.querySelectorAll<HTMLElement>('[data-error-for]').forEach((slot) => {
    const name = slot.dataset.errorFor!;
    const message = errors[name] ?? '';
    slot.textContent = message;
    const input = form.elements.namedItem(name);
    if (input instanceof HTMLInputElement) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      if (message && !first) first = input;
    }
  });
  (first as HTMLElement | null)?.focus();
  return Object.keys(errors).length === 0;
}

/** Clears a field's error as soon as the user edits it. */
export function clearErrorOnInput(form: HTMLFormElement): void {
  form.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    if (!input.name || input.getAttribute('aria-invalid') !== 'true') return;
    input.removeAttribute('aria-invalid');
    const slot = form.querySelector(`[data-error-for="${input.name}"]`);
    if (slot) slot.textContent = '';
  });
}

export type StatusKind = 'error' | 'success' | 'info';

export function setStatus(
  form: HTMLFormElement,
  message: string,
  kind: StatusKind = 'error',
): void {
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  if (!status) return;
  status.dataset.kind = kind;
  status.textContent = message;
}

export function setBusy(form: HTMLFormElement, busy: boolean): void {
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
  if (!submit) return;
  submit.disabled = busy;
  submit.setAttribute('aria-busy', String(busy));
  const label = submit.querySelector<HTMLElement>('[data-label]');
  if (label) {
    label.dataset.idle ??= label.textContent ?? '';
    label.textContent = busy ? (submit.dataset.busyLabel ?? 'Моля, изчакай…') : label.dataset.idle;
  }
}

/** Show/hide password buttons: <button data-toggle-password="input-id">. */
export function initPasswordToggles(root: ParentNode = document): void {
  root.querySelectorAll<HTMLButtonElement>('[data-toggle-password]').forEach((btn) => {
    const input = document.getElementById(btn.dataset.togglePassword!) as HTMLInputElement | null;
    if (!input) return;
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Скрий паролата' : 'Покажи паролата');
    });
  });
}

/** Live password checklist: <ul data-password-rules="input-id"><li data-rule="lower">…</li></ul>. */
export function initPasswordRules(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-password-rules]').forEach((list) => {
    const input = document.getElementById(list.dataset.passwordRules!) as HTMLInputElement | null;
    if (!input) return;
    const update = () => {
      const checks = passwordChecks(input.value);
      list.querySelectorAll<HTMLElement>('[data-rule]').forEach((item) => {
        const ok = checks[item.dataset.rule as keyof typeof checks] ?? false;
        item.dataset.ok = String(ok);
        const state = item.querySelector('[data-rule-state]');
        if (state) state.textContent = ok ? ': изпълнено' : ': липсва';
      });
    };
    input.addEventListener('input', update);
    update();
  });
}
