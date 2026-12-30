/**
 * T-02: every route, called the wrong way, answers in the one error format with a 4xx and words for people, never a
 * 500 or a stack trace. And the main flow works end to end through the API, as the dashboard uses it.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one } from '@tf/db';
import { routeTable, signIn, startApi, USERS, type Signed } from './test-helpers';

const ORIGIN = 'http://localhost:3000';
let app: INestApplication;
let admin: Signed;

beforeAll(async () => {
  app = await startApi();
  admin = await signIn(app, USERS.admin);
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
const call = (s: Signed, method: Method, url: string) =>
  s.agent[method](url).set('origin', ORIGIN).set('x-csrf-token', s.csrf);

/** Values of the wrong type for every field name the routes use, and some that are hard to store. */
const JUNK = {
  expectedVersion: 'seven',
  to: 12,
  id: {},
  title: ['a'],
  body: { nested: true },
  email: 'not an email',
  input: null,
  recipientIds: 'everyone',
  assigneeId: 42,
  follow: 'yes',
  relevant: 'maybe',
  value: '\u0000',
};
// Signing out would end the admin's session for the rest of the sweep; it has its own tests.
const SKIP = new Set(['POST /auth/logout']);

/** What is wrong with an error answer: a 5xx, no error format, or words from inside the server. Empty when fine. */
function problem(route: string, r: { status: number; body: Record<string, unknown>; text: string }): string | null {
  // A service the API depends on being down (the sample portal) is a 503 with words for people; nothing else is 5xx.
  const down = r.status === 503 && typeof r.body.code === 'string' && r.body.code !== 'INTERNAL';
  if (r.status >= 500 && !down) return `${route} answered ${r.status}: ${r.text.slice(0, 160)}`;
  if (r.status < 400) return null;
  if (typeof r.body.code !== 'string' || typeof r.body.message !== 'string') return `${route}: no error format`;
  if (typeof r.body.requestId !== 'string') return `${route}: no request ID`;
  // Nothing from inside the server: no stack trace, SQL or library names.
  if (/\bat \w+ \(|syntax error|invalid input syntax|ZodError|Cannot read/.test(String(r.body.message)))
    return `${route}: server words in "${String(r.body.message)}"`;
  return null;
}
const expectPeopleError = (route: string, r: never) => expect(problem(route, r)).toBeNull();

describe('T-02 no route answers bad input with a server error', () => {
  const routes = routeTable().filter((r) => !SKIP.has(r.route));

  it('T-02 finds every route', () => {
    expect(routes.length).toBeGreaterThan(60);
  });

  it('T-02 junk in the body and a record that does not exist get a 4xx in the error format', async () => {
    const bad: string[] = [];
    for (const { route } of routes) {
      const [method, path] = route.split(' ') as [string, string];
      const url = path.replace(/:[a-zA-Z]+/g, randomUUID());
      const r = await call(admin, method.toLowerCase() as Method, url).send(JUNK);
      const p = problem(route, r as never);
      if (p) bad.push(p);
    }
    expect(bad).toEqual([]);
  });

  it('T-02 an ID that is not an ID at all gets a 4xx, not a database error', async () => {
    const bad: string[] = [];
    for (const { route } of routes.filter((r) => r.route.includes('/:'))) {
      const [method, path] = route.split(' ') as [string, string];
      const url = path.replace(/:[a-zA-Z]+/g, "x'; select 1; --");
      const r = await call(admin, method.toLowerCase() as Method, encodeURI(url)).send({});
      const p = problem(route, r as never);
      if (p) bad.push(p);
    }
    expect(bad).toEqual([]);
  });

  it('T-02 junk in the query of every list gets a 4xx or the list, never a 500', async () => {
    const q = '?limit=lots&cursor=%25%25&status=everything&sort=--&q=%00&from=yesterday&to=12';
    const bad: string[] = [];
    for (const { route } of routes.filter((r) => r.route.startsWith('GET ') && !r.route.includes('/:'))) {
      const r = await call(admin, 'get', route.slice(4) + q);
      const p = problem(route, r as never);
      if (p) bad.push(p);
    }
    expect(bad).toEqual([]);
  });

  it('T-02 a body that is not JSON gets 400 with a message for people', async () => {
    const r = await call(admin, 'post', '/tenders/check-duplicates')
      .set('content-type', 'application/json')
      .send('{"title": ');
    expect(r.status).toBe(400);
    expectPeopleError('POST /tenders/check-duplicates', r as never);
  });

  it('U-06 an address with no route gets a sentence for people and a request ID, not "Cannot GET"', async () => {
    const r = await call(admin, 'get', '/no-such-page');
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      code: 'NOT_FOUND',
      message: 'There is nothing at this address. Check the link, or go back and try again.',
    });
    expect(r.text).not.toContain('Cannot GET');
    expectPeopleError('GET /no-such-page', r as never);
  });
});

describe('T-02 the main flow through the API', () => {
  it('T-02 add a tender, find it, review it, comment, assign, and see it all in the audit log', async () => {
    const title = `API flow: development of a licence portal ${randomUUID().slice(0, 8)}`;
    const created = await call(admin, 'post', '/tenders')
      .field('title', title)
      .field('buyer', 'API Flow Test Department')
      .field('closingAt', '01-01-2030 15:00')
      .field('sourceLabel', 'test');
    expect(created.status).toBe(201);
    const id = created.body.id as string;

    const home = await call(admin, 'get', '/home');
    expect(home.status).toBe(200);

    const found = await call(admin, 'get', `/tenders?q=${encodeURIComponent(title)}`);
    expect(found.status).toBe(200);
    expect((found.body.items as { id: string }[]).map((t) => t.id)).toContain(id);

    const detail = await call(admin, 'get', `/tenders/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.tender.title).toBe(title);
    const version = detail.body.tender.version as number;

    const status = await call(admin, 'post', `/tenders/${id}/status`).send({
      to: 'reviewing',
      expectedVersion: version,
    });
    expect(status.status).toBeLessThan(300);

    const comment = await call(admin, 'post', `/tenders/${id}/comments`).send({ body: 'Fits our Java team' });
    expect(comment.status).toBeLessThan(300);

    const reviewer = (await one<{ id: string }>(db(), 'select id from users where email = $1', [USERS.reviewer]))!;
    const now = (await call(admin, 'get', `/tenders/${id}`)).body.tender.version as number;
    const assigned = await call(admin, 'post', `/tenders/${id}/assign`).send({
      assigneeId: reviewer.id,
      expectedVersion: now,
    });
    expect(assigned.status).toBeLessThan(300);

    const after = await call(admin, 'get', `/tenders/${id}`);
    expect(after.body.tender.team_status).toBe('reviewing');
    expect(after.body.tender.assignee_id).toBe(reviewer.id);

    for (const action of ['tender.add', 'tender.status', 'comment.add', 'tender.assign']) {
      const row = await one(db(), 'select 1 from audit_log where action = $1 and record_id = $2', [action, id]);
      expect({ action, audited: !!row }).toEqual({ action, audited: true });
    }
  });

  it('T-02 each screen of the dashboard has its data', async () => {
    for (const path of ['/me', '/home', '/tenders', '/reports', '/reports/targets', '/review-queue', '/sources']) {
      const r = await call(admin, 'get', path);
      expect({ path, status: r.status }).toEqual({ path, status: 200 });
    }
    for (const path of ['/users', '/settings', '/rules', '/company-profile', '/audit', '/jobs/failed']) {
      const r = await call(admin, 'get', path);
      expect({ path, status: r.status }).toEqual({ path, status: 200 });
    }
  });
});
