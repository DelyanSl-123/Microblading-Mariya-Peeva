// @vitest-environment node
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildPhotoFiles, photoNames } from '../build/photo-files';
import type { Procedure } from '../src/lib/site-content';

const id = (c: string) => `uploads/${c.repeat(32)}`;
const procedures: Procedure[] = [
  {
    name: 'Микроблейдинг',
    slug: 'mikrobleyding',
    category: 'brows',
    cover: id('a'),
    photos: [id('b'), id('a'), id('c')],
  },
];

describe('names of the photo files', () => {
  it('the procedure, then a number; the main photo last; the gallery by its description', () => {
    const names = photoNames({
      procedures,
      photos: [
        { id: 1, path: 'builtin/ba-01', alt: 'Вежди преди и след' },
        { id: 2, path: id('d'), alt: 'Вежди преди и след – 2' },
        { id: 3, path: id('e'), alt: 'Преди и след' },
        { id: 4, path: id('b'), alt: 'Същата снимка' },
      ],
    });
    expect(names).toEqual({
      [id('b')]: 'mikrobleyding-predi-sled-01',
      [id('c')]: 'mikrobleyding-predi-sled-02',
      [id('a')]: 'mikrobleyding-predi-sled-03',
      [id('d')]: 'vezhdi-predi-sled-01',
      [id('e')]: 'rezultat-predi-sled-01',
    });
  });
});

describe('copying the photos at build time', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'photos-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('writes AVIF, WebP and JPEG, uses the cache, and leaves a failed photo in Supabase', async () => {
    const jpeg = await sharp({
      create: { width: 160, height: 200, channels: 3, background: '#7c3165' },
    })
      .jpeg()
      .toBuffer();
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) =>
      String(url).includes('c'.repeat(32))
        ? new Response('', { status: 404 })
        : new Response(new Uint8Array(jpeg)),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const o = {
      supabaseUrl: 'https://x.supabase.co',
      publicDir: join(dir, 'public'),
      cacheDir: join(dir, 'cache'),
      fetchImpl: fetchImpl as typeof fetch,
    };
    const content = { procedures, photos: [] };
    const files = await buildPhotoFiles(content, o);
    expect(files).toEqual({
      [id('b')]: 'mikrobleyding-predi-sled-01',
      [id('a')]: 'mikrobleyding-predi-sled-03',
    });
    expect(warn).toHaveBeenCalledOnce();
    const out = await readdir(join(dir, 'public/images/results'));
    expect(out.filter((f) => f.includes('-01')).sort()).toEqual([
      'mikrobleyding-predi-sled-01-400.avif',
      'mikrobleyding-predi-sled-01-400.webp',
      'mikrobleyding-predi-sled-01-800.avif',
      'mikrobleyding-predi-sled-01-800.jpg',
      'mikrobleyding-predi-sled-01-800.webp',
      'mikrobleyding-predi-sled-01.avif',
      'mikrobleyding-predi-sled-01.jpg',
      'mikrobleyding-predi-sled-01.webp',
    ]);
    const meta = await sharp(
      join(dir, 'public/images/results/mikrobleyding-predi-sled-01.avif'),
    ).metadata();
    expect(meta.format).toBe('heif');

    // second build: converted photos come from the cache, files no longer used are removed
    fetchImpl.mockClear();
    await buildPhotoFiles({ procedures: [{ ...procedures[0]!, photos: [] }], photos: [] }, o);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(
      (await readdir(join(dir, 'public/images/results'))).every((f) => f.includes('-01')),
    ).toBe(true);
    warn.mockRestore();
  });
});
