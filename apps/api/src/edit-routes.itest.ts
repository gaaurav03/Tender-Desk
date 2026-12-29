/**
 * C-07: every route that changes something checks the same things. A missing record gives 404; a record that has
 * a version refuses a stale `expectedVersion` with 409; a change that went through leaves an audit entry naming it.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db, one } from '@tf/db';
import { signIn, startApi, USERS, type Signed } from './test-helpers';

let app: INestApplication;
let admin: Signed;
let adminId = '';
const ORIGIN = 'http://localhost:3000';

type Method = 'post' | 'patch' | 'put';
const send = (method: Method, path: string, body: object = {}) =>
  admin.agent[method](path).set('origin', ORIGIN).set('x-csrf-token', admin.csrf).send(body);

const version = async (id: string) =>
  (await one<{ version: number }>(db(), 'select version from tenders where id = $1', [id]))!.version;

async function newTender(): Promise<string> {
  const r = await admin.agent
    .post('/tenders')
    .set('origin', ORIGIN)
    .set('x-csrf-token', admin.csrf)
    .field('title', `Edit route checks: web portal development ${randomUUID().slice(0, 8)}`)
    .field('buyer', 'Edit Route Test Department')
    .field('closingAt', '01-01-2030 15:00')
    .field('sourceLabel', 'test');
  expect(r.status).toBe(201);
  return r.body.id as string;
}

const audited = async (action: string, recordId: string) =>
  !!(await one(db(), 'select 1 from audit_log where action = $1 and record_id = $2', [action, recordId]));

beforeAll(async () => {
  app = await startApi();
  admin = await signIn(app, USERS.admin);
  adminId = (await one<{ id: string }>(db(), 'select id from users where email = $1', [USERS.admin]))!.id;
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

/** Edits to a tender. `body` gets the tender's current version, or a stale one, as `expectedVersion`. */
const TENDER_EDITS: { name: string; method: Method; path: (id: string) => string; body: object; action: string }[] = [
  {
    name: 'status',
    method: 'post',
    path: (id) => `/tenders/${id}/status`,
    body: { to: 'reviewing' },
    action: 'tender.status',
  },
  {
    name: 'assign',
    method: 'post',
    path: (id) => `/tenders/${id}/assign`,
    body: { assigneeId: null },
    action: 'tender.assign',
  },
  {
    name: 'correct a fact',
    method: 'patch',
    path: (id) => `/tenders/${id}/facts/work_type`,
    body: { input: 'custom_build', reason: 'Checked the scope' },
    action: 'fact.correct',
  },
];

/** Other things done on a tender: no version to check, but a missing tender is a 404 and each is audited. */
const TENDER_ACTIONS: { name: string; path: (id: string) => string; body: object; action: string }[] = [
  { name: 'feedback', path: (id) => `/tenders/${id}/feedback`, body: { relevant: true }, action: 'tender.feedback' },
  {
    name: 'comment',
    path: (id) => `/tenders/${id}/comments`,
    body: { body: 'Looks like a fit' },
    action: 'comment.add',
  },
  { name: 'follow', path: (id) => `/tenders/${id}/follow`, body: { follow: true }, action: 'tender.follow' },
  { name: 'reassess', path: (id) => `/tenders/${id}/reassess`, body: {}, action: 'tender.reassess' },
  {
    name: 'add a checklist item',
    path: (id) => `/tenders/${id}/checklist`,
    body: { title: 'EMD receipt' },
    action: 'checklist.add',
  },
  {
    name: 'reminder',
    path: (id) => `/tenders/${id}/reminders`,
    get body() {
      return { recipientIds: [adminId] }; // nobody is assigned yet, so name who to remind
    },
    action: 'tender.remind',
  },
];

describe('C-07 edits to a tender', () => {
  it.each(TENDER_EDITS)('C-07 $name: 404 for a missing tender, 409 for a stale version, audited', async (r) => {
    const missing = await send(r.method, r.path(randomUUID()), { ...r.body, expectedVersion: 1 });
    expect(missing.status).toBe(404);

    const id = await newTender();
    const v = await version(id);
    const stale = await send(r.method, r.path(id), { ...r.body, expectedVersion: v + 5 });
    expect(stale.status).toBe(409);
    expect(await version(id)).toBe(v); // nothing changed

    const ok = await send(r.method, r.path(id), { ...r.body, expectedVersion: v });
    expect(ok.status).toBeLessThan(300);
    expect(await audited(r.action, id)).toBe(true);
  });

  it.each(TENDER_EDITS)('C-07 $name: a request without expectedVersion is refused', async (r) => {
    const id = await newTender();
    const res = await send(r.method, r.path(id), r.body);
    expect(res.status).toBe(400);
  });

  it.each(TENDER_ACTIONS)('C-07 $name: 404 for a missing tender, audited when done', async (r) => {
    const missing = await send('post', r.path(randomUUID()), r.body);
    expect(missing.status).toBe(404);
    const id = await newTender();
    const ok = await send('post', r.path(id), r.body);
    expect(ok.status).toBeLessThan(300);
    expect(await audited(r.action, id)).toBe(true);
  });

  it.each([
    ['split', (id: string) => `/tenders/${id}/split`, {}],
    ['join', (id: string) => `/tenders/${id}/join`, { mergeId: randomUUID() }],
  ])('C-07 %s: 404 for a missing tender', async (_name, path, body) => {
    const r = await send('post', path(randomUUID()), body);
    expect(r.status).toBe(404);
  });
});

describe('C-07 other records', () => {
  it('C-07 a checklist item: 404 when missing, 409 when stale, audited', async () => {
    expect(
      (await send('patch', `/checklist-items/${randomUUID()}`, { expectedVersion: 1, state: 'done' })).status,
    ).toBe(404);
    const tenderId = await newTender();
    const added = await send('post', `/tenders/${tenderId}/checklist`, { title: 'Turnover certificate' });
    const item = added.body as { id: string; version: number };
    expect(
      (await send('patch', `/checklist-items/${item.id}`, { expectedVersion: item.version + 5, state: 'done' })).status,
    ).toBe(409);
    const ok = await send('patch', `/checklist-items/${item.id}`, { expectedVersion: item.version, state: 'done' });
    expect(ok.status).toBeLessThan(300);
    expect(await audited('checklist.update', item.id)).toBe(true);
  });

  it.each([
    ['a review item', 'post', () => `/review-queue/${randomUUID()}/resolve`, { action: 'dismiss', reason: 'Checked' }],
    ['a user', 'put', () => `/users/${randomUUID()}`, { name: 'Nobody' }],
    ['a source to pause', 'post', () => '/sources/no-such-source/pause', { reason: 'Testing' }],
    ['a source to run', 'post', () => '/sources/no-such-source/run', {}],
    [
      'a source review',
      'post',
      () => '/sources/no-such-source/policy-review',
      { decision: 'allowed', notes: 'Read the terms' },
    ],
    [
      'a recall sample item',
      'post',
      () => '/reports/recall-sample/999999999/label',
      { tenderId: randomUUID(), software: true },
    ],
    ['a recall sample', 'post', () => '/reports/recall-sample/999999999/close', {}],
  ] as const)('C-07 %s that does not exist: 404', async (_name, method, path, body) => {
    const r = await send(method, path(), body);
    expect(r.status).toBe(404);
  });

  it.each([
    ['rules', '/rules', 'rules', 'rules.save'],
    ['company profile', '/company-profile', 'data', 'profile.save'],
  ] as const)('C-07 %s: a save built on an older version is refused with 409', async (_name, path, key, action) => {
    const cur = (await admin.agent.get(path)).body as { version?: number; rules?: { version: number }; data: object };
    const v = cur.version ?? cur.rules!.version;
    const content = key === 'rules' ? cur.rules : cur.data;
    expect((await send('put', path, { [key]: content, note: 'Change test' })).status).toBe(400);
    const stale = await send('put', path, { [key]: content, note: 'Stale change test', expectedVersion: v - 1 || 99 });
    expect(stale.status).toBe(409);
    const ok = await send('put', path, { [key]: content, note: 'Fresh change test', expectedVersion: v });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(v + 1);
    expect(await audited(action, String(v + 1))).toBe(true);
  });
});
