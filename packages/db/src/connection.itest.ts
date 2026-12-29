import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetEnv } from '@tf/config';
import { closeDb, db, one } from './index';

beforeAll(() => {
  process.env.DB_STATEMENT_TIMEOUT_MS = '1000';
  resetEnv();
});
afterAll(async () => {
  await closeDb();
  delete process.env.DB_STATEMENT_TIMEOUT_MS;
  resetEnv();
});

describe('S-07 every connection carries time limits', () => {
  it('S-07 a query that runs past the statement limit is cancelled by the server', async () => {
    await expect(db().query('select pg_sleep(3)')).rejects.toMatchObject({ code: '57014' });
  });

  it('S-07 the limits are set on each connection the pool opens', async () => {
    const clients = await Promise.all([db().connect(), db().connect()]);
    try {
      for (const c of clients) {
        expect((await one<{ v: string }>(c, "select current_setting('statement_timeout') as v"))?.v).toBe('1s');
        expect(
          (await one<{ v: string }>(c, "select current_setting('idle_in_transaction_session_timeout') as v"))?.v,
        ).toBe('1min');
      }
    } finally {
      for (const c of clients) c.release();
    }
  });
});
