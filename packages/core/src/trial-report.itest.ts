/** T-05: the daily trial report counts one IST day from the database, and nothing outside it. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { DAY, HOUR } from '@tf/domain';
import { gatherTrialDay, parseTrialDate, renderTrialDay } from './index';

const SOURCE = 'itest-trial';
// A day of its own in the past, so rows from other tests (made "now") never fall inside it.
const day = new Date(parseTrialDate('2001-01-01').getTime() + Math.floor(Math.random() * 3000) * DAY);
const at = (hours: number) => new Date(day.getTime() + hours * HOUR);
const tenderId = randomUUID();

beforeAll(async () => {
  const c = db();
  await c.query(
    `insert into sources (id, name, type, status, policy_review) values ($1, 'Trial stub', 'portal', 'active',
      '{"decision":"allowed"}') on conflict (id) do nothing`,
    [SOURCE],
  );
  const run = `insert into source_runs (source_id, check_type, started_at, status, rows, new_count, possible_gap, error)
    values ($1, 'fast', $2, $3, $4, $5, $6, $7)`;
  await c.query(run, [SOURCE, at(1), 'succeeded', 50, 1, false, null]);
  await c.query(run, [SOURCE, at(2), 'failed', 0, 0, false, 'Portal answered 503']);
  await c.query(run, [SOURCE, at(3), 'succeeded', 10, 0, true, null]);
  await c.query(run, [SOURCE, at(25), 'succeeded', 99, 9, false, null]); // the next day
  await c.query(
    `insert into tenders (id, tender_number, tender_number_norm, title, buyer, buyer_norm, closing_at,
        closing_time_stated, portal_status, alert_level, first_seen_at)
      values ($1, $2, $2, 'Development of a grievance portal', 'Trial Test Office', 'trial test office',
        $3, true, 'open', 'instant', $4)`,
    [tenderId, `ITEST/TRIAL/${tenderId.slice(0, 8)}`, at(24 * 20), at(1)],
  );
  const msg = `insert into messages (tender_id, type, channel, send_key, body, state, created_at)
    values ($1, 'new_tender', 'whatsapp', $2, '{"text":"x"}', $3, $4)`;
  await c.query(msg, [tenderId, `itest-trial-${tenderId}-1`, 'delivered', at(1)]);
  await c.query(msg, [tenderId, `itest-trial-${tenderId}-2`, 'failed', at(1)]);
  await c.query(`insert into review_items (tender_id, kind, created_at) values ($1, 'needs_checking', $2)`, [
    tenderId,
    at(4),
  ]);
  await c.query(
    `insert into decisions (tender_id, from_status, to_status, channel, created_at)
      values ($1, 'new', 'reviewing', 'whatsapp', $2)`,
    [tenderId, at(5)],
  );
});
afterAll(async () => {
  await closeDb();
});

describe('T-05 daily trial report', () => {
  it('T-05 counts the checks, tenders, messages, review items and decisions of that IST day only', async () => {
    const d = await gatherTrialDay(at(12));
    expect(d.day).toEqual(day);
    const s = d.sources.find((x) => x.id === SOURCE)!;
    expect(s).toMatchObject({ runs: 3, failed: 1, rows: 60, newTenders: 1, possibleGaps: 1 });
    expect(d.tenders).toMatchObject({ new: 1, notAssessed: 1 });
    expect(d.alertLevels).toEqual({ instant: 1 });
    expect(d.messages).toEqual([
      { channel: 'whatsapp', state: 'delivered', count: 1 },
      { channel: 'whatsapp', state: 'failed', count: 1 },
    ]);
    expect(d.review.openedByKind).toEqual({ needs_checking: 1 });
    expect(d.decisions).toEqual([{ toStatus: 'reviewing', channel: 'whatsapp', count: 1 }]);

    const text = renderTrialDay(d);
    expect(text).toContain('Trial stub: 1 of 3 checks failed.');
    expect(text).toContain('Trial stub: 1 possible gap(s)');
    expect(text).toContain('1 message(s) failed, are uncertain or are held');
  });
});
