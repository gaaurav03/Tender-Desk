import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { diskStorage } from 'multer';
import { env } from '@tf/config';
import { uploadMaxBytes } from '@tf/core';

/**
 * Uploads (S-04) are written to a temporary folder as they arrive, under a random name, never held whole in memory
 * by the web server. The route reads the file once it has passed the size limit, and removes it when it is done,
 * whatever happened. Files left behind by a crash are swept when the API starts.
 */
export interface DiskUpload {
  originalname: string;
  path: string;
  size: number;
}

export const uploadDir = () => resolve(env().STORAGE_DIR, 'tmp-uploads');

export function uploadOptions(maxFiles: number) {
  return {
    storage: diskStorage({
      destination: (_req, _file, cb) => {
        const dir = uploadDir();
        mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      // Never the person's file name: no path tricks, no clashes between two uploads.
      filename: (_req, _file, cb) => cb(null, randomUUID()),
    }),
    limits: { fileSize: uploadMaxBytes(), files: maxFiles, fields: 30, fieldSize: 100 * 1024, parts: maxFiles + 30 },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The file's place in the upload folder, rebuilt from our own folder and the random name we gave it. The path on the
 * request object is not trusted as it stands, even though multer made it.
 */
export function uploadPath(f: DiskUpload): string {
  const root = uploadDir();
  const name = basename(f.path);
  const p = resolve(root, name);
  if (!UUID.test(name) || !p.startsWith(root + sep)) throw new Error('Not a temporary upload');
  return p;
}

export async function readUploads(files: DiskUpload[] | undefined) {
  return Promise.all((files ?? []).map(async (f) => ({ name: f.originalname, body: await readFile(uploadPath(f)) })));
}

export async function removeUploads(files: (DiskUpload | undefined)[] | undefined) {
  await Promise.all((files ?? []).map((f) => (f ? rm(uploadPath(f), { force: true }) : undefined)));
}

/** Removes temporary uploads older than an hour: left by a process that stopped in the middle of a request. */
export function sweepUploadDir(maxAgeMs = 60 * 60_000) {
  const dir = uploadDir();
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const p = join(dir, name);
    try {
      if (Date.now() - statSync(p).mtimeMs > maxAgeMs) rmSync(p, { force: true });
    } catch {
      // Removed by another process meanwhile.
    }
  }
}
