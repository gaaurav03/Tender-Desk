/**
 * T-05: virus scanning of uploads and downloaded documents, with stand-in scanners. A file with a virus is never
 * stored; a scanner that cannot answer stops the file instead of letting it through.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, q } from '@tf/db';
import type { RawPage, TenderSource } from '@tf/connectors';
import { ScannerUnavailableError, type ScanResult, type VirusScanner } from '@tf/documents';
import { boss, downloadDocuments, overrideServices, stopBoss, svc, uploadDocument, type Actor } from './index';

const SOURCE = 'itest-scan';
const BAD = Buffer.from('%PDF-1.4 pretend this carries a virus');
const scanner = (answer: (b: Uint8Array) => ScanResult | Error): VirusScanner => ({
  name: 'stand-in',
  scan: async (b) => {
    const a = answer(b);
    if (a instanceof Error) throw a;
    return a;
  },
});
const findsVirus = scanner((b) =>
  Buffer.from(b).equals(BAD) ? { clean: false, virus: 'Eicar-Test-Signature' } : { clean: true },
);
const down = scanner(() => new ScannerUnavailableError('The virus scanner is not answering (ECONNREFUSED)'));

const page = (body: Uint8Array, url: string): RawPage => ({
  url,
  status: 200,
  fetchedAt: new Date(),
  contentType: 'application/pdf',
  body: Buffer.from(body),
  hash: createHash('sha256').update(body).digest('hex'),
  serverDate: null,
});
const stub = { id: SOURCE, fetchDocument: async (url: string) => page(BAD, url) } as unknown as TenderSource;

let admin: Actor;
async function tenderWithDocument(): Promise<string> {
  const id = randomUUID();
  await db().query(
    `insert into tenders (id, tender_number, tender_number_norm, title, buyer, buyer_norm, closing_at, closing_time_stated,
        portal_status)
      values ($1, $2, $2, 'Development of a records portal', 'Virus Scan Test Office', 'virus scan test office',
        now() + interval '20 days', true, 'open')`,
    [id, `ITEST/SCAN/${id.slice(0, 8)}`],
  );
  await db().query(
    `insert into tender_sightings (tender_id, source_id, source_ref, doc_urls)
      values ($1, $2, $3, $4)`,
    [id, SOURCE, id, JSON.stringify([{ url: `https://portal.example/doc/${id}.pdf`, kind: 'bid' }])],
  );
  return id;
}

beforeAll(async () => {
  await boss('script');
  svc().sources[SOURCE] = stub;
  await db().query(
    `insert into sources (id, name, type, status, check_intervals, request_limits, policy_review)
      values ($1, 'Virus scan stub portal', 'portal', 'active', '{}', '{}', '{"decision":"allowed"}')
     on conflict (id) do nothing`,
    [SOURCE],
  );
  const a = (await one<{ id: string; name: string }>(db(), `select id, name from users where role = 'admin' limit 1`))!;
  admin = { id: a.id, name: a.name, role: 'admin' };
});
afterAll(async () => {
  delete svc().sources[SOURCE];
  await stopBoss();
  await closeDb();
});

describe('T-05 virus scanning', () => {
  it('T-05 a downloaded file with a virus is not kept, and a person is asked to look', async () => {
    const restore = overrideServices({ scanner: findsVirus });
    try {
      const id = await tenderWithDocument();
      await downloadDocuments(id);
      const docs = await q<{ read_status: string; error: string; storage_key: string | null }>(
        db(),
        'select read_status, error, storage_key from documents where tender_id = $1',
        [id],
      );
      expect(docs).toEqual([
        {
          read_status: 'failed',
          error: 'Virus found (Eicar-Test-Signature); the file was not kept',
          storage_key: null,
        },
      ]);
      const review = await one<{ detail: { reason: string } }>(
        db(),
        `select detail from review_items where tender_id = $1 and kind = 'unreadable_document' and state = 'open'`,
        [id],
      );
      expect(review!.detail.reason).toBe('Virus found: Eicar-Test-Signature');
    } finally {
      restore();
    }
  });

  it('T-05 when the scanner cannot answer, the download fails and is tried again later', async () => {
    const restore = overrideServices({ scanner: down });
    try {
      const id = await tenderWithDocument();
      await expect(downloadDocuments(id)).rejects.toBeInstanceOf(ScannerUnavailableError);
      // Nothing recorded, so the retry downloads it again; it is not shown as "needs manual download".
      expect(await q(db(), 'select 1 from documents where tender_id = $1', [id])).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('T-05 an uploaded file with a virus is refused by name, and nothing is stored', async () => {
    const restore = overrideServices({ scanner: findsVirus });
    try {
      const id = await tenderWithDocument();
      const err = await uploadDocument(admin, id, { name: 'scope.pdf', body: BAD }, null).catch((e: Error) => e);
      expect(err).toMatchObject({
        code: 'VIRUS_FOUND',
        status: 422,
        message: 'scope.pdf contains a virus (Eicar-Test-Signature) and was not saved.',
      });
      expect(await q(db(), 'select 1 from documents where tender_id = $1', [id])).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('T-05 an upload while the scanner is down is refused with a 503, not let through', async () => {
    const restore = overrideServices({ scanner: down });
    try {
      const id = await tenderWithDocument();
      const err = await uploadDocument(
        admin,
        id,
        { name: 'scope.pdf', body: Buffer.from('%PDF-1.4 fine') },
        null,
      ).catch((e: Error) => e);
      expect(err).toMatchObject({ code: 'SCANNER_UNAVAILABLE', status: 503 });
    } finally {
      restore();
    }
  });
});
