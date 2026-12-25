/**
 * Build step: copies the photos the admin uploaded from Supabase Storage into
 * public/images/results/ as AVIF and WebP (400, 800 and 1600 px wide) plus JPEG, under file names
 * that say what they show (mikrobleyding-predi-sled-01.webp), so image search finds them on the
 * site's own address and visitors do not load them from Supabase. Vite then publishes them like
 * the other files in public/. They are made again on every build and are not kept in git.
 *
 * An upload never changes (a new photo gets a new path), so the converted files are cached in
 * node_modules/.cache/photos and only new photos cost time.
 */
import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  procedureRefs,
  slugify,
  UPLOAD_PATH,
  uploadUrl,
  type PhotoFiles,
  type SiteContent,
} from '../src/lib/site-content.ts';

const MARK = '-predi-sled-';
/** Files this step made (also in .gitignore). */
const GENERATED = /-predi-sled-\d{2,}(?:-\d+)?\.(?:avif|webp|jpg)$/;
const PARALLEL = 4;

/**
 * File name (without size and extension) of every uploaded photo: the slug of its procedure, or
 * for the home gallery what its description says before "преди" ("Вежди преди и след" → vezhdi).
 */
export function photoNames(c: Pick<SiteContent, 'photos' | 'procedures'>): PhotoFiles {
  const names: PhotoFiles = {};
  const count = new Map<string, number>();
  const add = (path: string | undefined, subject: string) => {
    if (!path || !UPLOAD_PATH.test(path) || names[path]) return;
    const n = (count.get(subject) ?? 0) + 1;
    count.set(subject, n);
    names[path] = `${subject}${MARK}${String(n).padStart(2, '0')}`;
  };
  for (const { slug, procedure } of procedureRefs(c.procedures)) {
    for (const p of (procedure.photos ?? []).filter((x) => x !== procedure.cover)) add(p, slug);
    add(procedure.cover, slug);
  }
  for (const p of c.photos) {
    const before = p.alt.split(/\s*преди/i)[0]!.trim();
    add(p.path, before ? slugify(before).slice(0, 50).replace(/-+$/, '') : 'rezultat');
  }
  return names;
}

const VARIANTS = ['-400.avif', '-800.avif', '.avif', '-400.webp', '-800.webp', '.webp'] as const;
const ALL = [...VARIANTS, '-800.jpg', '.jpg'] as const;

/** Downloads and converts one photo into the cache (nothing to do when it is there). */
async function convert(
  path: string,
  supabaseUrl: string,
  cacheDir: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  const dir = join(cacheDir, path.replace('uploads/', ''));
  const have: string[] = await readdir(dir).catch(() => []);
  if (ALL.every((v) => have.includes(`photo${v}`))) return dir;
  const get = async (size: 800 | 1600) => {
    const res = await fetchImpl(uploadUrl(supabaseUrl, path, size), {
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  const [large, small] = await Promise.all([get(1600), get(800)]);
  const { default: sharp } = await import('sharp');
  const files = await Promise.all(
    VARIANTS.map(async (v) => {
      const width = v.startsWith('-') ? Number(v.slice(1, 4)) : 1600;
      const image = sharp(large).resize({ width, withoutEnlargement: true });
      return [
        v,
        await (
          v.endsWith('avif') ? image.avif({ quality: 55 }) : image.webp({ quality: 80 })
        ).toBuffer(),
      ] as const;
    }),
  );
  // written aside and moved in one step, so a stopped build leaves no half photo in the cache
  const tmp = `${dir}.tmp`;
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  for (const [v, data] of [...files, ['-800.jpg', small] as const, ['.jpg', large] as const])
    await writeFile(join(tmp, `photo${v}`), data);
  await rm(dir, { recursive: true, force: true });
  await rename(tmp, dir);
  return dir;
}

/**
 * Makes the files and returns which upload has which name. A photo that cannot be copied is left
 * out with a warning: the page then shows it from Supabase Storage, as before.
 */
export async function buildPhotoFiles(
  content: Pick<SiteContent, 'photos' | 'procedures'>,
  o: { supabaseUrl: string; publicDir: string; cacheDir: string; fetchImpl?: typeof fetch },
): Promise<PhotoFiles> {
  const outDir = join(o.publicDir, 'images/results');
  await mkdir(outDir, { recursive: true });
  for (const f of await readdir(outDir)) if (GENERATED.test(f)) await rm(join(outDir, f));

  const done: PhotoFiles = {};
  const queue = Object.entries(photoNames(content));
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [path, stem] = next;
      try {
        const dir = await convert(path, o.supabaseUrl, o.cacheDir, o.fetchImpl ?? fetch);
        for (const v of ALL) await copyFile(join(dir, `photo${v}`), join(outDir, `${stem}${v}`));
        done[path] = stem;
      } catch (err) {
        console.warn(`[photo-files] ${path} stays in Supabase: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return done;
}
