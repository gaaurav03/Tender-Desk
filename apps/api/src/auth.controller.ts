import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DomainError } from '@tf/core';
import { demoSignIn, env } from '@tf/config';
import { audit, db, one, q } from '@tf/db';
import type { Role } from '@tf/domain';
import {
  AllowGuest,
  CurrentUser,
  CurrentViewer,
  MaybeUser,
  parse,
  Public,
  type SessionUser,
  type Viewer,
} from './http';
import { clearSessionCookies, findSession, revokeSession, startSession } from './sessions';
import { sourceHealth } from './queries';

@Controller()
export class AuthController {
  /** What the sign-in page offers. Says nothing about any person. */
  @Public()
  @Get('auth/options')
  options() {
    const e = env();
    return { google: Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET), guest: e.GUEST_ACCESS, demo: demoSignIn() };
  }

  /** A read-only look around for visitors: no user row, no personal data, no actions (D-013). */
  @Public()
  @Post('auth/guest')
  async guest(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!env().GUEST_ACCESS) throw new DomainError('DISABLED', 'Guest access is off. Sign in to continue.', 403);
    const s = await startSession(res, req, { userId: null, role: 'guest', method: 'guest', days: 1 });
    await audit(db(), { userId: null, action: 'auth.guest', recordType: 'session', recordId: s.id });
    return { ok: true };
  }

  /** Development sign-in: pick an invited user. Production uses company SSO with two-step verification. */
  @Public()
  @Get('auth/users')
  async signInUsers() {
    // The person picker's list exists only while demo sign-in is on (local development and tests).
    if (!demoSignIn()) throw new DomainError('NOT_FOUND', 'Not found', 404);
    return q(
      db(),
      `select id, name, email, role from users where active order by case role when 'admin' then 1 when 'reviewer' then 2 else 3 end, name`,
    );
  }

  @Public()
  @Post('auth/dev-login')
  async devLogin(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!demoSignIn()) throw new DomainError('DISABLED', 'Demo sign-in is off. Use company sign-in.', 403);
    const b = parse(z.object({ email: z.string().email() }), body);
    const u = await one<{ id: string; role: Role }>(
      db(),
      'select id, role from users where lower(email) = lower($1) and active',
      [b.email],
    );
    // Only invited users can enter.
    if (!u) throw new DomainError('NOT_INVITED', 'This email is not invited. Ask an admin.', 403);
    await startSession(res, req, { userId: u.id, role: u.role, method: 'demo' });
    await audit(db(), {
      userId: u.id,
      action: 'auth.sign_in',
      recordType: 'user',
      recordId: u.id,
      after: { method: 'demo' },
    });
    return { ok: true };
  }

  /** Ends this session on the server, not only in the browser. */
  @Public()
  @Post('auth/logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const s = await findSession(req);
    if (s) {
      await revokeSession(db(), s.id, 'signed_out');
      if (s.user_id)
        await audit(db(), { userId: s.user_id, action: 'auth.sign_out', recordType: 'user', recordId: s.user_id });
    }
    clearSessionCookies(res);
    return { ok: true };
  }

  @AllowGuest()
  @Get('me')
  async me(@CurrentViewer() viewer: Viewer, @MaybeUser() signedIn?: SessionUser) {
    // People see their own email and phone; a guest is only a name and a role.
    const user = signedIn ?? viewer;
    const failing = (await sourceHealth()).filter((s) => s.health === 'failing').length;
    const review = (await one<{ n: number }>(db(), `select count(*)::int as n from review_items where state = 'open'`))!
      .n;
    const heartbeat = await one<{ value: { worker: string } }>(
      db(),
      `select value from settings where key = 'heartbeat'`,
    );
    return { user, badges: { review, failingSources: failing }, workerSeenAt: heartbeat?.value.worker ?? null };
  }

  /** Admins manage people and see every field. Everyone else needs names only, to assign work (S-02). */
  @Get('users')
  async users(@CurrentUser() user: SessionUser) {
    if (user.role !== 'admin') {
      return q(db(), `select id, name, role from users where active order by name`);
    }
    return q(
      db(),
      `select id, name, email, phone, role, active, quiet_start, quiet_end, whatsapp_consent, whatsapp_opted_out_at, alert_prefs from users order by active desc, name`,
    );
  }
}
