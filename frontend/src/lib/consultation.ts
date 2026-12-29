/**
 * Free consultation by photo: what the visitor's form (consultation.html) sends and what the
 * admin page shows. The rules are enforced by send_consultation() in the database
 * (supabase/migrations/*_consultations.sql); the checks here only give quick feedback.
 */
import type { SupabaseConfig } from './supabase-config.ts';

export const CONSULTATION_PAGE = 'consultation.html';
export const MESSAGE_MAX = 500;
/** Same limit as the database. */
export const PHOTO_MAX_BYTES = 512_000;

export class ConsultationError extends Error {}

/**
 * "0888 123 456", "00359 888…" → "+359888123456" (needed to open the Viber chat); null when it is
 * not a phone number. Mirrors public.normalize_phone().
 */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s().\-/]/g, '');
  let n = digits;
  if (digits.startsWith('00')) n = `+${digits.slice(2)}`;
  else if (/^0[1-9]\d{7,8}$/.test(digits)) n = `+359${digits.slice(1)}`;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
}

/** "+359888123456" → "+359 888 123 456"; other numbers stay as they are. */
export function displayPhone(phone: string): string {
  return phone.replace(/^\+359(\d{3})(\d{3})(\d{3})$/, '+359 $1 $2 $3');
}

export const viberChat = (phone: string): string =>
  `viber://chat?number=${encodeURIComponent(phone)}`;

export function phoneError(raw: string): string | null {
  if (!raw.trim()) return 'Въведи телефона, на който имаш Viber.';
  if (!normalizePhone(raw)) return 'Въведи валиден телефон, напр. 0888 123 456.';
  return null;
}

const CALL = 'Обади се или опитай пак по-късно.';
const MESSAGES: Record<string, string> = {
  invalid_phone: 'Телефонът не е валиден. Провери го и опитай отново.',
  invalid_photo: 'Снимката не можа да се приеме. Опитай с друга.',
  invalid_message: `Съобщението може да е най-много ${MESSAGE_MAX} знака.`,
  too_many_requests: `Вече получихме няколко запитвания от теб. ${CALL}`,
  consultations_full: `В момента не можем да приемем повече снимки. ${CALL}`,
};
const NETWORK = 'Няма връзка със сървъра. Провери интернета и опитай отново.';
const GENERIC = 'Снимката не можа да се изпрати. Опитай отново след малко.';

export interface ConsultationRequest {
  phone: string;
  /** JPEG as base64, without the "data:" prefix. */
  photo: string;
  message: string;
  procedure: string;
  /** Hidden field, filled in only by bots. */
  website: string;
}

/** Sends the request; throws ConsultationError with a text for the visitor when it fails. */
export async function sendConsultation(
  config: SupabaseConfig,
  request: ConsultationRequest,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/rest/v1/rpc/send_consultation`, {
      method: 'POST',
      headers: { apikey: config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_phone: request.phone,
        p_photo: request.photo,
        p_message: request.message,
        p_procedure: request.procedure,
        p_website: request.website,
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new ConsultationError(NETWORK);
  }
  if (res.ok) return;
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  throw new ConsultationError(MESSAGES[body?.message ?? ''] ?? GENERIC);
}

// ------------------------------------------------------------------------------ admin

export interface Consultation {
  id: number;
  createdAt: string;
  phone: string;
  message: string;
  procedure: string;
  handled: boolean;
  /** Opened by the admin; the dot in the menu is for the others. */
  seen: boolean;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The answer of admin_list_consultations(); broken rows are left out. */
export function parseConsultations(data: unknown): Consultation[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row: Record<string, unknown> | null) => {
    const phone = normalizePhone(text(row?.phone));
    if (!row || typeof row.id !== 'number' || !phone) return [];
    return [
      {
        id: row.id,
        createdAt: text(row.createdAt),
        phone,
        message: text(row.message),
        procedure: text(row.procedure),
        handled: row.handled === true,
        seen: row.seen !== false,
      },
    ];
  });
}

/** "1 ново" / "3 нови" */
export const newLabel = (n: number): string => (n === 1 ? '1 ново' : `${n} нови`);
