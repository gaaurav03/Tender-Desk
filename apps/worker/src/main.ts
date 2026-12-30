import 'reflect-metadata';
import { Injectable, Logger, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type PgBoss from 'pg-boss';
import { env } from '@tf/config';
import { closeDb } from '@tf/db';
import { boss, recoverInterruptedJobs, readyQueues, queueDueFastChecks, stopBoss, tick } from '@tf/core';
import { CRONS, HANDLERS, runSlot, slotOrder, type Cron } from './jobs';

@Injectable()
class JobRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('worker');

  private handlers = HANDLERS;

  private stopping = false;

  /**
   * Small-host mode (WORKER_SLOTS set, e.g. free Render with a pooled database of ~15 connections).
   * The normal mode runs about 26 jobs at once, and a job can hold a second connection while it holds a
   * first (a transaction), so a small pool starves: every connection is held by a job waiting
   * for another. Here a few slots take one job at a time, and only when free: a job is never "active"
   * while it waits, so pg-boss's expiry and retries stay correct. Slot 0 takes everything; the others
   * skip the long jobs (portal checks, document reading) so replies, messages and scoring never queue
   * behind them.
   */
  private async runSlots(b: PgBoss, slots: number, crons: Cron[]) {
    const order = slotOrder(this.handlers, crons);
    for (let i = 0; i < slots; i++)
      void runSlot(i, order, {
        fetch: async (name) => (await b.fetch<Record<string, unknown>>(name, { batchSize: 1 }))[0],
        complete: (name, id) => b.complete(name, id),
        fail: (name, id, message) => b.fail(name, id, { message }),
        readyQueues: () => readyQueues(),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        stopping: () => this.stopping,
        log: (line) => this.log.error(line),
        maxIdleSeconds: env().WORKER_IDLE_MAX_SECONDS,
      });
  }

  async onApplicationBootstrap() {
    const b = await boss('worker');
    const recovered = await recoverInterruptedJobs();
    if (recovered) this.log.warn(`${recovered} job(s) were cut off by the last shutdown and will be retried now`);
    const slots = env().WORKER_SLOTS;
    if (slots > 0) {
      const crons = CRONS(env().DEMO_FAST_SCHEDULES);
      for (const c of crons) {
        await b.createQueue(c.name, { retryLimit: 0 }).catch(() => undefined);
        await b.schedule(c.name, c.cron, {}, { tz: 'Asia/Kolkata' });
      }
      await this.runSlots(b, slots, crons);
      await queueDueFastChecks(env().DEMO_FAST_SCHEDULES).catch((e) => this.log.error(`fast checks: ${e}`));
      this.log.log(`Worker started in small-host mode: ${slots} job slots`);
      return;
    }
    for (const [name, h] of Object.entries(this.handlers)) {
      for (let i = 0; i < h.concurrency; i++) {
        await b.work(
          name,
          { batchSize: 1, pollingIntervalSeconds: 1 },
          async (jobs: PgBoss.Job<Record<string, unknown>>[]) => {
            for (const job of jobs) {
              const started = Date.now();
              try {
                await h.fn(job.data);
                this.log.debug(`${name} ${job.id} done in ${Date.now() - started} ms`);
              } catch (e) {
                // Rethrow so pg-boss retries with growing delays; after five it stays failed for the admin screen.
                this.log.error(`${name} ${job.id} failed: ${e instanceof Error ? e.message : e}`);
                throw e;
              }
            }
          },
        );
      }
    }
    for (const c of CRONS(env().DEMO_FAST_SCHEDULES)) {
      try {
        await b.createQueue(c.name, { retryLimit: 0 });
      } catch {
        /* exists */
      }
      await b.schedule(c.name, c.cron, {}, { tz: 'Asia/Kolkata' });
      await b.work(c.name, { batchSize: 1, pollingIntervalSeconds: 2 }, async () => {
        try {
          await c.run();
        } catch (e) {
          this.log.error(`${c.name} failed: ${e instanceof Error ? e.message : e}`);
        }
      });
    }
    // Run due fast checks and a tick straight away instead of waiting for the first minute.
    await queueDueFastChecks(env().DEMO_FAST_SCHEDULES).catch((e) => this.log.error(`fast checks: ${e}`));
    await tick().catch((e) => this.log.error(`tick: ${e}`));
    this.log.log(
      `Worker started (fast checks follow each source's interval${env().DEMO_FAST_SCHEDULES ? ', five times faster for the demo' : ''})`,
    );
  }

  async onApplicationShutdown() {
    this.stopping = true;
    await stopBoss();
    await closeDb();
  }
}

@Module({ providers: [JobRunner] })
class WorkerModule {}

async function main() {
  process.env.APP_NAME = 'tender-finder-worker';
  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
