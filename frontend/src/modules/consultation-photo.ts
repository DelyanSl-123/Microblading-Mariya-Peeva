/**
 * Prepares the visitor's photo in the browser: scaled down and saved again as JPEG. A phone photo
 * of 5–10 MB becomes 100–300 KB, and the location and device data in it are left behind.
 */
import { PHOTO_MAX_BYTES } from '../lib/consultation.ts';
import { decode, PhotoError } from './photo-upload.ts';

/** Longest side and quality, tried in order until the photo fits. */
const STEPS: [side: number, quality: number][] = [
  [1200, 0.8],
  [1200, 0.65],
  [1024, 0.6],
  [800, 0.5],
];

/** Largest file a visitor can choose (client, 29 Dec); the admin's own limit is higher. */
export const PHOTO_MAX_SOURCE_BYTES = 10 * 1024 * 1024;

/** Shorter side of the smallest photo on which Maria can still see the details. */
export const PHOTO_MIN_SIDE = 400;

export const isTooSmall = (width: number, height: number): boolean =>
  Math.min(width, height) < PHOTO_MIN_SIDE;

/** Size that fits in a square of `side`, never larger than the original. */
export function fitWithin(width: number, height: number, side: number) {
  const k = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export async function smallJpeg(file: File): Promise<Blob> {
  const bitmap = await decode(file, PHOTO_MAX_SOURCE_BYTES);
  try {
    if (isTooSmall(bitmap.width, bitmap.height))
      throw new PhotoError(
        `Снимката е твърде малка (${bitmap.width} × ${bitmap.height} px). Избери такава, която е поне ${PHOTO_MIN_SIDE} × ${PHOTO_MIN_SIDE} px.`,
      );
    for (const [side, quality] of STEPS) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, side);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      // transparent PNGs would turn black
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      );
      if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
    }
  } finally {
    bitmap.close();
  }
  throw new PhotoError('Снимката не може да се обработи. Опитай с друга.');
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new PhotoError('Снимката не може да се прочете.'));
    reader.readAsDataURL(blob);
  });
}
