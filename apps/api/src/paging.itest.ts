/**
 * C-08: search text is matched literally, every list pages with a cursor and a maximum page size, and paging neither
 * repeats nor skips a row, even when rows share a sort value or a new row arrives between pages.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, q } from '@tf/db';
import { signIn, startApi, USERS, type Signed } from './test-helpers';

let app: INestApplication;
let admin: Signed;
const tag = () => `pg${randomUUID().replace(/-/g, '').slice(0, 10)}`; // letters and digits, unique per test

/** Tenders written straight to the table: enough for the list, without the pipeline's jobs. */
async function insertTenders(titles: string[], extra: (i: number) => string = () => 'now()') {
  const rows = await q<{ id: string }>(
    db(),
    `insert into tenders (tender_number, tender_number_norm, title, buyer, buyer_norm, first_seen_at)
     select 'PG/' || n, 'pg/' || n, title, 'Paging Test Buyer', 'paging test buyer', fs
       from unnest($1::text[], $2::text[], $3::timestamptz[]) as x(n, title, fs)
     returning id`,
    [
      titles.map(() => randomUUID()),
      titles,
      await Promise.all(
        titles.map(async (_t, i) => (await q<{ v: Date }>(db(), `select (${extra(i)})::timestamptz as v`))[0]!.v),
      ),
    ],
  );
  return rows.map((r) => r.id);
}

const list = (query: Record<string, string | number>) => admin.agent.get('/tenders').query({ view: 'all', ...query });

beforeAll(async () => {
  app = await startApi();
  admin = await signIn(app, USERS.admin);
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('C-08 search text is matched literally', () => {
  it('C-08 a % in the search matches a percent sign, not any text', async () => {
    const t = tag();
    await insertTenders([`${t} 100% uptime monitoring`, `${t} 1000 uptime monitoring`]);
    const r = await list({ q: `${t} 100%` });
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: { title: string }) => x.title)).toEqual([`${t} 100% uptime monitoring`]);
  });

  it('C-08 an _ in the search matches an underscore, not any one character', async () => {
    const t = tag();
    await insertTenders([`${t} e_office rollout`, `${t} eXoffice rollout`]);
    const r = await list({ q: `${t} e_office` });
    expect(r.body.items.map((x: { title: string }) => x.title)).toEqual([`${t} e_office rollout`]);
  });

  it('C-08 a word found only inside a document still finds its tender', async () => {
    const t = tag();
    const [id] = await insertTenders([`Document search check ${t.slice(0, 4)}`]);
    const doc = await q<{ id: string }>(
      db(),
      `insert into documents (tender_id, kind, file_name) values ($1, 'bid_document', 'bid.pdf') returning id`,
      [id],
    );
    await db().query(`insert into document_pages (document_id, page, text) values ($1, 3, $2)`, [
      doc[0]!.id,
      `The vendor shall host the ${t} module on a government cloud.`,
    ]);
    const r = await list({ q: t });
    expect(r.body.items.map((x: { id: string }) => x.id)).toEqual([id]);
  });

  it('C-08 the state filter is an exact match, so % matches nothing', async () => {
    expect((await list({ state: '%' })).body.items).toHaveLength(0);
  });

  it('C-08 newToday=false is not read as true', async () => {
    const t = tag();
    await insertTenders([`${t} old listing`], () => `now() - interval '3 days'`);
    expect((await list({ q: t, newToday: 'false' })).body.items).toHaveLength(1);
    expect((await list({ q: t, newToday: 'true' })).body.items).toHaveLength(0);
    expect((await list({ q: t, newToday: 'yes' })).status).toBe(400);
  });
});

describe('C-08 page sizes have a maximum', () => {
  it.each([
    ['/tenders', 101],
    ['/audit', 101],
    ['/review-queue', 101],
    ['/users', 201],
    ['/jobs/failed', 101],
  ])('C-08 %s refuses a limit of %i', async (path, limit) => {
    expect((await admin.agent.get(path).query({ limit })).status).toBe(400);
  });

  it('C-08 the simulator chat refuses more than 100 messages', async () => {
    const me = (await admin.agent.get('/me')).body.user.id as string;
    expect((await admin.agent.get('/simulator/messages').query({ userId: me, limit: 101 })).status).toBe(400);
  });
});

describe('C-08 cursor paging is stable', () => {
  it.each(['newest', 'closing', 'score', 'value'])(
    'C-08 60 tenders a microsecond apart page through by %s with no repeats and none missing',
    async (sort) => {
      const t = tag();
      const ids = await insertTenders(
        Array.from({ length: 60 }, (_, i) => `${t} paging row ${i}`),
        // A microsecond apart: a cursor that rounds the time to a double would repeat or skip rows here.
        (i) => `'2026-12-01 10:00:00.000001+00'::timestamptz + make_interval(secs => ${i} * 0.000001)`,
      );
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let pages = 0; pages < 20; pages++) {
        const r = await list({ q: t, sort, limit: 7, ...(cursor ? { cursor } : {}) });
        expect(r.status).toBe(200);
        seen.push(...r.body.items.map((x: { id: string }) => x.id));
        cursor = r.body.nextCursor ?? undefined;
        if (!cursor) break;
      }
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.sort()).toEqual([...ids].sort());
    },
  );

  it('C-08 a tender that arrives between pages does not repeat or push out a row', async () => {
    const t = tag();
    const ids = await insertTenders(
      Array.from({ length: 10 }, (_, i) => `${t} arrival row ${i}`),
      (i) => `now() - make_interval(mins => ${i + 1})`,
    );
    const first = await list({ q: t, sort: 'newest', limit: 4 });
    await insertTenders([`${t} arrived later`]);
    const rest: string[] = [];
    let cursor: string | null = first.body.nextCursor;
    while (cursor) {
      const r = await list({ q: t, sort: 'newest', limit: 4, cursor });
      rest.push(...r.body.items.map((x: { id: string }) => x.id));
      cursor = r.body.nextCursor;
    }
    const all = [...first.body.items.map((x: { id: string }) => x.id), ...rest];
    expect(all.sort()).toEqual([...ids].sort());
  });

  it.each(['/tenders', '/audit', '/review-queue', '/users', '/jobs/failed'])(
    'C-08 %s refuses a broken or edited cursor with 400',
    async (path) => {
      expect((await admin.agent.get(path).query({ cursor: 'not-a-cursor' })).status).toBe(400);
      const edited = Buffer.from(JSON.stringify(["1'; drop table tenders; --", randomUUID()])).toString('base64url');
      expect((await admin.agent.get(path).query({ cursor: edited })).status).toBe(400);
    },
  );
});

describe('C-08 the other lists page too', () => {
  it('C-08 the audit log pages from newest to oldest', async () => {
    await db().query(
      `insert into audit_log (action, record_type, record_id)
        values ('test.paging', 'test', '1'), ('test.paging', 'test', '2')`,
    );
    const first = await admin.agent.get('/audit').query({ limit: 2 });
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await admin.agent.get('/audit').query({ limit: 2, cursor: first.body.nextCursor });
    expect(Number(second.body.items[0].id)).toBeLessThan(Number(first.body.items[1].id));
  });

  it('C-08 the review queue pages in a fixed order and gives the total on the first page', async () => {
    const t = tag();
    const ids = await insertTenders(Array.from({ length: 5 }, (_, i) => `${t} review row ${i}`));
    await db().query(`insert into review_items (tender_id, kind) select unnest($1::uuid[]), 'needs_checking'`, [ids]);
    const first = await admin.agent.get('/review-queue').query({ limit: 2 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.total).toBeGreaterThanOrEqual(5);
    const seen: string[] = first.body.items.map((x: { id: string }) => x.id);
    let cursor: string | null = first.body.nextCursor;
    while (cursor) {
      const r = await admin.agent.get('/review-queue').query({ limit: 2, cursor });
      expect(r.body.total).toBeNull();
      seen.push(...r.body.items.map((x: { id: string }) => x.id));
      cursor = r.body.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(first.body.total);
  });

  it('C-08 the users list pages by name', async () => {
    const first = await admin.agent.get('/users').query({ limit: 1 });
    expect(first.body.items).toHaveLength(1);
    const second = await admin.agent.get('/users').query({ limit: 1, cursor: first.body.nextCursor });
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);
  });
});
