import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import { db, q } from '@tf/db';
import type { Viewer } from './http';

/** Response fields that name a person. File, source and buyer names are not people and stay. */
export const PERSON_NAME_FIELDS = new Set([
  'actor_name',
  'added_by_name',
  'assignee_name',
  'corrected_by_name',
  'created_by',
  'created_by_name',
  'recipient',
  'user_name',
]);
export const HIDDEN_NAME = 'A team member';

/** Replaces the people's names in a response, at any depth: name fields, and the names inside any text. */
export function hidePeople<T>(body: T, names: readonly string[] = []): T {
  if (body === null || typeof body !== 'object') return body;
  const inText = names.length
    ? new RegExp(names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi')
    : null;
  return JSON.parse(
    JSON.stringify(body, (k, v: unknown) => {
      if (typeof v !== 'string') return v;
      if (PERSON_NAME_FIELDS.has(k)) return HIDDEN_NAME;
      return inText ? v.replace(inText, HIDDEN_NAME) : v;
    }),
  ) as T;
}

// Team names change rarely; a minute's delay before a new person's name is hidden from guests is acceptable.
let cache: { names: string[]; at: number } | null = null;
async function teamNames(): Promise<string[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.names;
  const rows = await q<{ name: string }>(db(), `select name from users where length(name) >= 3`);
  // Longest first, so "Asha Rao" is replaced whole before "Asha" alone.
  const names = rows.map((r) => r.name.trim()).sort((a, b) => b.length - a.length);
  cache = { names, at: Date.now() };
  return names;
}

/**
 * A guest sees what the team is working on, not who (D-013). Runs on every response to a guest session, so a
 * route added later cannot show names by forgetting to hide them. Contact details never reach a guest at all:
 * the routes that hold them are closed to guests.
 */
@Injectable()
export class GuestRedactInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const viewer = ctx.switchToHttp().getRequest<{ viewer?: Viewer }>().viewer;
    if (viewer?.role !== 'guest') return next.handle();
    return next.handle().pipe(mergeMap(async (body: unknown) => hidePeople(body, await teamNames())));
  }
}
