/**
 * Controllers for the admin pages (login and work days). There is no public
 * registration: accounts are created only for invited admins (see docs/supabase.md). All data access goes through Supabase with the public
 * (publishable) key; what a user may read or change is enforced by RLS in the database.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, isSupabaseEnabled } from '../lib/supabase.ts';
import { authErrorMessage, errorFromUrlHash } from '../lib/auth-errors.ts';
import { normalizeEmail, safeNextPath, validateLogin } from './auth-validate.ts';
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
import { initAdminConsultations } from './admin-consultations.ts';
import { initAdminAppointments } from './admin-appointments.ts';
import { initAdminGoogle } from './admin-google.ts';
import { initAdminTabs } from './admin-tabs.ts';
import { initAdminPassword } from './admin-password.ts';
import { initContentEditors } from './admin-content.ts';
import { initAdminPhotos } from './admin-photos.ts';
import { initAdminHistory } from './admin-history.ts';
import { initAdminToast } from './admin-toast.ts';
import { parseSiteContent } from '../lib/site-content.ts';
import { contentErrorMessage } from '../lib/content-admin.ts';
import { supabaseConfig } from '../lib/supabase.ts';
import { aalFromToken, mfaStep, verifiedTotpFactors } from '../lib/mfa.ts';
import { codeStep, enrollStep, initSecurityPanel } from './admin-mfa.ts';
import { AUTH_STORAGE_KEY } from '../lib/auth-storage.ts';
import { parseStoredSession } from '../lib/admin-session.ts';
import {
  clearActivity,
  idleLoginUrl,
  isIdle,
  markActivity,
  readLastActivity,
  watchIdle,
} from '../lib/idle-session.ts';

export type AuthPage = 'login' | 'account';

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
    case 'account':
      return initAccount(supabase);
  }
}

// ------------------------------------------------------------------------------------- login

function initLogin(supabase: SupabaseClient): void {
  const form = formOf('login');
  if (!form) return;
  initSignOut(supabase);
  const params = new URLSearchParams(window.location.search);
  const next = safeNextPath(params.get('next')) ?? 'account.html';

  const linkError = errorFromUrlHash(window.location.hash);
  if (linkError) setStatus(form, linkError);
  const idleNotice = document.querySelector<HTMLElement>('[data-idle-notice]');
  if (idleNotice && params.get('reason') === 'idle') idleNotice.hidden = false;

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    const values = { email: fieldValue(form, 'email'), password: fieldValue(form, 'password') };
    if (!showFieldErrors(form, validateLogin(values))) return;

    setBusy(form, true);
    const { error } = await supabase.auth.signInWithPassword({
      email: normalizeEmail(values.email),
      password: values.password,
    });
    if (error) {
      setBusy(form, false);
      setStatus(form, authErrorMessage(error));
      return;
    }
    // Two-factor sign-in: with an authenticator app set up, the code comes next. Without one,
    // the admin page asks to set it up.
    const { data } = await supabase.auth.mfa.listFactors();
    const factor = data?.totp[0];
    setBusy(form, false);
    // The 30-minute idle limit counts from this sign-in, not from an old session.
    markActivity();
    if (!factor) {
      window.location.assign(pageUrl(next));
      return;
    }
    const codeForm = formOf('mfa');
    if (!codeForm) return;
    showPanel('[data-view="mfa"]');
    codeForm.querySelector<HTMLInputElement>('input[name="code"]')?.focus();
    await codeStep(supabase, codeForm, factor.id);
    markActivity();
    window.location.assign(pageUrl(next));
  });
}

function initSignOut(supabase: SupabaseClient): void {
  document.querySelectorAll('[data-sign-out]').forEach((b) =>
    b.addEventListener('click', async () => {
      await supabase.auth.signOut({ scope: 'local' });
      clearActivity();
      window.location.assign(BASE);
    }),
  );
}

// ----------------------------------------------------------------------------------- account

async function initAccount(supabase: SupabaseClient): Promise<void> {
  const hash = window.location.hash;
  if (errorFromUrlHash(hash)) {
    window.location.replace(`${pageUrl('login.html')}${hash}`);
    return;
  }

  initSignOut(supabase);

  // Back after more than 30 minutes without activity (closed tab, sleeping computer): the old
  // session is not continued, not even renewed.
  if (hasStoredSession() && isIdle(readLastActivity(), Date.now())) {
    await signOutIdle(supabase);
    return;
  }

  // getUser() asks the Auth server, so a revoked or expired session is not trusted.
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userData?.user;
  if (userError || !user) {
    if (userError) await supabase.auth.signOut({ scope: 'local' });
    window.location.replace(`${pageUrl('login.html')}?next=account.html`);
    return;
  }

  watchIdle({ onIdle: () => void signOutIdle(supabase) });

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

  // Two-factor sign-in is required for the admin: set it up once, then a code at every sign-in.
  // Without it the database refuses every admin change (public.is_admin() needs aal2).
  const { data: sessionData } = await supabase.auth.getSession();
  const factors = user.factors ?? [];
  const step = mfaStep(aalFromToken(sessionData.session?.access_token), factors);
  if (step === 'verify') {
    const codeForm = formOf('mfa');
    if (!codeForm) return;
    showPanel('[data-view="mfa-verify"]');
    codeForm.querySelector<HTMLInputElement>('input[name="code"]')?.focus();
    await codeStep(supabase, codeForm, verifiedTotpFactors(factors)[0]!.id);
  } else if (step === 'enroll') {
    showPanel('[data-view="mfa-enroll"]');
    const host = document.querySelector<HTMLElement>('[data-mfa-enroll-host]');
    if (!host || !(await enrollStep(supabase, host, factors))) return;
  }
  const fresh =
    step === 'ready' ? factors : ((await supabase.auth.getUser()).data.user?.factors ?? []);

  const gate = document.querySelector<HTMLElement>('[data-auth-gate]');
  if (gate) gate.hidden = true;
  const admin = document.querySelector<HTMLElement>('[data-admin]');
  if (admin) {
    admin.hidden = false;
    initAdminToast(admin);
  }
  const email = document.querySelector('[data-admin] [data-slot="email"]');
  if (email) email.textContent = user.email ?? '';
  initAdminTabs();
  initPasswordRules();
  initAdminPassword(supabase, user.email ?? '');
  initAdminHistory(supabase);
  initSecurityPanel(supabase, fresh);
  await Promise.all([
    initAdminWorkDays(supabase),
    initAdminConsultations(supabase),
    initAdminAppointments(supabase),
    initAdminGoogle(supabase),
    initContentAdmin(supabase),
  ]);
}

function hasStoredSession(): boolean {
  try {
    return parseStoredSession(window.localStorage.getItem(AUTH_STORAGE_KEY)) !== null;
  } catch {
    return false;
  }
}

/** Ends the session after 30 idle minutes and opens the login page with a notice. */
async function signOutIdle(supabase: SupabaseClient): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    /* offline */
  }
  // The SDK keeps the session when the server cannot be reached; it must go anyway.
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  clearActivity();
  window.location.replace(idleLoginUrl(BASE));
}

/** Photos, prices, "Коя съм аз" and FAQ: loaded once, then each part is edited on its own. */
async function initContentAdmin(supabase: SupabaseClient): Promise<void> {
  const { data, error } = await supabase.rpc('site_content');
  const content = error ? null : parseSiteContent(data);
  if (!content) {
    const message = `Съдържанието не можа да се зареди. ${contentErrorMessage(error ?? undefined)}`;
    document
      .querySelectorAll<HTMLElement>(
        '[data-admin-photos] [data-form-status], form[data-content-editor]',
      )
      .forEach((node) => {
        const target = node.matches('form') ? node.appendChild(document.createElement('p')) : node;
        target.className = 'form-status';
        target.dataset.kind = 'error';
        target.setAttribute('role', 'alert');
        target.textContent = message;
      });
    return;
  }
  initContentEditors(supabase, content);
  await initAdminPhotos(supabase, content.photos, supabaseConfig!.url);
}
