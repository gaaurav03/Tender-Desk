import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, q } from '@tf/db';
import { signIn, startApi, USERS, type Signed } from './test-helpers';

let app: INestApplication;
let admin: Signed;

const ORIGIN = 'http://localhost:3000';
const put = (path: string, body: unknown) =>
  admin.agent
    .put(path)
    .set('origin', ORIGIN)
    .set('x-csrf-token', admin.csrf)
    .send(body as object);

beforeAll(async () => {
  app = await startApi();
  admin = await signIn(app, USERS.admin);
});
afterAll(async () => {
  // Leave the alerts group as the seed had it, for the other test files.
  await db().query(`delete from settings where key = 'alerts'`);
  await app.close();
  await closeDb();
});

describe('S-10 settings are checked against a schema on every write', () => {
  it('S-10 refuses a settings group that does not exist', async () => {
    const r = await put('/settings/secrets', { anything: 1 });
    expect(r.status).toBe(400);
  });

  it('S-10 refuses a field the group does not have', async () => {
    const r = await put('/settings/alerts', { helpEveryHours: 24, sendToEveryone: true });
    expect(r.status).toBe(400);
  });

  it('S-10 refuses values out of range or of the wrong type, naming the field', async () => {
    for (const body of [
      { helpEveryHours: 0 },
      { helpEveryHours: 100000 },
      { helpEveryHours: 2.5 },
      { helpEveryHours: '24' },
      { helpEveryHours: null },
    ]) {
      const r = await put('/settings/alerts', body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body.fieldErrors).toHaveProperty('helpEveryHours');
    }
    const ai = await put('/settings/ai', { pricePaisePerMTok: { input: 1 } });
    expect(ai.status).toBe(400);
  });

  it('S-10 saves a good change and audits only the fields that changed', async () => {
    const r = await put('/settings/alerts', { helpEveryHours: 36, manualReminderHours: 2 });
    expect(r.status).toBe(200);
    expect(r.body.alerts.helpEveryHours).toBe(36);
    const [last] = await q<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      db(),
      `select before, after from audit_log where action = 'settings.save' and record_id = 'alerts'
       order by created_at desc limit 1`,
    );
    expect(last!.after).toEqual({ helpEveryHours: 36 });
    expect(last!.before).toEqual({ helpEveryHours: 24 });
  });

  it('S-10 a stored group that fails its schema is not used: the defaults are', async () => {
    await db().query(
      `insert into settings (key, value) values ('alerts', '{"helpEveryHours": -5}')
       on conflict (key) do update set value = excluded.value`,
    );
    const r = await admin.agent.get('/settings');
    expect(r.status).toBe(200);
    expect(r.body.settings.alerts.helpEveryHours).toBe(24);
  });
});

describe('C-04 the team can see which reader handles documents', () => {
  it('C-04 with no ANTHROPIC_API_KEY, Settings and the health check say the rule-based reader is in use', async () => {
    const s = await admin.agent.get('/settings');
    expect(s.status).toBe(200);
    expect(s.body.reader).toEqual({ kind: 'rules', model: null });
    const h = await admin.agent.get('/health');
    expect(h.body.documentReader).toBe('rules');
  });
});
