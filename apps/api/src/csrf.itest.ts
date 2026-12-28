import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '@tf/db';
import { signIn, startApi, USERS } from './test-helpers';

let app: INestApplication;
beforeAll(async () => {
  app = await startApi();
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

const ORIGIN = 'http://localhost:3000';
const BODY = { title: 'Custom software development', buyer: 'Ministry of Testing' };

describe('S-05: CSRF protection', () => {
  it('a change without the CSRF header is refused', async () => {
    const s = await signIn(app, USERS.member);
    const refused = await s.agent.post('/tenders/check-duplicates').set('origin', ORIGIN).send(BODY);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('CSRF');
  });

  it('a change with a token from another session is refused', async () => {
    const a = await signIn(app, USERS.member);
    const b = await signIn(app, USERS.reviewer);
    const r = await a.agent
      .post('/tenders/check-duplicates')
      .set('origin', ORIGIN)
      .set('x-csrf-token', b.csrf)
      .send(BODY);
    expect(r.status).toBe(403);
  });

  it('a change with the right token goes through', async () => {
    const s = await signIn(app, USERS.member);
    const r = await s.agent
      .post('/tenders/check-duplicates')
      .set('origin', ORIGIN)
      .set('x-csrf-token', s.csrf)
      .send(BODY);
    expect(r.status).toBeLessThan(300);
  });

  it('a request from another site is refused, even to sign in', async () => {
    const r = await request(app.getHttpServer())
      .post('/auth/dev-login')
      .set('origin', 'https://evil.example')
      .send({ email: USERS.admin });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('CSRF');
  });

  it('reads need no token', async () => {
    const s = await signIn(app, USERS.member);
    expect((await s.agent.get('/me')).status).toBe(200);
  });
});
