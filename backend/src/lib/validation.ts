import { z } from 'zod';
import { SERVICE_IDS } from './services.ts';
import { SLOT_TIMES } from './slots.ts';

/** Collapses whitespace and strips control characters. */
export function cleanText(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalises a Bulgarian phone number to +359XXXXXXXXX, or returns null if invalid. */
export function normalizePhone(raw: string): string | null {
  const compact = raw.replace(/[\s\-().\/]/g, '');
  let national: string;
  if (compact.startsWith('+359')) national = compact.slice(4);
  else if (compact.startsWith('00359')) national = compact.slice(5);
  else if (compact.startsWith('0')) national = compact.slice(1);
  else return null;
  // Mobile: 8[7-9]XXXXXXX (9 digits); landline: 2–9 followed by 7–8 digits.
  if (!/^(8[7-9]\d{7}|[2-9]\d{7,8})$/.test(national)) return null;
  return `+359${national}`;
}

// Letters of any script, spaces, hyphen, apostrophe and dot (e.g. "Мария-Елена", "O'Neil", "Св. Иванова").
const NAME_RE = /^[\p{L}][\p{L}\p{M} .'\-’]*$/u;

export const bookingSchema = z
  .object({
    name: z
      .string({ error: 'Моля, въведи име.' })
      .transform(cleanText)
      .pipe(
        z
          .string()
          .min(2, 'Името трябва да е поне 2 символа.')
          .max(80, 'Името трябва да е до 80 символа.')
          .regex(NAME_RE, 'Името може да съдържа само букви, интервал, тире и апостроф.'),
      ),
    phone: z
      .string({ error: 'Моля, въведи телефон.' })
      .max(30, 'Невалиден телефонен номер.')
      .transform((v, ctx) => {
        const n = normalizePhone(v);
        if (!n) {
          ctx.addIssue({
            code: 'custom',
            message: 'Въведи валиден български номер, напр. 0888 123 456.',
          });
          return z.NEVER;
        }
        return n;
      }),
    service: z.enum(SERVICE_IDS as [string, ...string[]], { error: 'Моля, избери услуга.' }),
    date: z.string({ error: 'Моля, избери дата.' }),
    time: z.enum(SLOT_TIMES, { error: 'Моля, избери свободен час.' }),
    message: z
      .string()
      .transform(cleanText)
      .pipe(z.string().max(500, 'Съобщението трябва да е до 500 символа.'))
      .optional()
      .default(''),
    consent: z.literal(true, { error: 'Нужно е съгласие за обработка на данните.' }),
    // Honeypot: real users never see or fill this field.
    website: z.string().max(0).optional().default(''),
  })
  .strict();

export type BookingInput = z.output<typeof bookingSchema>;

/** Flattens zod issues into { field: firstMessage }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : '_';
    if (!(key in out))
      out[key] = issue.code === 'unrecognized_keys' ? 'Непознато поле.' : issue.message;
  }
  return out;
}
