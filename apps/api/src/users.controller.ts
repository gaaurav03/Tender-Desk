import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { deactivateUser, DomainError } from '@tf/core';
import { audit, db, one, q, tx, type Queryable } from '@tf/db';
import type { Role } from '@tf/domain';
import { CurrentUser, MinRole, parse, type SessionUser } from './http';
import { decodeCursor, PageQuery, toPage } from './paging';
import { revokeUserSessions } from './sessions';

/**
 * People: the invite list, each person's details, and each person's own alert settings.
 * An admin manages who is on the team and their numbers. Only the person can give WhatsApp consent (PRD §11,
 * and WhatsApp's own rules): an admin can never opt someone in.
 */

const Phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'Use international format, for example +919812345678');
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, for example 21:00');
const Name = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .min(2, 'Use at least 2 characters')
  .max(80, 'At most 80 characters');

/** Fields both an admin and the person can change. `phone: null` removes the number. */
const Common = {
  name: Name.optional(),
  phone: Phone.nullable().optional(),
  quietStart: Time.optional(),
  quietEnd: Time.optional(),
};

const AdminPatch = z
  .object({
    ...Common,
    role: z.enum(['admin', 'reviewer', 'member']).optional(),
    active: z.boolean().optional(),
    whatsappConsent: z.boolean().optional(),
  })
  .strict();

const SelfPatch = z
  .object({
    ...Common,
    whatsappConsent: z.boolean().optional(),
    // Closing reminders are not optional: the people on a tender always hear before it closes.
    alerts: z.object({ instant: z.boolean(), digest: z.boolean() }).strict().optional(),
  })
  .strict();

type Patch = z.infer<typeof SelfPatch> & { role?: Role };

interface UserRow {
  id: string;
  name: string;
  phone: string | null;
  role: Role;
  quiet_start: string;
  quiet_end: string;
  whatsapp_consent: boolean;
  alert_prefs: { instant: boolean; digest: boolean; reminders: boolean };
}

const PROFILE_COLUMNS = `id, name, email, phone, role, active, quiet_start, quiet_end, whatsapp_consent,
  whatsapp_opted_out_at, alert_prefs`;

/**
 * Applies a change to one person, in the caller's transaction: lock the row, check, write, audit.
 * A new number drops the consent given for the old one, unless the same change gives it again.
 */
async function applyPatch(c: Queryable, id: string, patch: Patch, actor: SessionUser, action: string) {
  const before = await one<UserRow>(c, `select ${PROFILE_COLUMNS} from users where id = $1 for update`, [id]);
  if (!before) throw new DomainError('NOT_FOUND', 'User not found', 404);
  if (patch.phone) {
    const taken = await one(c, 'select 1 from users where phone = $1 and id <> $2', [patch.phone, id]);
    if (taken) {
      throw new DomainError('PHONE_TAKEN', 'Check the highlighted field', 409, {
        fieldErrors: { phone: 'This number already belongs to another person' },
      });
    }
  }
  const phoneChanged = patch.phone !== undefined && patch.phone !== before.phone;
  const consent = patch.whatsappConsent ?? (phoneChanged ? false : before.whatsapp_consent);
  if (consent && !(patch.phone ?? (phoneChanged ? null : before.phone))) {
    throw new DomainError('NO_PHONE', 'Check the highlighted field', 422, {
      fieldErrors: { phone: 'Add a WhatsApp number before turning WhatsApp on' },
    });
  }
  const after = {
    name: patch.name ?? before.name,
    phone: patch.phone === undefined ? before.phone : patch.phone,
    role: patch.role ?? before.role,
    quiet_start: patch.quietStart ?? before.quiet_start,
    quiet_end: patch.quietEnd ?? before.quiet_end,
    whatsapp_consent: consent,
    alert_prefs: { ...before.alert_prefs, ...patch.alerts },
  };
  await c.query(
    `update users set name = $2, phone = $3, role = $4, quiet_start = $5, quiet_end = $6, whatsapp_consent = $7,
       whatsapp_opted_out_at = case when $7 and not whatsapp_consent then null else whatsapp_opted_out_at end,
       alert_prefs = $8
     where id = $1`,
    [
      id,
      after.name,
      after.phone,
      after.role,
      after.quiet_start,
      after.quiet_end,
      after.whatsapp_consent,
      JSON.stringify(after.alert_prefs),
    ],
  );
  // A new role takes effect at once: the person signs in again and gets it.
  const ended = after.role !== before.role ? await revokeUserSessions(c, id, 'role_changed') : 0;
  // The audit says what changed. A phone number is personal data, so it records that it changed, not the digits.
  const changed = Object.fromEntries(
    Object.entries(after)
      .filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof UserRow]))
      .map(([k, v]) => [k, k === 'phone' ? (v ? 'changed' : 'removed') : v]),
  );
  await audit(c, {
    userId: actor.id,
    action,
    recordType: 'user',
    recordId: id,
    after: { ...changed, sessionsEnded: ended },
  });
}

@Controller()
export class UsersController {
  /** Admins manage people and see every field. Everyone else needs names only, to assign work (S-02). */
  @Get('users')
  async users(@CurrentUser() user: SessionUser, @Query() query: unknown) {
    const pg = parse(PageQuery(200, 200), query);
    const admin = user.role === 'admin';
    const [inactive, name, after] = pg.cursor ? decodeCursor(pg.cursor, ['int', 'text', 'uuid']) : [null, null, null];
    // Active people first, then by name; others see active people only, and names only (S-02).
    const rows = await q<{ id: string; name: string; inactive: number }>(
      db(),
      `select * from (
         select ${admin ? PROFILE_COLUMNS : 'id, name, role'}, case when active then 0 else 1 end as inactive
           from users where $1 or active) u
        where $2::int is null or (inactive, name, id) > ($2::int, $3::text, $4::uuid)
        order by inactive, name, id limit $5`,
      [admin, inactive, name, after, pg.limit + 1],
    );
    const { items, nextCursor } = toPage(rows, pg.limit, (r) => [String(r.inactive), r.name, r.id]);
    return { items: items.map(({ inactive: _i, ...r }) => r), nextCursor };
  }

  @Post('users')
  @MinRole('admin')
  async addUser(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        name: Name,
        email: z.string().trim().email('Enter a valid email'),
        phone: Phone.nullable().optional().or(z.literal('')),
        role: z.enum(['admin', 'reviewer', 'member']),
      }),
      body,
    );
    const email = b.email.toLowerCase();
    if (await one(db(), 'select 1 from users where email = $1', [email])) {
      throw new DomainError('EMAIL_TAKEN', 'Check the highlighted field', 409, {
        fieldErrors: { email: 'This email is already on the team' },
      });
    }
    if (b.phone && (await one(db(), 'select 1 from users where phone = $1', [b.phone]))) {
      throw new DomainError('PHONE_TAKEN', 'Check the highlighted field', 409, {
        fieldErrors: { phone: 'This number already belongs to another person' },
      });
    }
    // WhatsApp stays off until the person turns it on themselves.
    const row = await one<{ id: string }>(
      db(),
      'insert into users (name, email, phone, role) values ($1, $2, $3, $4) returning id',
      [b.name, email, b.phone || null, b.role],
    );
    await audit(db(), {
      userId: user.id,
      action: 'user.invite',
      recordType: 'user',
      recordId: row!.id,
      after: { name: b.name, role: b.role },
    });
    return row;
  }

  @Put('users/:id')
  @MinRole('admin')
  async updateUser(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(AdminPatch, body);
    if (b.active === false) {
      if (id === user.id) throw new DomainError('SELF', 'You cannot deactivate yourself', 422);
      return deactivateUser(user, id);
    }
    if (id === user.id && b.role && b.role !== 'admin') {
      throw new DomainError('SELF', 'You cannot remove your own admin role', 422);
    }
    if (b.whatsappConsent === true && id !== user.id) {
      throw new DomainError('CONSENT', 'Only the person can turn WhatsApp on, from their own profile.', 403);
    }
    const { active: _active, ...patch } = b;
    await tx((c) => applyPatch(c, id, patch, user, 'user.update'));
    return { ok: true };
  }

  /** Sign a person out everywhere, for example after a lost phone. */
  @Post('users/:id/sign-out')
  @MinRole('admin')
  async signOutUser(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: SessionUser) {
    const target = await one<{ id: string }>(db(), 'select id from users where id = $1', [id]);
    if (!target) throw new DomainError('NOT_FOUND', 'User not found', 404);
    const ended = await tx(async (c) => {
      const n = await revokeUserSessions(c, id, 'signed_out_by_admin');
      await audit(c, {
        userId: user.id,
        action: 'user.sign_out_everywhere',
        recordType: 'user',
        recordId: id,
        after: { sessionsEnded: n },
      });
      return n;
    });
    return { sessionsEnded: ended };
  }

  /** The signed-in person's own details and alert settings. */
  @Get('me/profile')
  async profile(@CurrentUser() user: SessionUser) {
    return one(db(), `select ${PROFILE_COLUMNS} from users where id = $1`, [user.id]);
  }

  /** Each person sets their own number, WhatsApp consent, quiet hours and which alerts they get. */
  @Put('me/profile')
  async saveProfile(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(SelfPatch, body);
    await tx((c) => applyPatch(c, user.id, b, user, 'user.update_self'));
    return one(db(), `select ${PROFILE_COLUMNS} from users where id = $1`, [user.id]);
  }
}
