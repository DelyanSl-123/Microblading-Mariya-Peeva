/**
 * Admin "Парола": the signed-in admin changes the password. The current password is checked
 * first (signing in again with it), then the code from Google Authenticator (signing in again
 * drops the session to the password-only level, the code brings it back to aal2), then
 * Supabase Auth sets the new one and enforces its own rules (min 8, lower + upper + digit +
 * symbol) again.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { authErrorMessage } from '../lib/auth-errors.ts';
import { validateChangePassword } from './auth-validate.ts';
import { fieldValue, setBusy, setStatus, showFieldErrors } from './forms.ts';
import { normalizeTotpCode, totpCodeError } from '../lib/mfa.ts';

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
    const errors = validateChangePassword(values);
    const codeError = totpCodeError(fieldValue(form, 'code'));
    if (codeError) errors.code = codeError;
    if (!showFieldErrors(form, errors)) return;

    setBusy(form, true);
    const check = await supabase.auth.signInWithPassword({ email, password: values.current });
    if (check.error) {
      setBusy(form, false);
      if (check.error.code === 'invalid_credentials')
        showFieldErrors(form, { current: 'Текущата парола е грешна.' });
      else setStatus(form, authErrorMessage(check.error));
      return;
    }
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp[0];
    if (factor) {
      const mfa = await supabase.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: normalizeTotpCode(fieldValue(form, 'code')),
      });
      if (mfa.error) {
        setBusy(form, false);
        if (
          mfa.error.code === 'mfa_verification_failed' ||
          mfa.error.code === 'mfa_verification_rejected'
        )
          showFieldErrors(form, { code: authErrorMessage(mfa.error) });
        else setStatus(form, authErrorMessage(mfa.error));
        return;
      }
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
