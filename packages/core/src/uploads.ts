import { env } from '@tf/config';
import { sha256, sniffFileType } from '@tf/documents';
import { DomainError } from './workflow';

/**
 * What a person may upload (S-04). The type comes from the file's first bytes, and the name's extension must say
 * the same type: a PDF named report.exe and a program named report.pdf are both refused.
 */
const KINDS_BY_EXTENSION: Record<string, string> = {
  pdf: 'pdf',
  docx: 'zip', // Word and Excel files are ZIP archives inside
  xlsx: 'zip',
  zip: 'zip',
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  txt: 'text',
  csv: 'text',
};
const STORED_EXTENSION: Record<string, string> = { pdf: '.pdf', zip: '.zip', png: '.png', jpeg: '.jpg', text: '.txt' };

export const MAX_UPLOAD_FILES = 5;
export const uploadMaxBytes = () => env().UPLOAD_MAX_MB * 1024 * 1024;
export const tooLargeMessage = () => `Files must be ${env().UPLOAD_MAX_MB} MB or smaller`;

export interface CheckedUpload {
  name: string;
  hash: string;
  kind: string;
  storageKey: string;
  size: number;
}

/**
 * A name safe to store and show: no folders, no control characters, no leading dots, letters of any script kept,
 * at most 120 characters with the extension kept.
 */
export function safeFileName(raw: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? '').normalize('NFC');
  const cleaned = base
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s_]+/, '')
    .trim();
  const dot = cleaned.lastIndexOf('.');
  const ext = dot > 0 ? cleaned.slice(dot).slice(0, 10) : '';
  const stem = (dot > 0 ? cleaned.slice(0, dot) : cleaned).slice(0, 120 - ext.length).trim();
  return stem ? stem + ext : `file${ext}`;
}

/** True for text a person could have typed: valid UTF-8 and no NUL bytes. A program renamed .txt is not. */
function isPlainText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function checkUpload(file: { name: string; body: Uint8Array }): CheckedUpload {
  if (file.body.length > uploadMaxBytes())
    throw new DomainError('TOO_LARGE', tooLargeMessage(), 413, { fieldErrors: { file: tooLargeMessage() } });
  if (!file.body.length)
    throw new DomainError('VALIDATION', 'The file is empty', 400, { fieldErrors: { file: 'The file is empty' } });
  const name = safeFileName(file.name);
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const sniffed = sniffFileType(file.body);
  const kind = sniffed === 'unknown' && isPlainText(file.body) ? 'text' : sniffed;
  const expected = KINDS_BY_EXTENSION[ext];
  if (kind === 'office_legacy') {
    throw new DomainError(
      'UNSUPPORTED',
      'Old Word or Excel format (.doc or .xls). Save it as PDF, .docx or .xlsx and upload again',
      422,
    );
  }
  if (!expected) {
    throw new DomainError('UNSUPPORTED', 'Upload a PDF, Word (.docx), Excel (.xlsx), ZIP, image or text file', 422, {
      fieldErrors: { file: 'This file type cannot be read' },
    });
  }
  if (kind !== expected) {
    throw new DomainError(
      'TYPE_MISMATCH',
      `This file is named .${ext} but its contents are not. Check you chose the right file`,
      422,
      { fieldErrors: { file: 'The name and the contents do not match' } },
    );
  }
  const hash = sha256(file.body);
  return { name, hash, kind, storageKey: `uploads/${hash}${STORED_EXTENSION[kind]}`, size: file.body.length };
}
