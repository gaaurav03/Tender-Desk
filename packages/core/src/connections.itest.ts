/**
 * C-01: no network or AI call is made while a database connection is held. A fake provider records how many
 * pool connections are checked out at the moment it is called; the answer must be none.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DeterministicReader, type AiReader, type AiResult } from '@tf/documents';
import { closeDb, db, one, q } from '@tf/db';
import { addManualTender, boss, classifyTender, overrideServices, readDocument, stopBoss, type Actor } from './index';

const PDF = readFileSync(join(__dirname, '..', '..', 'connectors', 'fixtures', 'gem', 'bid-gicre.pdf'));
let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`.toUpperCase();

/** Connections the app's pool has handed out and not had back. */
const checkedOut = () => db().totalCount - db().idleCount;

/** Answers like the rule-based reader, slowly, noting what the pool looked like while it "thought". */
class WatchingAi implements AiReader {
  readonly provider = 'watching-ai';
  readonly model = 'fake-model';
  readonly promptVersion = `watch-${uniq()}`; // fresh, so no cached answer is reused
  seen: number[] = [];
  private inner = new DeterministicReader({});
  private async watch<T>(r: Promise<AiResult<T>>): Promise<AiResult<T>> {
    this.seen.push(checkedOut());
    await new Promise((done) => setTimeout(done, 200)); // a slow provider
    this.seen.push(checkedOut());
    return r;
  }
  classifyListing(i: Parameters<AiReader['classifyListing']>[0], r: Parameters<AiReader['classifyListing']>[1]) {
    return this.inner.classifyListing(i, r);
  }
  readFreeForm(i: Parameters<AiReader['readFreeForm']>[0], r: Parameters<AiReader['readFreeForm']>[1]) {
    return this.watch(this.inner.readFreeForm(i, r));
  }
  translate(t: string) {
    return this.watch(this.inner.translate(t));
  }
  async worstCaseCostPaise() {
    return 0;
  }
}

const neha = async () => (await one<Actor>(db(), `select * from users where email = 'neha@northwind.example'`))!;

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

describe('C-01 a slow AI call holds no database connection', () => {
  it('C-01 reading a document: no connection is held while the AI reads it', async () => {
    const ai = new WatchingAi();
    restore = overrideServices({ ai });
    const id = uniq();
    const t = await addManualTender(
      await neha(),
      {
        title: `Development of HRMS web application ${id}`,
        buyer: `Connection Test Buyer ${id}`,
        tenderNumber: `CONN/${id}`,
        closingAt: new Date(Date.now() + 20 * 86_400_000),
        closingTimeStated: true,
        valueText: '40 lakh',
        sourceLabel: 'Integration test',
      },
      [{ name: 'bid.pdf', body: PDF }],
    );
    const [doc] = await q<{ id: string }>(db(), 'select id from documents where tender_id = $1', [t.id]);
    await readDocument(doc!.id);

    expect(ai.seen.length).toBeGreaterThan(0); // the AI was asked...
    expect(Math.max(...ai.seen)).toBe(0); // ...and nothing was checked out while it answered
    const read = await one<{ read_status: string }>(db(), 'select read_status from documents where id = $1', [doc!.id]);
    expect(read!.read_status).toBe('read');
  });

  it('C-01 EC-12 translating a regional-language title: added by hand or found on a portal, no lock is held', async () => {
    const ai = new WatchingAi();
    restore = overrideServices({ ai });
    const id = uniq();
    const t = await addManualTender(
      await neha(),
      {
        title: `नगर निगम के लिए मोबाइल ऐप एवं डैशबोर्ड का विकास ${id}`,
        buyer: `Connection Test Buyer ${id}`,
        tenderNumber: `CONN/${id}`,
        closingAt: new Date(Date.now() + 20 * 86_400_000),
        closingTimeStated: true,
        valueText: null,
        sourceLabel: 'Integration test',
      },
      [],
    );
    expect(ai.seen.length).toBeGreaterThan(0);
    expect(Math.max(...ai.seen)).toBe(0);
    const added = await one<{ title_en: string | null }>(db(), 'select title_en from tenders where id = $1', [t.id]);
    expect(added!.title_en).toBeTruthy();

    // The portal path: the same tender as a fresh listing, classified by the worker. A new title, so the answer
    // is not taken from the AI answer cache.
    ai.seen = [];
    await db().query(`update tenders set pipeline_stage = 'listed', title_en = null, title = $2 where id = $1`, [
      t.id,
      `पोर्टल का विकास ${uniq()}`,
    ]);
    await classifyTender(t.id);
    expect(ai.seen.length).toBeGreaterThan(0);
    expect(Math.max(...ai.seen)).toBe(0);
    const classified = await one<{ title_en: string | null; pipeline_stage: string }>(
      db(),
      'select title_en, pipeline_stage from tenders where id = $1',
      [t.id],
    );
    expect(classified!.title_en).toBeTruthy();
    expect(classified!.pipeline_stage).not.toBe('listed');
  });
});
