import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one } from '@tf/db';
import { signIn, startApi, USERS, type Signed } from './test-helpers';
import { uploadDir, uploadPath } from './uploads';

let app: INestApplication;
let member: Signed;
let tenderId: string;

const ORIGIN = 'http://localhost:3000';
const pdf = (tag: string) => Buffer.from(`%PDF-1.4\n% ${tag}\n1 0 obj << >> endobj\n%%EOF\n`);
const upload = (file: Buffer, name: string) =>
  member.agent
    .post(`/tenders/${tenderId}/documents`)
    .set('origin', ORIGIN)
    .set('x-csrf-token', member.csrf)
    .attach('file', file, name);
const leftovers = () => (existsSync(uploadDir()) ? readdirSync(uploadDir()) : []);

beforeAll(async () => {
  app = await startApi();
  member = await signIn(app, USERS.member);
  // Its own tender, added by hand, so the test does not depend on what other files left behind.
  const added = await member.agent
    .post('/tenders')
    .set('origin', ORIGIN)
    .set('x-csrf-token', member.csrf)
    .field('title', 'Upload checks: document portal for testing')
    .field('buyer', 'Upload Test Department')
    .field('closingAt', '01-01-2030 15:00')
    .field('sourceLabel', 'test');
  expect(added.status).toBe(201);
  tenderId = added.body.id;
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('S-04 uploads', () => {
  it('S-04 refuses a PDF renamed .exe and a program renamed .pdf, and keeps no temporary file', async () => {
    const asExe = await upload(pdf('exe'), 'bid.exe');
    expect(asExe.status).toBe(422);
    const program = await upload(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]), 'bid.pdf');
    expect(program.status).toBe(422);
    expect(program.body.code).toBe('TYPE_MISMATCH');
    expect(program.body.requestId).toBeTruthy();
    expect(leftovers()).toEqual([]);
  });

  it('S-04 refuses a file over the limit with 413 and a message for people, leaving no partial file', async () => {
    const r = await upload(Buffer.concat([pdf('big'), Buffer.alloc(26 * 1024 * 1024)]), 'big.pdf');
    expect(r.status).toBe(413);
    expect(r.body.message).toBe('Files must be 25 MB or smaller');
    expect(leftovers()).toEqual([]);
  });

  it('S-04 a control character in the file name is refused before the file is stored, in words for people', async () => {
    const r = await upload(pdf('bell'), 'bid\u0007.pdf');
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'BAD_UPLOAD', message: expect.stringMatching(/Choose the file again/) });
    expect(leftovers()).toEqual([]);
  });

  it('S-04 refuses more files than allowed in one request', async () => {
    let req = member.agent
      .post('/tenders')
      .set('origin', ORIGIN)
      .set('x-csrf-token', member.csrf)
      .field('title', 'Upload limit check')
      .field('buyer', 'Test buyer')
      .field('closingAt', '01-01-2030 15:00')
      .field('sourceLabel', 'test');
    for (let i = 0; i < 6; i++) req = req.attach('files', pdf(`many-${i}`), `f${i}.pdf`);
    const r = await req;
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('TOO_MANY_FILES');
    expect(leftovers()).toEqual([]);
  });

  it('S-04 keeps a new upload closed until the reader has read it (quarantine), with a safe stored name', async () => {
    const r = await upload(pdf('quarantine'), '../../etc/bid<b>.pdf');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.documentId as string;
    const doc = await one<{ file_name: string; read_status: string }>(
      db(),
      'select file_name, read_status from documents where id = $1',
      [id],
    );
    expect(doc).toMatchObject({ file_name: 'bid_b_.pdf', read_status: 'pending' });

    const closed = await member.agent.get(`/documents/${id}/link`);
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe('QUARANTINED');

    await db().query(`update documents set read_status = 'read' where id = $1`, [id]);
    const open = await member.agent.get(`/documents/${id}/link`);
    expect(open.status).toBe(200);
    const file = await member.agent.get(open.body.url.replace(/^\/api/, ''));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(leftovers()).toEqual([]);
  });

  it('S-04 a file link made before the file failed its reading no longer opens it', async () => {
    const r = await upload(pdf('fails-later'), 'later.pdf');
    const id = r.body.documentId as string;
    await db().query(`update documents set read_status = 'read' where id = $1`, [id]);
    const link = (await member.agent.get(`/documents/${id}/link`)).body.url as string;
    await db().query(`update documents set read_status = 'failed' where id = $1`, [id]);
    const file = await member.agent.get(link.replace(/^\/api/, ''));
    expect(file.status).toBe(409);
    expect(file.body.message).toMatch(/could not be read safely/);
  });
});

describe('S-04 temporary upload paths', () => {
  it('S-04 reads and removes only files named by the server in the upload folder', () => {
    const name = '0b8f3c1e-6a2d-4f5b-9c7e-1d2a3b4c5d6e';
    expect(uploadPath({ originalname: 'a.pdf', path: join(uploadDir(), name), size: 1 })).toBe(join(uploadDir(), name));
    for (const path of ['/etc/passwd', `${uploadDir()}/../secret`, `${uploadDir()}/notes.txt`, ''])
      expect(() => uploadPath({ originalname: 'a.pdf', path, size: 1 }), path).toThrow('Not a temporary upload');
  });
});
