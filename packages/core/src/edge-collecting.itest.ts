/**
 * PRD §11 edge cases for collecting and for what the portal links to (change notices, downloads), against the real
 * database and queue. A stub connector stands in for the portal, so each test decides exactly what the "portal"
 * returns; everything after it (the run, saving, catch-up, the clock check, the nightly disappearance check,
 * downloading, reading, scoring, alerts) is the real code.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, db, one, q, tx } from '@tf/db';
import type { ListedTender, RawPage, TenderDetail, TenderSource } from '@tf/connectors';
import {
  applyTenderChanges,
  assessTender,
  boss,
  downloadDocuments,
  readDocument,
  runSourceCheck,
  saveListing,
  stopBoss,
  svc,
} from './index';

const SOURCE = 'itest-portal';
const DAY = 86_400_000;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`.toUpperCase();
const inDays = (d: number) => new Date(Date.now() + d * DAY);

function listed(over: Partial<ListedTender> = {}): ListedTender {
  const id = uniq();
  return {
    sourceRef: `REF-${id}`,
    tenderNumber: `ITEST/B/${id}`,
    parentNumber: null,
    isReverseAuction: false,
    title: `Development of a web portal for licence applications ${id}`,
    fullTitle: null,
    buyer: `Edge Case Test Buyer ${id}`,
    department: null,
    ministry: null,
    office: null,
    state: 'Maharashtra',
    bidType: 'service',
    quantity: null,
    startAt: null,
    closingAt: inDays(20),
    closingTimeStated: true,
    url: `https://portal.example/bid/${id}`,
    documentUrl: null,
    changeNoticeUrls: [],
    ...over,
  };
}

/** What the stub portal returns. Each test sets it. A file is its bytes, or the error its download fails with. */
const portal: {
  rows: ListedTender[];
  skewSeconds: number;
  detail: () => TenderDetail;
  files: Record<string, Uint8Array | Error>;
} = {
  rows: [],
  skewSeconds: 0,
  detail: () => ({ sourceRef: null, portalStatus: 'open', closingAt: null }),
  files: {},
};

const page = (body: string | Uint8Array, url = 'https://portal.example/list'): RawPage => {
  const fetchedAt = new Date();
  return {
    url,
    status: 200,
    fetchedAt,
    contentType: 'application/json',
    body: Buffer.from(body),
    hash: createHash('sha256').update(body).digest('hex'),
    serverDate: new Date(fetchedAt.getTime() - portal.skewSeconds * 1000),
  };
};

const stub: TenderSource = {
  id: SOURCE,
  listing: 'paged',
  planRequests: (checkType) => [{ checkType, page: 1 }],
  fetchPage: async () => page(JSON.stringify(portal.rows)),
  parsePage: (p) => ({
    tenders: (JSON.parse(p.body.toString()) as ListedTender[]).map((r) => ({
      ...r,
      closingAt: new Date(r.closingAt),
      startAt: r.startAt ? new Date(r.startAt) : null,
    })),
    rejectedRows: [],
    portalTotal: null,
    nextPage: null,
  }),
  fetchDetail: async () => page('{}'),
  parseDetail: () => portal.detail(),
  checkHealth: () => ({ ok: true }),
  fetchDocument: async (url) => {
    const file = portal.files[url];
    if (!file) throw new Error('404 Not Found');
    if (file instanceof Error) throw file;
    return page(file, url);
  },
};

const tenderOf = (sourceRef: string) =>
  one<{ id: string; portal_status: string; quiet_import: boolean; version: number }>(
    db(),
    `select t.* from tenders t join tender_sightings s on s.tender_id = t.id where s.source_id = $1
      and s.source_ref = $2`,
    [SOURCE, sourceRef],
  );
/** A one-page text PDF in the GeM label layout. General terms fill the page: a near-empty page reads as a scan. */
async function textPdf(labels: string[]): Promise<Uint8Array> {
  const terms = Array.from(
    { length: 6 },
    (_, i) => `General terms of this bid apply to every bidder. Clause ${i + 1}.`,
  );
  const lines = ['Bid Details', ...labels, ...terms];
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  lines.forEach((l, i) => pg.drawText(l, { x: 50, y: 780 - i * 22, size: 12, font }));
  return doc.save();
}

/** The document steps as the worker runs them: download what the portal links to, then read each new file. */
async function downloadAndRead(tenderId: string) {
  await downloadDocuments(tenderId);
  const docs = await q<{ id: string }>(
    db(),
    `select id from documents where tender_id = $1 and read_status = 'pending'`,
    [tenderId],
  );
  for (const d of docs) await readDocument(d.id);
}

const adminMessages = (type: string) =>
  q<{ text: string }>(db(), `select body->>'text' as text from messages where type = $1 order by created_at`, [type]);

beforeAll(async () => {
  await boss('script');
  svc().sources[SOURCE] = stub;
  await db().query(
    `insert into sources (id, name, type, status, check_intervals, request_limits, policy_review)
      values ($1, 'Edge case stub portal', 'portal', 'active', '{}', '{}', '{"decision":"allowed"}')
     on conflict (id) do nothing`,
    [SOURCE],
  );
});

beforeEach(() => {
  portal.rows = [];
  portal.skewSeconds = 0;
  portal.detail = () => ({ sourceRef: null, portalStatus: 'open', closingAt: null });
  portal.files = {};
});

afterAll(async () => {
  delete svc().sources[SOURCE];
  await stopBoss();
  await closeDb();
});

describe('PRD §11 collecting', () => {
  it('EC-10 the first run imports quietly and sends one summary, not one alert each', async () => {
    portal.rows = Array.from({ length: 12 }, () => listed());
    const run = await runSourceCheck(SOURCE, 'fast');
    expect(run.status).toBe('succeeded');
    for (const r of portal.rows) expect((await tenderOf(r.sourceRef))!.quiet_import).toBe(true);
    const summaries = await adminMessages('import_summary');
    expect(summaries).toHaveLength(1 * (await q(db(), `select 1 from users where role = 'admin' and active`)).length);
    expect(summaries[0]!.text).toContain('First import finished');
    expect(summaries[0]!.text).toContain('12 open tenders');
  });

  it('EC-09 after downtime a fast check becomes a catch-up: one summary, instant alerts only for those closing soon', async () => {
    await db().query(`update sources set last_success_at = now() - interval '6 hours' where id = $1`, [SOURCE]);
    const soon = listed({ closingAt: inDays(3) });
    const later = listed({ closingAt: inDays(20) });
    portal.rows = [soon, later];
    const before = (await adminMessages('import_summary')).length;
    await runSourceCheck(SOURCE, 'fast');
    const run = await one<{ check_type: string }>(
      db(),
      'select check_type from source_runs where source_id = $1 order by id desc limit 1',
      [SOURCE],
    );
    expect(run!.check_type).toBe('catchup');
    expect((await tenderOf(soon.sourceRef))!.quiet_import).toBe(false); // closes within 5 days: alerts individually
    expect((await tenderOf(later.sourceRef))!.quiet_import).toBe(true);
    const summaries = await adminMessages('import_summary');
    expect(summaries.length).toBeGreaterThan(before);
    expect(summaries.at(-1)!.text).toContain('Catch-up finished');
  });

  it('EC-01 rows pushed to the next page mid-run are saved once: saves are repeat-safe', async () => {
    const shifted = listed();
    portal.rows = [listed(), shifted];
    await runSourceCheck(SOURCE, 'fast');
    portal.rows = [listed(), listed(), shifted]; // new bids pushed it down: the next page sees it again
    await runSourceCheck(SOURCE, 'fast');
    const rows = await q(db(), `select 1 from tender_sightings where source_id = $1 and source_ref = $2`, [
      SOURCE,
      shifted.sourceRef,
    ]);
    expect(rows).toHaveLength(1);
    const again = await saveListing(SOURCE, shifted, { quiet: false, runStartedAt: new Date() });
    expect(again.outcome).toBe('unchanged');
  });

  it('EC-02 the same bid twice in one run is one tender with one sighting', async () => {
    const twice = listed();
    portal.rows = [twice, listed(), twice];
    await runSourceCheck(SOURCE, 'fast');
    const sightings = await q<{ tender_id: string }>(
      db(),
      'select tender_id from tender_sightings where source_id = $1 and source_ref = $2',
      [SOURCE, twice.sourceRef],
    );
    expect(sightings).toHaveLength(1);
    const tenders = await q(db(), 'select 1 from tenders where tender_number = $1', [twice.tenderNumber]);
    expect(tenders).toHaveLength(1);
  });

  it('EC-17 an automatic extension is saved like any other: a new version, nothing predicted', async () => {
    const bid = listed({ closingAt: inDays(4) });
    await saveListing(SOURCE, bid, { quiet: false, runStartedAt: new Date() });
    const before = (await tenderOf(bid.sourceRef))!;
    const extended = { ...bid, closingAt: inDays(11) }; // GeM moved it on its own: too few bids
    const r = await saveListing(SOURCE, extended, { quiet: false, runStartedAt: new Date() });
    expect(r.outcome).toBe('changed');
    const after = (await tenderOf(bid.sourceRef))!;
    expect(after.version).toBe(before.version + 1);
    const v = await one<{ changes: { field: string; new: string }[] }>(
      db(),
      'select changes from tender_versions where tender_id = $1 order by version desc limit 1',
      [after.id],
    );
    expect(v!.changes.find((x) => x.field === 'closing_at')!.new).toBe(extended.closingAt.toISOString());
  });

  it('EC-24 a portal clock more than 2 minutes off is recorded and the admin is told', async () => {
    portal.skewSeconds = 300;
    portal.rows = [listed()];
    const run = await runSourceCheck(SOURCE, 'fast');
    expect(run.status).toBe('succeeded');
    const clock = await one<{ value: { driftSeconds: number } }>(
      db(),
      `select value from settings where key = 'clock'`,
    );
    expect(clock!.value.driftSeconds).toBeGreaterThanOrEqual(299);
    expect((await adminMessages('clock_drift')).at(-1)!.text).toContain('300 seconds');
  });

  it('EC-08 a tender gone from the listing before closing is checked on its own page; a failed check is Unknown, never Cancelled', async () => {
    const stays = listed();
    const unreachable = listed();
    portal.rows = [stays, unreachable];
    await runSourceCheck(SOURCE, 'nightly');
    portal.rows = [listed()]; // the list still loads (zero rows would fail the run, EC-06); these two are gone
    portal.detail = () => {
      throw new Error('detail page timed out');
    };
    await runSourceCheck(SOURCE, 'nightly');
    expect((await tenderOf(unreachable.sourceRef))!.portal_status).toBe('unknown');
    // Its own page says it is still open: it stays open.
    portal.detail = () => ({ sourceRef: stays.sourceRef, portalStatus: 'open', closingAt: null });
    await db().query(`update tenders set portal_status = 'open' where id = $1`, [
      (await tenderOf(stays.sourceRef))!.id,
    ]);
    await runSourceCheck(SOURCE, 'nightly');
    expect((await tenderOf(stays.sourceRef))!.portal_status).toBe('open');
  });

  it('EC-20 a tender the buyer cancelled and published again is linked to it and treated as New', async () => {
    const old = listed({ title: 'Development of citizen grievance portal and mobile app' });
    await saveListing(SOURCE, old, { quiet: false, runStartedAt: new Date() });
    const oldT = (await tenderOf(old.sourceRef))!;
    await tx((c) => applyTenderChanges(c, oldT.id, { portal_status: 'cancelled' }, 'cancelled_on_portal'));
    const reissue = listed({
      buyer: old.buyer,
      title: 'Re-tender: Development of citizen grievance portal and mobile app',
    });
    await saveListing(SOURCE, reissue, { quiet: false, runStartedAt: new Date() });
    const t = await one<{ parent_tender_id: string; relation: string; team_status: string; portal_status: string }>(
      db(),
      'select parent_tender_id, relation, team_status, portal_status from tenders where tender_number = $1',
      [reissue.tenderNumber],
    );
    expect(t).toMatchObject({
      parent_tender_id: oldT.id,
      relation: 'reissue',
      team_status: 'new',
      portal_status: 'open',
    });
    expect((await tenderOf(old.sourceRef))!.portal_status).toBe('cancelled');
  });
});

describe('PRD §11 change notices and documents', () => {
  const docUrl = (name: string) => `https://portal.example/docs/${uniq()}/${name}`;
  const fact = (tenderId: string, field: string) =>
    q<{ value: unknown; source_rank: number; superseded_by: string | null; certainty: string }>(
      db(),
      'select value, source_rank, superseded_by, certainty from facts where tender_id = $1 and field = $2',
      [tenderId, field],
    );

  it('EC-30 the same document under a new name is stored once and not read again', async () => {
    const bytes = await textPdf(['Bid End Date/Time: 05-03-2027 15:00:00']);
    const bid = docUrl('GeM-Bidding-1.pdf');
    const renamed = docUrl('corrigendum-copy.pdf');
    portal.files = { [bid]: bytes, [renamed]: bytes };
    const l = listed({ documentUrl: bid, changeNoticeUrls: [renamed] });
    await saveListing(SOURCE, l, { quiet: false, runStartedAt: new Date() });
    const t = (await tenderOf(l.sourceRef))!;
    await downloadDocuments(t.id);
    await downloadDocuments(t.id); // a retry
    const docs = await q<{ file_name: string }>(db(), 'select file_name from documents where tender_id = $1', [t.id]);
    expect(docs.map((d) => d.file_name)).toEqual(['GeM-Bidding-1.pdf']);
  });

  it('EC-29 a link that has expired or is refused shows "Document needs manual download" and asks for an upload', async () => {
    const bid = docUrl('GeM-Bidding-2.pdf');
    portal.files = { [bid]: new Error('Refused: the address is private (10.0.0.5)') };
    const l = listed({ documentUrl: bid });
    await saveListing(SOURCE, l, { quiet: false, runStartedAt: new Date() });
    const t = (await tenderOf(l.sourceRef))!;
    await downloadDocuments(t.id);
    const d = await one<{ read_status: string; error: string }>(
      db(),
      'select read_status, error from documents where tender_id = $1',
      [t.id],
    );
    expect(d!.read_status).toBe('needs_manual');
    expect(d!.error).toMatch(/^Document needs manual download: Refused/);
    const review = await one(
      db(),
      `select 1 from review_items where tender_id = $1 and kind = 'unreadable_document'
      and state = 'open'`,
      [t.id],
    );
    expect(review).toBeTruthy();
  });

  it('EC-23 a document date older than the portal date: the portal wins for closing, the document is kept as evidence', async () => {
    const closing = new Date('2027-03-15T09:30:00Z'); // 15-03-2027 15:00 IST on the portal
    const bid = docUrl('GeM-Bidding-3.pdf');
    portal.files = { [bid]: await textPdf(['Bid End Date/Time: 13-03-2027 15:00:00']) };
    const l = listed({ documentUrl: bid, closingAt: closing });
    await saveListing(SOURCE, l, { quiet: false, runStartedAt: new Date() });
    const t = (await tenderOf(l.sourceRef))!;
    await downloadAndRead(t.id);
    const row = await one<{ closing_at: Date }>(db(), 'select closing_at from tenders where id = $1', [t.id]);
    expect(row!.closing_at.toISOString()).toBe(closing.toISOString());
    const facts = await fact(t.id, 'closing_at');
    expect(facts.find((f) => f.superseded_by === null)!.source_rank).toBe(2);
    const fromPdf = facts.find((f) => f.source_rank === 4)!;
    expect(fromPdf.superseded_by).not.toBeNull(); // kept, not current
    expect((fromPdf.value as { at: string }).at).toBe('2027-03-13T09:30:00.000Z');
  });

  it('EC-18 a change notice that makes the company ineligible alerts the assignee once', async () => {
    const neha = (await one<{ id: string }>(db(), `select id from users where email = 'neha@northwind.example'`))!;
    const bid = docUrl('GeM-Bidding-4.pdf');
    const notice = docUrl('Corrigendum-1.pdf');
    const turnover = (amount: string) => [`Minimum Average Annual Turnover of the bidder (For 3 Years): ${amount}`];
    // No relaxation, so a shortfall is a Fail and not "Needs checking".
    const noRelaxation = [
      'MSE Relaxation for Years Of Experience and Turnover: No',
      'Startup Relaxation for Years Of Experience and Turnover: No',
    ];
    portal.files = {
      [bid]: await textPdf([...turnover('50,00,000'), ...noRelaxation]),
      [notice]: await textPdf(turnover('5,00,00,000')),
    };
    const l = listed({ documentUrl: bid });
    await saveListing(SOURCE, l, { quiet: false, runStartedAt: new Date() });
    const t = (await tenderOf(l.sourceRef))!;
    await downloadAndRead(t.id);
    await assessTender(t.id);
    const before = await one<{ eligibility: string }>(db(), 'select eligibility from tenders where id = $1', [t.id]);
    expect(before!.eligibility).not.toBe('fail'); // about 98 lakh a year against 50 lakh
    await db().query('update tenders set assignee_id = $2 where id = $1', [t.id, neha.id]);
    const sent = () =>
      q<{ text: string }>(
        db(),
        `select body->>'text' as text from messages where tender_id = $1 and type = 'eligibility_failed'
          and recipient_id = $2`,
        [t.id, neha.id],
      );
    await assessTender(t.id); // a re-score with nothing new tells no one
    expect(await sent()).toHaveLength(0);

    await saveListing(SOURCE, { ...l, changeNoticeUrls: [notice] }, { quiet: false, runStartedAt: new Date() });
    await downloadAndRead(t.id);
    await assessTender(t.id);
    await assessTender(t.id); // a retry of the same step
    const after = await one<{ eligibility: string }>(db(), 'select eligibility from tenders where id = $1', [t.id]);
    expect(after!.eligibility).toBe('fail');
    const msgs = await sent();
    expect(msgs.length).toBeGreaterThan(0);
    expect(new Set(msgs.map((m) => m.text)).size).toBe(1); // one alert, on each of its channels
    expect(msgs[0]!.text).toMatch(/turnover/i);
  });
});
