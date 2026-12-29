/**
 * C-05: a document that cannot be read never holds its tender up, and work whose job died is found and moved
 * on by the sweeper.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, q, QUEUE_SCHEMA } from '@tf/db';
import {
  addManualTender,
  aiSpentTodayPaise,
  assessTender,
  boss,
  JOBS,
  MAX_READ_ATTEMPTS,
  overrideServices,
  readDocument,
  stopBoss,
  svc,
  sweepStuckWork,
  type Actor,
} from './index';

const PDF = readFileSync(join(__dirname, '..', '..', 'connectors', 'fixtures', 'gem', 'bid-gicre.pdf'));
let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`.toUpperCase();

async function tenderWithDocument() {
  const neha = (await one<Actor>(db(), `select * from users where email = 'neha@northwind.example'`))!;
  const id = uniq();
  const t = await addManualTender(
    neha,
    {
      title: `Development of HRMS web application ${id}`,
      buyer: `Stuck Work Buyer ${id}`,
      tenderNumber: `STUCK/${id}`,
      closingAt: new Date(Date.now() + 20 * 86_400_000),
      closingTimeStated: true,
      valueText: '40 lakh',
      sourceLabel: 'Integration test',
    },
    [{ name: 'bid.pdf', body: PDF }],
  );
  const [doc] = await q<{ id: string }>(db(), 'select id from documents where tender_id = $1', [t.id]);
  return { tenderId: t.id, documentId: doc!.id };
}

const docState = (id: string) =>
  one<{ read_status: string; read_attempts: number; error: string | null }>(
    db(),
    'select read_status, read_attempts, error from documents where id = $1',
    [id],
  );

const queued = async (name: string, key: string) =>
  (await one<{ n: number }>(
    db(),
    `select count(*)::int n from ${QUEUE_SCHEMA}.job where name = $1 and singleton_key = $2
      and state in ('created', 'retry')`,
    [name, key],
  ))!.n;

let restore: (() => void) | null = null;
beforeAll(async () => {
  await boss('script');
});
afterEach(() => {
  restore?.();
  restore = null;
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

describe('C-05 a document that always fails does not leave its tender stuck', () => {
  it('C-05 EC-26 after the last try the document is failed, a person is asked, and the tender is assessed', async () => {
    const { tenderId, documentId } = await tenderWithDocument();
    const files = svc().files;
    restore = overrideServices({
      files: {
        put: (k, b) => files.put(k, b),
        get: async () => {
          throw new Error('storage unavailable (drill)');
        },
      },
    });

    for (let i = 1; i < MAX_READ_ATTEMPTS; i++) {
      await expect(readDocument(documentId)).rejects.toThrow('storage unavailable'); // the queue retries these
      expect((await docState(documentId))!.read_status).toBe('pending');
    }
    await readDocument(documentId); // the last try does not throw: the job is done, the document is not
    const doc = (await docState(documentId))!;
    expect(doc.read_status).toBe('failed');
    expect(doc.read_attempts).toBe(MAX_READ_ATTEMPTS);
    expect(doc.error).toMatch(/Could not be read after 3 tries: storage unavailable/);

    const review = await one<{ kind: string }>(
      db(),
      `select kind from review_items where tender_id = $1 and state = 'open'`,
      [tenderId],
    );
    expect(review?.kind).toBe('unreadable_document');
    expect(await queued(JOBS.assess, `assess:${tenderId}`)).toBeGreaterThan(0);

    await assessTender(tenderId); // what the queued job does
    const t = await one<{ pipeline_stage: string }>(db(), 'select pipeline_stage from tenders where id = $1', [
      tenderId,
    ]);
    expect(t!.pipeline_stage).toBe('assessed');

    await readDocument(documentId); // a later stray retry leaves it failed
    expect((await docState(documentId))!.read_status).toBe('failed');
  });
});

describe('C-05 the sweeper moves on work whose job died', () => {
  const stale = (id: string, attempts: number) =>
    db().query(
      `update documents set read_status = 'reading', read_attempts = $2, read_started_at = now() - interval '1 hour'
       where id = $1`,
      [id, attempts],
    );

  it('C-05 a read whose worker died is queued again', async () => {
    const { documentId } = await tenderWithDocument();
    await stale(documentId, 1);
    const r = await sweepStuckWork();
    expect(r.documentsRequeued).toBeGreaterThan(0);
    expect((await docState(documentId))!.read_status).toBe('pending');
    expect(await queued(JOBS.read, `read:${documentId}`)).toBeGreaterThan(0);
  });

  it('C-05 a read that died on its last try is failed, and its tender queued for assessment', async () => {
    const { tenderId, documentId } = await tenderWithDocument();
    await stale(documentId, MAX_READ_ATTEMPTS);
    await sweepStuckWork();
    expect((await docState(documentId))!.read_status).toBe('failed');
    expect(await queued(JOBS.assess, `assess:${tenderId}`)).toBeGreaterThan(0);
  });

  it('C-05 a slow read that still holds its lease is left alone', async () => {
    const { documentId } = await tenderWithDocument();
    await stale(documentId, 1);
    await db().query(
      `insert into job_leases (key, holder, expires_at) values ($1, gen_random_uuid(), now() + interval '1 minute')`,
      [`document.read:${documentId}`],
    );
    await sweepStuckWork();
    expect((await docState(documentId))!.read_status).toBe('reading');
    await db().query('delete from job_leases where key = $1', [`document.read:${documentId}`]);
  });

  it('C-05 a tender left in "listed" is queued for classification again', async () => {
    const { tenderId, documentId } = await tenderWithDocument();
    await db().query(`update documents set read_status = 'read' where id = $1`, [documentId]);
    await db().query(
      `update tenders set pipeline_stage = 'listed', first_seen_at = now() - interval '2 hours' where id = $1`,
      [tenderId],
    );
    await sweepStuckWork();
    expect(await queued(JOBS.classify, `classify:${tenderId}`)).toBeGreaterThan(0);
  });

  it('C-02 an AI reservation left by a dead process is abandoned but still counts against the cap', async () => {
    const insert = (minutesAgo: number) =>
      one<{ id: string }>(
        db(),
        `insert into ai_calls (provider, model, prompt_version, input_hash, ok, state, reserved_paise, created_at)
         values ('claude', 'test', 'test', $1, false, 'reserved', 5000, now() - ($2 || ' minutes')::interval)
         returning id`,
        [uniq(), minutesAgo],
      );
    const old = (await insert(20))!.id;
    const fresh = (await insert(1))!.id;
    const spentBefore = await aiSpentTodayPaise();
    await sweepStuckWork();
    const state = async (id: string) =>
      (await one<{ state: string }>(db(), 'select state from ai_calls where id = $1', [id]))!.state;
    expect(await state(old)).toBe('abandoned');
    expect(await state(fresh)).toBe('reserved'); // a call that may still be running is left alone
    expect(await aiSpentTodayPaise()).toBe(spentBefore);
    await db().query(`delete from ai_calls where id = any($1)`, [[old, fresh]]);
  });
});
