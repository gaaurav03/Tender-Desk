import { randomUUID } from 'node:crypto';
import { db, one } from './index';

/**
 * Runs `fn` while holding a lease on `key`, or not at all when someone else holds it (C-01).
 *
 * The lease is a row, claimed in one statement and renewed every third of `ttlMs` while `fn` runs, so no
 * connection is checked out in between: a slow portal or AI provider ties up nothing in the pool. When the
 * process dies the lease simply expires after `ttlMs`, and a retry takes it over.
 */
export async function withLease<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const holder = randomUUID();
  const got = await one(
    db(),
    `insert into job_leases (key, holder, expires_at) values ($1, $2, now() + $3 * interval '1 millisecond')
     on conflict (key) do update set holder = excluded.holder, acquired_at = now(), expires_at = excluded.expires_at
     where job_leases.expires_at < now()
     returning holder`,
    [key, holder, ttlMs],
  );
  if (!got) return { ran: false };
  const renew = setInterval(
    () => {
      db()
        .query(
          `update job_leases set expires_at = now() + $3 * interval '1 millisecond' where key = $1 and holder = $2`,
          [key, holder, ttlMs],
        )
        .then((r) => {
          // Only after a pause longer than the lease (a frozen process): the step is safe to run twice, so say so.
          if (!r.rowCount) console.warn(`Lease ${key} was taken over while its step was still running`);
        })
        .catch(() => undefined); // a failed renewal is retried on the next tick
    },
    Math.max(1000, Math.floor(ttlMs / 3)),
  );
  renew.unref();
  try {
    return { ran: true, value: await fn() };
  } finally {
    clearInterval(renew);
    await db()
      .query('delete from job_leases where key = $1 and holder = $2', [key, holder])
      .catch(() => undefined); // left behind, it expires on its own
  }
}
