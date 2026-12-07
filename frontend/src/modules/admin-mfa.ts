/**
 * Two-factor sign-in with Google Authenticator (TOTP, Supabase Auth MFA) for the admin:
 * - the code step after the password (login page, or the admin page when the session has only
 *   the password);
 * - the one-time setup (QR code or setup key, then the first code), required for the admin;
 * - "Защита" tab: status and "Смени телефона" (set up a new phone, then the old one is removed).
 * The database itself refuses admin changes without the code (public.is_admin() needs aal2).
 */
import type { Factor, SupabaseClient } from '@supabase/supabase-js';
import { authErrorMessage } from '../lib/auth-errors.ts';
import {
  factorDate,
  factorName,
  formatSecret,
  MFA_ISSUER,
  normalizeTotpCode,
  qrImageSrc,
  totpCodeError,
  verifiedTotpFactors,
} from '../lib/mfa.ts';
import { clearErrorOnInput, fieldValue, setBusy, setStatus, showFieldErrors } from './forms.ts';

/** Errors that mean "this code is wrong" (shown at the field, the admin just types again). */
const CODE_ERRORS = new Set(['mfa_verification_failed', 'mfa_verification_rejected']);

/**
 * Checks the code in `form` (input name="code") for `factorId`. Resolves true once Supabase has
 * accepted it; the session is then aal2. On a wrong code the error stays at the field.
 */
export async function submitCode(
  supabase: SupabaseClient,
  form: HTMLFormElement,
  factorId: string,
): Promise<boolean> {
  setStatus(form, '');
  const raw = fieldValue(form, 'code');
  const fieldError = totpCodeError(raw);
  if (!showFieldErrors(form, fieldError ? { code: fieldError } : {})) return false;

  setBusy(form, true);
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: normalizeTotpCode(raw),
  });
  setBusy(form, false);
  if (!error) return true;
  if (error.code && CODE_ERRORS.has(error.code)) {
    showFieldErrors(form, { code: authErrorMessage(error) });
    const input = form.elements.namedItem('code');
    if (input instanceof HTMLInputElement) input.select();
  } else setStatus(form, authErrorMessage(error));
  return false;
}

/** Waits until the code in the form is accepted for `factorId`. */
export function codeStep(
  supabase: SupabaseClient,
  form: HTMLFormElement,
  factorId: string,
): Promise<void> {
  clearErrorOnInput(form);
  form.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled = false;
  return new Promise((resolve) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (await submitCode(supabase, form, factorId)) resolve();
    });
  });
}

/** Removes half-finished setups (scanned but never confirmed), so they do not pile up. */
async function dropUnverified(supabase: SupabaseClient, factors: readonly Factor[]) {
  for (const f of factors)
    if (f.factor_type === 'totp' && f.status !== 'verified')
      await supabase.auth.mfa.unenroll({ factorId: f.id });
}

let enrollCount = 0;

/**
 * Fills a copy of <template id="mfa-enroll-template"> into `host`: QR code, setup key and the
 * first code. Resolves with the new factor's id once it is confirmed (the session is then aal2).
 * `onCancel` adds a "Отказ" button (used by "Смени телефона").
 */
export async function enrollStep(
  supabase: SupabaseClient,
  host: HTMLElement,
  factors: readonly Factor[],
  onCancel?: () => void,
): Promise<string | null> {
  const template = document.getElementById('mfa-enroll-template') as HTMLTemplateElement | null;
  if (!template) return null;
  host.replaceChildren(template.content.cloneNode(true));
  // Unique ids per copy, so labels and error messages stay linked.
  const suffix = `-${++enrollCount}`;
  host.querySelectorAll<HTMLElement>('[id]').forEach((el) => (el.id += suffix));
  host.querySelectorAll<HTMLElement>('[for]').forEach((el) => {
    el.setAttribute('for', el.getAttribute('for')! + suffix);
  });
  host.querySelectorAll<HTMLElement>('[aria-describedby]').forEach((el) => {
    el.setAttribute(
      'aria-describedby',
      el
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => id + suffix)
        .join(' '),
    );
  });

  const form = host.querySelector<HTMLFormElement>('form[data-mfa-enroll]')!;
  const qr = host.querySelector<HTMLImageElement>('[data-mfa-qr]')!;
  const secretEl = host.querySelector<HTMLElement>('[data-mfa-secret]')!;
  const copy = host.querySelector<HTMLButtonElement>('[data-mfa-copy]')!;
  const cancel = host.querySelector<HTMLButtonElement>('[data-mfa-cancel]');
  if (cancel) {
    cancel.hidden = !onCancel;
    cancel.addEventListener('click', () => onCancel?.());
  }
  clearErrorOnInput(form);

  await dropUnverified(supabase, factors);
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    issuer: MFA_ISSUER,
    friendlyName: factorName(),
  });
  if (error || !data) {
    setStatus(form, authErrorMessage(error));
    return null;
  }
  const src = qrImageSrc(data.totp.qr_code);
  if (src) {
    qr.src = src;
    qr.hidden = false;
  }
  host.querySelector('[data-mfa-qr-wait]')?.remove();
  secretEl.textContent = formatSecret(data.totp.secret);
  copy.hidden = !navigator.clipboard;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(data.totp.secret);
      copy.querySelector('[data-label]')!.textContent = 'Копиран';
    } catch {
      /* clipboard refused: the key is on screen to type */
    }
  });

  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  submit.disabled = false;
  return new Promise((resolve) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (await submitCode(supabase, form, data.id)) resolve(data.id);
    });
  });
}

/** "Защита" tab: shows since when the code is on and lets the admin move it to a new phone. */
export function initSecurityPanel(supabase: SupabaseClient, factors: readonly Factor[]): void {
  const panel = document.querySelector<HTMLElement>('[data-admin-security]');
  if (!panel) return;
  const status = panel.querySelector<HTMLElement>('[data-mfa-status]')!;
  const since = panel.querySelector<HTMLElement>('[data-slot="mfa-since"]')!;
  const change = panel.querySelector<HTMLButtonElement>('[data-mfa-change]')!;
  const host = panel.querySelector<HTMLElement>('[data-mfa-change-host]')!;
  const done = panel.querySelector<HTMLElement>('[data-mfa-done]')!;
  let current = verifiedTotpFactors(factors) as Factor[];

  const showStatus = () => {
    const date = factorDate(current.at(-1)?.created_at);
    since.textContent = date ? ` от ${date}` : '';
  };
  showStatus();

  change.addEventListener('click', async () => {
    change.hidden = true;
    status.hidden = true;
    done.hidden = true;
    host.hidden = false;
    const close = () => {
      host.replaceChildren();
      host.hidden = true;
      change.hidden = false;
      status.hidden = false;
      change.focus();
    };
    const { data } = await supabase.auth.mfa.listFactors();
    const all = (data?.all ?? factors) as Factor[];
    const newId = await enrollStep(supabase, host, all, close);
    if (!newId) return;
    // The new phone works: the old ones stop working (the session is aal2, so this is allowed).
    for (const old of verifiedTotpFactors(all))
      if (old.id !== newId) await supabase.auth.mfa.unenroll({ factorId: old.id });
    const fresh = await supabase.auth.mfa.listFactors();
    current = (fresh.data?.totp ?? []) as Factor[];
    showStatus();
    close();
    done.hidden = false;
    done.focus();
  });
}
