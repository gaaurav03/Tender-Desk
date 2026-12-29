import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { enterAsGuest, setEnv, signIn, startApi, USERS, type Signed } from './test-helpers';

let app: INestApplication;
let member: Signed;
let tenderId: string;

const ORIGIN = 'http://localhost:3000';

beforeAll(async () => {
  setEnv({ GUEST_ACCESS: 'true' });
  app = await startApi();
  member = await signIn(app, USERS.member);
  const add = await member.agent.post('/tenders').set('origin', ORIGIN).set('x-csrf-token', member.csrf).send({
    title: 'Guest test: hospital records portal',
    buyer: 'District Hospital, Pune',
    closingAt: '2027-03-01 17:00',
    sourceLabel: 'Email from a partner',
    note: 'Partner says the incumbent is leaving',
  });
  expect(add.status).toBeLessThan(300);
  tenderId = add.body.id ?? add.body.tender?.id;
  const c = await member.agent
    .post(`/tenders/${tenderId}/comments`)
    .set('origin', ORIGIN)
    .set('x-csrf-token', member.csrf)
    .send({ body: 'Internal: we priced this at 40 lakh' });
  expect(c.status).toBeLessThan(300);
});
afterAll(async () => {
  setEnv({ GUEST_ACCESS: undefined });
  await app.close();
  await closeDb();
});

describe('D-013 a guest looks around read-only', () => {
  it('the sign-in page learns guest access is on, and nothing about people', async () => {
    const r = await request(app.getHttpServer()).get('/auth/options');
    expect(r.body).toEqual({ google: false, guest: true, demo: true, uploads: { maxMb: 25, maxFiles: 5 } });
  });

  it('a guest session has no user row and no personal data', async () => {
    const g = await enterAsGuest(app);
    const me = await g.agent.get('/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toEqual({ id: '00000000-0000-0000-0000-000000000000', name: 'Guest', role: 'guest' });
    const s = await db().query(`select user_id, role, method, expires_at from sessions where role = 'guest'`);
    expect(s.rows.every((x) => x.user_id === null && x.method === 'guest')).toBe(true);
  });

  it('a guest reads tenders, but not comments, messages, feedback or actions', async () => {
    const g = await enterAsGuest(app);
    expect((await g.agent.get('/tenders')).status).toBe(200);
    expect((await g.agent.get('/home')).status).toBe(200);
    const d = await g.agent.get(`/tenders/${tenderId}`);
    expect(d.status).toBe(200);
    expect(d.body.tender.title).toMatch(/hospital records/);
    expect(d.body.comments).toEqual([]);
    expect(d.body.messages).toEqual([]);
    expect(d.body.feedback).toEqual([]);
    expect(d.body.followers).toEqual([]);
    expect(d.body.actions).toEqual([]);
    expect(d.body.readOnly).toBe(true);
    expect(JSON.stringify(d.body)).not.toContain('40 lakh');
    // Who added it is hidden too: a guest sees the work, not the people.
    expect(d.body.tender.added_by_name).toBe('A team member');
    const memberName = (await member.agent.get('/me')).body.user.name as string;
    expect(JSON.stringify(d.body)).not.toContain(memberName);
  });

  it('C-08 the tender list pages with a cursor, and the first page carries the total', async () => {
    const add = await member.agent.post('/tenders').set('origin', ORIGIN).set('x-csrf-token', member.csrf).send({
      title: 'Paging test: school attendance app',
      buyer: 'Zilla Parishad, Nashik',
      closingAt: '2027-04-01 17:00',
      sourceLabel: 'Newspaper notice',
    });
    expect(add.status).toBeLessThan(300);
    const first = await member.agent.get('/tenders').query({ view: 'all', limit: 1 });
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(1);
    expect(first.body.total).toBeGreaterThanOrEqual(2);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await member.agent.get('/tenders').query({ view: 'all', limit: 1, cursor: first.body.nextCursor });
    expect(second.status).toBe(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);
  });

  it('a guest sees report counts without the notes people wrote', async () => {
    const g = await enterAsGuest(app);
    const r = await g.agent.get('/reports');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body.feedback)).not.toMatch(/"reason":"[^"]/);
  });

  it('S-02 a guest cannot list people or read WhatsApp threads', async () => {
    const g = await enterAsGuest(app);
    for (const path of ['/users', '/simulator/threads', '/settings', '/audit', '/jobs/failed']) {
      const r = await g.agent.get(path);
      expect([403, 404]).toContain(r.status);
      expect(JSON.stringify(r.body)).not.toMatch(/@northwind\.example/);
    }
  });

  it('S-01 a guest cannot change anything, even with a valid CSRF token', async () => {
    const g = await enterAsGuest(app);
    const r = await g.agent
      .post(`/tenders/${tenderId}/comments`)
      .set('origin', ORIGIN)
      .set('x-csrf-token', g.csrf)
      .send({ body: 'guest was here' });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('GUEST');
  });

  it('a guest may publish a sample tender but not break the sample portal', async () => {
    const g = await enterAsGuest(app);
    const drill = await g.agent
      .post('/demo/portal')
      .set('origin', ORIGIN)
      .set('x-csrf-token', g.csrf)
      .send({ action: 'scenario', portal: 'gem', mode: 'error' });
    expect(drill.status).toBe(403);
    const noToken = await g.agent.post('/demo/portal').set('origin', ORIGIN).send({ action: 'publish' });
    expect(noToken.status).toBe(403);
    expect(noToken.body.code).toBe('CSRF');
  });

  it('turning guest access off ends every guest session at its next request', async () => {
    const g = await enterAsGuest(app);
    setEnv({ GUEST_ACCESS: 'false' });
    try {
      expect((await g.agent.get('/tenders')).status).toBe(401);
      const s = await db().query(`select count(*)::int n from sessions where role = 'guest' and revoked_at is null`);
      expect(s.rows[0].n).toBeLessThan((await db().query(`select count(*)::int n from sessions`)).rows[0].n);
      const again = await request(app.getHttpServer()).post('/auth/guest').set('origin', ORIGIN);
      expect(again.status).toBe(403);
    } finally {
      setEnv({ GUEST_ACCESS: 'true' });
    }
  });
});
