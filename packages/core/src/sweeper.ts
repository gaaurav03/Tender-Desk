import { db, q, tx } from '@tf/db';
import { enqueue, JOBS } from './infra';
import { failDocument, MAX_READ_ATTEMPTS } from './pipeline';

/** A read with no live lease for this long has lost its worker. */
const READ_STALE_MINUTES = 30;
/** Classifying and assessing take seconds; a tender in those stages for this long has lost its job. */
const STAGE_STALE_MINUTES = 60;

export interface SweepResult {
  documentsRequeued: number;
  documentsFailed: number;
  tendersRequeued: number;
}

/**
 * C-05: finds work that stopped without finishing, because a worker died or a job ran out of retries, and
 * moves it on. Every step it queues is safe to run twice, so a false alarm costs only a repeated check.
 */
export async function sweepStuckWork(): Promise<SweepResult> {
  const result: SweepResult = { documentsRequeued: 0, documentsFailed: 0, tendersRequeued: 0 };

  // Documents waiting or "being read" with nobody holding their lease.
  const docs = await q<{ id: string; tender_id: string; read_attempts: number }>(
    db(),
    `select d.id, d.tender_id, d.read_attempts from documents d
     where d.read_status in ('pending', 'reading')
       and coalesce(d.read_started_at, d.created_at) < now() - ($1 || ' minutes')::interval
       and not exists (select 1 from job_leases l where l.key = 'document.read:' || d.id and l.expires_at > now())`,
    [READ_STALE_MINUTES],
  );
  for (const d of docs) {
    if (d.read_attempts >= MAX_READ_ATTEMPTS) {
      await tx((c) =>
        failDocument(c, d.tender_id, d.id, `Reading stopped after ${d.read_attempts} tries and did not finish`),
      );
      result.documentsFailed++;
    } else {
      await tx(async (c) => {
        await c.query(`update documents set read_status = 'pending' where id = $1 and read_status = 'reading'`, [d.id]);
        await enqueue(c, JOBS.read, { documentId: d.id }, { singletonKey: `read:${d.id}` });
      });
      result.documentsRequeued++;
    }
  }

  // Open tenders stuck before assessment with nothing left to read: queue the step they are waiting for.
  const tenders = await q<{ id: string; pipeline_stage: string }>(
    db(),
    `select t.id, t.pipeline_stage from tenders t
     where t.pipeline_stage in ('listed', 'documents') and not t.is_reverse_auction
       and t.first_seen_at < now() - ($1 || ' minutes')::interval
       and (t.closing_at is null or t.closing_at > now())
       and not exists (select 1 from documents d where d.tender_id = t.id
         and d.read_status in ('pending', 'downloading', 'reading'))`,
    [STAGE_STALE_MINUTES],
  );
  for (const t of tenders) {
    if (t.pipeline_stage === 'listed')
      await enqueue(null, JOBS.classify, { tenderId: t.id }, { singletonKey: `classify:${t.id}` });
    else await enqueue(null, JOBS.assess, { tenderId: t.id }, { singletonKey: `assess:${t.id}` });
    result.tendersRequeued++;
  }

  // AI calls reserved by a process that died: kept, and still counted at their worst case, but no longer "running".
  await db().query(
    `update ai_calls set state = 'abandoned' where state = 'reserved' and created_at < now() - interval '15 minutes'`,
  );

  // Leases left by processes that died; an expired lease blocks nothing, this only keeps the table small.
  await db().query(`delete from job_leases where expires_at < now() - interval '1 day'`);

  if (result.documentsRequeued || result.documentsFailed || result.tendersRequeued)
    console.warn(
      `Sweeper: ${result.documentsRequeued} document(s) queued again, ${result.documentsFailed} failed for good, ` +
        `${result.tendersRequeued} tender(s) moved on`,
    );
  return result;
}
