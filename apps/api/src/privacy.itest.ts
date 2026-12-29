import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { signIn, startApi, USERS, type Signed } from './test-helpers';

let app: INestApplication;
let member: Signed;
let admin: Signed;
let memberId: string;
let adminId: string;
let adminMessageId: string;

const ORIGIN = 'http://localhost:3000';

beforeAll(async () => {
  app = await startApi();
  member = await signIn(app, USERS.member);
  admin = await signIn(app, USERS.admin);
  memberId = (await member.agent.get('/me')).body.user.id;
  adminId = (await admin.agent.get('/me')).body.user.id;
  // A WhatsApp alert that belongs to the admin.
  const r = await db().query<{ id: string }>(
    `insert into messages (recipient_id, type, channel, send_key, body, state)
     values ($1, 'new_tender', 'whatsapp', $2, $3, 'delivered') returning id`,
    [
      adminId,
      `privacy-test:${Date.now()}`,
      JSON.stringify({ text: 'Admin alert', buttons: [{ id: 'x', title: 'Skip' }] }),
    ],
  );
  adminMessageId = r.rows[0]!.id;
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('S-02: people see only the personal data they need', () => {
  it('a member gets names and roles from /users, no email or phone', async () => {
    const r = await member.agent.get('/users');
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThan(0);
    for (const u of r.body.items) expect(Object.keys(u).sort()).toEqual(['id', 'name', 'role']);
  });

  it('an admin gets the full records', async () => {
    const r = await admin.agent.get('/users');
    expect(r.body.items[0]).toHaveProperty('email');
    expect(r.body.items[0]).toHaveProperty('phone');
  });
});

describe('S-01: one person cannot see or act as another in WhatsApp', () => {
  it("a member's thread list holds only their own thread", async () => {
    const r = await member.agent.get('/simulator/threads');
    expect(r.body.users.map((u: { id: string }) => u.id)).toEqual([memberId]);
  });

  it("a member cannot read another person's messages or emails", async () => {
    expect((await member.agent.get(`/simulator/messages?userId=${adminId}`)).status).toBe(403);
    expect((await member.agent.get(`/simulator/email?userId=${adminId}`)).status).toBe(403);
    expect((await member.agent.get(`/simulator/messages?userId=${memberId}`)).status).toBe(200);
  });

  it("an admin can read another person's thread", async () => {
    expect((await admin.agent.get(`/simulator/messages?userId=${memberId}`)).status).toBe(200);
  });

  it('nobody can reply as someone else, not even an admin', async () => {
    const r = await admin.agent
      .post('/simulator/reply')
      .set('origin', ORIGIN)
      .set('x-csrf-token', admin.csrf)
      .send({ userId: memberId, text: 'YES' });
    expect(r.status).toBe(403);
  });

  it("a member cannot press a button on someone else's message", async () => {
    const r = await member.agent
      .post('/simulator/reply')
      .set('origin', ORIGIN)
      .set('x-csrf-token', member.csrf)
      .send({ buttonId: 'x', contextMessageId: adminMessageId });
    expect(r.status).toBe(404);
  });
});
