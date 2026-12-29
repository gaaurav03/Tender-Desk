import { z } from 'zod';
import { DomainError } from '@tf/core';

/**
 * Cursor paging shared by every list (C-08). A cursor is base64url JSON of the last row's sort values, kept as text so
 * nothing is rounded: a timestamp keeps its microseconds, a big number all its digits. The query casts them back.
 */
export const pageFields = (defaultLimit: number, maxLimit: number) => ({
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(maxLimit).default(defaultLimit),
});

export const PageQuery = (defaultLimit: number, maxLimit: number) => z.object(pageFields(defaultLimit, maxLimit));

export function encodeCursor(values: string[]): string {
  return Buffer.from(JSON.stringify(values)).toString('base64url');
}

export const badCursor = () =>
  new DomainError('BAD_CURSOR', 'This page link is out of date. Reload the list to start again.', 400);

/**
 * What each cursor value must look like before the query casts it, so an edited cursor is a 400, not a database
 * error. `ts` is PostgreSQL's text form of a timestamptz (`(expr)::text`), including `infinity`.
 */
const KINDS = {
  ts: /^(infinity|\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?)$/,
  int: /^-?\d{1,18}$/,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  text: /^[\s\S]{0,300}$/,
} as const;
export type CursorKind = keyof typeof KINDS;

/** The cursor's values, or a 400: a broken link should say so, not quietly start again from the top. */
export function decodeCursor(cursor: string, kinds: CursorKind[]): string[] {
  try {
    const v: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (
      Array.isArray(v) &&
      v.length === kinds.length &&
      v.every((x, i) => typeof x === 'string' && KINDS[kinds[i]!].test(x))
    )
      return v as string[];
  } catch {
    /* refused below */
  }
  throw badCursor();
}

/** Rows were read with `limit + 1`; keep `limit` and make the cursor from the last one kept. */
export function toPage<T>(rows: T[], limit: number, keyOf: (row: T) => string[]) {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > limit && last ? encodeCursor(keyOf(last)) : null };
}
