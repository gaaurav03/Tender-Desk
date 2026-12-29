import { audit, q, tx } from '@tf/db';
import { getTender, replanReminders } from './changes';
import { enqueue, JOBS } from './infra';
import { DomainError, type Actor } from './workflow';

/**
 * A reviewer joins two tenders. Sightings move to the kept tender; the merged one is kept for history
 * and can be split again. Its pending reminders stop and its followers move across.
 */
export async function joinTenders(actor: Actor, keepId: string, mergeId: string) {
  if (keepId === mergeId) throw new DomainError('SAME', 'Pick two different tenders', 422);
  return tx(async (c) => {
    // Lock in a fixed order so two reviewers joining the same pair cannot deadlock.
    for (const id of [keepId, mergeId].sort()) await getTender(c, id, true);
    const keep = await getTender(c, keepId);
    const merge = await getTender(c, mergeId);
    if (!keep || !merge) throw new DomainError('NOT_FOUND', 'Tender not found', 404);
    if (keep.flags?.mergedInto)
      throw new DomainError(
        'ALREADY_JOINED',
        'The tender to keep was itself joined into another. Open that one instead.',
        422,
      );
    if (merge.flags?.mergedInto)
      throw new DomainError('ALREADY_JOINED', 'That tender is already joined to another', 422);
    const moved = await q<{ id: number }>(
      c,
      'update tender_sightings set tender_id = $1 where tender_id = $2 returning id',
      [keepId, mergeId],
    );
    await c.query(
      `update tenders set flags = flags || $2::jsonb, pipeline_stage = 'rejected', alert_level = 'dashboard', version =
        version + 1 where id = $1`,
      [
        mergeId,
        JSON.stringify({
          mergedInto: keepId,
          mergedSightings: moved.map((m) => m.id),
          stageBeforeMerge: merge.pipeline_stage,
        }),
      ],
    );
    await c.query(
      `insert into tender_versions (tender_id, version, changes, reason, actor_id) values ($1,$2,$3,'merge',$4)`,
      [
        mergeId,
        merge.version + 1,
        JSON.stringify([{ field: 'merged_into', old: null, new: `${keep.tender_number}` }]),
        actor.id,
      ],
    );
    await c.query('update tenders set version = version + 1 where id = $1', [keepId]);
    await c.query(
      `insert into tender_versions (tender_id, version, changes, reason, actor_id) values ($1,$2,$3,'merge',$4)`,
      [
        keepId,
        keep.version + 1,
        JSON.stringify([{ field: 'joined', old: null, new: `${merge.tender_number}` }]),
        actor.id,
      ],
    );
    await c.query(
      `update reminders set state = 'cancelled', handled_at = now(), note = 'joined into another tender'
        where tender_id = $1 and state = 'pending'`,
      [mergeId],
    );
    await c.query(
      `insert into tender_followers (tender_id, user_id, reason) select $1, user_id, 'joined' from tender_followers
        where tender_id = $2 on conflict do nothing`,
      [keepId, mergeId],
    );
    await c.query(
      `update review_items set state = 'resolved', resolution = 'joined', resolved_by = $2, resolved_at = now()
        where tender_id = $1 and state = 'open'`,
      [mergeId, actor.id],
    );
    await c.query(
      `update review_items set state = 'resolved', resolution = 'joined', resolved_by = $3, resolved_at = now()
        where tender_id = $1 and state = 'open' and kind = 'possible_duplicate' and detail ->> 'otherId' = $2`,
      [keepId, mergeId, actor.id],
    );
    await audit(c, {
      userId: actor.id,
      action: 'tender.join',
      recordType: 'tender',
      recordId: keepId,
      after: { merged: mergeId, sightings: moved.length },
    });
  });
}

/** Splitting restores the original sightings, facts and history, and its reminders. */
export async function splitTender(actor: Actor, mergedId: string) {
  return tx(async (c) => {
    const t = await getTender(c, mergedId, true);
    if (!t) throw new DomainError('NOT_FOUND', 'Tender not found', 404);
    if (!t.flags?.mergedInto) throw new DomainError('NOT_MERGED', 'This tender was not joined to another', 422);
    const flags = t.flags as { mergedInto: string; mergedSightings?: number[]; stageBeforeMerge?: string };
    await c.query('update tender_sightings set tender_id = $1 where id = any($2)', [
      mergedId,
      flags.mergedSightings ?? [],
    ]);
    await c.query(
      `update tenders set flags = flags - 'mergedInto' - 'mergedSightings' - 'stageBeforeMerge', pipeline_stage = $2,
        version = version + 1 where id = $1`,
      [mergedId, flags.stageBeforeMerge ?? 'assessed'],
    );
    await c.query(
      `insert into tender_versions (tender_id, version, changes, reason, actor_id) values ($1,$2,$3,'split',$4)`,
      [mergedId, t.version + 1, JSON.stringify([{ field: 'merged_into', old: flags.mergedInto, new: null }]), actor.id],
    );
    // Facts and history never moved, so they are already back. Reminders follow the restored status.
    const restored = (await getTender(c, mergedId))!;
    await replanReminders(c, restored);
    await audit(c, {
      userId: actor.id,
      action: 'tender.split',
      recordType: 'tender',
      recordId: mergedId,
      after: { from: flags.mergedInto },
    });
    await enqueue(c, JOBS.assess, { tenderId: mergedId }, { singletonKey: `assess:${mergedId}` });
  });
}
