/** C-06: time-left points follow the clock, so a score drops as its deadline nears. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, q, QUEUE_SCHEMA } from '@tf/db';
import { addManualTender, assessTender, boss, readDocument, rescoreForTimeLeft, stopBoss, type Actor } from './index';

const PDF = readFileSync(join(__dirname, '..', '..', 'connectors', 'fixtures', 'gem', 'bid-gicre.pdf'));
const DAY = 86_400_000;

async function assessed(daysOut: number) {
  const neha = (await one<Actor>(db(), `select * from users where email = 'neha@northwind.example'`))!;
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const t = await addManualTender(
    neha,
    {
      title: `Development of HRMS web application ${id}`,
      buyer: `Rescore Buyer ${id}`,
      tenderNumber: `RESCORE/${id}`,
      closingAt: new Date(Date.now() + daysOut * DAY),
      closingTimeStated: true,
      valueText: '40 lakh',
      sourceLabel: 'Integration test',
    },
    [{ name: 'bid.pdf', body: PDF }],
  );
  const [doc] = await q<{ id: string }>(db(), 'select id from documents where tender_id = $1', [t.id]);
  await readDocument(doc!.id);
  await assessTender(t.id);
  return t.id;
}

const latest = async (tenderId: string) => {
  const a = (await one<{ id: string; total: number; parts: { key: string; points: number }[] }>(
    db(),
    `select a.id, a.total, a.score_parts as parts from tenders t join assessments a on a.id = t.latest_assessment_id
     where t.id = $1`,
    [tenderId],
  ))!;
  return { id: a.id, total: a.total, timeLeft: a.parts.find((p) => p.key === 'time_left')!.points };
};

beforeAll(async () => {
  await boss('script');
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

describe('C-06 scores follow the deadline', () => {
  it('C-06 a tender assessed 11 days out is scored again when it is 4 days out, and its score drops', async () => {
    const tenderId = await assessed(11);
    const before = await latest(tenderId);

    // A week passes: the tender now closes in 4 days, and its last assessment was made 11 days before closing.
    await db().query(`update tenders set closing_at = now() + interval '4 days' where id = $1`, [tenderId]);
    await db().query(`update assessments set created_at = now() - interval '7 days' where id = $1`, [before.id]);

    expect(await rescoreForTimeLeft()).toContain(tenderId);
    const queued = await one<{ n: number }>(
      db(),
      `select count(*)::int n from ${QUEUE_SCHEMA}.job where name = 'tender.assess' and singleton_key = $1
       and state in ('created', 'retry')`,
      [`assess:${tenderId}`],
    );
    expect(queued!.n).toBeGreaterThan(0);

    await assessTender(tenderId); // what the queued job does
    const after = await latest(tenderId);
    expect(after.id).not.toBe(before.id); // a new assessment row; the old one is kept
    expect(after.timeLeft).toBeLessThan(before.timeLeft);
    expect(after.total).toBe(before.total - (before.timeLeft - after.timeLeft));
  });

  it('C-06 a tender still in the same band is left alone', async () => {
    const tenderId = await assessed(20);
    expect(await rescoreForTimeLeft()).not.toContain(tenderId);
  });
});
