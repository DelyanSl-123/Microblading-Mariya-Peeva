/**
 * Controllers for the admin pages (login, forgot/reset password, work days). There is no public
 * registration: accounts are created only for invited admins (see docs/supabase.md). All data access goes through Supabase with the public
 * (publishable) key; what a user may read or change is enforced by RLS in the database.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, isSupabaseEnabled } from '../lib/supabase.ts';
import { authErrorMessage, errorFromUrlHash } from '../lib/auth-errors.ts';
import {
  normalizeEmail,
  safeNextPath,
  validateForgot,
  validateLogin,
  validateNewPassword,
} from './auth-validate.ts';
import {
  clearErrorOnInput,
  fieldValue,
  initPasswordRules,
  initPasswordToggles,
  setBusy,
  setStatus,
  showFieldErrors,
} from './forms.ts';
import { initAdminWorkDays } from './admin-work-days.ts';

export type AuthPage = 'login' | 'forgot' | 'reset' | 'account';

const BASE = import.meta.env.BASE_URL;
const pageUrl = (path: string) => `${BASE}${path}`;
/** Absolute URL for links in Supabase e-mails (must be in the project's Redirect URLs list). */
const absoluteUrl = (path: string) => new URL(pageUrl(path), window.location.origin).href;

/** Swaps the form for a success panel and moves focus to it for screen readers. */
function showPanel(selector: string, text?: Record<string, string>): void {
  const panel = document.querySelector<HTMLElement>(selector);
  if (!panel) return;
  if (text)
    for (const [key, value] of Object.entries(text)) {
      const slot = panel.querySelector(`[data-slot="${key}"]`);
      if (slot) slot.textContent = value;
    }
  document.querySelectorAll<HTMLElement>('[data-auth-view]').forEach((v) => (v.hidden = true));
  panel.hidden = false;
  panel.focus();
}

function disableForms(message: string): void {
  document.querySelectorAll<HTMLFormElement>('form[data-auth-form]').forEach((form) => {
    setStatus(form, message, 'info');
    form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach((el) => {
      if (!el.hasAttribute('data-toggle-password')) el.disabled = true;
    });
  });
}

function formOf(name: string): HTMLFormElement | null {
  return document.querySelector<HTMLFormElement>(`form[data-auth-form="${name}"]`);
}

export async function initAuthPage(page: AuthPage): Promise<void> {
  initPasswordToggles();
  initPasswordRules();
  document.querySelectorAll<HTMLFormElement>('form[data-auth-form]').forEach(clearErrorOnInput);

  if (!isSupabaseEnabled) {
    disableForms('Входът все още не е активиран.');
    if (page === 'account') showPanel('[data-view="signed-out"]');
    return;
  }

  // Forms are handled here only; the submit buttons are enabled once the SDK is ready.
  document
    .querySelectorAll<HTMLFormElement>('form[data-auth-form]')
    .forEach((f) => f.addEventListener('submit', (e) => e.preventDefault()));

  const supabase = await getSupabase();
  if (!supabase) return;
  // Submit buttons ship disabled so nothing is posted before the page is ready.
  document
    .querySelectorAll<HTMLButtonElement>('form[data-auth-form] [type="submit"]')
    .forEach((b) => (b.disabled = false));

  switch (page) {
    case 'login':
      return initLogin(supabase);
    case 'forgot':
      return initForgot(supabase);
    case 'reset':
      return initReset(supabase);
    case 'account':
      return initAccount(supabase);
  }
}

// ------------------------------------------------------------------------------------- login

function initLogin(supabase: SupabaseClient): void {
  const form = formOf('login');
  if (!form) return;
  const params = new URLSearchParams(window.location.search);
  const next = safeNextPath(params.get('next')) ?? 'account.html';

  const linkError = errorFromUrlHash(window.location.hash);
  if (linkError) setStatus(form, linkError);
  else if (params.get('reset') === '1')
    setStatus(form, 'Паролата е сменена. Влез с новата парола.', 'success');

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    const values = { email: fieldValue(form, 'email'), password: fieldValue(form, 'password') };
    if (!showFieldErrors(form, validateLogin(values))) return;

    setBusy(form, true);
    const { error } = await supabase.auth.signInWithPassword({
      email: normalizeEmail(values.email),
      password: values.password,
    });
    setBusy(form, false);
    if (error) {
      setStatus(form, authErrorMessage(error));
      return;
    }
    window.location.assign(pageUrl(next));
  });
}

// ------------------------------------------------------------------------------------ forgot

function initForgot(supabase: SupabaseClient): void {
  const form = formOf('forgot');
  if (!form) return;

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    const values = { email: fieldValue(form, 'email') };
    if (!showFieldErrors(form, validateForgot(values))) return;

    setBusy(form, true);
    const email = normalizeEmail(values.email);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: absoluteUrl('reset-password.html'),
    });
    setBusy(form, false);
    if (error) {
      setStatus(form, authErrorMessage(error));
      return;
    }
    showPanel('[data-view="check-email"]', { email });
  });
}

// ------------------------------------------------------------------------------------- reset

async function initReset(supabase: SupabaseClient): Promise<void> {
  const form = formOf('reset');
  if (!form) return;

  const linkError = errorFromUrlHash(window.location.hash);
  // The SDK reads the recovery token from the link and signs the user in for this step.
  const { data } = await supabase.auth.getSession();
  if (linkError || !data.session) {
    showPanel('[data-view="invalid-link"]', linkError ? { reason: linkError } : undefined);
    return;
  }
  history.replaceState(null, '', window.location.pathname);

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    const values = {
      password: fieldValue(form, 'password'),
      passwordConfirm: fieldValue(form, 'passwordConfirm'),
    };
    if (!showFieldErrors(form, validateNewPassword(values))) return;

    setBusy(form, true);
    const { error } = await supabase.auth.updateUser({ password: values.password });
    if (error) {
      setBusy(form, false);
      setStatus(form, authErrorMessage(error));
      return;
    }
    await supabase.auth.signOut({ scope: 'local' });
    window.location.assign(pageUrl('login.html?reset=1'));
  });
}

// ----------------------------------------------------------------------------------- account

async function initAccount(supabase: SupabaseClient): Promise<void> {
  const hash = window.location.hash;
  if (errorFromUrlHash(hash)) {
    window.location.replace(`${pageUrl('login.html')}${hash}`);
    return;
  }

  document.querySelectorAll('[data-sign-out]').forEach((b) =>
    b.addEventListener('click', async () => {
      await supabase.auth.signOut({ scope: 'local' });
      window.location.assign(BASE);
    }),
  );

  // getUser() asks the Auth server, so a revoked or expired session is not trusted.
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userData?.user;
  if (userError || !user) {
    if (userError) await supabase.auth.signOut({ scope: 'local' });
    window.location.replace(`${pageUrl('login.html')}?next=account.html`);
    return;
  }

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle<{ role: 'client' | 'admin' }>();

  if (error || profile?.role !== 'admin') {
    // Old client accounts (from before phone-only booking) can sign in but see nothing.
    showPanel('[data-view="no-access"]');
    return;
  }

  const gate = document.querySelector<HTMLElement>('[data-auth-gate]');
  if (gate) gate.hidden = true;
  const email = document.querySelector('[data-admin-work-days] [data-slot="email"]');
  if (email) email.textContent = user.email ?? '';
  await initAdminWorkDays(supabase);
}
