/**
 * T-05: sources whose tenders arrive one by one (the alert mailbox, a licensed feed). A check that finds nothing is
 * normal for them, and a tender missing from the next check has not disappeared.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one } from '@tf/db';
import type { ListedTender, RawPage, TenderSource } from '@tf/connectors';
import { boss, runSourceCheck, stopBoss, svc } from './index';

const SOURCE = 'itest-stream';
let rows: ListedTender[] = [];
let detailAsked = 0;

const page = (body: string): RawPage => ({
  url: 'imap:INBOX',
  status: 200,
  fetchedAt: new Date(),
  contentType: 'application/json',
  body: Buffer.from(body),
  hash: createHash('sha256').update(body).digest('hex'),
});

const stub: TenderSource = {
  id: SOURCE,
  listing: 'stream',
  planRequests: (checkType) => [{ checkType, page: 1 }],
  fetchPage: async () => page(JSON.stringify(rows)),
  parsePage: (p) => ({
    tenders: (JSON.parse(p.body.toString()) as ListedTender[]).map((r) => ({ ...r, closingAt: new Date(r.closingAt) })),
    rejectedRows: [],
    portalTotal: null,
    nextPage: null,
  }),
  fetchDetail: async () => {
    detailAsked++;
    return page('{}');
  },
  parseDetail: () => ({ sourceRef: null, portalStatus: 'unknown', closingAt: null }),
  checkHealth: () => ({ ok: true }),
  fetchDocument: async () => {
    throw new Error('no documents');
  },
};

function alert(ref: string): ListedTender {
  return {
    sourceRef: ref,
    tenderNumber: ref,
    parentNumber: null,
    isReverseAuction: false,
    title: `Annual maintenance of e-Office software ${ref}`,
    fullTitle: null,
    buyer: 'Stream Test Office',
    department: null,
    ministry: null,
    office: null,
    state: null,
    bidType: null,
    quantity: null,
    startAt: null,
    closingAt: new Date(Date.now() + 15 * 86_400_000),
    closingTimeStated: true,
    url: 'https://eprocure.gov.in',
    documentUrl: null,
    changeNoticeUrls: [],
  };
}

beforeAll(async () => {
  await boss('script');
  svc().sources[SOURCE] = stub;
  await db().query(
    `insert into sources (id, name, type, status, check_intervals, request_limits, policy_review)
      values ($1, 'Stream stub', 'portal', 'active', '{}', '{}', '{"decision":"allowed"}') on conflict (id) do nothing`,
    [SOURCE],
  );
});
afterAll(async () => {
  delete svc().sources[SOURCE];
  await stopBoss();
  await closeDb();
});

describe('T-05 stream sources', () => {
  it('T-05 an inbox with no new alert is a successful check, not "zero rows" (EC-06 is for lists)', async () => {
    rows = [];
    const run = await runSourceCheck(SOURCE, 'fast');
    expect(run.status).toBe('succeeded');
  });

  it("T-05 a tender from yesterday is not in today's check, and nobody asks whether it disappeared", async () => {
    const ref = `CPPP/${Date.now().toString(36).toUpperCase()}`;
    rows = [alert(ref)];
    expect((await runSourceCheck(SOURCE, 'fast')).status).toBe('succeeded');
    rows = [];
    detailAsked = 0;
    expect((await runSourceCheck(SOURCE, 'nightly')).status).toBe('succeeded');
    expect(detailAsked).toBe(0);
    const t = await one<{ portal_status: string }>(
      db(),
      `select t.portal_status from tenders t join tender_sightings s on s.tender_id = t.id
        where s.source_id = $1 and s.source_ref = $2`,
      [SOURCE, ref],
    );
    expect(t!.portal_status).toBe('open');
  });
});
