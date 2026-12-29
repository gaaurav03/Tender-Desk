import { afterAll, describe, expect, it } from 'vitest';
import { closeDb, db, one, withLease } from './index';

afterAll(async () => {
  await closeDb();
});

const key = () => `test:${Date.now()}:${Math.random()}`;

describe('C-01 leases: one run at a time, with no connection held', () => {
  it('C-01 holds no pool connection while the step runs', async () => {
    let during = -1;
    const r = await withLease(key(), 60_000, async () => {
      during = db().totalCount - db().idleCount;
      return 'done';
    });
    expect(r).toEqual({ ran: true, value: 'done' });
    expect(during).toBe(0);
  });

  it('C-01 a second run of the same step skips while the first holds the lease, then may run', async () => {
    const k = key();
    let second: Awaited<ReturnType<typeof withLease<string>>> | null = null;
    await withLease(k, 60_000, async () => {
      second = await withLease(k, 60_000, async () => 'second');
    });
    expect(second).toEqual({ ran: false });
    expect(await withLease(k, 60_000, async () => 'after')).toEqual({ ran: true, value: 'after' });
  });

  it('C-01 the lease of a process that died expires, and a retry takes it over', async () => {
    const k = key();
    await db().query(
      `insert into job_leases (key, holder, expires_at) values ($1, gen_random_uuid(), now() - interval '1 second')`,
      [k],
    );
    expect(await withLease(k, 60_000, async () => 'retry')).toEqual({ ran: true, value: 'retry' });
    expect(await one(db(), 'select 1 from job_leases where key = $1', [k])).toBeNull(); // released when done
  });

  it('C-01 a step that throws still releases its lease', async () => {
    const k = key();
    await expect(
      withLease(k, 60_000, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await one(db(), 'select 1 from job_leases where key = $1', [k])).toBeNull();
  });
});
