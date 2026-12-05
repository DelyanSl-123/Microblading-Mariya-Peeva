/**
 * Admin "Снимки преди и след": add (as many as needed), describe, reorder and delete photos.
 *
 * Each new photo is fitted whole into a 4:5 frame in the browser (blurred copy of itself behind
 * it, never cropped or zoomed) and uploaded as two small JPEGs (800 and 1600 px wide) to the
 * public "site-photos" bucket; then admin_add_photo() puts it at the end of the gallery.
 * Every change is saved at once. Permissions are enforced by the database and Storage policies.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { STORAGE_BUCKET, UPLOAD_PATH, uploadUrl, type SitePhoto } from '../lib/site-content.ts';
import {
  DEFAULT_PHOTO_ALT,
  MAX_SOURCE_BYTES,
  PHOTO_SIZES,
  contentErrorMessage,
  framePhoto,
  move,
  newUploadPath,
  validatePhotoAlt,
} from '../lib/content-admin.ts';
import { armedButton, el, iconButton, setStatusLine } from './admin-ui.ts';

class PhotoError extends Error {}

/** Draws the photo whole into a 4:5 JPEG of the given width. */
async function framedJpeg(source: ImageBitmap, width: number): Promise<Blob> {
  const f = framePhoto(source.width, source.height, width);
  const canvas = document.createElement('canvas');
  canvas.width = f.width;
  canvas.height = f.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PhotoError('Браузърът не може да обработи снимката.');
  ctx.imageSmoothingQuality = 'high';
  // Backdrop: the photo scaled to cover, blurred by drawing it tiny and stretching it back
  // (works in every browser, unlike ctx.filter).
  const tiny = document.createElement('canvas');
  tiny.width = 24;
  tiny.height = 30;
  const tctx = tiny.getContext('2d')!;
  const sx = 24 / f.width;
  tctx.drawImage(source, f.cover.x * sx, f.cover.y * sx, f.cover.w * sx, f.cover.h * sx);
  ctx.drawImage(tiny, 0, 0, f.width, f.height);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  ctx.fillRect(0, 0, f.width, f.height);
  ctx.drawImage(source, f.contain.x, f.contain.y, f.contain.w, f.contain.h);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.84),
  );
  if (!blob) throw new PhotoError('Браузърът не може да обработи снимката.');
  return blob;
}

async function decode(file: File): Promise<ImageBitmap> {
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name))
    throw new PhotoError(`„${file.name}“ не е снимка.`);
  if (file.size > MAX_SOURCE_BYTES) throw new PhotoError(`„${file.name}“ е по-голяма от 30 MB.`);
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError(`„${file.name}“ не може да се отвори. Опитай с JPG или PNG.`);
  }
}

export async function initAdminPhotos(
  supabase: SupabaseClient,
  initial: SitePhoto[],
  supabaseUrl: string,
  root: Document = document,
): Promise<void> {
  const panel = root.querySelector<HTMLElement>('[data-admin-photos]');
  if (!panel) return;
  const list = panel.querySelector<HTMLOListElement>('[data-photo-list]')!;
  const input = panel.querySelector<HTMLInputElement>('[data-photo-input]')!;
  const status = panel.querySelector<HTMLElement>('[data-form-status]')!;
  const empty = panel.querySelector<HTMLElement>('[data-photo-empty]')!;
  const base = import.meta.env.BASE_URL;
  const storage = supabase.storage.from(STORAGE_BUCKET);

  let photos = initial.slice();
  let busy = false;
  const say = (text: string, kind: 'success' | 'error' | 'info' = 'success') =>
    setStatusLine(status, text, kind);

  const thumb = (p: SitePhoto) => {
    const builtin = /^builtin\/(ba-\d{2})$/.exec(p.path);
    return builtin
      ? `${base}images/results/${builtin[1]}-400.webp`
      : uploadUrl(supabaseUrl, p.path, 800);
  };

  const setBusy = (on: boolean) => {
    busy = on;
    panel.toggleAttribute('aria-busy', on);
    input.disabled = on;
    list.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      if (on) b.disabled = true;
    });
    if (!on) render();
  };

  async function reorder(next: SitePhoto[], focusKey: string) {
    if (busy) return;
    const before = photos;
    photos = next;
    render(focusKey);
    setBusy(true);
    const { error } = await supabase.rpc('admin_order_photos', { p_ids: next.map((p) => p.id) });
    setBusy(false);
    if (error) {
      photos = before;
      render();
      say(contentErrorMessage(error), 'error');
      return;
    }
    focus(focusKey);
    say('Редът на снимките е запазен.');
  }

  async function remove(photo: SitePhoto, index: number) {
    if (busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('admin_delete_photo', { p_id: photo.id });
    if (error) {
      setBusy(false);
      say(contentErrorMessage(error), 'error');
      return;
    }
    const path = typeof data === 'string' ? data : photo.path;
    if (UPLOAD_PATH.test(path)) {
      // The photo is already off the site; a failed file clean-up only wastes a little space.
      await storage.remove(PHOTO_SIZES.map((s) => `${path}-${s}.jpg`));
    }
    photos = photos.filter((p) => p.id !== photo.id);
    setBusy(false);
    focus(photos.length ? `photo.${Math.max(0, index - 1)}.alt` : 'add');
    say('Снимката е изтрита.');
  }

  async function saveAlt(photo: SitePhoto, field: HTMLInputElement, error: HTMLElement) {
    const msg = validatePhotoAlt(field.value);
    error.textContent = msg ?? '';
    field.toggleAttribute('aria-invalid', !!msg);
    if (msg) {
      field.focus();
      return;
    }
    if (busy) return;
    setBusy(true);
    const { error: err } = await supabase.rpc('admin_update_photo', {
      p_id: photo.id,
      p_alt: field.value,
    });
    if (!err)
      photos = photos.map((p) => (p.id === photo.id ? { ...p, alt: field.value.trim() } : p));
    setBusy(false);
    if (err) {
      say(contentErrorMessage(err), 'error');
      return;
    }
    focus(`photo.${photos.findIndex((x) => x.id === photo.id)}.alt`);
    say('Описанието е запазено.');
  }

  function focus(key: string) {
    if (key === 'add') return input.focus();
    panel!.querySelector<HTMLElement>(`[data-focus="${key}"]:not([disabled])`)?.focus();
  }

  function render(focusKey?: string) {
    empty.hidden = photos.length > 0;
    list.replaceChildren(
      ...photos.map((p, i) => {
        const id = `photo-alt-${p.id}`;
        const altInput = el('input', {
          class: 'input',
          id,
          type: 'text',
          maxlength: 250,
          autocomplete: 'off',
          'data-focus': `photo.${i}.alt`,
          'aria-describedby': `${id}-error`,
        });
        altInput.value = p.alt;
        const error = el('p', { class: 'field__error', id: `${id}-error` });
        const save = el('button', {
          class: 'btn btn--outline-ink btn--sm',
          type: 'button',
          text: 'Запази описанието',
          disabled: true,
        });
        altInput.addEventListener('input', () => (save.disabled = altInput.value === p.alt));
        altInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !save.disabled) void saveAlt(p, altInput, error);
        });
        save.addEventListener('click', () => void saveAlt(p, altInput, error));
        const del = armedButton('Изтрий', 'Наистина ли?', () => void remove(p, i));
        del.dataset.focus = `photo.${i}.remove`;
        return el(
          'li',
          { class: 'photo-row' },
          el('img', {
            class: 'photo-row__img',
            src: thumb(p),
            width: 96,
            height: 120,
            alt: '',
            loading: 'lazy',
            decoding: 'async',
          }),
          el(
            'div',
            { class: 'photo-row__body' },
            el(
              'div',
              { class: 'field' },
              el('label', { class: 'field__label', for: id, text: `Снимка ${i + 1} – описание` }),
              altInput,
              error,
            ),
            el(
              'div',
              { class: 'photo-row__actions' },
              save,
              iconButton(
                'up',
                `Премести снимка ${i + 1} напред`,
                () => void reorder(move(photos, i, -1), `photo.${i - 1}.up`),
                { disabled: i === 0, focusKey: `photo.${i}.up` },
              ),
              iconButton(
                'down',
                `Премести снимка ${i + 1} назад`,
                () => void reorder(move(photos, i, 1), `photo.${i + 1}.down`),
                { disabled: i === photos.length - 1, focusKey: `photo.${i}.down` },
              ),
              del,
            ),
          ),
        );
      }),
    );
    if (focusKey) focus(focusKey);
  }

  async function addFiles(files: File[]) {
    if (busy || !files.length) return;
    setBusy(true);
    let added = 0;
    const problems: string[] = [];
    for (const [n, file] of files.entries()) {
      say(`Подготвям снимка ${n + 1} от ${files.length}…`, 'info');
      const path = newUploadPath();
      const names = PHOTO_SIZES.map((s) => `${path}-${s}.jpg`);
      try {
        const bitmap = await decode(file);
        const blobs = await Promise.all(PHOTO_SIZES.map((s) => framedJpeg(bitmap, s)));
        bitmap.close();
        say(`Качвам снимка ${n + 1} от ${files.length}…`, 'info');
        for (const [k, blob] of blobs.entries()) {
          const { error } = await storage.upload(names[k]!, blob, {
            contentType: 'image/jpeg',
            cacheControl: '31536000',
            upsert: false,
          });
          if (error) throw error;
        }
        const { data, error } = await supabase.rpc('admin_add_photo', {
          p_path: path,
          p_alt: DEFAULT_PHOTO_ALT,
        });
        if (error) throw error;
        photos = [...photos, { id: Number(data), path, alt: DEFAULT_PHOTO_ALT }];
        added++;
      } catch (err) {
        await storage.remove(names).catch(() => undefined);
        problems.push(
          err instanceof PhotoError
            ? err.message
            : contentErrorMessage(err as { message?: string }),
        );
        if ((err as { message?: string })?.message === 'too_many') break;
      }
    }
    setBusy(false);
    const done =
      added === 1
        ? 'Снимката е добавена най-отзад. Напиши кратко описание.'
        : added
          ? `Добавени са ${added} снимки най-отзад. Напиши кратко описание на всяка.`
          : '';
    if (problems.length) say([done, ...new Set(problems)].filter(Boolean).join(' '), 'error');
    else say(done);
    if (added) focus(`photo.${photos.length - added}.alt`);
  }

  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    void addFiles(files);
  });

  render();
}
