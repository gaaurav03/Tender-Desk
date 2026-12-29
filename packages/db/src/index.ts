import type { ConnectionOptions } from 'node:tls';
import { Pool, types, type PoolClient, type QueryResultRow } from 'pg';
import { env, type Env } from '@tf/config';

// BIGINT (paise) arrives as a string by default. Amounts fit in a JS safe integer; refuse anything that doesn't.
types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`BIGINT ${v} exceeds safe integer range`);
  return n;
});
// NUMERIC (confidence) as number.
types.setTypeParser(1700, (v) => Number(v));

type DbSettings = Pick<Env, 'DATABASE_URL' | 'DATABASE_SSL' | 'DATABASE_CA_CERT'>;

/**
 * Address and TLS for every connection, the app's pool and pg-boss's (S-07). With DATABASE_SSL set, the URL's own
 * sslmode is removed so the setting is the only thing that decides; unset, the URL decides as before.
 */
export function connectionOptions(e: DbSettings): { connectionString: string; ssl?: false | ConnectionOptions } {
  if (!e.DATABASE_SSL) return { connectionString: e.DATABASE_URL };
  const url = new URL(e.DATABASE_URL);
  for (const k of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) url.searchParams.delete(k);
  const connectionString = url.toString();
  if (e.DATABASE_SSL === 'off') return { connectionString, ssl: false };
  if (e.DATABASE_SSL === 'require') return { connectionString, ssl: { rejectUnauthorized: false } };
  // A PEM pasted into one line of a host's settings arrives with literal \n.
  const ca = e.DATABASE_CA_CERT?.replace(/\\n/g, '\n');
  return { connectionString, ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) } };
}

/** Sent on every new connection. SET rather than startup options, so it also works through a pooler. */
export function sessionSettingsSql(statementTimeoutMs: number) {
  const ms = Math.trunc(Number(statementTimeoutMs));
  return `set statement_timeout = ${ms}; set idle_in_transaction_session_timeout = 60000`;
}

let pool: Pool | null = null;
export function db(): Pool {
  if (!pool) {
    const e = env();
    pool = new Pool({
      ...connectionOptions(e),
      max: e.DB_POOL_MAX,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
      application_name: process.env.APP_NAME ?? 'tender-finder',
      // Awaited before the connection is handed out; if it fails, the connection is dropped, never used unlimited.
      onConnect: async (client) => {
        await client.query(sessionSettingsSql(e.DB_STATEMENT_TIMEOUT_MS));
      },
    });
    // A connection dropped while idle (a restarted database, a pooler timeout) must not crash the process.
    pool.on('error', (err) => console.error('[db] idle connection error:', err.message));
  }
  return pool;
}

export type Queryable = Pick<PoolClient, 'query'>;

export async function q<T extends QueryResultRow = QueryResultRow>(
  c: Queryable,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const r = await c.query<T>(sql, params);
  return r.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(
  c: Queryable,
  sql: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await q<T>(c, sql, params);
  return rows[0] ?? null;
}

/** Run `fn` in one transaction. Saving a record and queueing its next step succeed or fail together. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await db().connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** Session-level advisory lock for "one run per source and check type" (PRD §5 step 1). */
export async function withAdvisoryLock<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const c = await db().connect();
  try {
    const got = await c.query<{ ok: boolean }>('select pg_try_advisory_lock(hashtext($1)) as ok', [key]);
    if (!got.rows[0]?.ok) return { ran: false };
    try {
      return { ran: true, value: await fn() };
    } finally {
      await c.query('select pg_advisory_unlock(hashtext($1))', [key]);
    }
  } finally {
    c.release();
  }
}

export async function audit(
  c: Queryable,
  a: {
    userId: string | null;
    action: string;
    recordType: string;
    recordId: string | null;
    before?: unknown;
    after?: unknown;
  },
) {
  await c.query(
    'insert into audit_log (user_id, action, record_type, record_id, before, after) values ($1,$2,$3,$4,$5,$6)',
    [
      a.userId,
      a.action,
      a.recordType,
      a.recordId,
      a.before === undefined ? null : JSON.stringify(a.before),
      a.after === undefined ? null : JSON.stringify(a.after),
    ],
  );
}

export async function closeDb() {
  await pool?.end();
  pool = null;
}

export type { PoolClient } from 'pg';
