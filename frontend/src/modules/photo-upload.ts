/**
 * Shared by the admin photo editors (before/after gallery, procedure photos): every photo is
 * fitted whole into a 4:5 frame in the browser (blurred copy of itself behind it, never cropped
 * or zoomed) and uploaded as two JPEGs (800 and 1600 px wide) to the public "site-photos"
 * bucket. Storage policies allow only the admin to upload and delete.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { STORAGE_BUCKET } from '../lib/site-content.ts';
import { MAX_SOURCE_BYTES, PHOTO_SIZES, framePhoto, newUploadPath } from '../lib/content-admin.ts';

/** A problem with the file itself; its message is shown to the admin as it is. */
export class PhotoError extends Error {}

/** Draws the photo whole into a 4:5 JPEG of the given width. */
export async function framedJpeg(source: ImageBitmap, width: number): Promise<Blob> {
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

/** Opens a photo; `maxBytes` is the largest file accepted (whole megabytes). */
export async function decode(file: File, maxBytes = MAX_SOURCE_BYTES): Promise<ImageBitmap> {
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name))
    throw new PhotoError(`„${file.name}“ не е снимка.`);
  if (file.size > maxBytes)
    throw new PhotoError(`„${file.name}“ е по-голяма от ${maxBytes / 1024 / 1024} MB.`);
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError(`„${file.name}“ не може да се отвори. Опитай с JPG или PNG.`);
  }
}

/** File names of both sizes of an upload. */
export const uploadFiles = (path: string): string[] => PHOTO_SIZES.map((s) => `${path}-${s}.jpg`);

/**
 * Prepares and uploads one photo; returns its path (uploads/<32 hex>). On any failure nothing is
 * left in Storage and the error is thrown again.
 */
export async function uploadPhoto(supabase: SupabaseClient, file: File): Promise<string> {
  const storage = supabase.storage.from(STORAGE_BUCKET);
  const path = newUploadPath();
  const names = uploadFiles(path);
  const uploaded: string[] = [];
  try {
    const bitmap = await decode(file);
    const blobs = await Promise.all(PHOTO_SIZES.map((s) => framedJpeg(bitmap, s)));
    bitmap.close();
    for (const [k, blob] of blobs.entries()) {
      const { error } = await storage.upload(names[k]!, blob, {
        contentType: 'image/jpeg',
        cacheControl: '31536000',
        upsert: false,
      });
      if (error) throw error;
      uploaded.push(names[k]!);
    }
    return path;
  } catch (err) {
    // only what actually reached Storage (a file that is not a photo uploads nothing)
    if (uploaded.length) await storage.remove(uploaded).catch(() => undefined);
    throw err;
  }
}

/** Deletes uploads that are no longer used; a failure only leaves unused files behind. */
export async function removeUploads(supabase: SupabaseClient, paths: string[]): Promise<void> {
  if (!paths.length) return;
  await supabase.storage
    .from(STORAGE_BUCKET)
    .remove(paths.flatMap(uploadFiles))
    .catch(() => undefined);
}
