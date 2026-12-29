import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { signIn, startApi, USERS } from './test-helpers';

let app: INestApplication;
beforeAll(async () => {
  app = await startApi();
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('S-05: server-side sessions', () => {
  it('a request without a session gets 401', async () => {
    const r = await request(app.getHttpServer()).get('/me');
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('UNAUTHENTICATED');
  });

  it('a forged or unknown cookie gets 401', async () => {
    const r = await request(app.getHttpServer()).get('/me').set('cookie', 'tf_session=not-a-real-token');
    expect(r.status).toBe(401);
  });

  it('only a hash of the token is stored', async () => {
    const { agent } = await signIn(app, USERS.member);
    expect((await agent.get('/me')).status).toBe(200);
    const row = await db().query<{ token_hash: string }>(
      `select token_hash from sessions s join users u on u.id = s.user_id where u.email = $1 order by s.created_at desc
        limit 1`,
      [USERS.member],
    );
    expect(row.rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('after signing out, the old cookie no longer works', async () => {
    const s = await signIn(app, USERS.member);
    const cookie = (await s.agent.get('/me')).request.cookies;
    expect(cookie).toContain('tf_session=');
    await s.agent.post('/auth/logout').set('x-csrf-token', s.csrf).set('origin', 'http://localhost:3000');
    const replay = await request(app.getHttpServer()).get('/me').set('cookie', cookie);
    expect(replay.status).toBe(401);
  });

  it("changing a person's role ends their sessions at once", async () => {
    const member = await signIn(app, USERS.member);
    const admin = await signIn(app, USERS.admin);
    const { id } = (await member.agent.get('/me')).body.user as { id: string };
    const up = await admin.agent
      .put(`/users/${id}`)
      .set('x-csrf-token', admin.csrf)
      .set('origin', 'http://localhost:3000')
      .send({ role: 'reviewer' });
    expect(up.status).toBe(200);
    expect((await member.agent.get('/me')).status).toBe(401);
    // Put the role back for the other tests.
    await admin.agent
      .put(`/users/${id}`)
      .set('x-csrf-token', admin.csrf)
      .set('origin', 'http://localhost:3000')
      .send({ role: 'member' });
  });

  it('an admin can sign a person out everywhere', async () => {
    const a = await signIn(app, USERS.reviewer2);
    const b = await signIn(app, USERS.reviewer2);
    const admin = await signIn(app, USERS.admin);
    const { id } = (await a.agent.get('/me')).body.user as { id: string };
    const r = await admin.agent
      .post(`/users/${id}/sign-out`)
      .set('x-csrf-token', admin.csrf)
      .set('origin', 'http://localhost:3000');
    expect(r.status).toBe(201);
    expect(r.body.sessionsEnded).toBeGreaterThanOrEqual(2);
    expect((await a.agent.get('/me')).status).toBe(401);
    expect((await b.agent.get('/me')).status).toBe(401);
  });

  it('a member cannot sign other people out', async () => {
    const m = await signIn(app, USERS.member);
    const admin = await signIn(app, USERS.admin);
    const { id } = (await admin.agent.get('/me')).body.user as { id: string };
    const r = await m.agent
      .post(`/users/${id}/sign-out`)
      .set('x-csrf-token', m.csrf)
      .set('origin', 'http://localhost:3000');
    expect(r.status).toBe(403);
  });
});
