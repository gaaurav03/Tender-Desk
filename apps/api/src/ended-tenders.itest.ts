/**
 * U-05: a tender the portal has awarded, cancelled or put under evaluation takes no more bids. It leaves the home
 * page's "needs action" list and counts, sorts last in the review queue, and offers no pursuit actions, even while
 * its closing date is still ahead.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one } from '@tf/db';
import { homeSummary, ListQuery, listTenders, tenderDetail } from './queries';

const open = randomUUID();
const awarded = randomUUID();
let reviewer: { id: string; name: string; role: 'reviewer' };

async function tender(id: string, portalStatus: string) {
  await db().query(
    `insert into tenders (id, tender_number, tender_number_norm, title, buyer, buyer_norm, closing_at,
        closing_time_stated, portal_status, team_status, alert_level, score)
      values ($1, $2, $2, 'Development of a scheme monitoring portal', 'Ended Test Office', 'ended test office',
        -- Ten minutes: sooner than any other test data, so both make the soonest-first "needs action" list.
        now() + interval '10 minutes', true, $3, 'new', 'closing_soon', 80)`,
    [id, `ITEST/U05/${id.slice(0, 8)}`, portalStatus],
  );
}

beforeAll(async () => {
  await tender(open, 'open');
  await tender(awarded, 'awarded');
  const r = (await one<{ id: string; name: string }>(
    db(),
    `select id, name from users where role = 'reviewer' limit 1`,
  ))!;
  reviewer = { ...r, role: 'reviewer' };
});
afterAll(async () => {
  await closeDb();
});

describe('U-05 ended tenders', () => {
  it('U-05 an awarded tender is not in "needs action", though its closing time is still ahead', async () => {
    const home = await homeSummary(reviewer);
    const ids = (home.needsAction as { id: string }[]).map((t) => t.id);
    expect(ids).toContain(open);
    expect(ids).not.toContain(awarded);
  });

  it('U-05 an awarded tender offers no pursuit action; an open one does', async () => {
    const allowed = async (id: string) =>
      ((await tenderDetail(id, reviewer))!.actions as { to: string; allowed: boolean }[])
        .filter((a) => a.allowed)
        .map((a) => a.to);
    expect(await allowed(open)).toEqual(expect.arrayContaining(['reviewing', 'interested']));
    expect(await allowed(awarded)).toEqual(['skipped']);
  });

  it('U-05 the "open" and "closing within 3 days" filters leave it out; "closed" lists it', async () => {
    const ids = async (closing: string) =>
      (
        (await listTenders(ListQuery.parse({ closing, q: 'scheme monitoring', limit: '100' }), reviewer)).items as {
          id: string;
        }[]
      ).map((t) => t.id);
    expect(await ids('open')).toContain(open);
    expect(await ids('open')).not.toContain(awarded);
    expect(await ids('3d')).not.toContain(awarded);
    expect(await ids('closed')).toContain(awarded);
    expect(await ids('closed')).not.toContain(open);
  });
});
