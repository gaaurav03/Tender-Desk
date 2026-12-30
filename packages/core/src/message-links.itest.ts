/**
 * U-03: with WEB_URL set to the public address, no message carries a localhost link. Every link in a message is
 * built from WEB_URL (tenderUrl); this checks the messages a date change, a submission and a digest produce.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, q, tx } from '@tf/db';
import {
  addManualTender,
  applyTenderChanges,
  boss,
  overrideServices,
  sendDigest,
  stopBoss,
  type Actor,
  type UserRow,
} from './index';

const SITE = 'https://desk.example.com';
let restore: () => void;
const started = new Date();

beforeAll(async () => {
  await boss('script');
  restore = overrideServices({ webUrl: SITE });
});
afterAll(async () => {
  restore();
  await stopBoss();
  await closeDb();
});

describe('U-03 links in messages', () => {
  it('U-03 no message made while WEB_URL is public contains localhost; each link is on the public site', async () => {
    const neha = (await one<Actor & UserRow>(db(), `select * from users where email = 'neha@northwind.example'`))!;
    const id = Date.now().toString(36).toUpperCase();
    const t = await addManualTender(
      neha,
      {
        title: `Development of a citizen services portal ${id}`,
        buyer: `Links Buyer ${id}`,
        tenderNumber: `ITEST/U03/${id}`,
        closingAt: new Date(Date.now() + 20 * 86_400_000),
        closingTimeStated: true,
        valueText: '',
        sourceLabel: 'Integration test',
      },
      [],
    );
    await db().query(`update tenders set team_status = 'submitted', assignee_id = $2 where id = $1`, [t.id, neha.id]);
    await tx((c) =>
      applyTenderChanges(c, t.id, { closing_at: new Date(Date.now() + 27 * 86_400_000) }, 'change_notice'),
    );
    await sendDigest('manual');

    const made = await q<{ type: string; text: string }>(
      db(),
      `select type, body->>'text' as text from messages where created_at >= $1 and (tender_id = $2 or type = 'digest')`,
      [started, t.id],
    );
    expect(made.map((m) => m.type)).toEqual(expect.arrayContaining(['date_changed', 'changed_after_submission']));
    const links = made.flatMap((m) => m.text.match(/https?:\/\/\S+/g) ?? []);
    expect(links.length).toBeGreaterThan(0);
    for (const m of made) {
      expect(m.text, m.type).not.toMatch(/localhost|127\.0\.0\.1/);
      // The origin, not a prefix: https://desk.example.com.evil.test starts with the site's address too.
      for (const link of m.text.match(/https?:\/\/\S+/g) ?? []) expect(new URL(link).origin, link).toBe(SITE);
    }
  });
});
