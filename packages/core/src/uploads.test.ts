import { describe, expect, it } from 'vitest';
import { checkUpload, safeFileName } from './uploads';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n');
const EXE = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);

const fails = (name: string, body: Buffer) => {
  try {
    checkUpload({ name, body });
  } catch (e) {
    return e as { code: string; status: number };
  }
  throw new Error(`${name} was accepted`);
};

describe('S-04 an upload is checked by its bytes, and its name must agree', () => {
  it('S-04 refuses a PDF renamed .exe and a program renamed .pdf', () => {
    expect(fails('bid.exe', PDF)).toMatchObject({ code: 'UNSUPPORTED', status: 422 });
    expect(fails('bid.pdf', EXE)).toMatchObject({ code: 'TYPE_MISMATCH', status: 422 });
  });

  it('S-04 refuses a program renamed .txt: text must be valid UTF-8 with no NUL bytes', () => {
    expect(fails('notes.txt', EXE)).toMatchObject({ code: 'TYPE_MISMATCH' });
    expect(fails('notes.txt', Buffer.from([0xff, 0xfe, 0x41]))).toMatchObject({ code: 'TYPE_MISMATCH' });
  });

  it('S-04 refuses an image named .pdf, an old .doc, a file with no extension and an empty file', () => {
    expect(fails('scan.pdf', PNG)).toMatchObject({ code: 'TYPE_MISMATCH' });
    expect(fails('old.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1]))).toMatchObject({ code: 'UNSUPPORTED' });
    expect(fails('README', PDF)).toMatchObject({ code: 'UNSUPPORTED' });
    expect(fails('empty.pdf', Buffer.alloc(0))).toMatchObject({ status: 400 });
  });

  it('S-04 refuses a file over the limit with 413', () => {
    expect(fails('big.pdf', Buffer.concat([PDF, Buffer.alloc(26 * 1024 * 1024)]))).toMatchObject({ status: 413 });
  });

  it('accepts what a bid team really sends, keyed by its hash', () => {
    expect(checkUpload({ name: 'BOQ.xlsx', body: ZIP }).kind).toBe('zip');
    expect(checkUpload({ name: 'scan.JPG', body: Buffer.from([0xff, 0xd8, 0xff]) }).kind).toBe('jpeg');
    expect(checkUpload({ name: 'नोट्स.txt', body: Buffer.from('पात्रता: 3 वर्ष') }).kind).toBe('text');
    const pdf = checkUpload({ name: 'Bid.pdf', body: PDF });
    expect(pdf.storageKey).toBe(`uploads/${pdf.hash}.pdf`);
  });
});

describe('S-04 stored file names are safe', () => {
  it('S-04 drops folders, control characters and leading dots', () => {
    expect(safeFileName('../../etc/pass\u0000wd.pdf')).toBe('pass_wd.pdf');
    expect(safeFileName('C:\\Users\\a\\..\\bid.pdf')).toBe('bid.pdf');
    expect(safeFileName('.htaccess')).toBe('htaccess');
    expect(safeFileName('<b onmouseover=x>.pdf')).toBe('b onmouseover_x_.pdf');
  });

  it('keeps letters of any script, and the extension when the name is cut to 120 characters', () => {
    expect(safeFileName('निविदा दस्तावेज़.pdf')).toBe('निविदा दस्तावेज़.pdf');
    const long = safeFileName(`${'a'.repeat(300)}.pdf`);
    expect(long).toHaveLength(120);
    expect(long.endsWith('.pdf')).toBe(true);
    expect(safeFileName('...')).toBe('file');
  });
});
