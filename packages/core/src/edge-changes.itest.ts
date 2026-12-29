/**
 * PRD §11 edge cases for what happens after a tender is in: changes after submission, rules that change while
 * scoring, a document with two values, people who leave and messages that are never delivered. Real database and
 * queue; each test calls the job functions itself, as repeat-safety.itest.ts does.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, q, tx } from '@tf/db';
import {
  addManualTender,
  applyTenderChanges,
  assessTender,
  boss,
  checkMessage,
  currentRules,
  deactivateUser,
  JOBS,
  queueMessage,
  readDocument,
  saveRules,
  stopBoss,
  uploadDocument,
  type Actor,
  type UserRow,
} from './index';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);
let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`.toUpperCase();

async function actor(email: string): Promise<Actor & UserRow> {
  return (await one<Actor & UserRow>(db(), 'select * from users where email = $1', [email]))!;
}

/** A person made for one test, so deactivating them leaves the seeded team alone for the other test files. */
async function newUser(
  role: 'member' | 'admin',
  opts: { whatsapp?: boolean; quiet?: [string, string] } = {},
): Promise<UserRow> {
  const id = uniq();
  const [quietStart, quietEnd] = opts.quiet ?? ['00:00', '00:00'];
  return (await one<UserRow>(
    db(),
    `insert into users (name, email, phone, role, whatsapp_consent, quiet_start, quiet_end)
      values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [
      `Test person ${id}`,
      `${id.toLowerCase()}@itest.example`,
      opts.whatsapp ? `+9198${String(Date.now() % 1e8).padStart(8, '0')}` : null,
      role,
      opts.whatsapp ?? false,
      quietStart,
      quietEnd,
    ],
  ))!;
}

/** Clock time in India, minutes from now, as quiet hours are written. */
const istClock = (minutesFromNow: number) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(Date.now() + minutesFromNow * 60_000));

async function newTender(by: Actor, title?: string) {
  const id = uniq();
  return addManualTender(
    by,
    {
      title: title ?? `Development and maintenance of HRMS web application ${id}`,
      buyer: `Edge Case Buyer ${id}`,
      tenderNumber: `ITEST/C/${id}`,
      closingAt: inDays(20),
      closingTimeStated: true,
      valueText: '',
      sourceLabel: 'Integration test',
    },
    [],
  );
}

const messagesOf = (tenderId: string, type: string) =>
  q<{ recipient_id: string; text: string }>(
    db(),
    `select recipient_id, body->>'text' as text from messages where tender_id = $1 and type = $2`,
    [tenderId, type],
  );

beforeAll(async () => {
  await boss('script');
});

afterAll(async () => {
  await stopBoss();
  await closeDb();
});

describe('PRD §11 changes, people and messages', () => {
  it('EC-19 a change notice after the team submitted alerts the assignee and the admins to check resubmission', async () => {
    const neha = await actor('neha@northwind.example');
    const t = await newTender(neha);
    await db().query(`update tenders set team_status = 'submitted', assignee_id = $2 where id = $1`, [t.id, neha.id]);
    await tx((c) => applyTenderChanges(c, t.id, { closing_at: inDays(27) }, 'change_notice'));
    const toAssignee = (await messagesOf(t.id, 'date_changed')).filter((m) => m.recipient_id === neha.id);
    expect(toAssignee.length).toBeGreaterThan(0);
    expect(toAssignee[0]!.text).toContain('Check whether a resubmission is needed');
    const admins = await q<{ id: string }>(db(), `select id from users where role = 'admin' and active`);
    const toAdmins = await messagesOf(t.id, 'changed_after_submission');
    expect(new Set(toAdmins.map((m) => m.recipient_id))).toEqual(new Set(admins.map((a) => a.id)));
  });

  it('EC-15 a closing date moved earlier is sent at once, even in quiet hours; an extension waits for morning', async () => {
    const neha = await actor('neha@northwind.example');
    const sleeper = await newUser('member', { quiet: [istClock(-60), istClock(180)] }); // in quiet hours now
    const notBefore = async (tenderId: string) =>
      (await one<{ not_before: Date }>(
        db(),
        `select not_before from messages where tender_id = $1 and recipient_id = $2 and type = 'date_changed'
          order by created_at desc limit 1`,
        [tenderId, sleeper.id],
      ))!.not_before.getTime();
    const earlier = await newTender(neha);
    await db().query('update tenders set assignee_id = $2 where id = $1', [earlier.id, sleeper.id]);
    await tx((c) => applyTenderChanges(c, earlier.id, { closing_at: inDays(6) }, 'change_notice'));
    expect(await notBefore(earlier.id)).toBeLessThanOrEqual(Date.now());

    const later = await newTender(neha);
    await db().query('update tenders set assignee_id = $2 where id = $1', [later.id, sleeper.id]);
    await tx((c) => applyTenderChanges(c, later.id, { closing_at: inDays(30) }, 'change_notice'));
    expect(await notBefore(later.id)).toBeGreaterThan(Date.now() + 170 * 60_000); // after quiet hours end
  });

  it('EC-43 each score uses one saved rules version; a rules change scores later runs, never earlier ones', async () => {
    const neha = await actor('neha@northwind.example');
    const admin = await actor('asha@northwind.example');
    const t = await newTender(neha);
    await assessTender(t.id);
    const first = (await one<{ id: string; rules_version: number; total: number | null }>(
      db(),
      'select id, rules_version, total from assessments where tender_id = $1 order by created_at desc limit 1',
      [t.id],
    ))!;
    const rules = await currentRules();
    expect(first.rules_version).toBe(rules.version);
    await saveRules(admin, { ...rules, technologies: [...rules.technologies, `Elixir${uniq()}`] }, 'EC-43 test');
    await assessTender(t.id);
    const all = await q<{ id: string; rules_version: number; total: number | null }>(
      db(),
      'select id, rules_version, total from assessments where tender_id = $1 order by created_at',
      [t.id],
    );
    expect(all.at(-1)!.rules_version).toBe(rules.version + 1);
    expect(all.find((a) => a.id === first.id)).toEqual(first); // the earlier score is kept as it was
  });

  it('EC-31 a document with two different values keeps both with their pages and picks neither', async () => {
    const neha = await actor('neha@northwind.example');
    const t = await newTender(neha);
    const text = [
      'Bid Details',
      'Estimated Bid Value (Total contract): 1,20,00,000',
      'Payment Terms',
      'Estimated Bid Value (per year): 40,00,000',
    ].join('\n');
    await uploadDocument(neha, t.id, { name: 'terms.txt', body: Buffer.from(text) }, null);
    const doc = (await one<{ id: string }>(db(), 'select id from documents where tender_id = $1', [t.id]))!;
    await readDocument(doc.id);
    const f = (await one<{ value: unknown; certainty: string; display: string }>(
      db(),
      `select value, certainty, display from facts where tender_id = $1 and field = 'estimated_value'
        and superseded_by is null`,
      [t.id],
    ))!;
    expect(f.value).toBeNull();
    expect(f.certainty).toBe('conflict');
    expect(f.display).toContain('1,20,00,000');
    expect(f.display).toContain('40,00,000');
    const tender = await one<{ value_paise: number | null }>(db(), 'select value_paise from tenders where id = $1', [
      t.id,
    ]);
    expect(tender!.value_paise).toBeNull();
    const review = await one<{ detail: { values: string[] } }>(
      db(),
      `select detail from review_items where tender_id = $1 and kind = 'conflict' and state = 'open'`,
      [t.id],
    );
    expect(review!.detail.values).toHaveLength(2);
  });

  it('EC-46 when the assignee is deactivated, their open tenders become Unassigned and the admin is told', async () => {
    const admin = await actor('asha@northwind.example');
    const leaver = await newUser('member');
    const open = await newTender(admin);
    const done = await newTender(admin);
    await db().query('update tenders set assignee_id = $2 where id = $1', [open.id, leaver.id]);
    await db().query(`update tenders set assignee_id = $2, team_status = 'submitted' where id = $1`, [
      done.id,
      leaver.id,
    ]);
    const r = await deactivateUser(admin, leaver.id);
    expect(r.unassigned).toBe(1);
    const rows = await q<{ id: string; assignee_id: string | null }>(
      db(),
      'select id, assignee_id from tenders where id = any($1)',
      [[open.id, done.id]],
    );
    expect(rows.find((x) => x.id === open.id)!.assignee_id).toBeNull();
    expect(rows.find((x) => x.id === done.id)!.assignee_id).toBe(leaver.id); // a submitted bid keeps its owner
    const told = await one<{ text: string }>(
      db(),
      `select body->>'text' as text from messages where type = 'unassigned' and send_key like $1 limit 1`,
      [`%${leaver.id}%`],
    );
    expect(told!.text).toContain('1 tender(s) are now unassigned');
  });

  it('EC-48 a WhatsApp message accepted but not delivered after 15 minutes goes by email', async () => {
    const person = await newUser('member', { whatsapp: true });
    const neha = await actor('neha@northwind.example');
    const t = await newTender(neha);
    const [id] = await tx((c) =>
      queueMessage(c, { recipient: person, tenderId: t.id, type: 'new_tender', text: 'A new tender', version: 1 }),
    );
    const check = await one<{ start_after: Date }>(
      db(),
      `select start_after from pgboss_v11.job where name = $1 and data->>'messageId' = $2
        and data->>'stage' = 'delivery'`,
      [JOBS.messageCheck, id],
    );
    const minutes = (check!.start_after.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);

    await db().query(`update messages set state = 'accepted' where id = $1`, [id]);
    await checkMessage(id!, 'delivery');
    await checkMessage(id!, 'delivery'); // the check run twice still sends one email
    const emails = await q<{ channel: string }>(db(), 'select channel from messages where fallback_of = $1', [id]);
    expect(emails).toEqual([{ channel: 'email' }]);

    const delivered = (
      await tx((c) =>
        queueMessage(c, { recipient: person, tenderId: t.id, type: 'new_tender', text: 'Another', version: 2 }),
      )
    )[0]!;
    await db().query(`update messages set state = 'delivered' where id = $1`, [delivered]);
    await checkMessage(delivered, 'delivery');
    expect(await q(db(), 'select 1 from messages where fallback_of = $1', [delivered])).toHaveLength(0);
  });
});
