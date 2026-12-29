import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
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

export async function readUploads(files: DiskUpload[] | undefined) {
  return Promise.all((files ?? []).map(async (f) => ({ name: f.originalname, body: await readFile(f.path) })));
}

export async function removeUploads(files: (DiskUpload | undefined)[] | undefined) {
  await Promise.all((files ?? []).map((f) => (f ? rm(f.path, { force: true }) : undefined)));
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
