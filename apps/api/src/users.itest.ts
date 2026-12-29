import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { signIn, startApi, USERS, type Signed } from './test-helpers';

let app: INestApplication;
let admin: Signed;
let member: Signed;
let memberId: string;
let adminId: string;

const ORIGIN = 'http://localhost:3000';
const put = (s: Signed, path: string, body: object) =>
  s.agent.put(path).set('origin', ORIGIN).set('x-csrf-token', s.csrf).send(body);
const post = (s: Signed, path: string, body: object) =>
  s.agent.post(path).set('origin', ORIGIN).set('x-csrf-token', s.csrf).send(body);
// Numbers no seeded person has, so the tests do not collide with the seed.
const n = (i: number) => `+91990000${String(1000 + i)}`;

beforeAll(async () => {
  app = await startApi();
  admin = await signIn(app, USERS.admin);
  adminId = (await admin.agent.get('/me')).body.user.id;
  // Its own people, so these tests never change the seeded team other test files rely on.
  const invite = await post(admin, '/users', {
    name: 'Priya Test',
    email: 'priya.people-test@northwind.example',
    role: 'member',
  });
  expect(invite.status).toBe(201);
  memberId = invite.body.id;
  member = await signIn(app, 'priya.people-test@northwind.example');
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('People: an admin edits the team, each person edits their own alerts', () => {
  it('an admin changes a name and a number, and the audit records that the number changed, not its digits', async () => {
    const r = await put(admin, `/users/${memberId}`, { name: 'Priya T', phone: n(1) });
    expect(r.status).toBe(200);
    const u = (await admin.agent.get('/users')).body.items.find((x: { id: string }) => x.id === memberId);
    expect(u).toMatchObject({ name: 'Priya T', phone: n(1) });
    const a = await db().query(
      `select after from audit_log where action = 'user.update' and record_id = $1 order by created_at desc limit 1`,
      [memberId],
    );
    expect(a.rows[0].after.phone).toBe('changed');
    expect(JSON.stringify(a.rows[0].after)).not.toContain(n(1).slice(3));
  });

  it('PRD §11 an admin cannot turn WhatsApp on for someone else', async () => {
    const r = await put(admin, `/users/${memberId}`, { whatsappConsent: true });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('CONSENT');
  });

  it('a person turns WhatsApp on for themselves and sets quiet hours and alerts', async () => {
    const r = await put(member, '/me/profile', {
      phone: n(2),
      whatsappConsent: true,
      quietStart: '22:30',
      quietEnd: '07:00',
      alerts: { instant: true, digest: false },
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      phone: n(2),
      whatsapp_consent: true,
      quiet_start: '22:30',
      quiet_end: '07:00',
      alert_prefs: { instant: true, digest: false },
    });
  });

  it('a new number drops the consent given for the old one', async () => {
    await put(member, '/me/profile', { phone: n(3), whatsappConsent: true });
    const r = await put(admin, `/users/${memberId}`, { phone: n(4) });
    expect(r.status).toBe(200);
    const p = (await member.agent.get('/me/profile')).body;
    expect(p).toMatchObject({ phone: n(4), whatsapp_consent: false });
  });

  it('WhatsApp cannot be turned on without a number', async () => {
    await put(member, '/me/profile', { phone: null });
    const r = await put(member, '/me/profile', { whatsappConsent: true });
    expect(r.status).toBe(422);
    expect(r.body.fieldErrors.phone).toMatch(/number/);
  });

  it('a number that belongs to someone else is refused on the phone field', async () => {
    const other = await post(admin, '/users', {
      name: 'Arjun Test',
      email: 'arjun.people-test@northwind.example',
      phone: n(5),
      role: 'member',
    });
    expect(other.status).toBe(201);
    const r = await put(member, '/me/profile', { phone: n(5) });
    expect(r.status).toBe(409);
    expect(r.body.fieldErrors.phone).toMatch(/another person/);
  });

  it('times and numbers are checked', async () => {
    const r = await put(member, '/me/profile', { quietStart: '99:99', phone: '98100' });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.fieldErrors).sort()).toEqual(['phone', 'quietStart']);
  });

  it('a person cannot change their own role through their profile', async () => {
    const r = await put(member, '/me/profile', { role: 'admin' });
    expect(r.status).toBe(400);
    expect((await member.agent.get('/me')).body.user.role).toBe('member');
  });

  it('an admin cannot deactivate themselves or drop their own admin role', async () => {
    expect((await put(admin, `/users/${adminId}`, { active: false })).status).toBe(422);
    expect((await put(admin, `/users/${adminId}`, { role: 'member' })).status).toBe(422);
  });

  it('inviting an email already on the team is refused on the email field', async () => {
    const r = await post(admin, '/users', { name: 'Asha again', email: USERS.admin.toUpperCase(), role: 'member' });
    expect(r.status).toBe(409);
    expect(r.body.fieldErrors.email).toMatch(/already/);
  });

  it('a missing person is 404', async () => {
    const r = await put(admin, '/users/11111111-1111-4111-8111-111111111111', { name: 'Nobody' });
    expect(r.status).toBe(404);
  });
});
