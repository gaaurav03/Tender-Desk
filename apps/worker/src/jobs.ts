/**
 * What the worker runs: the job handlers, the schedules, and the small-host slot loop. Kept apart from main.ts,
 * which starts Nest, so tests can check them without a running worker.
 */
import {
  alertDeadline,
  assessTender,
  checkMessage,
  classifyTender,
  cleanup,
  downloadDocuments,
  handleInbound,
  idleWaitMs,
  JOBS,
  queueDueFastChecks,
  queueKeywordBatches,
  queueNightlyChecks,
  readDocument,
  recheckFollowed,
  rescoreForTimeLeft,
  runSourceCheck,
  sendDigest,
  sendMessage,
  sendWeeklyFeedbackReview,
  sweepStuckWork,
  tick,
  type CheckType,
} from '@tf/core';

export interface Cron {
  name: string;
  cron: string;
  run: () => Promise<unknown>;
}

/** Cron entries. Each gets its own queue so pg-boss keeps one schedule per name. Times are IST. */
export const CRONS = (demo: boolean): Cron[] => [
  // Every minute; each source runs when its own interval from the sources table has passed.
  { name: 'cron.fast', cron: '* * * * *', run: () => queueDueFastChecks(demo) },
  { name: 'cron.keyword', cron: demo ? '*/10 * * * *' : '*/30 * * * *', run: () => queueKeywordBatches() },
  { name: 'cron.nightly', cron: '0 1 * * *', run: () => queueNightlyChecks() },
  { name: 'cron.tick', cron: '* * * * *', run: () => tick() },
  // C-05: documents and tenders whose job died are queued again, or failed after their last try.
  { name: 'cron.sweep', cron: '*/5 * * * *', run: () => sweepStuckWork() },
  // C-06: time-left points follow the clock.
  { name: 'cron.rescore', cron: '7 * * * *', run: () => rescoreForTimeLeft() },
  { name: 'cron.digest.morning', cron: '0 9 * * *', run: () => sendDigest('morning') },
  { name: 'cron.digest.evening', cron: '0 17 * * *', run: () => sendDigest('evening') },
  { name: 'cron.recheck', cron: '*/10 * * * *', run: () => recheckFollowed() },
  { name: 'cron.cleanup', cron: '30 3 * * *', run: () => cleanup() },
  { name: 'cron.feedback-review', cron: '0 9 * * 1', run: () => sendWeeklyFeedbackReview() }, // Mondays (PRD §7)
];

export type Handler = (data: Record<string, unknown>) => Promise<unknown>;

/** One handler per pipeline queue, and how many run at once in the normal mode. */
export const HANDLERS: Record<string, { fn: Handler; concurrency: number }> = {
  [JOBS.sourceCheck]: {
    fn: (d) =>
      runSourceCheck(String(d.sourceId), d.checkType as CheckType, {
        keywordBatch: d.keywordBatch as string[] | undefined,
      }),
    concurrency: 2,
  },
  [JOBS.classify]: { fn: (d) => classifyTender(String(d.tenderId)), concurrency: 4 },
  [JOBS.download]: { fn: (d) => downloadDocuments(String(d.tenderId)), concurrency: 2 },
  // Heavy PDF work runs here, never in the API process.
  [JOBS.read]: { fn: (d) => readDocument(String(d.documentId)), concurrency: 2 },
  [JOBS.assess]: { fn: (d) => assessTender(String(d.tenderId)), concurrency: 4 },
  [JOBS.alertDeadline]: { fn: (d) => alertDeadline(String(d.tenderId)), concurrency: 2 },
  [JOBS.messageSend]: { fn: (d) => sendMessage(String(d.messageId)), concurrency: 4 },
  [JOBS.messageCheck]: { fn: (d) => checkMessage(String(d.messageId), d.stage as 'fallback'), concurrency: 2 },
  [JOBS.inbound]: { fn: (d) => handleInbound(Number(d.inboundId)), concurrency: 2 },
};

/** Long jobs: in small-host mode only slot 0 takes them, so replies and messages never wait behind them. */
export const LONG = new Set<string>([JOBS.sourceCheck, JOBS.read, JOBS.download]);

export interface SlotQueue {
  name: string;
  fn: Handler;
  cron: boolean;
}

/** Priority order: people's replies and messages first, then the pipeline, then the scheduled jobs. */
export function slotOrder(handlers: typeof HANDLERS, crons: Cron[]): SlotQueue[] {
  return [
    ...[
      JOBS.inbound,
      JOBS.messageSend,
      JOBS.classify,
      JOBS.assess,
      JOBS.alertDeadline,
      JOBS.messageCheck,
      JOBS.download,
      JOBS.read,
      JOBS.sourceCheck,
    ].map((name) => ({ name, fn: handlers[name]!.fn, cron: false })),
    ...crons.map((c) => ({ name: c.name, fn: () => c.run(), cron: true })),
  ];
}

/** What a slot needs from pg-boss and the database, so the loop can be tested with stand-ins. */
export interface SlotDeps {
  fetch: (queue: string) => Promise<{ id: string; data: Record<string, unknown> } | undefined>;
  complete: (queue: string, id: string) => Promise<unknown>;
  fail: (queue: string, id: string, message: string) => Promise<unknown>;
  readyQueues: () => Promise<Set<string>>;
  sleep: (ms: number) => Promise<unknown>;
  stopping: () => boolean;
  log: (line: string) => void;
  maxIdleSeconds: number;
}

/**
 * One small-host slot: take one job at a time from the most urgent queue that has one, run it, then look again
 * from the top. Idle, wait 1, 2, 4 ... seconds up to the cap (D-027). Slot 0 takes everything; the others skip
 * the long jobs.
 */
export async function runSlot(index: number, order: SlotQueue[], d: SlotDeps): Promise<void> {
  const queues = index === 0 ? order : order.filter((q) => !LONG.has(q.name));
  let emptyRounds = 0;
  while (!d.stopping()) {
    let ran = false;
    // One short query says which queues have work; when it fails, try every queue.
    const ready = await d.readyQueues().catch(() => null);
    for (const q of queues) {
      if (ready && !ready.has(q.name)) continue;
      const job = await d.fetch(q.name).catch(() => undefined);
      if (!job) continue;
      ran = true;
      try {
        await q.fn(job.data);
        await d.complete(q.name, job.id);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        d.log(`${q.name} ${job.id} failed: ${message}`);
        // Scheduled jobs log and move on; pipeline jobs fail, so pg-boss retries them with growing delays.
        await (q.cron ? d.complete(q.name, job.id) : d.fail(q.name, job.id, message)).catch(() => undefined);
      }
      break; // back to the top: the most urgent queue goes first again
    }
    emptyRounds = ran ? 0 : emptyRounds + 1;
    if (!ran) await d.sleep(idleWaitMs(emptyRounds, d.maxIdleSeconds));
  }
}
