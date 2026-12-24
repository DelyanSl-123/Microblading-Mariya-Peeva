/** The photos the build copied into images/results/ (#photo-files, see PhotoUrls.files). */
import { UPLOAD_PATH, type PhotoFiles } from '../lib/site-content.ts';

export function readPhotoFiles(root: Document): PhotoFiles {
  try {
    const raw: unknown = JSON.parse(root.getElementById('photo-files')?.textContent || '{}');
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).filter(
        (e): e is [string, string] =>
          UPLOAD_PATH.test(e[0]) && typeof e[1] === 'string' && /^[a-z0-9-]+$/.test(e[1]),
      ),
    );
  } catch {
    return {};
  }
}
