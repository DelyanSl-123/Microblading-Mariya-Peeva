/**
 * Form "Безплатна консултация по снимка" (consultation.html): photo, phone and an optional
 * message go to the admin page. Opened from the strip on the home page and from the end of every
 * procedure (?p=<slug>, so Maria sees which procedure the visitor was reading about).
 */
import type { SupabaseConfig } from '../lib/supabase-config.ts';
import {
  ConsultationError,
  displayPhone,
  normalizePhone,
  phoneError,
  sendConsultation,
} from '../lib/consultation.ts';
import { CONTACTS } from '../lib/contacts.ts';
import { findProcedure, pageHeading } from '../lib/procedure-page.ts';
import { supabaseConfig } from '../lib/supabase.ts';
import { smallJpeg, toBase64 } from './consultation-photo.ts';
import { clearErrorOnInput, fieldValue, setBusy, setStatus, showFieldErrors } from './forms.ts';
import { PhotoError } from './photo-upload.ts';
import { builtProcedures } from './procedure-page.ts';

export function initConsultationForm(
  root: Document = document,
  config: SupabaseConfig | null = supabaseConfig,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  prepare: (file: File) => Promise<Blob> = smallJpeg,
): void {
  const form = root.querySelector<HTMLFormElement>('[data-consultation-form]');
  const done = root.querySelector<HTMLElement>('[data-consultation-done]');
  if (!form || !done) return;
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  form.addEventListener('submit', (e) => e.preventDefault());

  if (!config) {
    setStatus(
      form,
      `Формата още не е активна. Обади се на ${CONTACTS.phoneDisplay} за безплатна консултация.`,
      'info',
    );
    return;
  }

  const slug = new URLSearchParams(root.location?.search ?? '').get('p')?.trim() ?? '';
  // the title the visitor saw on the procedure's page
  const ref = slug ? findProcedure(builtProcedures(root) ?? [], slug) : null;
  const procedure = ref ? pageHeading(ref) : '';
  const procedureLine = form.querySelector<HTMLElement>('[data-consultation-procedure]');
  if (procedure && procedureLine) {
    procedureLine.querySelector('[data-slot="procedure"]')!.textContent = procedure;
    procedureLine.hidden = false;
  }

  // ------------------------------------------------------------------ photo
  const input = form.elements.namedItem('photo') as HTMLInputElement;
  const preview = form.querySelector<HTMLImageElement>('[data-photo-preview]')!;
  const pick = form.querySelector<HTMLElement>('[data-photo-pick]')!;
  const pickText = form.querySelector<HTMLElement>('[data-photo-text]')!;
  let photo: Promise<Blob> | null = null;
  let previewUrl = '';

  const showPreview = (blob: Blob | null) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = blob ? URL.createObjectURL(blob) : '';
    if (blob) preview.src = previewUrl;
    else preview.removeAttribute('src');
    preview.hidden = !blob;
    pick.classList.toggle('has-photo', !!blob);
    pickText.textContent = blob ? 'Смени снимката' : 'Избери снимка';
  };
  const photoProblem = (message: string) => {
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    form.querySelector('[data-error-for="photo"]')!.textContent = message;
  };

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    // Closing the picker without a choice empties the field in some browsers: keep the photo.
    if (!file) return;
    photoProblem('');
    pickText.textContent = 'Подготвяме снимката…';
    const current = prepare(file);
    photo = current;
    try {
      const blob = await current;
      if (photo === current) showPreview(blob);
    } catch (err) {
      if (photo !== current) return;
      photo = null;
      showPreview(null);
      photoProblem(
        err instanceof PhotoError ? err.message : 'Снимката не може да се отвори. Опитай с друга.',
      );
    }
  });

  // ------------------------------------------------------------------ sending
  clearErrorOnInput(form);
  submit.disabled = false;
  let sending = false;
  form.addEventListener('submit', async () => {
    if (sending) return;
    setStatus(form, '');
    const phone = fieldValue(form, 'phone');
    const errors: Record<string, string> = {};
    if (!photo) errors.photo = 'Избери снимка.';
    const badPhone = phoneError(phone);
    if (badPhone) errors.phone = badPhone;
    if (!showFieldErrors(form, errors)) return;

    sending = true;
    setBusy(form, true);
    try {
      const blob = await photo!;
      await sendConsultation(
        config,
        {
          phone,
          photo: await toBase64(blob),
          message: (form.elements.namedItem('message') as HTMLTextAreaElement).value.trim(),
          procedure,
          website: fieldValue(form, 'website'),
        },
        fetchImpl,
      );
      done.querySelector('[data-slot="phone"]')!.textContent = displayPhone(
        normalizePhone(phone) ?? phone,
      );
      showPreview(null);
      form.hidden = true;
      done.hidden = false;
      done.focus();
    } catch (err) {
      setStatus(
        form,
        err instanceof ConsultationError || err instanceof PhotoError
          ? err.message
          : 'Снимката не можа да се изпрати. Опитай отново след малко.',
      );
    } finally {
      sending = false;
      setBusy(form, false);
    }
  });
}
