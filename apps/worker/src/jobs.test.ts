/**
 * T-02: the worker. Every queue has a handler, every schedule is a valid cron at the time the PRD names, and the
 * small-host slot runs the most urgent work first, retries pipeline jobs and moves on from failed schedules.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CronExpressionParser } from 'cron-parser';
import { describe, expect, it } from 'vitest';
import { JOBS } from '@tf/core';
import { CRONS, HANDLERS, LONG, runSlot, slotOrder, type SlotDeps, type SlotQueue } from './jobs';

describe('T-02 every queue has a handler', () => {
  it('T-02 each pipeline queue has exactly one handler, and each handler is for a pipeline queue', () => {
    expect(Object.keys(HANDLERS).sort()).toEqual(Object.values(JOBS).sort());
  });

  it('T-02 every queue the code sends work to is one the worker takes', () => {
    // The queue names in every send and enqueue call of the core package: none may go to a queue nobody reads.
    const dir = join(__dirname, '..', '..', '..', 'packages', 'core', 'src');
    const named = new Set<string>();
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.includes('test'))) {
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/(?:enqueue|send)\([^)]*?JOBS\.(\w+)/g))
        named.add(m[1]!);
    }
    expect(named.size).toBeGreaterThan(5);
    for (const key of named) expect(HANDLERS[(JOBS as Record<string, string>)[key]!]).toBeDefined();
  });

  it('T-02 replies and messages come before the pipeline, and schedules come last', () => {
    const order = slotOrder(HANDLERS, CRONS(false)).map((q) => q.name);
    expect(order.slice(0, 2)).toEqual([JOBS.inbound, JOBS.messageSend]);
    expect(order.indexOf(JOBS.assess)).toBeLessThan(order.indexOf(JOBS.read));
    expect(order.findIndex((n) => n.startsWith('cron.'))).toBe(Object.keys(HANDLERS).length);
  });
});

describe('T-02 the schedules', () => {
  const at = (cron: string, from: string) =>
    CronExpressionParser.parse(cron, { tz: 'Asia/Kolkata', currentDate: new Date(from) })
      .next()
      .toISOString();

  it('T-02 every schedule is a valid cron with its own name', () => {
    for (const demo of [true, false]) {
      const crons = CRONS(demo);
      expect(new Set(crons.map((c) => c.name)).size).toBe(crons.length);
      for (const c of crons) expect(() => CronExpressionParser.parse(c.cron, { tz: 'Asia/Kolkata' })).not.toThrow();
    }
  });

  it('PRD §7 digests at 9:00 and 17:00 IST, the feedback review on Monday mornings', () => {
    const byName = Object.fromEntries(CRONS(false).map((c) => [c.name, c.cron]));
    // 29 Dec 2026 is a Tuesday. 03:30 UTC is 09:00 IST, 11:30 UTC is 17:00 IST.
    expect(at(byName['cron.digest.morning']!, '2026-12-29T00:00:00Z')).toBe('2026-12-29T03:30:00.000Z');
    expect(at(byName['cron.digest.evening']!, '2026-12-29T04:00:00Z')).toBe('2026-12-29T11:30:00.000Z');
    expect(at(byName['cron.feedback-review']!, '2026-12-29T04:00:00Z')).toBe('2027-01-04T03:30:00.000Z');
  });

  it('T-02 the demo checks keywords three times as often as the normal schedule', () => {
    const kw = (demo: boolean) => CRONS(demo).find((c) => c.name === 'cron.keyword')!.cron;
    expect([kw(true), kw(false)]).toEqual(['*/10 * * * *', '*/30 * * * *']);
  });
});

/** A stand-in queue: jobs waiting per queue, and a record of what the slot did. */
function standIn(waiting: Record<string, number>, rounds = 3) {
  const done: string[] = [];
  const failed: string[] = [];
  const slept: number[] = [];
  let left = rounds;
  let n = 0;
  const deps: SlotDeps = {
    fetch: async (q) => {
      if (!waiting[q]) return undefined;
      waiting[q]--;
      return { id: `${q}#${++n}`, data: {} };
    },
    complete: async (q, id) => done.push(id),
    fail: async (q, id) => failed.push(id),
    readyQueues: async () => new Set(Object.keys(waiting).filter((q) => waiting[q]! > 0)),
    sleep: async (ms) => {
      slept.push(ms);
      left--;
    },
    stopping: () => left <= 0,
    log: () => undefined,
    maxIdleSeconds: 10,
  };
  return { deps, done, failed, slept };
}
const ok = (name: string, cron = false): SlotQueue => ({ name, cron, fn: async () => undefined });
const broken = (name: string, cron = false): SlotQueue => ({
  name,
  cron,
  fn: async () => {
    throw new Error('portal down');
  },
});

describe('T-02 a small-host slot', () => {
  it('T-02 takes the most urgent queue first, one job at a time, and looks from the top after each', async () => {
    const s = standIn({ [JOBS.inbound]: 1, [JOBS.read]: 2, 'cron.tick': 1 }, 1);
    await runSlot(0, [ok(JOBS.inbound), ok(JOBS.read), ok('cron.tick', true)], s.deps);
    expect(s.done.map((id) => id.split('#')[0])).toEqual([JOBS.inbound, JOBS.read, JOBS.read, 'cron.tick']);
  });

  it('T-02 slots other than the first leave long jobs (portal checks, documents) to slot 0', async () => {
    const s = standIn({ [JOBS.read]: 1, [JOBS.messageSend]: 1 }, 1);
    await runSlot(1, [ok(JOBS.read), ok(JOBS.messageSend)], s.deps);
    expect(s.done.map((id) => id.split('#')[0])).toEqual([JOBS.messageSend]);
    expect(LONG.has(JOBS.read)).toBe(true);
  });

  it('T-02 a failed pipeline job is failed for pg-boss to retry; a failed schedule is completed and left', async () => {
    const s = standIn({ [JOBS.classify]: 1, 'cron.fast': 1 }, 1);
    await runSlot(0, [broken(JOBS.classify), broken('cron.fast', true)], s.deps);
    expect(s.failed.map((id) => id.split('#')[0])).toEqual([JOBS.classify]);
    expect(s.done.map((id) => id.split('#')[0])).toEqual(['cron.fast']);
  });

  it('D-027 asks only the queues that have work, and waits longer each idle round', async () => {
    const asked: string[] = [];
    const s = standIn({ [JOBS.assess]: 1 }, 4);
    const fetch = s.deps.fetch;
    s.deps.fetch = (q) => {
      asked.push(q);
      return fetch(q);
    };
    await runSlot(0, [ok(JOBS.inbound), ok(JOBS.assess), ok('cron.tick', true)], s.deps);
    expect(asked).toEqual([JOBS.assess]);
    expect(s.slept).toEqual([1000, 2000, 4000, 8000]);
  });

  it('D-027 when the ready check fails, it tries every queue rather than stopping', async () => {
    const s = standIn({ [JOBS.assess]: 1 }, 1);
    s.deps.readyQueues = async () => {
      throw new Error('connection reset');
    };
    await runSlot(0, [ok(JOBS.inbound), ok(JOBS.assess)], s.deps);
    expect(s.done.map((id) => id.split('#')[0])).toEqual([JOBS.assess]);
  });
});
