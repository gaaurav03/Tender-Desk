import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '@tf/config';
import { db, one, type Queryable } from '@tf/db';
import type { Role } from '@tf/domain';

/**
 * Server-side sessions (phase 1, S-05). The cookie carries a random 32-byte token; the database keeps only its
 * SHA-256 hash. A session ends when it expires, when the person signs out, or when an admin removes the person
 * or changes their role. See docs/plan/phase-1-spec.md.
 */

export const SESSION_COOKIE = 'tf_session';
export const CSRF_COOKIE = 'tf_csrf';
export const CSRF_HEADER = 'x-csrf-token';
const SESSION_DAYS = 7;
const TOUCH_EVERY_MS = 60_000;

export type SessionRole = Role | 'guest';
export type SignInMethod = 'google' | 'demo' | 'guest';

export interface SessionRow {
  id: string;
  user_id: string | null;
  role: SessionRole;
  method: SignInMethod;
  expires_at: Date;
  revoked_at: Date | null;
  last_seen_at: Date;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const hmac = (v: string) => createHmac('sha256', env().SESSION_SECRET).update(v).digest('base64url');

/** The CSRF token is tied to the session, so a token from one session is useless in another. */
export const csrfTokenFor = (sessionId: string) => hmac(`csrf:${sessionId}`);

export function csrfMatches(sessionId: string, sent: string | undefined): boolean {
  if (!sent) return false;
  const expected = Buffer.from(csrfTokenFor(sessionId));
  const got = Buffer.from(sent);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

// Secure whenever the site is served over https. Production refuses plain http (C-10), so there it always is.
const cookieBase = () => ({ sameSite: 'lax' as const, path: '/', secure: env().WEB_URL.startsWith('https://') });

/** Start a session and set its two cookies: the httpOnly session token and the readable CSRF token. */
export async function startSession(
  res: Response,
  req: Request,
  who: { userId: string | null; role: SessionRole; method: SignInMethod; days?: number },
): Promise<SessionRow> {
  const token = randomBytes(32).toString('base64url');
  const days = who.days ?? SESSION_DAYS;
  const expires = new Date(Date.now() + days * 86_400_000);
  const row = (await one<SessionRow>(
    db(),
    `insert into sessions (token_hash, user_id, role, method, expires_at, ip, user_agent)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id, user_id, role, method, expires_at, revoked_at, last_seen_at`,
    [
      hashToken(token),
      who.userId,
      who.role,
      who.method,
      expires,
      req.ip ?? null,
      req.get('user-agent')?.slice(0, 300) ?? null,
    ],
  ))!;
  const maxAge = days * 86_400_000;
  res.cookie(SESSION_COOKIE, token, { ...cookieBase(), httpOnly: true, maxAge });
  res.cookie(CSRF_COOKIE, csrfTokenFor(row.id), { ...cookieBase(), httpOnly: false, maxAge });
  return row;
}

export function clearSessionCookies(res: Response) {
  res.clearCookie(SESSION_COOKIE, cookieBase());
  res.clearCookie(CSRF_COOKIE, cookieBase());
}

/** The live session for this request's cookie, or null. Updates last_seen_at at most once a minute. */
export async function findSession(req: Request): Promise<SessionRow | null> {
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  if (!token || token.length > 200) return null;
  const s = await one<SessionRow>(
    db(),
    `select id, user_id, role, method, expires_at, revoked_at, last_seen_at from sessions where token_hash = $1`,
    [hashToken(token)],
  );
  if (!s || s.revoked_at || s.expires_at.getTime() <= Date.now()) return null;
  if (Date.now() - s.last_seen_at.getTime() > TOUCH_EVERY_MS) {
    await db().query('update sessions set last_seen_at = now() where id = $1', [s.id]);
  }
  return s;
}

export async function revokeSession(c: Queryable, id: string, reason: string) {
  await c.query('update sessions set revoked_at = now(), revoked_reason = $2 where id = $1 and revoked_at is null', [
    id,
    reason,
  ]);
}

/** Ends every open session of a person: on removal, on a role change, or when an admin signs them out. */
export async function revokeUserSessions(c: Queryable, userId: string, reason: string): Promise<number> {
  const r = await c.query(
    'update sessions set revoked_at = now(), revoked_reason = $2 where user_id = $1 and revoked_at is null',
    [userId, reason],
  );
  return r.rowCount ?? 0;
}
