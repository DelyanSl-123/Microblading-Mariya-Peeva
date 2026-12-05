/**
 * Admin "Парола": the signed-in admin changes the password. The current password is checked
 * first (signing in again with it), then Supabase Auth sets the new one and enforces its own
 * rules (min 8, lower + upper + digit + symbol) again.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { authErrorMessage } from '../lib/auth-errors.ts';
import { validateChangePassword } from './auth-validate.ts';
import { fieldValue, setBusy, setStatus, showFieldErrors } from './forms.ts';

export function initAdminPassword(
  supabase: SupabaseClient,
  email: string,
  root: Document = document,
): void {
  const form = root.querySelector<HTMLFormElement>('form[data-change-password]');
  if (!form) return;
  // Hidden username field so password managers save the new password for the right account.
  const username = form.querySelector<HTMLInputElement>('[data-slot-email-input]');
  if (username) username.value = email;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setStatus(form, '');
    const values = {
      current: fieldValue(form, 'current'),
      password: fieldValue(form, 'password'),
      passwordConfirm: fieldValue(form, 'passwordConfirm'),
    };
    if (!showFieldErrors(form, validateChangePassword(values))) return;

    setBusy(form, true);
    const check = await supabase.auth.signInWithPassword({ email, password: values.current });
    if (check.error) {
      setBusy(form, false);
      if (check.error.code === 'invalid_credentials')
        showFieldErrors(form, { current: 'Текущата парола е грешна.' });
      else setStatus(form, authErrorMessage(check.error));
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: values.password });
    setBusy(form, false);
    if (error) {
      if (error.code === 'weak_password' || error.code === 'same_password')
        showFieldErrors(form, { password: authErrorMessage(error) });
      else setStatus(form, authErrorMessage(error));
      return;
    }
    form.reset();
    root.getElementById('pw-new')?.dispatchEvent(new Event('reset-rules'));
    setStatus(form, 'Паролата е сменена. Следващия път влизай с новата.', 'success');
  });
}
