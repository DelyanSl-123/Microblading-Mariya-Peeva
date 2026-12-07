/** Turns Supabase Auth / PostgREST errors into short Bulgarian messages for the forms. */

export interface AuthLikeError {
  code?: string | undefined;
  status?: number | undefined;
  message?: string | undefined;
  name?: string | undefined;
}

const BY_CODE: Record<string, string> = {
  invalid_credentials: 'Грешен имейл или парола.',
  email_not_confirmed:
    'Имейлът още не е потвърден. Отвори линка, който ти изпратихме при регистрацията.',
  user_already_exists: 'Вече има профил с този имейл. Влез или възстанови паролата си.',
  email_exists: 'Вече има профил с този имейл. Влез или възстанови паролата си.',
  weak_password:
    'Паролата е твърде слаба: нужни са поне 8 символа с малка и главна латинска буква, цифра и символ.',
  same_password: 'Новата парола трябва да е различна от старата.',
  email_address_invalid: 'Този имейл адрес не се приема. Опитай с друг.',
  over_email_send_rate_limit:
    'Изпратихме твърде много имейли за кратко време. Опитай отново след малко.',
  over_request_rate_limit: 'Твърде много опити. Изчакай малко и опитай отново.',
  signup_disabled: 'Регистрацията временно е спряна. Обади ни се, за да запазиш час.',
  email_provider_disabled: 'Регистрацията временно е спряна. Обади ни се, за да запазиш час.',
  session_not_found: 'Сесията ти е изтекла. Влез отново.',
  session_expired: 'Сесията ти е изтекла. Влез отново.',
  otp_expired: 'Линкът е изтекъл или вече е използван. Поискай нов.',
  // Two-factor sign-in (Google Authenticator)
  mfa_verification_failed:
    'Грешен код. Въведи кода, който се вижда в момента в Google Authenticator.',
  mfa_verification_rejected:
    'Грешен код. Въведи кода, който се вижда в момента в Google Authenticator.',
  mfa_challenge_expired: 'Кодът изтече. Въведи новия код от приложението.',
  mfa_factor_not_found: 'Двуфакторният вход не е намерен. Влез отново.',
  insufficient_aal: 'Нужен е код от Google Authenticator. Влез отново.',
  mfa_totp_enroll_not_enabled:
    'Двуфакторният вход е изключен в Supabase. Включи TOTP (Authentication → Multi-Factor).',
  mfa_totp_verify_not_enabled:
    'Двуфакторният вход е изключен в Supabase. Включи TOTP (Authentication → Multi-Factor).',
  too_many_enrolled_mfa_factors:
    'Има твърде много настроени устройства. Премахни старите в Supabase и опитай отново.',
  mfa_factor_name_conflict: 'Опитай отново след няколко секунди.',
  // PostgREST / Postgres
  '23514': 'Някое от полетата не е във валиден формат.',
  '42501': 'Нямаш права за това действие.',
};

export const GENERIC_ERROR = 'Нещо се обърка. Опитай отново след малко.';
export const NETWORK_ERROR = 'Няма връзка със сървъра. Провери интернета си и опитай отново.';

export function authErrorMessage(error: AuthLikeError | null | undefined): string {
  if (!error) return GENERIC_ERROR;
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code]!;
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return NETWORK_ERROR;
  if (error.status === 429) return BY_CODE.over_request_rate_limit!;
  return GENERIC_ERROR;
}

/**
 * Errors that Supabase puts in the URL hash when an e-mail link fails,
 * e.g. #error=access_denied&error_code=otp_expired&error_description=…
 */
export function errorFromUrlHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('error') && !params.has('error_code')) return null;
  return authErrorMessage({ code: params.get('error_code') ?? undefined });
}
