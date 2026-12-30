import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  type ArgumentsHost,
  type CanActivate,
  Catch,
  createParamDecorator,
  type ExceptionFilter,
  type ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { env } from '@tf/config';
import { DomainError, MAX_UPLOAD_FILES, tooLargeMessage, type Actor } from '@tf/core';
import { db, one } from '@tf/db';
import { CSRF_HEADER, csrfMatches, findSession, revokeSession, type SessionRow } from './sessions';
import type { Role } from '@tf/domain';

// ---------- request id ----------

export function requestId(req: Request, res: Response, next: NextFunction) {
  // Keep a caller's ID only if it is plain (letters, digits, dashes): it goes into logs and error messages.
  const given = req.headers['x-request-id'];
  const id = typeof given === 'string' && /^[\w-]{1,64}$/.test(given) ? given : randomUUID();
  (req as Request & { id: string }).id = id;
  res.setHeader('x-request-id', id);
  next();
}

// ---------- sessions ----------

// Sessions live in the database (sessions.ts). `sign` remains for the short-lived file links below.
const sign = (v: string) => createHmac('sha256', env().SESSION_SECRET).update(v).digest('base64url');

export interface SessionUser extends Actor {
  email: string;
  phone: string | null;
}

const ROLES_KEY = 'roles';
const PUBLIC_KEY = 'public';
/** Minimum role. Admin ⊃ Reviewer ⊃ Member. */
export const MinRole = (role: Role) => SetMetadata(ROLES_KEY, role);
export const Public = () => SetMetadata(PUBLIC_KEY, true);
const GUEST_KEY = 'allowGuest';
/** The metadata names, for the route-table test that lists who may call each route. */
export const ACCESS_KEYS = { roles: ROLES_KEY, public: PUBLIC_KEY, guest: GUEST_KEY } as const;
/**
 * A route a guest may call. Guests are refused everywhere else (deny by default). 'read' routes are reads;
 * 'sample-portal' is the one exception that changes something: publishing a held-back sample tender on the
 * stand-in portal, so a visitor can watch the pipeline work (D-013). It never touches team data.
 */
export type GuestScope = 'read' | 'sample-portal';
export const AllowGuest = (scope: GuestScope = 'read') => SetMetadata(GUEST_KEY, scope);

/** Who is looking: a signed-in person or a guest. Read routes that guests may call take this. */
export interface Viewer {
  id: string;
  name: string;
  role: Role | 'guest';
}
/** Matches no row: a guest owns, follows and is assigned nothing. */
export const GUEST_ID = '00000000-0000-0000-0000-000000000000';
const RANK: Record<Role, number> = { member: 1, reviewer: 2, admin: 3 };
export const atLeast = (have: Role, need: Role) => RANK[have] >= RANK[need];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The dashboard's own origin. Requests reach the API through the dashboard's /api rewrite, which keeps Origin. */
export function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(env().WEB_URL).origin;
  } catch {
    return false;
  }
}

/** Roles are checked here on every request, not only in the interface (PRD §12). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx
      .switchToHttp()
      .getRequest<Request & { user?: SessionUser; viewer?: Viewer; session?: SessionRow }>();
    const changes = !SAFE_METHODS.has(req.method);
    // CSRF, part 1: a browser always sends Origin on a cross-site POST. Refuse one from another site, including
    // on public routes such as sign-in. Server-to-server calls (the WhatsApp webhook) send no Origin.
    if (changes && !originAllowed(req.get('origin'))) {
      throw new DomainError('CSRF', 'This request came from another site and was refused.', 403);
    }
    if (isPublic) return true;
    const session = await findSession(req);
    if (!session) throw new DomainError('UNAUTHENTICATED', 'Sign in to continue', 401);
    if (session.role === 'guest' || !session.user_id) {
      if (!env().GUEST_ACCESS) {
        await revokeSession(db(), session.id, 'guest_access_off');
        throw new DomainError('UNAUTHENTICATED', 'Guest access is off. Sign in to continue.', 401);
      }
      const scope = this.reflector.getAllAndOverride<GuestScope | undefined>(GUEST_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ]);
      if (!scope || (changes && scope !== 'sample-portal')) {
        throw new DomainError('GUEST', 'Guests can look around but not change anything. Sign in to do that.', 403);
      }
      if (changes && !csrfMatches(session.id, req.get(CSRF_HEADER))) {
        throw new DomainError(
          'CSRF',
          'Your session token is missing or out of date. Reload the page and try again.',
          403,
        );
      }
      req.viewer = { id: GUEST_ID, name: 'Guest', role: 'guest' };
      req.session = session;
      return true;
    }
    // CSRF, part 2: every change carries the session's token in a header, which another site cannot read.
    if (changes && !csrfMatches(session.id, req.get(CSRF_HEADER))) {
      throw new DomainError(
        'CSRF',
        'Your session token is missing or out of date. Reload the page and try again.',
        403,
      );
    }
    const u = await one<SessionUser & { active: boolean }>(
      db(),
      'select id, name, email, phone, role, active from users where id = $1',
      [session.user_id],
    );
    // Deactivated users lose access immediately (EC-47); a role change takes effect at once.
    if (!u || !u.active) {
      await revokeSession(db(), session.id, 'user_removed');
      throw new DomainError('UNAUTHENTICATED', 'Your access has ended. Ask an admin.', 401);
    }
    if (u.role !== session.role) {
      await revokeSession(db(), session.id, 'role_changed');
      throw new DomainError('UNAUTHENTICATED', 'Your role has changed. Sign in again.', 401);
    }
    req.user = { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role };
    req.viewer = { id: u.id, name: u.name, role: u.role };
    req.session = session;
    const need = this.reflector.getAllAndOverride<Role | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (need && !atLeast(u.role, need)) throw new DomainError('FORBIDDEN', `This needs the ${need} role`, 403);
    return true;
  }
}

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest<{ user?: SessionUser }>().user;
  // Only a route open to guests can run without a user, and such routes take @CurrentViewer instead.
  if (!user) throw new DomainError('FORBIDDEN', 'Sign in to do that', 403);
  return user;
});
/** The signed-in person, or undefined for a guest. */
export const MaybeUser = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<{ user?: SessionUser }>().user,
);
export const CurrentViewer = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<{ viewer: Viewer }>().viewer,
);

// ---------- validation ----------

/** Validate outside data where it enters. Errors come back as fieldErrors in the standard format. */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const fieldErrors: Record<string, string> = {};
  for (const i of r.error.issues) fieldErrors[i.path.join('.') || '_'] ??= i.message;
  throw new DomainError('VALIDATION', 'Some fields need attention', 400, { fieldErrors });
}

// ---------- errors ----------

/**
 * One error format: code, message, fieldErrors, requestId. Outdated expectedVersion → 409, disallowed status → 422.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private log = new Logger('http');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request & { id?: string }>();
    let status = 500;
    let body: Record<string, unknown> = { code: 'INTERNAL', message: 'Something went wrong on our side. Try again.' };
    if (e instanceof DomainError) {
      status = e.status;
      const details = (e.details ?? {}) as Record<string, unknown>;
      const { fieldErrors, ...rest } = details;
      body = { code: e.code, message: e.message, fieldErrors: fieldErrors ?? {}, details: rest };
    } else if (e instanceof HttpException) {
      status = e.getStatus();
      const r = e.getResponse();
      const message = typeof r === 'string' ? r : ((r as { message?: string }).message ?? e.message);
      // U-06: only the framework throws these (an unknown route, a body it cannot read). Its own wording, such as
      // "Cannot GET /x", is for developers; people get a sentence, and the original goes to the log.
      body = { code: status === 404 ? 'NOT_FOUND' : 'HTTP_ERROR', message: frameworkMessage(status) };
      if (status >= 500) this.log.error(`${req.method} ${req.path} ${req.id}: ${message}`);
      // The upload limits, raised by multer while the file arrives: say it in words a person can act on.
      if (status === 413)
        body = { code: 'TOO_LARGE', message: tooLargeMessage(), fieldErrors: { file: tooLargeMessage() } };
      if (status === 400 && /multipart|unexpected end of form|malformed/i.test(message))
        body = { code: 'BAD_UPLOAD', message: 'The upload could not be read. Choose the file again and retry.' };
      if (status === 400 && /too many files/i.test(message))
        body = { code: 'TOO_MANY_FILES', message: `Upload at most ${MAX_UPLOAD_FILES} files at a time` };
    } else if (isPgError(e) && e.code === '23505') {
      status = 409;
      body = { code: 'ALREADY_EXISTS', message: 'That record already exists' };
    } else {
      // Never log document contents, secrets or phone numbers: only the message and stack.
      this.log.error(`${req.method} ${req.path} ${req.id}: ${e instanceof Error ? e.stack : String(e)}`);
    }
    res.status(status).json({ fieldErrors: {}, ...body, requestId: req.id ?? null });
  }
}

/** What a person reads for an error the framework raised, by HTTP status. */
export function frameworkMessage(status: number): string {
  if (status === 404) return 'There is nothing at this address. Check the link, or go back and try again.';
  if (status === 405) return 'That action is not available here.';
  if (status === 400) return 'The request could not be read. Reload the page and try again.';
  if (status >= 500) return 'Something went wrong on our side. Try again.';
  return 'The request could not be completed. Reload the page and try again.';
}

const isPgError = (e: unknown): e is { code: string } =>
  typeof e === 'object' && !!e && typeof (e as { code?: unknown }).code === 'string';

// ---------- short-lived file links ----------

/** File links expire in 10 minutes (PRD §12). */
export function fileToken(documentId: string, minutes = 10) {
  const exp = Date.now() + minutes * 60_000;
  const p = `${documentId}.${exp}`;
  return `${p}.${sign(`file:${p}`)}`;
}
export function readFileToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [id, exp, sig] = parts as [string, string, string];
  const expected = Buffer.from(sign(`file:${id}.${exp}`));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got) || Number(exp) < Date.now()) return null;
  return id;
}
