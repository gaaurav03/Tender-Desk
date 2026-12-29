/**
 * D-027: on a host that bills outbound traffic, an idle demo must not talk to the database all day. The worker
 * asks once which queues have work, and a portal check that finds a listing unchanged writes one small update.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, q } from '@tf/db';
import { DAY } from '@tf/domain';
import { type ListedTender } from '@tf/connectors';
import { boss, readyQueues, saveListing, stopBoss } from './index';

const SOURCE = 'itest-quiet';
let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`.toUpperCase();

function listed(): ListedTender {
  const id = uniq();
  return {
    sourceRef: `QUIET-${id}`,
    tenderNumber: `ITEST/Q/${id}`,
    parentNumber: null,
    isReverseAuction: false,
    title: `Development of a grievance portal ${id}`,
    fullTitle: `Development and maintenance of a citizen grievance portal ${id}`,
    buyer: `Quiet Worker Test Buyer ${id}`,
    department: 'Department of Administrative Reforms',
    ministry: null,
    office: null,
    state: 'Maharashtra',
    bidType: 'service',
    quantity: null,
    startAt: null,
    closingAt: new Date(Date.now() + 20 * DAY),
    closingTimeStated: true,
    url: `https://portal.example/bid/${id}`,
    documentUrl: `https://portal.example/doc/${id}.pdf`,
    changeNoticeUrls: [],
  };
}

beforeAll(async () => {
  await boss('script');
  await q(
    db(),
    `insert into sources (id, name, type, status, check_intervals, request_limits, policy_review)
      values ($1, 'Quiet worker stub portal', 'portal', 'active', '{}', '{}', '{"decision":"allowed"}')
     on conflict (id) do nothing`,
    [SOURCE],
  );
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

describe('D-027 a quiet worker on a small host', () => {
  it('D-027 one query names the queues with a job ready now, and leaves out jobs that are not due yet', async () => {
    const b = await boss('script');
    const now = `itest.ready.${uniq().toLowerCase()}`;
    const later = `itest.later.${uniq().toLowerCase()}`;
    await b.createQueue(now);
    await b.createQueue(later);
    await b.send(now, {});
    await b.send(later, {}, { startAfter: 3600 });

    const ready = await readyQueues();
    expect(ready.has(now)).toBe(true);
    expect(ready.has(later)).toBe(false);

    // Once taken, the job is active, and the queue is no longer ready.
    const [job] = await b.fetch(now);
    expect(job).toBeDefined();
    expect((await readyQueues()).has(now)).toBe(false);
  });

  it('D-027 a listing seen again unchanged is reported unchanged, with only its last-seen time written', async () => {
    const l = listed();
    const first = await saveListing(SOURCE, l, { quiet: true, runStartedAt: new Date() });
    expect(first.outcome).toBe('new');
    const before = (await one<{ last_seen_at: Date; versions: number }>(
      db(),
      `select s.last_seen_at, (select count(*)::int from tender_versions v where v.tender_id = s.tender_id) as versions
         from tender_sightings s where s.source_id = $1 and s.source_ref = $2`,
      [SOURCE, l.sourceRef],
    ))!;

    // The stored listing comes back from jsonb with its keys in another order: still the same listing, so the
    // check neither rewrites it nor locks the tender. Someone holding the tender (an edit) does not hold it up.
    const holder = await db().connect();
    let again: Awaited<ReturnType<typeof saveListing>> | 'waited for the tender lock';
    try {
      await holder.query('begin');
      await holder.query('select id from tenders where id = $1 for update', [first.tenderId]);
      again = await Promise.race([
        saveListing(SOURCE, { ...l }, { quiet: false, runStartedAt: new Date() }),
        new Promise<'waited for the tender lock'>((r) => setTimeout(() => r('waited for the tender lock'), 3000)),
      ]);
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(again).toEqual({ outcome: 'unchanged', tenderId: first.tenderId });
    const after = (await one<{ last_seen_at: Date; versions: number }>(
      db(),
      `select s.last_seen_at, (select count(*)::int from tender_versions v where v.tender_id = s.tender_id) as versions
         from tender_sightings s where s.source_id = $1 and s.source_ref = $2`,
      [SOURCE, l.sourceRef],
    ))!;
    expect(after.versions).toBe(before.versions);
    expect(after.last_seen_at.getTime()).toBeGreaterThanOrEqual(before.last_seen_at.getTime());

    // A real change still goes through the full path.
    const moved = await saveListing(
      SOURCE,
      { ...l, closingAt: new Date(l.closingAt.getTime() + 2 * DAY) },
      { quiet: false, runStartedAt: new Date() },
    );
    expect(moved.outcome).toBe('changed');
  });

  it('D-027 an unchanged listing still opens an upcoming tender once its start has passed', async () => {
    const l = { ...listed(), startAt: new Date(Date.now() + 1500) };
    const { tenderId } = await saveListing(SOURCE, l, { quiet: true, runStartedAt: new Date() });
    const status = async () =>
      (await one<{ portal_status: string }>(db(), 'select portal_status from tenders where id = $1', [tenderId]))!
        .portal_status;
    expect(await status()).toBe('upcoming');

    await new Promise((r) => setTimeout(r, 2000));
    await saveListing(SOURCE, { ...l }, { quiet: false, runStartedAt: new Date() });
    expect(await status()).toBe('open');
  });
});
