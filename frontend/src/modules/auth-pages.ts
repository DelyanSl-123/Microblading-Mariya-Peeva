/**
 * Controllers for the account pages. All data access goes through Supabase with the public
 * (publishable) key; what a user may read or change is enforced by RLS in the database.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, isSupabaseEnabled } from '../lib/supabase.ts';
import { authErrorMessage, errorFromUrlHash, GENERIC_ERROR } from '../lib/auth-errors.ts';
import {
  normalizeEmail,
  normalizeName,
  normalizePhone,
  safeNextPath,
  validateForgot,
  validateLogin,
  validateNewPassword,
  validateProfile,
  validateRegister,
} from './auth-validate.ts';
import {
  clearErrorOnInput,
  fieldChecked,
  fieldValue,
  initPasswordRules,
  initPasswordToggles,
  setBusy,
  setStatus,
  showFieldErrors,
} from './forms.ts';
import { initAdminSchedule } from './account-bookings.ts';
import { initAdminProcedures } from './account-procedures.ts';
import { initAdminVouchers } from './account-vouchers.ts';
import { initClientCare } from './account-care.ts';

export type AuthPage = 'login' | 'register' | 'forgot' | 'reset' | 'account';

const BASE = import.meta.env.BASE_URL;
const pageUrl = (path: string) => `${BASE}${path}`;
/** Absolute URL for links in Supabase e-mails (must be in the project's Redirect URLs list). */
const absoluteUrl = (path: string) => new URL(pageUrl(path), window.location.origin).href;

function show(el: Element | null, visible: boolean): void {
  if (el instanceof HTMLElement) el.hidden = !visible;
}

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
    disableForms('Профилите все още не са активирани. Дотогава можеш да запазиш час по телефона.');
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
    case 'register':
      return initRegister(supabase);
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
  else if (params.get('registered') === '1')
    setStatus(form, 'Профилът е потвърден. Можеш да влезеш.', 'success');
  else if (params.get('reset') === '1')
    setStatus(form, 'Паролата е сменена. Влез с новата парола.', 'success');

  const resend = document.querySelector<HTMLButtonElement>('[data-resend-confirmation]');

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    show(resend, false);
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
      if (error.code === 'email_not_confirmed') show(resend, true);
      return;
    }
    window.location.assign(pageUrl(next));
  });

  resend?.addEventListener('click', async () => {
    resend.disabled = true;
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: normalizeEmail(fieldValue(form, 'email')),
      options: { emailRedirectTo: absoluteUrl('login.html?registered=1') },
    });
    resend.disabled = false;
    if (error) setStatus(form, authErrorMessage(error));
    else {
      show(resend, false);
      setStatus(form, 'Изпратихме ти нов линк за потвърждение. Провери пощата си.', 'success');
    }
  });
}

// ---------------------------------------------------------------------------------- register

function initRegister(supabase: SupabaseClient): void {
  const form = formOf('register');
  if (!form) return;

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    const values = {
      fullName: fieldValue(form, 'fullName'),
      email: fieldValue(form, 'email'),
      phone: fieldValue(form, 'phone'),
      password: fieldValue(form, 'password'),
      passwordConfirm: fieldValue(form, 'passwordConfirm'),
      consent: fieldChecked(form, 'consent'),
    };
    if (!showFieldErrors(form, validateRegister(values))) return;

    setBusy(form, true);
    const email = normalizeEmail(values.email);
    const { data, error } = await supabase.auth.signUp({
      email,
      password: values.password,
      options: {
        // Only name and phone are read by the database trigger; the role is always "client".
        data: { full_name: normalizeName(values.fullName), phone: normalizePhone(values.phone) },
        emailRedirectTo: absoluteUrl('login.html?registered=1'),
      },
    });
    setBusy(form, false);
    if (error) {
      setStatus(form, authErrorMessage(error));
      return;
    }
    if (data.session) {
      // E-mail confirmation is switched off in the project: the user is signed in already.
      window.location.assign(pageUrl('account.html'));
      return;
    }
    // Same message whether or not the e-mail was already registered (no account enumeration).
    showPanel('[data-view="check-email"]', { email });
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

interface Profile {
  full_name: string;
  phone: string | null;
  role: 'client' | 'admin';
}

async function initAccount(supabase: SupabaseClient): Promise<void> {
  const hash = window.location.hash;
  if (errorFromUrlHash(hash)) {
    window.location.replace(`${pageUrl('login.html')}${hash}`);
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

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('full_name, phone, role')
    .eq('id', user.id)
    .single<Profile>();

  const view = document.querySelector<HTMLElement>('[data-view="profile"]');
  const form = formOf('profile');
  if (!view || !form) return;

  const setText = (slot: string, value: string) => {
    const el = view.querySelector(`[data-slot="${slot}"]`);
    if (el) el.textContent = value;
  };
  setText('email', user.email ?? '');
  setText(
    'greeting',
    profile?.full_name ? `Здравей, ${profile.full_name.split(' ')[0]}!` : 'Здравей!',
  );
  const isAdmin = profile?.role === 'admin';
  setText('role', isAdmin ? 'Администратор' : 'Клиент');
  view.dataset.role = isAdmin ? 'admin' : 'client';
  show(view.querySelector('[data-admin-only]'), isAdmin);

  const fullName = form.elements.namedItem('fullName') as HTMLInputElement;
  const phone = form.elements.namedItem('phone') as HTMLInputElement;
  fullName.value = profile?.full_name ?? '';
  phone.value = profile?.phone ?? '';

  document.querySelectorAll<HTMLElement>('[data-auth-view]').forEach((v) => (v.hidden = true));
  view.hidden = false;
  if (error) setStatus(form, GENERIC_ERROR);
  // The admin manages the schedule and the carried-out procedures; a client sees her bookings,
  // history, correction reminder and preferences.
  void (isAdmin
    ? Promise.all([
        initAdminSchedule(supabase),
        initAdminProcedures(supabase),
        initAdminVouchers(supabase),
      ])
    : initClientCare(supabase, user.id));

  form.addEventListener('submit', async () => {
    setStatus(form, '');
    const values = { fullName: fullName.value, phone: phone.value };
    if (!showFieldErrors(form, validateProfile(values))) return;
    setBusy(form, true);
    const { error: saveError } = await supabase
      .from('profiles')
      .update({
        full_name: normalizeName(values.fullName),
        phone: normalizePhone(values.phone) || null,
      })
      .eq('id', user.id);
    setBusy(form, false);
    if (saveError) {
      setStatus(form, authErrorMessage(saveError));
      return;
    }
    setText('greeting', `Здравей, ${normalizeName(values.fullName).split(' ')[0]}!`);
    setStatus(form, 'Промените са запазени.', 'success');
  });

  document.querySelector('[data-sign-out]')?.addEventListener('click', async () => {
    await supabase.auth.signOut({ scope: 'local' });
    window.location.assign(BASE);
  });
}
